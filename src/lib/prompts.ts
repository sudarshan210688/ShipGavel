/**
 * Prompts (Architecture §6.3.5), ICEPOT-structured: Instruction, Context, Example, Persona,
 * Output format, Tone. The shared rules are the system message for every bench.
 * Templates use LangChain f-strings: literal braces must not appear in the text.
 */
import { ChatPromptTemplate } from '@langchain/core/prompts';
import type { Bench } from './clerk.exemplars';
import type { DocketCase } from './docket';
import type { Metrics } from './metrics';
import { defectText, requirementText, testText } from './indexer';

export const SYSTEM_RULES = `Persona: You are the clerk of a release readiness court. You report facts from the release record; you do not judge.
Rules:
- Use only the facts in the blocks you are given. Do not use outside knowledge about this product.
- Cite the row ID (for example REQ-101, TC-2004, BUG-77) in every sentence. For a figure taken from METRICS, cite METRICS; for a team decision or note, cite CASE FILE.
- One fact per sentence.
- Never say whether the release should ship. Do not write GO, NO-GO or a verdict.
- If a fact you need is not in the blocks, write: No evidence on record.
Tone: plain, short and factual. No greetings, no filler.`;

export const DOCKET_TEMPLATE = `Instruction: Explain why this open case matters for the release, then suggest 2 to 3 tests that would close it.

Context:
REQUIREMENT:
{requirement}
STATUS: {status}
REASONS:
{reasons}
COVERING TESTS:
{tests}
OPEN DEFECTS:
{defects}

Example of the expected shape (IDs and facts are placeholders):
Why it matters: <ID> is a P1 requirement with no test on record, so a failure in it would reach users unnoticed.
Suggested tests:
1. <ID>: <short test title>
2. <ID>: <short test title>

Output format:
Why it matters: 1 to 2 sentences, each citing {reqId}.
Suggested tests: a numbered list of 2 to 3 tests, each line starting with {reqId}: and a short test title.`;

export const docketPrompt = ChatPromptTemplate.fromMessages([
  ['system', SYSTEM_RULES],
  ['human', DOCKET_TEMPLATE],
]);

export function docketInputs(c: DocketCase): Record<string, string> {
  const status = [
    c.status,
    c.coverage === 'inferred' ? 'coverage inferred' : undefined,
    c.atRiskTests ? 'tests not passing' : undefined,
    c.atRiskDefect ? 'open defect' : undefined,
  ]
    .filter(Boolean)
    .join(', ');
  return {
    reqId: c.req.req_id,
    requirement: requirementText(c.req),
    status,
    reasons: c.reasons.map((r) => `- ${r}`).join('\n'),
    tests: c.tests.length ? c.tests.map((t) => `- ${testText(t)}`).join('\n') : '- None',
    defects: c.openDefects.length ? c.openDefects.map((d) => `- ${defectText(d)}`).join('\n') : '- None',
  };
}

/* ---------------- Hearing benches (Architecture §6.3.5) ---------------- */

export const BENCH_FOCUS: Record<Bench, string> = {
  Coverage: 'Focus on traceability: which requirements are covered by tests, which are not, and where the gaps are.',
  Defects: 'Focus on defects: their status and severity, and the requirements and tests they affect.',
  Risk: 'Focus on release risk: what is failing, open or untested, and what would have to change to lower the risk. Do not give a verdict; the Verdict page decides.',
  Automation: 'Focus on test execution health: automated and manual tests, failing, blocked and not-run tests, and flaky tests.',
  General: 'Give a short, factual answer. If the question is a greeting or is not about this release, reply in one sentence and suggest a question about the release.',
};

/** Shared template; the bench changes only the focus line. `strictness` is empty until the Evidence retry (P7). */
export const HEARING_TEMPLATE = `Instruction: Answer the question using only the METRICS, EVIDENCE and CASE FILE blocks. {focus}
{strictness}
Context:
QUESTION: {question}
METRICS:
{metrics}
EVIDENCE:
{evidence}
CASE FILE (decisions and notes recorded by the team):
{caseFile}
EARLIER IN THIS HEARING (only to understand the question; take facts only from the blocks above):
{history}

Example of the expected shape (IDs and facts are placeholders):
<ID> is still Open with severity Critical, and it affects <ID>.
The pass rate is 90.0% (METRICS).

Output format: 2 to 6 short sentences in plain text, no headings, no tables. Every sentence cites at least one row ID, METRICS or CASE FILE. Answer in the language of the question.`;

/** Added on the one retry after a low-quality answer (Architecture §6.3.5). */
export const STRICT_RETRY = `STRICT: Your previous answer had statements that are not in the blocks. Write only sentences that restate a row, a METRICS line or a CASE FILE entry. Copy IDs, numbers, severities and statuses exactly. If the blocks do not answer the question, write: No evidence on record.`;

export function hearingPrompt(bench: Bench) {
  return ChatPromptTemplate.fromMessages([
    ['system', SYSTEM_RULES],
    ['human', HEARING_TEMPLATE.replace('{focus}', BENCH_FOCUS[bench].replace(/[{}]/g, ''))],
  ]);
}

/** Longest ID list per METRICS line; the rest is summarised so METRICS stays small. */
export const METRICS_ID_LIMIT = 20;

export function idList(ids: string[], limit = METRICS_ID_LIMIT): string {
  if (!ids.length) return 'none';
  const shown = ids.slice(0, limit).join(', ');
  return ids.length > limit ? `${shown}, and ${ids.length - limit} more` : shown;
}

/**
 * Metrics as fixed lines, passed to the model verbatim (never trimmed by the token budget).
 * Every count carries its row IDs, so the model never has to guess which rows a count means.
 */
export function metricsText(m: Metrics): string {
  return [
    `Pass rate: ${m.pass_rate.toFixed(1)}% (${m.passed} of ${m.executed} executed tests passed)`,
    `Execution rate: ${m.execution_rate.toFixed(1)}% (${m.executed} of ${m.totalTests} tests executed)`,
    `Failed tests (${m.failed}): ${idList(m.failedIds)}`,
    `Blocked tests (${m.blocked}): ${idList(m.blockedIds)}`,
    `Not run tests (${m.notRun}): ${idList(m.notRunIds)}`,
    `Open defects (${m.openDefects}): Blocker ${idList(m.openBlockerIds)}; Critical ${idList(m.openCriticalIds)}; Major ${idList(m.openMajorIds)}; Minor ${idList(m.openMinorIds)}`,
    `Uncovered requirements: ${m.uncovered_pct.toFixed(1)}% (${m.uncovered} of ${m.totalRequirements}): ${idList(m.uncoveredIds)}`,
  ].join('\n');
}
