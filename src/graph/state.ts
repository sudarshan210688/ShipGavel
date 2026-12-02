/**
 * Hearing graph state (Architecture §5.4). `turns` persists in the thread (MemorySaver);
 * every other field is reset per question (see freshQuestion).
 */
import { Annotation } from '@langchain/langgraph/web';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import type { Bench } from '../lib/clerk.exemplars';
import type { ClerkResult } from '../lib/clerk';
import type { RecalledEntry } from '../lib/casefile';
import type { RecordContext, RecordEntry, RecordLookup } from '../lib/record';
import type { CaseFileEntry } from '../lib/schemas';
import type { SentenceCheck } from '../lib/evidence';
import type { HearingLogEntry } from '../lib/hearingLog';
import type { Metrics } from '../lib/metrics';
import type { ReleaseRows, VectorBlock } from '../lib/schemas';

export interface EvidenceItem {
  id: string;
  kind: 'requirement' | 'test' | 'defect';
  text: string;
  score: number;
  /** Named in the question: always kept, never dropped by the token budget. */
  mentioned: boolean;
  /** Open Blocker/Critical defect or uncovered requirement (counted in METRICS): always kept. */
  pinned: boolean;
}

/** One earlier question and answer, for follow-ups and the EARLIER block (last 3 kept). */
export interface ChatTurn {
  question: string;
  query: string;
  answer: string;
  bench: Bench;
}

export const MEMORY_TURNS = 3;

export const HearingState = Annotation.Root({
  question: Annotation<string>,
  normalized: Annotation<string>,
  /** Standalone rewrite of a follow-up ("Interpreted as…"); undefined when not a follow-up. */
  interpretedAs: Annotation<string | undefined>,
  /** The question used downstream: interpretedAs ?? normalized. */
  query: Annotation<string>,
  keyTokens: Annotation<string[]>,
  statusWords: Annotation<string[]>,
  /** Skip the Record (Ask fresh); the saved entry with this id is replaced. */
  skipRecord: Annotation<boolean | undefined>,
  replaceRecordId: Annotation<string | undefined>,
  fromRecord: Annotation<boolean | undefined>,
  recordId: Annotation<string | undefined>,
  recordScore: Annotation<number | undefined>,
  recordClosest: Annotation<RecordLookup['closest'] | undefined>,
  recordNote: Annotation<string | undefined>,
  caseFile: Annotation<RecalledEntry[]>,
  /** Earlier turns of this hearing (thread memory). */
  turns: Annotation<ChatTurn[]>,
  /** Evidence check (P7). */
  sentences: Annotation<SentenceCheck[]>,
  quality: Annotation<'ok' | 'low'>,
  retries: Annotation<number>,
  retryRequested: Annotation<boolean>,
  logId: Annotation<string | undefined>,
  releaseId: Annotation<string>,
  mentionedIds: Annotation<string[]>,
  qVec: Annotation<number[]>,
  bench: Annotation<Bench>,
  benchScore: Annotation<number>,
  benchScores: Annotation<Record<Bench, number>>,
  benchReason: Annotation<ClerkResult['reason'] | 'override'>,
  /** Set to re-run from retrieve with another bench (skips questionInput and clerk). */
  benchOverride: Annotation<Bench | undefined>,
  evidence: Annotation<EvidenceItem[]>,
  /** Evidence IDs dropped to fit the token budget. */
  dropped: Annotation<string[]>,
  metrics: Annotation<string>,
  promptTokens: Annotation<number>,
  answer: Annotation<string>,
  sources: Annotation<string[]>,
  startedAt: Annotation<string>,
});
export type HearingStateT = typeof HearingState.State;
export type HearingInput = typeof HearingState.Update;

/** Everything the nodes need from the app, passed as `configurable.deps` (fakes in tests). */
export interface HearingDeps {
  modelsReady: boolean;
  releaseId?: string;
  releaseIndexed: boolean;
  rows: ReleaseRows;
  rowVectors: VectorBlock;
  metrics: Metrics;
  embedModelId: string;
  /** Module names, for Record key tokens. */
  modules: string[];
  record?: {
    context: RecordContext;
    threshold: number;
    load: () => Promise<RecordEntry[]>;
    save: (entries: RecordEntry[]) => Promise<void>;
  };
  caseFile?: { entries: CaseFileEntry[]; vectors?: VectorBlock; threshold: number };
  evidence: { ok: number; weak: number };
  embedDocs: (texts: string[]) => Promise<ArrayLike<number>[]>;
  hearings?: { load: () => Promise<HearingLogEntry[]>; save: (list: HearingLogEntry[]) => Promise<void> };
  /** Called when a low-quality answer is regenerated once (UI clears the streamed text). */
  onRetry?: () => void;
  /** Dev-only test hook (T7.11): answers used instead of the model, one per generate call. */
  seedAnswers?: string[];
  /** Small-output model for the one-call follow-up rewrite. */
  rewriteChat?: BaseChatModel;
  embedQuery: (text: string) => Promise<ArrayLike<number>>;
  embedQueries: (texts: string[]) => Promise<ArrayLike<number>[]>;
  countTokens: (text: string) => Promise<number>;
  chat: BaseChatModel;
  clerk: { threshold: number; margin: number };
  topK: number;
  /** Prompt tokens allowed: context size − output tokens − reserve. */
  budgetTokens: number;
  onToken?: (text: string) => void;
}

export class HearingError extends Error {
  constructor(
    readonly code: 'models-not-loaded' | 'no-release' | 'not-indexed' | 'empty' | 'too-long',
    message: string,
  ) {
    super(message);
    this.name = 'HearingError';
  }
}

export function depsOf(config: { configurable?: Record<string, unknown> } | undefined): HearingDeps {
  const deps = config?.configurable?.deps as HearingDeps | undefined;
  if (!deps) throw new Error('Hearing graph called without configurable.deps');
  return deps;
}

/** Input for a new question: resets every per-question field (turns are kept by the thread). */
export function freshQuestion(question: string, extra: Partial<HearingStateT> = {}): HearingInput {
  return {
    question,
    normalized: undefined,
    interpretedAs: undefined,
    query: undefined,
    releaseId: undefined,
    mentionedIds: undefined,
    keyTokens: undefined,
    statusWords: undefined,
    qVec: undefined,
    skipRecord: undefined,
    replaceRecordId: undefined,
    fromRecord: undefined,
    recordId: undefined,
    recordScore: undefined,
    recordClosest: undefined,
    recordNote: undefined,
    bench: undefined,
    benchScore: undefined,
    benchScores: undefined,
    benchReason: undefined,
    benchOverride: undefined,
    evidence: undefined,
    dropped: undefined,
    metrics: undefined,
    promptTokens: undefined,
    caseFile: undefined,
    sentences: undefined,
    quality: undefined,
    retries: undefined,
    retryRequested: undefined,
    logId: undefined,
    answer: undefined,
    sources: undefined,
    startedAt: undefined,
    ...extra,
  } as HearingInput;
}
