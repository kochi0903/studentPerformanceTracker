import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';
import User from '../src/models/User.js';
import Batch from '../src/models/Batch.js';

function makeQueryResult(items) {
  let list = [...items];
  const queryObj = {
    sort(sortSpec) {
      if (sortSpec?.createdAt === -1) {
        list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      }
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
        const set = val.$in.map((x) => String(x));
        if (Array.isArray(docVal)) {
          if (!docVal.some((x) => set.includes(String(x)))) return false;
        } else if (!set.includes(String(docVal))) {
          return false;
        }
        continue;
      }
      if ('$nin' in val) {
        const set = val.$nin.map((x) => String(x));
        if (set.includes(String(docVal))) return false;
        continue;
      }
      if ('$ne' in val) {
        if (docVal === val.$ne) return false;
        continue;
      }
    }

    if (val instanceof RegExp) {
      if (!val.test(String(docVal ?? ''))) return false;
      continue;
    }

    if (Array.isArray(docVal)) {
      if (!docVal.some((x) => String(x) === String(val))) return false;
      continue;
    }

    if (key === '_id') {
      if (String(docVal) !== String(val)) return false;
      continue;
    }

    if (docVal !== val) {
      return false;
    }
  }
  return true;
}

function createInMemoryUserModel(initialUsers = []) {
  const store = initialUsers.map((u) => ({
    _id: String(u._id || new mongoose.Types.ObjectId()),
    firebaseUid: u.firebaseUid,
    name: u.name ?? '',
    email: u.email.toLowerCase(),
    role: u.role ?? 'trainer',
    assignedBatchIds: (u.assignedBatchIds ?? []).map(String),
    isActive: u.isActive ?? true,
    createdAt: u.createdAt || new Date(),
  }));

  function wrapDoc(record) {
    return {
      ...record,
      async save() {
        const index = store.findIndex((item) => String(item._id) === String(this._id));
        const updated = {
          _id: String(this._id),
          firebaseUid: this.firebaseUid,
          name: this.name,
          email: this.email,
          role: this.role,
          assignedBatchIds: (this.assignedBatchIds || []).map(String),
          isActive: this.isActive,
          createdAt: this.createdAt || new Date(),
        };
        if (index >= 0) {
          store[index] = updated;
        }
        return this;
      },
    };
  }

  return {
    store,
    find(query = {}) {
      const matches = store.filter((u) => matchesCondition(u, query)).map(wrapDoc);
      return makeQueryResult(matches);
    },
    async findOne(query = {}) {
      const match = store.find((u) => matchesCondition(u, query));
      return match ? wrapDoc(match) : null;
    },
    async findById(id) {
      const match = store.find((u) => String(u._id) === String(id));
      return match ? wrapDoc(match) : null;
    },
    async create(data) {
      const record = {
        _id: String(data._id || new mongoose.Types.ObjectId()),
        firebaseUid: data.firebaseUid,
        name: data.name ?? '',
        email: data.email.toLowerCase(),
        role: data.role ?? 'trainer',
        assignedBatchIds: (data.assignedBatchIds ?? []).map(String),
        isActive: data.isActive ?? true,
        createdAt: new Date(),
      };
      store.push(record);
      return wrapDoc(record);
    },
    async updateMany(filter = {}, update = {}) {
      let modifiedCount = 0;
      for (const doc of store) {
        if (!matchesCondition(doc, filter)) continue;
        if (update.$addToSet?.assignedBatchIds) {
          const id = String(update.$addToSet.assignedBatchIds);
          if (!doc.assignedBatchIds.includes(id)) {
            doc.assignedBatchIds.push(id);
            modifiedCount += 1;
          }
        }
        if (update.$pull?.assignedBatchIds) {
          const id = String(update.$pull.assignedBatchIds);
          const next = doc.assignedBatchIds.filter((b) => String(b) !== id);
          if (next.length !== doc.assignedBatchIds.length) {
            doc.assignedBatchIds = next;
            modifiedCount += 1;
          }
        }
      }
      return { modifiedCount };
    },
  };
}

