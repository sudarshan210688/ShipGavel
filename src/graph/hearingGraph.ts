/**
 * Hearing graph (Architecture §6.3):
 *   START → questionInput → recordCheck ─HIT→ saveAndShow → END
 *                                       └MISS→ clerk → retrieve → generate → evidenceCheck
 *   evidenceCheck ─(> 1/3 ❌, no retry yet)→ generate (strict prompt, once)
 *                 └→ saveAndShow → END
 *   START → retrieve (benchOverride set: same question on another bench)
 * The thread (MemorySaver, one per release per Hearing tab) keeps the last 3 turns.
 */
import { END, MemorySaver, START, StateGraph } from '@langchain/langgraph/web';
import { clerkNode } from './nodes/clerk';
import { evidenceCheckNode } from './nodes/evidenceCheck';
import { generateNode } from './nodes/generate';
import { questionInputNode } from './nodes/questionInput';
import { recordCheckNode } from './nodes/recordCheck';
import { retrieveNode } from './nodes/retrieve';
import { saveAndShowNode } from './nodes/saveAndShow';
import { HearingState, type HearingDeps, type HearingInput, type HearingStateT } from './state';

export function buildHearingGraph() {
  return new StateGraph(HearingState)
    .addNode('questionInput', questionInputNode)
    .addNode('recordCheck', recordCheckNode)
    .addNode('clerk', clerkNode)
    .addNode('retrieve', retrieveNode)
    .addNode('generate', generateNode)
    .addNode('evidenceCheck', evidenceCheckNode)
    .addNode('saveAndShow', saveAndShowNode)
    .addConditionalEdges(START, (s: HearingStateT) => (s.benchOverride && s.qVec?.length ? 'retrieve' : 'questionInput'), ['retrieve', 'questionInput'])
    .addEdge('questionInput', 'recordCheck')
    .addConditionalEdges('recordCheck', (s: HearingStateT) => (s.fromRecord ? 'saveAndShow' : 'clerk'), ['saveAndShow', 'clerk'])
    .addEdge('clerk', 'retrieve')
    .addEdge('retrieve', 'generate')
    .addEdge('generate', 'evidenceCheck')
    .addConditionalEdges('evidenceCheck', (s: HearingStateT) => (s.retryRequested ? 'generate' : 'saveAndShow'), ['generate', 'saveAndShow'])
    .addEdge('saveAndShow', END)
    .compile({ checkpointer: new MemorySaver() });
}

let graph: ReturnType<typeof buildHearingGraph> | undefined;

/** Runs one question (or a re-run) in the given thread. Abort `signal` to Stop. */
export async function runHearing(input: HearingInput, deps: HearingDeps, signal?: AbortSignal, threadId = 'default'): Promise<HearingStateT> {
  graph ??= buildHearingGraph();
  return graph.invoke(input, { configurable: { deps, thread_id: threadId }, signal });
}

/** The thread's current state (turns visible here). */
export async function hearingThread(threadId: string): Promise<HearingStateT | undefined> {
  graph ??= buildHearingGraph();
  return (await graph.getState({ configurable: { thread_id: threadId } }))?.values as HearingStateT | undefined;
}
