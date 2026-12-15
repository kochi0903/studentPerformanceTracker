const escapeCell = (value) => {
    const normalized = value == null ? '' : String(value);
    return `"${normalized.replace(/"/g, '""')}"`;
};

export function buildAttendanceSheetRows({ batchName, date, attendanceRows = [] }) {
    const headers = ['Batch', 'Date', 'Student Name', 'Status', 'Remarks', 'Marked By'];

    const rows = attendanceRows.map((row) => [
        batchName || '',
        date || '',
        row.studentName || '',
        row.status || 'absent',
        row.remarks || '',
        row.markedBy || '',
    ]);

    return [headers, ...rows].map((line) => line.map(escapeCell).join(',')).join('\n');
}

export function downloadAttendanceSheet({ batchName, date, attendanceRows = [], fileName }) {
    const csvContent = buildAttendanceSheetRows({ batchName, date, attendanceRows });
    const blob = new Blob([csvContent], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileName || 'attendance-sheet'}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return csvContent;
}

export function downloadBatchAttendanceSummary({ batchName, studentStats = [], fileName }) {
    const headers = ['Batch', 'Student Name', 'Status', 'Present', 'Late', 'Leave', 'Absent', 'Total Sessions', 'Attendance %'];
    const rows = studentStats.map((row) => [
        batchName || '',
        row.studentName || '',
        row.status || 'active',
        row.present ?? 0,
        row.late ?? 0,
        row.leave ?? 0,
        row.absent ?? 0,
        row.totalMarked ?? 0,
        `${row.rate ?? 0}%`,
    ]);

    const csvContent = [headers, ...rows].map((line) => line.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileName || 'attendance-summary'}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return csvContent;
}
