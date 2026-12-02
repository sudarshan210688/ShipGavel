import { z } from 'zod';

/**
 * Release data schemas (Architecture §5.1). CSV cells arrive as strings; these
 * schemas define the parsed, normalised rows. Enum values are matched
 * case-insensitively by src/lib/csv.ts and stored in canonical form.
 */

export const PRIORITIES = ['P1', 'P2', 'P3'] as const;
export const TEST_TYPES = ['manual', 'auto'] as const;
export const TEST_STATUSES = ['Pass', 'Fail', 'Blocked', 'Not Run'] as const;
export const SEVERITIES = ['Blocker', 'Critical', 'Major', 'Minor'] as const;
export const DEFECT_STATUSES = ['Open', 'Fixed', 'Closed', 'Deferred'] as const;

const id = z.string().trim().min(1);
const text = z.string().trim().min(1);
const idList = z.array(z.string().trim().min(1));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date like 2026-11-28');

export const RequirementRow = z.object({
  req_id: id,
  module: text,
  title: text,
  description: z.string().optional(),
  priority: z.enum(PRIORITIES),
});
export type RequirementRow = z.infer<typeof RequirementRow>;

export const TestRow = z.object({
  test_id: id,
  req_ids: idList,
  module: text,
  title: text,
  type: z.enum(TEST_TYPES),
  status: z.enum(TEST_STATUSES),
  last_run: isoDate.optional(),
  flaky: z.boolean(),
});
export type TestRow = z.infer<typeof TestRow>;

export const DefectRow = z.object({
  bug_id: id,
  module: text,
  title: text,
  severity: z.enum(SEVERITIES),
  status: z.enum(DEFECT_STATUSES),
  req_ids: idList,
  test_ids: idList,
});
export type DefectRow = z.infer<typeof DefectRow>;

export const ReleaseRows = z.object({
  requirements: z.array(RequirementRow),
  tests: z.array(TestRow),
  defects: z.array(DefectRow),
});
export type ReleaseRows = z.infer<typeof ReleaseRows>;

export type FileKind = 'requirements' | 'tests' | 'defects';

/** Column layout of each CSV template. */
export const CSV_COLUMNS: Record<FileKind, { required: string[]; optional: string[] }> = {
  requirements: { required: ['req_id', 'module', 'title', 'priority'], optional: ['description'] },
  tests: { required: ['test_id', 'module', 'title', 'type', 'status'], optional: ['req_ids', 'last_run', 'flaky'] },
  defects: { required: ['bug_id', 'module', 'title', 'severity', 'status'], optional: ['req_ids', 'test_ids'] },
};

/* ------------------------------------------------------------------ */
/* Stored records                                                      */
/* ------------------------------------------------------------------ */

export const ReleaseRecord = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  dataHash: z.string(),
  embedModelId: z.string().nullable(),
  caseFileVer: z.number().int().nonnegative(),
  indexed: z.boolean(),
  /** Index layout version (2 = rows + Case File + title/description match vectors). Missing = 1. */
  indexVersion: z.number().int().positive().optional(),
  counts: z.object({
    requirements: z.number().int(),
    tests: z.number().int(),
    defects: z.number().int(),
    caseFile: z.number().int(),
  }),
});
export type ReleaseRecord = z.infer<typeof ReleaseRecord>;

export const CaseFileType = z.enum(['decision', 'flaky', 'note']);

export const CaseFileEntry = z.object({
  id: z.string().min(1),
  type: CaseFileType,
  text: z.string().min(1),
  source: z.string(),
  createdAt: z.string(),
});
export type CaseFileEntry = z.infer<typeof CaseFileEntry>;

/** All vectors of a release in one block: ids[i] ↔ data[i*dims .. (i+1)*dims). */
export interface VectorBlock {
  ids: string[];
  dims: number;
  data: Float32Array;
}
