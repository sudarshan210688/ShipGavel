/** generate (Architecture §6.3.5): bench template → ChatLiteRT stream (fresh conversation per call). */
import type { LangGraphRunnableConfig } from '@langchain/langgraph/web';
import { STRICT_RETRY, hearingPrompt } from '../../lib/prompts';
import { depsOf, type HearingStateT } from '../state';
import { hearingInputs } from './retrieve';

export async function generateNode(state: HearingStateT, config: LangGraphRunnableConfig): Promise<Partial<HearingStateT>> {
  const deps = depsOf(config);
  const strict = (state.retries ?? 0) > 0;
  let answer = '';
  const seeded = deps.seedAnswers?.shift();
  if (seeded !== undefined) {
    // Dev-only test hook (T7.11): a fixed answer instead of the model.
    for (const word of seeded.split(/(?<= )/)) {
      if (config.signal?.aborted) throw new Error('Aborted');
      answer += word;
      deps.onToken?.(word);
    }
  } else {
    const chain = hearingPrompt(state.bench).pipe(deps.chat);
    const stream = await chain.stream(hearingInputs(state, strict ? STRICT_RETRY : ''), { signal: config.signal });
    for await (const chunk of stream) {
      const text = typeof chunk.content === 'string' ? chunk.content : chunk.text;
      answer += text;
      deps.onToken?.(text);
    }
  }
  return { answer: answer.trim(), sources: state.evidence.map((e) => e.id), retryRequested: false };
}
