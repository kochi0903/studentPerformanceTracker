import React, { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  CalendarDays,
  Download,
  Loader2,
  Save,
  ArrowLeft,
  Lock,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { batchService } from "../../services/batchService";
import { studentService } from "../../services/studentService";
import {
  attendanceService,
  ATTENDANCE_MARKERS,
  normalizeAttendanceStatus,
} from "../../services/attendanceService";
import { downloadAttendanceSheet } from "../../utils/attendanceExport";
import { filterActiveAssociates } from "../../utils/lifecycleFilters";
import { canMarkAttendance } from "../../utils/accessRules";

const STATUS_OPTIONS = ATTENDANCE_MARKERS.map((marker) => ({
  value: marker,
  label: marker,
}));

const EMPTY_SUMMARY = {
  batchSummary: {
    totalSessions: 0,
    present: 0,
    late: 0,
    absent: 0,
    attendanceRate: 0,
  },
  associates: [],
};

const AttendancePage = () => {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const [batch, setBatch] = useState(null);
  const [students, setStudents] = useState([]);
  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [attendance, setAttendance] = useState([]);
  const [summaryData, setSummaryData] = useState(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");

  const canMark = useMemo(
    () => canMarkAttendance(user, batchId),
    [user, batchId],
  );

  const activeStudents = useMemo(
    () => filterActiveAssociates(students),
    [students],
  );

  const excludedCount = Math.max(0, students.length - activeStudents.length);

  useEffect(() => {
    const loadAttendance = async () => {
      if (!batchId) return;

      setLoading(true);
      setLoadError("");
      setSaveError("");
      setSaveSuccess("");

      try {
        const [batchData, studentData, attendanceEntry, summary] =
          await Promise.all([
            batchService.getBatchById(batchId),
            studentService.getStudentsByBatch(batchId),
            attendanceService.getAttendanceForDate(batchId, selectedDate),
            attendanceService.getAttendanceSummary(batchId),
          ]);

        setBatch(batchData);
        setStudents(studentData);
        setSummaryData(summary || EMPTY_SUMMARY);

        const activeOnly = filterActiveAssociates(studentData);
        const loadedRows = activeOnly.map((student) => {
          const record = attendanceEntry?.records?.find(
            (row) =>
              row.associateId === student.id || row.studentId === student.id,
          );

          return {
            id: student.id,
            studentId: student.id,
            associateId: student.id,
            studentName: student.name,
            associateName: student.name,
            status: record
              ? normalizeAttendanceStatus(record.status)
              : "Absent",
            remarks: record?.remarks || "",
            markedBy: record?.markedBy || user?.uid || "",
          };
        });

        setAttendance(loadedRows);
      } catch (error) {
        setLoadError(error?.message || "Failed to load attendance data.");
      } finally {
        setLoading(false);
      }
    };

    loadAttendance();
  }, [batchId, selectedDate, user?.uid]);

  const dailySummary = useMemo(() => {
    const counts = { Present: 0, Late: 0, Absent: 0 };
    attendance.forEach((record) => {
      const status = normalizeAttendanceStatus(record.status);
      counts[status] = (counts[status] || 0) + 1;
    });
    return counts;
  }, [attendance]);

  const associateSummaryMap = useMemo(() => {
    const map = new Map();
    (summaryData?.associates || []).forEach((item) => {
      if (item?.associateId) {
        map.set(String(item.associateId), item);
      }
    });
    return map;
  }, [summaryData]);

  const updateStatus = (studentId, nextStatus) => {
    if (!canMark) return;
    setSaveError("");
    setSaveSuccess("");
    const normalized = normalizeAttendanceStatus(nextStatus);
    setAttendance((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, status: normalized } : row,
      ),
    );
  };

  const updateRemarks = (studentId, value) => {
    if (!canMark) return;
    setSaveError("");
    setSaveSuccess("");
    setAttendance((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, remarks: value } : row,
      ),
    );
  };

  const handleSave = async () => {
    if (!batchId || !canMark || attendance.length === 0) return;

    setSaving(true);
    setSaveError("");
    setSaveSuccess("");

    try {
      await attendanceService.saveAttendanceForDate(
        batchId,
        selectedDate,
        attendance,
      );
      const refreshedSummary =
        await attendanceService.getAttendanceSummary(batchId);
      setSummaryData(refreshedSummary || EMPTY_SUMMARY);
      setSaveSuccess(`Attendance saved for ${selectedDate}.`);
    } catch (error) {
      setSaveError(error?.message || "Failed to save attendance.");
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    if (!batch) return;
    downloadAttendanceSheet({
      batchName: batch.name,
      date: selectedDate,
      attendanceRows: attendance,
      associateSummaryRows: summaryData?.associates || [],
      fileName: `${batch.name.replace(/\s+/g, "-").toLowerCase()}-${selectedDate}`,
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center">
        <Loader2 className="animate-spin text-indigo-500 mb-3" size={28} />
        <p className="text-xs text-gray-500 uppercase tracking-widest font-medium">
          Loading attendance
        </p>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate(-1)}
            className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
            aria-label="Go back"
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-indigo-500">
              Batch attendance
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <h1 className="text-2xl font-semibold text-gray-900">
                {batch?.name || "Attendance"}
              </h1>
              {excludedCount > 0 && (
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-600">
                  {excludedCount} Quit/Failed excluded
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleExport}
            className="btn-secondary flex items-center gap-2"
          >
            <Download size={15} /> Export XLS
          </button>
          {canMark && (
            <button
              onClick={handleSave}
              className="btn-primary flex items-center gap-2"
              disabled={saving || attendance.length === 0}
            >
              {saving ? (
                <Loader2 className="animate-spin" size={15} />
              ) : (
                <Save size={15} />
              )}
              Save Attendance
            </button>
          )}
        </div>
      </div>

      {!canMark && (
        <div
          role="status"
          className="mb-5 flex items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          <Lock size={16} className="shrink-0" />
          <span>
            Read-only access: your role can view and export batch attendance,
            but only Admin, Trainer, or TA can mark attendance.
          </span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mb-5 flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle size={16} className="shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="mb-5 flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle size={16} className="shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {saveSuccess && (
        <div
          role="status"
          className="mb-5 flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{saveSuccess}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
        {STATUS_OPTIONS.map((option) => (
          <div key={option.value} className="card px-4 py-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400">
              {option.label}
            </p>
            <p className="text-2xl font-semibold text-gray-900 mt-2">
              {dailySummary[option.value] || 0}
            </p>
          </div>
        ))}
      </div>

      <div className="card p-4 md:p-6 mb-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
          <div className="flex items-center gap-2 text-gray-600">
            <CalendarDays size={17} className="text-indigo-500" />
            <label htmlFor="attendance-date" className="text-sm font-medium">
              Attendance date
            </label>
          </div>
          <input
            id="attendance-date"
            type="date"
            value={selectedDate}
            onChange={(event) => setSelectedDate(event.target.value)}
            className="input-field max-w-xs"
          />
        </div>

        {attendance.length === 0 ? (
          <p className="text-sm text-gray-500 py-6 text-center">
            No Active associates found in this batch.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left">
              <thead>
                <tr className="border-b border-gray-200 text-xs uppercase tracking-[0.2em] text-gray-400">
                  <th className="py-3 pr-4">Student</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pr-4">Remarks</th>
                  <th className="py-3">Batch Record (P / L / A / Rate)</th>
                </tr>
              </thead>
              <tbody>
                {attendance.map((row) => {
                  const assocSummary = associateSummaryMap.get(
                    String(row.studentId),
                  );
                  return (
                    <tr
                      key={row.studentId}
                      className="border-b border-gray-100 align-top"
                    >
                      <td className="py-4 pr-4 font-medium text-gray-800">
                        {row.studentName}
                      </td>
                      <td className="py-4 pr-4">
                        <select
                          aria-label={`Status for ${row.studentName}`}
                          value={row.status}
                          disabled={!canMark}
                          onChange={(event) =>
                            updateStatus(row.studentId, event.target.value)
                          }
                          className="input-field min-w-[140px] disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                        >
                          {STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-4 pr-4">
                        <input
                          type="text"
                          aria-label={`Remarks for ${row.studentName}`}
                          value={row.remarks}
                          disabled={!canMark}
                          onChange={(event) =>
                            updateRemarks(row.studentId, event.target.value)
                          }
                          className="input-field min-w-[220px] disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed"
                          placeholder="Optional note"
                        />
                      </td>
                      <td className="py-4 text-xs text-gray-600 whitespace-nowrap">
                        {assocSummary ? (
                          <span>
                            {assocSummary.present} / {assocSummary.late} /{" "}
                            {assocSummary.absent} ({assocSummary.attendanceRate}
                            %)
                          </span>
                        ) : (
                          <span className="text-gray-400">0 / 0 / 0 (0%)</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-500">
              Batch Summary
            </p>
            <h2 className="text-lg font-semibold text-gray-900 mt-1">
              Cumulative Attendance Overview
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <div className="px-3 py-1.5 rounded-lg bg-gray-50 border border-gray-200">
              <span className="text-gray-500">Total Sessions: </span>
              <span className="font-semibold text-gray-900">
                {summaryData?.batchSummary?.totalSessions ?? 0}
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-100">
              <span className="text-indigo-600">Batch Attendance Rate: </span>
              <span className="font-semibold text-indigo-900">
                {summaryData?.batchSummary?.attendanceRate ?? 0}%
              </span>
            </div>
          </div>
        </div>

        {summaryData?.associates?.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-xs uppercase tracking-[0.15em] text-gray-400">
                  <th className="py-2.5 pr-4">Associate</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Present</th>
                  <th className="py-2.5 pr-4">Late</th>
                  <th className="py-2.5 pr-4">Absent</th>
                  <th className="py-2.5">Rate %</th>
                </tr>
              </thead>
              <tbody>
                {summaryData.associates.map((item) => (
                  <tr
                    key={item.associateId}
                    className="border-b border-gray-100"
                  >
                    <td className="py-2.5 pr-4 font-medium text-gray-800">
                      {item.associateName}
                    </td>
                    <td className="py-2.5 pr-4 text-gray-600">
                      {item.status || "Active"}
                    </td>
                    <td className="py-2.5 pr-4 text-emerald-700 font-medium">
                      {item.present}
                    </td>
                    <td className="py-2.5 pr-4 text-amber-700 font-medium">
                      {item.late}
                    </td>
                    <td className="py-2.5 pr-4 text-rose-700 font-medium">
                      {item.absent}
                    </td>
                    <td className="py-2.5 font-semibold text-gray-900">
                      {item.attendanceRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-gray-500">
            No attendance sessions recorded yet for this batch.
          </p>
        )}
      </div>
    </div>
  );
};

export default AttendancePage;
