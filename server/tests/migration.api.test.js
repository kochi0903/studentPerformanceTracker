import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';
import Associate from '../src/models/Associate.js';
import LiveSession from '../src/models/LiveSession.js';
import WeeklyEntry from '../src/models/WeeklyEntry.js';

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
    async insertMany(docs) {
      const created = [];
      for (const data of docs) {
        created.push(await this.create(data));
      }
      return created;
    },
    async findOneAndUpdate(filter = {}, update = {}, options = {}) {
      let idx = store.findIndex((d) => matchesCondition(d, filter));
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
    async findOneAndDelete(filter = {}) {
      const idx = store.findIndex((d) => matchesCondition(d, filter));
      if (idx < 0) return null;
      const [removed] = store.splice(idx, 1);
      return removed;
    },
    async deleteMany(filter = {}) {
      let deletedCount = 0;
      for (let i = store.length - 1; i >= 0; i -= 1) {
        if (matchesCondition(store[i], filter)) {
          store.splice(i, 1);
          deletedCount += 1;
        }
      }
      return { deletedCount };
    },
  };
}

describe('Phase 3 Wave 1 API Migration: batches, associates, sessions, weekly-entries, settings', () => {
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
    batchB: new mongoose.Types.ObjectId().toString(),
  };

  const TOKENS = {
    admin: { uid: 'uid-admin', email: 'admin@example.com', name: 'Admin' },
    manager: { uid: 'uid-manager', email: 'manager@example.com', name: 'Manager' },
    batch_coordinator: { uid: 'uid-coord', email: 'coord@example.com', name: 'Coordinator' },
    trainer: { uid: 'uid-trainer', email: 'trainer@example.com', name: 'Trainer' },
    ta: { uid: 'uid-ta', email: 'ta@example.com', name: 'TA' },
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
      milestones: d.milestones ?? [{ code: 'MS-01', label: 'Milestone 1', order: 1, enabled: true }],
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
      tags: d.tags ?? [],
    }));
    liveSessionModel = createInMemoryModel((d) => ({
      batchId: String(d.batchId),
      week: d.week,
      date: d.date ?? new Date(),
      status: d.status ?? 'active',
      presentAssociateIds: (d.presentAssociateIds ?? []).map(String),
      createdBy: d.createdBy ? String(d.createdBy) : undefined,
      endedAt: d.endedAt,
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
      updatedBy: d.updatedBy ? String(d.updatedBy) : undefined,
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

    batchModel.store.push(
      {
        _id: IDS.batchA,
        name: 'Batch Alpha',
        description: 'Primary cohort',
        currentMilestone: 'MS-01',
        currentWeek: 1,
        minTestsForSummary: 2,
        isArchived: false,
        createdAt: new Date(),
      },
      {
        _id: IDS.batchB,
        name: 'Batch Beta',
        description: 'Unassigned cohort',
        currentMilestone: 'MS-01',
        currentWeek: 1,
        minTestsForSummary: 2,
        isArchived: false,
        createdAt: new Date(),
      }
    );

    userModel.store.push(
      { _id: IDS.admin, ...TOKENS.admin, firebaseUid: TOKENS.admin.uid, role: 'admin', assignedBatchIds: [], isActive: true },
      { _id: IDS.manager, ...TOKENS.manager, firebaseUid: TOKENS.manager.uid, role: 'manager', assignedBatchIds: [], isActive: true },
      { _id: IDS.coordinator, ...TOKENS.batch_coordinator, firebaseUid: TOKENS.batch_coordinator.uid, role: 'batch_coordinator', assignedBatchIds: [IDS.batchA], isActive: true },
      { _id: IDS.trainer, ...TOKENS.trainer, firebaseUid: TOKENS.trainer.uid, role: 'trainer', assignedBatchIds: [IDS.batchA], isActive: true },
      { _id: IDS.ta, ...TOKENS.ta, firebaseUid: TOKENS.ta.uid, role: 'ta', assignedBatchIds: [IDS.batchA], isActive: true }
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
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  }

  it('Test 1: PATCH and DELETE /api/batches/:batchId enforce RBAC and atomic week increment', async () => {
    // Trainer assigned to batchA can incrementWeek and update name
    const patchTrainer = await request('PATCH', `/api/batches/${IDS.batchA}`, {
      token: 'trainer',
      body: { incrementWeek: true, name: 'Batch Alpha Updated' },
    });
    assert.equal(patchTrainer.status, 200);
    assert.equal(patchTrainer.json.batch.currentWeek, 2);
    assert.equal(patchTrainer.json.batch.name, 'Batch Alpha Updated');

    // Unassigned trainer rejected on batchB
    const patchUnassigned = await request('PATCH', `/api/batches/${IDS.batchB}`, {
      token: 'trainer',
      body: { incrementWeek: true },
    });
    assert.equal(patchUnassigned.status, 403);

    // Manager rejected on PATCH
    const patchManager = await request('PATCH', `/api/batches/${IDS.batchA}`, {
      token: 'manager',
      body: { name: 'Hack' },
    });
    assert.equal(patchManager.status, 403);

    // Trainer cannot DELETE batch
    const delTrainer = await request('DELETE', `/api/batches/${IDS.batchA}`, {
      token: 'trainer',
    });
    assert.equal(delTrainer.status, 403);

    // Admin can DELETE (soft-archive) batch
    const delAdmin = await request('DELETE', `/api/batches/${IDS.batchA}`, {
      token: 'admin',
    });
    assert.equal(delAdmin.status, 200);
    assert.equal(delAdmin.json.batch.isArchived, true);
  });

  it('Test 2: /api/batches/:batchId/associates CRUD, bulk, cascade delete, and RBAC', async () => {
    // Unassigned batch_coordinator gets 403 on GET batchB
    const unauthGet = await request('GET', `/api/batches/${IDS.batchB}/associates`, {
      token: 'batch_coordinator',
    });
    assert.equal(unauthGet.status, 403);

    // Assigned TA can bulk-add associates
    const bulkRes = await request('POST', `/api/batches/${IDS.batchA}/associates/bulk`, {
      token: 'ta',
      body: { names: ['  Alice  ', '', 'Bob', 'Charlie'] },
    });
    assert.equal(bulkRes.status, 201);
    assert.equal(bulkRes.json.associates.length, 3);

    // Manager can GET 200 (sorted by name)
    const listRes = await request('GET', `/api/batches/${IDS.batchA}/associates`, {
      token: 'manager',
    });
    assert.equal(listRes.status, 200);
    assert.deepEqual(
      listRes.json.associates.map((a) => a.name),
      ['Alice', 'Bob', 'Charlie']
    );

    // Manager gets 403 on POST/PATCH/DELETE
    const mgrPost = await request('POST', `/api/batches/${IDS.batchA}/associates`, {
      token: 'manager',
      body: { name: 'Blocked' },
    });
    assert.equal(mgrPost.status, 403);

    const aliceId = listRes.json.associates[0]._id;
    const bobId = listRes.json.associates[1]._id;
    const charlieId = listRes.json.associates[2]._id;

    // Trainer updates Alice status to Quit
    const patchRes = await request(
      'PATCH',
      `/api/batches/${IDS.batchA}/associates/${aliceId}`,
      {
        token: 'trainer',
        body: { status: 'Quit', statusReason: 'Dropped out' },
      }
    );
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json.associate.status, 'Quit');
    assert.ok(patchRes.json.associate.statusUpdatedAt);

    // Seed a weekly entry for Alice to verify cascade delete
    await weeklyEntryModel.create({
      batchId: IDS.batchA,
      associateId: aliceId,
      week: 1,
      rating: 'Good',
    });
    assert.equal(weeklyEntryModel.store.length, 1);

    // Delete Alice cascades to WeeklyEntry
    const delRes = await request(
      'DELETE',
      `/api/batches/${IDS.batchA}/associates/${aliceId}`,
      { token: 'trainer' }
    );
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json.deletedId, aliceId);
    assert.equal(weeklyEntryModel.store.length, 0);

    // Bulk delete Bob & Charlie
    const bulkDelRes = await request(
      'POST',
      `/api/batches/${IDS.batchA}/associates/bulk-delete`,
      {
        token: 'ta',
        body: { associateIds: [bobId, charlieId] },
      }
    );
    assert.equal(bulkDelRes.status, 200);
    assert.equal(bulkDelRes.json.deletedIds.length, 2);
    assert.equal(associateModel.store.length, 0);
  });

  it('Test 3: /api/batches/:batchId/sessions lifecycle and RBAC', async () => {
    const assoc = await associateModel.create({
      batchId: IDS.batchA,
      name: 'Session Active Associate',
      status: 'Active',
    });
    const assocId = assoc._id;

    // Manager cannot create session
    const mgrCreate = await request('POST', `/api/batches/${IDS.batchA}/sessions`, {
      token: 'manager',
      body: { week: 1, presentAssociateIds: [assocId] },
    });
    assert.equal(mgrCreate.status, 403);

    // Trainer creates session
    const createRes = await request('POST', `/api/batches/${IDS.batchA}/sessions`, {
      token: 'trainer',
      body: { week: 2, presentAssociateIds: [assocId] },
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.json.session.status, 'active');
    const sessionId = createRes.json.session._id;

    // Assigned coordinator can GET list and GET by ID
    const listRes = await request('GET', `/api/batches/${IDS.batchA}/sessions`, {
      token: 'batch_coordinator',
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.sessions.length, 1);

    const getRes = await request(
      'GET',
      `/api/batches/${IDS.batchA}/sessions/${sessionId}`,
      { token: 'batch_coordinator' }
    );
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json.session._id, sessionId);

    // TA completes session
    const completeRes = await request(
      'PATCH',
      `/api/batches/${IDS.batchA}/sessions/${sessionId}/complete`,
      { token: 'ta', body: {} }
    );
    assert.equal(completeRes.status, 200);
    assert.equal(completeRes.json.session.status, 'completed');
    assert.ok(completeRes.json.session.endedAt);
  });

  it('Test 4: /api/batches/:batchId/weekly-entries upsert, manual entry, week filter, and RBAC', async () => {
    const assoc = await associateModel.create({
      batchId: IDS.batchA,
      name: 'Weekly Active Associate',
      status: 'Active',
    });
    const assocId = assoc._id;
    const sessionId = new mongoose.Types.ObjectId().toString();

    // Manager rejected on PUT and POST
    const mgrPut = await request('PUT', `/api/batches/${IDS.batchA}/weekly-entries`, {
      token: 'manager',
      body: { associateId: assocId, sessionId, week: 1, rating: 'Good' },
    });
    assert.equal(mgrPut.status, 403);

    // First PUT with sessionId creates entry via upsert
    const put1 = await request('PUT', `/api/batches/${IDS.batchA}/weekly-entries`, {
      token: 'trainer',
      body: {
        associateId: assocId,
        sessionId,
        week: 1,
        rating: 'Average',
        notes: 'Initial note',
      },
    });
    assert.equal(put1.status, 200);
    assert.equal(put1.json.entry.rating, 'Average');
    assert.equal(weeklyEntryModel.store.length, 1);

    // Second PUT for same (sessionId, associateId) updates instead of duplicating
    const put2 = await request('PUT', `/api/batches/${IDS.batchA}/weekly-entries`, {
      token: 'ta',
      body: {
        associateId: assocId,
        sessionId,
        week: 1,
        rating: 'Outstanding',
        isStarMoment: true,
        feedback: 'Great answer',
      },
    });
    assert.equal(put2.status, 200);
    assert.equal(put2.json.entry.rating, 'Outstanding');
    assert.equal(put2.json.entry.starFlag, true);
    assert.equal(put2.json.entry.notes, 'Great answer');
    assert.equal(weeklyEntryModel.store.length, 1);

    // Manual POST without sessionId creates a new document (week 2)
    const postManual = await request(
      'POST',
      `/api/batches/${IDS.batchA}/weekly-entries`,
      {
        token: 'trainer',
        body: { studentId: assocId, week: 2, rating: 'Good' },
      }
    );
    assert.equal(postManual.status, 201);
    assert.equal(weeklyEntryModel.store.length, 2);

    // GET ?week=1 filters properly
    const week1Res = await request(
      'GET',
      `/api/batches/${IDS.batchA}/weekly-entries?week=1`,
      { token: 'manager' }
    );
    assert.equal(week1Res.status, 200);
    assert.equal(week1Res.json.entries.length, 1);
    assert.equal(week1Res.json.entries[0].week, 1);
  });

  it('Test 5: /api/settings GET returns default/stored config and PUT enforces admin/trainer', async () => {
    // Default GET for manager
    const getDefault = await request('GET', '/api/settings', { token: 'manager' });
    assert.equal(getDefault.status, 200);
    assert.equal(getDefault.json.settings.key, 'workspace');
    assert.deepEqual(getDefault.json.settings.ratingRules, []);

    // Manager, TA, and Batch Coordinator get 403 on PUT
    for (const role of ['manager', 'ta', 'batch_coordinator']) {
      const denied = await request('PUT', '/api/settings', {
        token: role,
        body: { ratingRules: [{ label: 'Rule 1' }] },
      });
      assert.equal(denied.status, 403, `Expected 403 for ${role}`);
    }

    // Trainer can PUT settings
    const trainerPut = await request('PUT', '/api/settings', {
      token: 'trainer',
      body: {
        ratingRules: [{ rating: 'Outstanding', description: 'Top tier' }],
        minTestsForSummary: 3,
      },
    });
    assert.equal(trainerPut.status, 200);
    assert.equal(trainerPut.json.settings.ratingRules.length, 1);
    assert.equal(trainerPut.json.settings.minTestsForSummary, 3);

    // GET reflects stored settings
    const getUpdated = await request('GET', '/api/settings', {
      token: 'batch_coordinator',
    });
    assert.equal(getUpdated.status, 200);
    assert.equal(getUpdated.json.settings.minTestsForSummary, 3);
  });

  it('Test 6: Mongoose schemas declare non-redundant compound indexes', () => {
    const assocIndexes = Associate.schema.indexes();
    assert.ok(
      assocIndexes.some(([fields]) => fields.batchId === 1 && fields.status === 1),
      'Associate must declare { batchId: 1, status: 1 }'
    );
    assert.ok(
      !assocIndexes.some(([fields]) => Object.keys(fields).length === 1 && fields.batchId === 1),
      'Associate must not declare redundant single-field { batchId: 1 }'
    );

    const sessionIndexes = LiveSession.schema.indexes();
    assert.ok(
      sessionIndexes.some(
        ([fields]) => fields.batchId === 1 && fields.week === -1 && fields.createdAt === -1
      ),
      'LiveSession must declare { batchId: 1, week: -1, createdAt: -1 }'
    );

    const entryIndexes = WeeklyEntry.schema.indexes();
    assert.ok(
      entryIndexes.some(([fields]) => fields.batchId === 1 && fields.week === 1),
      'WeeklyEntry must declare { batchId: 1, week: 1 }'
    );
    assert.ok(
      entryIndexes.some(
        ([fields, opts]) =>
          fields.sessionId === 1 &&
          fields.associateId === 1 &&
          opts.unique === true &&
          opts.partialFilterExpression?.sessionId?.$type === 'objectId'
      ),
      'WeeklyEntry must declare unique partialFilterExpression index on (sessionId, associateId)'
    );
  });
});
