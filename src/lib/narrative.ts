/**
 * Verdict narrative (Architecture §6.4, T7.10): the AI explains a verdict that the rules already
 * decided, from the metrics, the criteria and the top risks. Its sentences then go through the
 * same Evidence check as Hearing answers.
 */
import { ChatPromptTemplate } from '@langchain/core/prompts';
import type { Docket } from './docket';
import { defectText, requirementText } from './indexer';
import type { Metrics } from './metrics';
import { metricsText } from './prompts';
import type { Evaluation } from './rules';
import { formatMetric } from './rules';
import type { ReleaseRows } from './schemas';

export const NARRATIVE_RISKS = 6;

export const NARRATIVE_SYSTEM = `Persona: You are the clerk of a release readiness court. You explain a verdict that fixed rules have already decided.
Rules:
- Use only the facts in the blocks you are given.
- State the verdict exactly as given. Never suggest, argue for or imply a different verdict.
- Cite METRICS, CRITERIA or a row ID (for example BUG-77, REQ-104) in every sentence.
- Copy numbers, severities and statuses exactly.
Tone: plain, short and factual.`;

export const NARRATIVE_TEMPLATE = `Instruction: Explain this verdict to a release manager: which criteria decided it and what the main risks are.
Context:
VERDICT (decided by rules): {verdict}
CRITERIA:
{criteria}
METRICS:
{metrics}
TOP RISKS:
{risks}

Output format: 3 to 5 short sentences in plain text, no headings. Every sentence cites METRICS, CRITERIA or a row ID.`;

export const narrativePrompt = ChatPromptTemplate.fromMessages([
  ['system', NARRATIVE_SYSTEM],
  ['human', NARRATIVE_TEMPLATE],
]);

export function criteriaLines(e: Evaluation): string[] {
  return e.criteria
    .filter((c) => c.rule.enabled)
    .map((c) => {
      const state = c.group === 'noGo' ? (c.met ? 'not triggered' : 'TRIGGERED') : c.met ? 'met' : 'NOT met';
      return `${c.group === 'noGo' ? 'NO-GO rule' : 'GO rule'} ${c.text}: actual ${formatMetric(c.rule.metric, c.actual)}, ${state}`;
    });
}

/** Open Blocker/Critical defects first, then uncovered requirements, then at-risk P1 requirements. */
export function topRiskIds(metrics: Metrics, docket: Docket): string[] {
  const atRiskP1 = docket.open.filter((c) => c.status === 'AT RISK' && c.req.priority === 'P1').map((c) => c.req.req_id);
  return [...new Set([...metrics.openBlockerIds, ...metrics.openCriticalIds, ...metrics.uncoveredIds, ...atRiskP1])].slice(0, NARRATIVE_RISKS);
}

export function narrativeInputs(e: Evaluation, metrics: Metrics, docket: Docket, rows: ReleaseRows) {
  const riskIds = topRiskIds(metrics, docket);
  const text = (id: string) => {
    const d = rows.defects.find((x) => x.bug_id === id);
    if (d) return defectText(d);
    const r = rows.requirements.find((x) => x.req_id === id);
    return r ? requirementText(r) : id;
  };
  const criteria = criteriaLines(e);
  return {
    riskIds,
    criteria,
    inputs: {
      verdict: e.verdict,
      criteria: criteria.map((l) => `- ${l}`).join('\n') || '- None',
      metrics: metricsText(metrics),
      risks: riskIds.map((id) => `- ${text(id)}`).join('\n') || '- None',
    },
  };
}
