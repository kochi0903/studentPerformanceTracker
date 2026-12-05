import * as XLSX from 'xlsx';

export const REQUIRED_EXCEL_HEADERS = [
  'Name',
  'Branch Name',
  'Batch name',
  'Test Duration',
  'Test Status',
  'Total Marks',
  'Obtained Scores',
  'Percentage',
];

function normalizeHeader(value) {
  return String(value ?? '').trim().toLowerCase();
}

function normalizeString(value) {
  return String(value ?? '').trim();
}

function parseNumericField(rawValue) {
  if (rawValue === undefined || rawValue === null) return NaN;
  if (typeof rawValue === 'number') return rawValue;
  const cleaned = String(rawValue).trim();
  if (!cleaned) return NaN;
  return Number(cleaned);
}

function parsePercentageField(rawValue, obtainedScores, totalMarks) {
  const cleaned = String(rawValue ?? '').replace(/%/g, '').trim();
  if (!cleaned) {
    if (Number.isFinite(totalMarks) && totalMarks > 0 && Number.isFinite(obtainedScores)) {
      return { value: Math.round((obtainedScores / totalMarks) * 1000) / 10, error: null };
    }
    return { value: NaN, error: 'Percentage is required when Total Marks is invalid' };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return { value: NaN, error: `Percentage "${rawValue}" must be between 0 and 100` };
  }
  return { value: Math.round(parsed * 10) / 10, error: null };
}

function buildAssociateIndex(associates = []) {
  const byCode = new Map();
  const byEmail = new Map();
  const byName = new Map();

  for (const assoc of Array.isArray(associates) ? associates : []) {
    if (!assoc) continue;
    if (assoc.associateCode) {
      byCode.set(normalizeHeader(assoc.associateCode), assoc);
    }
    if (assoc.email) {
      byEmail.set(normalizeHeader(assoc.email), assoc);
    }
    if (assoc.name) {
      byName.set(normalizeHeader(assoc.name), assoc);
    }
  }

  return { byCode, byEmail, byName };
}

/**
 * Parse an Excel (.xlsx/.xls) or CSV ArrayBuffer against the strict 8-column schema
 * and match rows against batch associates.
 */
