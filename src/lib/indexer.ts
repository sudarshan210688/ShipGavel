/**
 * Filing → index: chunk text per row, embed (document prefix) in batches, store.
 * The embedding function is injected (inferenceClient.embedBatch in the app, a fake in tests).
 */
import type { CaseFileEntry, DefectRow, ReleaseRecord, ReleaseRows, RequirementRow, TestRow, VectorBlock } from './schemas';
import {
  dataHash,
  getCaseFile,
  getRelease,
  getRows,
  releaseIdFromName,
  saveCaseFile,
  saveCaseFileVectors,
  saveMatchVectors,
  saveRelease,
  saveRows,
  saveVectors,
  updateAppSettings,
} from './store';

export type EmbedDocs = (texts: string[]) => Promise<Float32Array[]>;

export interface IndexProgress {
  phase: 'rows' | 'match' | 'casefile';
  done: number;
  total: number;
}

export const EMBED_BATCH_SIZE = 16;

/** 2 = rows + title/description match vectors + Case File. Older releases need a re-index. */
export const INDEX_VERSION = 2;

/* ---------------- chunk text (Architecture §5.1: one row = one chunk) ---------------- */

export function requirementText(r: RequirementRow): string {
  return `${r.req_id} [${r.module}] (${r.priority}) ${r.title}.${r.description ? ` ${r.description}` : ''}`;
}

export function testText(t: TestRow): string {
  const tags = [t.type, t.status, t.flaky ? 'flaky' : undefined].filter(Boolean).join(', ');
  const covers = t.req_ids.length ? ` Covers ${t.req_ids.join(', ')}.` : '';
  const run = t.last_run ? ` Last run ${t.last_run}.` : '';
  return `${t.test_id} [${t.module}] (${tags}) ${t.title}.${covers}${run}`;
}

export function defectText(d: DefectRow): string {
  const reqs = d.req_ids.length ? ` Affects ${d.req_ids.join(', ')}.` : '';
  const tests = d.test_ids.length ? ` Found by ${d.test_ids.join(', ')}.` : '';
  return `${d.bug_id} [${d.module}] (${d.severity}, ${d.status}) ${d.title}.${reqs}${tests}`;
}

export interface Chunk {
  id: string;
  text: string;
}

export function chunksOf(rows: ReleaseRows): Chunk[] {
  return [
    ...rows.requirements.map((r) => ({ id: r.req_id, text: requirementText(r) })),
    ...rows.tests.map((t) => ({ id: t.test_id, text: testText(t) })),
    ...rows.defects.map((d) => ({ id: d.bug_id, text: defectText(d) })),
  ];
}

/* ---------------- match text (Docket inferred coverage) ---------------- */

/** Title and description only: no ID or tag layout, which would make unrelated rows look alike. */
export function requirementMatchText(r: RequirementRow): string {
  return r.description ? `${r.title}. ${r.description}` : r.title;
}

export function testMatchText(t: TestRow): string {
  return t.title;
}

/**
 * Inferred coverage compares requirements that no test links to with tests that link to
 * no requirement, so only those rows get match vectors.
 */
export function matchChunksOf(rows: ReleaseRows): Chunk[] {
  const linked = new Set(rows.tests.flatMap((t) => t.req_ids));
  const unlinkedTests = rows.tests.filter((t) => t.req_ids.length === 0);
  if (!unlinkedTests.length) return [];
  const reqs = rows.requirements.filter((r) => !linked.has(r.req_id));
  if (!reqs.length) return [];
  return [
    ...reqs.map((r) => ({ id: r.req_id, text: requirementMatchText(r) })),
    ...unlinkedTests.map((t) => ({ id: t.test_id, text: testMatchText(t) })),
  ];
}

/* ---------------- automatic Case File entries ---------------- */

