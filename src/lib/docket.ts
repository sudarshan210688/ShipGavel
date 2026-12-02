/**
 * Docket (Architecture §6.5, F9): which requirements are uncovered or at risk. Deterministic.
 *
 *   1. Explicit link (tests.req_ids)                      → covered
 *   2. No link → best match among unlinked tests ≥ threshold → covered (inferred, labelled)
 *                                          else           → UNCOVERED
 *   3. Covered but all covering tests Fail/Blocked/Not Run → AT RISK
 *   4. Open defect linked                                 → AT RISK (defect)
 *
 * Inferred matches only consider tests with no req_ids: a test explicitly linked to
 * another requirement is not reused (explicit links win). Similarity uses the
 * title/description "match" vectors stored at Filing (no ID or tag layout), so the
 * Docket needs no model. The threshold comes from config (`inferredThreshold`).
 */
import type { DefectRow, ReleaseRows, RequirementRow, TestRow, VectorBlock } from './schemas';
import { topK, vectorOf } from './similarity';

/** Default; the app passes `config.inferredThreshold`. */
export const INFERRED_THRESHOLD = 0.75;

export type CaseStatus = 'UNCOVERED' | 'AT RISK' | 'COVERED';
export type Coverage = 'explicit' | 'inferred' | 'none';

export interface DocketCase {
  req: RequirementRow;
  status: CaseStatus;
  coverage: Coverage;
  /** Tests covering the requirement: linked ones, or the inferred one. */
  tests: TestRow[];
  /** Open defects linked to the requirement. */
  openDefects: DefectRow[];
  /** Best unlinked-test match (inferred or below threshold), when vectors exist. */
  bestMatch?: { testId: string; score: number };
  atRiskTests: boolean;
  atRiskDefect: boolean;
  reasons: string[];
}

export interface Docket {
  /** All requirements, sorted: P1 first, then UNCOVERED, AT RISK, COVERED, then ID. */
  cases: DocketCase[];
  /** UNCOVERED and AT RISK cases, same order. */
  open: DocketCase[];
  counts: { total: number; explicit: number; inferred: number; uncovered: number; atRisk: number };
  /** Uncovered requirements / total × 100 (0 when there are no requirements). */
  uncoveredPct: number;
  /** True when no match vectors were available, so inferred coverage was not checked. */
  inferenceSkipped: boolean;
  threshold: number;
}

const NOT_PASSING: ReadonlySet<TestRow['status']> = new Set(['Fail', 'Blocked', 'Not Run']);
const PRIORITY_ORDER: Record<RequirementRow['priority'], number> = { P1: 0, P2: 1, P3: 2 };
const STATUS_ORDER: Record<CaseStatus, number> = { UNCOVERED: 0, 'AT RISK': 1, COVERED: 2 };

export const fmtScore = (s: number) => s.toFixed(2);

export function buildDocket(rows: ReleaseRows, matchVectors?: VectorBlock, threshold = INFERRED_THRESHOLD): Docket {
  const testsById = new Map(rows.tests.map((t) => [t.test_id, t]));
  const unlinked = new Set(rows.tests.filter((t) => t.req_ids.length === 0).map((t) => t.test_id));
  const vectors = matchVectors;
  const canInfer = !!vectors;

  const cases = rows.requirements.map((req): DocketCase => {
    const linked = rows.tests.filter((t) => t.req_ids.includes(req.req_id));
    const openDefects = rows.defects.filter((d) => d.status === 'Open' && d.req_ids.includes(req.req_id));
    const reasons: string[] = [];

    let coverage: Coverage = linked.length ? 'explicit' : 'none';
    let tests = linked;
    let bestMatch: DocketCase['bestMatch'];

    if (!linked.length && canInfer) {
      const q = vectorOf(vectors!, req.req_id);
      const best = q ? topK(q, vectors!, 1, (id) => unlinked.has(id))[0] : undefined;
      if (best) {
        bestMatch = { testId: best.id, score: best.score };
        if (best.score >= threshold) {
          coverage = 'inferred';
          tests = [testsById.get(best.id)!];
        }
      }
    }

    if (coverage === 'none') {
      reasons.push(
        bestMatch
          ? `No test linked; closest unlinked test ${bestMatch.testId} scored ${fmtScore(bestMatch.score)} (below ${fmtScore(threshold)}).`
          : 'No test linked.',
      );
    } else if (coverage === 'inferred') {
      reasons.push(`No test linked; inferred from ${bestMatch!.testId} (similarity ${fmtScore(bestMatch!.score)}).`);
    }

    const atRiskTests = coverage !== 'none' && tests.every((t) => NOT_PASSING.has(t.status));
    if (atRiskTests) {
      reasons.push(`All covering tests are not passing: ${tests.map((t) => `${t.test_id} ${t.status}`).join(', ')}.`);
    }
    const atRiskDefect = openDefects.length > 0;
    for (const d of openDefects) reasons.push(`Open defect ${d.bug_id} (${d.severity}): ${d.title}.`);

    const status: CaseStatus = coverage === 'none' ? 'UNCOVERED' : atRiskTests || atRiskDefect ? 'AT RISK' : 'COVERED';
    return { req, status, coverage, tests, openDefects, bestMatch, atRiskTests, atRiskDefect, reasons };
  });

  cases.sort(
    (a, b) =>
      PRIORITY_ORDER[a.req.priority] - PRIORITY_ORDER[b.req.priority] ||
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      a.req.req_id.localeCompare(b.req.req_id),
  );

  const uncovered = cases.filter((c) => c.status === 'UNCOVERED').length;
  return {
    cases,
    open: cases.filter((c) => c.status !== 'COVERED'),
    counts: {
      total: cases.length,
      explicit: cases.filter((c) => c.coverage === 'explicit').length,
      inferred: cases.filter((c) => c.coverage === 'inferred').length,
      uncovered,
      atRisk: cases.filter((c) => c.status === 'AT RISK').length,
    },
    uncoveredPct: cases.length ? (uncovered / cases.length) * 100 : 0,
    inferenceSkipped: !canInfer,
    threshold,
  };
}
