import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarDays,
  CheckCheck,
  Download,
  Edit3,
  Eye,
  Loader2,
  Save,
  Search,
  ShieldAlert,
  Users,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { batchService } from "../../services/batchService";
import { studentService } from "../../services/studentService";
import { attendanceService } from "../../services/attendanceService";
import {
  downloadAttendanceSheet,
  downloadBatchAttendanceSummary,
} from "../../utils/attendanceExport";
import { computeAttendanceAnalytics } from "../../utils/attendanceAnalytics";
import {
  canEditAttendance,
  canEditAttendanceForDate,
  canViewBatch,
  getAttendanceEditWindowDays,
  normalizeRole,
} from "../../utils/accessRules";

const STATUS_OPTIONS = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "late", label: "Late" },
  { value: "leave", label: "Leave" },
];

const RANGE_OPTIONS = [
  { value: 7, label: "7 Days" },
  { value: 30, label: "30 Days" },
  { value: "all", label: "All Time" },
];

const buildRowsForDate = (students, sessions, date, fallbackUid) => {
  const session = sessions.find((item) => item.date === date);
  const existingRecords = Array.isArray(session?.records) ? session.records : [];
  const recordByStudent = new Map(existingRecords.map((r) => [r.studentId, r]));

  return students
    .filter((student) => student.status !== "inactive" || recordByStudent.has(student.id))
    .map((student) => {
      const record = recordByStudent.get(student.id);
      return {
        id: student.id,
        studentId: student.id,
        studentName: student.name,
        status: record?.status || "absent",
        remarks: record?.remarks || "",
        markedBy: record?.markedBy || fallbackUid || "",
      };
    });
};