export function flakyCaseFileEntries(rows: ReleaseRows, now: string): CaseFileEntry[] {
  const byModule = new Map<string, string[]>();
  for (const t of rows.tests) {
    if (!t.flaky) continue;
    byModule.set(t.module, [...(byModule.get(t.module) ?? []), t.test_id]);
  }
  return [...byModule.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([module, ids]) => ({
      id: `auto-flaky-${module.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      type: 'flaky' as const,
      text: `Flaky module: ${module}. Flaky tests: ${ids.join(', ')}.`,
      source: 'auto',
      createdAt: now,
    }));
}

/* ---------------- embedding helpers ---------------- */

async function embedAll(
  items: Chunk[],
  embed: EmbedDocs,
  phase: IndexProgress['phase'],
  onProgress?: (p: IndexProgress) => void,
): Promise<VectorBlock> {
  const vectors: Float32Array[] = [];
  onProgress?.({ phase, done: 0, total: items.length });
  for (let i = 0; i < items.length; i += EMBED_BATCH_SIZE) {
    const batch = items.slice(i, i + EMBED_BATCH_SIZE);
    const out = await embed(batch.map((c) => c.text));
    if (out.length !== batch.length) throw new Error(`Embedding returned ${out.length} vectors for ${batch.length} texts`);
    vectors.push(...out);
    onProgress?.({ phase, done: Math.min(i + batch.length, items.length), total: items.length });
  }
  const dims = vectors[0]?.length ?? 0;
  const data = new Float32Array(vectors.length * dims);
  vectors.forEach((v, i) => {
    if (v.length !== dims) throw new Error('Embedding vectors have different lengths');
    data.set(v, i * dims);
  });
  return { ids: items.map((c) => c.id), dims, data };
}

/* ---------------- filing ---------------- */

export interface FileReleaseInput {
  name: string;
  rows: ReleaseRows;
  embedModelId: string;
  embed: EmbedDocs;
  onProgress?: (p: IndexProgress) => void;
}

/**
 * Stores and indexes a release. Re-filing a release with the same name replaces its rows,
 * regenerates the automatic Case File entries and keeps the user's own entries.
 */
export async function fileRelease(input: FileReleaseInput): Promise<ReleaseRecord> {
  const id = releaseIdFromName(input.name);
  const now = new Date().toISOString();
  const existing = await getRelease(id);
  const hash = await dataHash(input.rows);

  const kept = (await getCaseFile(id)).filter((e) => e.source !== 'auto');
  const caseFile = [...kept, ...flakyCaseFileEntries(input.rows, now)];

  let record: ReleaseRecord = {
    id,
    name: input.name.trim(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    dataHash: hash,
    embedModelId: null,
    caseFileVer: (existing?.caseFileVer ?? 0) + 1,
    indexed: false,
    counts: {
      requirements: input.rows.requirements.length,
      tests: input.rows.tests.length,
      defects: input.rows.defects.length,
      caseFile: caseFile.length,
    },
  };
  await saveRows(id, input.rows);
  await saveCaseFile(id, caseFile);
  await saveRelease(record);
  await updateAppSettings({ activeReleaseId: id });

  record = await indexStored(record, input.embedModelId, input.embed, input.onProgress);
  return record;
}

/** (Re-)embeds the stored rows and Case File of a release. */
export async function reindexRelease(
  releaseId: string,
  embedModelId: string,
  embed: EmbedDocs,
  onProgress?: (p: IndexProgress) => void,
): Promise<ReleaseRecord> {
  const record = await getRelease(releaseId);
  if (!record) throw new Error(`Release "${releaseId}" not found`);
  return indexStored({ ...record, indexed: false, embedModelId: null }, embedModelId, embed, onProgress);
}

async function indexStored(
  record: ReleaseRecord,
  embedModelId: string,
  embed: EmbedDocs,
  onProgress?: (p: IndexProgress) => void,
): Promise<ReleaseRecord> {
  const rows = await getRows(record.id);
  if (!rows) throw new Error(`No rows stored for "${record.id}"`);
  const caseFile = await getCaseFile(record.id);

  const rowVectors = await embedAll(chunksOf(rows), embed, 'rows', onProgress);
  const matchVectors = await embedAll(matchChunksOf(rows), embed, 'match', onProgress);
  const cfVectors = await embedAll(
    caseFile.map((e) => ({ id: e.id, text: e.text })),
    embed,
    'casefile',
    onProgress,
  );
  await saveVectors(record.id, rowVectors);
  await saveMatchVectors(record.id, matchVectors);
  await saveCaseFileVectors(record.id, cfVectors);

  const done: ReleaseRecord = {
    ...record,
    indexed: true,
    indexVersion: INDEX_VERSION,
    embedModelId,
    updatedAt: new Date().toISOString(),
    counts: { ...record.counts, caseFile: caseFile.length },
  };
  await saveRelease(done);
  return done;
}

/** True when the release must be (re-)indexed before AI features can use it. */
export function needsReindex(
  release: Pick<ReleaseRecord, 'indexed' | 'embedModelId' | 'indexVersion'>,
  embedModelId: string,
): boolean {
  return !release.indexed || release.embedModelId !== embedModelId || (release.indexVersion ?? 1) < INDEX_VERSION;
}
