import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireRole, requireBatchAccess } from '../middleware/rbac.js';
import Associate, { ASSOCIATE_STATUSES, MAX_STATUS_HISTORY } from '../models/Associate.js';
import { MILESTONE_CODES } from '../models/Batch.js';
import WeeklyEntry from '../models/WeeklyEntry.js';

function normalizeMilestoneCode(raw) {
  if (raw === undefined || raw === null || raw === '') {
    return { valid: true, value: null };
  }
  if (!MILESTONE_CODES.includes(raw)) {
    return { valid: false, value: null };
  }
  return { valid: true, value: raw };
}

function applyStatusTransition(associate, { status, reason, milestoneCode, user }) {
  const normalizedReason = typeof reason === 'string' ? reason.trim() : '';
  const hasChanged = status !== associate.status;

  if (hasChanged) {
    const history = Array.isArray(associate.statusHistory) ? [...associate.statusHistory] : [];
    history.push({
      fromStatus: associate.status,
      toStatus: status,
      reason: normalizedReason,
      milestoneCode,
      changedBy: user._id,
      changedByName: user.name || user.email || '',
      changedAt: new Date(),
    });
    associate.statusHistory = history.slice(-MAX_STATUS_HISTORY);
    associate.status = status;
    associate.statusUpdatedAt = new Date();
  }

  if (reason !== undefined) {
    associate.statusReason = normalizedReason;
  }
  if (milestoneCode !== undefined) {
    associate.statusMilestone = milestoneCode;
  }
}

