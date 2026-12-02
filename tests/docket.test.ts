// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildDocket } from '../src/lib/docket';
import { validateRelease } from '../src/lib/csv';
import type { ReleaseRows, VectorBlock } from '../src/lib/schemas';
import { sampleFiles } from './helpers';

const REQ = `req_id,module,title,description,priority
REQ-1,Login,Explicit and passing,,P2
REQ-2,Cart,Inferred from unlinked test,,P2
REQ-3,Cart,Uncovered,,P1
REQ-4,Pay,All tests not passing,,P1
REQ-5,Pay,Open defect,,P3
REQ-6,Pay,Closed defect only,,P3
REQ-7,Pay,Some tests pass,,P2
`;
const TESTS = `test_id,req_ids,module,title,type,status,last_run,flaky
TC-1,REQ-1,Login,Logs in,auto,Pass,,N
TC-4,REQ-4,Pay,Pays,auto,Fail,,N
TC-5,REQ-4,Pay,Pays again,manual,Not Run,,N
TC-6,REQ-5,Pay,Pays thrice,auto,Pass,,N
TC-7,REQ-6,Pay,Pays four,auto,Pass,,N
TC-8,REQ-7,Pay,Pays five,auto,Fail,,N
TC-10,REQ-7,Pay,Pays six,auto,Pass,,N
TC-9,,Cart,Unlinked cart test,auto,Pass,,N
TC-11,,Cart,Unrelated unlinked test,auto,Blocked,,N
`;
const DEFECTS = `bug_id,module,title,severity,status,req_ids,test_ids
BUG-1,Pay,Payment fails,Critical,Open,REQ-5,TC-6
BUG-2,Pay,Old bug,Major,Fixed,REQ-6,TC-7
`;

function fixture(): ReleaseRows {
  const r = validateRelease({ requirements: REQ, tests: TESTS, defects: DEFECTS });
  expect(r.errors).toEqual([]);
  return r.rows;
}

/** 3-dim unit match vectors: REQ-2 ≈ TC-9 (0.9); REQ-3 identical to linked TC-1 but far from unlinked tests. */
function vectors(): VectorBlock {
  const v: Record<string, number[]> = {
    'REQ-1': [1, 0, 0],
    'REQ-2': [0, 1, 0],
    'REQ-3': [1, 0, 0],
    'TC-1': [1, 0, 0],
    'TC-9': [0, 0.9, Math.sqrt(1 - 0.81)],
    'TC-11': [0.5, 0, Math.sqrt(0.75)],
  };
  const ids = Object.keys(v);
  return { ids, dims: 3, data: Float32Array.from(ids.flatMap((id) => v[id])) };
}

const byId = (d: ReturnType<typeof buildDocket>) => Object.fromEntries(d.cases.map((c) => [c.req.req_id, c]));

