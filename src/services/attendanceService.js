import { apiRequest } from './apiClient.js';

export const ATTENDANCE_MARKERS = ['Present', 'Late', 'Absent'];

export function normalizeAttendanceStatus(raw) {
  if (typeof raw !== 'string') return 'Absent';
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'present') return 'Present';
  if (normalized === 'late') return 'Late';
  if (normalized === 'absent') return 'Absent';
  return 'Absent';
}

const normalizeDateKey = (rawDate) => {
  if (!rawDate) {
    return new Date().toISOString().slice(0, 10);
  }
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
    return rawDate.trim();
  }
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) {
    return String(rawDate).slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
};

function buildDateRangeQuery({ from, to } = {}) {
  const params = new URLSearchParams();
  if (from) params.set('from', normalizeDateKey(from));
  if (to) params.set('to', normalizeDateKey(to));
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function normalizeAttendanceRecord(record = {}) {
  const resolvedId = record.associateId || record.studentId || '';
  const resolvedName = record.associateName || record.studentName || record.name || '';
  return {
    studentId: resolvedId ? String(resolvedId) : '',
    associateId: resolvedId ? String(resolvedId) : '',
    studentName: resolvedName,
    associateName: resolvedName,
    status: normalizeAttendanceStatus(record.status),
    remarks: record.remarks || '',
    markedBy: record.markedBy ? String(record.markedBy) : '',
    markedAt: record.markedAt || null,
  };
}

export function normalizeAttendanceSheet(sheet) {
  if (!sheet) return null;
  const records = Array.isArray(sheet.records)
    ? sheet.records.map(normalizeAttendanceRecord)
    : [];

  return {
    ...sheet,
    id: sheet._id ? String(sheet._id) : String(sheet.id || ''),
    batchId: sheet.batchId ? String(sheet.batchId) : '',
    date: sheet.date || '',
    records,
    summary: sheet.summary || {
      present: records.filter((row) => row.status === 'Present').length,
      late: records.filter((row) => row.status === 'Late').length,
      absent: records.filter((row) => row.status === 'Absent').length,
    },
  };
}

export const attendanceService = {
  getAttendanceForDate: async (batchId, date) => {
    if (!batchId) return null;
    const normalizedDate = normalizeDateKey(date);
    const data = await apiRequest(
      `/api/batches/${encodeURIComponent(batchId)}/attendance?date=${encodeURIComponent(normalizedDate)}`,
    );
    const sheet = data?.record || data?.records?.[0] || null;
    return normalizeAttendanceSheet(sheet);
  },

  saveAttendanceForDate: async (batchId, date, records = []) => {
    if (!batchId) throw new Error('batchId is required');
    const normalizedDate = normalizeDateKey(date);
    const payloadRecords = (Array.isArray(records) ? records : []).map((row) => ({
      associateId: row.associateId || row.studentId,
      associateName: row.associateName || row.studentName || row.name || '',
      status: normalizeAttendanceStatus(row.status),
      remarks: row.remarks || '',
    }));

    const data = await apiRequest(
      `/api/batches/${encodeURIComponent(batchId)}/attendance/${encodeURIComponent(normalizedDate)}`,
      {
        method: 'PUT',
        body: { records: payloadRecords },
      },
    );

    return normalizeAttendanceSheet(data?.record || data);
  },

  getAttendanceByBatch: async (batchId, { from, to } = {}) => {
    if (!batchId) return [];
    const qs = buildDateRangeQuery({ from, to });
    const data = await apiRequest(
      `/api/batches/${encodeURIComponent(batchId)}/attendance${qs}`,
    );
    const sheets = Array.isArray(data?.records) ? data.records : [];
    return sheets.map(normalizeAttendanceSheet);
  },

  getAttendanceSummary: async (batchId, { from, to } = {}) => {
    if (!batchId) {
      return {
        batchSummary: {
          totalSessions: 0,
          present: 0,
          late: 0,
          absent: 0,
          attendanceRate: 0,
        },
        associates: [],
      };
    }
    const qs = buildDateRangeQuery({ from, to });
    const data = await apiRequest(
      `/api/batches/${encodeURIComponent(batchId)}/attendance/summary${qs}`,
    );
    return {
      batchSummary: data?.batchSummary || {
        totalSessions: 0,
        present: 0,
        late: 0,
        absent: 0,
        attendanceRate: 0,
      },
      associates: Array.isArray(data?.associates) ? data.associates : [],
    };
  },
};
