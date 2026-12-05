import { ASSESSMENT_CATEGORIES } from '../models/Assessment.js';

const CATEGORY_LABELS = {
  weekly_practice: 'Weekly Practice',
  weekly_assessment: 'Weekly Assessment',
  milestone_mock: 'Milestone Mock',
  milestone_exam: 'Milestone Exam',
};

function round1(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function mean(values) {
  if (!values || values.length === 0) return 0;
  const total = values.reduce((acc, v) => acc + v, 0);
  return total / values.length;
}

function resolveEntryPercentage(entry, assessment) {
  if (entry?.percentage !== undefined && entry?.percentage !== null && Number.isFinite(Number(entry.percentage))) {
    return Number(entry.percentage);
  }
  const score = Number(entry?.score ?? 0);
  const maxScore = Number(entry?.maxScore ?? assessment?.maxScore ?? 0);
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) {
    return 0;
  }
  return (score / maxScore) * 100;
}

function resolveRequiredTests(batch, settings) {
  const raw = batch?.minTestsForSummary ?? settings?.minTestsForSummary ?? 2;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 2;
  return Math.max(1, Math.floor(parsed));
}

function computeAttendanceMetrics(targetId, activeIdSet, attendanceRecords = []) {
  let present = 0;
  let late = 0;
  let absent = 0;

  let activePresent = 0;
  let activeLate = 0;
  let activeTotal = 0;

  for (const sheet of attendanceRecords) {
    for (const record of sheet.records || []) {
      const recId = String(record.associateId);
      const status = record.status;

      if (recId === targetId) {
        if (status === 'Present') present += 1;
        else if (status === 'Late') late += 1;
        else if (status === 'Absent') absent += 1;
      }

      if (activeIdSet.has(recId)) {
        if (status === 'Present') {
          activePresent += 1;
          activeTotal += 1;
        } else if (status === 'Late') {
          activeLate += 1;
          activeTotal += 1;
        } else if (status === 'Absent') {
          activeTotal += 1;
        }
      }
    }
  }

  const totalSessions = present + late + absent;
  const attendanceRate = totalSessions > 0 ? round1(((present + late) / totalSessions) * 100) : 0;
  const batchAttendanceRate =
    activeTotal > 0 ? round1(((activePresent + activeLate) / activeTotal) * 100) : 0;

  return {
    present,
    late,
    absent,
    totalSessions,
    attendanceRate,
    batchAttendanceRate,
  };
}

function formatWeeklyRatings(targetId, weeklyEntries = []) {
  return weeklyEntries
    .filter((entry) => String(entry.associateId) === targetId)
    .map((entry) => ({
      _id: entry._id ? String(entry._id) : undefined,
      week: Number(entry.week),
      rating: entry.rating,
      notes: entry.notes || '',
      starFlag: Boolean(entry.starFlag),
      attended: entry.attended !== undefined ? Boolean(entry.attended) : true,
      completed: Boolean(entry.completed),
      createdAt: entry.createdAt || null,
    }))
    .sort((a, b) => {
      if (a.week !== b.week) return a.week - b.week;
      return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
    });
}

function buildStrengthsAndFocusAreas({ categoryBreakdown, attendance, progression }) {
  const strengths = [];
  const focusAreas = [];

  for (const cat of categoryBreakdown) {
    if (cat.associateAvg === null || cat.batchAvg === null) continue;
    const label = CATEGORY_LABELS[cat.category] || cat.category;
    if (cat.associateAvg >= cat.batchAvg + 5) {
      strengths.push(
        `Strong ${label} (${cat.associateAvg}% vs ${cat.batchAvg}% batch avg)`
      );
    } else if (cat.associateAvg <= cat.batchAvg - 5) {
      focusAreas.push(
        `${label} below batch average (${cat.associateAvg}% vs ${cat.batchAvg}% batch avg)`
      );
    }
  }

  if (attendance.totalSessions > 0) {
    if (
      attendance.attendanceRate >= 90 ||
      (attendance.batchAttendanceRate > 0 &&
        attendance.attendanceRate >= attendance.batchAttendanceRate + 5)
    ) {
      strengths.push(
        `Consistent attendance (${attendance.attendanceRate}% vs ${attendance.batchAttendanceRate}% batch avg)`
      );
    } else if (attendance.attendanceRate < 75) {
      focusAreas.push(
        `Low attendance rate (${attendance.attendanceRate}% — below 75% target)`
      );
    }
  }

  if (progression.length >= 2) {
    const latest = progression[progression.length - 1].percentage;
    const earlierAvg = mean(progression.slice(0, -1).map((p) => p.percentage));
    const trendDelta = round1(latest - earlierAvg);
    if (trendDelta >= 5) {
      strengths.push(
        `Improving score trend (+${trendDelta}% on latest assessment vs earlier average)`
      );
    } else if (trendDelta <= -5) {
      focusAreas.push(
        `Declining score trend (${trendDelta}% on latest assessment vs earlier average)`
      );
    }
  }

  return { strengths, focusAreas };
}

