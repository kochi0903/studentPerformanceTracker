import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireBatchAccess } from '../middleware/rbac.js';
import Batch from '../models/Batch.js';
import Associate from '../models/Associate.js';
import Assessment from '../models/Assessment.js';
import ScoreEntry from '../models/ScoreEntry.js';
import AttendanceRecord from '../models/AttendanceRecord.js';
import WeeklyEntry from '../models/WeeklyEntry.js';
import Settings from '../models/Settings.js';
import { computeAssociateSummary } from '../utils/summaryCalculator.js';

export function createAssociateSummaryRouter({
  authMiddleware = verifyFirebaseToken,
  batchModel = Batch,
  associateModel = Associate,
  assessmentModel = Assessment,
  scoreEntryModel = ScoreEntry,
  attendanceModel = AttendanceRecord,
  weeklyEntryModel = WeeklyEntry,
  settingsModel = Settings,
} = {}) {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware);
  router.use(requireBatchAccess('batchId'));

  router.get('/:associateId/summary', async (req, res, next) => {
    try {
      const { batchId, associateId } = req.params;

      if (!mongoose.Types.ObjectId.isValid(batchId)) {
        return res.status(400).json({ error: 'Invalid batchId' });
      }
      if (!mongoose.Types.ObjectId.isValid(associateId)) {
        return res.status(400).json({ error: 'Invalid associateId' });
      }

      const [
        batch,
        associate,
        activeAssociates,
        assessments,
        scoreEntries,
        attendanceRecords,
        weeklyEntries,
        settings,
      ] = await Promise.all([
        batchModel.findById(batchId),
        associateModel.findOne({ _id: associateId, batchId }),
        associateModel.find({ batchId, status: 'Active' }),
        assessmentModel.find({ batchId }).sort({ date: 1, createdAt: 1 }),
        scoreEntryModel.find({ batchId }),
        attendanceModel.find({ batchId }).sort({ date: 1 }),
        weeklyEntryModel.find({ batchId, associateId }).sort({ week: 1, createdAt: 1 }),
        settingsModel.findOne({ key: 'workspace' }),
      ]);

      if (!batch) {
        return res.status(404).json({ error: 'Batch not found' });
      }
      if (!associate) {
        return res.status(404).json({ error: 'Associate not found' });
      }

      const summary = computeAssociateSummary({
        associate,
        batch,
        settings,
        activeAssociates,
        assessments,
        scoreEntries,
        attendanceRecords,
        weeklyEntries,
      });

      return res.status(200).json(summary);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createAssociateSummaryRouter;
