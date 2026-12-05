import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';
import { computeAssociateSummary } from '../src/utils/summaryCalculator.js';

function makeQueryResult(items) {
  let list = [...items];
  const queryObj = {
    sort(sortSpec = {}) {
      const entries = Object.entries(sortSpec);
      list.sort((a, b) => {
        for (const [field, dir] of entries) {
          const av = a[field];
          const bv = b[field];
          if (av === bv) continue;
          if (av instanceof Date || bv instanceof Date) {
            const diff = new Date(av) - new Date(bv);
            if (diff !== 0) return dir === -1 ? -diff : diff;
          } else if (typeof av === 'number' && typeof bv === 'number') {
            if (av !== bv) return dir === -1 ? bv - av : av - bv;
          } else {
            const cmp = String(av ?? '').localeCompare(String(bv ?? ''));
            if (cmp !== 0) return dir === -1 ? -cmp : cmp;
          }
        }
        return 0;
      });
      return queryObj;
    },
    then(resolve, reject) {
      return Promise.resolve(list).then(resolve, reject);
    },
  };
  return queryObj;
}

function matchesCondition(doc, cond = {}) {
  for (const [key, val] of Object.entries(cond)) {
    const docVal = doc[key];

    if (key === '_id' || key.endsWith('Id')) {
      if (String(docVal) !== String(val)) return false;
      continue;
    }

    if (docVal !== val) {
      return false;
    }
  }
  return true;
}

function createInMemoryModel(defaultsFn) {
  const store = [];

  return {
    store,
    find(query = {}) {
      const matches = store.filter((d) => matchesCondition(d, query)).map((d) => ({ ...d }));
      return makeQueryResult(matches);
    },
    async findOne(query = {}) {
      const match = store.find((d) => matchesCondition(d, query));
      return match ? { ...match } : null;
    },
    async findById(id) {
      const match = store.find((d) => String(d._id) === String(id));
      return match ? { ...match } : null;
    },
    async create(data) {
      const record = {
        _id: String(data._id || new mongoose.Types.ObjectId()),
        ...defaultsFn(data),
        createdAt: data.createdAt || new Date(),
        updatedAt: data.updatedAt || new Date(),
      };
      store.push(record);
      return { ...record };
    },
  };
}

