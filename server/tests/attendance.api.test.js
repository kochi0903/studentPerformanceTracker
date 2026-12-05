import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';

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
  };
}

describe('Attendance API (3-marker, Active-only, upsert, summary, RBAC)', () => {
  let server;
  let baseUrl;
  let usersByToken;
  let associateModel;
  let attendanceModel;

  const batchAId = String(new mongoose.Types.ObjectId());
  const batchBId = String(new mongoose.Types.ObjectId());

  const active1Id = String(new mongoose.Types.ObjectId());
  const active2Id = String(new mongoose.Types.ObjectId());
  const active3Id = String(new mongoose.Types.ObjectId());
  const quitAssocId = String(new mongoose.Types.ObjectId());
  const failedAssocId = String(new mongoose.Types.ObjectId());
  const otherBatchAssocId = String(new mongoose.Types.ObjectId());

  before(async () => {
    usersByToken = new Map([
      ['admin-token', { _id: String(new mongoose.Types.ObjectId()), firebaseUid: 'admin-token', role: 'admin', name: 'Admin', assignedBatchIds: [], isActive: true }],
      ['manager-token', { _id: String(new mongoose.Types.ObjectId()), firebaseUid: 'manager-token', role: 'manager', name: 'Manager', assignedBatchIds: [], isActive: true }],
      ['coord-token', { _id: String(new mongoose.Types.ObjectId()), firebaseUid: 'coord-token', role: 'batch_coordinator', name: 'Coord', assignedBatchIds: [batchAId], isActive: true }],
      ['trainer-token', { _id: String(new mongoose.Types.ObjectId()), firebaseUid: 'trainer-token', role: 'trainer', name: 'Trainer', assignedBatchIds: [batchAId], isActive: true }],
      ['ta-token', { _id: String(new mongoose.Types.ObjectId()), firebaseUid: 'ta-token', role: 'ta', name: 'TA', assignedBatchIds: [batchAId], isActive: true }],
      ['unassigned-trainer-token', { _id: String(new mongoose.Types.ObjectId()), firebaseUid: 'unassigned-trainer-token', role: 'trainer', name: 'Other Trainer', assignedBatchIds: [batchBId], isActive: true }],
    ]);

    associateModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      name: d.name,
      status: d.status || 'Active',
    }));

    attendanceModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      date: d.date,
      records: d.records || [],
      summary: d.summary || { present: 0, late: 0, absent: 0 },
      markedBy: d.markedBy,
    }));

    const authMiddleware = createAuthMiddleware({
      verifyToken: async (token) => {
        if (!usersByToken.has(token)) throw new Error('Invalid token');
        return { uid: token, email: `${token}@test.local`, name: token };
      },
      userModel: {
        async findOne({ $or }) {
          const uid = $or?.[0]?.firebaseUid;
          return usersByToken.get(uid) || null;
        },
      },
    });

    const app = createApp({
      authMiddleware,
      associateModel,
      attendanceModel,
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
    attendanceModel.store.length = 0;

    await associateModel.create({ _id: active1Id, batchId: batchAId, name: 'Alice', status: 'Active' });
    await associateModel.create({ _id: active2Id, batchId: batchAId, name: 'Bob', status: 'Active' });
    await associateModel.create({ _id: active3Id, batchId: batchAId, name: 'Charlie', status: 'Active' });
    await associateModel.create({ _id: quitAssocId, batchId: batchAId, name: 'Quinn Quit', status: 'Quit' });
    await associateModel.create({ _id: failedAssocId, batchId: batchAId, name: 'Frank Failed', status: 'Failed' });
    await associateModel.create({ _id: otherBatchAssocId, batchId: batchBId, name: 'Other Batch', status: 'Active' });
  });

  async function request(method, path, { token, body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }

  it('1. 3-marker validation: accepts Present/Late/Absent and rejects leave or invalid markers with 400', async () => {
    const ok = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
      token: 'trainer-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Present', remarks: 'On time' },
          { associateId: active2Id, status: 'Late', remarks: '10m late' },
          { associateId: active3Id, status: 'Absent' },
        ],
      },
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.data.record.summary, { present: 1, late: 1, absent: 1 });
    assert.equal(ok.data.record.records.length, 3);

    const legacyLeave = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-06`, {
      token: 'trainer-token',
      body: {
        records: [{ associateId: active1Id, status: 'leave' }],
      },
    });
    assert.equal(legacyLeave.status, 400);

    const lowercase = await request('POST', `/api/batches/${batchAId}/attendance`, {
      token: 'trainer-token',
      body: {
        date: '2026-12-06',
        records: [{ associateId: active1Id, status: 'present' }],
      },
    });
    assert.equal(lowercase.status, 400);

    const duplicate = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-06`, {
      token: 'trainer-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Present' },
          { associateId: active1Id, status: 'Late' },
        ],
      },
    });
    assert.equal(duplicate.status, 400);

    const badDate = await request('PUT', `/api/batches/${batchAId}/attendance/12-05-2026`, {
      token: 'trainer-token',
      body: {
        records: [{ associateId: active1Id, status: 'Present' }],
      },
    });
    assert.equal(badDate.status, 400);
  });

  it('2. Active-only enforcement: rejects Quit, Failed, and cross-batch associates with 400', async () => {
    const quitRes = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
      token: 'trainer-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Present' },
          { associateId: quitAssocId, status: 'Absent' },
        ],
      },
    });
    assert.equal(quitRes.status, 400);
    assert.match(quitRes.data.error, /Active/i);

    const failedRes = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
      token: 'ta-token',
      body: {
        records: [{ associateId: failedAssocId, status: 'Present' }],
      },
    });
    assert.equal(failedRes.status, 400);
    assert.match(failedRes.data.error, /Active/i);

    const crossBatchRes = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
      token: 'admin-token',
      body: {
        records: [{ associateId: otherBatchAssocId, status: 'Present' }],
      },
    });
    assert.equal(crossBatchRes.status, 400);
    assert.match(crossBatchRes.data.error, /batch/i);
  });

  it('3. Upsert idempotency: updating same (batchId, date) overwrites without duplicates and recomputes summary', async () => {
    const first = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
      token: 'trainer-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Present' },
          { associateId: active2Id, status: 'Absent' },
          { associateId: active3Id, status: 'Absent' },
        ],
      },
    });
    assert.equal(first.status, 200);
    assert.deepEqual(first.data.record.summary, { present: 1, late: 0, absent: 2 });

    const second = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
      token: 'ta-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Present' },
          { associateId: active2Id, status: 'Late' },
          { associateId: active3Id, status: 'Present' },
        ],
      },
    });
    assert.equal(second.status, 200);
    assert.deepEqual(second.data.record.summary, { present: 2, late: 1, absent: 0 });
    assert.equal(attendanceModel.store.length, 1);
  });

  it('4. GET / supports ?date=, ?from=, ?to= filters and rejects invalid date queries with 400', async () => {
    await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-01`, {
      token: 'trainer-token',
      body: { records: [{ associateId: active1Id, status: 'Present' }] },
    });
    await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-03`, {
      token: 'trainer-token',
      body: { records: [{ associateId: active1Id, status: 'Late' }] },
    });
    await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
      token: 'trainer-token',
      body: { records: [{ associateId: active1Id, status: 'Absent' }] },
    });

    const byDate = await request('GET', `/api/batches/${batchAId}/attendance?date=2026-12-03`, {
      token: 'trainer-token',
    });
    assert.equal(byDate.status, 200);
    assert.equal(byDate.data.records.length, 1);
    assert.equal(byDate.data.record.date, '2026-12-03');

    const byRange = await request('GET', `/api/batches/${batchAId}/attendance?from=2026-12-02&to=2026-12-05`, {
      token: 'trainer-token',
    });
    assert.equal(byRange.status, 200);
    assert.equal(byRange.data.records.length, 2);
    assert.equal(byRange.data.records[0].date, '2026-12-05');

    const invalidDate = await request('GET', `/api/batches/${batchAId}/attendance?date=bad-date`, {
      token: 'trainer-token',
    });
    assert.equal(invalidDate.status, 400);

    const invalidFrom = await request('GET', `/api/batches/${batchAId}/attendance?from=2026/12/01`, {
      token: 'trainer-token',
    });
    assert.equal(invalidFrom.status, 400);
  });

  it('5. GET /summary aggregates batch-level and associate-level counts and attendanceRate with date filtering', async () => {
    // Empty state returns 0s
    const emptyRes = await request('GET', `/api/batches/${batchAId}/attendance/summary`, {
      token: 'manager-token',
    });
    assert.equal(emptyRes.status, 200);
    assert.deepEqual(emptyRes.data.batchSummary, {
      totalSessions: 0,
      present: 0,
      late: 0,
      absent: 0,
      attendanceRate: 0,
    });

    // Seed 3 sessions
    await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-01`, {
      token: 'trainer-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Present' },
          { associateId: active2Id, status: 'Absent' },
        ],
      },
    });
    await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-02`, {
      token: 'trainer-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Late' },
          { associateId: active2Id, status: 'Present' },
        ],
      },
    });
    await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-04`, {
      token: 'trainer-token',
      body: {
        records: [
          { associateId: active1Id, status: 'Present' },
          { associateId: active2Id, status: 'Absent' },
        ],
      },
    });

    const summaryRes = await request('GET', `/api/batches/${batchAId}/attendance/summary`, {
      token: 'manager-token',
    });
    assert.equal(summaryRes.status, 200);
    // 3 sessions, 6 total marks: 3 Present, 1 Late, 2 Absent => (3+1)/6 = 66.7%
    assert.deepEqual(summaryRes.data.batchSummary, {
      totalSessions: 3,
      present: 3,
      late: 1,
      absent: 2,
      attendanceRate: 66.7,
    });

    const alice = summaryRes.data.associates.find((a) => a.associateId === active1Id);
    assert.deepEqual(
      { present: alice.present, late: alice.late, absent: alice.absent, totalSessions: alice.totalSessions, attendanceRate: alice.attendanceRate },
      { present: 2, late: 1, absent: 0, totalSessions: 3, attendanceRate: 100 }
    );

    const bob = summaryRes.data.associates.find((a) => a.associateId === active2Id);
    assert.deepEqual(
      { present: bob.present, late: bob.late, absent: bob.absent, totalSessions: bob.totalSessions, attendanceRate: bob.attendanceRate },
      { present: 1, late: 0, absent: 2, totalSessions: 3, attendanceRate: 33.3 }
    );

    // Date-range filtered summary
    const filteredRes = await request('GET', `/api/batches/${batchAId}/attendance/summary?from=2026-12-02&to=2026-12-04`, {
      token: 'coord-token',
    });
    assert.equal(filteredRes.status, 200);
    assert.equal(filteredRes.data.batchSummary.totalSessions, 2);
    assert.deepEqual(filteredRes.data.batchSummary, {
      totalSessions: 2,
      present: 2,
      late: 1,
      absent: 1,
      attendanceRate: 75,
    });

    const badSummaryDate = await request('GET', `/api/batches/${batchAId}/attendance/summary?to=invalid`, {
      token: 'manager-token',
    });
    assert.equal(badSummaryDate.status, 400);
  });

  it('6. RBAC: manager & batch_coordinator are read-only (200 GET, 403 write); admin/trainer/ta can write; unassigned & unauth rejected', async () => {
    // Unauthenticated
    const unauth = await request('GET', `/api/batches/${batchAId}/attendance`);
    assert.equal(unauth.status, 401);

    // Unassigned trainer
    const unassigned = await request('GET', `/api/batches/${batchAId}/attendance`, {
      token: 'unassigned-trainer-token',
    });
    assert.equal(unassigned.status, 403);

    // Manager & Batch Coordinator read-only
    for (const roToken of ['manager-token', 'coord-token']) {
      const getList = await request('GET', `/api/batches/${batchAId}/attendance`, { token: roToken });
      assert.equal(getList.status, 200);

      const getSummary = await request('GET', `/api/batches/${batchAId}/attendance/summary`, { token: roToken });
      assert.equal(getSummary.status, 200);

      const putWrite = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
        token: roToken,
        body: { records: [{ associateId: active1Id, status: 'Present' }] },
      });
      assert.equal(putWrite.status, 403);

      const postWrite = await request('POST', `/api/batches/${batchAId}/attendance`, {
        token: roToken,
        body: { date: '2026-12-05', records: [{ associateId: active1Id, status: 'Present' }] },
      });
      assert.equal(postWrite.status, 403);
    }

    // Admin, Trainer, TA can write
    for (const rwToken of ['admin-token', 'trainer-token', 'ta-token']) {
      const writeRes = await request('PUT', `/api/batches/${batchAId}/attendance/2026-12-05`, {
        token: rwToken,
        body: { records: [{ associateId: active1Id, status: 'Present' }] },
      });
      assert.equal(writeRes.status, 200);
    }
  });
});
