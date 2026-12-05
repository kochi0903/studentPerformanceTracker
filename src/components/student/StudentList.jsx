import React, { useState, useEffect, useMemo, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  Users,
  Search,
  UserPlus,
  Loader2,
  Trash2,
  X,
  TrendingUp,
  TrendingDown,
  Star,
  AlertCircle,
  CheckCircle2,
  Filter,
  Zap,
  ChevronDown,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { studentService } from "../../services/studentService";
import {
  setStudents,
  setEntries,
  setLoading,
  setError,
  updateStudentInStore,
  removeStudentsFromStore,
} from "../../store/studentSlice";
import {
  computeTrend,
  detectFlags,
  getCurrentRating,
} from "../../utils/performance";
import { normalizeRatingRules } from "../../utils/ratingConfig";
import {
  ASSOCIATE_STATUS_TABS,
  filterAssociatesByStatus,
  filterActiveAssociates,
  isAssociateActive,
} from "../../utils/lifecycleFilters";
import { useKeyboardShortcuts } from "../../hooks/useKeyboardShortcuts";
import BulkAddModal from "./BulkAddModal";
import StudentDetailDrawer from "./StudentDetailDrawer";
import ConfirmationModal from "../common/ConfirmationModal";
import ManualRatingModal from "./ManualRatingModal";

/* ── Metric chip ────────────────────────────────────── */
const MetricChip = ({ icon: Icon, label, value, accent }) => (
  <div className="card flex items-center gap-3 px-4 py-3 min-w-[150px]">
    <div
      className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${accent}`}
    >
      <Icon size={15} className="text-white" />
    </div>
    <div>
      <p
        className="text-lg font-semibold text-gray-900"
        style={{ fontFamily: "var(--font-display)" }}
      >
        {value}
      </p>
      <p className="text-[10px] text-gray-400 uppercase tracking-widest font-medium">
        {label}
      </p>
    </div>
  </div>
);

const StudentList = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const {
    batches,
    activeBatch,
    loading: batchLoading,
  } = useSelector((s) => s.batch);
  const {
    students,
    entries,
    loading: studentLoading,
  } = useSelector((s) => s.student);
  const { config } = useSelector((s) => s.settings);
  const ratingRules = useMemo(() => normalizeRatingRules(config), [config]);
  const TABS = useMemo(
    () => [
      "All",
      ...ratingRules.filter((rule) => rule.isActive).map((rule) => rule.label),
    ],
    [ratingRules],
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Active");
  const [currentTab, setCurrentTab] = useState("All");
  const [isBulkAddOpen, setIsBulkAddOpen] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [studentToDelete, setStudentToDelete] = useState(null);
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);
  const [ratingStudent, setRatingStudent] = useState(null); // student being manually rated
  const [viewingWeek, setViewingWeek] = useState(activeBatch?.currentWeek ?? 1);
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (activeBatch) {
      loadData();
      setViewingWeek(activeBatch.currentWeek); // reset view to current week on batch change
    }
    setSelectedIds([]);
  }, [activeBatch?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadData = async () => {
    dispatch(setLoading(true));
    try {
      const [studentsData, entriesData] = await Promise.all([
        studentService.getStudentsByBatch(activeBatch.id),
        studentService.getWeeklyEntries(activeBatch.id),
      ]);
      dispatch(setStudents(studentsData));
      dispatch(setEntries(entriesData));
    } catch (err) {
      dispatch(setError(err.message));
    }
  };

  // availableWeeks = all weeks that have at least one entry, plus always the current week
  const availableWeeks = useMemo(() => {
    const fromEntries = [...new Set(entries.map((e) => e.week))].filter(
      Boolean,
    );
    const withCurrent = activeBatch?.currentWeek
      ? [...new Set([...fromEntries, activeBatch.currentWeek])]
      : fromEntries;
    return withCurrent.sort((a, b) => a - b);
  }, [entries, activeBatch]);

  const studentStats = useMemo(
    () =>
      students.map((s) => {
        const se = entries
          .filter((e) => e.studentId === s.id)
          .sort((a, b) => a.week - b.week);
        return {
          ...s,
          // currentRating uses viewingWeek so tabs + badge reflect the selected week
          currentRating: getCurrentRating(se, viewingWeek),
          trend: computeTrend(se, ratingRules),
          flags: detectFlags(se, ratingRules),
          lastRatedWeek:
            se.length > 0
              ? se[se.length - 1].week
              : (activeBatch?.currentWeek ?? "—"),
        };
      }),
    [students, entries, viewingWeek, activeBatch, ratingRules],
  );

  const statusCounts = useMemo(
    () => ({
      Active: filterAssociatesByStatus(studentStats, "Active").length,
      Quit: filterAssociatesByStatus(studentStats, "Quit").length,
      Failed: filterAssociatesByStatus(studentStats, "Failed").length,
      All: studentStats.length,
    }),
    [studentStats],
  );

  const statusScopedStudents = useMemo(
    () => filterAssociatesByStatus(studentStats, statusFilter),
    [studentStats, statusFilter],
  );

  const filteredStudents = useMemo(
    () =>
      statusScopedStudents.filter((s) => {
        const matchesSearch = s.name
          .toLowerCase()
          .includes(searchQuery.toLowerCase());
        const matchesTab =
          currentTab === "All" || s.currentRating === currentTab;
        return matchesSearch && matchesTab;
      }),
    [statusScopedStudents, searchQuery, currentTab],
  );

  const activeStudentStats = useMemo(
    () => filterActiveAssociates(studentStats),
    [studentStats],
  );

  const stats = useMemo(
    () => ({
      total: activeStudentStats.length,
      stars: activeStudentStats.filter((s) => s.flags.includes("Star Student"))
        .length,
      improving: activeStudentStats.filter((s) => s.trend === "Improving")
        .length,
      support: activeStudentStats.filter((s) =>
        s.flags.includes("Need Support"),
      ).length,
    }),
    [activeStudentStats],
  );

  const handleToggleSelect = (id) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
    );

  const handleSelectAll = () =>
    setSelectedIds(
      selectedIds.length === filteredStudents.length
        ? []
        : filteredStudents.map((s) => s.id),
    );

  const handleDeleteSingle = async () => {
    if (!studentToDelete) return;
    dispatch(setLoading(true));
    try {
      await studentService.deleteStudent(studentToDelete.id);
      dispatch(removeStudentsFromStore(studentToDelete.id));
      setStudentToDelete(null);
    } catch (err) {
      dispatch(setError(err.message));
    } finally {
      dispatch(setLoading(false));
    }
  };

  const handleDeleteBulk = async () => {
    if (!selectedIds.length) return;
    dispatch(setLoading(true));
    try {
      await studentService.deleteStudentsBulk(selectedIds);
      dispatch(removeStudentsFromStore(selectedIds));
      setSelectedIds([]);
      setIsBulkDeleteOpen(false);
    } catch (err) {
      dispatch(setError(err.message));
    } finally {
      dispatch(setLoading(false));
    }
  };

  // When a new entry is saved via ManualRatingModal, append it to Redux entries
  const handleManualRated = (newEntry) => {
    dispatch(setEntries([newEntry, ...entries]));
  };

  useKeyboardShortcuts({
    "/": () => searchInputRef.current?.focus(),
    n: () => setIsBulkAddOpen(true),
    Escape: () => setSelectedIds([]),
  });

  /* ── Loading / empty states ── */
  if (batchLoading && batches.length === 0) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center">
        <Loader2 className="animate-spin text-indigo-400 mb-3" size={28} />
        <p className="text-xs text-gray-400 uppercase tracking-widest font-medium">
          Loading batches…
        </p>
      </div>
    );
  }

  if (!activeBatch) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center p-8 text-center">
        <div className="w-14 h-14 bg-gray-100 rounded-xl flex items-center justify-center text-gray-400 mb-5">
          <Users size={28} />
        </div>
        <h2 className="text-xl font-semibold text-gray-900 mb-2">
          No batch selected
        </h2>
        <p className="text-sm text-gray-500 max-w-xs mb-7">
          Select a batch from the sidebar or My Batches to view students.
        </p>
        <button onClick={() => navigate("/batches")} className="btn-primary">
          Go to My Batches
        </button>
      </div>
    );
  }

  const ratingBadge = (rating) =>
    ({
      Outstanding: "badge-outstanding",
      Good: "badge-good",
      Average: "badge-average",
      "Need Support": "badge-support",
    })[rating] || "bg-gray-100 text-gray-400";

  return (
    <div className="p-6 md:p-8 max-w-[1400px] mx-auto w-full">
      <BulkAddModal
        isOpen={isBulkAddOpen}
        onClose={() => setIsBulkAddOpen(false)}
        batchId={activeBatch.id}
      />
      <StudentDetailDrawer
        student={selectedStudent}
        entries={entries}
        activeBatch={activeBatch}
        isOpen={!!selectedStudent}
        onClose={() => setSelectedStudent(null)}
        onRate={(s) => {
          setSelectedStudent(null);
          setRatingStudent(s);
        }}
        onStatusUpdated={(updated) => {
          dispatch(updateStudentInStore(updated));
          setSelectedStudent((prev) =>
            prev && prev.id === updated.id ? { ...prev, ...updated } : prev,
          );
        }}
      />
      <ManualRatingModal
        student={ratingStudent}
        batchId={activeBatch.id}
        currentWeek={activeBatch.currentWeek}
        isOpen={!!ratingStudent}
        onClose={() => setRatingStudent(null)}
        onRated={handleManualRated}
      />
      <ConfirmationModal
        isOpen={!!studentToDelete}
        onClose={() => setStudentToDelete(null)}
        onConfirm={handleDeleteSingle}
        title="Delete Student?"
        message={`Remove ${studentToDelete?.name}?`}
        confirmLabel="Delete"
        type="danger"
        isLoading={studentLoading}
      />
      <ConfirmationModal
        isOpen={isBulkDeleteOpen}
        onClose={() => setIsBulkDeleteOpen(false)}
        onConfirm={handleDeleteBulk}
        title={`Delete ${selectedIds.length} Students?`}
        message={`Permanently remove ${selectedIds.length} students. This cannot be undone.`}
        confirmLabel="Delete All"
        type="danger"
        isLoading={studentLoading}
      />

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-5 mb-7">
        <div>
          <h1
            className="text-2xl font-semibold text-gray-900 mb-1"
            style={{ fontFamily: "var(--font-display)" }}
          >
            Student List
          </h1>
          <nav className="flex items-center gap-1.5 text-[11px] font-medium text-gray-400">
            <span>Dashboard</span>
            <span>·</span>
            <span className="text-gray-700">{activeBatch.name}</span>
            <span>·</span>
            <span>Students</span>
          </nav>
        </div>
        <button
          onClick={() => setIsBulkAddOpen(true)}
          className="btn-primary flex items-center gap-2"
        >
          <UserPlus size={15} /> Add Students
        </button>
      </div>

      {/* Metrics */}
      <div className="flex flex-wrap gap-3 mb-7 overflow-x-auto pb-1">
        <MetricChip
          icon={Users}
          label="Total"
          value={stats.total}
          accent="bg-indigo-500"
        />
        <MetricChip
          icon={Star}
          label="Stars"
          value={stats.stars}
          accent="bg-emerald-500"
        />
        <MetricChip
          icon={TrendingUp}
          label="Improving"
          value={stats.improving}
          accent="bg-blue-500"
        />
        <MetricChip
          icon={AlertCircle}
          label="Support"
          value={stats.support}
          accent="bg-red-500"
        />
      </div>

      {/* Table */}
      <div className="data-table-container mb-24">
        {/* Lifecycle status filter tabs */}
        <div className="px-5 pt-3.5 pb-3 flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 bg-gray-50/40">
          <div className="flex items-center gap-1.5 flex-wrap">
            {ASSOCIATE_STATUS_TABS.map((statusTab) => (
              <button
                key={statusTab}
                onClick={() => setStatusFilter(statusTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  statusFilter === statusTab
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-white text-gray-500 border border-gray-200 hover:text-gray-800 hover:bg-gray-50"
                }`}
              >
                <span>{statusTab}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] ${
                    statusFilter === statusTab
                      ? "bg-indigo-500 text-white"
                      : "bg-gray-100 text-gray-500"
                  }`}
                >
                  {statusCounts[statusTab] ?? 0}
                </span>
              </button>
            ))}
          </div>
          <span className="text-[11px] text-gray-400 font-medium">
            Showing {filteredStudents.length} of {statusCounts[statusFilter] ?? 0}{" "}
            {statusFilter === "All" ? "associates" : `${statusFilter} associates`}
          </span>
        </div>

        {/* Tabs + Search + Week selector */}
        <div className="px-5 pt-4 flex flex-col lg:flex-row justify-between items-center gap-4 border-b border-gray-100">
          <div className="flex items-center gap-5 w-full lg:w-auto overflow-x-auto scrollbar-hide">
            {TABS.map((tab) => {
              const count =
                tab === "All"
                  ? statusScopedStudents.length
                  : statusScopedStudents.filter((s) => s.currentRating === tab)
                      .length;
              return (
                <button
                  key={tab}
                  onClick={() => setCurrentTab(tab)}
                  className={`pb-3 text-xs font-semibold transition-colors duration-150 whitespace-nowrap relative flex items-center gap-1.5 ${
                    currentTab === tab
                      ? "text-indigo-600"
                      : "text-gray-400 hover:text-gray-600"
                  }`}
                >
                  {tab}
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] ${
                      currentTab === tab
                        ? "bg-indigo-50 text-indigo-600"
                        : "bg-gray-50 text-gray-400"
                    }`}
                  >
                    {count}
                  </span>
                  {currentTab === tab && (
                    <motion.div
                      layoutId="student-tab-line"
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-indigo-600"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 w-full lg:w-auto pb-3 lg:pb-0">
            {/* Week selector */}
            <div className="relative flex items-center">
              <ChevronDown
                size={13}
                className="absolute left-2.5 text-gray-400 pointer-events-none"
              />
              <select
                value={viewingWeek}
                onChange={(e) => setViewingWeek(Number(e.target.value))}
                className="input-field pl-7 py-2 text-xs pr-4 cursor-pointer appearance-none"
              >
                {availableWeeks.map((w) => (
                  <option key={w} value={w}>
                    Week {w}
                    {w === activeBatch.currentWeek ? " (current)" : ""}
                  </option>
                ))}
              </select>
            </div>

            {/* Search */}
            <div className="relative flex-1 lg:w-64 group">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-indigo-500 transition-colors"
                size={14}
              />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search student… (/)"
                className="input-field pl-9 py-2 text-xs"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Table header */}
        <div className="data-table-header">
          <div className="w-8">
            <input
              type="checkbox"
              className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              checked={
                selectedIds.length === filteredStudents.length &&
                filteredStudents.length > 0
              }
              onChange={handleSelectAll}
            />
          </div>
          <div className="flex-1">Student</div>
          <div className="w-36">
            Rating{" "}
            <span className="text-indigo-400 font-medium">
              (Wk {viewingWeek})
            </span>
          </div>
          <div className="w-28">Trend</div>
          <div className="w-20">Last Rated</div>
          <div className="w-20 text-right">Actions</div>
        </div>

        {/* Table body */}
        <div className="min-h-[360px]">
          {studentLoading && students.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16">
              <Loader2
                className="animate-spin text-indigo-400 mb-3"
                size={28}
              />
              <p className="text-xs text-gray-400 uppercase tracking-widest">
                Loading…
              </p>
            </div>
          ) : filteredStudents.length > 0 ? (
            <AnimatePresence mode="popLayout">
              {filteredStudents.map((student) => (
                <motion.div
                  key={student.id}
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className={`data-table-row cursor-pointer group ${selectedIds.includes(student.id) ? "bg-indigo-50/40" : ""}`}
                  onClick={() => setSelectedStudent(student)}
                >
                  <div className="w-8" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      className="w-3.5 h-3.5 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      checked={selectedIds.includes(student.id)}
                      onChange={() => handleToggleSelect(student.id)}
                    />
                  </div>
                  <div className="flex-1 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center text-[11px] font-semibold text-indigo-700 flex-shrink-0">
                      {student.name
                        .split(" ")
                        .map((n) => n[0])
                        .join("")
                        .toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-gray-900 group-hover:text-indigo-700 transition-colors">
                          {student.name}
                        </p>
                        {!isAssociateActive(student) && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              student.status === "Failed"
                                ? "bg-red-100 text-red-700"
                                : "bg-amber-100 text-amber-700"
                            }`}
                          >
                            {student.status}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-gray-400">
                        {student.id.slice(0, 8).toUpperCase()}
                      </p>
                    </div>
                  </div>
                  <div className="w-36">
                    <span
                      className={`badge-pill ${ratingBadge(student.currentRating)}`}
                    >
                      {student.currentRating}
                    </span>
                  </div>
                  <div className="w-28 flex items-center gap-1.5">
                    {student.trend === "Improving" ? (
                      <TrendingUp size={13} className="text-emerald-500" />
                    ) : student.trend === "Declining" ? (
                      <TrendingDown size={13} className="text-red-500" />
                    ) : (
                      <TrendingUp size={13} className="text-gray-300" />
                    )}
                    <span className="text-[11px] text-gray-500 font-medium">
                      {student.trend}
                    </span>
                  </div>
                  <div className="w-20">
                    <span className="text-[11px] font-semibold text-gray-600 px-2 py-0.5 bg-gray-100 rounded">
                      Wk {student.lastRatedWeek}
                    </span>
                  </div>
                  <div
                    className="w-20 flex items-center justify-end gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Manual rate button — disabled/hidden for Quit/Failed associates */}
                    {isAssociateActive(student) && (
                      <button
                        onClick={() => setRatingStudent(student)}
                        title="Rate manually"
                        className="p-1.5 text-gray-300 hover:text-indigo-500 hover:bg-indigo-50 rounded-lg transition-colors opacity-0 group-hover:opacity-100 cursor-pointer"
                      >
                        <Zap size={14} />
                      </button>
                    )}
                    <button
                      onClick={() => setStudentToDelete(student)}
                      title="Delete student"
                      className="p-1.5 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors opacity-0 group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-gray-400">
              <Filter size={28} className="mb-3 opacity-30" />
              <p className="text-sm font-medium">No results found</p>
            </div>
          )}
        </div>
      </div>

      {/* Bulk action bar */}
      <AnimatePresence>
        {selectedIds.length > 0 && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: "tween", duration: 0.18 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[200] w-[90%] max-w-xl"
          >
            <div className="bg-gray-900 text-white px-5 py-3.5 rounded-xl shadow-2xl flex items-center justify-between gap-4 border border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center text-sm font-semibold">
                  {selectedIds.length}
                </div>
                <p className="text-sm font-medium">Students selected</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSelectedIds([])}
                  className="px-3 py-1.5 text-xs font-medium text-gray-400 hover:text-white transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <X size={13} /> Clear
                </button>
                <button
                  onClick={() => setIsBulkDeleteOpen(true)}
                  className="flex items-center gap-1.5 px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-medium transition-colors cursor-pointer"
                >
                  <Trash2 size={13} /> Delete Selected
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default StudentList;
