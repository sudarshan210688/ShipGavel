/**
 * retrieve (Architecture §6.3.4): top-k rows for the bench, mentioned IDs always included,
 * open Blocker/Critical defects and uncovered requirements always included (METRICS counts
 * them, so the model must see those rows; at most PINNED_LIMIT), metrics verbatim with IDs. Over the token budget → drop the lowest-ranked
 * evidence; never metrics, mentioned or pinned rows.
 */
import type { LangGraphRunnableConfig } from '@langchain/langgraph/web';
import type { Bench } from '../../lib/clerk.exemplars';
import { recallCaseFile, typeLabel, type RecalledEntry } from '../../lib/casefile';
import { chunksOf } from '../../lib/indexer';
import { hearingPrompt, metricsText } from '../../lib/prompts';
import type { ReleaseRows } from '../../lib/schemas';
import { dot, topK, vectorOf } from '../../lib/similarity';
import { depsOf, type ChatTurn, type EvidenceItem, type HearingStateT } from '../state';

type Kind = EvidenceItem['kind'];

/** Most rows pinned per question (open Blocker/Critical defects first, then uncovered requirements). */
export const PINNED_LIMIT = 10;

export const BENCH_ROWS: Record<Bench, Kind[]> = {
  Coverage: ['requirement', 'test'],
  Defects: ['defect', 'test'],
  Risk: ['requirement', 'test', 'defect'],
  Automation: ['test'],
  General: ['requirement', 'test', 'defect'],
};

export function kindIndex(rows: ReleaseRows): Map<string, { kind: Kind; text: string }> {
  const kinds = new Map<string, Kind>([
    ...rows.requirements.map((r) => [r.req_id, 'requirement'] as const),
    ...rows.tests.map((t) => [t.test_id, 'test'] as const),
    ...rows.defects.map((d) => [d.bug_id, 'defect'] as const),
  ]);
  return new Map(chunksOf(rows).map((c) => [c.id, { kind: kinds.get(c.id)!, text: c.text }]));
}

export function evidenceText(evidence: EvidenceItem[]): string {
  return evidence.length ? evidence.map((e) => `- ${e.text}`).join('\n') : '- None';
}

export function caseFileText(recalled: RecalledEntry[] | undefined): string {
  return recalled?.length ? recalled.map((r) => `- [${typeLabel(r.entry.type)}] ${r.entry.text}`).join('\n') : '- None';
}

export function historyText(turns: ChatTurn[] | undefined): string {
  return turns?.length ? turns.map((t) => `- Q: ${t.query}\n  A: ${t.answer.replace(/\s+/g, ' ')}`).join('\n') : '- None';
}

export function hearingInputs(state: Pick<HearingStateT, 'query' | 'metrics' | 'evidence' | 'caseFile' | 'turns'>, strictness = '') {
  return {
    question: state.query,
    metrics: state.metrics,
    evidence: evidenceText(state.evidence),
    caseFile: caseFileText(state.caseFile),
    history: historyText(state.turns),
    strictness,
  };
}

export async function promptText(bench: Bench, inputs: Record<string, string>): Promise<string> {
  const messages = await hearingPrompt(bench).formatMessages(inputs);
  return messages.map((m) => (typeof m.content === 'string' ? m.content : m.text)).join('\n\n');
}

export async function retrieveNode(state: HearingStateT, config: LangGraphRunnableConfig): Promise<Partial<HearingStateT>> {
  const deps = depsOf(config);
  const bench = state.benchOverride ?? state.bench;
  const index = kindIndex(deps.rows);
  const allowed = new Set(BENCH_ROWS[bench]);
  const mentioned = new Set(state.mentionedIds.filter((id) => index.has(id)));

  const scoreOf = (id: string) => {
    const v = vectorOf(deps.rowVectors, id);
    return v ? dot(state.qVec, v) : 0;
  };
  const mentionedItems: EvidenceItem[] = [...mentioned].map((id) => ({ id, ...index.get(id)!, score: scoreOf(id), mentioned: true, pinned: false }));
  const m = deps.metrics;
  const pinned = new Set(
    [...m.openBlockerIds, ...m.openCriticalIds, ...m.uncoveredIds].filter((id) => index.has(id) && !mentioned.has(id)).slice(0, PINNED_LIMIT),
  );
  const pinnedItems: EvidenceItem[] = [...pinned].map((id) => ({ id, ...index.get(id)!, score: scoreOf(id), mentioned: false, pinned: true }));
  const ranked: EvidenceItem[] = topK(state.qVec, deps.rowVectors, deps.topK, (id) => {
    const row = index.get(id);
    return !!row && allowed.has(row.kind) && !mentioned.has(id) && !pinned.has(id);
  }).map((s) => ({ id: s.id, ...index.get(s.id)!, score: s.score, mentioned: false, pinned: false }));

  const metrics = metricsText(deps.metrics);
  const cf = deps.caseFile;
  const caseFile = cf ? recallCaseFile(state.qVec, cf.entries, cf.vectors, bench, cf.threshold) : [];
  let evidence = [...mentionedItems, ...pinnedItems, ...ranked];
  const dropped: string[] = [];
  const count = () => promptText(bench, hearingInputs({ query: state.query, metrics, evidence, caseFile, turns: state.turns })).then(deps.countTokens);
  let promptTokens = await count();
  while (promptTokens > deps.budgetTokens) {
    const last = evidence.map((e) => e.mentioned || e.pinned).lastIndexOf(false);
    if (last < 0) break; // only metrics, mentioned and pinned rows left: send as is
    dropped.push(evidence[last].id);
    evidence = evidence.filter((_, i) => i !== last);
    promptTokens = await count();
  }
  const override = state.benchOverride ? { benchReason: 'override' as const, benchScore: state.benchScores?.[bench] ?? state.benchScore } : {};
  return { bench, evidence, dropped, metrics, caseFile, promptTokens, ...override };
}
