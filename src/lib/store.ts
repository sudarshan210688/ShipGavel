/**
 * IndexedDB storage (Architecture §5.2), via idb-keyval.
 * One database per store; every key is prefixed by the release ID.
 * Stores: release, rows, vectors, casefile, settings (P2), verdicts (P4), record (P6), hearings + ruling (P7).
 */
import { createStore, del, get, keys, set, type UseStore } from 'idb-keyval';
import type { CaseFileEntry, ReleaseRecord, ReleaseRows, VectorBlock } from './schemas';
import type { ConfigLayer } from '../inference/config';
import type { VerdictSnapshot } from './rules';
import type { RecordEntry } from './record';
import type { HearingLogEntry, RulingItem } from './hearingLog';

let stores: Record<'release' | 'rows' | 'vectors' | 'casefile' | 'settings' | 'verdicts' | 'record' | 'hearings' | 'ruling', UseStore> | undefined;

function db() {
  if (!stores) {
    stores = {
      release: createStore('shipgavel-release', 'kv'),
      rows: createStore('shipgavel-rows', 'kv'),
      vectors: createStore('shipgavel-vectors', 'kv'),
      casefile: createStore('shipgavel-casefile', 'kv'),
      settings: createStore('shipgavel-settings', 'kv'),
      verdicts: createStore('shipgavel-verdicts', 'kv'),
      record: createStore('shipgavel-record', 'kv'),
      hearings: createStore('shipgavel-hearings', 'kv'),
      ruling: createStore('shipgavel-ruling', 'kv'),
    };
  }
  return stores;
}

/** Test helper: forget cached handles (used after fake-indexeddb is reset). */
export function resetStoreHandles() {
  stores = undefined;
}

const CASEFILE_VECTORS = (releaseId: string) => `${releaseId}:casefile`;
const MATCH_VECTORS = (releaseId: string) => `${releaseId}:match`;

/* ---------------- release ---------------- */

export const getRelease = (id: string) => get<ReleaseRecord>(id, db().release);
export const saveRelease = (r: ReleaseRecord) => set(r.id, r, db().release);
export async function listReleases(): Promise<ReleaseRecord[]> {
  const ids = (await keys(db().release)) as string[];
  const all = await Promise.all(ids.map((id) => getRelease(id)));
  return all.filter((r): r is ReleaseRecord => !!r).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/* ---------------- rows ---------------- */

export const getRows = (releaseId: string) => get<ReleaseRows>(releaseId, db().rows);
export const saveRows = (releaseId: string, rows: ReleaseRows) => set(releaseId, rows, db().rows);

/* ---------------- vectors ---------------- */

export const getVectors = (releaseId: string) => get<VectorBlock>(releaseId, db().vectors);
export const saveVectors = (releaseId: string, block: VectorBlock) => set(releaseId, block, db().vectors);
/** Title/description vectors used by the Docket to infer coverage. */
export const getMatchVectors = (releaseId: string) => get<VectorBlock>(MATCH_VECTORS(releaseId), db().vectors);
export const saveMatchVectors = (releaseId: string, block: VectorBlock) => set(MATCH_VECTORS(releaseId), block, db().vectors);
export const getCaseFileVectors = (releaseId: string) => get<VectorBlock>(CASEFILE_VECTORS(releaseId), db().vectors);
export const saveCaseFileVectors = (releaseId: string, block: VectorBlock) =>
  set(CASEFILE_VECTORS(releaseId), block, db().vectors);

/* ---------------- case file ---------------- */

export const getCaseFile = async (releaseId: string) => (await get<CaseFileEntry[]>(releaseId, db().casefile)) ?? [];
export const saveCaseFile = (releaseId: string, entries: CaseFileEntry[]) => set(releaseId, entries, db().casefile);

/* ---------------- app settings ---------------- */

export interface AppSettings {
  activeReleaseId?: string;
  /** Settings-page config layer (highest priority). Edited in P9. */
  configLayer?: ConfigLayer;
  /** Verdict rules edited on the Verdict page (validated by rules.ts). Missing = defaults. */
  verdictRules?: unknown;
}

export const getAppSettings = async (): Promise<AppSettings> => (await get<AppSettings>('app', db().settings)) ?? {};
export async function updateAppSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = { ...(await getAppSettings()), ...patch };
  await set('app', next, db().settings);
  return next;
}

/* ---------------- verdict history ---------------- */

/** Newest first. */
export const getVerdicts = async (releaseId: string) => (await get<VerdictSnapshot[]>(releaseId, db().verdicts)) ?? [];
export const saveVerdicts = (releaseId: string, list: VerdictSnapshot[]) => set(releaseId, list, db().verdicts);
export async function appendVerdict(snapshot: VerdictSnapshot): Promise<VerdictSnapshot[]> {
  const list = [snapshot, ...(await getVerdicts(snapshot.releaseId))];
  await saveVerdicts(snapshot.releaseId, list);
  return list;
}

/* ---------------- record (saved answers) ---------------- */

export const getRecord = async (releaseId: string) => (await get<RecordEntry[]>(releaseId, db().record)) ?? [];
export const saveRecord = (releaseId: string, entries: RecordEntry[]) => set(releaseId, entries, db().record);

/* ---------------- Hearing log and Ruling items (P7) ---------------- */

/** Newest first. */
export const getHearings = async (releaseId: string) => (await get<HearingLogEntry[]>(releaseId, db().hearings)) ?? [];
export const saveHearings = (releaseId: string, list: HearingLogEntry[]) => set(releaseId, list, db().hearings);
export const getRuling = async (releaseId: string) => (await get<RulingItem[]>(releaseId, db().ruling)) ?? [];
export const saveRuling = (releaseId: string, list: RulingItem[]) => set(releaseId, list, db().ruling);

/* ---------------- release removal ---------------- */

export async function deleteReleaseData(releaseId: string) {
  await Promise.all([
    del(releaseId, db().release),
    del(releaseId, db().rows),
    del(releaseId, db().vectors),
    del(CASEFILE_VECTORS(releaseId), db().vectors),
    del(MATCH_VECTORS(releaseId), db().vectors),
    del(releaseId, db().casefile),
    del(releaseId, db().verdicts),
    del(releaseId, db().record),
    del(releaseId, db().hearings),
    del(releaseId, db().ruling),
  ]);
}

/* ---------------- hashing ---------------- */

/** Stable JSON: object keys sorted, so equal data always hashes the same. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256 (hex) of the release rows. */
export async function dataHash(rows: ReleaseRows): Promise<string> {
  const bytes = new TextEncoder().encode(stableStringify(rows));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** "Northwind Pay R5" → "northwind-pay-r5". */
export function releaseIdFromName(name: string): string {
  const id = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return id || 'release';
}
