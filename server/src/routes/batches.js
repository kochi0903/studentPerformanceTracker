import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { ALL_BATCH_ROLES, requireRole, requireBatchAccess } from '../middleware/rbac.js';
import Batch, { MILESTONE_CODES, buildBatchMilestones } from '../models/Batch.js';
import User from '../models/User.js';

const CORE_MILESTONES = ['MS-01', 'MS-02', 'MS-03'];

function normalizeMilestonesInput(rawMilestones, includeMs04) {
  if (rawMilestones === undefined) {
    return { valid: true, milestones: buildBatchMilestones(Boolean(includeMs04)) };
  }

  if (!Array.isArray(rawMilestones) || rawMilestones.length === 0) {
    return { valid: false, error: 'milestones must be a non-empty array' };
  }

  const seen = new Set();
  const normalized = [];

  for (let idx = 0; idx < rawMilestones.length; idx += 1) {
    const item = rawMilestones[idx];
    const code = typeof item === 'string' ? item.trim() : item?.code;

    if (!MILESTONE_CODES.includes(code)) {
      return { valid: false, error: `Invalid milestone code: ${code}` };
    }
    if (seen.has(code)) {
      return { valid: false, error: `Duplicate milestone code: ${code}` };
    }
    seen.add(code);

    const num = code.split('-')[1]?.replace(/^0+/, '') || String(idx + 1);
    const label =
      typeof item === 'object' && typeof item?.label === 'string' && item.label.trim()
        ? item.label.trim()
        : `Milestone ${num}`;
    const order =
      typeof item === 'object' && Number.isFinite(Number(item?.order))
        ? Number(item.order)
        : Number(num);
    const enabled = typeof item === 'object' ? item?.enabled !== false : true;

    normalized.push({ code, label, order, enabled });
  }

  if (includeMs04 === true && !seen.has('MS-04')) {
    normalized.push({ code: 'MS-04', label: 'Milestone 4', order: 4, enabled: true });
  }

  for (const coreCode of CORE_MILESTONES) {
    const found = normalized.find((m) => m.code === coreCode && m.enabled !== false);
    if (!found) {
      return { valid: false, error: 'MS-01, MS-02, and MS-03 must be enabled' };
    }
  }

  normalized.sort((a, b) => a.order - b.order);
  return { valid: true, milestones: normalized };
}

function isMilestoneEnabled(milestones, code) {
  return (
    Array.isArray(milestones) &&
    milestones.some((m) => m.code === code && m.enabled !== false)
  );
}

