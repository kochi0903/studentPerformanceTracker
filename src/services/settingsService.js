import { apiRequest } from './apiClient.js';

export const settingsService = {
  getAppSettings: async () => {
    const data = await apiRequest('/api/settings');
    return data.settings || { ratingRules: [] };
  },

  updateAppSettings: async (config) => {
    const data = await apiRequest('/api/settings', {
      method: 'PUT',
      body: config,
    });
    return data.settings || { ...config };
  },
};
