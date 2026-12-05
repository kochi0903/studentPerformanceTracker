const CATEGORY_LABELS = {
  weekly_practice: 'Weekly Practice',
  weekly_assessment: 'Weekly Assessment',
  milestone_mock: 'Milestone Mock',
  milestone_exam: 'Milestone Exam',
};

function sanitizeFormulaCell(value) {
  if (value == null) return '';
  const str = String(value);
  // Neutralize CSV formula injection for untrusted strings while keeping negative numbers intact
  if (
    typeof value === 'string' &&
    /^[=+\-@\t\r]/.test(str) &&
    !/^-\d+(\.\d+)?$/.test(str)
  ) {
    return `'${str}`;
  }
  return str;
}

const escapeCell = (value) => {
  const safe = sanitizeFormulaCell(value);
  return `"${safe.replace(/"/g, '""')}"`;
};

function formatDateCell(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString().slice(0, 10);
}

/**
 * Build an RFC-4180 CSV string for an individual associate summary.
 * Supports both thresholdMet: true and thresholdMet: false states.
 */
export function buildAssociateSummaryCsv(summary) {
  if (!summary || typeof summary !== 'object') {
    return '';
  }

  const associate = summary.associate || {};
  const attendance = summary.attendance || {};
  const comparison = summary.batchComparison || null;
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

  const lines = [];

  lines.push(['Section', 'Field', 'Value']);
  lines.push(['Associate', 'Name', associate.name || '']);
  lines.push(['Associate', 'Email', associate.email || '']);
  lines.push(['Associate', 'Associate Code', associate.associateCode || '']);
  lines.push(['Associate', 'Status', associate.status || 'Active']);
  lines.push(['Associate', 'Batch ID', associate.batchId || '']);

  lines.push([
    'Threshold',
    'Threshold Met',
    summary.thresholdMet ? 'Yes' : 'No (Insufficient Data)',
  ]);
  lines.push(['Threshold', 'Tests Taken', summary.testsTaken ?? 0]);
  lines.push(['Threshold', 'Required Tests', summary.requiredTests ?? 2]);
  lines.push(['Threshold', 'Remaining Tests', summary.remainingTests ?? 0]);

  if (summary.thresholdMet && comparison) {
    lines.push([
      'Batch Comparison',
      'Associate Avg (%)',
      comparison.associateAvgPercentage ?? 0,
    ]);
    lines.push([
      'Batch Comparison',
      'Batch Avg (%)',
      comparison.batchAvgPercentage ?? 0,
    ]);
    lines.push([
      'Batch Comparison',
      'Delta From Batch (%)',
      comparison.deltaFromBatch ?? 0,
    ]);
    lines.push([
      'Batch Comparison',
      'Rank',
      comparison.rank != null
        ? `#${comparison.rank} / ${comparison.activeRankedCount ?? 0}`
        : 'N/A (Inactive)',
    ]);
    lines.push([
      'Batch Comparison',
      'Percentile',
      comparison.percentile != null ? `${comparison.percentile}%` : 'N/A',
    ]);
    lines.push([
      'Batch Comparison',
      'Active Associates',
      comparison.activeCount ?? 0,
    ]);
  }

  lines.push(['Attendance', 'Present', attendance.present ?? 0]);
  lines.push(['Attendance', 'Late', attendance.late ?? 0]);
  lines.push(['Attendance', 'Absent', attendance.absent ?? 0]);
  lines.push(['Attendance', 'Total Sessions', attendance.totalSessions ?? 0]);
  lines.push([
    'Attendance',
    'Attendance Rate (%)',
    attendance.attendanceRate ?? 0,
  ]);
  lines.push([
    'Attendance',
    'Batch Attendance Rate (%)',
    attendance.batchAttendanceRate ?? 0,
  ]);

  if (categoryBreakdown.length > 0) {
    lines.push([]);
    lines.push([
      'Category Breakdown',
      'Tests Count',
      'Associate Avg (%)',
      'Batch Avg (%)',
      'Delta (%)',
    ]);
    for (const item of categoryBreakdown) {
      lines.push([
        CATEGORY_LABELS[item.category] || item.category,
        item.count ?? 0,
        item.associateAvg != null ? item.associateAvg : 'N/A',
        item.batchAvg != null ? item.batchAvg : 'N/A',
        item.deltaFromBatch != null ? item.deltaFromBatch : 'N/A',
      ]);
    }
  }

  if (progression.length > 0) {
    lines.push([]);
    lines.push([
      'Assessment Progression',
      'Date',
      'Title',
      'Category',
      'Milestone',
      'Week',
      'Score',
      'Max Score',
      'Associate (%)',
      'Batch Avg (%)',
      'Delta (%)',
    ]);
    for (const row of progression) {
      lines.push([
        'Assessment',
        formatDateCell(row.date),
        row.title || '',
        CATEGORY_LABELS[row.category] || row.category || '',
        row.milestoneCode || '',
        row.week ?? '',
        row.score ?? 0,
        row.maxScore ?? 0,
        row.percentage ?? 0,
        row.batchAvg != null ? row.batchAvg : 'N/A',
        row.deltaFromBatch != null ? row.deltaFromBatch : 'N/A',
      ]);
    }
  }

  if (weeklyRatings.length > 0) {
    lines.push([]);
    lines.push([
      'Weekly Ratings',
      'Week',
      'Rating',
      'Star Flag',
      'Attended',
      'Completed',
      'Notes',
    ]);
    for (const entry of weeklyRatings) {
      lines.push([
        'Weekly Rating',
        entry.week ?? '',
        entry.rating || '',
        entry.starFlag ? 'Yes' : 'No',
        entry.attended ? 'Yes' : 'No',
        entry.completed ? 'Yes' : 'No',
        entry.notes || '',
      ]);
    }
  }

  if (strengths.length > 0 || focusAreas.length > 0) {
    lines.push([]);
    lines.push(['Insights', 'Type', 'Detail']);
    for (const item of strengths) {
      lines.push(['Insight', 'Strength', item]);
    }
    for (const item of focusAreas) {
      lines.push(['Insight', 'Focus Area', item]);
    }
  }

  return lines.map((line) => line.map(escapeCell).join(',')).join('\n');
}

/**
 * Build and download the associate summary CSV in browser environments.
 * Returns the generated CSV string.
 */
export function exportAssociateSummaryCsv(summary, fileName) {
  const csvContent = buildAssociateSummaryCsv(summary);
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined'
  ) {
    return csvContent;
  }

  const safeName = (summary?.associate?.name || 'associate')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const resolvedName = (fileName || `${safeName || 'associate'}-summary`).replace(
    /\.csv$/i,
    ''
  );

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${resolvedName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return csvContent;
}
