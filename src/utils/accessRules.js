export const USER_ROLES = ['admin', 'manager', 'batch_coordinator', 'trainer', 'ta'];
export const ALL_BATCH_ROLES = ['admin', 'manager'];
export const ASSIGNED_BATCH_ROLES = ['batch_coordinator', 'trainer', 'ta'];

export const ROLE_LABELS = {
  admin: 'Admin',
  manager: 'Manager',
  batch_coordinator: 'Batch Coordinator',
  trainer: 'Trainer',
  ta: 'Teaching Assistant',
};

export function normalizeRole(user) {
  const raw = typeof user?.role === 'string' ? user.role.trim().toLowerCase() : '';
  return USER_ROLES.includes(raw) ? raw : 'trainer';
}

function resolveAssignedBatchIds(user, allowedBatchIds = []) {
  const combined = [
    ...(Array.isArray(user?.assignedBatchIds) ? user.assignedBatchIds : []),
    ...(Array.isArray(user?.profile?.assignedBatchIds) ? user.profile.assignedBatchIds : []),
    ...(Array.isArray(allowedBatchIds) ? allowedBatchIds : []),
  ];

  return [...new Set(combined.filter(Boolean).map(String))];
}

function getBatchId(batch) {
  const id = batch?.id ?? batch?._id;
  return id ? String(id) : null;
}

export function canViewBatch(user, batchId, allowedBatchIds = [], batchRecord = null) {
  if (!user || !batchId) return false;

  const role = normalizeRole(user);
  if (ALL_BATCH_ROLES.includes(role)) return true;

  const targetId = String(batchId);
  if (resolveAssignedBatchIds(user, allowedBatchIds).includes(targetId)) {
    return true;
  }

  if (role === 'trainer' && batchRecord && user.uid && batchRecord.ownerId === user.uid) {
    return true;
  }

  return false;
}

export function getVisibleBatchIds(user, batches = [], accessRecords = []) {
  if (!user) return [];

  const role = normalizeRole(user);
  const batchList = Array.isArray(batches) ? batches : [];

  if (ALL_BATCH_ROLES.includes(role)) {
    return [...new Set(batchList.map(getBatchId).filter(Boolean))];
  }

  const grantedFromRecords = (Array.isArray(accessRecords) ? accessRecords : [])
    .filter(
      (entry) =>
        entry?.isActive !== false &&
        user.uid &&
        (entry?.userId === user.uid || entry?.managerUid === user.uid)
    )
    .map((entry) => entry?.batchId);

  const assignedIds = new Set(resolveAssignedBatchIds(user, grantedFromRecords));

  const visible = batchList
    .filter((batch) => {
      const id = getBatchId(batch);
      if (!id) return false;
      if (assignedIds.has(id)) return true;
      return role === 'trainer' && Boolean(user.uid && batch?.ownerId === user.uid);
    })
    .map(getBatchId)
    .filter(Boolean);

  return [...new Set(visible)];
}

export function canManageUsers(user) {
  return Boolean(user) && normalizeRole(user) === 'admin';
}

export function canCreateBatch(user) {
  return Boolean(user) && normalizeRole(user) === 'admin';
}

export function canManageBatch(user) {
  return Boolean(user) && normalizeRole(user) === 'admin';
}

export function canUploadReports(user, batchId, allowedBatchIds = []) {
  return canViewBatch(user, batchId, allowedBatchIds);
}

export function canMarkAttendance(user, batchId, allowedBatchIds = []) {
  if (!user || !batchId) return false;
  const role = normalizeRole(user);
  return role === 'admin' || ((role === 'trainer' || role === 'ta') && canViewBatch(user, batchId, allowedBatchIds));
}

export function canRunLiveSession(user, batchId, allowedBatchIds = []) {
  if (!user || !batchId) return false;
  const role = normalizeRole(user);
  return role === 'admin' || (role === 'trainer' && canViewBatch(user, batchId, allowedBatchIds));
}

export function canEditAssessments(user, batchId, allowedBatchIds = []) {
  if (!user || !batchId) return false;
  const role = normalizeRole(user);
  return role === 'admin' || ((role === 'trainer' || role === 'ta') && canViewBatch(user, batchId, allowedBatchIds));
}
