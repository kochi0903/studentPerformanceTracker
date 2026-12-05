import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireRole, requireBatchAccess } from '../middleware/rbac.js';
import AttendanceRecord, { ATTENDANCE_STATUSES } from '../models/AttendanceRecord.js';
import Associate from '../models/Associate.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateString(value) {
  return typeof value === 'string' && DATE_REGEX.test(value);
}

function calcAttendanceRate(present, late, total) {
  if (!total) return 0;
  return Math.round(((present + late) / total) * 1000) / 10;
}

export function createAttendanceRouter({
  authMiddleware = verifyFirebaseToken,
  attendanceModel = AttendanceRecord,
  associateModel = Associate,
} = {}) {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware);
  router.use(requireBatchAccess('batchId'));

  router.get('/', async (req, res, next) => {
    try {
      const { batchId } = req.params;
      const { date, from, to } = req.query || {};
      const query = { batchId };

      if (date !== undefined && date !== '') {
        if (!isValidDateString(date)) {
          return res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD' });
        }
        query.date = date;
      } else {
        if (from !== undefined && from !== '') {
          if (!isValidDateString(from)) {
            return res.status(400).json({ error: 'Invalid from date format. Expected YYYY-MM-DD' });
          }
          query.date = { ...(query.date || {}), $gte: from };
        }
        if (to !== undefined && to !== '') {
          if (!isValidDateString(to)) {
            return res.status(400).json({ error: 'Invalid to date format. Expected YYYY-MM-DD' });
          }
          query.date = { ...(query.date || {}), $lte: to };
        }
      }

      const sheets = await attendanceModel.find(query).sort({ date: -1 });
      const payload = { records: sheets };
      if (date !== undefined && date !== '') {
        payload.record = sheets[0] || null;
      }
      return res.status(200).json(payload);
    } catch (err) {
      return next(err);
    }
  });

  router.get('/summary', async (req, res, next) => {
    try {
      const { batchId } = req.params;
      const { from, to } = req.query || {};
      const query = { batchId };

      if (from !== undefined && from !== '') {
        if (!isValidDateString(from)) {
          return res.status(400).json({ error: 'Invalid from date format. Expected YYYY-MM-DD' });
        }
        query.date = { ...(query.date || {}), $gte: from };
      }
      if (to !== undefined && to !== '') {
        if (!isValidDateString(to)) {
          return res.status(400).json({ error: 'Invalid to date format. Expected YYYY-MM-DD' });
        }
        query.date = { ...(query.date || {}), $lte: to };
      }

      const [sheets, batchAssociates] = await Promise.all([
        attendanceModel.find(query).sort({ date: -1 }),
        associateModel.find({ batchId }).sort({ name: 1 }),
      ]);

      const associateMap = new Map();
      for (const assoc of batchAssociates) {
        const id = String(assoc._id);
        associateMap.set(id, {
          associateId: id,
          associateName: assoc.name || '',
          status: assoc.status || 'Active',
          present: 0,
          late: 0,
          absent: 0,
          totalSessions: 0,
          attendanceRate: 0,
        });
      }

      let batchPresent = 0;
      let batchLate = 0;
      let batchAbsent = 0;

      for (const sheet of sheets) {
        for (const entry of sheet.records || []) {
          const id = String(entry.associateId);
          let stats = associateMap.get(id);
          if (!stats) {
            stats = {
              associateId: id,
              associateName: entry.associateName || '',
              status: 'Active',
              present: 0,
              late: 0,
              absent: 0,
              totalSessions: 0,
              attendanceRate: 0,
            };
            associateMap.set(id, stats);
          }

          if (entry.status === 'Present') {
            stats.present += 1;
            batchPresent += 1;
          } else if (entry.status === 'Late') {
            stats.late += 1;
            batchLate += 1;
          } else if (entry.status === 'Absent') {
            stats.absent += 1;
            batchAbsent += 1;
          }
          stats.totalSessions += 1;
        }
      }

      const associates = Array.from(associateMap.values()).map((stats) => ({
        ...stats,
        attendanceRate: calcAttendanceRate(stats.present, stats.late, stats.totalSessions),
      }));

      const totalMarked = batchPresent + batchLate + batchAbsent;
      const batchSummary = {
        totalSessions: sheets.length,
        present: batchPresent,
        late: batchLate,
        absent: batchAbsent,
        attendanceRate: calcAttendanceRate(batchPresent, batchLate, totalMarked),
      };

      return res.status(200).json({ batchSummary, associates });
    } catch (err) {
      return next(err);
    }
  });

  async function handleUpsertAttendance(req, res, next) {
    try {
      const { batchId } = req.params;
      const date = req.params.date || req.body?.date;

      if (!isValidDateString(date)) {
        return res.status(400).json({ error: 'Valid date (YYYY-MM-DD) is required' });
      }

      const rawRecords = req.body?.records;
      if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
        return res.status(400).json({ error: 'records must be a non-empty array' });
      }

      const seenIds = new Set();
      const parsedEntries = [];

      for (const entry of rawRecords) {
        const resolvedId = entry?.associateId || entry?.studentId;
        if (!resolvedId || !mongoose.Types.ObjectId.isValid(resolvedId)) {
          return res.status(400).json({ error: 'Each record must include a valid associateId' });
        }
        const idStr = String(resolvedId);
        if (seenIds.has(idStr)) {
          return res.status(400).json({ error: `Duplicate associateId in payload: ${idStr}` });
        }
        seenIds.add(idStr);

        if (!ATTENDANCE_STATUSES.includes(entry?.status)) {
          return res.status(400).json({
            error: `Invalid attendance status "${entry?.status}". Allowed values: ${ATTENDANCE_STATUSES.join(', ')}`,
          });
        }

        parsedEntries.push({
          associateId: idStr,
          associateName: entry.associateName,
          status: entry.status,
          remarks: typeof entry.remarks === 'string' ? entry.remarks.trim() : '',
        });
      }

      const associateIds = parsedEntries.map((e) => e.associateId);
      const associates = await associateModel.find({
        _id: { $in: associateIds },
        batchId,
      });

      const associateById = new Map(associates.map((a) => [String(a._id), a]));

      for (const entry of parsedEntries) {
        const assoc = associateById.get(entry.associateId);
        if (!assoc) {
          return res.status(400).json({
            error: `Associate ${entry.associateId} does not belong to this batch`,
          });
        }
        const currentStatus = assoc.status || 'Active';
        if (currentStatus !== 'Active') {
          return res.status(400).json({
            error: `Associate ${assoc.name || entry.associateId} has status ${currentStatus}; only Active associates can be marked`,
          });
        }
      }

      const now = new Date();
      const summary = { present: 0, late: 0, absent: 0 };
      const normalizedRecords = parsedEntries.map((entry) => {
        const assoc = associateById.get(entry.associateId);
        if (entry.status === 'Present') summary.present += 1;
        else if (entry.status === 'Late') summary.late += 1;
        else if (entry.status === 'Absent') summary.absent += 1;

        return {
          associateId: entry.associateId,
          associateName: assoc.name || entry.associateName || '',
          status: entry.status,
          remarks: entry.remarks,
          markedBy: req.user._id,
          markedAt: now,
        };
      });

      const record = await attendanceModel.findOneAndUpdate(
        { batchId, date },
        {
          $set: {
            batchId,
            date,
            records: normalizedRecords,
            summary,
            markedBy: req.user._id,
          },
        },
        { new: true, upsert: true, runValidators: true }
      );

      return res.status(200).json({ record });
    } catch (err) {
      return next(err);
    }
  }

  router.put('/:date', requireRole('admin', 'trainer', 'ta'), handleUpsertAttendance);
  router.post('/', requireRole('admin', 'trainer', 'ta'), handleUpsertAttendance);

  return router;
}

export default createAttendanceRouter();
