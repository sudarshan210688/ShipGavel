/**
 * Release backup: export a release to one JSON file and import it back
 * (moves data between machines; protects against cleared browser storage).
 * Format v1 holds the P2 stores plus (optional) verdict history, Record, Hearing log and Ruling items.
 */
import { z } from 'zod';
import { CaseFileEntry, ReleaseRecord, ReleaseRows, type VectorBlock } from './schemas';
import { VerdictSnapshot } from './rules';
import { RecordEntry } from './record';
import { HearingLogEntry, RulingItem } from './hearingLog';
import {
  dataHash,
  getCaseFile,
  getCaseFileVectors,
  getMatchVectors,
  getVerdicts,
  getRecord,
  getHearings,
  getRuling,
  getRelease,
  getRows,
  getVectors,
  saveCaseFile,
  saveCaseFileVectors,
  saveMatchVectors,
  saveVerdicts,
  saveRecord,
  saveHearings,
  saveRuling,
  saveRelease,
  saveRows,
  saveVectors,
  updateAppSettings,
} from './store';

export const EXPORT_FORMAT = 'shipgavel-release';
export const EXPORT_VERSION = 1;

const EncodedBlock = z.object({
  ids: z.array(z.string()),
  dims: z.number().int().nonnegative(),
  data: z.string(), // base64 of Float32Array bytes (little-endian)
});
type EncodedBlock = z.infer<typeof EncodedBlock>;

export const ReleaseExport = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.string(),
  release: ReleaseRecord,
  rows: ReleaseRows,
  caseFile: z.array(CaseFileEntry),
  vectors: EncodedBlock.nullable(),
  caseFileVectors: EncodedBlock.nullable(),
  /** Title/description vectors for Docket inference; absent in exports made before index version 2. */
  matchVectors: EncodedBlock.nullable().optional(),
  /** Verdict history, newest first (P4+). */
  verdicts: z.array(VerdictSnapshot).optional(),
  /** Saved answers (P6+). */
  record: z.array(RecordEntry).optional(),
  /** Hearing log and Ruling items (P7+). */
  hearings: z.array(HearingLogEntry).optional(),
  ruling: z.array(RulingItem).optional(),
});
export type ReleaseExport = z.infer<typeof ReleaseExport>;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeBlock(block: VectorBlock | undefined): EncodedBlock | null {
  if (!block) return null;
  return {
    ids: block.ids,
    dims: block.dims,
    data: toBase64(new Uint8Array(block.data.buffer, block.data.byteOffset, block.data.byteLength)),
  };
}

function decodeBlock(block: EncodedBlock | null, label: string): VectorBlock | undefined {
  if (!block) return undefined;
  const bytes = fromBase64(block.data);
  if (bytes.byteLength !== block.ids.length * block.dims * 4) {
    throw new Error(`Invalid ${label}: ${block.ids.length} ids × ${block.dims} dims do not match the data size`);
  }
  return { ids: block.ids, dims: block.dims, data: new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4) };
}

export async function buildExport(releaseId: string): Promise<ReleaseExport> {
  const release = await getRelease(releaseId);
  const rows = await getRows(releaseId);
  if (!release || !rows) throw new Error(`Release "${releaseId}" not found`);
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    release,
    rows,
    caseFile: await getCaseFile(releaseId),
    vectors: encodeBlock(await getVectors(releaseId)),
    caseFileVectors: encodeBlock(await getCaseFileVectors(releaseId)),
    matchVectors: encodeBlock(await getMatchVectors(releaseId)),
    verdicts: await getVerdicts(releaseId),
    record: await getRecord(releaseId),
    hearings: await getHearings(releaseId),
    ruling: await getRuling(releaseId),
  };
}

export function exportFileName(release: Pick<ReleaseRecord, 'id'>, date = new Date()): string {
  return `shipgavel-${release.id}-${date.toISOString().slice(0, 10)}.json`;
}

/** Parses and validates an export file. Throws a readable error. */
export async function parseExport(jsonText: string): Promise<ReleaseExport> {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('Not a valid JSON file.');
  }
  const parsed = ReleaseExport.safeParse(raw);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    throw new Error(`Not a ShipGavel release export: ${i?.path.join('.') || '(root)'} ${i?.message ?? ''}`.trim());
  }
  const data = parsed.data;
  const hash = await dataHash(data.rows);
  if (hash !== data.release.dataHash) throw new Error('Export is damaged: the rows do not match the release data hash.');
  decodeBlock(data.vectors, 'vectors');
  decodeBlock(data.caseFileVectors, 'case file vectors');
  decodeBlock(data.matchVectors ?? null, 'match vectors');
  return data;
}

/** Writes a validated export into storage, replacing a release with the same ID. */
export async function importRelease(data: ReleaseExport): Promise<ReleaseRecord> {
  const id = data.release.id;
  const vectors = decodeBlock(data.vectors, 'vectors');
  const cfVectors = decodeBlock(data.caseFileVectors, 'case file vectors');
  const matchVectors = decodeBlock(data.matchVectors ?? null, 'match vectors');
  await saveRows(id, data.rows);
  await saveCaseFile(id, data.caseFile);
  if (vectors) await saveVectors(id, vectors);
  if (cfVectors) await saveCaseFileVectors(id, cfVectors);
  if (matchVectors) await saveMatchVectors(id, matchVectors);
  await saveVerdicts(id, (data.verdicts ?? []) as unknown as VerdictSnapshot[]);
  await saveRecord(id, data.record ?? []);
  await saveHearings(id, data.hearings ?? []);
  await saveRuling(id, data.ruling ?? []);
  const release: ReleaseRecord = {
    ...data.release,
    indexed: data.release.indexed && !!vectors,
    // without match vectors the release counts as an older index and asks for a re-index
    indexVersion: matchVectors ? data.release.indexVersion : undefined,
  };
  await saveRelease(release);
  await updateAppSettings({ activeReleaseId: id });
  return release;
}
