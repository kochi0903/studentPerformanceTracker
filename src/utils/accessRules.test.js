import test from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_ROLES,
  ALL_BATCH_ROLES,
  ASSIGNED_BATCH_ROLES,
  ROLE_LABELS,
  normalizeRole,
  canViewBatch,
  getVisibleBatchIds,
  canUploadReports,
  canMarkAttendance,
  canRunLiveSession,
  canManageUsers,
  canCreateBatch,
  canManageBatch,
  canEditAssessments,
} from './accessRules.js';

test('role constants and labels cover all 5 RBAC roles', () => {
  assert.deepEqual(USER_ROLES, ['admin', 'manager', 'batch_coordinator', 'trainer', 'ta']);
  assert.deepEqual(ALL_BATCH_ROLES, ['admin', 'manager']);
  assert.deepEqual(ASSIGNED_BATCH_ROLES, ['batch_coordinator', 'trainer', 'ta']);
  assert.equal(ROLE_LABELS.batch_coordinator, 'Batch Coordinator');
  assert.equal(ROLE_LABELS.ta, 'Teaching Assistant');
});

test('normalizeRole defaults to trainer and lowercases valid roles', () => {
  assert.equal(normalizeRole(null), 'trainer');
  assert.equal(normalizeRole({}), 'trainer');
  assert.equal(normalizeRole({ role: 'unknown_role' }), 'trainer');
  assert.equal(normalizeRole({ role: 'ADMIN' }), 'admin');
  assert.equal(normalizeRole({ role: 'Manager' }), 'manager');
  assert.equal(normalizeRole({ role: 'BATCH_COORDINATOR' }), 'batch_coordinator');
  assert.equal(normalizeRole({ role: 'Trainer' }), 'trainer');
  assert.equal(normalizeRole({ role: 'TA' }), 'ta');
});

test('canViewBatch allows admin and manager on any batch, and scopes coordinator/trainer/ta to assigned batches', () => {
  assert.equal(canViewBatch(null, 'b1'), false);
  assert.equal(canViewBatch({ role: 'admin' }, ''), false);

  assert.equal(canViewBatch({ role: 'admin' }, 'b1'), true);
  assert.equal(canViewBatch({ role: 'manager' }, 'b1'), true);
  assert.equal(canViewBatch({ role: 'manager', assignedBatchIds: [] }, 'b2'), true);

  const coordinator = { role: 'batch_coordinator', assignedBatchIds: ['b1'] };
  assert.equal(canViewBatch(coordinator, 'b1'), true);
  assert.equal(canViewBatch(coordinator, 'b2'), false);

  const trainer = { role: 'trainer', uid: 'u1', assignedBatchIds: ['b1'] };
  assert.equal(canViewBatch(trainer, 'b1'), true);
  assert.equal(canViewBatch(trainer, 'b2'), false);
  assert.equal(canViewBatch(trainer, 'b2', ['b2']), true);
  assert.equal(canViewBatch(trainer, 'b3', [], { id: 'b3', ownerId: 'u1' }), true);

  const ta = { role: 'ta', profile: { assignedBatchIds: ['b4'] } };
  assert.equal(canViewBatch(ta, 'b4'), true);
  assert.equal(canViewBatch(ta, 'b5'), false);
});

test('getVisibleBatchIds returns all batches for admin/manager and assigned batches for scoped roles', () => {
  const batches = [
    { id: 'b1', ownerId: 't1' },
    { _id: 'b2', ownerId: 't2' },
    { id: 'b3', ownerId: 't3' },
  ];

  assert.deepEqual(getVisibleBatchIds(null, batches), []);
  assert.deepEqual(getVisibleBatchIds({ role: 'admin' }, batches), ['b1', 'b2', 'b3']);
  assert.deepEqual(getVisibleBatchIds({ role: 'manager' }, batches), ['b1', 'b2', 'b3']);

  assert.deepEqual(
    getVisibleBatchIds({ role: 'batch_coordinator', assignedBatchIds: ['b2'] }, batches),
    ['b2']
  );
  assert.deepEqual(
    getVisibleBatchIds({ role: 'trainer', uid: 't1', assignedBatchIds: ['b2'] }, batches),
    ['b1', 'b2']
  );
  assert.deepEqual(
    getVisibleBatchIds({ role: 'ta', assignedBatchIds: ['b2', 'b3'] }, batches),
    ['b2', 'b3']
  );
});

