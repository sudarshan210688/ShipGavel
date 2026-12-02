// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { RECORD_LIMIT, isCurrent, keyTokens, lookupRecord, markHit, statusWords, upsertRecord, type RecordContext, type RecordEntry } from '../src/lib/record';

const MODULES = ['Login', 'Payments', 'Refunds', 'Cart', 'Notifications', 'Accounts'];
const ctx: RecordContext = { releaseId: 'r', dataHash: 'h1', caseFileVer: 2, embedModelId: 'm', inferredThreshold: 0.75, rulesKey: 'rules-a' };
const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v));

function entry(question: string, vec: number[], over: Partial<RecordEntry> = {}): RecordEntry {
  return {
    id: `e-${question}`,
    question,
    qVec: unit(vec),
    mentionedIds: (question.match(/\b(REQ|TC|BUG)-\d+\b/g) ?? []).map((x) => x.toUpperCase()),
    keyTokens: keyTokens(question, MODULES),
    statusWords: statusWords(question),
    bench: 'Risk',
    benchScore: 0.9,
    answer: `answer to ${question}`,
    sources: [],
    ...ctx,
    createdAt: '2026-12-02T10:00:00Z',
    lastUsedAt: '2026-12-02T10:00:00Z',
    hits: 0,
    sentences: [{ text: 'checked', tag: 'supported' }],
    ...over,
  };
}
const query = (question: string, vec: number[]) => ({
  qVec: unit(vec),
  mentionedIds: (question.match(/\b(REQ|TC|BUG)-\d+\b/g) ?? []).map((x) => x.toUpperCase()),
  keyTokens: keyTokens(question, MODULES),
  statusWords: statusWords(question),
});

describe('Record', () => {
  it('extracts key tokens and status words', () => {
    expect(keyTokens('Which P1 Critical bugs block Payments and refunds?', MODULES)).toEqual(['critical', 'p1', 'payments', 'refunds']);
    expect(keyTokens('Any blockers?', MODULES)).toEqual(['blocker']);
    expect(statusWords('Which tests failed or were not run, and which bugs are fixed?')).toEqual(['fail', 'fixed', 'not run']);
    expect(statusWords('Is it passing?')).toEqual(['pass']);
  });

  it('HIT: similar question, same IDs, tokens and status words', () => {
    const e = entry('Can we release Payments?', [1, 0.1]);
    const r = lookupRecord([e], query('Is Payments ready to ship?', [1, 0.12]), ctx, 0.92);
    expect(r.hit?.id).toBe(e.id);
    expect(r.score).toBeGreaterThan(0.99);
  });

  it('the Record threshold from Settings decides: 0.95 match is a HIT at 0.92, a MISS at 0.99', () => {
    const e = entry('Can we release Payments?', [1, 0]);
    const q = query('Is Payments ready to ship?', [0.95, Math.sqrt(1 - 0.95 ** 2)]);
    expect(lookupRecord([e], q, ctx, 0.92).hit?.id).toBe(e.id);
    const miss = lookupRecord([e], q, ctx, 0.99);
    expect(miss.hit).toBeUndefined();
    expect(miss.closest?.score).toBeCloseTo(0.95);
  });

  it('never reuses answers saved before the Evidence check (no tags)', () => {
    const old = entry('Can we release Payments?', [1, 0], { sentences: undefined });
    expect(lookupRecord([old], query('Can we release Payments?', [1, 0]), ctx, 0.92)).toEqual({});
  });

  it('MISS below the threshold, but reports the closest', () => {
    const r = lookupRecord([entry('Can we release Payments?', [1, 0])], query('Can we release Payments?', [1, 1]), ctx, 0.92);
    expect(r.hit).toBeUndefined();
    expect(r.closest?.score).toBeCloseTo(Math.SQRT1_2);
  });

  it('MISS when mentioned IDs differ (BUG-77 vs BUG-78)', () => {
    const r = lookupRecord([entry('Is BUG-77 blocking?', [1, 0])], query('Is BUG-78 blocking?', [1, 0]), ctx, 0.92);
    expect(r.hit).toBeUndefined();
    expect(r.closest?.guardFailed).toBe('ids');
  });

  it('MISS when key tokens differ (P1 vs P2, Payments vs Refunds)', () => {
    expect(lookupRecord([entry('Which P1 requirements have no tests?', [1, 0])], query('Which P2 requirements have no tests?', [1, 0]), ctx, 0.92).closest?.guardFailed).toBe('tokens');
    expect(lookupRecord([entry('Can we release Payments?', [1, 0])], query('Can we release Refunds?', [1, 0]), ctx, 0.92).hit).toBeUndefined();
  });

  it('MISS when status words differ (failed vs blocked)', () => {
    const r = lookupRecord([entry('Which tests failed?', [1, 0])], query('Which tests are blocked?', [1, 0]), ctx, 0.92);
    expect(r.closest?.guardFailed).toBe('status');
  });

  it('invalidates on dataHash, caseFileVer, model, inference threshold; rules only for Risk', () => {
    const risk = entry('Can we release Payments?', [1, 0]);
    const defects = entry('Is BUG-77 fixed?', [1, 0], { bench: 'Defects' });
    expect(isCurrent(risk, ctx)).toBe(true);
    for (const change of [{ dataHash: 'h2' }, { caseFileVer: 3 }, { embedModelId: 'm2' }, { inferredThreshold: 0.8 }, { releaseId: 'r2' }]) {
      expect(isCurrent(risk, { ...ctx, ...change })).toBe(false);
      expect(isCurrent(defects, { ...ctx, ...change })).toBe(false);
    }
    expect(isCurrent(risk, { ...ctx, rulesKey: 'rules-b' })).toBe(false);
    expect(isCurrent(defects, { ...ctx, rulesKey: 'rules-b' })).toBe(true);
    expect(lookupRecord([risk], query('Can we release Payments?', [1, 0]), { ...ctx, caseFileVer: 3 }, 0.92).hit).toBeUndefined();
  });

  it('keeps the newest RECORD_LIMIT entries by last use and drops stale ones on write', () => {
    let list: RecordEntry[] = [entry('stale', [1, 0], { dataHash: 'old' })];
    for (let i = 0; i < RECORD_LIMIT + 5; i++) {
      const t = new Date(Date.UTC(2026, 11, 2, 0, 0, i)).toISOString();
      list = upsertRecord(list, entry(`q${i}`, [1, 0], { lastUsedAt: t }), ctx);
    }
    expect(list).toHaveLength(RECORD_LIMIT);
    expect(list.some((e) => e.question === 'stale')).toBe(false);
    expect(list.some((e) => e.question === 'q0')).toBe(false); // least recently used gone
    // a hit refreshes last use so the entry survives
    const used = markHit(list, list.at(-1)!.id, '2099-01-01T00:00:00Z');
    expect(used.find((e) => e.hits === 1)!.lastUsedAt).toBe('2099-01-01T00:00:00Z');
    expect(upsertRecord(used, entry('new', [1, 0], { lastUsedAt: '2026-12-03T00:00:00Z' }), ctx).some((e) => e.hits === 1)).toBe(true);
  });
});
