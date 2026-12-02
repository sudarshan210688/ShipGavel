/**
 * questionInput (Architecture §6.3.1): preconditions, validation, ID extraction, follow-up
 * rewrite (one LLM call, from the last 3 turns), one query embedding.
 */
import type { LangGraphRunnableConfig } from '@langchain/langgraph/web';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { keyTokens, statusWords } from '../../lib/record';
import { HearingError, depsOf, type ChatTurn, type HearingDeps, type HearingStateT } from '../state';

export const MAX_QUESTION_CHARS = 500;
const ID_PATTERN = /\b(REQ|TC|BUG)-\d+\b/gi;

export function normalizeQuestion(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Mentioned row IDs, upper-cased, unique, in order of appearance. */
export function extractIds(text: string): string[] {
  return [...new Set((text.match(ID_PATTERN) ?? []).map((id) => id.toUpperCase()))];
}

export function checkPreconditions(deps: Pick<HearingDeps, 'modelsReady' | 'releaseId' | 'releaseIndexed'>) {
  if (!deps.modelsReady) throw new HearingError('models-not-loaded', 'Load the models first (Loader page).');
  if (!deps.releaseId) throw new HearingError('no-release', 'File a release first (Filing page).');
  if (!deps.releaseIndexed) throw new HearingError('not-indexed', 'The release is not indexed for the current model. Re-index it on the Filing page.');
}

/** Validates a question; throws HearingError with an inline-ready message. */
export function prepareQuestion(text: string): { normalized: string; mentionedIds: string[] } {
  const normalized = normalizeQuestion(text);
  if (!normalized) throw new HearingError('empty', 'Type a question.');
  if (normalized.length > MAX_QUESTION_CHARS) {
    throw new HearingError('too-long', `Questions are limited to ${MAX_QUESTION_CHARS} characters (this one has ${normalized.length}).`);
  }
  return { normalized, mentionedIds: extractIds(normalized) };
}

/* ---------------- follow-ups ---------------- */

const FOLLOW_UP_START = /^(what|how) about\b|^and\b|^also\b|^same (for|with)\b|^what if\b|^then\b|^why\b\W*$/i;
/** A short question that starts like this is complete on its own ("Which tests failed?"). */
const QUESTION_START = /^(which|what|who|whom|whose|when|where|how|is|are|was|were|can|could|do|does|did|will|would|should|has|have|list|show|give|any)\b/i;
const PRONOUN = /\b(it|its|they|them|their|that|those|these|this|there)\b/i;
/** "this release", "that build"… name the release itself, not an earlier answer. */
const RELEASE_PHRASE = /\b(this|that|the) (release|week|sprint|build|version|app|product)\b/gi;

/** Heuristic (Architecture §6.3.1): a short or referring question right after another one. */
export function isFollowUp(question: string, hasHistory: boolean): boolean {
  if (!hasHistory) return false;
  const q = normalizeQuestion(question);
  if (FOLLOW_UP_START.test(q)) return true;
  if (PRONOUN.test(q.replace(RELEASE_PHRASE, ' '))) return true;
  const words = q.split(' ').filter(Boolean);
  return words.length <= 3 && extractIds(q).length === 0 && !QUESTION_START.test(q);
}

export const REWRITE_SYSTEM = `You rewrite a follow-up question into one standalone question about the same software release.
Use the earlier questions only to fill in what the follow-up refers to. Keep row IDs and module names exactly as written.
Reply with the standalone question only: one line, no explanation, no quotes.`;

export function rewriteMessages(question: string, turns: ChatTurn[]) {
  const earlier = turns.map((t, i) => `${i + 1}. ${t.query}`).join('\n');
  return [new SystemMessage(REWRITE_SYSTEM), new HumanMessage(`Earlier questions (oldest first):\n${earlier}\nFollow-up: ${question}\nStandalone question:`)];
}

/** First non-empty line of the model output, without quotes or a leading label. */
export function cleanRewrite(text: string): string {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return normalizeQuestion(line.replace(/^(standalone question|question|rewritten)\s*:\s*/i, '').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')).slice(0, MAX_QUESTION_CHARS);
}

export async function questionInputNode(state: HearingStateT, config: LangGraphRunnableConfig): Promise<Partial<HearingStateT>> {
  const deps = depsOf(config);
  checkPreconditions(deps);
  const { normalized } = prepareQuestion(state.question ?? '');
  const turns = state.turns ?? [];

  let interpretedAs: string | undefined;
  if (deps.rewriteChat && isFollowUp(normalized, turns.length > 0)) {
    const out = await deps.rewriteChat.invoke(rewriteMessages(normalized, turns), { signal: config.signal });
    const rewritten = cleanRewrite(typeof out.content === 'string' ? out.content : out.text);
    if (rewritten && rewritten.toLowerCase() !== normalized.toLowerCase()) interpretedAs = rewritten;
  }
  const query = interpretedAs ?? normalized;
  const mentionedIds = [...new Set([...extractIds(normalized), ...extractIds(query)])];
  const qVec = Array.from(await deps.embedQuery(query));
  return {
    normalized,
    interpretedAs,
    query,
    mentionedIds,
    keyTokens: keyTokens(query, deps.modules ?? []),
    statusWords: statusWords(query),
    qVec,
    releaseId: deps.releaseId,
    startedAt: new Date().toISOString(),
  };
}
