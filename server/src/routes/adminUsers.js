import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import User, { USER_ROLES } from '../models/User.js';
import Batch from '../models/Batch.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function validateAssignedBatchIds(batchIds, BatchModel) {
  if (!Array.isArray(batchIds)) {
    return { error: 'assignedBatchIds must be an array' };
  }

  const normalized = [...new Set(batchIds.map((id) => String(id)))];
  for (const id of normalized) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return { error: `Invalid batch ID in assignedBatchIds: ${id}` };
    }
  }

  if (normalized.length > 0) {
    const existingBatches = await BatchModel.find({ _id: { $in: normalized } });
    if (existingBatches.length !== normalized.length) {
      return { error: 'One or more assignedBatchIds do not exist' };
    }
  }

  return { batchIds: normalized };
}

export function createAdminUsersRouter({
  authMiddleware = verifyFirebaseToken,
  userModel = User,
  batchModel = Batch,
} = {}) {
  const router = Router();

  router.use(authMiddleware, requireRole('admin'));

  router.get('/', async (req, res, next) => {
    try {
      const filter = {};
      const { role, isActive, search } = req.query;

      if (role !== undefined && role !== '') {
        if (!USER_ROLES.includes(role)) {
          return res.status(400).json({ error: 'Invalid role filter' });
        }
        filter.role = role;
      }

      if (isActive !== undefined && isActive !== '') {
        if (isActive === 'true') {
          filter.isActive = true;
        } else if (isActive === 'false') {
          filter.isActive = false;
        } else {
          return res.status(400).json({ error: 'Invalid isActive filter' });
        }
      }

      if (search !== undefined && String(search).trim() !== '') {
        const regex = new RegExp(escapeRegex(String(search).trim()), 'i');
        filter.$or = [{ name: regex }, { email: regex }];
      }

      const users = await userModel.find(filter).sort({ createdAt: -1 });
      return res.status(200).json({ users });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const { email, name, role = 'trainer', assignedBatchIds = [] } = req.body || {};

      if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
        return res.status(400).json({ error: 'Valid email is required' });
      }

      if (!USER_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }

      if (name !== undefined && typeof name !== 'string') {
        return res.status(400).json({ error: 'name must be a string' });
      }

      const batchValidation = await validateAssignedBatchIds(assignedBatchIds, batchModel);
      if (batchValidation.error) {
        return res.status(400).json({ error: batchValidation.error });
      }

      const normalizedEmail = email.trim().toLowerCase();
      const existing = await userModel.findOne({ email: normalizedEmail });
      if (existing) {
        return res.status(409).json({ error: 'User with this email already exists' });
      }

      const user = await userModel.create({
        email: normalizedEmail,
        name: typeof name === 'string' ? name.trim() : normalizedEmail.split('@')[0],
        role,
        assignedBatchIds: batchValidation.batchIds,
        isActive: true,
      });

      return res.status(201).json({ user });
    } catch (err) {
      return next(err);
    }
  });

  router.patch('/:userId', async (req, res, next) => {
    try {
      const { userId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return res.status(400).json({ error: 'Invalid user ID' });
      }

      const targetUser = await userModel.findById(userId);
      if (!targetUser) {
        return res.status(404).json({ error: 'User not found' });
      }

      const { role, isActive, name, assignedBatchIds } = req.body || {};

      if (role !== undefined && !USER_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }

      if (isActive !== undefined && typeof isActive !== 'boolean') {
        return res.status(400).json({ error: 'isActive must be a boolean' });
      }

      if (name !== undefined && typeof name !== 'string') {
        return res.status(400).json({ error: 'name must be a string' });
      }

      let validatedBatchIds;
      if (assignedBatchIds !== undefined) {
        const batchValidation = await validateAssignedBatchIds(assignedBatchIds, batchModel);
        if (batchValidation.error) {
          return res.status(400).json({ error: batchValidation.error });
        }
        validatedBatchIds = batchValidation.batchIds;
      }

      const isSelf = String(targetUser._id) === String(req.user._id);
      if (isSelf && ((role !== undefined && role !== 'admin') || isActive === false)) {
        return res
          .status(400)
          .json({ error: 'Admins cannot demote or deactivate their own account' });
      }

      if (role !== undefined) {
        targetUser.role = role;
      }
      if (isActive !== undefined) {
        targetUser.isActive = isActive;
      }
      if (name !== undefined) {
        targetUser.name = name.trim();
      }
      if (validatedBatchIds !== undefined) {
        targetUser.assignedBatchIds = validatedBatchIds;
      }

      await targetUser.save();
      return res.status(200).json({ user: targetUser });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createAdminUsersRouter();
