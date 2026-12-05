import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import healthRouter from './routes/health.js';
import { createAuthRouter } from './routes/auth.js';
import { createAdminUsersRouter } from './routes/adminUsers.js';
import { createBatchesRouter } from './routes/batches.js';
import { createAssociatesRouter } from './routes/associates.js';
import { createAssociateSummaryRouter } from './routes/associateSummary.js';
import { createSessionsRouter } from './routes/sessions.js';
import { createWeeklyEntriesRouter } from './routes/weeklyEntries.js';
import { createAttendanceRouter } from './routes/attendance.js';
import { createAssessmentsRouter } from './routes/assessments.js';
import { createSettingsRouter } from './routes/settings.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

export function createApp({
  authMiddleware,
  userModel,
  batchModel,
  associateModel,
  liveSessionModel,
  weeklyEntryModel,
  attendanceModel,
  assessmentModel,
  scoreEntryModel,
  settingsModel,
} = {}) {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: process.env.CLIENT_URL || 'http://localhost:5173',
      credentials: true,
    })
  );
  app.use(express.json());

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  app.use('/api/health', healthRouter);
  app.use('/api/auth', createAuthRouter(authMiddleware));
  app.use('/api/admin/users', createAdminUsersRouter({ authMiddleware, userModel, batchModel }));
  app.use('/api/batches', createBatchesRouter({ authMiddleware, batchModel, userModel }));
  app.use(
    '/api/batches/:batchId/associates',
    createAssociateSummaryRouter({
      authMiddleware,
      batchModel,
      associateModel,
      assessmentModel,
      scoreEntryModel,
      attendanceModel,
      weeklyEntryModel,
      settingsModel,
    })
  );
  app.use(
    '/api/batches/:batchId/associates',
    createAssociatesRouter({ authMiddleware, associateModel, weeklyEntryModel })
  );
  app.use(
    '/api/batches/:batchId/sessions',
    createSessionsRouter({ authMiddleware, liveSessionModel, associateModel })
  );
  app.use(
    '/api/batches/:batchId/weekly-entries',
    createWeeklyEntriesRouter({ authMiddleware, weeklyEntryModel, associateModel })
  );
  app.use(
    '/api/batches/:batchId/attendance',
    createAttendanceRouter({ authMiddleware, attendanceModel, associateModel })
  );
  app.use(
    '/api/batches/:batchId/assessments',
    createAssessmentsRouter({ authMiddleware, assessmentModel, scoreEntryModel, associateModel })
  );
  app.use('/api/settings', createSettingsRouter({ authMiddleware, settingsModel }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export default createApp;
