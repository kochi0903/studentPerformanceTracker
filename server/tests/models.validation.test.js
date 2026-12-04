import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  User,
  Batch,
  Associate,
  AttendanceRecord,
  Assessment,
  ScoreEntry,
  LiveSession,
  WeeklyEntry,
} from '../src/models/index.js';

const oid = () => new mongoose.Types.ObjectId();

describe('Phase 1 Plan 02: Core Mongoose Models & Validation', () => {
  it('Test 1: All 8 models export from server/src/models/index.js', () => {
    const models = {
      User,
      Batch,
      Associate,
      AttendanceRecord,
      Assessment,
      ScoreEntry,
      LiveSession,
      WeeklyEntry,
    };

    for (const [name, model] of Object.entries(models)) {
      assert.ok(model, `${name} should be exported`);
      assert.equal(typeof model, 'function', `${name} should be a Mongoose model`);
      assert.ok(model.schema, `${name} should expose a Mongoose schema`);
    }
  });

  it('Test 2: User validates 5-role enum and defaults to trainer with empty assignedBatchIds', () => {
    const validRoles = ['admin', 'manager', 'batch_coordinator', 'trainer', 'ta'];
    for (const role of validRoles) {
      const user = new User({ email: `${role}@example.com`, role });
      assert.equal(user.validateSync(), undefined, `Role ${role} should be valid`);
    }

    const defaultUser = new User({ email: 'default@example.com' });
    assert.equal(defaultUser.validateSync(), undefined);
    assert.equal(defaultUser.role, 'trainer');
    assert.deepEqual(defaultUser.assignedBatchIds, []);
    assert.equal(defaultUser.isActive, true);

    const invalidUser = new User({ email: 'bad@example.com', role: 'superadmin' });
    const err = invalidUser.validateSync();
    assert.ok(err?.errors?.role, 'Invalid role should fail validation');
  });

  it('Test 3: Batch defaults milestones to MS-01..MS-03, currentWeek to 1, and minTestsForSummary to 2', () => {
    const batch = new Batch({ name: 'Cohort Alpha' });
    assert.equal(batch.validateSync(), undefined);
    assert.deepEqual(
      batch.milestones.map((m) => ({ code: m.code, enabled: m.enabled })),
      [
        { code: 'MS-01', enabled: true },
        { code: 'MS-02', enabled: true },
        { code: 'MS-03', enabled: true },
      ]
    );
    assert.equal(batch.currentMilestone, 'MS-01');
    assert.equal(batch.currentWeek, 1);
    assert.equal(batch.minTestsForSummary, 2);
    assert.equal(batch.isArchived, false);

    const invalidBatch = new Batch({
      name: 'Bad Batch',
      currentMilestone: 'MS-99',
      currentWeek: 0,
    });
    const err = invalidBatch.validateSync();
    assert.ok(err?.errors?.currentMilestone);
    assert.ok(err?.errors?.currentWeek);
  });

  it('Test 4: Associate defaults status to Active and rejects invalid statuses', () => {
    const associate = new Associate({
      batchId: oid(),
      name: 'Ada Lovelace',
    });
    assert.equal(associate.validateSync(), undefined);
    assert.equal(associate.status, 'Active');

    for (const status of ['Active', 'Quit', 'Failed']) {
      const doc = new Associate({ batchId: oid(), name: 'Test', status });
      assert.equal(doc.validateSync(), undefined);
    }

    const invalidAssociate = new Associate({
      batchId: oid(),
      name: 'Invalid Status',
      status: 'Graduated',
    });
    const err = invalidAssociate.validateSync();
    assert.ok(err?.errors?.status, 'Invalid associate status should fail validation');
  });

  it('Test 5: AttendanceRecord accepts Present/Late/Absent, rejects leave, and declares unique (batchId, date) index', () => {
    const validRecord = new AttendanceRecord({
      batchId: oid(),
      date: '2026-12-04',
      records: [
        { associateId: oid(), associateName: 'A', status: 'Present' },
        { associateId: oid(), associateName: 'B', status: 'Late' },
        { associateId: oid(), associateName: 'C', status: 'Absent' },
      ],
    });
    assert.equal(validRecord.validateSync(), undefined);

    const invalidMarker = new AttendanceRecord({
      batchId: oid(),
      date: '2026-12-04',
      records: [{ associateId: oid(), associateName: 'A', status: 'leave' }],
    });
    const err = invalidMarker.validateSync();
    assert.ok(
      err?.errors?.['records.0.status'],
      'Status "leave" should be rejected'
    );

    const indexes = AttendanceRecord.schema.indexes();
    const hasUniqueBatchDate = indexes.some(
      ([fields, options]) =>
        fields.batchId === 1 && fields.date === 1 && options?.unique === true
    );
    assert.equal(
      hasUniqueBatchDate,
      true,
      'AttendanceRecord must declare unique index on (batchId, date)'
    );
  });

  it('Test 6: Assessment and ScoreEntry validate categories/scores and ScoreEntry declares unique (assessmentId, associateId) index', () => {
    const categories = [
      'weekly_practice',
      'weekly_assessment',
      'milestone_mock',
      'milestone_exam',
    ];
    for (const category of categories) {
      const assessment = new Assessment({
        batchId: oid(),
        title: `Test ${category}`,
        category,
        maxScore: 100,
      });
      assert.equal(assessment.validateSync(), undefined);
    }

    const badAssessment = new Assessment({
      batchId: oid(),
      title: 'Bad Category',
      category: 'pop_quiz',
      maxScore: 0,
    });
    const assessmentErr = badAssessment.validateSync();
    assert.ok(assessmentErr?.errors?.category);
    assert.ok(assessmentErr?.errors?.maxScore);

    const scoreEntry = new ScoreEntry({
      batchId: oid(),
      assessmentId: oid(),
      associateId: oid(),
      score: 85,
      maxScore: 100,
      percentage: 85,
    });
    assert.equal(scoreEntry.validateSync(), undefined);

    const badScore = new ScoreEntry({
      batchId: oid(),
      assessmentId: oid(),
      associateId: oid(),
      score: -1,
      maxScore: 100,
      percentage: 120,
    });
    const scoreErr = badScore.validateSync();
    assert.ok(scoreErr?.errors?.score);
    assert.ok(scoreErr?.errors?.percentage);

    const indexes = ScoreEntry.schema.indexes();
    const hasUniqueAssessmentAssociate = indexes.some(
      ([fields, options]) =>
        fields.assessmentId === 1 &&
        fields.associateId === 1 &&
        options?.unique === true
    );
    assert.equal(
      hasUniqueAssessmentAssociate,
      true,
      'ScoreEntry must declare unique index on (assessmentId, associateId)'
    );
  });

  it('Test 7: LiveSession and WeeklyEntry validate v1 ordinal ratings', () => {
    const session = new LiveSession({
      batchId: oid(),
      week: 1,
      status: 'active',
      presentAssociateIds: [oid()],
    });
    assert.equal(session.validateSync(), undefined);

    const ratings = ['Need Support', 'Average', 'Good', 'Outstanding'];
    for (const rating of ratings) {
      const entry = new WeeklyEntry({
        associateId: oid(),
        batchId: oid(),
        sessionId: session._id,
        week: 1,
        rating,
      });
      assert.equal(entry.validateSync(), undefined);
    }

    const badEntry = new WeeklyEntry({
      associateId: oid(),
      batchId: oid(),
      week: 1,
      rating: 'Excellent',
    });
    const err = badEntry.validateSync();
    assert.ok(err?.errors?.rating, 'Invalid ordinal rating should be rejected');
  });
});
