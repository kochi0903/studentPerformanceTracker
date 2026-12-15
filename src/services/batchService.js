import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  doc,
  updateDoc,
  serverTimestamp,
  increment,
  getDoc,
  setDoc,
  deleteDoc
} from 'firebase/firestore';
import { db } from '../../firebase/firebase-config';
import { normalizeRole } from '../utils/accessRules';
import { serializeDoc } from '../utils/firestore';
import { auditService } from './auditService';

const BATCHES_COLLECTION = 'batches';
const BATCH_ACCESS_COLLECTION = 'batchAccess';

const serializeBatchDocs = (documents) =>
  documents
    .filter((docSnap) => docSnap && docSnap.exists && docSnap.exists())
    .map((docSnap) => serializeDoc({ id: docSnap.id, ...docSnap.data() }))
    .filter((batch) => batch.isArchived !== true)
    .sort((a, b) => {
      const dateA = a.createdAt ? new Date(a.createdAt) : new Date(0);
      const dateB = b.createdAt ? new Date(b.createdAt) : new Date(0);
      return dateB - dateA;
    });

/**
 * Service for managing training batches in Firestore.
 */
export const batchService = {
  /**
   * Create a new batch.
   * @param {string} ownerId - The UID of the trainer.
   * @param {Object} batchData - The batch details (name, description).
   */
  createBatch: async (actorOrOwnerId, batchData) => {
    try {
      const actor = typeof actorOrOwnerId === 'object' ? actorOrOwnerId : null;
      const ownerId = actor?.uid || actorOrOwnerId;
      const secondaryTrainerUids = Array.isArray(batchData.secondaryTrainerUids)
        ? [...new Set(batchData.secondaryTrainerUids.filter((uid) => uid && uid !== batchData.primaryTrainerUid))]
        : [];
      const startDate = batchData.startDate || null;
      const endDate = batchData.endDate || null;
      if (startDate && endDate && endDate < startDate) {
        throw new Error('End date cannot be earlier than start date.');
      }
      const payload = {
        ...batchData,
        startDate,
        endDate,
        primaryTrainerUid: batchData.primaryTrainerUid || null,
        secondaryTrainerUids,
        coordinatorUid: batchData.coordinatorUid || null,
        createdBy: ownerId,
        ownerId,
        currentWeek: 1,
        isArchived: false,
        createdAt: serverTimestamp(),
        schemaVersion: 2
      };

      const docRef = await addDoc(collection(db, BATCHES_COLLECTION), payload);
      if (actor) {
        await auditService.logAction({
          actor,
          action: 'BATCH_CREATED',
          targetType: 'batch',
          targetId: docRef.id,
          batchId: docRef.id,
          details: { name: batchData.name },
        });
      }

      return {
        id: docRef.id,
        ...payload,
        createdAt: Date.now(),
      };
    } catch (error) {
      console.error("Error creating batch:", error);
      throw error;
    }
  },

  /**
   * Fetch all active batches for a trainer.
   * @param {string} ownerId - The UID of the trainer.
   */
  getAllBatches: async () => {
    try {
      const snapshot = await getDocs(collection(db, BATCHES_COLLECTION));
      return serializeBatchDocs(snapshot.docs);
    } catch (error) {
      console.error('Error fetching all batches:', error);
      throw error;
    }
  },

  getBatches: async (userOrOwnerId) => {
    try {
      const user = typeof userOrOwnerId === 'object' ? userOrOwnerId : null;
      const uid = user?.uid || userOrOwnerId;
      const role = normalizeRole(user);

      if (role === 'admin' || role === 'manager') {
        return batchService.getAllBatches();
      }

      if (role === 'coordinator') {
        const [mappedSnap, legacyAccessSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, BATCHES_COLLECTION),
              where('coordinatorUid', '==', uid),
            ),
          ),
          getDocs(
            query(
              collection(db, BATCH_ACCESS_COLLECTION),
              where('managerUid', '==', uid),
              where('isActive', '==', true),
            ),
          ),
        ]);

        const legacyIds = legacyAccessSnap.docs
          .map((docSnap) => docSnap.data().batchId)
          .filter(Boolean);

        const legacyDocs = await Promise.all(
          legacyIds.map((batchId) => getDoc(doc(db, BATCHES_COLLECTION, batchId))),
        );

        const byId = new Map();
        [...mappedSnap.docs, ...legacyDocs].forEach((docSnap) => {
          if (docSnap?.exists && docSnap.exists()) {
            byId.set(docSnap.id, docSnap);
          }
        });
        return serializeBatchDocs([...byId.values()]);
      }

      const [primarySnap, secondarySnap, ownerSnap] = await Promise.all([
        getDocs(query(collection(db, BATCHES_COLLECTION), where('primaryTrainerUid', '==', uid))),
        getDocs(query(collection(db, BATCHES_COLLECTION), where('secondaryTrainerUids', 'array-contains', uid))),
        getDocs(query(collection(db, BATCHES_COLLECTION), where('ownerId', '==', uid))),
      ]);

      const byId = new Map();
      [...primarySnap.docs, ...secondarySnap.docs, ...ownerSnap.docs].forEach((docSnap) => {
        byId.set(docSnap.id, docSnap);
      });
      return serializeBatchDocs([...byId.values()]);
    } catch (error) {
      console.error('Error fetching batches:', error);
      throw error;
    }
  },

  /**
   * Increment the current week of a batch.
   * @param {string} batchId - The ID of the batch.
   */
  incrementWeek: async (batchId) => {
    try {
      const batchRef = doc(db, BATCHES_COLLECTION, batchId);
      await updateDoc(batchRef, {
        currentWeek: increment(1)
      });
    } catch (error) {
      console.error("Error incrementing week:", error);
      throw error;
    }
  },

  /**
   * Archive a batch (soft delete).
   * @param {string} batchId - The ID of the batch.
   */
  archiveBatch: async (batchId) => {
    try {
      const batchRef = doc(db, BATCHES_COLLECTION, batchId);
      await updateDoc(batchRef, {
        isArchived: true
      });
    } catch (error) {
      console.error("Error archiving batch:", error);
      throw error;
    }
  },

  /**
   * Fetch a single batch by ID.
   * @param {string} batchId - The ID of the batch.
   */
  getBatchById: async (batchId) => {
    try {
      const batchRef = doc(db, BATCHES_COLLECTION, batchId);
      const batchSnap = await getDoc(batchRef);
      if (batchSnap.exists()) {
        return serializeDoc({ id: batchSnap.id, ...batchSnap.data() });
      }
      return null;
    } catch (error) {
      console.error("Error fetching batch by ID:", error);
      throw error;
    }
  },

  updateBatchDates: async (batchId, { startDate = null, endDate = null }, actor = null) => {
    if (startDate && endDate && endDate < startDate) {
      throw new Error('End date cannot be earlier than start date.');
    }

    try {
      const batchRef = doc(db, BATCHES_COLLECTION, batchId);
      await updateDoc(batchRef, {
        startDate: startDate || null,
        endDate: endDate || null,
        updatedAt: serverTimestamp(),
      });

      if (actor) {
        await auditService.logAction({
          actor,
          action: 'BATCH_DATES_UPDATED',
          targetType: 'batch',
          targetId: batchId,
          batchId,
          details: { startDate: startDate || null, endDate: endDate || null },
        });
      }

      return { startDate: startDate || null, endDate: endDate || null };
    } catch (error) {
      console.error('Error updating batch dates:', error);
      throw error;
    }
  },

  updateBatchStaff: async (batchId, staffMapping, actor, changeMeta = null) => {
    const primaryTrainerUid = staffMapping?.primaryTrainerUid || null;
    const coordinatorUid = staffMapping?.coordinatorUid || null;
    const secondaryTrainerUids = Array.isArray(staffMapping?.secondaryTrainerUids)
      ? [...new Set(staffMapping.secondaryTrainerUids.filter((uid) => uid && uid !== primaryTrainerUid))]
      : [];

    try {
      const batchRef = doc(db, BATCHES_COLLECTION, batchId);
      await updateDoc(batchRef, {
        primaryTrainerUid,
        secondaryTrainerUids,
        coordinatorUid,
        updatedAt: serverTimestamp(),
      });

      await auditService.logAction({
        actor,
        action: 'BATCH_STAFF_MAPPED',
        targetType: 'batch',
        targetId: batchId,
        batchId,
        details: {
          primaryTrainerUid,
          secondaryTrainerUids,
          coordinatorUid,
          ...(changeMeta || {}),
        },
      });

      return { primaryTrainerUid, secondaryTrainerUids, coordinatorUid };
    } catch (error) {
      console.error('Error updating batch staff mapping:', error);
      throw error;
    }
  },

  /**
   * Update batch details.
   * @param {string} batchId - The ID of the batch.
   * @param {Object} data - The data to update.
   */
  updateBatch: async (batchId, data) => {
    try {
      const batchRef = doc(db, BATCHES_COLLECTION, batchId);
      await updateDoc(batchRef, {
        ...data,
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      console.error("Error updating batch:", error);
      throw error;
    }
  },

  addBatchAccess: async (managerUid, batchId, grantedBy) => {
    try {
      const accessRef = doc(db, BATCH_ACCESS_COLLECTION, `${managerUid}_${batchId}`);
      await setDoc(accessRef, {
        managerUid,
        batchId,
        grantedBy,
        isActive: true,
        grantedAt: serverTimestamp(),
      }, { merge: true });
      return { managerUid, batchId, grantedBy, isActive: true };
    } catch (error) {
      console.error('Error granting batch access:', error);
      throw error;
    }
  },

  removeBatchAccess: async (managerUid, batchId) => {
    try {
      const accessRef = doc(db, BATCH_ACCESS_COLLECTION, `${managerUid}_${batchId}`);
      await deleteDoc(accessRef);
    } catch (error) {
      console.error('Error removing batch access:', error);
      throw error;
    }
  },

  getBatchAccessByManager: async (managerUid) => {
    try {
      const q = query(
        collection(db, BATCH_ACCESS_COLLECTION),
        where('managerUid', '==', managerUid),
      );

      const snapshot = await getDocs(q);
      return snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
    } catch (error) {
      console.error('Error fetching manager batch access:', error);
      throw error;
    }
  },

  getAllBatchAccess: async () => {
    try {
      const snapshot = await getDocs(collection(db, BATCH_ACCESS_COLLECTION));
      return snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
    } catch (error) {
      console.error('Error fetching all batch access:', error);
      throw error;
    }
  }
};
