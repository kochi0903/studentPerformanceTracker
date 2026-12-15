import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { CalendarDays, Download, Loader2, Save, ArrowLeft, ShieldAlert, CheckCheck, XCircle } from "lucide-react";
import { batchService } from "../../services/batchService";
import { studentService } from "../../services/studentService";
import { attendanceService } from "../../services/attendanceService";
import { downloadAttendanceSheet } from "../../utils/attendanceExport";
import { canEditAttendance, canViewBatch, normalizeRole } from "../../utils/accessRules";

const STATUS_OPTIONS = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "late", label: "Late" },
  { value: "leave", label: "Leave" },
];

const AttendancePage = () => {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const [batch, setBatch] = useState(null);
  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [attendance, setAttendance] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");

  const role = normalizeRole(user);
  const canEdit = canEditAttendance(user, batch);

  useEffect(() => {
    const loadAttendance = async () => {
      if (!batchId) return;

      setLoading(true);
      setAccessDenied(false);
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
          setBatch(batchData);
          setAccessDenied(true);
          return;
        }

        const studentData = await studentService.getStudentsByBatch(batchId);
        setBatch(batchData);

        const attendanceEntry = await attendanceService.getAttendanceForDate(
          batchId,
          selectedDate,
        );
        const loadedRows = studentData.map((student) => {
          const record = attendanceEntry?.records?.find(
            (row) => row.studentId === student.id,
          ) || {
            studentId: student.id,
            studentName: student.name,
            status: "absent",
            remarks: "",
            markedBy: user?.uid || "",
          };

          return {
            id: student.id,
            studentId: student.id,
            studentName: student.name,
            status: record.status || "absent",
            remarks: record.remarks || "",
            markedBy: record.markedBy || user?.uid || "",
          };
        });

        setAttendance(loadedRows);
      } catch (error) {
        console.error("Failed to load attendance page", error);
      } finally {
        setLoading(false);
      }
    };

    loadAttendance();
  }, [batchId, selectedDate, user, role]);

  const attendanceSummary = useMemo(() => {
    const counts = { present: 0, absent: 0, late: 0, leave: 0 };
    attendance.forEach((record) => {
      counts[record.status] = (counts[record.status] || 0) + 1;
    });
    return counts;
  }, [attendance]);

  const updateStatus = (studentId, nextStatus) => {
    if (!canEdit) return;
    setSaveMessage("");
    setAttendance((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, status: nextStatus } : row,
      ),
    );
  };

  const updateRemarks = (studentId, value) => {
    if (!canEdit) return;
    setSaveMessage("");
    setAttendance((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, remarks: value } : row,
      ),
    );
  };

  const markAllStatus = (nextStatus) => {
    if (!canEdit) return;
    setSaveMessage("");
    setAttendance((prev) =>
      prev.map((row) => ({ ...row, status: nextStatus })),
    );
  };

  const handleSave = async () => {
    if (!batchId || !user?.uid || !canEdit) return;

    setSaving(true);
    setSaveMessage("");
    try {
      await attendanceService.saveAttendanceForDate(
        batchId,
        selectedDate,
        attendance,
        user.uid,
        user,
      );
      setSaveMessage("Attendance saved.");
    } catch (error) {
      console.error("Save attendance failed", error);
      setSaveMessage("Failed to save attendance.");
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
      fileName: `${batch.name.replace(/\s+/g, "-").toLowerCase()}-${selectedDate}`,
    });
  };

  if (loading) {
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
    <div className="p-6 md:p-8 max-w-6xl mx-auto w-full">
      <div className="flex items-center justify-between gap-4 mb-6">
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
            <h1 className="text-2xl font-semibold text-gray-900 mt-2">
              {batch?.name || "Attendance"}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!canEdit && (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700">
              Read-only ({role})
            </span>
          )}
          <button
            onClick={handleExport}
            className="btn-secondary flex items-center gap-2"
          >
            <Download size={15} /> Export XLS
          </button>
          {canEdit && (
            <button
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
        </div>
      </div>

      <div className="grid md:grid-cols-4 gap-3 mb-6">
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
              onChange={(event) => setSelectedDate(event.target.value)}
              className="input-field max-w-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {saveMessage && (
              <span className="text-xs font-medium text-indigo-600 mr-2">
                {saveMessage}
              </span>
            )}
            {canEdit && (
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
              {attendance.map((row) => (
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
                      disabled={!canEdit}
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
                      disabled={!canEdit}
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
    </div>
  );
};

export default AttendancePage;
