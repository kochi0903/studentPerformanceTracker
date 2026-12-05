import { apiRequest } from './apiClient.js';

export function normalizeBatch(batch) {
  if (!batch) return null;
  return {
    ...batch,
    id: String(batch._id || batch.id),
  };
}

/**
 * Service for managing training batches via the Express REST API.
 */
export const batchService = {
  /**
   * Create a new batch.
   * @param {string} _ownerId - Ignored on client; server derives owner from verified token.
   * @param {Object} batchData - The batch details (name, description, includeMs04, milestones).
   */
  createBatch: async (_ownerId, batchData) => {
    const data = await apiRequest('/api/batches', {
      method: 'POST',
      body: batchData,
    });
    return normalizeBatch(data.batch);
  },

  /**
   * Fetch all active batches visible to the current user.
   */
  getAllBatches: async () => {
    const data = await apiRequest('/api/batches');
    return (data.batches || []).map(normalizeBatch);
  },

  /**
   * Fetch batches scoped by the current user's role on the server.
   */
  getBatches: async () => {
    const data = await apiRequest('/api/batches');
    return (data.batches || []).map(normalizeBatch);
  },

  /**
   * Fetch a single batch by ID.
   * @param {string} batchId
   */
  getBatchById: async (batchId) => {
    const data = await apiRequest(`/api/batches/${batchId}`);
    return data.batch ? normalizeBatch(data.batch) : null;
  },

  /**
   * Update batch details.
   * @param {string} batchId
   * @param {Object} payload
   */
  updateBatch: async (batchId, payload) => {
    const data = await apiRequest(`/api/batches/${batchId}`, {
      method: 'PATCH',
      body: payload,
    });
    return normalizeBatch(data.batch);
  },

  /**
   * Update the active milestone of a batch.
   * @param {string} batchId
   * @param {string} currentMilestone
   */
  updateBatchMilestone: async (batchId, currentMilestone) =>
    batchService.updateBatch(batchId, { currentMilestone }),

  /**
   * Atomically increment the current week of a batch.
   * @param {string} batchId
   */
  incrementWeek: async (batchId) => {
    const data = await apiRequest(`/api/batches/${batchId}`, {
      method: 'PATCH',
      body: { incrementWeek: true },
    });
    return normalizeBatch(data.batch);
  },

  /**
   * Archive a batch (soft delete).
   * @param {string} batchId
   */
  archiveBatch: async (batchId) => {
    const data = await apiRequest(`/api/batches/${batchId}`, {
      method: 'DELETE',
    });
    return data.batch ? normalizeBatch(data.batch) : null;
  },
};