const AttendancePage = () => {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);

  const [batch, setBatch] = useState(null);
  const [students, setStudents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [viewMode, setViewMode] = useState("dashboard");
  const [rangeDays, setRangeDays] = useState(30);
  const [studentQuery, setStudentQuery] = useState("");

  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [draftRows, setDraftRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");

  const role = normalizeRole(user);
  const canEditAny = canEditAttendance(user, batch);
  const canEditSelectedDate = canEditAttendanceForDate(user, batch, selectedDate);
  const editWindowDays = getAttendanceEditWindowDays(user);

  useEffect(() => {
    if (!batchId) return;
    let active = true;

    const load = async () => {
      try {
        const [batchData, accessList] = await Promise.all([
          batchService.getBatchById(batchId),
          role === "manager" && user?.uid
            ? batchService.getBatchAccessByManager(user.uid)
            : Promise.resolve([]),
        ]);

        const allowedBatchIds = accessList
          .filter((entry) => entry?.isActive !== false)
          .map((entry) => entry.batchId);

        if (!batchData || !canViewBatch(user, batchId, allowedBatchIds, batchData)) {
          if (active) {
            setBatch(batchData);
            setAccessDenied(true);
          }
          return;
        }

        const [studentData, sessionData] = await Promise.all([
          studentService.getStudentsByBatch(batchId),
          attendanceService.getAttendanceByBatch(batchId),
        ]);

        if (!active) return;
        setBatch(batchData);
        setStudents(studentData);
        setSessions(sessionData);
        setDraftRows(null);
      } catch (error) {
        console.error("Failed to load attendance page", error);
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [batchId, role, user]);

  const analytics = useMemo(
    () => computeAttendanceAnalytics(sessions, students, { rangeDays, lowThreshold: 75 }),
    [sessions, students, rangeDays],
  );

  const filteredStudentStats = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return analytics.studentStats;
    return analytics.studentStats.filter((item) =>
      item.studentName.toLowerCase().includes(q),
    );
  }, [analytics.studentStats, studentQuery]);

  const activeRows = useMemo(
    () => draftRows ?? buildRowsForDate(students, sessions, selectedDate, user?.uid),
    [draftRows, students, sessions, selectedDate, user?.uid],
  );

  const attendanceSummary = useMemo(() => {
    const counts = { present: 0, absent: 0, late: 0, leave: 0 };
    activeRows.forEach((record) => {
      counts[record.status] = (counts[record.status] || 0) + 1;
    });
    return counts;
  }, [activeRows]);

  const openDateSheet = (targetDate) => {
    setSelectedDate(targetDate);
    setDraftRows(null);
    setSaveMessage("");
    setViewMode("sheet");
  };

  const updateStatus = (studentId, nextStatus) => {
    if (!canEditSelectedDate) return;
    setSaveMessage("");
    setDraftRows((prev) =>
      (prev ?? activeRows).map((row) =>
        row.studentId === studentId ? { ...row, status: nextStatus } : row,
      ),
    );
  };

  const updateRemarks = (studentId, value) => {
    if (!canEditSelectedDate) return;
    setSaveMessage("");
    setDraftRows((prev) =>
      (prev ?? activeRows).map((row) =>
        row.studentId === studentId ? { ...row, remarks: value } : row,
      ),
    );
  };

  const markAllStatus = (nextStatus) => {
    if (!canEditSelectedDate) return;
    setSaveMessage("");
    setDraftRows((prev) =>
      (prev ?? activeRows).map((row) => ({ ...row, status: nextStatus })),
    );
  };

  const handleSave = async () => {
    if (!batchId || !user?.uid || !canEditSelectedDate) return;

    setSaving(true);
    setSaveMessage("");
    try {
      await attendanceService.saveAttendanceForDate(
        batchId,
        selectedDate,
        activeRows,
        user.uid,
        user,
        batch,
      );
      const updatedSessions = await attendanceService.getAttendanceByBatch(batchId);
      setSessions(updatedSessions);
      setDraftRows(null);
      setSaveMessage("Attendance saved.");
    } catch (error) {
      console.error("Save attendance failed", error);
      setSaveMessage(error.message || "Failed to save attendance.");
    } finally {
      setSaving(false);
    }
  };

  const handleExportDaily = () => {
    if (!batch) return;
    downloadAttendanceSheet({
      batchName: batch.name,
      date: selectedDate,
      attendanceRows: activeRows,
      fileName: `${batch.name.replace(/\s+/g, "-").toLowerCase()}-${selectedDate}`,
    });
  };

  const handleExportSummary = () => {
    if (!batch) return;
    downloadBatchAttendanceSummary({
      batchName: batch.name,
      studentStats: analytics.studentStats,
      fileName: `${batch.name.replace(/\s+/g, "-").toLowerCase()}-attendance-summary`,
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

  if (accessDenied) {
    return (
      <div className="p-6 md:p-8 max-w-2xl mx-auto w-full">
        <div className="card p-8 text-center">
          <ShieldAlert className="mx-auto text-amber-500 mb-3" size={32} />
          <h1 className="text-xl font-semibold text-gray-900">
            Access Restricted
          </h1>
          <p className="text-sm text-gray-500 mt-2">
            You do not have permission to view attendance for this batch.
          </p>
          <button
            onClick={() => navigate("/batches")}
            className="btn-primary mt-5 inline-flex items-center gap-2"
          >
            <ArrowLeft size={15} /> Back to Batches
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto w-full space-y-6">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() =>
              viewMode === "sheet" ? setViewMode("dashboard") : navigate(-1)
            }
            className="p-2 text-gray-500 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
            aria-label={viewMode === "sheet" ? "Back to dashboard" : "Go back"}
          >
            <ArrowLeft size={18} />
          </button>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-indigo-500">
              {viewMode === "dashboard" ? "Attendance Dashboard" : "Daily Attendance Sheet"}
            </p>
            <h1 className="text-2xl font-semibold text-gray-900 mt-1">
              {batch?.name || "Attendance"}
            </h1>
            {(batch?.startDate || batch?.endDate) && (
              <p className="text-xs text-gray-400 mt-0.5">
                Schedule: {batch.startDate || "TBD"} → {batch.endDate || "TBD"}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {viewMode === "sheet" && !canEditSelectedDate && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 capitalize">
              Read-only ({role} · {Number.isFinite(editWindowDays) ? `last ${editWindowDays} days` : "restricted"})
            </span>
          )}

          {viewMode === "dashboard" ? (
            <>
              <button
                type="button"
                onClick={handleExportSummary}
                className="btn-secondary flex items-center gap-2"
              >
                <Download size={15} /> Export Summary
              </button>
              <button
                type="button"
                onClick={() => openDateSheet(new Date().toISOString().slice(0, 10))}
                className="btn-primary flex items-center gap-2"
              >
                {canEditAny ? <Edit3 size={15} /> : <Eye size={15} />}
                {canEditAny ? "Mark / Update Attendance" : "View Daily Sheet"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setViewMode("dashboard")}
                className="btn-ghost flex items-center gap-1.5"
              >
                <BarChart3 size={15} /> Dashboard
              </button>
              <button
                type="button"
                onClick={handleExportDaily}
                className="btn-secondary flex items-center gap-2"
              >
                <Download size={15} /> Export XLS
              </button>
              {canEditSelectedDate && (
                <button
                  type="button"
                  onClick={handleSave}
                  className="btn-primary flex items-center gap-2"
                  disabled={saving}
                >
                  {saving ? (
                    <Loader2 className="animate-spin" size={15} />
                  ) : (
                    <Save size={15} />
                  )}
                  Save Attendance
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {viewMode === "dashboard" ? (
        <>
          {/* Range filter & KPIs */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm text-gray-500">
              Batch attendance trends, student consistency, and session history.
            </p>
            <div className="inline-flex rounded-lg border border-gray-200 bg-white p-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => setRangeDays(opt.value)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    rangeDays === opt.value
                      ? "bg-indigo-600 text-white"
                      : "text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="card p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400">
                Sessions Recorded
              </p>
              <p className="text-2xl font-semibold text-gray-900 mt-2">
                {analytics.kpis.totalSessions}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400">
                Avg Attendance
              </p>
              <p className="text-2xl font-semibold text-emerald-600 mt-2">
                {analytics.kpis.averageAttendanceRate}%
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400">
                Active Students
              </p>
              <p className="text-2xl font-semibold text-indigo-600 mt-2 flex items-center gap-2">
                <Users size={18} /> {analytics.kpis.activeStudentsCount}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400">
                At Risk (&lt;75%)
              </p>
              <p className="text-2xl font-semibold text-rose-600 mt-2 flex items-center gap-2">
                <AlertTriangle size={18} /> {analytics.kpis.atRiskCount}
              </p>
            </div>
          </div>

          {/* Chart + Recent Sessions */}
          <div className="grid lg:grid-cols-3 gap-6">
            <div className="card p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-gray-900">
                  Daily Attendance Trend
                </h2>
                <span className="text-xs text-gray-400">
                  Present + Late counted as attended
                </span>
              </div>

              {analytics.dailySeries.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-gray-400 text-sm">
                  <BarChart3 size={28} className="mb-2 opacity-30" />
                  No attendance recorded for this range yet.
                </div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.dailySeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="present" stackId="a" fill="#10b981" name="Present" />
                      <Bar dataKey="late" stackId="a" fill="#f59e0b" name="Late" />
                      <Bar dataKey="leave" stackId="a" fill="#0284c7" name="Leave" />
                      <Bar dataKey="absent" stackId="a" fill="#f43f5e" name="Absent" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="card p-5">
              <h2 className="text-sm font-semibold text-gray-900 mb-4">
                Recent Sessions
              </h2>
              {analytics.recentSessions.length === 0 ? (
                <p className="text-sm text-gray-400">
                  No sessions recorded yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {analytics.recentSessions.map((session) => (
                    <button
                      key={session.date}
                      type="button"
                      onClick={() => openDateSheet(session.date)}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg border border-gray-100 hover:border-indigo-200 hover:bg-indigo-50/40 text-left transition-colors cursor-pointer"
                    >
                      <div>
                        <p className="text-sm font-medium text-gray-800">
                          {session.date}
                        </p>
                        <p className="text-[11px] text-gray-400">
                          {session.present}P · {session.late}L · {session.absent}A
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-indigo-600">
                        {session.attendanceRate}% · {canEditAttendanceForDate(user, batch, session.date) ? "Edit" : "View"}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Student-wise Attendance Breakdown */}
          <div className="card p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-semibold text-gray-900">
                Student Attendance Breakdown
              </h2>
              <div className="relative w-full sm:w-64">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                />
                <input
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Filter student…"
                  className="input-field pl-8 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-[10px] uppercase tracking-[0.2em] text-gray-400">
                    <th className="py-3 pr-4">Student</th>
                    <th className="py-3 pr-4">Present</th>
                    <th className="py-3 pr-4">Late</th>
                    <th className="py-3 pr-4">Leave</th>
                    <th className="py-3 pr-4">Absent</th>
                    <th className="py-3">Attendance %</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudentStats.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-gray-400">
                        No students found.
                      </td>
                    </tr>
                  ) : (
                    filteredStudentStats.map((row) => {
                      const total = row.totalMarked || 0;
                      const absentPct = total > 0 ? (row.absent / total) * 100 : 0;
                      const latePct = total > 0 ? (row.late / total) * 100 : 0;
                      const presentPct = total > 0 ? (row.present / total) * 100 : 0;
                      const leavePct = total > 0 ? (row.leave / total) * 100 : 0;
                      const barLabel = `Absent: ${row.absent} · Late: ${row.late} · Present: ${row.present}${row.leave ? ` · Leave: ${row.leave}` : ""}`;
                      return (
                      <tr key={row.studentId} className="border-b border-gray-100">
                        <td className="py-3 pr-4 font-medium text-gray-800">
                          <div className="flex items-center gap-2">
                            <span>{row.studentName}</span>
                            {row.isAtRisk && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700">
                                At Risk
                              </span>
                            )}
                            {row.status === "inactive" && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-500">
                                Inactive
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-emerald-700">{row.present}</td>
                        <td className="py-3 pr-4 text-amber-600">{row.late}</td>
                        <td className="py-3 pr-4 text-sky-600">{row.leave}</td>
                        <td className="py-3 pr-4 text-rose-600">{row.absent}</td>
                        <td className="py-3 w-48">
                          <div className="flex items-center gap-2">
                            <div
                              role="img"
                              aria-label={barLabel}
                              className="flex-1 h-2.5 bg-gray-100 rounded-full overflow-hidden flex"
                              title={barLabel}
                            >
                              {absentPct > 0 && (
                                <div
                                  className="h-full bg-rose-500"
                                  style={{ width: `${absentPct}%` }}
                                />
                              )}
                              {latePct > 0 && (
                                <div
                                  className="h-full bg-amber-400"
                                  style={{ width: `${latePct}%` }}
                                />
                              )}
                              {presentPct > 0 && (
                                <div
                                  className="h-full bg-emerald-500"
                                  style={{ width: `${presentPct}%` }}
                                />
                              )}
                              {leavePct > 0 && (
                                <div
                                  className="h-full bg-sky-500"
                                  style={{ width: `${leavePct}%` }}
                                />
                              )}
                            </div>
                            <span className="text-xs font-semibold text-gray-700 w-10 text-right">
                              {row.rate}%
                            </span>
                          </div>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Daily Sheet Mode */}
          <div className="grid md:grid-cols-4 gap-3">
            {STATUS_OPTIONS.map((option) => (
              <div key={option.value} className="card px-4 py-3">
                <p className="text-[10px] uppercase tracking-[0.2em] text-gray-400">
                  {option.label}
                </p>
                <p className="text-2xl font-semibold text-gray-900 mt-2">
                  {attendanceSummary[option.value] || 0}
                </p>
              </div>
            ))}
          </div>

          <div className="card p-4 md:p-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 text-gray-600">
                  <CalendarDays size={17} className="text-indigo-500" />
                  <label className="text-sm font-medium">Attendance date</label>
                </div>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(event) => openDateSheet(event.target.value)}
                  className="input-field max-w-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {saveMessage && (
                  <span className="text-xs font-medium text-indigo-600 mr-2">
                    {saveMessage}
                  </span>
                )}
                {canEditSelectedDate && (
                  <>
                    <button
                      type="button"
                      onClick={() => markAllStatus("present")}
                      className="btn-secondary text-xs flex items-center gap-1.5"
                    >
                      <CheckCheck size={14} /> Mark All Present
                    </button>
                    <button
                      type="button"
                      onClick={() => markAllStatus("absent")}
                      className="btn-secondary text-xs flex items-center gap-1.5"
                    >
                      <XCircle size={14} /> Mark All Absent
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-left">
                <thead>
                  <tr className="border-b border-gray-200 text-xs uppercase tracking-[0.2em] text-gray-400">
                    <th className="py-3 pr-4">Student</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3">Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {activeRows.map((row) => (
                    <tr
                      key={row.studentId}
                      className="border-b border-gray-100 align-top"
                    >
                      <td className="py-4 pr-4 font-medium text-gray-800">
                        {row.studentName}
                      </td>
                      <td className="py-4 pr-4">
                        <select
                          value={row.status}
                          disabled={!canEditSelectedDate}
                          onChange={(event) =>
                            updateStatus(row.studentId, event.target.value)
                          }
                          className="input-field min-w-[140px] disabled:bg-gray-50 disabled:text-gray-500"
                        >
                          {STATUS_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-4">
                        <input
                          type="text"
                          value={row.remarks}
                          disabled={!canEditSelectedDate}
                          onChange={(event) =>
                            updateRemarks(row.studentId, event.target.value)
                          }
                          className="input-field min-w-[220px] disabled:bg-gray-50 disabled:text-gray-500"
                          placeholder="Optional note"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default AttendancePage;
