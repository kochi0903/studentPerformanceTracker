import {
  addDoc,
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../../firebase/firebase-config';
import { serializeDoc } from '../utils/firestore';

const AUDIT_LOGS_COLLECTION = 'auditLogs';

/**
 * Service for recording and reading immutable audit logs.
 */
export const auditService = {
  /**
   * Record an audit event. Failures are logged without blocking the primary action.
   */
  logAction: async ({
    actor,
    action,
    targetType,
    targetId = '',
    batchId = '',
    details = {},
  }) => {
    if (!actor?.uid || !action) return null;

    try {
      const payload = {
        actorUid: actor.uid,
        actorName: actor.name || actor.email || 'Unknown user',
        actorRole: actor.role || 'trainer',
        action,
        targetType: targetType || 'system',
        targetId: String(targetId || ''),
        batchId: String(batchId || ''),
        details: details || {},
        createdAt: serverTimestamp(),
      };
      const docRef = await addDoc(collection(db, AUDIT_LOGS_COLLECTION), payload);
      return { id: docRef.id, ...payload, createdAt: Date.now() };
    } catch (error) {
      console.error('Failed to write audit log:', error);
      return null;
    }
  },

  /**
   * Fetch recent audit logs for Admin review.
   */
  getAuditLogs: async (maxResults = 100) => {
    try {
      const q = query(
        collection(db, AUDIT_LOGS_COLLECTION),
        orderBy('createdAt', 'desc'),
        limit(maxResults),
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map((docSnap) =>
        serializeDoc({ id: docSnap.id, ...docSnap.data() }),
      );
    } catch (error) {
      console.error('Failed to fetch audit logs:', error);
      throw error;
    }
  },
};
