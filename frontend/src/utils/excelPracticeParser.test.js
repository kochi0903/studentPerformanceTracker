import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  REQUIRED_EXCEL_HEADERS,
  parseExcelFile,
  buildTemplateWorkbook,
} from './excelPracticeParser.js';

function createXlsxArrayBuffer(rows) {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

const SAMPLE_ASSOCIATES = [
  { id: 'assoc-1', name: 'Alice Johnson', status: 'Active', associateCode: 'A001' },
  { id: 'assoc-2', name: 'Bob Smith', status: 'Quit', associateCode: 'A002' },
  { id: 'assoc-3', name: 'Charlie Brown', status: 'Failed', associateCode: 'A003' },
  { id: 'assoc-4', name: 'Diana Prince', status: 'Active', associateCode: 'A004' },
];

test('parseExcelFile isolates Active associates into validRows and flags Quit, Failed, and Unknown in skippedRows', () => {
  const buffer = createXlsxArrayBuffer([
    REQUIRED_EXCEL_HEADERS,
    ['alice johnson', 'North', 'Alpha Batch', '60 mins', 'Completed', 100, 88, '88%'],
    ['Bob Smith', 'North', 'Alpha Batch', '60 mins', 'Completed', 100, 72, 72],
    ['Charlie Brown', 'North', 'Alpha Batch', '60 mins', 'Completed', 100, 50, 50],
    ['Unknown Person', 'North', 'Alpha Batch', '60 mins', 'Completed', 100, 90, 90],
  ]);

  const result = parseExcelFile(buffer, SAMPLE_ASSOCIATES, 'Alpha Batch');
  assert.deepEqual(result.headerErrors, []);
  assert.deepEqual(result.errorRows, []);
  assert.equal(result.validRows.length, 1);
  assert.equal(result.validRows[0].associateId, 'assoc-1');
  assert.equal(result.validRows[0].score, 88);
  assert.equal(result.validRows[0].maxScore, 100);
  assert.equal(result.validRows[0].percentage, 88);
  assert.equal(result.validRows[0].batchMismatch, false);

  assert.equal(result.skippedRows.length, 3);
  assert.equal(result.skippedRows[0].skipReason, 'Quit');
  assert.equal(result.skippedRows[1].skipReason, 'Failed');
  assert.equal(result.skippedRows[2].skipReason, 'Unknown');
});

test('parseExcelFile strictly enforces all 8 required column headers', () => {
  const missingHeaders = REQUIRED_EXCEL_HEADERS.filter((h) => h !== 'Test Duration');
  const buffer = createXlsxArrayBuffer([
    missingHeaders,
    ['Alice Johnson', 'North', 'Alpha Batch', 'Completed', 100, 88, 88],
  ]);

  const result = parseExcelFile(buffer, SAMPLE_ASSOCIATES, 'Alpha Batch');
  assert.equal(result.validRows.length, 0);
  assert.equal(result.headerErrors.length, 1);
  assert.ok(result.headerErrors[0].includes('Test Duration'));
});

test('parseExcelFile populates errorRows for invalid Total Marks, Obtained Scores, and Percentage', () => {
  const buffer = createXlsxArrayBuffer([
    REQUIRED_EXCEL_HEADERS,
    ['Alice Johnson', 'North', 'Alpha Batch', '60m', 'Completed', 100, 120, 90],
    ['Diana Prince', 'North', 'Alpha Batch', '60m', 'Completed', 100, -5, 10],
    ['Alice Johnson', 'North', 'Alpha Batch', '60m', 'Completed', 'abc', 50, 50],
  ]);

  const result = parseExcelFile(buffer, SAMPLE_ASSOCIATES, 'Alpha Batch');
  assert.deepEqual(result.headerErrors, []);
  assert.equal(result.validRows.length, 0);
  assert.equal(result.errorRows.length, 3);
  assert.ok(result.errorRows[0].errors.some((e) => e.includes('cannot exceed Total Marks')));
  assert.ok(result.errorRows[1].errors.some((e) => e.includes('non-negative')));
  assert.ok(result.errorRows[2].errors.some((e) => e.includes('positive number')));
});

test('parseExcelFile strips % from Percentage, falls back when blank, and flags batchMismatch', () => {
  const buffer = createXlsxArrayBuffer([
    REQUIRED_EXCEL_HEADERS,
    ['Alice Johnson', 'South', 'Beta Batch', '45 mins', 'Submitted', 80, 60, ''],
    ['Diana Prince', 'South', 'alpha batch', '45 mins', 'Submitted', 100, 91.5, '91.5%'],
  ]);

  const result = parseExcelFile(buffer, SAMPLE_ASSOCIATES, 'Alpha Batch');
  assert.deepEqual(result.headerErrors, []);
  assert.deepEqual(result.errorRows, []);
  assert.equal(result.validRows.length, 2);

  assert.equal(result.validRows[0].percentage, 75);
  assert.equal(result.validRows[0].batchMismatch, true);

  assert.equal(result.validRows[1].percentage, 91.5);
  assert.equal(result.validRows[1].batchMismatch, false);
});

test('buildTemplateWorkbook produces a workbook with exact 8 REQUIRED_EXCEL_HEADERS in row 1', () => {
  const wb = buildTemplateWorkbook('Batch Cohort 7');
  assert.ok(wb.SheetNames.length >= 1);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  assert.deepEqual(rows[0], REQUIRED_EXCEL_HEADERS);
  assert.equal(rows.length, 2);
  assert.equal(rows[1][2], 'Batch Cohort 7');
});
