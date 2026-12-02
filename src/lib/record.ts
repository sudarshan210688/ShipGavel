/**
 * Record: semantic cache of answers (Architecture §6.3.2). Deterministic.
 *
 *   Candidates: same release, dataHash, caseFileVer, embedding model and inference threshold
 *               (Risk answers also need the same verdict rules).
 *   HIT if dot(qVec, entry.qVec) ≥ recordThreshold AND the same mentioned IDs, key tokens
 *       (P1–P3, severities, module names) and status words.
 *   At most RECORD_LIMIT entries per release; the least recently used go first.
 */
import { z } from 'zod';
import type { Bench } from './clerk.exemplars';
import { dot } from './similarity';

export const SentenceCheckSchema = z.object({
  text: z.string(),
  tag: z.enum(['supported', 'weak', 'unsupported', 'neutral']),
  score: z.number().optional(),
  best: z.string().optional(),
  rule: z.enum(['number', 'id', 'fact', 'similarity']).optional(),
  detail: z.string().optional(),
});

export const RECORD_LIMIT = 500;

export const RecordEntry = z.object({
  id: z.string().min(1),
  releaseId: z.string().min(1),
  question: z.string(),
  qVec: z.array(z.number()),
  mentionedIds: z.array(z.string()),
  keyTokens: z.array(z.string()),
  statusWords: z.array(z.string()),
  bench: z.enum(['Coverage', 'Defects', 'Risk', 'Automation', 'General']),
  benchScore: z.number(),
  answer: z.string(),
  sources: z.array(z.string()),
  /** Evidence tags of the saved answer (only answers that passed the check are saved). */
  sentences: z.array(SentenceCheckSchema).optional(),
  /** Context the answer depends on. */
  dataHash: z.string(),
  caseFileVer: z.number().int(),
  embedModelId: z.string(),
  inferredThreshold: z.number(),
  rulesKey: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
  hits: z.number().int().nonnegative(),
});
export type RecordEntry = z.infer<typeof RecordEntry>;

export interface RecordContext {
  releaseId: string;
  dataHash: string;
  caseFileVer: number;
  embedModelId: string;
  inferredThreshold: number;
  /** Verdict rules (JSON); only Risk answers depend on them. */
  rulesKey: string;
}

const PRIORITIES = ['p1', 'p2', 'p3'];
const SEVERITIES = ['blocker', 'blockers', 'critical', 'criticals', 'major', 'minor'];
const STATUS_WORDS: [RegExp, string][] = [
  [/\bnot[- ]run\b/i, 'not run'],
  [/\b(pass|passed|passes|passing)\b/i, 'pass'],
  [/\b(fail|failed|fails|failing|failure|failures)\b/i, 'fail'],
  [/\bblocked\b/i, 'blocked'],
  [/\b(open|opened)\b/i, 'open'],
  [/\b(fixed|resolved)\b/i, 'fixed'],
  [/\bclosed\b/i, 'closed'],
  [/\bdeferred\b/i, 'deferred'],
  [/\bflaky\b/i, 'flaky'],
];

const words = (text: string) => text.toLowerCase().match(/[a-z0-9-]+/g) ?? [];

/** Priorities, severities and module names in the question (lower-case, sorted, unique). */
export function keyTokens(text: string, modules: string[]): string[] {
  const w = new Set(words(text));
  const lower = text.toLowerCase();
  const out = new Set<string>();
  for (const p of PRIORITIES) if (w.has(p)) out.add(p);
  for (const s of SEVERITIES) if (w.has(s)) out.add(s.replace(/s$/, ''));
  for (const m of modules) {
    const name = m.toLowerCase();
    if (new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)) out.add(name);
  }
  return [...out].sort();
}

/** Status words in the question, normalised (pass, fail, blocked, not run, open, fixed…). */
export function statusWords(text: string): string[] {
  const out = new Set<string>();
  let rest = text;
  for (const [re, word] of STATUS_WORDS) {
    if (re.test(rest)) {
      out.add(word);
      rest = rest.replace(re, ' ');
    }
  }
  return [...out].sort();
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/** True when the entry's answer still matches the release, Case File, model and rules. */
export function isCurrent(e: RecordEntry, ctx: RecordContext): boolean {
  return (
    e.releaseId === ctx.releaseId &&
    e.dataHash === ctx.dataHash &&
    e.caseFileVer === ctx.caseFileVer &&
    e.embedModelId === ctx.embedModelId &&
    e.inferredThreshold === ctx.inferredThreshold &&
    (e.bench !== 'Risk' || e.rulesKey === ctx.rulesKey)
  );
}

export interface RecordQuery {
  qVec: ArrayLike<number>;
  mentionedIds: string[];
  keyTokens: string[];
  statusWords: string[];
}

export interface RecordLookup {
  hit?: RecordEntry;
  score?: number;
  /** Best similarity among current entries, for display ("closest saved question 0.87"). */
  closest?: { score: number; question: string; guardFailed?: 'ids' | 'tokens' | 'status' };
}

export function lookupRecord(entries: RecordEntry[], q: RecordQuery, ctx: RecordContext, threshold: number): RecordLookup {
  let best: RecordLookup = {};
  for (const e of entries) {
    // answers saved before the Evidence check existed (no tags) are never reused
    if (!e.sentences || !isCurrent(e, ctx) || e.qVec.length !== q.qVec.length) continue;
    const score = dot(q.qVec, e.qVec);
    const guardFailed = !sameSet(e.mentionedIds, q.mentionedIds)
      ? 'ids'
      : !sameSet(e.keyTokens, q.keyTokens)
        ? 'tokens'
        : !sameSet(e.statusWords, q.statusWords)
          ? 'status'
          : undefined;
    if (!best.closest || score > best.closest.score) best = { ...best, closest: { score, question: e.question, guardFailed } };
    if (score >= threshold && !guardFailed && (!best.hit || score > best.score!)) best = { ...best, hit: e, score };
  }
  return best;
}

/** Adds or refreshes entries: drops stale ones, keeps the newest RECORD_LIMIT by last use. */
export function upsertRecord(entries: RecordEntry[], entry: RecordEntry, ctx: RecordContext, limit = RECORD_LIMIT): RecordEntry[] {
  const kept = entries.filter((e) => e.id !== entry.id && isCurrent(e, ctx));
  return [entry, ...kept].sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt)).slice(0, limit);
}

export function markHit(entries: RecordEntry[], id: string, now: string): RecordEntry[] {
  return entries.map((e) => (e.id === id ? { ...e, hits: e.hits + 1, lastUsedAt: now } : e));
}

export function newRecordId(): string {
  return `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export type { Bench };
