import { apiRequest } from './apiClient.js';

export function normalizeAssociate(doc) {
  if (!doc) return null;
  return {
    ...doc,
    id: String(doc._id || doc.id),
  };
}

export function normalizeEntry(doc) {
  if (!doc) return null;
  const resolvedAssociateId = String(doc.associateId || doc.studentId || '');
  const resolvedNotes = doc.notes ?? doc.feedback ?? '';
  return {
    ...doc,
    id: String(doc._id || doc.id),
    studentId: resolvedAssociateId,
    associateId: resolvedAssociateId,
    isStarMoment: Boolean(doc.starFlag ?? doc.isStarMoment),
    feedback: resolvedNotes,
    notes: resolvedNotes,
    ratedAt: doc.updatedAt || doc.createdAt || doc.ratedAt || null,
  };
}

function resolveBatchId(batchId) {
  if (batchId) return batchId;
  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem('activeBatchId');
  }
  return null;
}

/**
 * Service for managing associate (student) records and weekly performance entries via Express REST API.
 */
export const studentService = {
  /**
   * Bulk add students to a batch.
   * @param {string} batchId
   * @param {string[]} names
   */
  addStudentsBulk: async (batchId, names) => {
    const data = await apiRequest(`/api/batches/${batchId}/associates/bulk`, {
      method: 'POST',
      body: { names },
    });
    return (data.associates || []).map(normalizeAssociate);
  },

  /**
   * Fetch all students for a specific batch.
   * @param {string} batchId
   */
  getStudentsByBatch: async (batchId) => {
    const data = await apiRequest(`/api/batches/${batchId}/associates`);
    return (data.associates || []).map(normalizeAssociate);
  },

  /**
   * Fetch all weekly entries for a batch.
   * @param {string} batchId
   */
  getWeeklyEntries: async (batchId) => {
    const data = await apiRequest(`/api/batches/${batchId}/weekly-entries`);
    return (data.entries || []).map(normalizeEntry);
  },

  /**
   * Delete a student and their entries.
   * @param {string} studentId
   * @param {string} [batchId]
   */
  deleteStudent: async (studentId, batchId) => {
    const resolvedBatchId = resolveBatchId(batchId);
    return apiRequest(`/api/batches/${resolvedBatchId}/associates/${studentId}`, {
      method: 'DELETE',
    });
  },

  /**
   * Bulk delete students.
   * @param {string[]} studentIds
   * @param {string} [batchId]
   */
  deleteStudentsBulk: async (studentIds, batchId) => {
    const resolvedBatchId = resolveBatchId(batchId);
    return apiRequest(`/api/batches/${resolvedBatchId}/associates/bulk-delete`, {
      method: 'POST',
      body: { associateIds: studentIds },
    });
  },

  /**
   * Add or upsert a performance entry for a student for a specific week.
   * @param {string} batchId
   * @param {string} studentId
   * @param {number} week
   * @param {Object} ratingData
   */
  addWeeklyEntry: async (batchId, studentId, week, ratingData) => {
    const data = await apiRequest(`/api/batches/${batchId}/weekly-entries`, {
      method: 'PUT',
      body: {
        associateId: studentId,
        week,
        ...ratingData,
      },
    });
    return normalizeEntry(data.entry);
  },

  /**
   * Update student details (tags, name, status, etc.).
   * @param {string} studentId
   * @param {Object} payload
   * @param {string} [batchId]
   */
  updateStudent: async (studentId, payload, batchId) => {
    const resolvedBatchId = resolveBatchId(batchId);
    const data = await apiRequest(
      `/api/batches/${resolvedBatchId}/associates/${studentId}`,
      {
        method: 'PATCH',
        body: payload,
      }
    );
    return normalizeAssociate(data.associate);
  },

  /**
   * Update an associate's lifecycle status with audit metadata.
   * @param {string} studentId
   * @param {Object} statusPayload
   * @param {string} [batchId]
   */
  updateAssociateStatus: async (
    studentId,
    { status, reason = '', milestoneCode = null },
    batchId
  ) => {
    const resolvedBatchId = resolveBatchId(batchId);
    const data = await apiRequest(
      `/api/batches/${resolvedBatchId}/associates/${studentId}/status`,
      {
        method: 'PATCH',
        body: { status, reason, milestoneCode },
      }
    );
    return normalizeAssociate(data.associate);
  },

  /**
   * Fetch batch-relative individual associate summary.
   * @param {string} batchId
   * @param {string} associateId
   */
  getAssociateSummary: async (batchId, associateId) => {
    const resolvedBatchId = resolveBatchId(batchId);
    const data = await apiRequest(
      `/api/batches/${resolvedBatchId}/associates/${associateId}/summary`
    );
    return data?.summary || data;
  },
};
