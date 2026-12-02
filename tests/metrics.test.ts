// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateRelease } from '../src/lib/csv';
import { buildDocket } from '../src/lib/docket';
import { computeMetrics } from '../src/lib/metrics';
import type { ReleaseRows, VectorBlock } from '../src/lib/schemas';
import { sampleFiles } from './helpers';

export function goFixtureRows(): ReleaseRows {
  const read = (k: string) => readFileSync(resolve(__dirname, `fixtures/go-release/${k}.csv`), 'utf8');
  const r = validateRelease({ requirements: read('requirements'), tests: read('tests'), defects: read('defects') });
  expect(r.errors).toEqual([]);
  return r.rows;
}

/** Match vectors where REQ-403 and TC-4004 are identical (inferred) and REQ-104 is unrelated. */
const sampleMatch: VectorBlock = { ids: ['REQ-104', 'REQ-403', 'TC-4004'], dims: 2, data: Float32Array.from([0, 1, 1, 0, 1, 0]) };

describe('metrics', () => {
  it('matches the hand calculation for the Northwind Pay sample', () => {
    const rows = validateRelease(sampleFiles()).rows;
    const m = computeMetrics(rows, buildDocket(rows, sampleMatch));
    // 40 tests: 32 Pass, 4 Fail, 1 Blocked, 3 Not Run → 37 executed
    expect([m.totalTests, m.passed, m.failed, m.blocked, m.notRun, m.executed]).toEqual([40, 32, 4, 1, 3, 37]);
    expect(m.pass_rate).toBeCloseTo((32 / 37) * 100); // 86.49%
    expect(m.execution_rate).toBeCloseTo((37 / 40) * 100); // 92.5%
    // Open defects: BUG-73, 74, 78, 81 (Major), BUG-77 (Critical), BUG-80 (Minor)
    expect([m.open_blockers, m.open_criticals, m.openDefects]).toEqual([0, 1, 6]);
    // REQ-104 uncovered; REQ-403 inferred → 1 / 20
    expect([m.uncovered, m.totalRequirements]).toEqual([1, 20]);
    expect(m.uncovered_pct).toBeCloseTo(5);
    expect(m.notes).toEqual([]);
    expect(m.failedIds).toEqual(['TC-1006', 'TC-2004', 'TC-3002', 'TC-6003']);
    expect([m.blockedIds, m.notRunIds]).toEqual([['TC-2007'], ['TC-5002', 'TC-5003', 'TC-6005']]);
    expect([m.openBlockerIds, m.openCriticalIds, m.openMinorIds]).toEqual([[], ['BUG-77'], ['BUG-80']]);
    expect(m.openMajorIds).toEqual(['BUG-73', 'BUG-74', 'BUG-78', 'BUG-81']);
    expect(m.uncoveredIds).toEqual(['REQ-104']);
  });

  it('lists IDs in the METRICS text, capped at the limit', async () => {
    const { idList, metricsText } = await import('../src/lib/prompts');
    expect(idList([])).toBe('none');
    expect(idList(['A', 'B', 'C'], 2)).toBe('A, B, and 1 more');
    const rows = validateRelease(sampleFiles()).rows;
    expect(metricsText(computeMetrics(rows, buildDocket(rows, sampleMatch)))).toContain('Uncovered requirements: 5.0% (1 of 20): REQ-104');
  });

  it('notes when inferred coverage was not checked', () => {
    const rows = validateRelease(sampleFiles()).rows;
    const m = computeMetrics(rows, buildDocket(rows));
    expect(m.uncovered_pct).toBeCloseTo(10); // REQ-104 and REQ-403
    expect(m.notes[0]).toMatch(/Inferred coverage not checked/);
  });

  it('counts the GO fixture as 96% pass, 4% uncovered, 1 open Critical', () => {
    const rows = goFixtureRows();
    const m = computeMetrics(rows, buildDocket(rows, { ids: [], dims: 0, data: new Float32Array() }));
    expect(m.pass_rate).toBeCloseTo(96);
    expect(m.execution_rate).toBe(100);
    expect(m.uncovered_pct).toBeCloseTo(4);
    expect([m.open_blockers, m.open_criticals]).toEqual([0, 1]);
  });

  it('defines 0% when nothing was executed or there are no tests', () => {
    const rows = validateRelease(sampleFiles()).rows;
    rows.tests = rows.tests.map((t) => ({ ...t, status: 'Not Run' as const }));
    const m = computeMetrics(rows, buildDocket(rows, sampleMatch));
    expect([m.executed, m.pass_rate, m.execution_rate]).toEqual([0, 0, 0]);
    expect(m.notes).toContain('No tests executed: pass rate counted as 0%.');

    rows.tests = [];
    const empty = computeMetrics(rows, buildDocket(rows, sampleMatch));
    expect([empty.pass_rate, empty.execution_rate]).toEqual([0, 0]);
    expect(empty.notes).toContain('No tests in this release: execution rate counted as 0%.');
  });

  it('counts only Open defects (not Fixed, Closed or Deferred)', () => {
    const rows = validateRelease(sampleFiles()).rows;
    rows.defects = rows.defects.map((d) => ({ ...d, severity: 'Blocker' as const, status: d.bug_id === 'BUG-77' ? ('Open' as const) : ('Deferred' as const) }));
    const m = computeMetrics(rows, buildDocket(rows, sampleMatch));
    expect([m.open_blockers, m.open_criticals, m.openDefects]).toEqual([1, 0, 1]);
  });
});
