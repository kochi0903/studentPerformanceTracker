import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireRole, requireBatchAccess } from '../middleware/rbac.js';
import WeeklyEntry, { WEEKLY_RATINGS } from '../models/WeeklyEntry.js';
import Associate from '../models/Associate.js';

export function createWeeklyEntriesRouter({
  authMiddleware = verifyFirebaseToken,
  weeklyEntryModel = WeeklyEntry,
  associateModel = Associate,
} = {}) {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware);
  router.use(requireBatchAccess('batchId'));

  router.get('/', async (req, res, next) => {
    try {
      const { batchId } = req.params;
      const query = { batchId };

      if (req.query?.week !== undefined && req.query.week !== '') {
        const parsedWeek = Number(req.query.week);
        if (!Number.isFinite(parsedWeek) || parsedWeek < 1) {
          return res.status(400).json({ error: 'Invalid week filter' });
        }
        query.week = parsedWeek;
      }

      if (req.query?.sessionId !== undefined && req.query.sessionId !== '') {
        if (!mongoose.Types.ObjectId.isValid(req.query.sessionId)) {
          return res.status(400).json({ error: 'Invalid sessionId filter' });
        }
        query.sessionId = req.query.sessionId;
      }

      const entries = await weeklyEntryModel
        .find(query)
        .sort({ week: -1, updatedAt: -1 });
      return res.status(200).json({ entries });
    } catch (err) {
      return next(err);
    }
  });

  async function handleUpsertOrCreate(req, res, next) {
    try {
      const { batchId } = req.params;
      const {
        associateId,
        studentId,
        sessionId,
        week,
        rating,
        attended,
        completed,
        notes,
        feedback,
        starFlag,
        isStarMoment,
      } = req.body || {};

      const resolvedAssociateId = associateId || studentId;
      if (
        !resolvedAssociateId ||
        !mongoose.Types.ObjectId.isValid(resolvedAssociateId)
      ) {
        return res.status(400).json({ error: 'Valid associateId is required' });
      }

      const parsedWeek = Number(week);
      if (!Number.isFinite(parsedWeek) || parsedWeek < 1) {
        return res.status(400).json({ error: 'week must be a number >= 1' });
      }

      if (!WEEKLY_RATINGS.includes(rating)) {
        return res.status(400).json({ error: 'Invalid rating value' });
      }

      const associate = await associateModel.findOne({
        _id: resolvedAssociateId,
        batchId,
      });
      if (!associate) {
        return res.status(404).json({ error: 'Associate not found in batch' });
      }
      if (associate.status !== 'Active') {
        return res
          .status(400)
          .json({ error: 'Associate is not Active and cannot be evaluated' });
      }

      const resolvedNotes = notes ?? feedback ?? '';
      const resolvedStarFlag = Boolean(starFlag ?? isStarMoment);

      const hasSessionId =
        sessionId !== undefined && sessionId !== null && sessionId !== '';

      if (hasSessionId) {
        if (!mongoose.Types.ObjectId.isValid(sessionId)) {
          return res.status(400).json({ error: 'Invalid sessionId' });
        }

        const entry = await weeklyEntryModel.findOneAndUpdate(
          { sessionId, associateId: resolvedAssociateId },
          {
            $set: {
              batchId,
              week: parsedWeek,
              rating,
              attended: attended ?? true,
              completed: completed ?? false,
              notes: String(resolvedNotes),
              starFlag: resolvedStarFlag,
              recordedBy: req.user._id,
            },
          },
          { upsert: true, new: true, runValidators: true }
        );

        return res.status(200).json({ entry });
      }

      const entry = await weeklyEntryModel.create({
        batchId,
        associateId: resolvedAssociateId,
        week: parsedWeek,
        rating,
        attended: attended ?? true,
        completed: completed ?? false,
        notes: String(resolvedNotes),
        starFlag: resolvedStarFlag,
        recordedBy: req.user._id,
      });

      return res.status(201).json({ entry });
    } catch (err) {
      return next(err);
    }
  }

  router.put('/', requireRole('admin', 'trainer', 'ta'), handleUpsertOrCreate);
  router.post('/', requireRole('admin', 'trainer', 'ta'), handleUpsertOrCreate);

  return router;
}

export default createWeeklyEntriesRouter();
