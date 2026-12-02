// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BENCH_ROWS, PINNED_LIMIT, retrieveNode } from '../src/graph/nodes/retrieve';
import type { HearingStateT } from '../src/graph/state';
import { vectorOf } from '../src/lib/similarity';
import { sampleDeps } from './hearingFakes';

async function run(question: string, bench: HearingStateT['bench'], mentionedIds: string[], over = {}) {
  const deps = await sampleDeps(over);
  const qVec = Array.from(vectorOf(deps.rowVectors, 'TC-2004')!); // a Payments test
  const state = { normalized: question, bench, mentionedIds, qVec } as unknown as HearingStateT;
  return { deps, out: await retrieveNode(state, { configurable: { deps } }) };
}

describe('retrieve', () => {
  it('takes top-k rows of the bench kinds, best first', async () => {
    const { out } = await run('Which tests are flaky?', 'Automation', []);
    const ranked = out.evidence!.filter((e) => !e.pinned);
    expect(ranked).toHaveLength(5);
    expect(ranked.every((e) => e.kind === 'test')).toBe(true);
    expect(ranked[0].id).toBe('TC-2004');
    const scores = ranked.map((e) => e.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it('always includes mentioned IDs, even outside the bench kinds', async () => {
    const { out } = await run('Is BUG-77 linked to TC-3002?', 'Automation', ['BUG-77', 'TC-3002', 'BUG-999']);
    expect(out.evidence!.slice(0, 2).map((e) => [e.id, e.mentioned])).toEqual([
      ['BUG-77', true],
      ['TC-3002', true],
    ]);
    expect(out.evidence!.filter((e) => !e.mentioned && !e.pinned)).toHaveLength(5);
    expect(out.evidence!.map((e) => e.id)).not.toContain('BUG-999'); // unknown IDs are ignored
  });

  it('always includes open Blocker/Critical defects and uncovered requirements, on every bench', async () => {
    for (const bench of ['Automation', 'Coverage', 'General'] as const) {
      const { out } = await run('Anything', bench, []);
      // sampleDeps metrics have no match vectors: REQ-104 and REQ-403 are uncovered
      expect(out.evidence!.filter((e) => e.pinned).map((e) => e.id)).toEqual(['BUG-77', 'REQ-104', 'REQ-403']);
    }
    // named in the question → counted once, as mentioned
    const { out } = await run('Is BUG-77 fixed?', 'Defects', ['BUG-77']);
    expect(out.evidence!.filter((e) => e.id === 'BUG-77')).toEqual([expect.objectContaining({ mentioned: true, pinned: false })]);
  });

  it('passes the metrics verbatim', async () => {
    const { out } = await run('Can we release?', 'Risk', []);
    expect(out.metrics).toContain('Pass rate: 86.5% (32 of 37 executed tests passed)');
    expect(out.metrics).toContain('Failed tests (4): TC-1006, TC-2004, TC-3002, TC-6003');
    expect(out.metrics).toContain('Blocked tests (1): TC-2007');
    expect(out.metrics).toContain('Not run tests (3): TC-5002, TC-5003, TC-6005');
    expect(out.metrics).toContain('Open defects (6): Blocker none; Critical BUG-77; Major BUG-73, BUG-74, BUG-78, BUG-81; Minor BUG-80');
    expect(out.metrics).toContain('Uncovered requirements: 10.0% (2 of 20): REQ-104, REQ-403');
  });

  it('drops the lowest-ranked evidence to fit the budget, never metrics, mentioned or pinned rows', async () => {
    const pinnedFull = await run('Which tests fail?', 'Automation', ['TC-3002']);
    const pinnedTiny = await run('Which tests fail?', 'Automation', ['TC-3002'], { budgetTokens: 10 });
    expect(pinnedTiny.out.evidence!.map((e) => e.id)).toEqual(['TC-3002', 'BUG-77', 'REQ-104', 'REQ-403']);
    expect(pinnedFull.out.evidence!.length).toBeGreaterThan(2);

    const full = await run('Is BUG-77 fixed?', 'Risk', ['BUG-77']);
    const tokens = full.out.promptTokens!;
    const tight = await run('Is BUG-77 fixed?', 'Risk', ['BUG-77'], { budgetTokens: tokens - 40 });
    const kept = tight.out.evidence!.map((e) => e.id);
    const all = full.out.evidence!.map((e) => e.id);
    expect(kept.length).toBeLessThan(all.length);
    expect(kept).toEqual(all.slice(0, kept.length)); // lowest-ranked dropped first
    expect(tight.out.dropped).toEqual(all.slice(kept.length).reverse());
    expect(kept).toContain('BUG-77');
    expect(tight.out.metrics).toBe(full.out.metrics);
    expect(tight.out.promptTokens).toBeLessThanOrEqual(tokens - 40);

    const tiny = await run('Is BUG-77 fixed?', 'Risk', ['BUG-77'], { budgetTokens: 10 });
    expect(tiny.out.evidence!.map((e) => e.id)).toEqual(['BUG-77', 'REQ-104', 'REQ-403']);
    expect(tiny.out.metrics).toContain('Pass rate');
  });

  it('limits pinned rows to PINNED_LIMIT, defects first', async () => {
    const deps0 = await sampleDeps();
    const many = Array.from({ length: 15 }, (_, i) => deps0.rows.requirements[i].req_id);
    const { out } = await run('x', 'Automation', [], { metrics: { ...deps0.metrics, uncoveredIds: many } });
    const pinned = out.evidence!.filter((e) => e.pinned).map((e) => e.id);
    expect(pinned).toHaveLength(PINNED_LIMIT);
    expect(pinned[0]).toBe('BUG-77');
  });

  it('focuses each bench on its row kinds', () => {
    expect(BENCH_ROWS).toEqual({
      Coverage: ['requirement', 'test'],
      Defects: ['defect', 'test'],
      Risk: ['requirement', 'test', 'defect'],
      Automation: ['test'],
      General: ['requirement', 'test', 'defect'],
    });
  });
});
