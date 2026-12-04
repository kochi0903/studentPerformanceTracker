import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { createAuthMiddleware } from '../src/middleware/auth.js';

function createInMemoryUserModel(initialUsers = []) {
  let seq = initialUsers.length;
  const store = initialUsers.map((u, idx) => ({
    _id: u._id || `user-${idx + 1}`,
    firebaseUid: u.firebaseUid,
    name: u.name ?? '',
    email: u.email.toLowerCase(),
    role: u.role ?? 'trainer',
    assignedBatchIds: u.assignedBatchIds ?? [],
    isActive: u.isActive ?? true,
  }));

  function wrapDoc(record) {
    return {
      ...record,
      async save() {
        const index = store.findIndex((item) => item._id === this._id);
        const updated = {
          _id: this._id,
          firebaseUid: this.firebaseUid,
          name: this.name,
          email: this.email,
          role: this.role,
          assignedBatchIds: this.assignedBatchIds,
          isActive: this.isActive,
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
    async findOne(query) {
      const conditions = query?.$or || [query];
      const match = store.find((u) =>
        conditions.some((cond) => {
          if (cond.firebaseUid !== undefined && u.firebaseUid === cond.firebaseUid) {
            return true;
          }
          if (cond.email !== undefined && u.email === cond.email) {
            return true;
          }
          return false;
        })
      );
      return match ? wrapDoc(match) : null;
    },
    async create(data) {
      seq += 1;
      const record = {
        _id: `user-${seq}`,
        firebaseUid: data.firebaseUid,
        name: data.name ?? '',
        email: data.email.toLowerCase(),
        role: data.role ?? 'trainer',
        assignedBatchIds: data.assignedBatchIds ?? [],
        isActive: data.isActive ?? true,
      };
      store.push(record);
      return wrapDoc(record);
    },
  };
}

describe('Phase 1 Tracer: /api/health and /api/auth/me', () => {
  let server;
  let baseUrl;
  let userModel;
  let verifyTokenStub;

  before(async () => {
    process.env.NODE_ENV = 'test';
    userModel = createInMemoryUserModel();
    verifyTokenStub = async (token) => {
      if (token === 'valid-admin-token') {
        return {
          uid: 'fb-uid-admin-1',
          email: 'admin@example.com',
          name: 'Admin User',
        };
      }
      if (token === 'valid-new-user-token') {
        return {
          uid: 'fb-uid-new-1',
          email: 'newtrainer@example.com',
          name: 'New Trainer',
        };
      }
      if (token === 'valid-inactive-token') {
        return {
          uid: 'fb-uid-inactive-1',
          email: 'inactive@example.com',
          name: 'Inactive User',
        };
      }
      throw new Error('Invalid Firebase token');
    };

    const authMiddleware = createAuthMiddleware({
      verifyToken: (token) => verifyTokenStub(token),
      userModel: {
        findOne: (q) => userModel.findOne(q),
        create: (d) => userModel.create(d),
      },
    });

    const app = createApp({ authMiddleware });
    server = http.createServer(app);

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    userModel = createInMemoryUserModel([
      {
        _id: 'admin-1',
        email: 'admin@example.com',
        name: '',
        role: 'admin',
        assignedBatchIds: [],
        isActive: true,
      },
      {
        _id: 'inactive-1',
        firebaseUid: 'fb-uid-inactive-1',
        email: 'inactive@example.com',
        name: 'Inactive User',
        role: 'trainer',
        assignedBatchIds: [],
        isActive: false,
      },
    ]);
  });

  it('GET /api/health returns 200 with ok, status, and db state', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.status, 'up');
    assert.equal(typeof body.db, 'string');
    assert.ok(['disconnected', 'connected', 'connecting', 'disconnecting'].includes(body.db));
  });

  it('GET /api/auth/me without Authorization header returns 401', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.ok(body.error);
  });

  it('GET /api/auth/me with invalid Firebase token returns 401', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer invalid-token-xyz' },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.ok(body.error);
  });

  it('GET /api/auth/me with valid token for pre-seeded Admin binds firebaseUid and returns role admin', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer valid-admin-token' },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.user.email, 'admin@example.com');
    assert.equal(body.user.firebaseUid, 'fb-uid-admin-1');
    assert.equal(body.user.role, 'admin');
    assert.equal(body.user.name, 'Admin User');

    const storedAdmin = userModel.store.find((u) => u.email === 'admin@example.com');
    assert.equal(storedAdmin.firebaseUid, 'fb-uid-admin-1');
  });

  it('GET /api/auth/me with valid token for unknown user auto-provisions trainer with empty assignedBatchIds', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer valid-new-user-token' },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.user.email, 'newtrainer@example.com');
    assert.equal(body.user.firebaseUid, 'fb-uid-new-1');
    assert.equal(body.user.role, 'trainer');
    assert.deepEqual(body.user.assignedBatchIds, []);
    assert.equal(body.user.isActive, true);

    const storedUser = userModel.store.find((u) => u.email === 'newtrainer@example.com');
    assert.ok(storedUser);
    assert.equal(storedUser.role, 'trainer');
  });

  it('GET /api/auth/me for a deactivated user (isActive: false) returns 403', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer valid-inactive-token' },
    });
    assert.equal(res.status, 403);
    const body = await res.json();
    assert.equal(body.error, 'Account is deactivated');
  });
});
