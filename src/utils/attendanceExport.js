import { normalizeAttendanceStatus } from '../services/attendanceService.js';

const escapeCell = (value) => {
  const normalized = value == null ? '' : String(value);
  return `"${normalized.replace(/"/g, '""')}"`;
};

export function buildAttendanceSheetRows({
  batchName,
  date,
  attendanceRows = [],
  associateSummaryRows = [],
}) {
  const headers = ['Batch', 'Date', 'Student Name', 'Status', 'Remarks', 'Marked By'];

  const rows = (Array.isArray(attendanceRows) ? attendanceRows : []).map((row) => [
    batchName || '',
    date || '',
    row.associateName || row.studentName || '',
    normalizeAttendanceStatus(row.status),
    row.remarks || '',
    row.markedBy || '',
  ]);

  const lines = [headers, ...rows];

  if (Array.isArray(associateSummaryRows) && associateSummaryRows.length > 0) {
    lines.push([]);
    lines.push([
      'Associate Name',
      'Lifecycle Status',
      'Present',
      'Late',
      'Absent',
      'Total Sessions',
      'Attendance Rate (%)',
    ]);
    associateSummaryRows.forEach((summaryRow) => {
      lines.push([
        summaryRow.associateName || summaryRow.studentName || '',
        summaryRow.status || 'Active',
        summaryRow.present ?? 0,
        summaryRow.late ?? 0,
        summaryRow.absent ?? 0,
        summaryRow.totalSessions ?? 0,
        summaryRow.attendanceRate ?? 0,
      ]);
    });
  }

  return lines.map((line) => line.map(escapeCell).join(',')).join('\n');
}

export function downloadAttendanceSheet({
  batchName,
  date,
  attendanceRows = [],
  associateSummaryRows = [],
  fileName,
}) {
  const csvContent = buildAttendanceSheetRows({
    batchName,
    date,
    attendanceRows,
    associateSummaryRows,
  });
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
