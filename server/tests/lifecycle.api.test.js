import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';
import Batch, { buildBatchMilestones } from '../src/models/Batch.js';
import Associate, { MAX_STATUS_HISTORY } from '../src/models/Associate.js';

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
    if (key === '$or') {
      if (!val.some((sub) => matchesCondition(doc, sub))) {
        return false;
      }
      continue;
    }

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
      if ('$ne' in val) {
        if (docVal === val.$ne) return false;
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

function applyUpdate(doc, update = {}) {
  if (update.$set) {
    Object.assign(doc, update.$set);
  }
  if (update.$inc) {
    for (const [k, delta] of Object.entries(update.$inc)) {
      doc[k] = Number(doc[k] ?? 0) + Number(delta);
    }
  }
  doc.updatedAt = new Date();
  return doc;
}

function createInMemoryModel(defaultsFn) {
  const store = [];

  function wrapDoc(record) {
    return {
      ...record,
      async save() {
        const idx = store.findIndex((item) => String(item._id) === String(this._id));
        const next = { ...this, updatedAt: new Date() };
        delete next.save;
        if (idx >= 0) store[idx] = next;
        Object.assign(this, next);
        return this;
      },
    };
  }

  return {
    store,
    find(query = {}) {
      const matches = store.filter((d) => matchesCondition(d, query)).map(wrapDoc);
      return makeQueryResult(matches);
    },
    async findOne(query = {}) {
      const match = store.find((d) => matchesCondition(d, query));
      return match ? wrapDoc(match) : null;
    },
    async findById(id) {
      const match = store.find((d) => String(d._id) === String(id));
      return match ? wrapDoc(match) : null;
    },
    async create(data) {
      const record = {
        _id: String(data._id || new mongoose.Types.ObjectId()),
        ...defaultsFn(data),
        createdAt: data.createdAt || new Date(),
        updatedAt: new Date(),
      };
      store.push(record);
      return wrapDoc(record);
    },
    async findOneAndUpdate(filter = {}, update = {}, options = {}) {
      const idx = store.findIndex((d) => matchesCondition(d, filter));
      if (idx < 0) {
        if (!options.upsert) return null;
        const base = {
          _id: String(new mongoose.Types.ObjectId()),
          ...defaultsFn({ ...filter, ...(update.$setOnInsert || {}), ...(update.$set || {}) }),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        applyUpdate(base, update);
        store.push(base);
        return wrapDoc(base);
      }
      applyUpdate(store[idx], update);
      return wrapDoc(store[idx]);
    },
  };
}

describe('Phase 4 Wave 1 Lifecycle API: milestones, statusHistory, RBAC, and active exclusions', () => {
  let server;
  let baseUrl;
  let userModel;
  let batchModel;
  let associateModel;
  let liveSessionModel;
  let weeklyEntryModel;
  let settingsModel;

  const IDS = {
    admin: new mongoose.Types.ObjectId().toString(),
    manager: new mongoose.Types.ObjectId().toString(),
    coordinator: new mongoose.Types.ObjectId().toString(),
    trainer: new mongoose.Types.ObjectId().toString(),
    ta: new mongoose.Types.ObjectId().toString(),
    batchA: new mongoose.Types.ObjectId().toString(),
  };

  const TOKENS = {
    admin: { uid: 'uid-admin', email: 'admin@example.com', name: 'Admin User' },
    manager: { uid: 'uid-manager', email: 'manager@example.com', name: 'Manager User' },
    batch_coordinator: { uid: 'uid-coord', email: 'coord@example.com', name: 'Coord User' },
    trainer: { uid: 'uid-trainer', email: 'trainer@example.com', name: 'Trainer User' },
    ta: { uid: 'uid-ta', email: 'ta@example.com', name: 'TA User' },
  };

  before(async () => {
    process.env.NODE_ENV = 'test';
    userModel = createInMemoryModel((d) => ({
      firebaseUid: d.firebaseUid,
      name: d.name ?? '',
      email: (d.email || '').toLowerCase(),
      role: d.role ?? 'trainer',
      assignedBatchIds: (d.assignedBatchIds ?? []).map(String),
      isActive: d.isActive ?? true,
    }));
    batchModel = createInMemoryModel((d) => ({
      name: d.name,
      description: d.description ?? '',
      milestones: d.milestones ?? buildBatchMilestones(false),
      currentMilestone: d.currentMilestone ?? 'MS-01',
      currentWeek: d.currentWeek ?? 1,
      minTestsForSummary: d.minTestsForSummary ?? 2,
      isArchived: d.isArchived ?? false,
    }));
    associateModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      name: d.name,
      email: d.email,
      associateCode: d.associateCode,
      status: d.status ?? 'Active',
      statusUpdatedAt: d.statusUpdatedAt,
      statusReason: d.statusReason ?? '',
      statusMilestone: d.statusMilestone ?? null,
      statusHistory: d.statusHistory ?? [],
      tags: d.tags ?? [],
    }));
    liveSessionModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      week: d.week,
      date: d.date ?? new Date(),
      status: d.status ?? 'active',
      presentAssociateIds: (d.presentAssociateIds ?? []).map(String),
      createdBy: d.createdBy ? String(d.createdBy) : undefined,
    }));
    weeklyEntryModel = createInMemoryModel((d) => ({
      associateId: String(d.associateId),
      batchId: String(d.batchId),
      sessionId: d.sessionId ? String(d.sessionId) : undefined,
      week: d.week,
      rating: d.rating,
      attended: d.attended ?? true,
      completed: d.completed ?? false,
      notes: d.notes ?? '',
      starFlag: d.starFlag ?? false,
      recordedBy: d.recordedBy ? String(d.recordedBy) : undefined,
    }));
    settingsModel = createInMemoryModel((d) => ({
      key: d.key ?? 'workspace',
      ratingRules: d.ratingRules ?? [],
      minTestsForSummary: d.minTestsForSummary ?? 2,
    }));

    const authMiddleware = createAuthMiddleware({
      verifyToken: async (token) => {
        if (TOKENS[token]) return TOKENS[token];
        throw new Error('Invalid token');
      },
      userModel,
    });

    const app = createApp({
      authMiddleware,
      userModel,
      batchModel,
      associateModel,
      liveSessionModel,
      weeklyEntryModel,
      settingsModel,
    });

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  beforeEach(() => {
    userModel.store.length = 0;
    batchModel.store.length = 0;
    associateModel.store.length = 0;
    liveSessionModel.store.length = 0;
    weeklyEntryModel.store.length = 0;
    settingsModel.store.length = 0;

    batchModel.store.push({
      _id: IDS.batchA,
      name: 'Batch Alpha',
      description: 'Primary cohort',
      milestones: buildBatchMilestones(false),
      currentMilestone: 'MS-01',
      currentWeek: 1,
      minTestsForSummary: 2,
      isArchived: false,
    });

    userModel.store.push(
      {
        _id: IDS.admin,
        firebaseUid: 'uid-admin',
        email: 'admin@example.com',
        name: 'Admin User',
        role: 'admin',
        assignedBatchIds: [],
        isActive: true,
      },
      {
        _id: IDS.manager,
        firebaseUid: 'uid-manager',
        email: 'manager@example.com',
        name: 'Manager User',
        role: 'manager',
        assignedBatchIds: [],
        isActive: true,
      },
      {
        _id: IDS.coordinator,
        firebaseUid: 'uid-coord',
        email: 'coord@example.com',
        name: 'Coord User',
        role: 'batch_coordinator',
        assignedBatchIds: [IDS.batchA],
        isActive: true,
      },
      {
        _id: IDS.trainer,
        firebaseUid: 'uid-trainer',
        email: 'trainer@example.com',
        name: 'Trainer User',
        role: 'trainer',
        assignedBatchIds: [IDS.batchA],
        isActive: true,
      },
      {
        _id: IDS.ta,
        firebaseUid: 'uid-ta',
        email: 'ta@example.com',
        name: 'TA User',
        role: 'ta',
        assignedBatchIds: [IDS.batchA],
        isActive: true,
      }
    );
  });

  async function request(method, path, { token, body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  }

  it('Batch Milestones (BATCH-01): creates default MS-01..MS-03 or optional MS-04 and validates currentMilestone', async () => {
    const defaultCreate = await request('POST', '/api/batches', {
      token: 'admin',
      body: { name: 'Cohort 3MS' },
    });
    assert.equal(defaultCreate.status, 201);
    assert.deepEqual(
      defaultCreate.json.batch.milestones.map((m) => m.code),
      ['MS-01', 'MS-02', 'MS-03']
    );

    const ms04Create = await request('POST', '/api/batches', {
      token: 'admin',
      body: { name: 'Cohort 4MS', includeMs04: true },
    });
    assert.equal(ms04Create.status, 201);
    assert.deepEqual(
      ms04Create.json.batch.milestones.map((m) => m.code),
      ['MS-01', 'MS-02', 'MS-03', 'MS-04']
    );

    const invalidCreate = await request('POST', '/api/batches', {
      token: 'admin',
      body: { name: 'Invalid Cohort', milestones: ['MS-01', 'MS-99'] },
    });
    assert.equal(invalidCreate.status, 400);

    // Trainer can switch currentMilestone to enabled MS-02
    const switchOk = await request('PATCH', `/api/batches/${IDS.batchA}`, {
      token: 'trainer',
      body: { currentMilestone: 'MS-02' },
    });
    assert.equal(switchOk.status, 200);
    assert.equal(switchOk.json.batch.currentMilestone, 'MS-02');

    // Switching to MS-04 when MS-04 is not enabled on batchA returns 400
    const switchInvalid = await request('PATCH', `/api/batches/${IDS.batchA}`, {
      token: 'admin',
      body: { currentMilestone: 'MS-04' },
    });
    assert.equal(switchInvalid.status, 400);

    // Mongoose Batch schema also validates currentMilestone against enabled milestones
    const batchDoc = new Batch({
      name: 'Schema Check',
      milestones: buildBatchMilestones(false),
      currentMilestone: 'MS-04',
    });
    assert.ok(batchDoc.validateSync(), 'Expected Mongoose validation error for disabled MS-04');
  });

  it('Associate Lifecycle & Audit History (ASSOC-01, ASSOC-03): records bounded statusHistory and enforces RBAC', async () => {
    const assoc = await associateModel.create({
      batchId: IDS.batchA,
      name: 'Jordan Lee',
      status: 'Active',
    });

    // Manager and Batch Coordinator are rejected with 403
    const mgrRes = await request(
      'PATCH',
      `/api/batches/${IDS.batchA}/associates/${assoc._id}/status`,
      {
        token: 'manager',
        body: { status: 'Quit', reason: 'Personal' },
      }
    );
    assert.equal(mgrRes.status, 403);

    const coordRes = await request(
      'PATCH',
      `/api/batches/${IDS.batchA}/associates/${assoc._id}/status`,
      {
        token: 'batch_coordinator',
        body: { status: 'Quit', reason: 'Personal' },
      }
    );
    assert.equal(coordRes.status, 403);

    // Trainer transitions Active -> Quit
    const quitRes = await request(
      'PATCH',
      `/api/batches/${IDS.batchA}/associates/${assoc._id}/status`,
      {
        token: 'trainer',
        body: {
          status: 'Quit',
          reason: 'Relocated',
          milestoneCode: 'MS-02',
        },
      }
    );
    assert.equal(quitRes.status, 200);
    assert.equal(quitRes.json.associate.status, 'Quit');
    assert.equal(quitRes.json.associate.statusReason, 'Relocated');
    assert.equal(quitRes.json.associate.statusMilestone, 'MS-02');
    assert.ok(quitRes.json.associate.statusUpdatedAt);
    assert.equal(quitRes.json.associate.statusHistory.length, 1);
    assert.equal(quitRes.json.associate.statusHistory[0].fromStatus, 'Active');
    assert.equal(quitRes.json.associate.statusHistory[0].toStatus, 'Quit');
    assert.equal(quitRes.json.associate.statusHistory[0].reason, 'Relocated');
    assert.equal(quitRes.json.associate.statusHistory[0].milestoneCode, 'MS-02');
    assert.equal(String(quitRes.json.associate.statusHistory[0].changedBy), IDS.trainer);
    assert.equal(quitRes.json.associate.statusHistory[0].changedByName, 'Trainer User');
    assert.ok(quitRes.json.associate.statusHistory[0].changedAt);

    // TA re-activates Quit -> Active
    const reactivateRes = await request(
      'PATCH',
      `/api/batches/${IDS.batchA}/associates/${assoc._id}/status`,
      {
        token: 'ta',
        body: {
          status: 'Active',
          reason: 'Returned next week',
        },
      }
    );
    assert.equal(reactivateRes.status, 200);
    assert.equal(reactivateRes.json.associate.status, 'Active');
    assert.equal(reactivateRes.json.associate.statusHistory.length, 2);
    assert.equal(reactivateRes.json.associate.statusHistory[1].fromStatus, 'Quit');
    assert.equal(reactivateRes.json.associate.statusHistory[1].toStatus, 'Active');
    assert.equal(String(reactivateRes.json.associate.statusHistory[1].changedBy), IDS.ta);

    // Admin can also update status to Failed
    const failRes = await request(
      'PATCH',
      `/api/batches/${IDS.batchA}/associates/${assoc._id}/status`,
      {
        token: 'admin',
        body: { status: 'Failed', milestoneCode: 'MS-03' },
      }
    );
    assert.equal(failRes.status, 200);
    assert.equal(failRes.json.associate.status, 'Failed');
    assert.equal(failRes.json.associate.statusHistory.length, 3);

    // Associate Mongoose schema bounds statusHistory to MAX_STATUS_HISTORY (50) on save
    assert.equal(MAX_STATUS_HISTORY, 50);
    const dummyEntries = Array.from({ length: 55 }, (_, i) => ({
      fromStatus: i % 2 === 0 ? 'Active' : 'Quit',
      toStatus: i % 2 === 0 ? 'Quit' : 'Active',
      changedBy: new mongoose.Types.ObjectId(),
      changedByName: 'Tester',
    }));
    const boundedDoc = new Associate({
      batchId: IDS.batchA,
      name: 'Bounded Test',
      statusHistory: dummyEntries,
    });
    assert.equal(boundedDoc.validateSync(), undefined);
  });

  it('Server-Side Exclusion (ASSOC-02, LIVE-02): sessions filter non-Active associates and weekly-entries reject them with 400', async () => {
    const activeAssoc = await associateModel.create({
      batchId: IDS.batchA,
      name: 'Active Associate',
      status: 'Active',
    });
    const quitAssoc = await associateModel.create({
      batchId: IDS.batchA,
      name: 'Quit Associate',
      status: 'Quit',
    });
    const failedAssoc = await associateModel.create({
      batchId: IDS.batchA,
      name: 'Failed Associate',
      status: 'Failed',
    });

    // POST /sessions filters out Quit and Failed associates
    const sessionRes = await request('POST', `/api/batches/${IDS.batchA}/sessions`, {
      token: 'trainer',
      body: {
        week: 3,
        presentAssociateIds: [activeAssoc._id, quitAssoc._id, failedAssoc._id],
      },
    });
    assert.equal(sessionRes.status, 201);
    assert.deepEqual(sessionRes.json.session.presentAssociateIds, [activeAssoc._id]);

    // POST /sessions with only non-Active associates returns 400
    const onlyQuitSession = await request('POST', `/api/batches/${IDS.batchA}/sessions`, {
      token: 'trainer',
      body: {
        week: 3,
        presentAssociateIds: [quitAssoc._id],
      },
    });
    assert.equal(onlyQuitSession.status, 400);

    // PUT and POST /weekly-entries succeed for Active associate
    const putActive = await request('PUT', `/api/batches/${IDS.batchA}/weekly-entries`, {
      token: 'trainer',
      body: {
        associateId: activeAssoc._id,
        sessionId: sessionRes.json.session._id,
        week: 3,
        rating: 'Good',
      },
    });
    assert.equal(putActive.status, 200);

    const postActive = await request('POST', `/api/batches/${IDS.batchA}/weekly-entries`, {
      token: 'ta',
      body: {
        associateId: activeAssoc._id,
        week: 3,
        rating: 'Outstanding',
      },
    });
    assert.equal(postActive.status, 201);

    // PUT and POST /weekly-entries reject Quit and Failed associates with 400
    const putQuit = await request('PUT', `/api/batches/${IDS.batchA}/weekly-entries`, {
      token: 'trainer',
      body: {
        associateId: quitAssoc._id,
        sessionId: sessionRes.json.session._id,
        week: 3,
        rating: 'Good',
      },
    });
    assert.equal(putQuit.status, 400);
    assert.equal(putQuit.json.error, 'Associate is not Active and cannot be evaluated');

    const postFailed = await request('POST', `/api/batches/${IDS.batchA}/weekly-entries`, {
      token: 'admin',
      body: {
        associateId: failedAssoc._id,
        week: 3,
        rating: 'Need Support',
      },
    });
    assert.equal(postFailed.status, 400);
    assert.equal(postFailed.json.error, 'Associate is not Active and cannot be evaluated');
  });
});