export function parseExcelFile(arrayBuffer, associates = [], targetBatchName = '') {
  if (!arrayBuffer) {
    return {
      validRows: [],
      skippedRows: [],
      errorRows: [],
      headerErrors: ['No file data provided'],
    };
  }

  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  const firstSheetName = workbook?.SheetNames?.[0];
  if (!firstSheetName) {
    return {
      validRows: [],
      skippedRows: [],
      errorRows: [],
      headerErrors: ['Workbook contains no sheets'],
    };
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return {
      validRows: [],
      skippedRows: [],
      errorRows: [],
      headerErrors: ['Sheet is empty — expected the 8 required column headers in row 1'],
    };
  }

  const headerRow = rawRows[0] || [];
  const headerIndexMap = new Map();
  headerRow.forEach((cell, idx) => {
    const key = normalizeHeader(cell);
    if (key && !headerIndexMap.has(key)) {
      headerIndexMap.set(key, idx);
    }
  });

  const headerErrors = [];
  const requiredColumnIndices = {};
  for (const requiredHeader of REQUIRED_EXCEL_HEADERS) {
    const normalized = normalizeHeader(requiredHeader);
    if (!headerIndexMap.has(normalized)) {
      headerErrors.push(`Missing required column header: "${requiredHeader}"`);
    } else {
      requiredColumnIndices[requiredHeader] = headerIndexMap.get(normalized);
    }
  }

  if (headerErrors.length > 0) {
    return {
      validRows: [],
      skippedRows: [],
      errorRows: [],
      headerErrors,
    };
  }

  const optionalCodeIdx =
    headerIndexMap.get('associate code') ?? headerIndexMap.get('code') ?? null;
  const optionalEmailIdx = headerIndexMap.get('email') ?? null;

  const { byCode, byEmail, byName } = buildAssociateIndex(associates);
  const normalizedTargetBatch = normalizeHeader(targetBatchName);

  const validRows = [];
  const skippedRows = [];
  const errorRows = [];

  for (let i = 1; i < rawRows.length; i += 1) {
    const row = rawRows[i];
    if (!Array.isArray(row)) continue;

    const isBlankRow = row.every((cell) => normalizeString(cell) === '');
    if (isBlankRow) continue;

    const rowNumber = i + 1;
    const name = normalizeString(row[requiredColumnIndices['Name']]);
    const branchName = normalizeString(row[requiredColumnIndices['Branch Name']]);
    const reportBatchName = normalizeString(row[requiredColumnIndices['Batch name']]);
    const testDuration = normalizeString(row[requiredColumnIndices['Test Duration']]);
    const testStatus = normalizeString(row[requiredColumnIndices['Test Status']]);
    const rawTotalMarks = row[requiredColumnIndices['Total Marks']];
    const rawObtainedScores = row[requiredColumnIndices['Obtained Scores']];
    const rawPercentage = row[requiredColumnIndices['Percentage']];

    const associateCode =
      optionalCodeIdx !== null ? normalizeString(row[optionalCodeIdx]) : '';
    const email =
      optionalEmailIdx !== null ? normalizeString(row[optionalEmailIdx]) : '';

    const batchMismatch = Boolean(
      normalizedTargetBatch &&
        reportBatchName &&
        normalizeHeader(reportBatchName) !== normalizedTargetBatch
    );

    const errors = [];
    if (!name && !associateCode && !email) {
      errors.push('Name is required');
    }

    const totalMarks = parseNumericField(rawTotalMarks);
    if (!Number.isFinite(totalMarks) || totalMarks <= 0) {
      errors.push(`Total Marks "${rawTotalMarks}" must be a positive number`);
    }

    const obtainedScores = parseNumericField(rawObtainedScores);
    if (!Number.isFinite(obtainedScores) || obtainedScores < 0) {
      errors.push(`Obtained Scores "${rawObtainedScores}" must be a non-negative number`);
    } else if (Number.isFinite(totalMarks) && totalMarks > 0 && obtainedScores > totalMarks) {
      errors.push(
        `Obtained Scores (${obtainedScores}) cannot exceed Total Marks (${totalMarks})`
      );
    }

    const { value: percentage, error: pctError } = parsePercentageField(
      rawPercentage,
      obtainedScores,
      totalMarks
    );
    if (pctError) {
      errors.push(pctError);
    }

    if (errors.length > 0) {
      errorRows.push({
        rowNumber,
        name,
        branchName,
        reportBatchName,
        testDuration,
        testStatus,
        totalMarks: rawTotalMarks,
        obtainedScores: rawObtainedScores,
        percentage: rawPercentage,
        batchMismatch,
        errors,
      });
      continue;
    }

    let matchedAssociate = null;
    if (associateCode) {
      matchedAssociate = byCode.get(normalizeHeader(associateCode)) || null;
    }
    if (!matchedAssociate && email) {
      matchedAssociate = byEmail.get(normalizeHeader(email)) || null;
    }
    if (!matchedAssociate && name) {
      matchedAssociate = byName.get(normalizeHeader(name)) || null;
    }

    if (!matchedAssociate) {
      skippedRows.push({
        rowNumber,
        name,
        branchName,
        reportBatchName,
        testDuration,
        testStatus,
        maxScore: totalMarks,
        score: obtainedScores,
        percentage,
        batchMismatch,
        skipReason: 'Unknown',
      });
      continue;
    }

    const assocStatus = matchedAssociate.status || 'Active';
    if (assocStatus !== 'Active') {
      skippedRows.push({
        rowNumber,
        associateId: String(matchedAssociate.id || matchedAssociate._id),
        associateName: matchedAssociate.name || name,
        name,
        branchName,
        reportBatchName,
        testDuration,
        testStatus,
        maxScore: totalMarks,
        score: obtainedScores,
        percentage,
        batchMismatch,
        skipReason: assocStatus,
      });
      continue;
    }

    validRows.push({
      rowNumber,
      associateId: String(matchedAssociate.id || matchedAssociate._id),
      associateName: matchedAssociate.name || name,
      name,
      branchName,
      reportBatchName,
      testDuration,
      testStatus,
      maxScore: totalMarks,
      score: obtainedScores,
      percentage,
      batchMismatch,
    });
  }

  return {
    validRows,
    skippedRows,
    errorRows,
    headerErrors: [],
  };
}

export function buildTemplateWorkbook(batchName = 'Sample Batch') {
  const sampleRow = [
    'Jane Doe',
    'Main Campus',
    batchName || 'Sample Batch',
    '60 mins',
    'Completed',
    100,
    85,
    85,
  ];
  const worksheet = XLSX.utils.aoa_to_sheet([REQUIRED_EXCEL_HEADERS, sampleRow]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Practice Test');
  return workbook;
}

export function downloadFixedExcelTemplate(batchName = 'Sample Batch') {
  const workbook = buildTemplateWorkbook(batchName);
  XLSX.writeFile(workbook, 'weekly-practice-template.xlsx');
}