describe('Docket', () => {
  it('classifies explicit, inferred, uncovered and at-risk cases', () => {
    const d = buildDocket(fixture(), vectors());
    const c = byId(d);

    expect([c['REQ-1'].status, c['REQ-1'].coverage]).toEqual(['COVERED', 'explicit']);

    expect([c['REQ-2'].status, c['REQ-2'].coverage]).toEqual(['COVERED', 'inferred']);
    expect(c['REQ-2'].tests.map((t) => t.test_id)).toEqual(['TC-9']);
    expect(c['REQ-2'].bestMatch!.score).toBeCloseTo(0.9);
    expect(c['REQ-2'].reasons[0]).toBe('No test linked; inferred from TC-9 (similarity 0.90).');

    // identical to TC-1, but TC-1 is linked to REQ-1: explicit links win
    expect([c['REQ-3'].status, c['REQ-3'].coverage]).toEqual(['UNCOVERED', 'none']);
    expect(c['REQ-3'].bestMatch).toEqual({ testId: 'TC-11', score: expect.closeTo(0.5) });
    expect(c['REQ-3'].reasons[0]).toBe('No test linked; closest unlinked test TC-11 scored 0.50 (below 0.75).');

    expect([c['REQ-4'].status, c['REQ-4'].atRiskTests, c['REQ-4'].atRiskDefect]).toEqual(['AT RISK', true, false]);
    expect(c['REQ-4'].reasons).toEqual(['All covering tests are not passing: TC-4 Fail, TC-5 Not Run.']);

    expect([c['REQ-5'].status, c['REQ-5'].atRiskTests, c['REQ-5'].atRiskDefect]).toEqual(['AT RISK', false, true]);
    expect(c['REQ-5'].reasons).toEqual(['Open defect BUG-1 (Critical): Payment fails.']);

    expect(c['REQ-6'].status).toBe('COVERED'); // only a Fixed defect
    expect(c['REQ-7'].status).toBe('COVERED'); // one failing, one passing test
  });

  it('computes uncovered_pct and counts', () => {
    const d = buildDocket(fixture(), vectors());
    expect(d.counts).toEqual({ total: 7, explicit: 5, inferred: 1, uncovered: 1, atRisk: 2 });
    expect(d.uncoveredPct).toBeCloseTo((1 / 7) * 100);
    expect(d.inferenceSkipped).toBe(false);
  });

  it('sorts P1 first, then UNCOVERED, AT RISK, COVERED', () => {
    const d = buildDocket(fixture(), vectors());
    expect(d.cases.map((c) => c.req.req_id)).toEqual(['REQ-3', 'REQ-4', 'REQ-1', 'REQ-2', 'REQ-7', 'REQ-5', 'REQ-6']);
    expect(d.open.map((c) => c.req.req_id)).toEqual(['REQ-3', 'REQ-4', 'REQ-5']);
  });

  it('marks an inferred test that is not passing as AT RISK', () => {
    const rows = fixture();
    rows.tests.find((t) => t.test_id === 'TC-9')!.status = 'Fail';
    const c = byId(buildDocket(rows, vectors()));
    expect([c['REQ-2'].status, c['REQ-2'].coverage, c['REQ-2'].atRiskTests]).toEqual(['AT RISK', 'inferred', true]);
  });

  it('respects the threshold boundary', () => {
    expect(byId(buildDocket(fixture(), vectors(), 0.89))['REQ-2'].coverage).toBe('inferred');
    expect(byId(buildDocket(fixture(), vectors(), 0.91))['REQ-2'].coverage).toBe('none');
  });

  it('uses 0.75 as the default threshold', () => {
    expect(buildDocket(fixture(), vectors()).threshold).toBe(0.75);
    // 0.80 passes 0.75; 0.70 would not
    const v = vectors();
    v.data.set([0, 0.8, 0.6], v.ids.indexOf('TC-9') * 3);
    expect(byId(buildDocket(fixture(), v))['REQ-2'].coverage).toBe('inferred');
    v.data.set([0, 0.7, Math.sqrt(0.51)], v.ids.indexOf('TC-9') * 3);
    expect(byId(buildDocket(fixture(), v))['REQ-2'].coverage).toBe('none');
  });

  it('treats an empty match block as checked (no unlinked tests)', () => {
    const d = buildDocket(fixture(), { ids: [], dims: 0, data: new Float32Array() });
    expect(d.inferenceSkipped).toBe(false);
    expect(byId(d)['REQ-2'].reasons).toEqual(['No test linked.']);
  });

  it('skips inference without vectors', () => {
    const d = buildDocket(fixture());
    expect(d.inferenceSkipped).toBe(true);
    expect(byId(d)['REQ-2'].status).toBe('UNCOVERED');
    expect(byId(d)['REQ-2'].reasons).toEqual(['No test linked.']);
    expect(d.counts.uncovered).toBe(2);
  });

  it('finds the deliberate cases in the Northwind Pay sample', () => {
    const rows = validateRelease(sampleFiles()).rows;
    const c = byId(buildDocket(rows));
    expect([c['REQ-104'].status, c['REQ-104'].req.priority]).toEqual(['UNCOVERED', 'P1']);
    expect([c['REQ-301'].status, c['REQ-301'].atRiskDefect]).toEqual(['AT RISK', true]);
    expect(c['REQ-301'].openDefects.map((x) => x.bug_id)).toContain('BUG-77');
    expect([c['REQ-502'].status, c['REQ-502'].atRiskTests]).toEqual(['AT RISK', true]);
    // without vectors REQ-403 is uncovered; with them TC-4004 is its only candidate
    expect(c['REQ-403'].status).toBe('UNCOVERED');
  });
});
