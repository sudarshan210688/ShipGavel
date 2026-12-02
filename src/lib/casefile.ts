/**
 * Case File (Architecture §6.6): decisions, flaky modules and notes kept for a release.
 * Every change re-embeds what changed (document prefix), bumps `caseFileVer` (which
 * invalidates saved Record answers) and updates the release counts.
 */
import type { Bench } from './clerk.exemplars';
import type { CaseFileEntry, ReleaseRecord, VectorBlock } from './schemas';
import { topK } from './similarity';
import { getCaseFile, getCaseFileVectors, getRelease, saveCaseFile, saveCaseFileVectors, saveRelease } from './store';

export type CaseFileType = CaseFileEntry['type'];
export const CASEFILE_TYPES: { type: CaseFileType; label: string }[] = [
  { type: 'decision', label: 'Decision' },
  { type: 'flaky', label: 'Flaky module' },
  { type: 'note', label: 'Note' },
];
export const typeLabel = (t: CaseFileType) => CASEFILE_TYPES.find((x) => x.type === t)!.label;

export const CASEFILE_RECALL_COUNT = 3;

/** Which entry types each bench recalls (Architecture §6.3.3 table). */
export const BENCH_CASEFILE: Record<Bench, CaseFileType[]> = {
  Coverage: ['note'],
  Defects: ['decision'],
  Risk: ['decision', 'flaky'],
  Automation: ['flaky'],
  General: ['decision', 'flaky', 'note'],
};

export type EmbedDocs = (texts: string[]) => Promise<ArrayLike<number>[]>;

function withVector(block: VectorBlock | undefined, id: string, vector: ArrayLike<number> | undefined): VectorBlock {
  const ids = block?.ids ?? [];
  const dims = vector?.length ?? block?.dims ?? 0;
  const rows: [string, ArrayLike<number>][] = ids
    .map((x, i): [string, ArrayLike<number>] => [x, block!.data.subarray(i * block!.dims, (i + 1) * block!.dims)])
    .filter(([x]) => x !== id);
  if (vector) rows.push([id, vector]);
  const data = new Float32Array(rows.length * dims);
  rows.forEach(([, v], i) => data.set(Array.from(v), i * dims));
  return { ids: rows.map(([x]) => x), dims, data };
}

async function commit(releaseId: string, entries: CaseFileEntry[], vectors: VectorBlock): Promise<ReleaseRecord> {
  const release = await getRelease(releaseId);
  if (!release) throw new Error(`Release "${releaseId}" not found`);
  await saveCaseFile(releaseId, entries);
  await saveCaseFileVectors(releaseId, vectors);
  const next: ReleaseRecord = {
    ...release,
    caseFileVer: release.caseFileVer + 1,
    updatedAt: new Date().toISOString(),
    counts: { ...release.counts, caseFile: entries.length },
  };
  await saveRelease(next);
  return next;
}

export function newCaseFileId(): string {
  return `cf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function addCaseFileEntry(
  releaseId: string,
  input: { type: CaseFileType; text: string; source: string },
  embed: EmbedDocs,
): Promise<{ entry: CaseFileEntry; release: ReleaseRecord }> {
  const text = input.text.trim();
  if (!text) throw new Error('The entry is empty.');
  const entry: CaseFileEntry = { id: newCaseFileId(), type: input.type, text, source: input.source, createdAt: new Date().toISOString() };
  const [vector] = await embed([text]);
  const release = await commit(releaseId, [...(await getCaseFile(releaseId)), entry], withVector(await getCaseFileVectors(releaseId), entry.id, vector));
  return { entry, release };
}

export async function updateCaseFileEntry(
  releaseId: string,
  id: string,
  patch: { type?: CaseFileType; text?: string },
  embed: EmbedDocs,
): Promise<ReleaseRecord> {
  const entries = await getCaseFile(releaseId);
  const old = entries.find((e) => e.id === id);
  if (!old) throw new Error('Entry not found.');
  const text = (patch.text ?? old.text).trim();
  if (!text) throw new Error('The entry is empty.');
  const updated: CaseFileEntry = { ...old, type: patch.type ?? old.type, text };
  let vectors = await getCaseFileVectors(releaseId);
  if (text !== old.text) vectors = withVector(vectors, id, (await embed([text]))[0]);
  return commit(releaseId, entries.map((e) => (e.id === id ? updated : e)), vectors ?? { ids: [], dims: 0, data: new Float32Array() });
}

export async function deleteCaseFileEntry(releaseId: string, id: string): Promise<ReleaseRecord> {
  const entries = (await getCaseFile(releaseId)).filter((e) => e.id !== id);
  return commit(releaseId, entries, withVector(await getCaseFileVectors(releaseId), id, undefined));
}

export interface RecalledEntry {
  entry: CaseFileEntry;
  score: number;
}

/** Top entries of the bench's types with similarity ≥ threshold, best first. */
export function recallCaseFile(
  qVec: ArrayLike<number>,
  entries: CaseFileEntry[],
  vectors: VectorBlock | undefined,
  bench: Bench,
  threshold: number,
  count = CASEFILE_RECALL_COUNT,
): RecalledEntry[] {
  if (!vectors || !vectors.ids.length || vectors.dims !== qVec.length) return [];
  const types = new Set(BENCH_CASEFILE[bench]);
  const byId = new Map(entries.map((e) => [e.id, e]));
  return topK(qVec, vectors, count, (id) => !!byId.get(id) && types.has(byId.get(id)!.type))
    .filter((s) => s.score >= threshold)
    .map((s) => ({ entry: byId.get(s.id)!, score: s.score }));
}
