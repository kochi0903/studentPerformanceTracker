import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import {
  ClipboardList,
  Plus,
  Upload,
  Download,
  Trash2,
  Eye,
  Edit3,
  Loader2,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  X,
  FileSpreadsheet,
  Lock,
  Calendar,
  Award,
} from "lucide-react";
import {
  assessmentService,
  ASSESSMENT_CATEGORIES,
  ASSESSMENT_CATEGORY_LABELS,
} from "../../services/assessmentService";
import { studentService } from "../../services/studentService";
import {
  canEditAssessments,
  canUploadReports,
  getVisibleBatchIds,
} from "../../utils/accessRules";
import { filterActiveAssociates } from "../../utils/lifecycleFilters";
import {
  parseExcelFile,
  downloadFixedExcelTemplate,
} from "../../utils/excelPracticeParser";

const MILESTONE_OPTIONS = ["MS-01", "MS-02", "MS-03", "MS-04"];

const CATEGORY_TABS = [
  { id: "all", label: "All" },
  ...ASSESSMENT_CATEGORIES.map((cat) => ({
    id: cat,
    label: ASSESSMENT_CATEGORY_LABELS[cat],
  })),
];

const CATEGORY_BADGE_STYLES = {
  weekly_practice: "bg-sky-50 text-sky-700 border-sky-200",
  weekly_assessment: "bg-indigo-50 text-indigo-700 border-indigo-200",
  milestone_mock: "bg-amber-50 text-amber-700 border-amber-200",
  milestone_exam: "bg-purple-50 text-purple-700 border-purple-200",
};

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function formatDisplayDate(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

const AssessmentsPage = () => {
  const user = useSelector((state) => state.auth.user);
  const { batches, activeBatch } = useSelector((state) => state.batch);

  const visibleBatches = useMemo(() => {
    const visibleIds = new Set(getVisibleBatchIds(user, batches));
    return (Array.isArray(batches) ? batches : []).filter((b) =>
      visibleIds.has(String(b.id || b._id))
    );
  }, [user, batches]);

  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [activeTab, setActiveTab] = useState("all");

  const [assessments, setAssessments] = useState([]);
  const [associates, setAssociates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState("");
  const [pageSuccess, setPageSuccess] = useState("");

  // Create Assessment modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [createForm, setCreateForm] = useState({
    title: "",
    category: "weekly_assessment",
    milestoneCode: "",
    week: "",
    maxScore: "100",
    date: todayIsoDate(),
  });

  // Manual Score modal/drawer state
  const [scoreModalAssessment, setScoreModalAssessment] = useState(null);
  const [scoreModalLoading, setScoreModalLoading] = useState(false);
  const [scoreModalError, setScoreModalError] = useState("");
  const [scoreInputs, setScoreInputs] = useState({});
  const [historicalScores, setHistoricalScores] = useState([]);
  const [savingScores, setSavingScores] = useState(false);

  // Excel Upload & Preview modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadMeta, setUploadMeta] = useState({
    title: "",
    category: "weekly_practice",
    milestoneCode: "",
    week: "",
    date: todayIsoDate(),
  });
  const [uploadFileName, setUploadFileName] = useState("");
  const [parseResult, setParseResult] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const [importing, setImporting] = useState(false);

  // Initialize selectedBatchId from activeBatch or first visible batch
  useEffect(() => {
    if (visibleBatches.length === 0) {
      setSelectedBatchId("");
      return;
    }
    const stillValid = visibleBatches.some(
      (b) => String(b.id || b._id) === selectedBatchId
    );
    if (stillValid) return;

    const activeId = activeBatch ? String(activeBatch.id || activeBatch._id) : "";
    const activeVisible = visibleBatches.find(
      (b) => String(b.id || b._id) === activeId
    );
    const fallback = activeVisible || visibleBatches[0];
    setSelectedBatchId(String(fallback.id || fallback._id));
  }, [visibleBatches, activeBatch, selectedBatchId]);

  const selectedBatch = useMemo(
    () =>
      visibleBatches.find((b) => String(b.id || b._id) === selectedBatchId) ||
      null,
    [visibleBatches, selectedBatchId]
  );

  const canEdit = useMemo(
    () => canEditAssessments(user, selectedBatchId),
    [user, selectedBatchId]
  );
  const canUpload = useMemo(
    () => canUploadReports(user, selectedBatchId),
    [user, selectedBatchId]
  );

  const loadBatchData = useCallback(async () => {
    if (!selectedBatchId) {
      setAssessments([]);
      setAssociates([]);
      return;
    }
    setLoading(true);
    setPageError("");
    try {
      const [assessmentList, associateList] = await Promise.all([
        assessmentService.getAssessments(selectedBatchId),
        studentService.getStudentsByBatch(selectedBatchId),
      ]);
      setAssessments(assessmentList);
      setAssociates(associateList);
    } catch (err) {
      setPageError(err.message || "Failed to load assessments");
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId]);

  useEffect(() => {
    loadBatchData();
  }, [loadBatchData]);

  const filteredAssessments = useMemo(() => {
    if (activeTab === "all") return assessments;
    return assessments.filter((item) => item.category === activeTab);
  }, [assessments, activeTab]);

  const nextWeeklyNumber = useMemo(() => {
    const weeklyItems = assessments.filter(
      (a) => a.category === "weekly_assessment"
    );
    const maxWeek = weeklyItems.reduce((max, item) => {
      const w = Number(item.week);
      return Number.isFinite(w) && w > max ? w : max;
    }, 0);
    return maxWeek + 1;
  }, [assessments]);

  const activeAssociates = useMemo(
    () => filterActiveAssociates(associates),
    [associates]
  );

  // ── Create Assessment Modal Handlers ──────────────────
  const openCreateModal = () => {
    setCreateError("");
    setCreateForm({
      title: `Weekly ${nextWeeklyNumber} Assessment`,
      category: "weekly_assessment",
      milestoneCode: "",
      week: String(nextWeeklyNumber),
      maxScore: "100",
      date: todayIsoDate(),
    });
    setIsCreateOpen(true);
  };

  const applyPreset = (presetType, milestoneCode = "") => {
    if (presetType === "weekly_assessment") {
      setCreateForm((prev) => ({
        ...prev,
        title: `Weekly ${nextWeeklyNumber} Assessment`,
        category: "weekly_assessment",
        milestoneCode: "",
        week: String(nextWeeklyNumber),
      }));
      return;
    }
    if (presetType === "weekly_practice") {
      setCreateForm((prev) => ({
        ...prev,
        title: `Weekly Practice Test`,
        category: "weekly_practice",
        milestoneCode: "",
        week: String(nextWeeklyNumber),
      }));
      return;
    }
    if (presetType === "mock_1" || presetType === "mock_2") {
      const mockLabel = presetType === "mock_1" ? "Mock 1" : "Mock 2";
      setCreateForm((prev) => ({
        ...prev,
        title: `${milestoneCode} ${mockLabel}`,
        category: "milestone_mock",
        milestoneCode,
        week: "",
      }));
      return;
    }
    if (presetType === "milestone_exam") {
      setCreateForm((prev) => ({
        ...prev,
        title: `${milestoneCode} Exam`,
        category: "milestone_exam",
        milestoneCode,
        week: "",
      }));
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!canEdit || !selectedBatchId) return;
    setCreateError("");
    setCreating(true);
    try {
      const payload = {
        title: createForm.title.trim(),
        category: createForm.category,
        maxScore: Number(createForm.maxScore),
        date: createForm.date || todayIsoDate(),
      };
      if (createForm.milestoneCode) {
        payload.milestoneCode = createForm.milestoneCode;
      }
      if (createForm.week !== "") {
        payload.week = Number(createForm.week);
      }

      await assessmentService.createAssessment(selectedBatchId, payload);
      setIsCreateOpen(false);
      setPageSuccess(`Created "${payload.title}"`);
      await loadBatchData();
    } catch (err) {
      setCreateError(err.message || "Failed to create assessment");
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteAssessment = async (assessment) => {
    if (!canEdit || !selectedBatchId) return;
    const confirmed = window.confirm(
      `Delete "${assessment.title}" and all recorded scores for this assessment?`
    );
    if (!confirmed) return;

    setPageError("");
    setPageSuccess("");
    try {
      await assessmentService.deleteAssessment(selectedBatchId, assessment.id);
      setPageSuccess(`Deleted "${assessment.title}"`);
      await loadBatchData();
    } catch (err) {
      setPageError(err.message || "Failed to delete assessment");
    }
  };

  // ── Manual Score Entry Handlers ───────────────────────
  const openScoreModal = async (assessment) => {
    if (!selectedBatchId) return;
    setScoreModalAssessment(assessment);
    setScoreModalLoading(true);
    setScoreModalError("");
    setScoreInputs({});
    setHistoricalScores([]);

    try {
      const [{ assessment: detail, scores }, latestAssociates] = await Promise.all([
        assessmentService.getAssessmentById(selectedBatchId, assessment.id),
        studentService.getStudentsByBatch(selectedBatchId),
      ]);
      setAssociates(latestAssociates);
      setScoreModalAssessment(detail);

      const activeList = filterActiveAssociates(latestAssociates);
      const activeIds = new Set(activeList.map((a) => String(a.id)));

      const scoreMap = new Map(scores.map((s) => [String(s.associateId), s]));
      const initialInputs = {};
      for (const assoc of activeList) {
        const existing = scoreMap.get(String(assoc.id));
        initialInputs[assoc.id] = {
          score: existing?.score !== undefined ? String(existing.score) : "",
          remarks: existing?.remarks || "",
        };
      }

      const nonActiveRecorded = scores.filter(
        (s) => !activeIds.has(String(s.associateId))
      );
      setScoreInputs(initialInputs);
      setHistoricalScores(nonActiveRecorded);
    } catch (err) {
      setScoreModalError(err.message || "Failed to load assessment scores");
    } finally {
      setScoreModalLoading(false);
    }
  };

  const handleScoreInputChange = (associateId, field, value) => {
    setScoreInputs((prev) => ({
      ...prev,
      [associateId]: {
        ...(prev[associateId] || { score: "", remarks: "" }),
        [field]: value,
      },
    }));
  };

  const handleSaveScores = async (e) => {
    e.preventDefault();
    if (!canEdit || !selectedBatchId || !scoreModalAssessment) return;
    setScoreModalError("");

    const entries = [];
    for (const assoc of activeAssociates) {
      const row = scoreInputs[assoc.id];
      if (!row || row.score === "" || row.score === undefined) continue;
      const numScore = Number(row.score);
      if (
        !Number.isFinite(numScore) ||
        numScore < 0 ||
        numScore > scoreModalAssessment.maxScore
      ) {
        setScoreModalError(
          `Score for ${assoc.name} must be between 0 and ${scoreModalAssessment.maxScore}`
        );
        return;
      }
      entries.push({
        associateId: assoc.id,
        score: numScore,
        remarks: (row.remarks || "").trim(),
      });
    }

    if (entries.length === 0) {
      setScoreModalError("Enter at least one score before saving.");
      return;
    }

    setSavingScores(true);
    try {
      await assessmentService.saveAssessmentScores(
        selectedBatchId,
        scoreModalAssessment.id,
        entries
      );
      setPageSuccess(
        `Saved ${entries.length} score(s) for "${scoreModalAssessment.title}"`
      );
      setScoreModalAssessment(null);
      await loadBatchData();
    } catch (err) {
      setScoreModalError(err.message || "Failed to save scores");
    } finally {
      setSavingScores(false);
    }
  };

  // ── Excel Upload & Preview Handlers ───────────────────
  const openUploadModal = () => {
    setUploadMeta({
      title: "",
      category: "weekly_practice",
      milestoneCode: "",
      week: "",
      date: todayIsoDate(),
    });
    setUploadFileName("");
    setParseResult(null);
    setUploadError("");
    setIsUploadOpen(true);
  };

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadError("");
    setUploadFileName(file.name);

    // Suggest title from filename if blank
    if (!uploadMeta.title.trim()) {
      const cleanName = file.name.replace(/\.(xlsx|xls|csv)$/i, "").trim();
      setUploadMeta((prev) => ({ ...prev, title: cleanName }));
    }

    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseExcelFile(buffer, associates, selectedBatch?.name || "");
      setParseResult(parsed);
    } catch (err) {
      setParseResult(null);
      setUploadError(err.message || "Failed to parse Excel/CSV file");
    }
  };

  const handleCommitImport = async () => {
    if (!canUpload || !selectedBatchId || !parseResult) return;
    if (
      parseResult.headerErrors.length > 0 ||
      parseResult.validRows.length === 0
    ) {
      return;
    }
    if (!uploadMeta.title.trim()) {
      setUploadError("Assessment title is required before committing.");
      return;
    }

    setUploadError("");
    setImporting(true);
    try {
      const maxScoreFromRows = parseResult.validRows.reduce(
        (max, r) => (r.maxScore > max ? r.maxScore : max),
        100
      );
      const assessmentPayload = {
        title: uploadMeta.title.trim(),
        category: uploadMeta.category || "weekly_practice",
        maxScore: maxScoreFromRows,
        date: uploadMeta.date || todayIsoDate(),
      };
      if (uploadMeta.milestoneCode) {
        assessmentPayload.milestoneCode = uploadMeta.milestoneCode;
      }
      if (uploadMeta.week !== "") {
        assessmentPayload.week = Number(uploadMeta.week);
      }

      const result = await assessmentService.importAssessmentReport(
        selectedBatchId,
        {
          assessment: assessmentPayload,
          rows: parseResult.validRows,
        }
      );

      setIsUploadOpen(false);
      setPageSuccess(
        `Imported ${result.importedCount} score(s) into "${result.assessment?.title || assessmentPayload.title}"` +
          (result.skippedCount > 0
            ? ` (${result.skippedCount} skipped)`
            : "")
      );
      await loadBatchData();
    } catch (err) {
      setUploadError(err.message || "Failed to import assessment report");
    } finally {
      setImporting(false);
    }
  };

  const previewRows = useMemo(() => {
    if (!parseResult) return [];
    const rows = [
      ...parseResult.validRows.map((r) => ({ ...r, previewStatus: "Active" })),
      ...parseResult.skippedRows.map((r) => ({
        ...r,
        previewStatus: r.skipReason || "Unknown",
      })),
      ...parseResult.errorRows.map((r) => ({ ...r, previewStatus: "Error" })),
    ];
    return rows.sort((a, b) => a.rowNumber - b.rowNumber);
  }, [parseResult]);

  return (
    <div className="p-6 lg:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
              <ClipboardList size={18} />
            </div>
            <div>
              <h1
                className="text-xl font-semibold text-gray-900"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Assessments &amp; Practice Tests
              </h1>
              <p className="text-xs text-gray-500">
                Manage weekly assessments, milestone mocks, milestone exams, and
                fixed-template Excel practice reports.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Batch Selector */}
          <select
            aria-label="Select Batch"
            value={selectedBatchId}
            onChange={(e) => {
              setSelectedBatchId(e.target.value);
              setPageSuccess("");
              setPageError("");
            }}
            className="px-3 py-2 text-sm bg-white border border-gray-200 rounded-lg text-gray-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {visibleBatches.length === 0 ? (
              <option value="">No batches available</option>
            ) : (
              visibleBatches.map((batch) => {
                const id = String(batch.id || batch._id);
                return (
                  <option key={id} value={id}>
                    {batch.name}
                  </option>
                );
              })
            )}
          </select>

          {canUpload && selectedBatchId && (
            <button
              type="button"
              onClick={openUploadModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
            >
              <Upload size={15} className="text-indigo-600" />
              Upload Excel Report
            </button>
          )}

          {canEdit && selectedBatchId && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 transition-colors cursor-pointer"
            >
              <Plus size={15} />
              Create Assessment
            </button>
          )}
        </div>
      </div>

      {/* Role notice for read-only manual editing */}
      {selectedBatchId && !canEdit && canUpload && (
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
          <Lock size={14} className="flex-shrink-0" />
          <span>
            Your role has read-only access for manual assessments and scores,
            with permission to upload Excel practice test reports.
          </span>
        </div>
      )}

      {/* Alerts */}
      {pageError && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          <AlertCircle size={16} className="flex-shrink-0" />
          <span>{pageError}</span>
        </div>
      )}
      {pageSuccess && (
        <div className="flex items-center justify-between gap-2.5 px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="flex-shrink-0" />
            <span>{pageSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setPageSuccess("")}
            className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Category Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 pb-3">
        {CATEGORY_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const count =
            tab.id === "all"
              ? assessments.length
              : assessments.filter((a) => a.category === tab.id).length;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                isActive
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                  isActive
                    ? "bg-indigo-500 text-white"
                    : "bg-gray-100 text-gray-500"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Assessments List */}
      {!selectedBatchId ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-gray-500">
          Select or create a batch to manage assessments.
        </div>
      ) : loading ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 flex items-center justify-center">
          <Loader2 className="animate-spin text-indigo-500" size={28} />
        </div>
      ) : filteredAssessments.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center space-y-2">
          <ClipboardList className="mx-auto text-gray-300" size={32} />
          <p className="text-sm font-medium text-gray-700">
            No assessments found in this category
          </p>
          <p className="text-xs text-gray-500">
            Create an assessment manually or upload a fixed-template Excel
            practice test report.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredAssessments.map((item) => {
            const badgeStyle =
              CATEGORY_BADGE_STYLES[item.category] ||
              "bg-gray-100 text-gray-700 border-gray-200";
            return (
              <div
                key={item.id}
                className="bg-white rounded-xl border border-gray-200 p-4 flex flex-col justify-between gap-4 hover:border-indigo-200 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badgeStyle}`}
                    >
                      {ASSESSMENT_CATEGORY_LABELS[item.category] ||
                        item.category}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        item.source === "excel_upload"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-gray-50 text-gray-600 border-gray-200"
                      }`}
                    >
                      {item.source === "excel_upload"
                        ? "Excel Upload"
                        : "Manual"}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 line-clamp-2">
                      {item.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-gray-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar size={12} />
                        {formatDisplayDate(item.date)}
                      </span>
                      {item.milestoneCode && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium text-[11px]">
                          {item.milestoneCode}
                        </span>
                      )}
                      {item.week && (
                        <span className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 font-medium text-[11px]">
                          Week {item.week}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-gray-100 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center bg-gray-50 rounded-lg p-2">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
                        Max Score
                      </p>
                      <p className="text-xs font-semibold text-gray-900">
                        {item.maxScore}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
                        Scored
                      </p>
                      <p className="text-xs font-semibold text-gray-900">
                        {item.entryCount ?? 0}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
                        Avg %
                      </p>
                      <p className="text-xs font-semibold text-indigo-600">
                        {item.averagePercentage !== null &&
                        item.averagePercentage !== undefined
                          ? `${item.averagePercentage}%`
                          : "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openScoreModal(item)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
                    >
                      {canEdit ? <Edit3 size={13} /> : <Eye size={13} />}
                      {canEdit ? "Enter / View Scores" : "View Scores"}
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleDeleteAssessment(item)}
                        aria-label={`Delete ${item.title}`}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Create Assessment Modal ───────────────────────── */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
          <div className="bg-white rounded-xl border border-gray-200 w-full max-w-lg shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <h2 className="text-base font-semibold text-gray-900">
                Create Assessment
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4">
              {/* Quick Presets */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                  Quick Presets
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyPreset("weekly_assessment")}
                    className="px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    Weekly {nextWeeklyNumber} Assessment
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset("weekly_practice")}
                    className="px-2.5 py-1 rounded-md text-xs font-medium bg-sky-50 text-sky-700 hover:bg-sky-100 cursor-pointer"
                  >
                    Weekly Practice Test
                  </button>
                  {MILESTONE_OPTIONS.map((ms) => (
                    <React.Fragment key={ms}>
                      <button
                        type="button"
                        onClick={() => applyPreset("mock_1", ms)}
                        className="px-2 py-1 rounded-md text-[11px] font-medium bg-amber-50 text-amber-700 hover:bg-amber-100 cursor-pointer"
                      >
                        {ms} Mock 1
                      </button>
                      <button
                        type="button"
                        onClick={() => applyPreset("mock_2", ms)}
                        className="px-2 py-1 rounded-md text-[11px] font-medium bg-amber-50 text-amber-700 hover:bg-amber-100 cursor-pointer"
                      >
                        {ms} Mock 2
                      </button>
                      <button
                        type="button"
                        onClick={() => applyPreset("milestone_exam", ms)}
                        className="px-2 py-1 rounded-md text-[11px] font-medium bg-purple-50 text-purple-700 hover:bg-purple-100 cursor-pointer"
                      >
                        {ms} Exam
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {createError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                  {createError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={createForm.title}
                  onChange={(e) =>
                    setCreateForm((p) => ({ ...p, title: e.target.value }))
                  }
                  placeholder="e.g., Weekly 1 Assessment"
                  className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Category
                  </label>
                  <select
                    value={createForm.category}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, category: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {ASSESSMENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {ASSESSMENT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Milestone (Optional)
                  </label>
                  <select
                    value={createForm.milestoneCode}
                    onChange={(e) =>
                      setCreateForm((p) => ({
                        ...p,
                        milestoneCode: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">None</option>
                    {MILESTONE_OPTIONS.map((ms) => (
                      <option key={ms} value={ms}>
                        {ms}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Week (Opt.)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={createForm.week}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, week: e.target.value }))
                    }
                    placeholder="1"
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Max Score
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={createForm.maxScore}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, maxScore: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={createForm.date}
                    onChange={(e) =>
                      setCreateForm((p) => ({ ...p, date: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {creating && <Loader2 size={14} className="animate-spin" />}
                  Create
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Manual Score Entry Modal ──────────────────────── */}
      {scoreModalAssessment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
          <div className="bg-white rounded-xl border border-gray-200 w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
                  <Award size={17} className="text-indigo-600" />
                  {scoreModalAssessment.title}
                </h2>
                <p className="text-xs text-gray-500">
                  Max Score: {scoreModalAssessment.maxScore} &bull; Active
                  associates only ({activeAssociates.length})
                  {!canEdit && " • Read-only"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScoreModalAssessment(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleSaveScores}
              className="flex-1 flex flex-col overflow-hidden"
            >
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {scoreModalError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                    {scoreModalError}
                  </div>
                )}

                {scoreModalLoading ? (
                  <div className="py-10 flex items-center justify-center">
                    <Loader2
                      className="animate-spin text-indigo-500"
                      size={24}
                    />
                  </div>
                ) : activeAssociates.length === 0 ? (
                  <p className="text-sm text-gray-500 text-center py-6">
                    No active associates in this batch.
                  </p>
                ) : (
                  <div className="border border-gray-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50 text-gray-500 uppercase font-semibold border-b border-gray-200">
                        <tr>
                          <th className="px-3 py-2.5">Associate</th>
                          <th className="px-3 py-2.5 w-32">
                            Score (/{scoreModalAssessment.maxScore})
                          </th>
                          <th className="px-3 py-2.5 w-20">%</th>
                          <th className="px-3 py-2.5">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {activeAssociates.map((assoc) => {
                          const row = scoreInputs[assoc.id] || {
                            score: "",
                            remarks: "",
                          };
                          const num = Number(row.score);
                          const pct =
                            row.score !== "" &&
                            Number.isFinite(num) &&
                            scoreModalAssessment.maxScore > 0
                              ? `${Math.round((num / scoreModalAssessment.maxScore) * 1000) / 10}%`
                              : "—";
                          return (
                            <tr key={assoc.id} className="hover:bg-gray-50">
                              <td className="px-3 py-2 font-medium text-gray-900">
                                {assoc.name}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  min="0"
                                  max={scoreModalAssessment.maxScore}
                                  step="0.5"
                                  disabled={!canEdit}
                                  value={row.score}
                                  onChange={(e) =>
                                    handleScoreInputChange(
                                      assoc.id,
                                      "score",
                                      e.target.value
                                    )
                                  }
                                  placeholder="—"
                                  className="w-full px-2 py-1 border border-gray-200 rounded text-xs disabled:bg-gray-50"
                                />
                              </td>
                              <td className="px-3 py-2 text-gray-600 font-medium">
                                {pct}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="text"
                                  disabled={!canEdit}
                                  value={row.remarks}
                                  onChange={(e) =>
                                    handleScoreInputChange(
                                      assoc.id,
                                      "remarks",
                                      e.target.value
                                    )
                                  }
                                  placeholder="Optional remarks"
                                  className="w-full px-2 py-1 border border-gray-200 rounded text-xs disabled:bg-gray-50"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {historicalScores.length > 0 && (
                  <div className="space-y-2 pt-2">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                      Historical Scores (Quit / Failed Associates)
                    </p>
                    <div className="border border-gray-200 rounded-lg overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-gray-50 text-gray-500 border-b border-gray-200">
                          <tr>
                            <th className="px-3 py-2">Associate</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Score</th>
                            <th className="px-3 py-2">%</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {historicalScores.map((s) => (
                            <tr key={s.id} className="bg-gray-50/50 text-gray-500">
                              <td className="px-3 py-2">{s.associateName}</td>
                              <td className="px-3 py-2">{s.associateStatus}</td>
                              <td className="px-3 py-2">
                                {s.score}/{s.maxScore}
                              </td>
                              <td className="px-3 py-2">{s.percentage}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100 bg-gray-50">
                <button
                  type="button"
                  onClick={() => setScoreModalAssessment(null)}
                  className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-200 rounded-lg cursor-pointer"
                >
                  Close
                </button>
                {canEdit && (
                  <button
                    type="submit"
                    disabled={savingScores || scoreModalLoading}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {savingScores && (
                      <Loader2 size={14} className="animate-spin" />
                    )}
                    Save Scores
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Excel / CSV Upload & Preview Modal ────────────── */}
      {isUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4">
          <div className="bg-white rounded-xl border border-gray-200 w-full max-w-4xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet size={18} className="text-indigo-600" />
                <div>
                  <h2 className="text-base font-semibold text-gray-900">
                    Upload Fixed-Template Practice Report
                  </h2>
                  <p className="text-xs text-gray-500">
                    Validates all 8 required headers and previews Active vs
                    Quit/Failed/Unknown rows before commit.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadFixedExcelTemplate(selectedBatch?.name || "Sample Batch")
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                >
                  <Download size={14} />
                  Download Template (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={() => setIsUploadOpen(false)}
                  className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {uploadError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                  {uploadError}
                </div>
              )}

              {/* Assessment Metadata */}
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Assessment Title
                  </label>
                  <input
                    type="text"
                    value={uploadMeta.title}
                    onChange={(e) =>
                      setUploadMeta((p) => ({ ...p, title: e.target.value }))
                    }
                    placeholder="e.g., Weekly Practice Test 3"
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Category
                  </label>
                  <select
                    value={uploadMeta.category}
                    onChange={(e) =>
                      setUploadMeta((p) => ({ ...p, category: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {ASSESSMENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {ASSESSMENT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Milestone (Opt.)
                  </label>
                  <select
                    value={uploadMeta.milestoneCode}
                    onChange={(e) =>
                      setUploadMeta((p) => ({
                        ...p,
                        milestoneCode: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="">None</option>
                    {MILESTONE_OPTIONS.map((ms) => (
                      <option key={ms} value={ms}>
                        {ms}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={uploadMeta.date}
                    onChange={(e) =>
                      setUploadMeta((p) => ({ ...p, date: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* File Picker */}
              <label className="block border-2 border-dashed border-gray-200 hover:border-indigo-300 rounded-xl p-5 text-center cursor-pointer transition-colors bg-gray-50/50">
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileSelected}
                  className="hidden"
                />
                <Upload className="mx-auto text-indigo-500 mb-2" size={22} />
                <p className="text-sm font-medium text-gray-800">
                  {uploadFileName
                    ? `Selected: ${uploadFileName}`
                    : "Click to choose an .xlsx, .xls, or .csv file"}
                </p>
                <p className="text-[11px] text-gray-500 mt-1">
                  Required columns: Name, Branch Name, Batch name, Test
                  Duration, Test Status, Total Marks, Obtained Scores,
                  Percentage
                </p>
              </label>

              {/* Header Errors */}
              {parseResult?.headerErrors?.length > 0 && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 space-y-1">
                  <p className="text-xs font-semibold flex items-center gap-1.5">
                    <AlertCircle size={14} />
                    Header Validation Failed
                  </p>
                  <ul className="list-disc list-inside text-xs space-y-0.5">
                    {parseResult.headerErrors.map((errMsg, idx) => (
                      <li key={idx}>{errMsg}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Summary Counts & Preview Table */}
              {parseResult && parseResult.headerErrors.length === 0 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                      <p className="text-[11px] font-semibold text-emerald-700 uppercase">
                        Valid Active
                      </p>
                      <p className="text-lg font-bold text-emerald-900">
                        {parseResult.validRows.length}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                      <p className="text-[11px] font-semibold text-amber-700 uppercase">
                        Skipped (Quit/Failed/Unknown)
                      </p>
                      <p className="text-lg font-bold text-amber-900">
                        {parseResult.skippedRows.length}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                      <p className="text-[11px] font-semibold text-red-700 uppercase">
                        Row Errors
                      </p>
                      <p className="text-lg font-bold text-red-900">
                        {parseResult.errorRows.length}
                      </p>
                    </div>
                  </div>

                  {previewRows.length > 0 && (
                    <div className="border border-gray-200 rounded-lg overflow-x-auto max-h-64">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-gray-50 text-gray-500 uppercase font-semibold border-b border-gray-200 sticky top-0">
                          <tr>
                            <th className="px-3 py-2">Row</th>
                            <th className="px-3 py-2">Name</th>
                            <th className="px-3 py-2">Batch</th>
                            <th className="px-3 py-2">Score</th>
                            <th className="px-3 py-2">%</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {previewRows.map((row) => {
                            const statusBadge =
                              row.previewStatus === "Active"
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : row.previewStatus === "Error"
                                  ? "bg-red-50 text-red-700 border-red-200"
                                  : row.previewStatus === "Unknown"
                                    ? "bg-gray-100 text-gray-700 border-gray-200"
                                    : "bg-amber-50 text-amber-700 border-amber-200";
                            return (
                              <tr key={`${row.rowNumber}-${row.name}`}>
                                <td className="px-3 py-2 text-gray-500">
                                  #{row.rowNumber}
                                </td>
                                <td className="px-3 py-2 font-medium text-gray-900">
                                  {row.name || "—"}
                                </td>
                                <td className="px-3 py-2 text-gray-600">
                                  <span>{row.reportBatchName || "—"}</span>
                                  {row.batchMismatch && (
                                    <span
                                      title="Report batch name differs from selected batch"
                                      className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] text-amber-600 font-semibold"
                                    >
                                      <AlertTriangle size={11} />
                                      Mismatch
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-gray-700">
                                  {row.previewStatus === "Error"
                                    ? `${row.obtainedScores ?? ""}/${row.totalMarks ?? ""}`
                                    : `${row.score}/${row.maxScore}`}
                                </td>
                                <td className="px-3 py-2 text-gray-700">
                                  {row.percentage !== undefined &&
                                  row.percentage !== ""
                                    ? `${row.percentage}%`
                                    : "—"}
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadge}`}
                                  >
                                    {row.previewStatus}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-gray-500">
                                  {row.errors?.length
                                    ? row.errors.join("; ")
                                    : row.previewStatus === "Active"
                                      ? "Will import"
                                      : `Skipped (${row.previewStatus})`}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between px-5 py-3 border-t border-gray-100 bg-gray-50">
              <span className="text-xs text-gray-500">
                Only <strong>Active</strong> valid rows are committed to
                MongoDB.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsUploadOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCommitImport}
                  disabled={
                    importing ||
                    !parseResult ||
                    parseResult.headerErrors.length > 0 ||
                    parseResult.validRows.length === 0
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {importing && <Loader2 size={14} className="animate-spin" />}
                  Commit Valid Rows (
                  {parseResult?.validRows?.length ?? 0})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AssessmentsPage;
