/**
 * saveAndShow (Architecture §6.3.7): chat thread → Hearing log → Record (only when the
 * Evidence check passed). Storage failures leave a "Not saved" note instead of failing the answer.
 */
import type { LangGraphRunnableConfig } from '@langchain/langgraph/web';
import { appendLog, newLogId, type HearingLogEntry } from '../../lib/hearingLog';
import { markHit, newRecordId, upsertRecord, type RecordEntry } from '../../lib/record';
import { MEMORY_TURNS, depsOf, type ChatTurn, type HearingStateT } from '../state';

const TURN_ANSWER_CHARS = 400;

export async function saveAndShowNode(state: HearingStateT, config: LangGraphRunnableConfig): Promise<Partial<HearingStateT>> {
  const deps = depsOf(config);
  const now = new Date().toISOString();
  const notes: string[] = [];

  // 1. chat thread: last 3 turns; a re-run of the latest question replaces its turn
  const turn: ChatTurn = { question: state.normalized, query: state.query, answer: (state.answer ?? '').slice(0, TURN_ANSWER_CHARS), bench: state.bench };
  const turns = state.turns ?? [];
  const rerun = (state.benchOverride || state.skipRecord) && turns.at(-1)?.question === turn.question;
  const nextTurns = (rerun ? [...turns.slice(0, -1), turn] : state.benchOverride ? turns : [...turns, turn]).slice(-MEMORY_TURNS);

  const sentences = state.sentences ?? [];
  const quality = state.quality ?? 'ok';

  // 2. Hearing log: every completed answer
  const logId = newLogId('hl');
  if (deps.hearings) {
    const entry: HearingLogEntry = {
      id: logId,
      at: now,
      releaseId: deps.releaseId ?? '',
      question: state.normalized,
      interpretedAs: state.interpretedAs,
      bench: state.bench,
      benchScore: state.benchScore,
      answer: state.answer ?? '',
      sentences,
      quality,
      retries: state.retries ?? 0,
      fromRecord: !!state.fromRecord,
      sources: state.sources ?? [],
    };
    try {
      await deps.hearings.save(appendLog(await deps.hearings.load(), entry));
    } catch {
      notes.push('Not saved to the Hearing log (browser storage).');
    }
  }

  // 3. Record: hits counted; new answers saved only when the Evidence check passed
  const rec = deps.record;
  if (rec) {
    try {
      if (state.fromRecord && state.recordId) {
        await rec.save(markHit(await rec.load(), state.recordId, now));
      } else if (quality === 'low') {
        notes.push('Not saved to the Record: too many sentences without evidence.');
      } else if (!state.benchOverride && state.answer?.trim()) {
        const entry: RecordEntry = {
          id: newRecordId(),
          question: state.query,
          qVec: state.qVec,
          mentionedIds: state.mentionedIds,
          keyTokens: state.keyTokens,
          statusWords: state.statusWords,
          bench: state.bench,
          benchScore: state.benchScore,
          answer: state.answer.trim(),
          sources: state.sources ?? [],
          sentences,
          ...rec.context,
          createdAt: now,
          lastUsedAt: now,
          hits: 0,
        };
        const existing = (await rec.load()).filter((e) => e.id !== state.replaceRecordId);
        await rec.save(upsertRecord(existing, entry, rec.context));
      }
    } catch {
      notes.push('Not saved to the Record (browser storage).');
    }
  }

  return { turns: nextTurns, logId, recordNote: [state.recordNote, ...notes].filter(Boolean).join(' ') || undefined };
}
