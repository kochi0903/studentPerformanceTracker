import { apiRequest } from './apiClient.js';

export const ASSESSMENT_CATEGORIES = [
  'weekly_practice',
  'weekly_assessment',
  'milestone_mock',
  'milestone_exam',
];

export const ASSESSMENT_CATEGORY_LABELS = {
  weekly_practice: 'Weekly Practice',
  weekly_assessment: 'Weekly Assessment',
  milestone_mock: 'Milestone Mock',
  milestone_exam: 'Milestone Exam',
};

export function normalizeAssessment(doc) {
  if (!doc) return null;
  return {
    ...doc,
    id: String(doc._id || doc.id),
    batchId: doc.batchId ? String(doc.batchId) : '',
  };
}

export function normalizeScoreEntry(doc) {
  if (!doc) return null;
  const associateId = String(doc.associateId || doc.studentId || '');
  return {
    ...doc,
    id: String(doc._id || doc.id),
    associateId,
    studentId: associateId,
  };
}

export const assessmentService = {
  getAssessments: async (batchId, { category, milestoneCode } = {}) => {
    const params = new URLSearchParams();
    if (category && category !== 'all') {
      params.set('category', category);
    }
    if (milestoneCode) {
      params.set('milestoneCode', milestoneCode);
    }
    const query = params.toString() ? `?${params.toString()}` : '';
    const data = await apiRequest(`/api/batches/${batchId}/assessments${query}`);
    return (data.assessments || []).map(normalizeAssessment);
  },

  getAssessmentById: async (batchId, assessmentId) => {
    const data = await apiRequest(`/api/batches/${batchId}/assessments/${assessmentId}`);
    return {
      assessment: normalizeAssessment(data.assessment),
      scores: (data.scores || []).map(normalizeScoreEntry),
    };
  },

  createAssessment: async (batchId, payload) => {
    const data = await apiRequest(`/api/batches/${batchId}/assessments`, {
      method: 'POST',
      body: payload,
    });
    return normalizeAssessment(data.assessment);
  },

  deleteAssessment: async (batchId, assessmentId) => {
    return apiRequest(`/api/batches/${batchId}/assessments/${assessmentId}`, {
      method: 'DELETE',
    });
  },

  saveAssessmentScores: async (batchId, assessmentId, entries) => {
    const data = await apiRequest(
      `/api/batches/${batchId}/assessments/${assessmentId}/scores`,
      {
        method: 'PUT',
        body: { entries },
      }
    );
    return {
      assessment: normalizeAssessment(data.assessment),
      scores: (data.scores || []).map(normalizeScoreEntry),
    };
  },

  importAssessmentReport: async (batchId, { assessment, rows }) => {
    const data = await apiRequest(`/api/batches/${batchId}/assessments/import`, {
      method: 'POST',
      body: { assessment, rows },
    });
    return {
      assessment: normalizeAssessment(data.assessment),
      importedCount: data.importedCount ?? 0,
      skippedCount: data.skippedCount ?? 0,
      skippedRows: data.skippedRows || [],
    };
  },
};
