/** clerk (Architecture §6.3.3): route the question to a bench. Exemplars are embedded once per session. */
import type { LangGraphRunnableConfig } from '@langchain/langgraph/web';
import { exemplarVectors, routeQuestion } from '../../lib/clerk';
import { depsOf, type HearingStateT } from '../state';

export async function clerkNode(state: HearingStateT, config: LangGraphRunnableConfig): Promise<Partial<HearingStateT>> {
  const deps = depsOf(config);
  const exemplars = await exemplarVectors(deps.embedModelId, deps.embedQueries);
  const r = routeQuestion(state.qVec, exemplars, state.normalized, state.mentionedIds, deps.clerk);
  return { bench: r.bench, benchScore: r.score, benchScores: r.scores, benchReason: r.reason };
}
