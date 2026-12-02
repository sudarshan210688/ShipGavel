/** recordCheck (Architecture §6.3.2): serve a saved answer when a current, guarded match exists. */
import type { LangGraphRunnableConfig } from '@langchain/langgraph/web';
import { lookupRecord } from '../../lib/record';
import { depsOf, type HearingStateT } from '../state';

export async function recordCheckNode(state: HearingStateT, config: LangGraphRunnableConfig): Promise<Partial<HearingStateT>> {
  const deps = depsOf(config);
  if (!deps.record || state.skipRecord) return { fromRecord: false };
  let entries;
  try {
    entries = await deps.record.load();
  } catch {
    return { fromRecord: false, recordNote: 'Record unavailable (browser storage).' };
  }
  const r = lookupRecord(entries, state, deps.record.context, deps.record.threshold);
  if (!r.hit) return { fromRecord: false, recordClosest: r.closest };
  const e = r.hit;
  return {
    fromRecord: true,
    recordId: e.id,
    recordScore: r.score,
    recordClosest: r.closest,
    bench: e.bench,
    benchScore: e.benchScore,
    answer: e.answer,
    sources: e.sources,
    sentences: e.sentences ?? [],
    quality: 'ok',
    evidence: [],
  };
}
