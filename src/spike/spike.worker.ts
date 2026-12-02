/// <reference lib="webworker" />
/**
 * P1 spike worker (dev only). Each run happens in a fresh worker so WASM state,
 * backends and GPU memory don't leak between checks.
 *   run 'gpu'   → V1 (engine in a worker), V2 (embedder + E2B together), V4 (system preface), V6 (token counts)
 *   run 'cpu'   → V3 (CPU backend)
 *   run 'local' → V5 (local WASM path, no CDN request)
 */
import '../worker/importScriptsShim'; // must stay first: LiteRT-LM needs importScripts()
import { Backend, EmbeddingEngine, Engine } from '@litert-lm/core';
import type { Conversation, Message } from '@litert-lm/core';
import { huggingFaceUrl, resolveModel } from '../inference/registry';
import { openModelStream } from '../inference/modelCache';
import { ensureRuntime, loadRuntimeFrom } from '../inference/runtime';

const scope = self as unknown as DedicatedWorkerGlobalScope;

export type SpikeIn = { run: 'gpu' } | { run: 'cpu'; llmCpu: boolean } | { run: 'local'; wasmPath: string };
export type SpikeOut =
  | { kind: 'log'; text: string }
  | { kind: 'result'; check: string; status: 'PASS' | 'FAIL'; detail: Record<string, unknown> }
  | { kind: 'end' };

const out = (m: SpikeOut) => scope.postMessage(m);
const log = (text: string) => out({ kind: 'log', text });
const ms = (t0: number) => Math.round(performance.now() - t0);
const err = (e: unknown) => (e instanceof Error ? e.message || e.name : String(e));

const EMBED_URL = huggingFaceUrl(resolveModel('embeddinggemma-2-740m'));
const E2B_URL = huggingFaceUrl(resolveModel('gemma-4-E2B'));

async function modelStream(url: string, label: string) {
  let lastPct = -1;
  return openModelStream(url, (p) => {
    if (!p.totalBytes) return;
    const pct = Math.floor((p.loadedBytes / p.totalBytes) * 10) * 10;
    if (pct !== lastPct) {
      lastPct = pct;
      log(`${label}: ${p.phase} ${pct}%`);
    }
  });
}

function textOf(m: Message): string {
  const c = m.content;
  if (typeof c === 'string') return c;
  return Array.isArray(c) ? c.map((p) => (p.type === 'text' ? String(p.text ?? '') : '')).join('') : '';
}

async function ask(conv: Conversation, prompt: string): Promise<string> {
  return textOf(await conv.sendMessage(prompt));
}

const PARAGRAPH =
  'ShipGavel checks release readiness. It reads requirements, test results and defects, ' +
  'then explains risks with evidence. The verdict is decided by rules, not by the model. ' +
  'Every sentence in an answer is tagged as admissible, weak or inadmissible.';

async function runGpu() {
  // V1 + V2a: embedder inside this module worker
  let embedder: EmbeddingEngine | undefined;
  let llm: Engine | undefined;
  const t0 = performance.now();
  try {
    embedder = await EmbeddingEngine.create({ model: await modelStream(EMBED_URL, 'embedder'), backend: Backend.GPU });
    const embedLoadMs = ms(t0);
    const t1 = performance.now();
    const v = await embedder.computeEmbedding('task: search query | text: hello', { normalize: true });
    const norm = Math.sqrt(v.embedding.reduce((s, x) => s + x * x, 0));
    out({ kind: 'result', check: 'V1', status: 'PASS', detail: { embedLoadMs, embedMs: ms(t1), dims: v.embedding.length, norm: +norm.toFixed(4) } });
  } catch (e) {
    out({ kind: 'result', check: 'V1', status: 'FAIL', detail: { error: err(e) } });
    return;
  }

  // V2: E2B on GPU while the embedder stays loaded
  try {
    const t2 = performance.now();
    llm = await Engine.create({
      model: await modelStream(E2B_URL, 'gemma-4-E2B'),
      backend: Backend.GPU,
      mainExecutorSettings: { maxNumTokens: 8192 },
      benchmarkEnabled: true,
    });
    const llmLoadMs = ms(t2);
    const conv = await llm.createConversation({ sessionConfig: { maxOutputTokens: 32 } });
    const t3 = performance.now();
    const reply = await ask(conv, 'Reply with the single word OK.');
    const genMs = ms(t3);
    const bench = await conv.getBenchmarkInfo().catch(() => undefined);
    await conv.delete();
    const again = await embedder.computeEmbedding('task: search query | text: still alive', { normalize: true });
    out({
      kind: 'result',
      check: 'V2',
      status: reply.trim() && again.embedding.length ? 'PASS' : 'FAIL',
      detail: {
        llmLoadMs,
        genMs,
        reply: reply.slice(0, 80),
        embedderStillWorks: again.embedding.length > 0,
        timeToFirstTokenS: bench?.timeToFirstTokenInSecond,
        decodeTokPerS: bench?.lastDecodeTokensPerSecond,
        prefillTokPerS: bench?.lastPrefillTokensPerSecond,
      },
    });
  } catch (e) {
    out({ kind: 'result', check: 'V2', status: 'FAIL', detail: { error: err(e) } });
    return;
  }

  // V4: system prompt via conversation preface
  try {
    const conv = await llm.createConversation({
      sessionConfig: { maxOutputTokens: 32 },
      preface: { messages: [{ role: 'system', content: 'Whatever the user asks, answer with exactly one word: BANANA.' }] },
    });
    const reply = await ask(conv, 'What colour is the sky?');
    await conv.delete();
    out({ kind: 'result', check: 'V4', status: /banana/i.test(reply) ? 'PASS' : 'FAIL', detail: { reply: reply.slice(0, 120) } });
  } catch (e) {
    out({ kind: 'result', check: 'V4', status: 'FAIL', detail: { error: err(e) } });
  }

  // V6: getTokenCount() (conversation-level) → chars-per-token estimate
  try {
    const a = await llm.createConversation({ sessionConfig: { maxOutputTokens: 4 } });
    await ask(a, 'Reply with OK.');
    const ta = await a.getTokenCount();
    await a.delete();
    const b = await llm.createConversation({ sessionConfig: { maxOutputTokens: 4 } });
    await ask(b, `${PARAGRAPH} Reply with OK.`);
    const tb = await b.getTokenCount();
    await b.delete();
    const paragraphTokens = tb - ta;
    out({
      kind: 'result',
      check: 'V6',
      status: paragraphTokens > 0 ? 'PASS' : 'FAIL',
      detail: {
        signature: 'Conversation.getTokenCount(): Promise<number> (whole conversation, no text argument)',
        baseTokens: ta,
        withParagraphTokens: tb,
        paragraphChars: PARAGRAPH.length,
        paragraphTokens,
        charsPerToken: paragraphTokens > 0 ? +(PARAGRAPH.length / paragraphTokens).toFixed(2) : null,
      },
    });
  } catch (e) {
    out({ kind: 'result', check: 'V6', status: 'FAIL', detail: { error: err(e) } });
  }

  await llm.delete().catch(() => undefined);
  await embedder.delete().catch(() => undefined);
}

