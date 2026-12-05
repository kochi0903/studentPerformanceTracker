import {
  AlertTriangle,
  Award,
  BarChart3,
  CalendarCheck2,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Printer,
  Sparkles,
  Star,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { exportAssociateSummaryCsv } from "../../utils/summaryExport";

const CATEGORY_LABELS = {
  weekly_practice: "Weekly Practice",
  weekly_assessment: "Weekly Assessment",
  milestone_mock: "Milestone Mock",
  milestone_exam: "Milestone Exam",
};

const STATUS_BADGE_STYLES = {
  Active: "bg-emerald-100 text-emerald-700 border-emerald-200",
  Quit: "bg-amber-100 text-amber-800 border-amber-200",
  Failed: "bg-red-100 text-red-700 border-red-200",
};

const RATING_BADGE_STYLES = {
  Outstanding: "bg-emerald-100 text-emerald-700",
  Good: "bg-blue-100 text-blue-700",
  Average: "bg-amber-100 text-amber-700",
  "Need Support": "bg-red-100 text-red-700",
};

function formatSignedPct(value) {
  if (value == null || !Number.isFinite(Number(value))) return "N/A";
  const num = Number(value);
  return `${num > 0 ? "+" : ""}${num}%`;
}

function formatDateShort(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

const AssociateSummaryView = ({
  summary,
  loading = false,
  error = null,
  compact = false,
  onOpenFullReport,
  onPrint,
  onRetry,
}) => {
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-gray-500">
        <Loader2 className="animate-spin text-indigo-500 mb-3" size={26} />
        <p className="text-xs font-medium">Loading batch-relative summary...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs space-y-2">
        <p className="font-semibold">Unable to load associate summary</p>
        <p>{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-red-700 font-medium hover:bg-red-100 transition-colors cursor-pointer"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="p-6 text-center text-xs text-gray-400">
        No summary data available.
      </div>
    );
  }

  const associate = summary.associate || {};
  const associateStatus = associate.status || "Active";
  const isInactive = associateStatus !== "Active";
  const comparison = summary.batchComparison || {};
  const attendance = summary.attendance || {
    present: 0,
    late: 0,
    absent: 0,
    totalSessions: 0,
    attendanceRate: 0,
    batchAttendanceRate: 0,
  };
  const categoryBreakdown = Array.isArray(summary.categoryBreakdown)
    ? summary.categoryBreakdown
    : [];
  const progression = Array.isArray(summary.progression)
    ? summary.progression
    : [];
  const weeklyRatings = Array.isArray(summary.weeklyRatings)
    ? summary.weeklyRatings
    : [];
  const strengths = Array.isArray(summary.strengths) ? summary.strengths : [];
  const focusAreas = Array.isArray(summary.focusAreas)
    ? summary.focusAreas
    : [];

  const requiredTests = Math.max(1, Number(summary.requiredTests ?? 2));
  const testsTaken = Number(summary.testsTaken ?? 0);
  const remainingTests = Math.max(
    0,
    Number(summary.remainingTests ?? requiredTests - testsTaken)
  );
  const progressPct = Math.min(
    100,
    Math.round((testsTaken / requiredTests) * 100)
  );

  const chartData = progression.map((item, idx) => ({
    ...item,
    shortLabel:
      item.milestoneCode ||
      (item.week ? `Wk ${item.week}` : item.title?.slice(0, 12) || `#${idx + 1}`),
  }));

  const deltaValue = Number(comparison.deltaFromBatch ?? 0);
  const totalAttendance = Number(attendance.totalSessions ?? 0);
  const presentPct =
    totalAttendance > 0
      ? Math.round((attendance.present / totalAttendance) * 100)
      : 0;
  const latePct =
    totalAttendance > 0
      ? Math.round((attendance.late / totalAttendance) * 100)
      : 0;
  const absentPct =
    totalAttendance > 0
      ? Math.round((attendance.absent / totalAttendance) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
              STATUS_BADGE_STYLES[associateStatus] || STATUS_BADGE_STYLES.Active
            }`}
          >
            {associateStatus}
          </span>
          <span className="text-xs text-gray-500">
            {testsTaken} test{testsTaken === 1 ? "" : "s"} recorded
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportAssociateSummaryCsv(summary)}
            className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download size={13} /> Export CSV
          </button>

          {onOpenFullReport ? (
            <button
              type="button"
              onClick={onOpenFullReport}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ExternalLink size={13} /> Print / Full Report
            </button>
          ) : (
            <button
              type="button"
              onClick={() => (onPrint ? onPrint() : window.print())}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer size={13} /> Print Report
            </button>
          )}
        </div>
      </div>

      {/* Inactive Lifecycle Banner */}
      {isInactive && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
          <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              Lifecycle Status: {associateStatus}
              {associate.statusMilestone ? ` (${associate.statusMilestone})` : ""}
            </p>
            <p className="text-amber-800 leading-relaxed">
              Historical performance is preserved below. Batch averages, ranks,
              and percentiles are computed strictly among{" "}
              <strong>Active</strong> peers.
            </p>
            {associate.statusReason && (
              <p className="text-amber-700 italic">
                Reason: {associate.statusReason}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Threshold Gate: Insufficient Data vs Unlocked KPIs */}
      {!summary.thresholdMet ? (
        <div className="p-5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
              <Target size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900">
                Insufficient Data
              </h3>
              <p className="text-xs text-gray-700 mt-1">
                <span className="font-semibold">
                  {testsTaken} / {requiredTests} tests completed
                </span>{" "}
                — needs{" "}
                <span className="font-semibold text-indigo-700">
                  {remainingTests} more test{remainingTests === 1 ? "" : "s"}
                </span>{" "}
                to unlock batch-relative ranking.
              </p>
            </div>
          </div>

          <div className="w-full h-2 rounded-full bg-indigo-100 overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <p className="text-[11px] text-gray-500">
            Weekly practice tests, weekly assessments, milestone mocks, and
            milestone exams all count toward the minimum threshold. Attendance
            and live weekly ratings remain visible below.
          </p>
        </div>
      ) : (
        <>
          {/* Batch-Relative KPI Grid */}
          <div
            className={`grid gap-3 ${
              compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5"
            }`}
          >
            <div className="p-3.5 rounded-xl bg-white border border-gray-200">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Associate Avg
              </p>
              <p className="text-xl font-bold text-gray-900 mt-1">
                {comparison.associateAvgPercentage ?? 0}%
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Across {testsTaken} test{testsTaken === 1 ? "" : "s"}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-gray-200">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Batch Avg
              </p>
              <p className="text-xl font-bold text-gray-900 mt-1">
                {comparison.batchAvgPercentage ?? 0}%
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {comparison.activeRankedCount ?? 0} Active ranked peers
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-gray-200">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Delta vs Batch
              </p>
              <p
                className={`text-xl font-bold mt-1 flex items-center gap-1 ${
                  deltaValue >= 0 ? "text-emerald-600" : "text-rose-600"
                }`}
              >
                {deltaValue >= 0 ? (
                  <TrendingUp size={16} />
                ) : (
                  <TrendingDown size={16} />
                )}
                {formatSignedPct(deltaValue)}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Relative to Active peers
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-white border border-gray-200">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Batch Rank
              </p>
              <p className="text-xl font-bold text-indigo-600 mt-1">
                {comparison.rank != null
                  ? `#${comparison.rank} / ${comparison.activeRankedCount ?? 0}`
                  : "N/A (Inactive)"}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {comparison.activeCount ?? 0} total Active
              </p>
            </div>

            <div
              className={`p-3.5 rounded-xl bg-white border border-gray-200 ${
                compact ? "col-span-2" : ""
              }`}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                Percentile
              </p>
              <p className="text-xl font-bold text-gray-900 mt-1 flex items-center gap-1.5">
                <Award size={16} className="text-amber-500" />
                {comparison.percentile != null
                  ? `${comparison.percentile}th`
                  : "N/A"}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Batch standing
              </p>
            </div>
          </div>

          {/* Progression Chart */}
          <section className="p-4 rounded-xl bg-white border border-gray-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 size={15} className="text-indigo-500" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-700">
                  Score Progression (Associate % vs Batch Avg %)
                </h3>
              </div>
              <span className="text-[11px] text-gray-400">
                {progression.length} assessment
                {progression.length === 1 ? "" : "s"}
              </span>
            </div>

            {chartData.length > 0 ? (
              <div style={{ width: "100%", height: compact ? 210 : 270 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fontSize: 11, fill: "#64748b" }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: "#64748b" }}
                      unit="%"
                    />
                    <Tooltip
                      formatter={(value, name) => [
                        value != null ? `${value}%` : "N/A",
                        name,
                      ]}
                      labelFormatter={(_, payload) =>
                        payload?.[0]?.payload?.title || ""
                      }
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line
                      type="monotone"
                      dataKey="percentage"
                      name="Associate %"
                      stroke="#4f46e5"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="batchAvg"
                      name="Batch Avg %"
                      stroke="#94a3b8"
                      strokeWidth={2}
                      strokeDasharray="5 5"
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-xs text-gray-400 py-4 text-center">
                No chronological assessment entries recorded yet.
              </p>
            )}

            {!compact && progression.length > 0 && (
              <div className="overflow-x-auto pt-2 border-t border-gray-100">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-wider text-gray-400 border-b border-gray-100">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Assessment</th>
                      <th className="py-2 pr-3">Category</th>
                      <th className="py-2 pr-3 text-right">Score</th>
                      <th className="py-2 pr-3 text-right">Associate %</th>
                      <th className="py-2 pr-3 text-right">Batch Avg %</th>
                      <th className="py-2 text-right">Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {progression.map((row) => (
                      <tr key={row.assessmentId}>
                        <td className="py-2 pr-3 text-gray-500 whitespace-nowrap">
                          {formatDateShort(row.date)}
                        </td>
                        <td className="py-2 pr-3 font-medium text-gray-800">
                          {row.title}
                        </td>
                        <td className="py-2 pr-3 text-gray-500">
                          {CATEGORY_LABELS[row.category] || row.category}
                        </td>
                        <td className="py-2 pr-3 text-right text-gray-700">
                          {row.score} / {row.maxScore}
                        </td>
                        <td className="py-2 pr-3 text-right font-semibold text-indigo-700">
                          {row.percentage}%
                        </td>
                        <td className="py-2 pr-3 text-right text-gray-500">
                          {row.batchAvg != null ? `${row.batchAvg}%` : "N/A"}
                        </td>
                        <td
                          className={`py-2 text-right font-semibold ${
                            (row.deltaFromBatch ?? 0) >= 0
                              ? "text-emerald-600"
                              : "text-rose-600"
                          }`}
                        >
                          {formatSignedPct(row.deltaFromBatch)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Category Breakdown */}
          <section className="p-4 rounded-xl bg-white border border-gray-200 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-700">
              Category Breakdown
            </h3>
            <div
              className={`grid gap-2.5 ${
                compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
              }`}
            >
              {categoryBreakdown.map((cat) => (
                <div
                  key={cat.category}
                  className="p-3 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-xs font-semibold text-gray-800">
                      {CATEGORY_LABELS[cat.category] || cat.category}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      {cat.count} test{cat.count === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-bold text-gray-900">
                      {cat.associateAvg != null ? `${cat.associateAvg}%` : "—"}
                      <span className="font-normal text-gray-400">
                        {" "}
                        / {cat.batchAvg != null ? `${cat.batchAvg}%` : "—"}
                      </span>
                    </p>
                    <p
                      className={`text-[11px] font-semibold ${
                        cat.deltaFromBatch == null
                          ? "text-gray-400"
                          : cat.deltaFromBatch >= 0
                            ? "text-emerald-600"
                            : "text-rose-600"
                      }`}
                    >
                      {cat.deltaFromBatch != null
                        ? formatSignedPct(cat.deltaFromBatch)
                        : "No batch data"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Strengths & Focus Areas */}
          <div
            className={`grid gap-3 ${
              compact ? "grid-cols-1" : "grid-cols-1 md:grid-cols-2"
            }`}
          >
            <section className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2.5">
              <div className="flex items-center gap-2 text-emerald-800">
                <CheckCircle2 size={15} />
                <h3 className="text-xs font-semibold uppercase tracking-wider">
                  Strengths
                </h3>
              </div>
              {strengths.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-emerald-900">
                  {strengths.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="text-emerald-600 font-bold">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-emerald-700/80">
                  No standout category or attendance strengths flagged yet.
                </p>
              )}
            </section>

            <section className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2.5">
              <div className="flex items-center gap-2 text-amber-800">
                <Sparkles size={15} />
                <h3 className="text-xs font-semibold uppercase tracking-wider">
                  Focus Areas
                </h3>
              </div>
              {focusAreas.length > 0 ? (
                <ul className="space-y-1.5 text-xs text-amber-900">
                  {focusAreas.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="text-amber-600 font-bold">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-amber-800/80">
                  No immediate focus areas flagged — keep up the steady pace.
                </p>
              )}
            </section>
          </div>
        </>
      )}

      {/* Attendance Breakdown (Always Rendered) */}
      <section className="p-4 rounded-xl bg-white border border-gray-200 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarCheck2 size={15} className="text-indigo-500" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-700">
              Attendance Breakdown (3-Marker)
            </h3>
          </div>
          <span className="text-xs font-semibold text-gray-700">
            {attendance.attendanceRate}%{" "}
            <span className="font-normal text-gray-400">
              (Batch Avg {attendance.batchAttendanceRate}%)
            </span>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-100 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
              Present
            </p>
            <p className="text-lg font-bold text-emerald-800 mt-0.5">
              {attendance.present}
            </p>
            <p className="text-[11px] text-emerald-600">{presentPct}%</p>
          </div>
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-100 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-700">
              Late
            </p>
            <p className="text-lg font-bold text-amber-800 mt-0.5">
              {attendance.late}
            </p>
            <p className="text-[11px] text-amber-600">{latePct}%</p>
          </div>
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-100 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-700">
              Absent
            </p>
            <p className="text-lg font-bold text-rose-800 mt-0.5">
              {attendance.absent}
            </p>
            <p className="text-[11px] text-rose-600">{absentPct}%</p>
          </div>
        </div>
        <p className="text-[11px] text-gray-400">
          Total recorded sessions: {totalAttendance}
        </p>
      </section>

      {/* Live Weekly Ratings History (Always Rendered) */}
      <section className="p-4 rounded-xl bg-white border border-gray-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-700">
            Live Weekly Ratings History
          </h3>
          <span className="text-[11px] text-gray-400">
            {weeklyRatings.length} entr{weeklyRatings.length === 1 ? "y" : "ies"}
          </span>
        </div>

        {weeklyRatings.length > 0 ? (
          <div className="space-y-2">
            {[...weeklyRatings].reverse().map((entry, idx) => (
              <div
                key={entry._id || `${entry.week}-${idx}`}
                className="p-3 rounded-lg bg-gray-50 border border-gray-100 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-gray-700">
                      Week {entry.week}
                    </span>
                    {entry.starFlag && (
                      <Star
                        size={12}
                        className="text-amber-500 fill-amber-400"
                      />
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      RATING_BADGE_STYLES[entry.rating] ||
                      "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {entry.rating}
                  </span>
                </div>
                {entry.notes && (
                  <p className="text-xs text-gray-600 leading-relaxed">
                    "{entry.notes}"
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-gray-400 text-center py-3">
            No live weekly ratings recorded yet.
          </p>
        )}
      </section>
    </div>
  );
};

export default AssociateSummaryView;