export function createBatchesRouter({
  authMiddleware = verifyFirebaseToken,
  batchModel = Batch,
  userModel = User,
} = {}) {
  const router = Router();

  router.use(authMiddleware);

  router.get('/', async (req, res, next) => {
    try {
      const query = ALL_BATCH_ROLES.includes(req.user.role)
        ? { isArchived: { $ne: true } }
        : {
            isArchived: { $ne: true },
            _id: { $in: req.user.assignedBatchIds || [] },
          };

      const batches = await batchModel.find(query).sort({ createdAt: -1 });
      return res.status(200).json({ batches });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:batchId', requireBatchAccess('batchId'), async (req, res, next) => {
    try {
      const batch = await batchModel.findById(req.params.batchId);
      if (!batch || batch.isArchived) {
        return res.status(404).json({ error: 'Batch not found' });
      }
      return res.status(200).json({ batch });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', requireRole('admin'), async (req, res, next) => {
    try {
      const {
        name,
        description = '',
        milestones,
        includeMs04,
        currentMilestone,
        minTestsForSummary,
      } = req.body || {};

      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Batch name is required' });
      }

      const milestoneResult = normalizeMilestonesInput(milestones, includeMs04);
      if (!milestoneResult.valid) {
        return res.status(400).json({ error: milestoneResult.error });
      }

      const payload = {
        name: name.trim(),
        description: typeof description === 'string' ? description.trim() : '',
        milestones: milestoneResult.milestones,
        createdBy: req.user._id,
      };

      if (currentMilestone !== undefined) {
        if (
          !MILESTONE_CODES.includes(currentMilestone) ||
          !isMilestoneEnabled(payload.milestones, currentMilestone)
        ) {
          return res.status(400).json({
            error: `currentMilestone '${currentMilestone}' is not enabled in this batch`,
          });
        }
        payload.currentMilestone = currentMilestone;
      }
      if (minTestsForSummary !== undefined) {
        payload.minTestsForSummary = minTestsForSummary;
      }

      const batch = await batchModel.create(payload);
      return res.status(201).json({ batch });
    } catch (err) {
      return next(err);
    }
  });

  router.patch(
    '/:batchId',
    requireBatchAccess('batchId'),
    requireRole('admin', 'trainer'),
    async (req, res, next) => {
      try {
        const { batchId } = req.params;
        const {
          name,
          description,
          currentWeek,
          currentMilestone,
          milestones,
          includeMs04,
          minTestsForSummary,
          incrementWeek,
        } = req.body || {};

        const setFields = {};
        if (name !== undefined) {
          if (typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ error: 'Batch name must be a non-empty string' });
          }
          setFields.name = name.trim();
        }
        if (description !== undefined) {
          setFields.description = typeof description === 'string' ? description.trim() : '';
        }
        if (milestones !== undefined || includeMs04 !== undefined) {
          const milestoneResult = normalizeMilestonesInput(milestones, includeMs04);
          if (!milestoneResult.valid) {
            return res.status(400).json({ error: milestoneResult.error });
          }
          setFields.milestones = milestoneResult.milestones;
        }
        if (currentMilestone !== undefined) {
          if (!MILESTONE_CODES.includes(currentMilestone)) {
            return res.status(400).json({ error: 'Invalid currentMilestone' });
          }
          setFields.currentMilestone = currentMilestone;
        }

        if (setFields.currentMilestone !== undefined || setFields.milestones !== undefined) {
          const existingBatch = await batchModel.findOne({
            _id: batchId,
            isArchived: { $ne: true },
          });
          if (!existingBatch) {
            return res.status(404).json({ error: 'Batch not found' });
          }
          const resultingMilestones =
            setFields.milestones ?? existingBatch.milestones ?? buildBatchMilestones(false);
          const resultingCurrent =
            setFields.currentMilestone ?? existingBatch.currentMilestone ?? 'MS-01';
          if (!isMilestoneEnabled(resultingMilestones, resultingCurrent)) {
            return res.status(400).json({
              error: `currentMilestone '${resultingCurrent}' is not enabled in this batch`,
            });
          }
        }
        if (minTestsForSummary !== undefined) {
          const parsedMin = Number(minTestsForSummary);
          if (!Number.isFinite(parsedMin) || parsedMin < 1) {
            return res.status(400).json({ error: 'minTestsForSummary must be >= 1' });
          }
          setFields.minTestsForSummary = parsedMin;
        }
        if (currentWeek !== undefined && incrementWeek !== true) {
          const parsedWeek = Number(currentWeek);
          if (!Number.isFinite(parsedWeek) || parsedWeek < 1) {
            return res.status(400).json({ error: 'currentWeek must be >= 1' });
          }
          setFields.currentWeek = parsedWeek;
        }

        const updateOps = {};
        if (Object.keys(setFields).length > 0) {
          updateOps.$set = setFields;
        }
        if (incrementWeek === true) {
          updateOps.$inc = { currentWeek: 1 };
        }

        if (Object.keys(updateOps).length === 0) {
          return res.status(400).json({ error: 'No valid fields provided for update' });
        }

        const batch = await batchModel.findOneAndUpdate(
          { _id: batchId, isArchived: { $ne: true } },
          updateOps,
          { new: true, runValidators: true }
        );

        if (!batch) {
          return res.status(404).json({ error: 'Batch not found' });
        }

        return res.status(200).json({ batch });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete('/:batchId', requireRole('admin'), async (req, res, next) => {
    try {
      const { batchId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(batchId)) {
        return res.status(400).json({ error: 'Invalid batch ID' });
      }

      const batch = await batchModel.findOneAndUpdate(
        { _id: batchId, isArchived: { $ne: true } },
        { $set: { isArchived: true } },
        { new: true }
      );

      if (!batch) {
        return res.status(404).json({ error: 'Batch not found' });
      }

      return res.status(200).json({ batch });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/:batchId/assignments', requireRole('admin'), async (req, res, next) => {
    try {
      const { batchId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(batchId)) {
        return res.status(400).json({ error: 'Invalid batch ID' });
      }

      const batch = await batchModel.findById(batchId);
      if (!batch || batch.isArchived) {
        return res.status(404).json({ error: 'Batch not found' });
      }

      const { userIds } = req.body || {};
      if (!Array.isArray(userIds)) {
        return res.status(400).json({ error: 'userIds must be an array' });
      }

      const uniqueUserIds = [...new Set(userIds.map((id) => String(id)))];
      for (const id of uniqueUserIds) {
        if (!mongoose.Types.ObjectId.isValid(id)) {
          return res.status(400).json({ error: `Invalid user ID in userIds: ${id}` });
        }
      }

      if (uniqueUserIds.length > 0) {
        const existingUsers = await userModel.find({ _id: { $in: uniqueUserIds } });
        if (existingUsers.length !== uniqueUserIds.length) {
          return res.status(400).json({ error: 'One or more userIds do not exist' });
        }

        await userModel.updateMany(
          { _id: { $in: uniqueUserIds } },
          { $addToSet: { assignedBatchIds: batchId } }
        );
      }

      await userModel.updateMany(
        { _id: { $nin: uniqueUserIds }, assignedBatchIds: batchId },
        { $pull: { assignedBatchIds: batchId } }
      );

      return res.status(200).json({ batchId, assignedUserIds: uniqueUserIds });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createBatchesRouter();