function createInMemoryBatchModel(initialBatches = []) {
  const store = initialBatches.map((b) => ({
    _id: String(b._id || new mongoose.Types.ObjectId()),
    name: b.name,
    description: b.description ?? '',
    milestones: b.milestones ?? [{ code: 'MS-01', label: 'Milestone 1', order: 1, enabled: true }],
    currentMilestone: b.currentMilestone ?? 'MS-01',
    currentWeek: b.currentWeek ?? 1,
    minTestsForSummary: b.minTestsForSummary ?? 2,
    createdBy: b.createdBy ? String(b.createdBy) : undefined,
    isArchived: b.isArchived ?? false,
    createdAt: b.createdAt || new Date(),
  }));

  function wrapDoc(record) {
    return {
      ...record,
      async save() {
        const index = store.findIndex((item) => String(item._id) === String(this._id));
        if (index >= 0) {
          store[index] = { ...this };
        }
        return this;
      },
    };
  }

  return {
    store,
    find(query = {}) {
      const matches = store.filter((b) => matchesCondition(b, query)).map(wrapDoc);
      return makeQueryResult(matches);
    },
    async findById(id) {
      const match = store.find((b) => String(b._id) === String(id));
      return match ? wrapDoc(match) : null;
    },
    async create(data) {
      const record = {
        _id: String(data._id || new mongoose.Types.ObjectId()),
        name: data.name,
        description: data.description ?? '',
        milestones: data.milestones ?? [{ code: 'MS-01', label: 'Milestone 1', order: 1, enabled: true }],
        currentMilestone: data.currentMilestone ?? 'MS-01',
        currentWeek: data.currentWeek ?? 1,
        minTestsForSummary: data.minTestsForSummary ?? 2,
        createdBy: data.createdBy ? String(data.createdBy) : undefined,
        isArchived: data.isArchived ?? false,
        createdAt: new Date(),
      };
      store.push(record);
      return wrapDoc(record);
    },
  };
}

