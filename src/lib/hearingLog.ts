/** Hearing log (every completed answer) and Ruling items (answers picked for the P9 Ruling). */
import { z } from 'zod';
import { SentenceCheckSchema } from './record';

export const HEARING_LOG_LIMIT = 200;

export const HearingLogEntry = z.object({
  id: z.string().min(1),
  at: z.string(),
  releaseId: z.string(),
  question: z.string(),
  interpretedAs: z.string().optional(),
  bench: z.string(),
  benchScore: z.number().optional(),
  answer: z.string(),
  sentences: z.array(SentenceCheckSchema),
  quality: z.enum(['ok', 'low']),
  retries: z.number().int(),
  fromRecord: z.boolean(),
  sources: z.array(z.string()),
});
export type HearingLogEntry = z.infer<typeof HearingLogEntry>;

export const RulingItem = z.object({
  id: z.string().min(1),
  at: z.string(),
  kind: z.enum(['answer', 'narrative']),
  question: z.string().optional(),
  answer: z.string(),
  sentences: z.array(SentenceCheckSchema),
  quality: z.enum(['ok', 'low']),
  sources: z.array(z.string()),
});
export type RulingItem = z.infer<typeof RulingItem>;

export const newLogId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Newest first, capped. */
export const appendLog = (list: HearingLogEntry[], e: HearingLogEntry, limit = HEARING_LOG_LIMIT) => [e, ...list.filter((x) => x.id !== e.id)].slice(0, limit);
