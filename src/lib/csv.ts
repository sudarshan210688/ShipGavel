import Papa from 'papaparse';
import {
  CSV_COLUMNS,
  DEFECT_STATUSES,
  DefectRow,
  PRIORITIES,
  RequirementRow,
  SEVERITIES,
  TEST_STATUSES,
  TEST_TYPES,
  TestRow,
  type FileKind,
  type ReleaseRows,
} from './schemas';

export interface Issue {
  file: FileKind;
  /** Spreadsheet-style row number (header = 1, first data row = 2). */
  row?: number;
  column?: string;
  message: string;
}

export interface ValidationResult {
  rows: ReleaseRows;
  errors: Issue[];
  warnings: Issue[];
}

export type ReleaseFiles = Record<FileKind, string>;

const squash = (v: string) => v.toLowerCase().replace(/[\s_-]+/g, '');

/** Case/space-insensitive match against canonical enum values ("not run", "NotRun" → "Not Run"). */
function canonical<T extends string>(value: string, allowed: readonly T[]): T | undefined {
  const s = squash(value);
  return allowed.find((a) => squash(a) === s);
}

const splitIds = (v: string | undefined) =>
  (v ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

const blankToUndefined = (v: string | undefined) => {
  const t = (v ?? '').trim();
  return t === '' ? undefined : t;
};

function parseTable(kind: FileKind, csvText: string, issues: Issue[]): Record<string, string>[] | undefined {
  const parsed = Papa.parse<Record<string, string>>(csvText.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  for (const e of parsed.errors) {
    issues.push({ file: kind, row: typeof e.row === 'number' ? e.row + 2 : undefined, message: `CSV format: ${e.message}` });
  }
  const headers = parsed.meta.fields ?? [];
  const missing = CSV_COLUMNS[kind].required.filter((c) => !headers.includes(c));
  for (const column of missing) {
    issues.push({ file: kind, column, message: `Missing required column "${column}"` });
  }
  if (missing.length) return undefined;
  if (parsed.data.length === 0) issues.push({ file: kind, message: 'No data rows' });
  return parsed.data;
}

function enumField<T extends string>(
  kind: FileKind,
  row: number,
  column: string,
  value: string | undefined,
  allowed: readonly T[],
  errors: Issue[],
): T | undefined {
  const v = (value ?? '').trim();
  if (!v) {
    errors.push({ file: kind, row, column, message: `"${column}" is empty` });
    return undefined;
  }
  const c = canonical(v, allowed);
  if (!c) errors.push({ file: kind, row, column, message: `"${v}" is not one of: ${allowed.join(', ')}` });
  return c;
}

function zodIssues(kind: FileKind, row: number, error: { issues: { path: PropertyKey[]; message: string }[] }, errors: Issue[]) {
  for (const i of error.issues) {
    const column = String(i.path[0] ?? '');
    errors.push({ file: kind, row, column: column || undefined, message: column ? `"${column}" ${i.message}` : i.message });
  }
}

function checkDuplicates(kind: FileKind, ids: { id: string; row: number }[], column: string, errors: Issue[]) {
  const seen = new Map<string, number>();
  for (const { id, row } of ids) {
    const first = seen.get(id);
    if (first !== undefined) errors.push({ file: kind, row, column, message: `Duplicate ${column} "${id}" (first on row ${first})` });
    else seen.set(id, row);
  }
}

/** Parses and validates the three release CSVs. Pure: no storage, no network. */
export function validateRelease(files: ReleaseFiles): ValidationResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const rows: ReleaseRows = { requirements: [], tests: [], defects: [] };

  // requirements
  const reqTable = parseTable('requirements', files.requirements, errors);
  const reqIds: { id: string; row: number }[] = [];
  reqTable?.forEach((r, i) => {
    const row = i + 2;
    const errCount = errors.length;
    const priority = enumField('requirements', row, 'priority', r.priority, PRIORITIES, errors);
    const result = RequirementRow.safeParse({
      req_id: r.req_id ?? '',
      module: r.module ?? '',
      title: r.title ?? '',
      description: blankToUndefined(r.description),
      priority: priority ?? 'P1',
    });
    if (!result.success) zodIssues('requirements', row, result.error, errors);
    else if (errors.length === errCount) rows.requirements.push(result.data);
    if (r.req_id?.trim()) reqIds.push({ id: r.req_id.trim(), row });
  });
  checkDuplicates('requirements', reqIds, 'req_id', errors);

  // tests
  const testTable = parseTable('tests', files.tests, errors);
  const testIds: { id: string; row: number }[] = [];
  testTable?.forEach((r, i) => {
    const row = i + 2;
    const errCount = errors.length;
    const type = enumField('tests', row, 'type', r.type, TEST_TYPES, errors);
    const status = enumField('tests', row, 'status', r.status, TEST_STATUSES, errors);
    const flakyRaw = (r.flaky ?? '').trim().toUpperCase();
    if (flakyRaw && flakyRaw !== 'Y' && flakyRaw !== 'N') {
      errors.push({ file: 'tests', row, column: 'flaky', message: `"${r.flaky}" must be Y or N` });
    }
    const result = TestRow.safeParse({
      test_id: r.test_id ?? '',
      req_ids: splitIds(r.req_ids),
      module: r.module ?? '',
      title: r.title ?? '',
      type: type ?? 'manual',
      status: status ?? 'Not Run',
      last_run: blankToUndefined(r.last_run),
      flaky: flakyRaw === 'Y',
    });
    if (!result.success) zodIssues('tests', row, result.error, errors);
    else if (errors.length === errCount) rows.tests.push(result.data);
    if (r.test_id?.trim()) testIds.push({ id: r.test_id.trim(), row });
  });
  checkDuplicates('tests', testIds, 'test_id', errors);

  // defects
  const defTable = parseTable('defects', files.defects, errors);
  const bugIds: { id: string; row: number }[] = [];
  defTable?.forEach((r, i) => {
    const row = i + 2;
    const errCount = errors.length;
    const severity = enumField('defects', row, 'severity', r.severity, SEVERITIES, errors);
    const status = enumField('defects', row, 'status', r.status, DEFECT_STATUSES, errors);
    const result = DefectRow.safeParse({
      bug_id: r.bug_id ?? '',
      module: r.module ?? '',
      title: r.title ?? '',
      severity: severity ?? 'Minor',
      status: status ?? 'Open',
      req_ids: splitIds(r.req_ids),
      test_ids: splitIds(r.test_ids),
    });
    if (!result.success) zodIssues('defects', row, result.error, errors);
    else if (errors.length === errCount) rows.defects.push(result.data);
    if (r.bug_id?.trim()) bugIds.push({ id: r.bug_id.trim(), row });
  });
  checkDuplicates('defects', bugIds, 'bug_id', errors);

  // cross-references (warnings only)
  const knownReqs = new Set(reqIds.map((x) => x.id));
  const knownTests = new Set(testIds.map((x) => x.id));
  testTable?.forEach((r, i) => {
    for (const id of splitIds(r.req_ids)) {
      if (!knownReqs.has(id)) warnings.push({ file: 'tests', row: i + 2, column: 'req_ids', message: `Unknown requirement "${id}"` });
    }
  });
  defTable?.forEach((r, i) => {
    for (const id of splitIds(r.req_ids)) {
      if (!knownReqs.has(id)) warnings.push({ file: 'defects', row: i + 2, column: 'req_ids', message: `Unknown requirement "${id}"` });
    }
    for (const id of splitIds(r.test_ids)) {
      if (!knownTests.has(id)) warnings.push({ file: 'defects', row: i + 2, column: 'test_ids', message: `Unknown test "${id}"` });
    }
  });

  return { rows, errors, warnings };
}
