import { ChatLiteRT, type StreamingClient } from '../src/inference/ChatLiteRT';
import { BENCHES, type Bench } from '../src/lib/clerk.exemplars';
import { exemplarList } from '../src/lib/clerk';
import { buildDocket } from '../src/lib/docket';
import { validateRelease } from '../src/lib/csv';
import { chunksOf } from '../src/lib/indexer';
import { computeMetrics } from '../src/lib/metrics';
import type { VectorBlock } from '../src/lib/schemas';
import type { HearingDeps } from '../src/graph/state';
import { fakeEmbed, sampleFiles } from './helpers';

export const DIMS = 8;
export const oneHot = (i: number) => Array.from({ length: DIMS }, (_, j) => (j === i ? 1 : 0));
export const benchVec = (b: Bench) => oneHot(BENCHES.indexOf(b));

/** Fake streaming LLM: records prompts, emits the given tokens; `hang` waits for cancel. */
export function fakeChat(tokens: string[], opts: { hang?: boolean } = {}) {
  const calls: { prompt: string; system?: string }[] = [];
  let cancelled = 0;
  const client: StreamingClient = {
    stream(prompt, o) {
      calls.push({ prompt, system: o.system });
      let stop = false;
      let wake: (() => void) | undefined;
      return {
        tokens: {
          async *[Symbol.asyncIterator]() {
            for (const t of tokens) {
              if (stop) return;
              yield t;
              await new Promise((r) => setTimeout(r, 1));
            }
            if (opts.hang && !stop) await new Promise<void>((r) => (wake = r));
          },
        },
        result: Promise.resolve({ cancelled: false }),
        cancel: () => {
          stop = true;
          cancelled++;
          wake?.();
        },
      };
    },
  };
  return { chat: new ChatLiteRT({ client }), calls, cancelled: () => cancelled };
}

export async function sampleDeps(over: Partial<HearingDeps> = {}): Promise<HearingDeps> {
  const rows = validateRelease(sampleFiles()).rows;
  const chunks = chunksOf(rows);
  const vecs = await fakeEmbed(chunks.map((c) => c.text));
  const rowVectors: VectorBlock = { ids: chunks.map((c) => c.id), dims: DIMS, data: Float32Array.from(vecs.flatMap((v) => Array.from(v))) };
  const list = exemplarList();
  return {
    modelsReady: true,
    releaseId: 'northwind-pay-r5',
    releaseIndexed: true,
    rows,
    rowVectors,
    modules: [...new Set(rows.requirements.map((r) => r.module))],
    metrics: computeMetrics(rows, buildDocket(rows)),
    embedModelId: `fake-${Math.random()}`, // fresh exemplar cache per test
    embedQuery: async () => benchVec('Defects'),
    embedQueries: async (texts) => texts.map((t) => benchVec(list.find((e) => e.text === t)!.bench)),
    countTokens: async (text) => Math.ceil(text.length / 4),
    // evidence: every sentence matches (fake vectors are all-positive, so similarity is high)
    evidence: { ok: 0.75, weak: 0.6 },
    embedDocs: async (texts) => fakeEmbed(texts),
    chat: fakeChat(['BUG-77 is Open ', '(BUG-77).']).chat,
    clerk: { threshold: 0.55, margin: 0.03 },
    topK: 5,
    budgetTokens: 6000,
    ...over,
  };
}
