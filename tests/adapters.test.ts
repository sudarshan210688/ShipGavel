// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { HumanMessage, SystemMessage, AIMessage } from '@langchain/core/messages';
import { ChatLiteRT, toPrompt, type StreamHandle, type StreamingClient } from '../src/inference/ChatLiteRT';
import { LiteRTEmbeddings } from '../src/inference/LiteRTEmbeddings';
import { docketInputs, docketPrompt } from '../src/lib/prompts';
import { buildDocket } from '../src/lib/docket';
import { validateRelease } from '../src/lib/csv';
import { sampleFiles } from './helpers';

function fakeClient(tokens: string[], opts: { hang?: boolean } = {}) {
  const calls: { prompt: string; system?: string; maxOutputTokens?: number }[] = [];
  const cancel = vi.fn();
  const client: StreamingClient = {
    stream(prompt, o): StreamHandle {
      calls.push({ prompt, ...o });
      let cancelled = false;
      let wake: (() => void) | undefined;
      cancel.mockImplementation(() => {
        cancelled = true;
        wake?.();
      });
      return {
        tokens: {
          async *[Symbol.asyncIterator]() {
            for (const t of tokens) {
              if (cancelled) return;
              yield t;
            }
            if (opts.hang && !cancelled) await new Promise<void>((r) => (wake = r));
          },
        },
        result: Promise.resolve({ cancelled }),
        cancel,
      };
    },
  };
  return { client, calls, cancel };
}

describe('ChatLiteRT', () => {
  it('maps system messages to the preface and one human message to the prompt', () => {
    expect(toPrompt([new SystemMessage('rules'), new HumanMessage('question')])).toEqual({ system: 'rules', prompt: 'question' });
    expect(toPrompt([new HumanMessage('a'), new AIMessage('b'), new HumanMessage('c')])).toEqual({
      system: undefined,
      prompt: 'User: a\n\nAssistant: b\n\nUser: c',
    });
  });

  it('streams tokens and returns the full text from invoke', async () => {
    const { client, calls } = fakeClient(['Hel', 'lo']);
    const chat = new ChatLiteRT({ client, maxOutputTokens: 64 });
    const parts: string[] = [];
    for await (const c of await chat.stream([new SystemMessage('s'), new HumanMessage('q')])) parts.push(c.content as string);
    expect(parts).toEqual(['Hel', 'lo']);
    expect(calls[0]).toEqual({ prompt: 'q', system: 's', maxOutputTokens: 64 });
    expect((await chat.invoke('q')).content).toBe('Hello');
  });

  it('cancels generation when the signal aborts', async () => {
    const { client, cancel } = fakeClient(['a', 'b'], { hang: true });
    const chat = new ChatLiteRT({ client });
    const ctrl = new AbortController();
    const got: string[] = [];
    await expect(
      (async () => {
        for await (const c of await chat.stream('q', { signal: ctrl.signal })) {
          got.push(c.content as string);
          if (got.length === 2) ctrl.abort();
        }
      })(),
    ).rejects.toThrow();
    expect(cancel).toHaveBeenCalled();
    expect(got).toEqual(['a', 'b']);
  });

  it('runs the Docket prompt through the model with the requirement ID', async () => {
    const { client, calls } = fakeClient(['ok']);
    const c = buildDocket(validateRelease(sampleFiles()).rows).cases.find((x) => x.req.req_id === 'REQ-104')!;
    const out = await docketPrompt.pipe(new ChatLiteRT({ client })).invoke(docketInputs(c));
    expect(out.content).toBe('ok');
    expect(calls[0].system).toMatch(/Never say whether the release should ship/);
    expect(calls[0].system).toMatch(/No evidence on record/);
    expect(calls[0].prompt).toContain('REQ-104 [Login] (P1) Two-factor login with SMS one-time code.');
    expect(calls[0].prompt).toContain('starting with REQ-104:');
    expect(calls[0].prompt).toContain('STATUS: UNCOVERED');
    expect(calls[0].prompt).not.toMatch(/\{\w+\}/); // every template variable filled
  });
});

describe('LiteRTEmbeddings', () => {
  it('uses the query prefix for queries and the document prefix for documents', async () => {
    const embed = vi.fn(async () => Float32Array.from([0.6, 0.8]));
    const embedBatch = vi.fn(async (texts: string[]) => texts.map(() => Float32Array.from([1, 0])));
    const e = new LiteRTEmbeddings({ client: { embed, embedBatch } });
    expect(await e.embedQuery('q')).toEqual([expect.closeTo(0.6), expect.closeTo(0.8)]);
    expect(embed).toHaveBeenCalledWith('q', 'query');
    expect(await e.embedDocuments(['a', 'b'])).toEqual([[1, 0], [1, 0]]);
    expect(embedBatch).toHaveBeenCalledWith(['a', 'b'], 'doc');
    expect(await e.embedDocuments([])).toEqual([]);
  });
});
