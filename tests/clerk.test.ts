// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { boostedBenches, exemplarList, exemplarVectors, routeQuestion, resetExemplarCache, type ExemplarVector } from '../src/lib/clerk';
import { BENCHES, EXEMPLARS, type Bench } from '../src/lib/clerk.exemplars';

const DIMS = 5;
const unit = (v: number[]) => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};
const axis = (b: Bench) => BENCHES.indexOf(b);
/** Each bench's exemplars point along its own axis. */
const exemplars: ExemplarVector[] = exemplarList().map((e) => ({ ...e, vector: Array.from({ length: DIMS }, (_, i) => (i === axis(e.bench) ? 1 : 0)) }));
/** A query mostly along one bench axis with some weight on another. */
const q = (main: Bench, mainW: number, other?: Bench, otherW = 0) => {
  const v = Array(DIMS).fill(0);
  v[axis(main)] = mainW;
  if (other) v[axis(other)] = otherW;
  return unit(v.map((x) => x || 0.01));
};
const opts = { threshold: 0.55, margin: 0.03 };

describe('Clerk', () => {
  it('has 6–8 exemplars for each of the 5 benches', () => {
    for (const b of BENCHES) expect(EXEMPLARS[b].length).toBeGreaterThanOrEqual(6), expect(EXEMPLARS[b].length).toBeLessThanOrEqual(8);
  });

  it.each([
    ['Can we release Payments?', 'Risk', []],
    ['Which tests are flaky?', 'Automation', []],
    ['Is BUG-77 fixed?', 'Defects', ['BUG-77']],
    ['Which P1 requirements have no tests?', 'Coverage', []],
  ] as const)('routes "%s" to %s', (question, bench, ids) => {
    const r = routeQuestion(q(bench, 0.9, 'General', 0.3), exemplars, question, [...ids], opts);
    expect(r.bench).toBe(bench);
    expect(r.reason).toBe('best');
    expect(r.boosted).toContain(bench);
  });

  it('sends a low-scoring question ("Hi") to General', () => {
    const r = routeQuestion(unit([0.3, 0.3, 0.3, 0.3, 0.3]), exemplars, 'Hi', [], opts);
    expect(r.score).toBeLessThan(0.55);
    expect([r.bench, r.reason]).toEqual(['General', 'below-threshold']);
  });

  it('routes a General exemplar match to General', () => {
    expect(routeQuestion(q('General', 1), exemplars, 'Hello', [], opts).bench).toBe('General');
  });

  it('sends a near-tie (margin < 0.03) to General', () => {
    // Risk and Defects equal, no keywords → tie
    const r = routeQuestion(q('Risk', 0.7, 'Defects', 0.7), exemplars, 'What about this?', [], opts);
    expect([r.bench, r.reason]).toEqual(['General', 'small-margin']);
  });

  it('lets the keyword boost (+0.05) break a near-tie', () => {
    const r = routeQuestion(q('Risk', 0.7, 'Defects', 0.7), exemplars, 'Is the defect list complete?', [], opts);
    expect(r.bench).toBe('Defects');
    expect(r.scores.Defects - r.scores.Risk).toBeCloseTo(0.05);
  });

  it('boosts by mentioned ID type', () => {
    expect(boostedBenches('What about this one?', ['BUG-1'])).toEqual(['Defects']);
    expect(boostedBenches('Status of TC-1?', ['TC-1'])).toEqual(['Automation']);
    expect(boostedBenches('Status of REQ-1?', ['REQ-1'])).toEqual(['Coverage']);
    expect(boostedBenches('Hi', [])).toEqual([]);
  });

  it('applies the configured threshold and margin', () => {
    const v = q('Risk', 0.9, 'Defects', 0.5);
    expect(routeQuestion(v, exemplars, 'x', [], opts).bench).toBe('Risk');
    expect(routeQuestion(v, exemplars, 'x', [], { threshold: 0.95, margin: 0.03 }).bench).toBe('General');
    expect(routeQuestion(v, exemplars, 'x', [], { threshold: 0.55, margin: 0.5 }).bench).toBe('General');
  });

  it('embeds the exemplars once per model and session', async () => {
    resetExemplarCache();
    let calls = 0;
    const embed = async (texts: string[]) => (calls++, texts.map(() => [1, 0]));
    const a = await exemplarVectors('m1', embed);
    await exemplarVectors('m1', embed);
    expect(calls).toBe(1);
    expect(a).toHaveLength(exemplarList().length);
    await exemplarVectors('m2', embed);
    expect(calls).toBe(2);
  });
});
