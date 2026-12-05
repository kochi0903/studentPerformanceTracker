import { Router } from 'express';
import mongoose from 'mongoose';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireRole, requireBatchAccess } from '../middleware/rbac.js';
import Assessment, { ASSESSMENT_CATEGORIES } from '../models/Assessment.js';
import ScoreEntry from '../models/ScoreEntry.js';
import Associate from '../models/Associate.js';
import { MILESTONE_CODES } from '../models/Batch.js';

function toPlain(doc) {
  if (!doc) return null;
  return typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
}

function calcPercentage(score, maxScore) {
  if (!maxScore || maxScore <= 0) return 0;
  return Math.round((score / maxScore) * 1000) / 10;
}

function validateAssessmentPayload(raw = {}, { defaultCategory = null } = {}) {
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) {
    return { error: 'Assessment title is required' };
  }

  const category = raw.category || defaultCategory;
  if (!ASSESSMENT_CATEGORIES.includes(category)) {
    return {
      error: `Invalid category "${category}". Allowed values: ${ASSESSMENT_CATEGORIES.join(', ')}`,
    };
  }

  const maxScore = Number(raw.maxScore);
  if (!Number.isFinite(maxScore) || maxScore < 1) {
    return { error: 'maxScore must be a positive number >= 1' };
  }

  let milestoneCode = null;
  if (raw.milestoneCode !== undefined && raw.milestoneCode !== null && raw.milestoneCode !== '') {
    if (!MILESTONE_CODES.includes(raw.milestoneCode)) {
      return {
        error: `Invalid milestoneCode "${raw.milestoneCode}". Allowed values: ${MILESTONE_CODES.join(', ')}`,
      };
    }
    milestoneCode = raw.milestoneCode;
  }

  let week;
  if (raw.week !== undefined && raw.week !== null && raw.week !== '') {
    const parsedWeek = Number(raw.week);
    if (!Number.isFinite(parsedWeek) || parsedWeek < 1) {
      return { error: 'week must be a number >= 1' };
    }
    week = parsedWeek;
  }

  let date = new Date();
  if (raw.date !== undefined && raw.date !== null && raw.date !== '') {
    const parsedDate = new Date(raw.date);
    if (Number.isNaN(parsedDate.getTime())) {
      return { error: 'Invalid assessment date' };
    }
    date = parsedDate;
  }

  return {
    data: {
      title,
      category,
      milestoneCode,
      ...(week !== undefined ? { week } : {}),
      maxScore,
      date,
    },
  };
}

