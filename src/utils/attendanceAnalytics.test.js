import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAttendanceAnalytics } from './attendanceAnalytics.js';

const students = [
    { id: 's1', name: 'Asha', status: 'active' },
    { id: 's2', name: 'Rohan', status: 'active' },
    { id: 's3', name: 'Meera', status: 'inactive' },
];

const sessions = [
    {
        id: 'b1_2026-12-01',
        date: '2026-12-01',
        records: [
            { studentId: 's1', studentName: 'Asha', status: 'present' },
            { studentId: 's2', studentName: 'Rohan', status: 'absent' },
            { studentId: 's3', studentName: 'Meera', status: 'present' },
        ],
    },
    {
        id: 'b1_2026-12-02',
        date: '2026-12-02',
        records: [
            { studentId: 's1', studentName: 'Asha', status: 'late' },
            { studentId: 's2', studentName: 'Rohan', status: 'absent' },
        ],
    },
];

test('returns zeroed metrics when there are no attendance sessions', () => {
    const result = computeAttendanceAnalytics([], students);
    assert.equal(result.kpis.totalSessions, 0);
    assert.equal(result.kpis.averageAttendanceRate, 0);
    assert.equal(result.kpis.activeStudentsCount, 2);
    assert.equal(result.dailySeries.length, 0);
    assert.equal(result.studentStats.length, 3);
});

test('computes daily series, active batch average, and at-risk flags (<75%)', () => {
    const result = computeAttendanceAnalytics(sessions, students, {
        rangeDays: 'all',
        lowThreshold: 75,
    });

    assert.equal(result.kpis.totalSessions, 2);
    assert.equal(result.kpis.activeStudentsCount, 2);
    // Active students: s1 has 2/2 (100%), s2 has 0/2 (0%) -> average = 50%
    assert.equal(result.kpis.averageAttendanceRate, 50);
    assert.equal(result.kpis.atRiskCount, 1);

    assert.equal(result.dailySeries.length, 2);
    assert.equal(result.dailySeries[0].date, '2026-12-01');
    assert.equal(result.dailySeries[0].present, 2);
    assert.equal(result.dailySeries[0].absent, 1);

    const asha = result.studentStats.find((s) => s.studentId === 's1');
    const rohan = result.studentStats.find((s) => s.studentId === 's2');
    const meera = result.studentStats.find((s) => s.studentId === 's3');

    assert.equal(asha.rate, 100);
    assert.equal(asha.isAtRisk, false);
    assert.equal(rohan.rate, 0);
    assert.equal(rohan.isAtRisk, true);
    assert.equal(meera.status, 'inactive');
    assert.equal(meera.isAtRisk, false);
});

test('filters sessions by rangeDays relative to referenceDate', () => {
    const result = computeAttendanceAnalytics(sessions, students, {
        rangeDays: 1,
        referenceDate: '2026-12-02',
    });

    assert.equal(result.kpis.totalSessions, 1);
    assert.equal(result.dailySeries[0].date, '2026-12-02');
});