describe('Associate Summary API (threshold, Active-only pool, attendance, ratings, RBAC)', () => {
  let server;
  let baseUrl;
  let usersByToken;
  let batchModel;
  let associateModel;
  let assessmentModel;
  let scoreEntryModel;
  let attendanceModel;
  let weeklyEntryModel;
  let settingsModel;

  const batchAId = String(new mongoose.Types.ObjectId());
  const batchBId = String(new mongoose.Types.ObjectId());

  const active1Id = String(new mongoose.Types.ObjectId());
  const active2Id = String(new mongoose.Types.ObjectId());
  const active3Id = String(new mongoose.Types.ObjectId());
  const quitAssocId = String(new mongoose.Types.ObjectId());
  const failedAssocId = String(new mongoose.Types.ObjectId());
  const lowTestsAssocId = String(new mongoose.Types.ObjectId());

  before(async () => {
    usersByToken = new Map([
      [
        'admin-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'admin-token',
          role: 'admin',
          name: 'Admin',
          assignedBatchIds: [],
          isActive: true,
        },
      ],
      [
        'manager-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'manager-token',
          role: 'manager',
          name: 'Manager',
          assignedBatchIds: [],
          isActive: true,
        },
      ],
      [
        'coord-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'coord-token',
          role: 'batch_coordinator',
          name: 'Coord',
          assignedBatchIds: [batchAId],
          isActive: true,
        },
      ],
      [
        'trainer-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'trainer-token',
          role: 'trainer',
          name: 'Trainer',
          assignedBatchIds: [batchAId],
          isActive: true,
        },
      ],
      [
        'ta-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'ta-token',
          role: 'ta',
          name: 'TA',
          assignedBatchIds: [batchAId],
          isActive: true,
        },
      ],
      [
        'unassigned-coord-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'unassigned-coord-token',
          role: 'batch_coordinator',
          name: 'Other Coord',
          assignedBatchIds: [batchBId],
          isActive: true,
        },
      ],
      [
        'unassigned-trainer-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'unassigned-trainer-token',
          role: 'trainer',
          name: 'Other Trainer',
          assignedBatchIds: [batchBId],
          isActive: true,
        },
      ],
      [
        'unassigned-ta-token',
        {
          _id: String(new mongoose.Types.ObjectId()),
          firebaseUid: 'unassigned-ta-token',
          role: 'ta',
          name: 'Other TA',
          assignedBatchIds: [batchBId],
          isActive: true,
        },
      ],
    ]);

    batchModel = createInMemoryModel((d) => ({
      name: d.name || 'Batch',
      minTestsForSummary: d.minTestsForSummary,
    }));

    associateModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      name: d.name,
      email: d.email || '',
      associateCode: d.associateCode || '',
      status: d.status || 'Active',
      statusReason: d.statusReason || '',
      statusMilestone: d.statusMilestone || null,
    }));

    assessmentModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      title: d.title,
      category: d.category,
      milestoneCode: d.milestoneCode || null,
      week: d.week ?? null,
      maxScore: d.maxScore || 100,
      date: d.date || new Date(),
    }));

    scoreEntryModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      assessmentId: String(d.assessmentId),
      associateId: String(d.associateId),
      score: d.score,
      maxScore: d.maxScore || 100,
      percentage: d.percentage,
    }));

    attendanceModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      date: d.date,
      records: d.records || [],
    }));

    weeklyEntryModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      associateId: String(d.associateId),
      week: d.week,
      rating: d.rating,
      notes: d.notes || '',
      starFlag: Boolean(d.starFlag),
    }));

    settingsModel = createInMemoryModel((d) => ({
      key: d.key || 'workspace',
      minTestsForSummary: d.minTestsForSummary ?? 2,
    }));

    const authMiddleware = createAuthMiddleware({
      verifyToken: async (token) => {
        if (!usersByToken.has(token)) throw new Error('Invalid token');
        return { uid: token, email: `${token}@example.com`, name: token };
      },
      userModel: {
        async findOne(query) {
          const uid = query?.$or?.[0]?.firebaseUid || query?.firebaseUid;
          return usersByToken.get(uid) || null;
        },
      },
    });

    const app = createApp({
      authMiddleware,
      batchModel,
      associateModel,
      assessmentModel,
      scoreEntryModel,
      attendanceModel,
      weeklyEntryModel,
      settingsModel,
    });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function request(path, token = 'admin-token') {
    const res = await fetch(`${baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await res.json();
    return { status: res.status, body };
  }

  beforeEach(async () => {
    batchModel.store.length = 0;
    associateModel.store.length = 0;
    assessmentModel.store.length = 0;
    scoreEntryModel.store.length = 0;
    attendanceModel.store.length = 0;
    weeklyEntryModel.store.length = 0;
    settingsModel.store.length = 0;

    await settingsModel.create({ key: 'workspace', minTestsForSummary: 2 });
    await batchModel.create({ _id: batchAId, name: 'Batch Alpha', minTestsForSummary: 2 });
    await batchModel.create({ _id: batchBId, name: 'Batch Beta', minTestsForSummary: 2 });

    await associateModel.create({ _id: active1Id, batchId: batchAId, name: 'Alice Active', status: 'Active' });
    await associateModel.create({ _id: active2Id, batchId: batchAId, name: 'Bob Active', status: 'Active' });
    await associateModel.create({ _id: active3Id, batchId: batchAId, name: 'Cara Active', status: 'Active' });
    await associateModel.create({ _id: lowTestsAssocId, batchId: batchAId, name: 'Dan LowTests', status: 'Active' });
    await associateModel.create({
      _id: quitAssocId,
      batchId: batchAId,
      name: 'Eve Quit',
      status: 'Quit',
      statusReason: 'Personal reasons',
      statusMilestone: 'MS-01',
    });
    await associateModel.create({
      _id: failedAssocId,
      batchId: batchAId,
      name: 'Frank Failed',
      status: 'Failed',
      statusReason: 'Did not pass MS-01',
      statusMilestone: 'MS-01',
    });
  });

  it('Test 1: returns 400 on invalid associateId/batchId and 404 when associate or batch does not exist', async () => {
    const badAssoc = await request(`/api/batches/${batchAId}/associates/not-an-object-id/summary`);
    assert.equal(badAssoc.status, 400);

    const badBatch = await request(`/api/batches/bad-id/associates/${active1Id}/summary`);
    assert.equal(badBatch.status, 400);

    const missingId = String(new mongoose.Types.ObjectId());
    const missingAssoc = await request(`/api/batches/${batchAId}/associates/${missingId}/summary`);
    assert.equal(missingAssoc.status, 404);

    const missingBatch = await request(`/api/batches/${missingId}/associates/${active1Id}/summary`);
    assert.equal(missingBatch.status, 404);
  });

  it('Test 2: returns Insufficient Data (thresholdMet: false) when testsTaken < requiredTests while preserving attendance & weeklyRatings', async () => {
    const a1 = await assessmentModel.create({
      batchId: batchAId,
      title: 'Week 1 Practice',
      category: 'weekly_practice',
      week: 1,
      maxScore: 100,
      date: new Date('2026-11-01'),
    });

    await scoreEntryModel.create({
      batchId: batchAId,
      assessmentId: a1._id,
      associateId: lowTestsAssocId,
      score: 78,
      maxScore: 100,
      percentage: 78,
    });

    await attendanceModel.create({
      batchId: batchAId,
      date: '2026-11-01',
      records: [
        { associateId: lowTestsAssocId, status: 'Present' },
        { associateId: active1Id, status: 'Present' },
      ],
    });
    await attendanceModel.create({
      batchId: batchAId,
      date: '2026-11-02',
      records: [
        { associateId: lowTestsAssocId, status: 'Late' },
        { associateId: active1Id, status: 'Absent' },
      ],
    });
    await attendanceModel.create({
      batchId: batchAId,
      date: '2026-11-03',
      records: [
        { associateId: lowTestsAssocId, status: 'Absent' },
        { associateId: active1Id, status: 'Present' },
      ],
    });

    await weeklyEntryModel.create({
      batchId: batchAId,
      associateId: lowTestsAssocId,
      week: 2,
      rating: 'Good',
      notes: 'Solid effort',
      starFlag: true,
    });
    await weeklyEntryModel.create({
      batchId: batchAId,
      associateId: lowTestsAssocId,
      week: 1,
      rating: 'Average',
      notes: 'Warming up',
      starFlag: false,
    });

    const { status, body } = await request(`/api/batches/${batchAId}/associates/${lowTestsAssocId}/summary`);
    assert.equal(status, 200);
    assert.equal(body.thresholdMet, false);
    assert.equal(body.testsTaken, 1);
    assert.equal(body.requiredTests, 2);
    assert.equal(body.remainingTests, 1);
    assert.equal(body.batchComparison, null);
    assert.deepEqual(body.categoryBreakdown, []);
    assert.deepEqual(body.progression, []);
    assert.deepEqual(body.strengths, []);
    assert.deepEqual(body.focusAreas, []);

    assert.equal(body.attendance.present, 1);
    assert.equal(body.attendance.late, 1);
    assert.equal(body.attendance.absent, 1);
    assert.equal(body.attendance.totalSessions, 3);
    assert.equal(body.attendance.attendanceRate, 66.7);
    assert.equal(body.attendance.batchAttendanceRate, 66.7);

    assert.equal(body.weeklyRatings.length, 2);
    assert.equal(body.weeklyRatings[0].week, 1);
    assert.equal(body.weeklyRatings[0].rating, 'Average');
    assert.equal(body.weeklyRatings[1].week, 2);
    assert.equal(body.weeklyRatings[1].rating, 'Good');
    assert.equal(body.weeklyRatings[1].starFlag, true);
  });

  it('Test 3: returns unlocked summary across all 4 assessment categories with rank, percentile, categoryBreakdown, progression, strengths & focusAreas', async () => {
    const a1 = await assessmentModel.create({
      batchId: batchAId,
      title: 'Week 1 Practice',
      category: 'weekly_practice',
      week: 1,
      maxScore: 100,
      date: new Date('2026-11-01'),
    });
    const a2 = await assessmentModel.create({
      batchId: batchAId,
      title: 'Week 2 Assessment',
      category: 'weekly_assessment',
      week: 2,
      maxScore: 100,
      date: new Date('2026-11-08'),
    });
    const a3 = await assessmentModel.create({
      batchId: batchAId,
      title: 'MS-01 Mock 1',
      category: 'milestone_mock',
      milestoneCode: 'MS-01',
      maxScore: 100,
      date: new Date('2026-11-15'),
    });
    const a4 = await assessmentModel.create({
      batchId: batchAId,
      title: 'MS-01 Exam',
      category: 'milestone_exam',
      milestoneCode: 'MS-01',
      maxScore: 100,
      date: new Date('2026-11-22'),
    });

    // Active1 (Alice): 90, 92, 88, 94 -> avg 91.0 (rank 1)
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a1._id, associateId: active1Id, score: 90, maxScore: 100, percentage: 90 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a2._id, associateId: active1Id, score: 92, maxScore: 100, percentage: 92 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a3._id, associateId: active1Id, score: 88, maxScore: 100, percentage: 88 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a4._id, associateId: active1Id, score: 94, maxScore: 100, percentage: 94 });

    // Active2 (Bob): 70, 72, 74, 76 -> avg 73.0 (rank 2)
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a1._id, associateId: active2Id, score: 70, maxScore: 100, percentage: 70 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a2._id, associateId: active2Id, score: 72, maxScore: 100, percentage: 72 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a3._id, associateId: active2Id, score: 74, maxScore: 100, percentage: 74 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a4._id, associateId: active2Id, score: 76, maxScore: 100, percentage: 76 });

    // Active3 (Cara): 60, 62 -> avg 61.0 (rank 3)
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a1._id, associateId: active3Id, score: 60, maxScore: 100, percentage: 60 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a2._id, associateId: active3Id, score: 62, maxScore: 100, percentage: 62 });

    await attendanceModel.create({
      batchId: batchAId,
      date: '2026-11-01',
      records: [
        { associateId: active1Id, status: 'Present' },
        { associateId: active2Id, status: 'Absent' },
        { associateId: active3Id, status: 'Absent' },
      ],
    });

    const { status, body } = await request(`/api/batches/${batchAId}/associates/${active1Id}/summary`);
    assert.equal(status, 200);
    assert.equal(body.thresholdMet, true);
    assert.equal(body.testsTaken, 4);
    assert.equal(body.requiredTests, 2);
    assert.equal(body.remainingTests, 0);

    // batchAvgPercentage = (91 + 73 + 61) / 3 = 75.0
    assert.equal(body.batchComparison.associateAvgPercentage, 91);
    assert.equal(body.batchComparison.batchAvgPercentage, 75);
    assert.equal(body.batchComparison.deltaFromBatch, 16);
    assert.equal(body.batchComparison.rank, 1);
    assert.equal(body.batchComparison.percentile, 100);
    assert.equal(body.batchComparison.activeCount, 4);
    assert.equal(body.batchComparison.activeRankedCount, 3);

    assert.equal(body.categoryBreakdown.length, 4);
    const practiceCat = body.categoryBreakdown.find((c) => c.category === 'weekly_practice');
    assert.equal(practiceCat.associateAvg, 90);
    assert.equal(practiceCat.batchAvg, 73.3);

    assert.equal(body.progression.length, 4);
    assert.equal(body.progression[0].title, 'Week 1 Practice');
    assert.equal(body.progression[3].title, 'MS-01 Exam');
    assert.equal(body.progression[3].batchAvg, 85);

    assert.ok(body.strengths.length >= 1);
    assert.equal(body.focusAreas.length, 0);
  });

  it('Test 4: Active-only pool excludes Quit and Failed peers; viewing Quit/Failed returns historical stats with rank: null and percentile: null', async () => {
    const a1 = await assessmentModel.create({
      batchId: batchAId,
      title: 'Test 1',
      category: 'weekly_practice',
      maxScore: 100,
      date: new Date('2026-11-01'),
    });
    const a2 = await assessmentModel.create({
      batchId: batchAId,
      title: 'Test 2',
      category: 'weekly_assessment',
      maxScore: 100,
      date: new Date('2026-11-08'),
    });

    // Active1: 80, 80 -> 80
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a1._id, associateId: active1Id, score: 80, maxScore: 100 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a2._id, associateId: active1Id, score: 80, maxScore: 100 });

    // Quit associate: 20, 20 -> must NOT drag down active batchAvg
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a1._id, associateId: quitAssocId, score: 20, maxScore: 100 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a2._id, associateId: quitAssocId, score: 20, maxScore: 100 });

    // Failed associate: 10, 10 -> must NOT drag down active batchAvg
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a1._id, associateId: failedAssocId, score: 10, maxScore: 100 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a2._id, associateId: failedAssocId, score: 10, maxScore: 100 });

    const activeRes = await request(`/api/batches/${batchAId}/associates/${active1Id}/summary`);
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.body.batchComparison.batchAvgPercentage, 80);
    assert.equal(activeRes.body.batchComparison.activeRankedCount, 1);
    assert.equal(activeRes.body.progression[0].batchAvg, 80);

    const quitRes = await request(`/api/batches/${batchAId}/associates/${quitAssocId}/summary`);
    assert.equal(quitRes.status, 200);
    assert.equal(quitRes.body.associate.status, 'Quit');
    assert.equal(quitRes.body.thresholdMet, true);
    assert.equal(quitRes.body.batchComparison.associateAvgPercentage, 20);
    assert.equal(quitRes.body.batchComparison.batchAvgPercentage, 80);
    assert.equal(quitRes.body.batchComparison.deltaFromBatch, -60);
    assert.equal(quitRes.body.batchComparison.rank, null);
    assert.equal(quitRes.body.batchComparison.percentile, null);

    const failedRes = await request(`/api/batches/${batchAId}/associates/${failedAssocId}/summary`);
    assert.equal(failedRes.status, 200);
    assert.equal(failedRes.body.associate.status, 'Failed');
    assert.equal(failedRes.body.batchComparison.rank, null);
    assert.equal(failedRes.body.batchComparison.percentile, null);
  });

  it('Test 5: configurable minTestsForSummary respects batch override and falls back to Settings', async () => {
    const a1 = await assessmentModel.create({ batchId: batchAId, title: 'T1', category: 'weekly_practice', maxScore: 100 });
    const a2 = await assessmentModel.create({ batchId: batchAId, title: 'T2', category: 'weekly_assessment', maxScore: 100 });

    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a1._id, associateId: active1Id, score: 85, maxScore: 100 });
    await scoreEntryModel.create({ batchId: batchAId, assessmentId: a2._id, associateId: active1Id, score: 90, maxScore: 100 });

    // Batch override = 3 -> 2 tests is insufficient
    batchModel.store[0].minTestsForSummary = 3;
    const resOverride = await request(`/api/batches/${batchAId}/associates/${active1Id}/summary`);
    assert.equal(resOverride.status, 200);
    assert.equal(resOverride.body.thresholdMet, false);
    assert.equal(resOverride.body.requiredTests, 3);
    assert.equal(resOverride.body.remainingTests, 1);

    // Unset batch override -> falls back to Settings (set to 4)
    batchModel.store[0].minTestsForSummary = undefined;
    settingsModel.store[0].minTestsForSummary = 4;
    const resSettings = await request(`/api/batches/${batchAId}/associates/${active1Id}/summary`);
    assert.equal(resSettings.status, 200);
    assert.equal(resSettings.body.thresholdMet, false);
    assert.equal(resSettings.body.requiredTests, 4);
    assert.equal(resSettings.body.remainingTests, 2);
  });

  it('Test 6: 5-role RBAC allows admin/manager/assigned roles and returns 403 for unassigned coordinator/trainer/ta', async () => {
    for (const token of ['admin-token', 'manager-token', 'coord-token', 'trainer-token', 'ta-token']) {
      const res = await request(`/api/batches/${batchAId}/associates/${active1Id}/summary`, token);
      assert.equal(res.status, 200, `Expected 200 for ${token}`);
    }

    for (const token of ['unassigned-coord-token', 'unassigned-trainer-token', 'unassigned-ta-token']) {
      const res = await request(`/api/batches/${batchAId}/associates/${active1Id}/summary`, token);
      assert.equal(res.status, 403, `Expected 403 for ${token}`);
    }
  });

  it('Unit: computeAssociateSummary handles declining trend focus area and clamps minTestsForSummary >= 1', () => {
    const result = computeAssociateSummary({
      associate: { _id: active1Id, batchId: batchAId, name: 'Alice', status: 'Active' },
      batch: { _id: batchAId, minTestsForSummary: 0 },
      settings: null,
      activeAssociates: [{ _id: active1Id, status: 'Active' }],
      assessments: [
        { _id: 'a1', title: 'T1', category: 'weekly_practice', maxScore: 100, date: new Date('2026-11-01') },
        { _id: 'a2', title: 'T2', category: 'weekly_practice', maxScore: 100, date: new Date('2026-11-08') },
      ],
      scoreEntries: [
        { assessmentId: 'a1', associateId: active1Id, score: 90, maxScore: 100 },
        { assessmentId: 'a2', associateId: active1Id, score: 60, maxScore: 100 },
      ],
      attendanceRecords: [],
      weeklyEntries: [],
    });

    assert.equal(result.requiredTests, 1);
    assert.equal(result.thresholdMet, true);
    assert.ok(result.focusAreas.some((f) => f.includes('Declining score trend')));
  });
});