export function createAssessmentsRouter({
  authMiddleware = verifyFirebaseToken,
  assessmentModel = Assessment,
  scoreEntryModel = ScoreEntry,
  associateModel = Associate,
} = {}) {
  const router = Router({ mergeParams: true });

  router.use(authMiddleware);
  router.use(requireBatchAccess('batchId'));

  router.get('/', async (req, res, next) => {
    try {
      const { batchId } = req.params;
      const { category, milestoneCode } = req.query || {};
      const query = { batchId };

      if (category !== undefined && category !== '') {
        if (!ASSESSMENT_CATEGORIES.includes(category)) {
          return res.status(400).json({ error: `Invalid category filter "${category}"` });
        }
        query.category = category;
      }

      if (milestoneCode !== undefined && milestoneCode !== '') {
        if (!MILESTONE_CODES.includes(milestoneCode)) {
          return res.status(400).json({ error: `Invalid milestoneCode filter "${milestoneCode}"` });
        }
        query.milestoneCode = milestoneCode;
      }

      const docs = await assessmentModel.find(query).sort({ date: -1, createdAt: -1 });
      const assessmentIds = docs.map((d) => d._id);

      const scoreEntries =
        assessmentIds.length > 0
          ? await scoreEntryModel.find({ assessmentId: { $in: assessmentIds }, batchId })
          : [];

      const statsByAssessment = new Map();
      for (const entry of scoreEntries) {
        const key = String(entry.assessmentId);
        let stat = statsByAssessment.get(key);
        if (!stat) {
          stat = { count: 0, pctSum: 0 };
          statsByAssessment.set(key, stat);
        }
        const pct =
          typeof entry.percentage === 'number' && Number.isFinite(entry.percentage)
            ? entry.percentage
            : calcPercentage(entry.score, entry.maxScore);
        stat.count += 1;
        stat.pctSum += pct;
      }

      const assessments = docs.map((doc) => {
        const plain = toPlain(doc);
        const stat = statsByAssessment.get(String(plain._id));
        const entryCount = stat ? stat.count : 0;
        const averagePercentage =
          entryCount > 0 ? Math.round((stat.pctSum / entryCount) * 10) / 10 : null;
        return {
          ...plain,
          entryCount,
          averagePercentage,
        };
      });

      return res.status(200).json({ assessments });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:assessmentId', async (req, res, next) => {
    try {
      const { batchId, assessmentId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(assessmentId)) {
        return res.status(400).json({ error: 'Invalid assessment ID' });
      }

      const assessment = await assessmentModel.findOne({ _id: assessmentId, batchId });
      if (!assessment) {
        return res.status(404).json({ error: 'Assessment not found' });
      }

      const [entries, associates] = await Promise.all([
        scoreEntryModel.find({ assessmentId, batchId }),
        associateModel.find({ batchId }),
      ]);

      const assocMap = new Map(associates.map((a) => [String(a._id), toPlain(a)]));

      const scores = entries.map((entry) => {
        const plain = toPlain(entry);
        const assoc = assocMap.get(String(plain.associateId));
        return {
          ...plain,
          associateName: assoc?.name || '',
          associateStatus: assoc?.status || 'Active',
          associateCode: assoc?.associateCode || '',
        };
      });

      return res.status(200).json({ assessment: toPlain(assessment), scores });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', requireRole('admin', 'trainer', 'ta'), async (req, res, next) => {
    try {
      const { batchId } = req.params;
      const { error, data } = validateAssessmentPayload(req.body);
      if (error) {
        return res.status(400).json({ error });
      }

      const created = await assessmentModel.create({
        ...data,
        batchId,
        source: 'manual',
        uploadedBy: req.user._id,
      });

      return res.status(201).json({ assessment: toPlain(created) });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:assessmentId', requireRole('admin', 'trainer', 'ta'), async (req, res, next) => {
    try {
      const { batchId, assessmentId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(assessmentId)) {
        return res.status(400).json({ error: 'Invalid assessment ID' });
      }

      const assessment = await assessmentModel.findOne({ _id: assessmentId, batchId });
      if (!assessment) {
        return res.status(404).json({ error: 'Assessment not found' });
      }

      await scoreEntryModel.deleteMany({ assessmentId, batchId });
      await assessmentModel.deleteOne({ _id: assessmentId, batchId });

      return res.status(200).json({ deleted: true, assessmentId });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/:assessmentId/scores', requireRole('admin', 'trainer', 'ta'), async (req, res, next) => {
    try {
      const { batchId, assessmentId } = req.params;
      if (!mongoose.Types.ObjectId.isValid(assessmentId)) {
        return res.status(400).json({ error: 'Invalid assessment ID' });
      }

      const assessment = await assessmentModel.findOne({ _id: assessmentId, batchId });
      if (!assessment) {
        return res.status(404).json({ error: 'Assessment not found' });
      }

      const rawEntries = req.body?.entries;
      if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
        return res.status(400).json({ error: 'entries must be a non-empty array' });
      }

      const seenIds = new Set();
      const parsedEntries = [];
      for (const entry of rawEntries) {
        const assocId = entry?.associateId;
        if (!assocId || !mongoose.Types.ObjectId.isValid(assocId)) {
          return res.status(400).json({ error: 'Each entry must include a valid associateId' });
        }
        const idStr = String(assocId);
        if (seenIds.has(idStr)) {
          return res.status(400).json({ error: `Duplicate associateId in payload: ${idStr}` });
        }
        seenIds.add(idStr);

        if (entry.score === undefined || entry.score === null || entry.score === '') {
          return res.status(400).json({ error: `Score is required for associate ${idStr}` });
        }
        const score = Number(entry.score);
        if (!Number.isFinite(score) || score < 0 || score > assessment.maxScore) {
          return res.status(400).json({
            error: `Score for associate ${idStr} must be between 0 and ${assessment.maxScore}`,
          });
        }

        parsedEntries.push({
          associateId: idStr,
          score,
          remarks: typeof entry.remarks === 'string' ? entry.remarks.trim() : '',
        });
      }

      const associateIds = parsedEntries.map((e) => e.associateId);
      const associates = await associateModel.find({
        _id: { $in: associateIds },
        batchId,
      });
      const assocById = new Map(associates.map((a) => [String(a._id), toPlain(a)]));

      for (const entry of parsedEntries) {
        const assoc = assocById.get(entry.associateId);
        if (!assoc) {
          return res.status(400).json({
            error: `Associate ${entry.associateId} does not belong to this batch`,
          });
        }
        const status = assoc.status || 'Active';
        if (status !== 'Active') {
          return res.status(400).json({
            error: `Associate ${assoc.name || entry.associateId} has status ${status}; only Active associates can be scored`,
          });
        }
      }

      const scores = [];
      for (const entry of parsedEntries) {
        const percentage = calcPercentage(entry.score, assessment.maxScore);
        const saved = await scoreEntryModel.findOneAndUpdate(
          { assessmentId, associateId: entry.associateId },
          {
            $set: {
              batchId,
              assessmentId,
              associateId: entry.associateId,
              score: entry.score,
              maxScore: assessment.maxScore,
              percentage,
              remarks: entry.remarks,
              enteredBy: req.user._id,
            },
          },
          { upsert: true, new: true, runValidators: true }
        );
        scores.push(toPlain(saved));
      }

      return res.status(200).json({ assessment: toPlain(assessment), scores });
    } catch (err) {
      return next(err);
    }
  });

  router.post(
    '/import',
    requireRole('admin', 'manager', 'batch_coordinator', 'trainer', 'ta'),
    async (req, res, next) => {
      try {
        const { batchId } = req.params;
        const { assessment: rawAssessment, rows } = req.body || {};

        const { error, data: assessmentData } = validateAssessmentPayload(rawAssessment, {
          defaultCategory: 'weekly_practice',
        });
        if (error) {
          return res.status(400).json({ error });
        }

        if (!Array.isArray(rows) || rows.length === 0) {
          return res.status(400).json({ error: 'rows must be a non-empty array' });
        }

        const batchAssociates = await associateModel.find({ batchId });
        const byId = new Map();
        const byCode = new Map();
        const byEmail = new Map();
        const byName = new Map();

        for (const rawAssoc of batchAssociates) {
          const assoc = toPlain(rawAssoc);
          byId.set(String(assoc._id), assoc);
          if (assoc.associateCode) {
            byCode.set(String(assoc.associateCode).trim().toLowerCase(), assoc);
          }
          if (assoc.email) {
            byEmail.set(String(assoc.email).trim().toLowerCase(), assoc);
          }
          if (assoc.name) {
            byName.set(String(assoc.name).trim().toLowerCase(), assoc);
          }
        }

        const skippedRows = [];
        const validRows = [];

        for (let idx = 0; idx < rows.length; idx += 1) {
          const row = rows[idx] || {};
          const rowNum = row.rowNumber ?? idx + 1;

          let matched = null;
          if (row.associateId && byId.has(String(row.associateId))) {
            matched = byId.get(String(row.associateId));
          } else if (row.associateCode) {
            matched = byCode.get(String(row.associateCode).trim().toLowerCase()) || null;
          } else if (row.email) {
            matched = byEmail.get(String(row.email).trim().toLowerCase()) || null;
          }
          if (!matched && row.name) {
            matched = byName.get(String(row.name).trim().toLowerCase()) || null;
          }

          if (!matched) {
            skippedRows.push({
              rowNumber: rowNum,
              name: row.name || '',
              reason: 'unknown',
            });
            continue;
          }

          const assocStatus = matched.status || 'Active';
          if (assocStatus !== 'Active') {
            skippedRows.push({
              rowNumber: rowNum,
              associateId: String(matched._id),
              name: matched.name || row.name || '',
              reason: assocStatus,
            });
            continue;
          }

          let rowMaxScore = assessmentData.maxScore;
          if (row.maxScore !== undefined && row.maxScore !== null && row.maxScore !== '') {
            const parsedMax = Number(row.maxScore);
            if (!Number.isFinite(parsedMax) || parsedMax < 1) {
              return res.status(400).json({
                error: `Row ${rowNum}: maxScore must be a positive number >= 1`,
              });
            }
            rowMaxScore = parsedMax;
          }

          if (row.score === undefined || row.score === null || row.score === '') {
            return res.status(400).json({
              error: `Row ${rowNum}: score is required`,
            });
          }
          const score = Number(row.score);
          if (!Number.isFinite(score) || score < 0 || score > rowMaxScore) {
            return res.status(400).json({
              error: `Row ${rowNum}: score (${row.score}) must be between 0 and ${rowMaxScore}`,
            });
          }

          let percentage;
          if (row.percentage !== undefined && row.percentage !== null && row.percentage !== '') {
            const cleaned = String(row.percentage).replace(/%/g, '').trim();
            const parsedPct = Number(cleaned);
            if (!Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 100) {
              return res.status(400).json({
                error: `Row ${rowNum}: percentage (${row.percentage}) must be between 0 and 100`,
              });
            }
            percentage = Math.round(parsedPct * 10) / 10;
          } else {
            percentage = calcPercentage(score, rowMaxScore);
          }

          validRows.push({
            associateId: String(matched._id),
            score,
            maxScore: rowMaxScore,
            percentage,
            remarks: typeof row.remarks === 'string' ? row.remarks.trim() : '',
            branchName: typeof row.branchName === 'string' ? row.branchName.trim() : '',
            reportBatchName:
              typeof row.reportBatchName === 'string' ? row.reportBatchName.trim() : '',
            testDuration: typeof row.testDuration === 'string' ? row.testDuration.trim() : '',
            testStatus: typeof row.testStatus === 'string' ? row.testStatus.trim() : '',
          });
        }

        const created = await assessmentModel.create({
          ...assessmentData,
          batchId,
          source: 'excel_upload',
          uploadedBy: req.user._id,
        });

        const upsertedAssociateIds = new Set();
        for (const item of validRows) {
          await scoreEntryModel.findOneAndUpdate(
            { assessmentId: created._id, associateId: item.associateId },
            {
              $set: {
                batchId,
                assessmentId: created._id,
                associateId: item.associateId,
                score: item.score,
                maxScore: item.maxScore,
                percentage: item.percentage,
                remarks: item.remarks,
                branchName: item.branchName,
                reportBatchName: item.reportBatchName,
                testDuration: item.testDuration,
                testStatus: item.testStatus,
                enteredBy: req.user._id,
              },
            },
            { upsert: true, new: true, runValidators: true }
          );
          upsertedAssociateIds.add(item.associateId);
        }

        return res.status(201).json({
          assessment: toPlain(created),
          importedCount: upsertedAssociateIds.size,
          skippedCount: skippedRows.length,
          skippedRows,
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}

export default createAssessmentsRouter();
