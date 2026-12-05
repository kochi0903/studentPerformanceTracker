import test from 'node:test';
import assert from 'node:assert/strict';
import { setTokenProvider } from './apiClient.js';
import {
  assessmentService,
  ASSESSMENT_CATEGORIES,
  ASSESSMENT_CATEGORY_LABELS,
} from './assessmentService.js';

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

test('ASSESSMENT_CATEGORIES and ASSESSMENT_CATEGORY_LABELS cover all 4 v2 categories', () => {
  assert.deepEqual(ASSESSMENT_CATEGORIES, [
    'weekly_practice',
    'weekly_assessment',
    'milestone_mock',
    'milestone_exam',
  ]);
  assert.equal(ASSESSMENT_CATEGORY_LABELS.weekly_practice, 'Weekly Practice');
  assert.equal(ASSESSMENT_CATEGORY_LABELS.milestone_mock, 'Milestone Mock');
});

test('assessmentService.getAssessments passes category and milestoneCode query params and normalizes _id', async () => {
  const mock = createFetchMock(async () => ({
    body: {
      assessments: [
        {
          _id: 'assm-1',
          batchId: 'b1',
          title: 'MS-01 Mock 1',
          category: 'milestone_mock',
          milestoneCode: 'MS-01',
          maxScore: 100,
          entryCount: 5,
          averagePercentage: 82.4,
        },
      ],
    },
  }));

  try {
    const items = await assessmentService.getAssessments('b1', {
      category: 'milestone_mock',
      milestoneCode: 'MS-01',
    });
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].method, 'GET');
    assert.ok(
      mock.calls[0].url.endsWith(
        '/api/batches/b1/assessments?category=milestone_mock&milestoneCode=MS-01'
      )
    );
    assert.equal(mock.calls[0].headers.Authorization, 'Bearer mock-firebase-token');
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'assm-1');
  } finally {
    mock.restore();
  }
});

test('assessmentService.createAssessment & deleteAssessment call POST and DELETE endpoints', async () => {
  const mock = createFetchMock(async (url, options, body) => {
    if (options.method === 'POST') {
      return {
        status: 201,
        body: {
          assessment: {
            _id: 'assm-2',
            batchId: 'b1',
            ...body,
          },
        },
      };
    }
    return { body: { deleted: true, assessmentId: 'assm-2' } };
  });

  try {
    const created = await assessmentService.createAssessment('b1', {
      title: 'Weekly 1 Assessment',
      category: 'weekly_assessment',
      week: 1,
      maxScore: 50,
    });
    assert.equal(mock.calls[0].method, 'POST');
    assert.ok(mock.calls[0].url.endsWith('/api/batches/b1/assessments'));
    assert.equal(created.id, 'assm-2');

    const deleted = await assessmentService.deleteAssessment('b1', 'assm-2');
    assert.equal(mock.calls[1].method, 'DELETE');
    assert.ok(mock.calls[1].url.endsWith('/api/batches/b1/assessments/assm-2'));
    assert.equal(deleted.deleted, true);
  } finally {
    mock.restore();
  }
});

test('assessmentService.saveAssessmentScores calls PUT /scores and normalizes associateId', async () => {
  const mock = createFetchMock(async () => ({
    body: {
      assessment: { _id: 'assm-2', batchId: 'b1', title: 'Weekly 1', maxScore: 50 },
      scores: [
        { _id: 'sc-1', associateId: 'a1', score: 45, maxScore: 50, percentage: 90 },
      ],
    },
  }));

  try {
    const res = await assessmentService.saveAssessmentScores('b1', 'assm-2', [
      { associateId: 'a1', score: 45, remarks: 'Great' },
    ]);
    assert.equal(mock.calls[0].method, 'PUT');
    assert.ok(mock.calls[0].url.endsWith('/api/batches/b1/assessments/assm-2/scores'));
    assert.deepEqual(mock.calls[0].body, {
      entries: [{ associateId: 'a1', score: 45, remarks: 'Great' }],
    });
    assert.equal(res.scores[0].id, 'sc-1');
    assert.equal(res.scores[0].studentId, 'a1');
  } finally {
    mock.restore();
  }
});

test('assessmentService.importAssessmentReport calls POST /import with assessment metadata and rows', async () => {
  const mock = createFetchMock(async () => ({
    status: 201,
    body: {
      assessment: { _id: 'assm-3', batchId: 'b1', title: 'Practice 1', source: 'excel_upload' },
      importedCount: 2,
      skippedCount: 1,
      skippedRows: [{ rowNumber: 3, name: 'Quit User', reason: 'Quit' }],
    },
  }));

  try {
    const result = await assessmentService.importAssessmentReport('b1', {
      assessment: { title: 'Practice 1', category: 'weekly_practice', maxScore: 100 },
      rows: [{ associateId: 'a1', score: 85, maxScore: 100, percentage: 85 }],
    });
    assert.equal(mock.calls[0].method, 'POST');
    assert.ok(mock.calls[0].url.endsWith('/api/batches/b1/assessments/import'));
    assert.equal(result.assessment.id, 'assm-3');
    assert.equal(result.importedCount, 2);
    assert.equal(result.skippedCount, 1);
  } finally {
    mock.restore();
  }
});
