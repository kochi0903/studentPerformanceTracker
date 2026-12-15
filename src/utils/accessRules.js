export const VALID_ROLES = ['admin', 'manager', 'coordinator', 'trainer'];

export const normalizeRole = (user) => {
    const raw = (user?.role || 'trainer').toLowerCase();
    return VALID_ROLES.includes(raw) ? raw : 'trainer';
};

export function isMappedTrainer(user, batchRecord = null) {
    if (!user?.uid || !batchRecord) return false;
    const secondary = Array.isArray(batchRecord.secondaryTrainerUids)
        ? batchRecord.secondaryTrainerUids
        : [];
    return (
        batchRecord.primaryTrainerUid === user.uid ||
        secondary.includes(user.uid) ||
        batchRecord.ownerId === user.uid
    );
}

export function isMappedCoordinator(user, batchRecord = null) {
    if (!user?.uid || !batchRecord) return false;
    return batchRecord.coordinatorUid === user.uid;
}

export function canCreateBatch(user) {
    const role = normalizeRole(user);
    return Boolean(user) && (role === 'admin' || role === 'manager');
}

export function canDeleteBatch(user) {
    return Boolean(user) && normalizeRole(user) === 'admin';
}

export function canMapBatchStaff(user) {
    const role = normalizeRole(user);
    return Boolean(user) && (role === 'admin' || role === 'manager');
}

export function canViewAuditLogs(user) {
    return Boolean(user) && normalizeRole(user) === 'admin';
}

export function canEditAttendance(user, batchRecord = null) {
    if (!user) return false;
    const role = normalizeRole(user);
    if (role === 'admin') return true;
    if (role === 'trainer') return isMappedTrainer(user, batchRecord);
    return false;
}

export function canManageStudents(user, batchRecord = null) {
    if (!user) return false;
    const role = normalizeRole(user);
    if (role === 'admin') return true;
    if (role === 'trainer') return isMappedTrainer(user, batchRecord);
    return false;
}

export function canRequestStudentDrop(user, batchRecord = null) {
    return canManageStudents(user, batchRecord);
}

export function canDirectDropStudent(user, batchRecord = null) {
    if (!user) return false;
    const role = normalizeRole(user);
    if (role === 'admin') return true;
    if (role === 'coordinator') return isMappedCoordinator(user, batchRecord);
    return false;
}

export function canApproveStudentDrop(user, batchRecord = null) {
    if (!user) return false;
    const role = normalizeRole(user);
    if (role === 'admin' || role === 'manager') return true;
    if (role === 'coordinator') return isMappedCoordinator(user, batchRecord);
    return false;
}

export function canViewBatch(user, batchId, allowedBatchIds = [], batchRecord = null) {
    if (!user || !batchId) return false;

    const role = normalizeRole(user);
    if (role === 'admin' || role === 'manager') return true;

    const visibleIds = Array.isArray(allowedBatchIds) ? allowedBatchIds : [];
    if (visibleIds.includes(batchId)) return true;

    if (role === 'trainer') return isMappedTrainer(user, batchRecord);
    if (role === 'coordinator') return isMappedCoordinator(user, batchRecord);

    return false;
}

export function getVisibleBatchIds(user, batches = [], accessRecords = []) {
    if (!user) return [];

    const role = normalizeRole(user);
    if (role === 'admin' || role === 'manager') {
        return (batches || []).map((batch) => batch?.id).filter(Boolean);
    }

    if (role === 'trainer') {
        return (batches || [])
            .filter((batch) => isMappedTrainer(user, batch))
            .map((batch) => batch.id)
            .filter(Boolean);
    }

    if (role === 'coordinator') {
        const mappedIds = (batches || [])
            .filter((batch) => isMappedCoordinator(user, batch))
            .map((batch) => batch.id)
            .filter(Boolean);
        const legacyGranted = (accessRecords || [])
            .filter((entry) => entry?.managerUid === user.uid && entry?.isActive !== false)
            .map((entry) => entry?.batchId)
            .filter(Boolean);
        return [...new Set([...mappedIds, ...legacyGranted])];
    }

    return [];
}