export function createAssociatesRouter({
  authMiddleware = verifyFirebaseToken,
  associateModel = Associate,
  weeklyEntryModel = WeeklyEntry,
} = {}) {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware);
  router.use(requireBatchAccess('batchId'));

  router.get('/', async (req, res, next) => {
    try {
      const { batchId } = req.params;
      const query = { batchId };

      if (req.query?.status) {
        if (!ASSOCIATE_STATUSES.includes(req.query.status)) {
          return res.status(400).json({ error: 'Invalid associate status filter' });
        }
        query.status = req.query.status;
      }

      const associates = await associateModel.find(query).sort({ name: 1 });
      return res.status(200).json({ associates });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/',
    requireRole('admin', 'trainer', 'ta'),
    async (req, res, next) => {
      try {
        const { batchId } = req.params;
        const { name, email, associateCode, tags } = req.body || {};

        if (typeof name !== 'string' || !name.trim()) {
          return res.status(400).json({ error: 'Associate name is required' });
        }

        const payload = {
          batchId,
          name: name.trim(),
        };

        if (typeof email === 'string' && email.trim()) {
          payload.email = email.trim().toLowerCase();
        }
        if (typeof associateCode === 'string' && associateCode.trim()) {
          payload.associateCode = associateCode.trim();
        }
        if (Array.isArray(tags)) {
          payload.tags = tags.map((t) => String(t).trim()).filter(Boolean);
        }

        const associate = await associateModel.create(payload);
        return res.status(201).json({ associate });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/bulk',
    requireRole('admin', 'trainer', 'ta'),
    async (req, res, next) => {
      try {
        const { batchId } = req.params;
        const { names, associates: rawAssociates } = req.body || {};

        let docs = [];

        if (Array.isArray(rawAssociates)) {
          docs = rawAssociates
            .map((item) => {
              const name = typeof item?.name === 'string' ? item.name.trim() : '';
              if (!name) return null;
              const entry = { batchId, name };
              if (typeof item.email === 'string' && item.email.trim()) {
                entry.email = item.email.trim().toLowerCase();
              }
              if (typeof item.associateCode === 'string' && item.associateCode.trim()) {
                entry.associateCode = item.associateCode.trim();
              }
              return entry;
            })
            .filter(Boolean);
        } else if (Array.isArray(names)) {
          docs = names
            .map((raw) => (typeof raw === 'string' ? raw.trim() : ''))
            .filter(Boolean)
            .map((name) => ({ batchId, name }));
        } else {
          return res
            .status(400)
            .json({ error: 'names or associates array is required' });
        }

        if (docs.length === 0) {
          return res
            .status(400)
            .json({ error: 'At least one valid associate name is required' });
        }

        const associates = await associateModel.insertMany(docs);
        return res.status(201).json({ associates });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/bulk-delete',
    requireRole('admin', 'trainer', 'ta'),
    async (req, res, next) => {
      try {
        const { batchId } = req.params;
        const { associateIds } = req.body || {};

        if (!Array.isArray(associateIds) || associateIds.length === 0) {
          return res
            .status(400)
            .json({ error: 'associateIds must be a non-empty array' });
        }

        const uniqueIds = [...new Set(associateIds.map((id) => String(id)))];
        for (const id of uniqueIds) {
          if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ error: `Invalid associate ID: ${id}` });
          }
        }

        await associateModel.deleteMany({ _id: { $in: uniqueIds }, batchId });
        await weeklyEntryModel.deleteMany({
          batchId,
          associateId: { $in: uniqueIds },
        });

        return res.status(200).json({ deletedIds: uniqueIds });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.patch(
    '/:associateId',
    requireRole('admin', 'trainer', 'ta'),
    async (req, res, next) => {
      try {
        const { batchId, associateId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(associateId)) {
          return res.status(400).json({ error: 'Invalid associate ID' });
        }

        const associate = await associateModel.findOne({
          _id: associateId,
          batchId,
        });
        if (!associate) {
          return res.status(404).json({ error: 'Associate not found' });
        }

        const {
          name,
          email,
          associateCode,
          tags,
          status,
          statusReason,
          statusMilestone,
        } = req.body || {};

        if (name !== undefined) {
          if (typeof name !== 'string' || !name.trim()) {
            return res
              .status(400)
              .json({ error: 'Associate name must be a non-empty string' });
          }
          associate.name = name.trim();
        }
        if (email !== undefined) {
          associate.email =
            typeof email === 'string' ? email.trim().toLowerCase() : '';
        }
        if (associateCode !== undefined) {
          associate.associateCode =
            typeof associateCode === 'string' ? associateCode.trim() : '';
        }
        if (Array.isArray(tags)) {
          associate.tags = tags.map((t) => String(t).trim()).filter(Boolean);
        }
        if (status !== undefined) {
          if (!ASSOCIATE_STATUSES.includes(status)) {
            return res.status(400).json({ error: 'Invalid associate status' });
          }
        }

        const milestoneCheck =
          statusMilestone !== undefined
            ? normalizeMilestoneCode(statusMilestone)
            : { valid: true, value: undefined };
        if (!milestoneCheck.valid) {
          return res.status(400).json({ error: 'Invalid statusMilestone' });
        }

        if (status !== undefined) {
          applyStatusTransition(associate, {
            status,
            reason: statusReason,
            milestoneCode: milestoneCheck.value,
            user: req.user,
          });
        } else {
          if (statusReason !== undefined) {
            associate.statusReason =
              typeof statusReason === 'string' ? statusReason.trim() : '';
          }
          if (milestoneCheck.value !== undefined) {
            associate.statusMilestone = milestoneCheck.value;
          }
        }

        await associate.save();
        return res.status(200).json({ associate });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.patch(
    '/:associateId/status',
    requireRole('admin', 'trainer', 'ta'),
    async (req, res, next) => {
      try {
        const { batchId, associateId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(associateId)) {
          return res.status(400).json({ error: 'Invalid associate ID' });
        }

        const { status, reason, statusReason, milestoneCode, statusMilestone } = req.body || {};

        if (!ASSOCIATE_STATUSES.includes(status)) {
          return res.status(400).json({ error: 'Invalid associate status' });
        }

        const rawMilestone = milestoneCode !== undefined ? milestoneCode : statusMilestone;
        const milestoneCheck = normalizeMilestoneCode(rawMilestone);
        if (!milestoneCheck.valid) {
          return res.status(400).json({ error: 'Invalid milestoneCode' });
        }

        const associate = await associateModel.findOne({
          _id: associateId,
          batchId,
        });
        if (!associate) {
          return res.status(404).json({ error: 'Associate not found' });
        }

        const rawReason = reason !== undefined ? reason : statusReason;
        applyStatusTransition(associate, {
          status,
          reason: rawReason !== undefined ? rawReason : '',
          milestoneCode: milestoneCheck.value,
          user: req.user,
        });

        await associate.save();
        return res.status(200).json({ associate });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.delete(
    '/:associateId',
    requireRole('admin', 'trainer', 'ta'),
    async (req, res, next) => {
      try {
        const { batchId, associateId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(associateId)) {
          return res.status(400).json({ error: 'Invalid associate ID' });
        }

        const deleted = await associateModel.findOneAndDelete({
          _id: associateId,
          batchId,
        });
        if (!deleted) {
          return res.status(404).json({ error: 'Associate not found' });
        }

        await weeklyEntryModel.deleteMany({ batchId, associateId });
        return res.status(200).json({ deletedId: associateId });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}

export default createAssociatesRouter();
