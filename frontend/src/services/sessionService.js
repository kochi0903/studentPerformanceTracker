import { apiRequest } from './apiClient.js';
import { normalizeEntry, studentService } from './studentService.js';

const sessionBatchMap = new Map();
const LIVE_POLL_INTERVAL_MS = 5000;

export function normalizeSession(session) {
  if (!session) return null;
  return {
    ...session,
    id: String(session._id || session.id),
  };
}

/**
 * Service for managing live session lifecycle and weekly entry writes via Express REST API.
 * @module sessionService
 */
export const sessionService = {
  /**
   * Create a new live session.
   * @param {string} batchId
   * @param {string} _ownerId - Ignored on client; server records req.user._id.
   * @param {number} week - The current week number (from batch.currentWeek)
   * @param {string[]} [presentAssociateIds] - Active associate IDs included in the session pool
   */
  createSession: async (batchId, _ownerId, week, presentAssociateIds) => {
    const body = Array.isArray(presentAssociateIds)
      ? { week, presentAssociateIds }
      : { week };
    const data = await apiRequest(`/api/batches/${batchId}/sessions`, {
      method: 'POST',
      body,
    });
    const session = normalizeSession(data.session);
    if (session?.id) {
      sessionBatchMap.set(session.id, batchId);
    }
    return session;
  },

  /**
   * Mark a session as completed/stopped and persist endedAt timestamp.
   * @param {string} sessionId
   * @param {'completed'|'stopped'} status
   * @param {string} [batchId]
   */
  endSession: async (sessionId, status = 'completed', batchId) => {
    const resolvedBatchId =
      batchId ||
      sessionBatchMap.get(sessionId) ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('activeBatchId') : null);

    const data = await apiRequest(
      `/api/batches/${resolvedBatchId}/sessions/${sessionId}/complete`,
      {
        method: 'PATCH',
        body: { status },
      }
    );
    return normalizeSession(data.session);
  },

  /**
   * Write a weekly performance entry for a student, tagged with the active sessionId.
   * Delegates to studentService.addWeeklyEntry so all entry schema stays in one place.
   */
  addWeeklyEntry: async (batchId, studentId, week, sessionId, ratingData) => {
    return studentService.addWeeklyEntry(batchId, studentId, week, {
      ...ratingData,
      sessionId,
    });
  },

  /**
   * Poll weekly entries for a batch's current week every 5 seconds.
   * Returns an unsubscribe function — call it on component unmount.
   * @param {string} batchId
   * @param {number} week
   * @param {function(Array): void} callback
   * @returns {function} unsubscribe
   */
  getSessionEntriesLive: (batchId, week, callback) => {
    let cancelled = false;

    const fetchEntries = async () => {
      try {
        const data = await apiRequest(
          `/api/batches/${batchId}/weekly-entries?week=${encodeURIComponent(week)}`
        );
        if (!cancelled) {
          const entries = (data.entries || []).map(normalizeEntry);
          callback(entries);
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Live entries polling error:', error);
        }
      }
    };

    fetchEntries();
    const timer = setInterval(fetchEntries, LIVE_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  },
};
