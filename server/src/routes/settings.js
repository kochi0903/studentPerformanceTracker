import { Router } from 'express';
import { verifyFirebaseToken } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import Settings from '../models/Settings.js';

export function createSettingsRouter({
  authMiddleware = verifyFirebaseToken,
  settingsModel = Settings,
} = {}) {
  const router = Router();

  router.use(authMiddleware);

  router.get('/', async (req, res, next) => {
    try {
      const doc = await settingsModel.findOne({ key: 'workspace' });
      return res.status(200).json({
        settings: doc || {
          key: 'workspace',
          ratingRules: [],
          minTestsForSummary: 2,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.put('/', requireRole('admin', 'trainer'), async (req, res, next) => {
    try {
      const { ratingRules, minTestsForSummary } = req.body || {};
      const setFields = {
        updatedBy: req.user._id,
      };

      if (ratingRules !== undefined) {
        if (!Array.isArray(ratingRules)) {
          return res
            .status(400)
            .json({ error: 'ratingRules must be an array' });
        }
        setFields.ratingRules = ratingRules;
      }

      if (minTestsForSummary !== undefined) {
        const parsedMin = Number(minTestsForSummary);
        if (!Number.isFinite(parsedMin) || parsedMin < 1) {
          return res
            .status(400)
            .json({ error: 'minTestsForSummary must be >= 1' });
        }
        setFields.minTestsForSummary = parsedMin;
      }

      const settings = await settingsModel.findOneAndUpdate(
        { key: 'workspace' },
        {
          $set: setFields,
          $setOnInsert: { key: 'workspace' },
        },
        { upsert: true, new: true, runValidators: true }
      );

      return res.status(200).json({ settings });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

export default createSettingsRouter();
