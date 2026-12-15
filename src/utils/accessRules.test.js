import test from 'node:test';
import assert from 'node:assert/strict';
import {
    canAddStudents,
    canApproveStudentDrop,
    canCreateBatch,
    canDeleteBatch,
    canDirectDropStudent,
    canEditAttendance,
    canEditAttendanceForDate,
    canManageStudents,
    canMapBatchStaff,
    canRequestStudentDrop,
    canViewAuditLogs,
    canViewBatch,
    getVisibleBatchIds,
    isMappedCoordinator,
    isMappedTrainer,
} from './accessRules.js';

const sampleBatch = {
    id: 'batch-1',
    ownerId: 'legacy-owner',
    primaryTrainerUid: 'trainer-1',
    secondaryTrainerUids: ['trainer-2'],
    coordinatorUid: 'coord-1',
};

test('admin has full permissions across batches, students, drops, and audit logs', () => {
    const admin = { role: 'admin', uid: 'admin-1' };
    assert.equal(canCreateBatch(admin), true);
    assert.equal(canDeleteBatch(admin), true);
    assert.equal(canMapBatchStaff(admin), true);
    assert.equal(canViewAuditLogs(admin), true);
    assert.equal(canViewBatch(admin, 'batch-1', [], sampleBatch), true);
    assert.equal(canEditAttendance(admin, sampleBatch), true);
    assert.equal(canManageStudents(admin, sampleBatch), true);
    assert.equal(canRequestStudentDrop(admin, sampleBatch), true);
    assert.equal(canApproveStudentDrop(admin, sampleBatch), true);
});

test('manager can create batches, map staff, edit attendance within 7 days, and approve drops, but cannot manage students or view audit logs', () => {
    const manager = { role: 'manager', uid: 'mgr-1' };
    assert.equal(canCreateBatch(manager), true);
    assert.equal(canDeleteBatch(manager), false);
    assert.equal(canMapBatchStaff(manager), true);
    assert.equal(canViewAuditLogs(manager), false);
    assert.equal(canViewBatch(manager, 'batch-1', [], sampleBatch), true);
    assert.equal(canEditAttendance(manager, sampleBatch), true);
    assert.equal(canEditAttendanceForDate(manager, sampleBatch, '2026-12-08', '2026-12-15'), true);
    assert.equal(canEditAttendanceForDate(manager, sampleBatch, '2026-12-07', '2026-12-15'), false);
    assert.equal(canManageStudents(manager, sampleBatch), false);
    assert.equal(canAddStudents(manager, sampleBatch), true);
    assert.equal(canRequestStudentDrop(manager, sampleBatch), false);
    assert.equal(canApproveStudentDrop(manager, sampleBatch), true);
});

test('coordinator can view mapped batch, edit attendance within 7 days, and drop students, but cannot create batches', () => {
    const coord = { role: 'coordinator', uid: 'coord-1' };
    const otherCoord = { role: 'coordinator', uid: 'coord-2' };
    assert.equal(isMappedCoordinator(coord, sampleBatch), true);
    assert.equal(isMappedCoordinator(otherCoord, sampleBatch), false);
    assert.equal(canCreateBatch(coord), false);
    assert.equal(canMapBatchStaff(coord), false);
    assert.equal(canViewAuditLogs(coord), false);
    assert.equal(canViewBatch(coord, 'batch-1', [], sampleBatch), true);
    assert.equal(canViewBatch(otherCoord, 'batch-1', [], sampleBatch), false);
    assert.equal(canEditAttendance(coord, sampleBatch), true);
    assert.equal(canEditAttendance(otherCoord, sampleBatch), false);
    assert.equal(canEditAttendanceForDate(coord, sampleBatch, '2026-12-08', '2026-12-15'), true);
    assert.equal(canEditAttendanceForDate(coord, sampleBatch, '2026-12-07', '2026-12-15'), false);
    assert.equal(canManageStudents(coord, sampleBatch), false);
    assert.equal(canAddStudents(coord, sampleBatch), false);
    assert.equal(canRequestStudentDrop(coord, sampleBatch), false);
    assert.equal(canDirectDropStudent(coord, sampleBatch), true);
    assert.equal(canDirectDropStudent(otherCoord, sampleBatch), false);
    assert.equal(canApproveStudentDrop(coord, sampleBatch), true);
    assert.equal(canApproveStudentDrop(otherCoord, sampleBatch), false);
});

test('mapped primary and secondary trainers can manage batch, attendance, students, and request drops, but cannot create batches or approve drops', () => {
    const primary = { role: 'trainer', uid: 'trainer-1' };
    const secondary = { role: 'trainer', uid: 'trainer-2' };
    const unmapped = { role: 'trainer', uid: 'trainer-3' };

    for (const trainer of [primary, secondary]) {
        assert.equal(isMappedTrainer(trainer, sampleBatch), true);
        assert.equal(canCreateBatch(trainer), false);
        assert.equal(canMapBatchStaff(trainer), false);
        assert.equal(canViewBatch(trainer, 'batch-1', [], sampleBatch), true);
        assert.equal(canEditAttendance(trainer, sampleBatch), true);
        assert.equal(canManageStudents(trainer, sampleBatch), true);
        assert.equal(canRequestStudentDrop(trainer, sampleBatch), true);
        assert.equal(canApproveStudentDrop(trainer, sampleBatch), false);
    }

    assert.equal(isMappedTrainer(unmapped, sampleBatch), false);
    assert.equal(canViewBatch(unmapped, 'batch-1', [], sampleBatch), false);
    assert.equal(canEditAttendance(unmapped, sampleBatch), false);
    assert.equal(canManageStudents(unmapped, sampleBatch), false);
});

test('attendance date window restricts trainers to 2 days, coordinator/manager to 7 days, and admin to any day', () => {
    const trainer = { role: 'trainer', uid: 'trainer-1' };
    const admin = { role: 'admin', uid: 'admin-1' };
    assert.equal(canEditAttendanceForDate(trainer, sampleBatch, '2026-12-15', '2026-12-15'), true);
    assert.equal(canEditAttendanceForDate(trainer, sampleBatch, '2026-12-13', '2026-12-15'), true);
    assert.equal(canEditAttendanceForDate(trainer, sampleBatch, '2026-12-12', '2026-12-15'), false);
    assert.equal(canEditAttendanceForDate(trainer, sampleBatch, '2026-12-16', '2026-12-15'), false);
    assert.equal(canEditAttendanceForDate(admin, sampleBatch, '2020-01-01', '2026-12-15'), true);
});

test('getVisibleBatchIds resolves mapped batches for trainer, coordinator, manager, and admin', () => {
    const batches = [
        sampleBatch,
        { id: 'batch-2', ownerId: 'trainer-3', primaryTrainerUid: 'trainer-3', secondaryTrainerUids: [], coordinatorUid: 'coord-2' },
    ];
    assert.deepEqual(getVisibleBatchIds({ role: 'admin', uid: 'a' }, batches), ['batch-1', 'batch-2']);
    assert.deepEqual(getVisibleBatchIds({ role: 'manager', uid: 'm' }, batches), ['batch-1', 'batch-2']);
    assert.deepEqual(getVisibleBatchIds({ role: 'coordinator', uid: 'coord-1' }, batches), ['batch-1']);
    assert.deepEqual(getVisibleBatchIds({ role: 'trainer', uid: 'trainer-2' }, batches), ['batch-1']);
});
