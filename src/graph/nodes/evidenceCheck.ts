/** evidenceCheck (Architecture §6.3.6): tag each sentence; > 1/3 ❌ and no retry yet → one strict retry. */
import type { LangGraphRunnableConfig } from '@langchain/langgraph/web';
import { checkEvidence } from '../../lib/evidence';
import { depsOf, type HearingStateT } from '../state';

export async function evidenceCheckNode(state: HearingStateT, config: LangGraphRunnableConfig): Promise<Partial<HearingStateT>> {
  const deps = depsOf(config);
  const r = await checkEvidence(
    state.answer ?? '',
    {
      question: state.query,
      evidenceIds: (state.evidence ?? []).map((e) => e.id),
      rows: deps.rows,
      rowVectors: deps.rowVectors,
      metricsText: state.metrics ?? '',
      caseFile: { entries: (state.caseFile ?? []).map((c) => c.entry), vectors: deps.caseFile?.vectors },
    },
    { ...deps.evidence, embedDocs: deps.embedDocs },
  );
  const retries = state.retries ?? 0;
  const retry = r.quality === 'low' && retries === 0;
  if (retry) deps.onRetry?.();
  return { sentences: r.sentences, quality: r.quality, retries: retry ? 1 : retries, retryRequested: retry };
}
