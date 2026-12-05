import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';
import Assessment from '../src/models/Assessment.js';
import ScoreEntry from '../src/models/ScoreEntry.js';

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

    if (val && typeof val === 'object' && !(val instanceof RegExp) && !Array.isArray(val)) {
      if ('$in' in val) {
        const set = val.$in.map(String);
        if (Array.isArray(docVal)) {
          if (!docVal.some((x) => set.includes(String(x)))) return false;
        } else if (!set.includes(String(docVal))) {
          return false;
        }
        continue;
      }
      if ('$gte' in val || '$lte' in val) {
        if ('$gte' in val && String(docVal) < String(val.$gte)) return false;
        if ('$lte' in val && String(docVal) > String(val.$lte)) return false;
        continue;
      }
    }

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
    async create(data) {
      const record = {
        _id: String(data._id || new mongoose.Types.ObjectId()),
        ...defaultsFn(data),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      store.push(record);
      return { ...record };
    },
    async findOneAndUpdate(filter = {}, update = {}, options = {}) {
      const idx = store.findIndex((d) => matchesCondition(d, filter));
      if (idx < 0) {
        if (!options.upsert) return null;
        const base = {
          _id: String(new mongoose.Types.ObjectId()),
          ...defaultsFn({ ...filter, ...(update.$set || {}) }),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        if (update.$set) Object.assign(base, update.$set);
        store.push(base);
        return { ...base };
      }
      if (update.$set) {
        Object.assign(store[idx], update.$set);
      }
      store[idx].updatedAt = new Date();
      return { ...store[idx] };
    },
    async deleteOne(query = {}) {
      const idx = store.findIndex((d) => matchesCondition(d, query));
      if (idx < 0) return { deletedCount: 0 };
      store.splice(idx, 1);
      return { deletedCount: 1 };
    },
    async deleteMany(query = {}) {
      let deletedCount = 0;
      for (let i = store.length - 1; i >= 0; i -= 1) {
        if (matchesCondition(store[i], query)) {
          store.splice(i, 1);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    },
  };
}

describe('Phase 6 Plan 01: Assessments, Manual Score Entry & Excel Import API', () => {
  let server;
  let baseUrl;
  let usersByToken;
  let associateModel;
  let assessmentModel;
  let scoreEntryModel;

  const batchAId = String(new mongoose.Types.ObjectId());
  const batchBId = String(new mongoose.Types.ObjectId());

  const active1Id = String(new mongoose.Types.ObjectId());
  const active2Id = String(new mongoose.Types.ObjectId());
  const quitAssocId = String(new mongoose.Types.ObjectId());
  const failedAssocId = String(new mongoose.Types.ObjectId());
  const otherBatchAssocId = String(new mongoose.Types.ObjectId());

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
    ]);

    associateModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      name: d.name,
      email: d.email || '',
      associateCode: d.associateCode || '',
      status: d.status || 'Active',
    }));

    assessmentModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      title: d.title,
      category: d.category,
      milestoneCode: d.milestoneCode ?? null,
      week: d.week,
      maxScore: d.maxScore,
      date: d.date || new Date(),
      source: d.source || 'manual',
      uploadedBy: d.uploadedBy,
    }));

    scoreEntryModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      assessmentId: String(d.assessmentId),
      associateId: String(d.associateId),
      score: d.score,
      maxScore: d.maxScore,
      percentage: d.percentage,
      remarks: d.remarks || '',
      branchName: d.branchName || '',
      reportBatchName: d.reportBatchName || '',
      testDuration: d.testDuration || '',
      testStatus: d.testStatus || '',
      enteredBy: d.enteredBy,
    }));

    const authMiddleware = createAuthMiddleware({
      verifyToken: async (token) => {
        const u = usersByToken.get(token);
        if (!u) throw new Error('Invalid token');
        return { uid: u.firebaseUid, email: `${u.role}@test.local`, name: u.name };
      },
      userModel: {
        async findOne({ $or, firebaseUid }) {
          const uid = firebaseUid || $or?.[0]?.firebaseUid;
          return usersByToken.get(uid) || null;
        },
        async findOneAndUpdate({ firebaseUid }) {
          return usersByToken.get(firebaseUid) || null;
        },
      },
    });

    const app = createApp({
      authMiddleware,
      associateModel,
      assessmentModel,
      scoreEntryModel,
    });

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(async () => {
    associateModel.store.length = 0;
    assessmentModel.store.length = 0;
    scoreEntryModel.store.length = 0;

    await associateModel.create({
      _id: active1Id,
      batchId: batchAId,
      name: 'Alice Active',
      email: 'alice@example.com',
      associateCode: 'ASC-01',
      status: 'Active',
    });
    await associateModel.create({
      _id: active2Id,
      batchId: batchAId,
      name: 'Bob Active',
      email: 'bob@example.com',
      associateCode: 'ASC-02',
      status: 'Active',
    });
    await associateModel.create({
      _id: quitAssocId,
      batchId: batchAId,
      name: 'Charlie Quit',
      email: 'charlie@example.com',
      associateCode: 'ASC-03',
      status: 'Quit',
    });
    await associateModel.create({
      _id: failedAssocId,
      batchId: batchAId,
      name: 'Diana Failed',
      email: 'diana@example.com',
      associateCode: 'ASC-04',
      status: 'Failed',
    });
    await associateModel.create({
      _id: otherBatchAssocId,
      batchId: batchBId,
      name: 'Eve OtherBatch',
      email: 'eve@example.com',
      associateCode: 'ASC-99',
      status: 'Active',
    });
  });

  async function api(method, path, token, body) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  it('1. Assessment CRUD, filtering, stats aggregation, and cascade delete', async () => {
    const createWeekly = await api(
      'POST',
      `/api/batches/${batchAId}/assessments`,
      'trainer-token',
      {
        title: 'Weekly 1 Assessment',
        category: 'weekly_assessment',
        week: 1,
        maxScore: 50,
      }
    );
    assert.equal(createWeekly.status, 201);
    assert.equal(createWeekly.data.assessment.title, 'Weekly 1 Assessment');
    assert.equal(createWeekly.data.assessment.source, 'manual');

    const createMock = await api('POST', `/api/batches/${batchAId}/assessments`, 'ta-token', {
      title: 'MS-01 Mock 1',
      category: 'milestone_mock',
      milestoneCode: 'MS-01',
      maxScore: 100,
    });
    assert.equal(createMock.status, 201);

    const createExam = await api('POST', `/api/batches/${batchAId}/assessments`, 'admin-token', {
      title: 'MS-02 Exam',
      category: 'milestone_exam',
      milestoneCode: 'MS-02',
      maxScore: 100,
    });
    assert.equal(createExam.status, 201);

    const weeklyId = createWeekly.data.assessment._id;

    const scoreRes = await api(
      'PUT',
      `/api/batches/${batchAId}/assessments/${weeklyId}/scores`,
      'trainer-token',
      {
        entries: [
          { associateId: active1Id, score: 40, remarks: 'Great' },
          { associateId: active2Id, score: 30, remarks: 'Good' },
        ],
      }
    );
    assert.equal(scoreRes.status, 200);
    assert.equal(scoreRes.data.scores.length, 2);

    const listAll = await api('GET', `/api/batches/${batchAId}/assessments`, 'trainer-token');
    assert.equal(listAll.status, 200);
    assert.equal(listAll.data.assessments.length, 3);
    const weeklySummary = listAll.data.assessments.find((a) => a._id === weeklyId);
    assert.equal(weeklySummary.entryCount, 2);
    assert.equal(weeklySummary.averagePercentage, 70);

    const filterCat = await api(
      'GET',
      `/api/batches/${batchAId}/assessments?category=milestone_mock`,
      'trainer-token'
    );
    assert.equal(filterCat.status, 200);
    assert.equal(filterCat.data.assessments.length, 1);
    assert.equal(filterCat.data.assessments[0].title, 'MS-01 Mock 1');

    const filterMs = await api(
      'GET',
      `/api/batches/${batchAId}/assessments?milestoneCode=MS-02`,
      'trainer-token'
    );
    assert.equal(filterMs.status, 200);
    assert.equal(filterMs.data.assessments.length, 1);
    assert.equal(filterMs.data.assessments[0].title, 'MS-02 Exam');

    const detail = await api(
      'GET',
      `/api/batches/${batchAId}/assessments/${weeklyId}`,
      'trainer-token'
    );
    assert.equal(detail.status, 200);
    assert.equal(detail.data.assessment._id, weeklyId);
    assert.equal(detail.data.scores.length, 2);
    assert.equal(detail.data.scores[0].associateName, 'Alice Active');

    const del = await api(
      'DELETE',
      `/api/batches/${batchAId}/assessments/${weeklyId}`,
      'trainer-token'
    );
    assert.equal(del.status, 200);
    assert.equal(del.data.deleted, true);

    assert.equal(
      scoreEntryModel.store.filter((s) => String(s.assessmentId) === String(weeklyId)).length,
      0
    );
    const afterDelDetail = await api(
      'GET',
      `/api/batches/${batchAId}/assessments/${weeklyId}`,
      'trainer-token'
    );
    assert.equal(afterDelDetail.status, 404);
  });

  it('2. Manual score entry enforces Active-only status, batch membership, and score bounds', async () => {
    const created = await api('POST', `/api/batches/${batchAId}/assessments`, 'trainer-token', {
      title: 'MS-01 Mock 2',
      category: 'milestone_mock',
      milestoneCode: 'MS-01',
      maxScore: 100,
    });
    const assessmentId = created.data.assessment._id;

    const okRes = await api(
      'PUT',
      `/api/batches/${batchAId}/assessments/${assessmentId}/scores`,
      'ta-token',
      {
        entries: [{ associateId: active1Id, score: 87.5 }],
      }
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.data.scores[0].percentage, 87.5);

    const quitRes = await api(
      'PUT',
      `/api/batches/${batchAId}/assessments/${assessmentId}/scores`,
      'trainer-token',
      {
        entries: [{ associateId: quitAssocId, score: 50 }],
      }
    );
    assert.equal(quitRes.status, 400);
    assert.match(quitRes.data.error, /Quit/i);

    const failedRes = await api(
      'PUT',
      `/api/batches/${batchAId}/assessments/${assessmentId}/scores`,
      'trainer-token',
      {
        entries: [{ associateId: failedAssocId, score: 50 }],
      }
    );
    assert.equal(failedRes.status, 400);
    assert.match(failedRes.data.error, /Failed/i);

    const crossBatchRes = await api(
      'PUT',
      `/api/batches/${batchAId}/assessments/${assessmentId}/scores`,
      'trainer-token',
      {
        entries: [{ associateId: otherBatchAssocId, score: 50 }],
      }
    );
    assert.equal(crossBatchRes.status, 400);

    const overMaxRes = await api(
      'PUT',
      `/api/batches/${batchAId}/assessments/${assessmentId}/scores`,
      'trainer-token',
      {
        entries: [{ associateId: active1Id, score: 101 }],
      }
    );
    assert.equal(overMaxRes.status, 400);

    const negativeRes = await api(
      'PUT',
      `/api/batches/${batchAId}/assessments/${assessmentId}/scores`,
      'trainer-token',
      {
        entries: [{ associateId: active1Id, score: -1 }],
      }
    );
    assert.equal(negativeRes.status, 400);
  });

  it('3. 5-Role RBAC: manager & batch_coordinator can GET & import, 403 on manual CRUD; unassigned rejected', async () => {
    const unauth = await api('GET', `/api/batches/${batchAId}/assessments`);
    assert.equal(unauth.status, 401);

    const created = await api('POST', `/api/batches/${batchAId}/assessments`, 'admin-token', {
      title: 'Weekly 2 Assessment',
      category: 'weekly_assessment',
      maxScore: 100,
    });
    const assessmentId = created.data.assessment._id;

    for (const token of ['manager-token', 'coord-token']) {
      const getList = await api('GET', `/api/batches/${batchAId}/assessments`, token);
      assert.equal(getList.status, 200);

      const getOne = await api('GET', `/api/batches/${batchAId}/assessments/${assessmentId}`, token);
      assert.equal(getOne.status, 200);

      const postManual = await api('POST', `/api/batches/${batchAId}/assessments`, token, {
        title: 'Blocked',
        category: 'weekly_assessment',
        maxScore: 100,
      });
      assert.equal(postManual.status, 403);

      const putScores = await api(
        'PUT',
        `/api/batches/${batchAId}/assessments/${assessmentId}/scores`,
        token,
        { entries: [{ associateId: active1Id, score: 80 }] }
      );
      assert.equal(putScores.status, 403);

      const delAssessment = await api(
        'DELETE',
        `/api/batches/${batchAId}/assessments/${assessmentId}`,
        token
      );
      assert.equal(delAssessment.status, 403);

      const importRes = await api(
        'POST',
        `/api/batches/${batchAId}/assessments/import`,
        token,
        {
          assessment: {
            title: `Uploaded by ${token}`,
            category: 'weekly_practice',
            maxScore: 100,
          },
          rows: [{ name: 'Alice Active', score: 90 }],
        }
      );
      assert.equal(importRes.status, 201);
    }

    for (const token of [
      'unassigned-trainer-token',
      'unassigned-ta-token',
      'unassigned-coord-token',
    ]) {
      const getList = await api('GET', `/api/batches/${batchAId}/assessments`, token);
      assert.equal(getList.status, 403);

      const importRes = await api(
        'POST',
        `/api/batches/${batchAId}/assessments/import`,
        token,
        {
          assessment: { title: 'Blocked Import', maxScore: 100 },
          rows: [{ name: 'Alice Active', score: 90 }],
        }
      );
      assert.equal(importRes.status, 403);
    }
  });

  it('4. Excel import re-validates rows, persists metadata, skips Quit/Failed/Unknown, and deduplicates duplicates', async () => {
    const res = await api('POST', `/api/batches/${batchAId}/assessments/import`, 'manager-token', {
      assessment: {
        title: 'Week 3 Practice Test',
        category: 'weekly_practice',
        week: 3,
        maxScore: 100,
      },
      rows: [
        {
          rowNumber: 2,
          name: '  alice active  ',
          branchName: 'Bangalore',
          reportBatchName: 'Java-Batch-1',
          testDuration: '60 mins',
          testStatus: 'Completed',
          maxScore: 100,
          score: 82,
          percentage: '82%',
        },
        {
          rowNumber: 3,
          name: 'Bob Active',
          branchName: 'Pune',
          reportBatchName: 'Java-Batch-1',
          testDuration: '55 mins',
          testStatus: 'Submitted',
          maxScore: 100,
          score: 91,
        },
        {
          rowNumber: 4,
          name: 'Alice Active',
          branchName: 'Bangalore',
          reportBatchName: 'Java-Batch-1',
          testDuration: '60 mins',
          testStatus: 'Completed',
          maxScore: 100,
          score: 88,
        },
        {
          rowNumber: 5,
          name: 'Charlie Quit',
          maxScore: 100,
          score: 70,
        },
        {
          rowNumber: 6,
          name: 'Diana Failed',
          maxScore: 100,
          score: 65,
        },
        {
          rowNumber: 7,
          name: 'Unknown Person',
          maxScore: 100,
          score: 50,
        },
      ],
    });

    assert.equal(res.status, 201);
    assert.equal(res.data.assessment.source, 'excel_upload');
    assert.equal(res.data.importedCount, 2);
    assert.equal(res.data.skippedCount, 3);
    assert.deepEqual(
      res.data.skippedRows.map((r) => r.reason),
      ['Quit', 'Failed', 'unknown']
    );

    const entries = scoreEntryModel.store.filter(
      (e) => String(e.assessmentId) === String(res.data.assessment._id)
    );
    assert.equal(entries.length, 2);

    const aliceEntry = entries.find((e) => String(e.associateId) === active1Id);
    assert.equal(aliceEntry.score, 88);
    assert.equal(aliceEntry.percentage, 88);
    assert.equal(aliceEntry.branchName, 'Bangalore');
    assert.equal(aliceEntry.reportBatchName, 'Java-Batch-1');
    assert.equal(aliceEntry.testDuration, '60 mins');
    assert.equal(aliceEntry.testStatus, 'Completed');

    const badScoreRes = await api(
      'POST',
      `/api/batches/${batchAId}/assessments/import`,
      'trainer-token',
      {
        assessment: { title: 'Invalid Sheet', maxScore: 100 },
        rows: [{ rowNumber: 2, name: 'Alice Active', maxScore: 100, score: 150 }],
      }
    );
    assert.equal(badScoreRes.status, 400);
    assert.match(badScoreRes.data.error, /Row 2/);
  });

  it('5. Assessment and ScoreEntry Mongoose schemas declare optimized compound indexes without redundant batchId index', () => {
    const assessmentIndexes = Assessment.schema.indexes();
    const assessmentSingleBatchIdx = assessmentIndexes.find(
      ([fields]) => Object.keys(fields).length === 1 && fields.batchId === 1
    );
    assert.equal(assessmentSingleBatchIdx, undefined);

    assert.ok(
      assessmentIndexes.some(
        ([fields]) => fields.batchId === 1 && fields.category === 1 && fields.date === -1
      )
    );
    assert.ok(
      assessmentIndexes.some(([fields]) => fields.batchId === 1 && fields.milestoneCode === 1)
    );

    const scoreIndexes = ScoreEntry.schema.indexes();
    const scoreSingleBatchIdx = scoreIndexes.find(
      ([fields]) => Object.keys(fields).length === 1 && fields.batchId === 1
    );
    assert.equal(scoreSingleBatchIdx, undefined);

    assert.ok(
      scoreIndexes.some(
        ([fields, opts]) =>
          fields.assessmentId === 1 && fields.associateId === 1 && opts?.unique === true
      )
    );
    assert.ok(scoreIndexes.some(([fields]) => fields.batchId === 1 && fields.associateId === 1));
  });
});
