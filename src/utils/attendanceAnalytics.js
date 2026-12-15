const MS_PER_DAY = 24 * 60 * 60 * 1000;

const parseIsoDate = (dateStr) => {
    if (!dateStr) return null;
    const parsed = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatShortDate = (dateStr) => {
    const parsed = parseIsoDate(dateStr);
    if (!parsed) return dateStr || '';
    return parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
};

export function computeAttendanceAnalytics(
    attendanceSessions = [],
    students = [],
    { rangeDays = 'all', lowThreshold = 75, referenceDate = null } = {},
) {
    const refDate = parseIsoDate(referenceDate) || parseIsoDate(new Date().toISOString().slice(0, 10));

    const sortedSessions = [...(attendanceSessions || [])]
        .filter((session) => session?.date)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .filter((session) => {
            if (rangeDays === 'all' || !rangeDays) return true;
            const sessionDate = parseIsoDate(session.date);
            if (!sessionDate || !refDate) return true;
            const diffDays = (refDate.getTime() - sessionDate.getTime()) / MS_PER_DAY;
            return diffDays >= 0 && diffDays < Number(rangeDays);
        });

    const studentMap = new Map();
    (students || []).forEach((student) => {
        studentMap.set(student.id, {
            studentId: student.id,
            studentName: student.name || 'Unnamed',
            status: student.status || 'active',
            present: 0,
            late: 0,
            leave: 0,
            absent: 0,
            attended: 0,
            totalMarked: 0,
            rate: 0,
            isAtRisk: false,
        });
    });

    let totalPresent = 0;
    let totalLate = 0;
    let totalLeave = 0;
    let totalAbsent = 0;

    const dailySeries = sortedSessions.map((session) => {
        const rows = Array.isArray(session.records) ? session.records : [];
        let present = 0;
        let late = 0;
        let leave = 0;
        let absent = 0;

        rows.forEach((row) => {
            const status = row?.status || 'absent';
            if (status === 'present') present += 1;
            else if (status === 'late') late += 1;
            else if (status === 'leave') leave += 1;
            else absent += 1;

            if (!studentMap.has(row.studentId)) {
                studentMap.set(row.studentId, {
                    studentId: row.studentId,
                    studentName: row.studentName || 'Unknown',
                    status: 'active',
                    present: 0,
                    late: 0,
                    leave: 0,
                    absent: 0,
                    attended: 0,
                    totalMarked: 0,
                    rate: 0,
                    isAtRisk: false,
                });
            }

            const entry = studentMap.get(row.studentId);
            entry[status] = (entry[status] || 0) + 1;
            entry.totalMarked += 1;
            if (status === 'present' || status === 'late') {
                entry.attended += 1;
            }
        });

        totalPresent += present;
        totalLate += late;
        totalLeave += leave;
        totalAbsent += absent;

        const rowCount = rows.length;
        const attendanceRate = rowCount > 0 ? Math.round(((present + late) / rowCount) * 100) : 0;

        return {
            id: session.id,
            date: session.date,
            label: formatShortDate(session.date),
            present,
            late,
            leave,
            absent,
            total: rowCount,
            attendanceRate,
        };
    });

    const studentStats = [...studentMap.values()]
        .map((entry) => {
            const rate =
                entry.totalMarked > 0 ? Math.round((entry.attended / entry.totalMarked) * 100) : 0;
            const isAtRisk =
                entry.status !== 'inactive' && entry.totalMarked > 0 && rate < lowThreshold;
            return { ...entry, rate, isAtRisk };
        })
        .sort((a, b) => a.studentName.localeCompare(b.studentName));

    const activeStudents = studentStats.filter((s) => s.status !== 'inactive');
    const activeWithMarks = activeStudents.filter((s) => s.totalMarked > 0);
    const averageAttendanceRate =
        activeWithMarks.length > 0
            ? Math.round(
                  activeWithMarks.reduce((acc, s) => acc + s.rate, 0) / activeWithMarks.length,
              )
            : 0;

    return {
        kpis: {
            totalSessions: sortedSessions.length,
            averageAttendanceRate,
            activeStudentsCount: activeStudents.length,
            atRiskCount: activeStudents.filter((s) => s.isAtRisk).length,
            totalPresent,
            totalLate,
            totalLeave,
            totalAbsent,
        },
        dailySeries,
        studentStats,
        recentSessions: [...dailySeries].reverse(),
    };
}
