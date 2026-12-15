import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../../firebase/firebase-config';
import { VALID_ROLES } from '../utils/accessRules';
import { serializeDoc } from '../utils/firestore';
import { auditService } from './auditService';

const USERS_COLLECTION = 'users';

/**
 * Service for listing users and managing roles (Admin).
 */
export const userService = {
  getAllUsers: async () => {
    try {
      const snapshot = await getDocs(collection(db, USERS_COLLECTION));
      return snapshot.docs
        .map((docSnap) => serializeDoc({ id: docSnap.id, ...docSnap.data() }))
        .sort((a, b) => (a.name || a.email || '').localeCompare(b.name || b.email || ''));
    } catch (error) {
      console.error('Error fetching users:', error);
      throw error;
    }
  },

  updateUserRole: async (targetUid, nextRole, actor) => {
    const normalizedRole = String(nextRole || '').toLowerCase();
    if (!targetUid || !VALID_ROLES.includes(normalizedRole)) {
      throw new Error(`Invalid role: ${nextRole}`);
    }

    try {
      const userRef = doc(db, USERS_COLLECTION, targetUid);
      await updateDoc(userRef, {
        role: normalizedRole,
        updatedAt: serverTimestamp(),
      });

      await auditService.logAction({
        actor,
        action: 'USER_ROLE_UPDATED',
        targetType: 'user',
        targetId: targetUid,
        details: { nextRole: normalizedRole },
      });

      return { uid: targetUid, role: normalizedRole };
    } catch (error) {
      console.error('Error updating user role:', error);
      throw error;
    }
  },
};