export function computeAssociateSummary({
  associate,
  batch = null,
  settings = null,
  activeAssociates = [],
  assessments = [],
  scoreEntries = [],
  attendanceRecords = [],
  weeklyEntries = [],
}) {
  if (!associate || !associate._id) {
    throw new Error('associate with _id is required');
  }

  const targetId = String(associate._id);
  const associateStatus = associate.status || 'Active';
  const requiredTests = resolveRequiredTests(batch, settings);

  const activeIdSet = new Set(
    (activeAssociates || [])
      .filter((a) => (a.status || 'Active') === 'Active')
      .map((a) => String(a._id))
  );

  const assessmentMap = new Map();
  for (const assessment of assessments || []) {
    assessmentMap.set(String(assessment._id), assessment);
  }

  const entriesByAssociate = new Map();
  const entriesByAssessment = new Map();

  for (const entry of scoreEntries || []) {
    const assocId = String(entry.associateId);
    const assessId = String(entry.assessmentId);
    const assessment = assessmentMap.get(assessId);
    const category = assessment?.category ?? entry.category;

    if (assessmentMap.size > 0) {
      if (!assessment || !ASSESSMENT_CATEGORIES.includes(assessment.category)) {
        continue;
      }
    } else if (category && !ASSESSMENT_CATEGORIES.includes(category)) {
      continue;
    }

    const percentage = resolveEntryPercentage(entry, assessment);
    const normalizedEntry = {
      entry,
      assessment,
      category,
      assessmentId: assessId,
      associateId: assocId,
      percentage,
    };

    if (!entriesByAssociate.has(assocId)) {
      entriesByAssociate.set(assocId, []);
    }
    entriesByAssociate.get(assocId).push(normalizedEntry);

    if (!entriesByAssessment.has(assessId)) {
      entriesByAssessment.set(assessId, []);
    }
    entriesByAssessment.get(assessId).push(normalizedEntry);
  }

  const targetEntries = entriesByAssociate.get(targetId) || [];
  const testsTaken = targetEntries.length;
  const thresholdMet = testsTaken >= requiredTests;
  const remainingTests = Math.max(0, requiredTests - testsTaken);

  const attendance = computeAttendanceMetrics(targetId, activeIdSet, attendanceRecords);
  const weeklyRatings = formatWeeklyRatings(targetId, weeklyEntries);

  const associateInfo = {
    _id: targetId,
    batchId: String(associate.batchId ?? batch?._id ?? ''),
    name: associate.name || '',
    email: associate.email || '',
    associateCode: associate.associateCode || '',
    status: associateStatus,
    statusUpdatedAt: associate.statusUpdatedAt || null,
    statusReason: associate.statusReason || '',
    statusMilestone: associate.statusMilestone || null,
  };

  if (!thresholdMet) {
    return {
      associate: associateInfo,
      thresholdMet: false,
      testsTaken,
      requiredTests,
      remainingTests,
      batchComparison: null,
      categoryBreakdown: [],
      progression: [],
      attendance,
      weeklyRatings,
      strengths: [],
      focusAreas: [],
    };
  }

  const rankedPeers = [];
  for (const activeId of activeIdSet) {
    const peerEntries = entriesByAssociate.get(activeId) || [];
    if (peerEntries.length === 0) continue;
    rankedPeers.push({
      associateId: activeId,
      avgPercentage: round1(mean(peerEntries.map((e) => e.percentage))),
    });
  }

  rankedPeers.sort((a, b) => b.avgPercentage - a.avgPercentage);

  const peerRankMap = new Map();
  let currentRank = 1;
  for (let i = 0; i < rankedPeers.length; i += 1) {
    if (i > 0 && rankedPeers[i].avgPercentage < rankedPeers[i - 1].avgPercentage) {
      currentRank = i + 1;
    }
    peerRankMap.set(rankedPeers[i].associateId, currentRank);
  }

  const activeCount = activeIdSet.size;
  const activeRankedCount = rankedPeers.length;
  const batchAvgPercentage =
    activeRankedCount > 0 ? round1(mean(rankedPeers.map((p) => p.avgPercentage))) : 0;

  const associateAvgPercentage = round1(mean(targetEntries.map((e) => e.percentage)));
  const deltaFromBatch = round1(associateAvgPercentage - batchAvgPercentage);

  let rank = null;
  let percentile = null;
  if (associateStatus === 'Active' && peerRankMap.has(targetId)) {
    rank = peerRankMap.get(targetId);
    percentile =
      activeRankedCount <= 1
        ? 100
        : round1(((activeRankedCount - rank) / (activeRankedCount - 1)) * 100);
  }

  const batchComparison = {
    associateAvgPercentage,
    batchAvgPercentage,
    deltaFromBatch,
    rank,
    percentile,
    activeCount,
    activeRankedCount,
  };

  const categoryBreakdown = ASSESSMENT_CATEGORIES.map((category) => {
    const targetCatValues = targetEntries
      .filter((e) => e.category === category)
      .map((e) => e.percentage);

    const activeCatValues = [];
    for (const activeId of activeIdSet) {
      const peerEntries = entriesByAssociate.get(activeId) || [];
      for (const item of peerEntries) {
        if (item.category === category) {
          activeCatValues.push(item.percentage);
        }
      }
    }

    const associateAvg = targetCatValues.length > 0 ? round1(mean(targetCatValues)) : null;
    const batchAvg = activeCatValues.length > 0 ? round1(mean(activeCatValues)) : null;
    const catDelta =
      associateAvg !== null && batchAvg !== null ? round1(associateAvg - batchAvg) : null;

    return {
      category,
      count: targetCatValues.length,
      associateAvg,
      batchAvg,
      deltaFromBatch: catDelta,
    };
  });

  const sortedAssessments = [...(assessments || [])].sort((a, b) => {
    const da = new Date(a.date || a.createdAt || 0).getTime();
    const db = new Date(b.date || b.createdAt || 0).getTime();
    if (da !== db) return da - db;
    return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
  });

  const progression = [];
  for (const assessment of sortedAssessments) {
    const assessId = String(assessment._id);
    const allForAssessment = entriesByAssessment.get(assessId) || [];
    const targetItem = allForAssessment.find((item) => item.associateId === targetId);
    if (!targetItem) continue;

    const activeValues = allForAssessment
      .filter((item) => activeIdSet.has(item.associateId))
      .map((item) => item.percentage);

    const batchAvg = activeValues.length > 0 ? round1(mean(activeValues)) : null;
    const pct = round1(targetItem.percentage);

    progression.push({
      assessmentId: assessId,
      title: assessment.title || '',
      category: assessment.category,
      milestoneCode: assessment.milestoneCode || null,
      week: assessment.week ?? null,
      date: assessment.date || assessment.createdAt || null,
      score: Number(targetItem.entry.score),
      maxScore: Number(targetItem.entry.maxScore ?? assessment.maxScore),
      percentage: pct,
      batchAvg,
      deltaFromBatch: batchAvg !== null ? round1(pct - batchAvg) : null,
    });
  }

  const { strengths, focusAreas } = buildStrengthsAndFocusAreas({
    categoryBreakdown,
    attendance,
    progression,
  });

  return {
    associate: associateInfo,
    thresholdMet: true,
    testsTaken,
    requiredTests,
    remainingTests: 0,
    batchComparison,
    categoryBreakdown,
    progression,
    attendance,
    weeklyRatings,
    strengths,
    focusAreas,
  };
}

export default computeAssociateSummary;
