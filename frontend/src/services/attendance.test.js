import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { setTokenProvider } from './apiClient.js';
import {
  attendanceService,
  ATTENDANCE_MARKERS,
  normalizeAttendanceStatus,
} from './attendanceService.js';
import { buildAttendanceSheetRows } from '../utils/attendanceExport.js';

setTokenProvider(async () => 'mock-firebase-token');

function createFetchMock(responder) {
  const calls = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    const parsedBody = options.body ? JSON.parse(options.body) : undefined;
    calls.push({
      url,
      method: options.method || 'GET',
      headers: options.headers,
      body: parsedBody,
    });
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

test('ATTENDANCE_MARKERS and normalizeAttendanceStatus enforce strictly Present, Late, Absent', () => {
  assert.deepEqual(ATTENDANCE_MARKERS, ['Present', 'Late', 'Absent']);
  assert.equal(normalizeAttendanceStatus('present'), 'Present');
  assert.equal(normalizeAttendanceStatus('Late'), 'Late');
  assert.equal(normalizeAttendanceStatus('absent'), 'Absent');
  assert.equal(normalizeAttendanceStatus('leave'), 'Absent');
  assert.equal(normalizeAttendanceStatus('unknown'), 'Absent');
  assert.equal(normalizeAttendanceStatus(null), 'Absent');
});

test('attendanceService.getAttendanceForDate calls GET /api/batches/:batchId/attendance?date=... and normalizes records', async () => {
  const mock = createFetchMock(async () => ({
    body: {
      record: {
        _id: 'att-1',
        batchId: 'b1',
        date: '2026-12-05',
        records: [
          {
            associateId: 'a1',
            associateName: 'Alice',
            status: 'present',
            remarks: 'On time',
          },
          {
            associateId: 'a2',
            associateName: 'Bob',
            status: 'leave',
            remarks: 'Legacy marker',
          },
        ],
      },
    },
  }));

  try {
    const sheet = await attendanceService.getAttendanceForDate('b1', '2026-12-05');
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'GET');
    assert.ok(mock.calls[0].url.endsWith('/api/batches/b1/attendance?date=2026-12-05'));
    assert.equal(mock.calls[0].headers.Authorization, 'Bearer mock-firebase-token');
    assert.equal(sheet.id, 'att-1');
    assert.equal(sheet.records.length, 2);
    assert.equal(sheet.records[0].studentId, 'a1');
    assert.equal(sheet.records[0].associateId, 'a1');
    assert.equal(sheet.records[0].status, 'Present');
    assert.equal(sheet.records[1].status, 'Absent');
  } finally {
    mock.restore();
  }
});

test('attendanceService.saveAttendanceForDate calls PUT /api/batches/:batchId/attendance/:date with 3 markers', async () => {
  const mock = createFetchMock(async (url, options, body) => ({
    body: {
      record: {
        _id: 'att-1',
        batchId: 'b1',
        date: '2026-12-05',
        records: body.records,
        summary: { present: 1, late: 1, absent: 1 },
      },
    },
  }));

  try {
    const saved = await attendanceService.saveAttendanceForDate('b1', '2026-12-05', [
      { studentId: 'a1', studentName: 'Alice', status: 'present', remarks: '' },
      { associateId: 'a2', associateName: 'Bob', status: 'Late', remarks: 'Traffic' },
      { studentId: 'a3', studentName: 'Charlie', status: 'leave', remarks: 'Legacy' },
    ]);

    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'PUT');
    assert.ok(mock.calls[0].url.endsWith('/api/batches/b1/attendance/2026-12-05'));
    assert.deepEqual(mock.calls[0].body, {
      records: [
        { associateId: 'a1', associateName: 'Alice', status: 'Present', remarks: '' },
        { associateId: 'a2', associateName: 'Bob', status: 'Late', remarks: 'Traffic' },
        { associateId: 'a3', associateName: 'Charlie', status: 'Absent', remarks: 'Legacy' },
      ],
    });
    assert.equal(saved.summary.present, 1);
    assert.equal(saved.summary.late, 1);
    assert.equal(saved.summary.absent, 1);
  } finally {
    mock.restore();
  }
});

test('attendanceService.getAttendanceSummary calls GET /api/batches/:batchId/attendance/summary', async () => {
  const mock = createFetchMock(async () => ({
    body: {
      batchSummary: {
        totalSessions: 4,
        present: 10,
        late: 2,
        absent: 4,
        attendanceRate: 75,
      },
      associates: [
        {
          associateId: 'a1',
          associateName: 'Alice',
          status: 'Active',
          present: 3,
          late: 1,
          absent: 0,
          totalSessions: 4,
          attendanceRate: 100,
        },
      ],
    },
  }));

  try {
    const result = await attendanceService.getAttendanceSummary('b1', {
      from: '2026-12-01',
      to: '2026-12-05',
    });
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'GET');
    assert.ok(
      mock.calls[0].url.endsWith(
        '/api/batches/b1/attendance/summary?from=2026-12-01&to=2026-12-05',
      ),
    );
    assert.equal(result.batchSummary.totalSessions, 4);
    assert.equal(result.batchSummary.attendanceRate, 75);
    assert.equal(result.associates.length, 1);
    assert.equal(result.associates[0].associateName, 'Alice');
  } finally {
    mock.restore();
  }
});

test('attendanceService.js has zero firebase/firestore imports and AttendancePage.jsx uses 3 markers & RBAC/lifecycle guards', async () => {
  const [serviceSource, pageSource] = await Promise.all([
    fs.readFile(new URL('./attendanceService.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../components/batch/AttendancePage.jsx', import.meta.url), 'utf8'),
  ]);

  assert.equal(serviceSource.includes('firebase/firestore'), false);
  assert.equal(serviceSource.includes('firebase-config'), false);
  assert.ok(serviceSource.includes('apiRequest'));

  assert.ok(pageSource.includes('filterActiveAssociates'));
  assert.ok(pageSource.includes('canMarkAttendance'));
  assert.equal(pageSource.includes('"leave"'), false);
  assert.equal(pageSource.includes("'leave'"), false);
});

test('buildAttendanceSheetRows exports strictly Present, Late, Absent and never emits leave', () => {
  const csv = buildAttendanceSheetRows({
    batchName: 'Batch Alpha',
    date: '2026-12-05',
    attendanceRows: [
      { studentName: 'Alice', status: 'present', remarks: 'Good', markedBy: 't1' },
      { studentName: 'Bob', status: 'late', remarks: '10m', markedBy: 't1' },
      { studentName: 'Charlie', status: 'leave', remarks: 'Sick', markedBy: 't1' },
    ],
    associateSummaryRows: [
      {
        associateName: 'Alice',
        status: 'Active',
        present: 1,
        late: 0,
        absent: 0,
        totalSessions: 1,
        attendanceRate: 100,
      },
    ],
  });

  assert.ok(csv.includes('"Present"'));
  assert.ok(csv.includes('"Late"'));
  assert.ok(csv.includes('"Absent"'));
  assert.equal(/\bleave\b/i.test(csv), false);
  assert.ok(csv.includes('"Attendance Rate (%)"'));
  assert.ok(csv.includes('"100"'));
});
