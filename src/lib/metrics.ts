/**
 * Release metrics for the Verdict (Architecture §6.4). Deterministic, no AI.
 * Rates are percentages (0–100), unrounded; the page rounds for display.
 */
import type { Docket } from './docket';
import type { ReleaseRows } from './schemas';

export type Metrics = {
  totalTests: number;
  executed: number;
  passed: number;
  failed: number;
  blocked: number;
  notRun: number;
  /** Pass ÷ executed × 100; 0 when nothing was executed (see notes). */
  pass_rate: number;
  /** Executed ÷ all tests × 100; 0 when there are no tests. */
  execution_rate: number;
  open_blockers: number;
  open_criticals: number;
  openDefects: number;
  totalRequirements: number;
  uncovered: number;
  /** Uncovered requirements ÷ all requirements × 100, from the Docket. */
  uncovered_pct: number;
  /** Row IDs behind the counts (so the AI never has to guess which rows a count means). */
  failedIds: string[];
  blockedIds: string[];
  notRunIds: string[];
  openBlockerIds: string[];
  openCriticalIds: string[];
  openMajorIds: string[];
  openMinorIds: string[];
  uncoveredIds: string[];
  notes: string[];
};

export function computeMetrics(rows: ReleaseRows, docket: Pick<Docket, 'cases' | 'counts' | 'uncoveredPct' | 'inferenceSkipped'>): Metrics {
  const count = (s: string) => rows.tests.filter((t) => t.status === s).length;
  const passed = count('Pass');
  const failed = count('Fail');
  const blocked = count('Blocked');
  const notRun = count('Not Run');
  const totalTests = rows.tests.length;
  const executed = totalTests - notRun;
  const open = rows.defects.filter((d) => d.status === 'Open');
  const testIds = (s: string) => rows.tests.filter((t) => t.status === s).map((t) => t.test_id);
  const openIds = (sev: string) => open.filter((d) => d.severity === sev).map((d) => d.bug_id);
  const notes: string[] = [];

  if (executed === 0) notes.push('No tests executed: pass rate counted as 0%.');
  if (totalTests === 0) notes.push('No tests in this release: execution rate counted as 0%.');
  if (docket.inferenceSkipped) notes.push('Inferred coverage not checked (re-index on Filing): uncovered % may be higher than it should be.');

  return {
    totalTests,
    executed,
    passed,
    failed,
    blocked,
    notRun,
    pass_rate: executed ? (passed / executed) * 100 : 0,
    execution_rate: totalTests ? (executed / totalTests) * 100 : 0,
    open_blockers: open.filter((d) => d.severity === 'Blocker').length,
    open_criticals: open.filter((d) => d.severity === 'Critical').length,
    openDefects: open.length,
    totalRequirements: docket.counts.total,
    uncovered: docket.counts.uncovered,
    uncovered_pct: docket.uncoveredPct,
    failedIds: testIds('Fail'),
    blockedIds: testIds('Blocked'),
    notRunIds: testIds('Not Run'),
    openBlockerIds: openIds('Blocker'),
    openCriticalIds: openIds('Critical'),
    openMajorIds: openIds('Major'),
    openMinorIds: openIds('Minor'),
    uncoveredIds: docket.cases.filter((c) => c.status === 'UNCOVERED').map((c) => c.req.req_id),
    notes,
  };
}
