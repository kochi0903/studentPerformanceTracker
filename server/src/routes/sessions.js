import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireRole, requireBatchAccess } from '../middleware/rbac.js';
import LiveSession, { LIVE_SESSION_STATUSES } from '../models/LiveSession.js';
import Associate from '../models/Associate.js';

export function createSessionsRouter({
  authMiddleware = verifyFirebaseToken,
  liveSessionModel = LiveSession,
  associateModel = Associate,
} = {}) {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware);
  router.use(requireBatchAccess('batchId'));

  router.get('/', async (req, res, next) => {
    try {
      const { batchId } = req.params;
      const sessions = await liveSessionModel
        .find({ batchId })
        .sort({ week: -1, createdAt: -1 });
      return res.status(200).json({ sessions });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:sessionId', async (req, res, next) => {
    try {
      const { batchId, sessionId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(sessionId)) {
        return res.status(400).json({ error: 'Invalid session ID' });
      }

      const session = await liveSessionModel.findOne({
        _id: sessionId,
        batchId,
      });
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      return res.status(200).json({ session });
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
        const { week, presentAssociateIds = [] } = req.body || {};

        const parsedWeek = Number(week);
        if (!Number.isFinite(parsedWeek) || parsedWeek < 1) {
          return res.status(400).json({ error: 'week must be a number >= 1' });
        }

        if (!Array.isArray(presentAssociateIds)) {
          return res
            .status(400)
            .json({ error: 'presentAssociateIds must be an array' });
        }

        const uniqueIds = [...new Set(presentAssociateIds.map(String))];
        for (const id of uniqueIds) {
          if (!mongoose.Types.ObjectId.isValid(id)) {
            return res
              .status(400)
              .json({ error: `Invalid associate ID: ${id}` });
          }
        }

        let activeIds = uniqueIds;
        if (uniqueIds.length > 0) {
          const activeAssociates = await associateModel.find({
            _id: { $in: uniqueIds },
            batchId,
            status: 'Active',
          });
          const activeSet = new Set(activeAssociates.map((a) => String(a._id)));
          activeIds = uniqueIds.filter((id) => activeSet.has(id));
          if (activeIds.length === 0) {
            return res
              .status(400)
              .json({ error: 'No Active associates in presentAssociateIds' });
          }
        }

        const session = await liveSessionModel.create({
          batchId,
          week: parsedWeek,
          status: 'active',
          presentAssociateIds: activeIds,
          createdBy: req.user._id,
        });

        return res.status(201).json({ session });
      } catch (err) {
        return next(err);
      }
    }
  );

  async function handleCompleteSession(req, res, next) {
    try {
      const { batchId, sessionId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(sessionId)) {
        return res.status(400).json({ error: 'Invalid session ID' });
      }

      const requestedStatus = req.body?.status;
      const status =
        requestedStatus && LIVE_SESSION_STATUSES.includes(requestedStatus)
          ? requestedStatus
          : 'completed';

      const session = await liveSessionModel.findOneAndUpdate(
        { _id: sessionId, batchId },
        { $set: { status, endedAt: new Date() } },
        { new: true, runValidators: true }
      );

      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      return res.status(200).json({ session });
    } catch (err) {
      return next(err);
    }
  }

  router.patch(
    '/:sessionId/complete',
    requireRole('admin', 'trainer', 'ta'),
    handleCompleteSession
  );

  router.patch(
    '/:sessionId/end',
    requireRole('admin', 'trainer', 'ta'),
    handleCompleteSession
  );

  return router;
}

export default createSessionsRouter();