async function runCpu(llmCpu: boolean) {
  const detail: Record<string, unknown> = {};
  try {
    const t0 = performance.now();
    const embedder = await EmbeddingEngine.create({ model: await modelStream(EMBED_URL, 'embedder (CPU)'), backend: Backend.CPU });
    detail.embedLoadMs = ms(t0);
    const t1 = performance.now();
    const v = await embedder.computeEmbedding('task: search query | text: hello', { normalize: true });
    detail.embedMs = ms(t1);
    detail.dims = v.embedding.length;
    await embedder.delete();
  } catch (e) {
    out({ kind: 'result', check: 'V3', status: 'FAIL', detail: { error: err(e) } });
    return;
  }
  if (llmCpu) {
    try {
      const t2 = performance.now();
      const llm = await Engine.create({ model: await modelStream(E2B_URL, 'gemma-4-E2B (CPU)'), backend: Backend.CPU });
      detail.llmCpuLoadMs = ms(t2);
      const conv = await llm.createConversation({ sessionConfig: { maxOutputTokens: 16 } });
      const t3 = performance.now();
      detail.llmCpuReply = (await ask(conv, 'Reply with OK.')).slice(0, 40);
      detail.llmCpuGenMs = ms(t3);
      await conv.delete();
      await llm.delete();
    } catch (e) {
      detail.llmCpuError = err(e);
    }
  }
  out({ kind: 'result', check: 'V3', status: 'PASS', detail });
}

async function runLocal(wasmPath: string) {
  let runtimeLoaded = false;
  try {
    await loadRuntimeFrom(wasmPath);
    runtimeLoaded = true;
    log('runtime loaded from local path');
    const embedder = await EmbeddingEngine.create({ model: await modelStream(EMBED_URL, 'embedder (local WASM)'), backend: Backend.GPU });
    const v = await embedder.computeEmbedding('task: search query | text: hello', { normalize: true });
    await embedder.delete();
    const cdnRequests = performance
      .getEntriesByType('resource')
      .map((r) => r.name)
      .filter((n) => n.includes('cdn.jsdelivr.net'));
    out({
      kind: 'result',
      check: 'V5',
      status: v.embedding.length > 0 && cdnRequests.length === 0 ? 'PASS' : 'FAIL',
      detail: { wasmPath, runtimeLoaded, packageWasmFolder: 'node_modules/@litert-lm/core/wasm/', cdnRequests },
    });
  } catch (e) {
    out({ kind: 'result', check: 'V5', status: 'FAIL', detail: { wasmPath, runtimeLoaded, error: err(e) } });
  }
}

scope.onmessage = async (e: MessageEvent<SpikeIn>) => {
  try {
    if (e.data.run === 'gpu') {
      await ensureRuntime('cdn');
      await runGpu();
    } else if (e.data.run === 'cpu') {
      await ensureRuntime('cdn');
      await runCpu(e.data.llmCpu);
    }
    else await runLocal(e.data.wasmPath);
  } catch (x) {
    log(`Unexpected error: ${err(x)}`);
  }
  out({ kind: 'end' });
};
