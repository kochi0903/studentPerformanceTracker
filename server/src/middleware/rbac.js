import mongoose from 'mongoose';

export const ALL_BATCH_ROLES = ['admin', 'manager'];
export const ASSIGNED_BATCH_ROLES = ['batch_coordinator', 'trainer', 'ta'];

/**
 * Require the authenticated user to hold one of the allowed roles.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions' });
    }
    return next();
  };
}

/**
 * Enforce batch-level access control:
 * - Admin & Manager can access any valid batch.
 * - Batch Coordinator, Trainer, and TA can only access batches in req.user.assignedBatchIds.
 */
export function requireBatchAccess(paramName = 'batchId') {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const batchId =
      req.params?.[paramName] || req.body?.[paramName] || req.query?.[paramName];

    if (!batchId || !mongoose.Types.ObjectId.isValid(batchId)) {
      return res.status(400).json({ error: 'Invalid batch ID' });
    }

    if (ALL_BATCH_ROLES.includes(req.user.role)) {
      return next();
    }

    const assigned = (req.user.assignedBatchIds || []).some(
      (id) => String(id) === String(batchId)
    );
    if (!assigned) {
      return res.status(403).json({ error: 'Access denied for this batch' });
    }

    return next();
  };
}
