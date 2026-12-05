import test from 'node:test';
import assert from 'node:assert/strict';
import { setTokenProvider } from '../services/apiClient.js';
import { studentService } from '../services/studentService.js';
import {
  buildAssociateSummaryCsv,
  exportAssociateSummaryCsv,
} from './summaryExport.js';

setTokenProvider(async () => 'mock-summary-token');

function createFetchMock(responder) {
  const calls = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    calls.push({
      url,
      method: options.method || 'GET',
      headers: options.headers,
      body: options.body ? JSON.parse(options.body) : undefined,
    });
    const result = await responder(url, options);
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

test('studentService.getAssociateSummary calls GET /api/batches/:batchId/associates/:associateId/summary with Bearer token', async () => {
  const mockSummary = {
    associate: { _id: 'a1', batchId: 'b1', name: 'Alice', status: 'Active' },
    thresholdMet: true,
    testsTaken: 3,
    requiredTests: 2,
    remainingTests: 0,
  };

  const mock = createFetchMock(async () => ({
    body: mockSummary,
  }));

  try {
    const result = await studentService.getAssociateSummary('b1', 'a1');
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'GET');
    assert.ok(mock.calls[0].url.endsWith('/api/batches/b1/associates/a1/summary'));
    assert.equal(mock.calls[0].headers.Authorization, 'Bearer mock-summary-token');
    assert.equal(result.associate.name, 'Alice');
    assert.equal(result.thresholdMet, true);
  } finally {
    mock.restore();
  }
});

test('buildAssociateSummaryCsv formats unlocked summary (thresholdMet: true) with escaped cells and formula neutralization', () => {
  const summary = {
    associate: {
      _id: 'a1',
      batchId: 'b1',
      name: 'Alice, "Ace" Kumar',
      email: 'alice@example.com',
      associateCode: 'ASC-01',
      status: 'Active',
    },
    thresholdMet: true,
    testsTaken: 3,
    requiredTests: 2,
    remainingTests: 0,
    batchComparison: {
      associateAvgPercentage: 86.5,
      batchAvgPercentage: 78.0,
      deltaFromBatch: 8.5,
      rank: 2,
      percentile: 75,
      activeCount: 10,
      activeRankedCount: 9,
    },
    attendance: {
      present: 8,
      late: 1,
      absent: 1,
      totalSessions: 10,
      attendanceRate: 90,
      batchAttendanceRate: 84,
    },
    categoryBreakdown: [
      {
        category: 'weekly_practice',
        count: 2,
        associateAvg: 88,
        batchAvg: 79,
        deltaFromBatch: 9,
      },
    ],
    progression: [
      {
        assessmentId: 'as1',
        title: '=SUM(A1:A2) Practice 1',
        category: 'weekly_practice',
        milestoneCode: 'MS-01',
        week: 1,
        date: '2026-12-01T00:00:00.000Z',
        score: 44,
        maxScore: 50,
        percentage: 88,
        batchAvg: 79,
        deltaFromBatch: 9,
      },
    ],
    weeklyRatings: [
      {
        week: 1,
        rating: 'Outstanding',
        starFlag: true,
        attended: true,
        completed: true,
        notes: 'Great participation, "solid" answers',
      },
    ],
    strengths: ['Strong Weekly Practice (88% vs 79% batch avg)'],
    focusAreas: ['Keep practicing timed mocks'],
  };

  const csv = buildAssociateSummaryCsv(summary);

  assert.match(csv, /"Alice, ""Ace"" Kumar"/);
  assert.match(csv, /"Threshold Met","Yes"/);
  assert.match(csv, /"Associate Avg \(%\)","86\.5"/);
  assert.match(csv, /"Rank","#2 \/ 9"/);
  assert.match(csv, /"Attendance Rate \(%\)","90"/);
  assert.match(csv, /"'=SUM\(A1:A2\) Practice 1"/);
  assert.match(csv, /"Great participation, ""solid"" answers"/);
  assert.match(csv, /"Strong Weekly Practice \(88% vs 79% batch avg\)"/);
  assert.match(csv, /"Keep practicing timed mocks"/);
});

test('buildAssociateSummaryCsv formats locked summary (thresholdMet: false) with Insufficient Data details', () => {
  const summary = {
    associate: {
      _id: 'a2',
      batchId: 'b1',
      name: 'Bob',
      status: 'Quit',
    },
    thresholdMet: false,
    testsTaken: 1,
    requiredTests: 3,
    remainingTests: 2,
    batchComparison: null,
    categoryBreakdown: [],
    progression: [],
    attendance: {
      present: 3,
      late: 0,
      absent: 2,
      totalSessions: 5,
      attendanceRate: 60,
      batchAttendanceRate: 85,
    },
    weeklyRatings: [
      {
        week: 1,
        rating: 'Need Support',
        starFlag: false,
        attended: true,
        completed: true,
        notes: 'Needs follow-up',
      },
    ],
    strengths: [],
    focusAreas: [],
  };

  const csv = buildAssociateSummaryCsv(summary);

  assert.match(csv, /"Threshold Met","No \(Insufficient Data\)"/);
  assert.match(csv, /"Tests Taken","1"/);
  assert.match(csv, /"Required Tests","3"/);
  assert.match(csv, /"Remaining Tests","2"/);
  assert.match(csv, /"Status","Quit"/);
  assert.match(csv, /"Need Support"/);
});

test('exportAssociateSummaryCsv returns CSV string cleanly when document is unavailable', () => {
  const csv = exportAssociateSummaryCsv({
    associate: { name: 'Test User', status: 'Active' },
    thresholdMet: false,
    testsTaken: 0,
    requiredTests: 2,
    remainingTests: 2,
    attendance: {
      present: 0,
      late: 0,
      absent: 0,
      totalSessions: 0,
      attendanceRate: 0,
      batchAttendanceRate: 0,
    },
    weeklyRatings: [],
    strengths: [],
    focusAreas: [],
  });
  assert.ok(typeof csv === 'string' && csv.includes('"Test User"'));
});
