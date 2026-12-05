import { apiRequest } from './apiClient';

export const adminService = {
  async listUsers({ role, isActive, search } = {}) {
    const params = new URLSearchParams();
    if (role) params.set('role', role);
    if (isActive !== undefined && isActive !== '') params.set('isActive', String(isActive));
    if (search && search.trim()) params.set('search', search.trim());

    const query = params.toString();
    const path = query ? `/api/admin/users?${query}` : '/api/admin/users';
    const data = await apiRequest(path);
    return data.users || [];
  },

  async createUser(payload) {
    const data = await apiRequest('/api/admin/users', {
      method: 'POST',
      body: payload,
    });
    return data.user;
  },

  async updateUser(userId, payload) {
    const data = await apiRequest(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      body: payload,
    });
    return data.user;
  },

  async listBatches() {
    const data = await apiRequest('/api/batches');
    return data.batches || [];
  },

  async updateBatchAssignments(batchId, userIds) {
    return apiRequest(`/api/batches/${batchId}/assignments`, {
      method: 'PATCH',
      body: { userIds },
    });
  },
};

export const { listUsers, createUser, updateUser, listBatches, updateBatchAssignments } = adminService;