test('canUploadReports follows batch visibility across all 5 roles', () => {
  assert.equal(canUploadReports({ role: 'admin' }, 'b1'), true);
  assert.equal(canUploadReports({ role: 'manager' }, 'b1'), true);
  assert.equal(canUploadReports({ role: 'batch_coordinator', assignedBatchIds: ['b1'] }, 'b1'), true);
  assert.equal(canUploadReports({ role: 'batch_coordinator', assignedBatchIds: ['b1'] }, 'b2'), false);
  assert.equal(canUploadReports({ role: 'trainer', assignedBatchIds: ['b1'] }, 'b1'), true);
  assert.equal(canUploadReports({ role: 'trainer', assignedBatchIds: ['b1'] }, 'b2'), false);
  assert.equal(canUploadReports({ role: 'ta', assignedBatchIds: ['b1'] }, 'b1'), true);
  assert.equal(canUploadReports({ role: 'ta', assignedBatchIds: ['b1'] }, 'b2'), false);
});

test('canMarkAttendance and canEditAssessments allow admin, trainer, and ta within scope, and deny manager/coordinator', () => {
  assert.equal(canMarkAttendance({ role: 'admin' }, 'b1'), true);
  assert.equal(canMarkAttendance({ role: 'manager' }, 'b1'), false);
  assert.equal(canMarkAttendance({ role: 'batch_coordinator', assignedBatchIds: ['b1'] }, 'b1'), false);
  assert.equal(canMarkAttendance({ role: 'trainer', assignedBatchIds: ['b1'] }, 'b1'), true);
  assert.equal(canMarkAttendance({ role: 'trainer', assignedBatchIds: ['b1'] }, 'b2'), false);
  assert.equal(canMarkAttendance({ role: 'ta', assignedBatchIds: ['b1'] }, 'b1'), true);
  assert.equal(canMarkAttendance({ role: 'ta', assignedBatchIds: ['b1'] }, 'b2'), false);

  assert.equal(canEditAssessments({ role: 'manager' }, 'b1'), false);
  assert.equal(canEditAssessments({ role: 'batch_coordinator', assignedBatchIds: ['b1'] }, 'b1'), false);
  assert.equal(canEditAssessments({ role: 'ta', assignedBatchIds: ['b1'] }, 'b1'), true);
});

test('canRunLiveSession allows only admin and assigned trainer', () => {
  assert.equal(canRunLiveSession({ role: 'admin' }, 'b1'), true);
  assert.equal(canRunLiveSession({ role: 'manager' }, 'b1'), false);
  assert.equal(canRunLiveSession({ role: 'batch_coordinator', assignedBatchIds: ['b1'] }, 'b1'), false);
  assert.equal(canRunLiveSession({ role: 'ta', assignedBatchIds: ['b1'] }, 'b1'), false);
  assert.equal(canRunLiveSession({ role: 'trainer', assignedBatchIds: ['b1'] }, 'b1'), true);
  assert.equal(canRunLiveSession({ role: 'trainer', assignedBatchIds: ['b1'] }, 'b2'), false);
});

test('canManageUsers, canCreateBatch, and canManageBatch return true only for admin', () => {
  for (const role of USER_ROLES) {
    const expected = role === 'admin';
    assert.equal(canManageUsers({ role }), expected);
    assert.equal(canCreateBatch({ role }), expected);
    assert.equal(canManageBatch({ role }), expected);
  }
  assert.equal(canManageUsers(null), false);
  assert.equal(canCreateBatch(null), false);
});