describe('Phase 2 RBAC Tracer: 5-Role RBAC, /api/admin/users, and /api/batches', () => {
  let server;
  let baseUrl;
  let userModel;
  let batchModel;

  const IDS = {
    admin: new mongoose.Types.ObjectId().toString(),
    manager: new mongoose.Types.ObjectId().toString(),
    coordinator: new mongoose.Types.ObjectId().toString(),
    trainer: new mongoose.Types.ObjectId().toString(),
    ta: new mongoose.Types.ObjectId().toString(),
    batchA: new mongoose.Types.ObjectId().toString(),
    batchB: new mongoose.Types.ObjectId().toString(),
    batchArchived: new mongoose.Types.ObjectId().toString(),
    unknownBatch: new mongoose.Types.ObjectId().toString(),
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
    userModel = createInMemoryUserModel();
    batchModel = createInMemoryBatchModel();

    const authMiddleware = createAuthMiddleware({
      verifyToken: async (token) => {
        if (TOKENS[token]) {
          return TOKENS[token];
        }
        throw new Error('Invalid token');
      },
      userModel,
    });

    const app = createApp({ authMiddleware, userModel, batchModel });
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    userModel.store.length = 0;
    batchModel.store.length = 0;

    batchModel.store.push(
      {
        _id: IDS.batchA,
        name: 'Batch Alpha',
        description: 'Active A',
        isArchived: false,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        _id: IDS.batchB,
        name: 'Batch Beta',
        description: 'Active B',
        isArchived: false,
        createdAt: new Date('2026-01-02T00:00:00Z'),
      },
      {
        _id: IDS.batchArchived,
        name: 'Batch Archived',
        description: 'Archived',
        isArchived: true,
        createdAt: new Date('2026-01-03T00:00:00Z'),
      }
    );

    userModel.store.push(
      {
        _id: IDS.admin,
        firebaseUid: 'uid-admin',
        name: 'Admin',
        email: 'admin@example.com',
        role: 'admin',
        assignedBatchIds: [],
        isActive: true,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
      {
        _id: IDS.manager,
        firebaseUid: 'uid-manager',
        name: 'Manager',
        email: 'manager@example.com',
        role: 'manager',
        assignedBatchIds: [],
        isActive: true,
        createdAt: new Date('2026-01-02T00:00:00Z'),
      },
      {
        _id: IDS.coordinator,
        firebaseUid: 'uid-coord',
        name: 'Coordinator',
        email: 'coord@example.com',
        role: 'batch_coordinator',
        assignedBatchIds: [IDS.batchA],
        isActive: true,
        createdAt: new Date('2026-01-03T00:00:00Z'),
      },
      {
        _id: IDS.trainer,
        firebaseUid: 'uid-trainer',
        name: 'Trainer',
        email: 'trainer@example.com',
        role: 'trainer',
        assignedBatchIds: [IDS.batchA],
        isActive: true,
        createdAt: new Date('2026-01-04T00:00:00Z'),
      },
      {
        _id: IDS.ta,
        firebaseUid: 'uid-ta',
        name: 'TA',
        email: 'ta@example.com',
        role: 'ta',
        assignedBatchIds: [IDS.batchA],
        isActive: true,
        createdAt: new Date('2026-01-05T00:00:00Z'),
      }
    );
  });

  it('Test 1: Unauthenticated requests to GET /api/admin/users and GET /api/batches return 401', async () => {
    const adminRes = await fetch(`${baseUrl}/api/admin/users`);
    assert.equal(adminRes.status, 401);

    const batchesRes = await fetch(`${baseUrl}/api/batches`);
    assert.equal(batchesRes.status, 401);
  });

  it('Test 2: Non-admin roles receive 403 on admin-only user and batch endpoints', async () => {
    const nonAdminTokens = ['manager', 'batch_coordinator', 'trainer', 'ta'];

    for (const token of nonAdminTokens) {
      const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      };

      const listRes = await fetch(`${baseUrl}/api/admin/users`, { headers });
      assert.equal(listRes.status, 403, `${token} GET /api/admin/users`);

      const createUserRes = await fetch(`${baseUrl}/api/admin/users`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ email: 'new@example.com', role: 'trainer' }),
      });
      assert.equal(createUserRes.status, 403, `${token} POST /api/admin/users`);

      const patchUserRes = await fetch(`${baseUrl}/api/admin/users/${IDS.trainer}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ role: 'ta' }),
      });
      assert.equal(patchUserRes.status, 403, `${token} PATCH /api/admin/users/:userId`);

      const createBatchRes = await fetch(`${baseUrl}/api/batches`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Unauthorized Batch' }),
      });
      assert.equal(createBatchRes.status, 403, `${token} POST /api/batches`);

      const assignRes = await fetch(`${baseUrl}/api/batches/${IDS.batchA}/assignments`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ userIds: [IDS.trainer] }),
      });
      assert.equal(assignRes.status, 403, `${token} PATCH /api/batches/:batchId/assignments`);
    }
  });

  it('Test 3: Admin can POST /api/admin/users (201), gets 409 on duplicate email, and 400 on invalid role or unknown batch ID', async () => {
    const headers = {
      Authorization: 'Bearer admin',
      'Content-Type': 'application/json',
    };

    const createRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: 'newcoord@example.com',
        name: 'New Coordinator',
        role: 'batch_coordinator',
        assignedBatchIds: [IDS.batchA],
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = await createRes.json();
    assert.equal(createdBody.user.email, 'newcoord@example.com');
    assert.equal(createdBody.user.role, 'batch_coordinator');
    assert.deepEqual(createdBody.user.assignedBatchIds, [IDS.batchA]);

    const dupRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: 'NEWCOORD@example.com',
        role: 'trainer',
      }),
    });
    assert.equal(dupRes.status, 409);

    const invalidRoleRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: 'badrole@example.com',
        role: 'superadmin',
      }),
    });
    assert.equal(invalidRoleRes.status, 400);

    const unknownBatchRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: 'badbatch@example.com',
        role: 'trainer',
        assignedBatchIds: [IDS.unknownBatch],
      }),
    });
    assert.equal(unknownBatchRes.status, 400);
  });

  it('Test 4: Admin can PATCH /api/admin/users/:userId (200) and is blocked (400) from self-demotion or self-deactivation', async () => {
    const headers = {
      Authorization: 'Bearer admin',
      'Content-Type': 'application/json',
    };

    const updateRes = await fetch(`${baseUrl}/api/admin/users/${IDS.trainer}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        role: 'batch_coordinator',
        assignedBatchIds: [IDS.batchA, IDS.batchB],
      }),
    });
    assert.equal(updateRes.status, 200);
    const updateBody = await updateRes.json();
    assert.equal(updateBody.user.role, 'batch_coordinator');
    assert.deepEqual(updateBody.user.assignedBatchIds, [IDS.batchA, IDS.batchB]);

    const selfDemoteRes = await fetch(`${baseUrl}/api/admin/users/${IDS.admin}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ role: 'manager' }),
    });
    assert.equal(selfDemoteRes.status, 400);

    const selfDeactivateRes = await fetch(`${baseUrl}/api/admin/users/${IDS.admin}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(selfDeactivateRes.status, 400);
  });

  it('Test 5: GET /api/batches returns all active batches for admin/manager and only assignedBatchIds for coordinator/trainer/ta', async () => {
    for (const token of ['admin', 'manager']) {
      const res = await fetch(`${baseUrl}/api/batches`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      const names = body.batches.map((b) => b.name);
      assert.deepEqual(names, ['Batch Beta', 'Batch Alpha']);
    }

    for (const token of ['batch_coordinator', 'trainer', 'ta']) {
      const res = await fetch(`${baseUrl}/api/batches`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      const names = body.batches.map((b) => b.name);
      assert.deepEqual(names, ['Batch Alpha']);
    }
  });

  it('Test 6: GET /api/batches/:batchId enforces role and assignedBatchIds scope', async () => {
    const managerRes = await fetch(`${baseUrl}/api/batches/${IDS.batchB}`, {
      headers: { Authorization: 'Bearer manager' },
    });
    assert.equal(managerRes.status, 200);

    for (const token of ['batch_coordinator', 'trainer', 'ta']) {
      const allowedRes = await fetch(`${baseUrl}/api/batches/${IDS.batchA}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(allowedRes.status, 200, `${token} allowed batch`);

      const deniedRes = await fetch(`${baseUrl}/api/batches/${IDS.batchB}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(deniedRes.status, 403, `${token} unassigned batch`);
    }
  });

  it('Test 7: PATCH /api/batches/:batchId/assignments syncs assignedBatchIds and rejects invalid userIds with 400', async () => {
    const headers = {
      Authorization: 'Bearer admin',
      'Content-Type': 'application/json',
    };

    const syncRes = await fetch(`${baseUrl}/api/batches/${IDS.batchA}/assignments`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ userIds: [IDS.trainer, IDS.manager] }),
    });
    assert.equal(syncRes.status, 200);
    const syncBody = await syncRes.json();
    assert.equal(syncBody.batchId, IDS.batchA);
    assert.deepEqual(syncBody.assignedUserIds, [IDS.trainer, IDS.manager]);

    const trainerRecord = userModel.store.find((u) => u._id === IDS.trainer);
    const managerRecord = userModel.store.find((u) => u._id === IDS.manager);
    const taRecord = userModel.store.find((u) => u._id === IDS.ta);
    assert.equal(trainerRecord.assignedBatchIds.includes(IDS.batchA), true);
    assert.equal(managerRecord.assignedBatchIds.includes(IDS.batchA), true);
    assert.equal(taRecord.assignedBatchIds.includes(IDS.batchA), false);

    const invalidRes = await fetch(`${baseUrl}/api/batches/${IDS.batchA}/assignments`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ userIds: ['not-an-objectid'] }),
    });
    assert.equal(invalidRes.status, 400);
  });

  it('Test 8: User and Batch Mongoose schemas declare expected RBAC indexes', () => {
    const userIndexes = User.schema.indexes().map(([fields]) => fields);
    assert.ok(
      userIndexes.some((idx) => idx.role === 1 && idx.isActive === 1),
      'User schema missing { role: 1, isActive: 1 } index'
    );
    assert.ok(
      userIndexes.some((idx) => idx.assignedBatchIds === 1),
      'User schema missing { assignedBatchIds: 1 } index'
    );

    const batchIndexes = Batch.schema.indexes().map(([fields]) => fields);
    assert.ok(
      batchIndexes.some((idx) => idx.isArchived === 1 && idx.createdAt === -1),
      'Batch schema missing { isArchived: 1, createdAt: -1 } index'
    );
  });
});
