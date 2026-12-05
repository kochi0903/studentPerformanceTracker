import test from 'node:test';
import assert from 'node:assert/strict';
import { setTokenProvider } from './apiClient.js';
import { batchService, normalizeBatch } from './batchService.js';
import {
  studentService,
  normalizeAssociate,
  normalizeEntry,
} from './studentService.js';
import { sessionService } from './sessionService.js';
import { settingsService } from './settingsService.js';

setTokenProvider(async () => 'mock-firebase-token');

function createFetchMock(responder) {
  const calls = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    const parsedBody = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ url, method: options.method || 'GET', headers: options.headers, body: parsedBody });
    const result = await responder(url, options, parsedBody);
    return {
      ok: result.ok ?? true,
      status: result.status ?? 200,
      json: async () => result.body ?? {},
    };
  };

  return {
    calls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

function setupLocalStorage(initial = {}) {
  const originalLocalStorage = globalThis.localStorage;
  const store = new Map(Object.entries(initial));
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  return () => {
    globalThis.localStorage = originalLocalStorage;
  };
}

test('batchService normalizes _id -> id and calls expected REST endpoints', async () => {
  const mock = createFetchMock(async (url, options) => {
    if (url.endsWith('/api/batches') && (!options.method || options.method === 'GET')) {
      return {
        body: {
          batches: [{ _id: 'b1', name: 'Alpha', currentWeek: 2 }],
        },
      };
    }
    if (url.endsWith('/api/batches/b1') && options.method === 'PATCH') {
      return {
        body: {
          batch: { _id: 'b1', name: 'Alpha', currentWeek: 3 },
        },
      };
    }
    if (url.endsWith('/api/batches/b1') && options.method === 'DELETE') {
      return {
        body: {
          batch: { _id: 'b1', name: 'Alpha', isArchived: true },
        },
      };
    }
    return { body: {} };
  });

  try {
    const batches = await batchService.getBatches();
    assert.equal(batches.length, 1);
    assert.equal(batches[0].id, 'b1');
    assert.equal(mock.calls[0].headers.Authorization, 'Bearer mock-firebase-token');

    const incremented = await batchService.incrementWeek('b1');
    assert.equal(incremented.id, 'b1');
    assert.equal(incremented.currentWeek, 3);
    assert.equal(mock.calls[1].method, 'PATCH');
    assert.deepEqual(mock.calls[1].body, { incrementWeek: true });

    const archived = await batchService.archiveBatch('b1');
    assert.equal(archived.id, 'b1');
    assert.equal(archived.isArchived, true);
    assert.equal(mock.calls[2].method, 'DELETE');

    assert.equal(normalizeBatch(null), null);
  } finally {
    mock.restore();
  }
});

test('studentService normalizes associateId -> studentId, starFlag -> isStarMoment, and calls associate/entry endpoints', async () => {
  const restoreStorage = setupLocalStorage({ activeBatchId: 'b1' });
  const mock = createFetchMock(async (url, options) => {
    if (url.endsWith('/api/batches/b1/associates')) {
      return {
        body: {
          associates: [{ _id: 'a1', name: 'Alice', status: 'Active' }],
        },
      };
    }
    if (url.endsWith('/api/batches/b1/associates/bulk')) {
      return {
        body: {
          associates: [{ _id: 'a2', name: 'Bob', status: 'Active' }],
        },
      };
    }
    if (url.endsWith('/api/batches/b1/associates/bulk-delete')) {
      return { body: { deletedCount: 2 } };
    }
    if (url.endsWith('/api/batches/b1/weekly-entries') && options.method === 'PUT') {
      return {
        body: {
          entry: {
            _id: 'e1',
            batchId: 'b1',
            associateId: 'a1',
            week: 2,
            rating: 'Outstanding',
            starFlag: true,
            notes: 'Great explanation',
            updatedAt: '2026-12-04T10:00:00.000Z',
          },
        },
      };
    }
    return { body: {} };
  });

  try {
    const associates = await studentService.getStudentsByBatch('b1');
    assert.equal(associates[0].id, 'a1');
    assert.equal(normalizeAssociate({ _id: 'a9', name: 'Zoe' }).id, 'a9');

    const added = await studentService.addStudentsBulk('b1', ['Bob']);
    assert.equal(added[0].id, 'a2');
    assert.deepEqual(mock.calls[1].body, { names: ['Bob'] });

    await studentService.deleteStudentsBulk(['a1', 'a2']);
    assert.equal(mock.calls[2].url.endsWith('/api/batches/b1/associates/bulk-delete'), true);
    assert.deepEqual(mock.calls[2].body, { associateIds: ['a1', 'a2'] });

    const entry = await studentService.addWeeklyEntry('b1', 'a1', 2, {
      rating: 'Outstanding',
      isStarMoment: true,
      feedback: 'Great explanation',
    });
    assert.equal(entry.id, 'e1');
    assert.equal(entry.studentId, 'a1');
    assert.equal(entry.isStarMoment, true);
    assert.equal(entry.feedback, 'Great explanation');
    assert.equal(entry.ratedAt, '2026-12-04T10:00:00.000Z');

    const normalized = normalizeEntry({
      _id: 'e2',
      associateId: 'a2',
      starFlag: false,
      notes: 'Solid',
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    assert.equal(normalized.studentId, 'a2');
    assert.equal(normalized.isStarMoment, false);
    assert.equal(normalized.feedback, 'Solid');
  } finally {
    mock.restore();
    restoreStorage();
  }
});

test('sessionService creates session, polls weekly-entries, returns working unsubscribe, and ends session', async () => {
  const mock = createFetchMock(async (url, options) => {
    if (url.endsWith('/api/batches/b1/sessions') && options.method === 'POST') {
      return {
        body: {
          session: { _id: 's1', batchId: 'b1', week: 3, status: 'active' },
        },
      };
    }
    if (url.includes('/api/batches/b1/weekly-entries?week=3')) {
      return {
        body: {
          entries: [
            {
              _id: 'e10',
              associateId: 'a1',
              week: 3,
              rating: 'Good',
              starFlag: false,
              notes: 'On track',
            },
          ],
        },
      };
    }
    if (url.endsWith('/api/batches/b1/sessions/s1/complete') && options.method === 'PATCH') {
      return {
        body: {
          session: { _id: 's1', batchId: 'b1', week: 3, status: 'completed' },
        },
      };
    }
    return { body: {} };
  });

  try {
    const session = await sessionService.createSession('b1', 'u1', 3);
    assert.equal(session.id, 's1');
    assert.equal(mock.calls[0].method, 'POST');
    assert.deepEqual(mock.calls[0].body, { week: 3 });

    let receivedEntries = null;
    const unsubscribe = sessionService.getSessionEntriesLive('b1', 3, (entries) => {
      receivedEntries = entries;
    });
    assert.equal(typeof unsubscribe, 'function');

    await new Promise((resolve) => setTimeout(resolve, 10));
    unsubscribe();

    assert.ok(Array.isArray(receivedEntries));
    assert.equal(receivedEntries[0].id, 'e10');
    assert.equal(receivedEntries[0].studentId, 'a1');

    const completed = await sessionService.endSession('s1', 'completed');
    assert.equal(completed.status, 'completed');
    assert.equal(
      mock.calls.some((c) => c.url.endsWith('/api/batches/b1/sessions/s1/complete') && c.method === 'PATCH'),
      true
    );
  } finally {
    mock.restore();
  }
});

test('settingsService calls GET /api/settings and PUT /api/settings', async () => {
  const mock = createFetchMock(async (url, options) => {
    if (url.endsWith('/api/settings') && (!options.method || options.method === 'GET')) {
      return {
        body: {
          settings: { key: 'workspace', ratingRules: [{ key: 'good', label: 'Good', value: 3 }] },
        },
      };
    }
    if (url.endsWith('/api/settings') && options.method === 'PUT') {
      return {
        body: {
          settings: { key: 'workspace', ratingRules: [{ key: 'good', label: 'Very Good', value: 3 }] },
        },
      };
    }
    return { body: {} };
  });

  try {
    const current = await settingsService.getAppSettings();
    assert.equal(current.ratingRules[0].label, 'Good');

    const updated = await settingsService.updateAppSettings({
      ratingRules: [{ key: 'good', label: 'Very Good', value: 3 }],
    });
    assert.equal(updated.ratingRules[0].label, 'Very Good');
    assert.equal(mock.calls[1].method, 'PUT');
  } finally {
    mock.restore();
  }
});
