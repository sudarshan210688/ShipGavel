/// <reference lib="webworker" />
/**
 * AI Worker: the only place LiteRT-LM engines are created (Architecture §3.1).
 * Protocol: src/inference/schemas.ts (WorkerIn / WorkerOut).
 */
import './importScriptsShim'; // must stay first: LiteRT-LM needs importScripts()
import { Backend, EmbeddingEngine, Engine } from '@litert-lm/core';
import type { Conversation, Message } from '@litert-lm/core';
import { WorkerIn, type BackendName, type FallbackReason, type LoadedModel, type ModelCandidate, type WorkerOut } from '../inference/schemas';
import { EMBED_PREFIX } from '../inference/registry';
import { ensureRuntime } from '../inference/runtime';
import { openModel } from '../inference/modelCache';
import { estimateTokens } from '../inference/tokens';

const scope = self as unknown as DedicatedWorkerGlobalScope;

let llm: Engine | undefined;
let embedder: EmbeddingEngine | undefined;
const activeConversations = new Map<string, Conversation>();
const cancelled = new Set<string>();

function post(msg: WorkerOut, transfer: Transferable[] = []) {
  scope.postMessage(msg, transfer);
}

const BACKEND: Record<BackendName, number> = { webgpu: Backend.GPU, cpu: Backend.CPU };

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${Math.round(ms / 1000)} s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message || e.name;
  return String(e);
}

async function tryLoad<T>(
  requestId: string,
  candidate: ModelCandidate,
  backends: BackendName[],
  timeoutMs: number,
  reasons: FallbackReason[],
  create: (model: ReadableStream<Uint8Array>, backend: number) => Promise<T>,
): Promise<{ engine: T; backend: BackendName } | undefined> {
  for (const backend of backends) {
    let stream: ReadableStream<Uint8Array>;
    try {
      stream = await openModel(candidate, (p) => post({ type: 'progress', id: requestId, modelId: candidate.modelId, ...p }));
    } catch (e) {
      // The file itself is unavailable: other backends would fail the same way.
      const what = candidate.cache === false || candidate.file ? 'File not available' : 'Download failed';
      reasons.push({ modelId: candidate.modelId, backend, reason: `${what}: ${errorText(e)} (other backends skipped)` });
      return undefined;
    }
    try {
      post({ type: 'progress', id: requestId, modelId: candidate.modelId, phase: 'init', loadedBytes: 0 });
      const engine = await withTimeout(
        create(stream, BACKEND[backend]),
        timeoutMs,
        `Loading ${candidate.modelId} on ${backend}`,
      );
      return { engine, backend };
    } catch (e) {
      reasons.push({ modelId: candidate.modelId, backend, reason: errorText(e) });
    }
  }
  return undefined;
}

function textOf(message: Message): string {
  const c = message.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.map((part) => (part.type === 'text' ? String(part.text ?? '') : '')).join('');
}

async function handle(msg: WorkerIn): Promise<void> {
  switch (msg.type) {
    case 'init': {
      await ensureRuntime(msg.runtime.source, msg.runtime.fallback ?? false);
      post({ type: 'ready', id: msg.id });
      return;
    }

    case 'loadModels': {
      const { plan } = msg;
      const reasons: FallbackReason[] = [];
      await llm?.delete();
      await embedder?.delete();
      llm = undefined;
      embedder = undefined;

      // Embedder first (smaller, needed by every feature).
      const emb = await tryLoad(msg.id, plan.embed, plan.backends, plan.timeoutMs, reasons, (model, backend) =>
        EmbeddingEngine.create({ model, backend }),
      );
      if (!emb) throw new Error(`Could not load the embedding model. ${reasons.map((r) => `${r.modelId}/${r.backend}: ${r.reason}`).join(' | ')}`);
      embedder = emb.engine;
      const embLoaded: LoadedModel = { modelId: plan.embed.modelId, backend: emb.backend };

      let llmLoaded: LoadedModel | undefined;
      for (const candidate of plan.llm) {
        const got = await tryLoad(msg.id, candidate, plan.backends, plan.timeoutMs, reasons, (model, backend) =>
          Engine.create({ model, backend, mainExecutorSettings: { maxNumTokens: plan.maxNumTokens } }),
        );
        if (got) {
          llm = got.engine;
          llmLoaded = { modelId: candidate.modelId, backend: got.backend };
          break;
        }
      }
      if (!llmLoaded) throw new Error(`Could not load any language model. ${reasons.map((r) => `${r.modelId}/${r.backend}: ${r.reason}`).join(' | ')}`);

      post({ type: 'loaded', id: msg.id, embed: embLoaded, llm: llmLoaded, fallbackReasons: reasons });
      return;
    }

    case 'embed': {
      if (!embedder) throw new Error('Embedding model not loaded.');
      const res = await embedder.computeEmbedding(EMBED_PREFIX[msg.kind] + msg.text, { normalize: true });
      const vector = Float32Array.from(res.embedding);
      post({ type: 'embedding', id: msg.id, vector }, [vector.buffer]);
      return;
    }

    case 'embedBatch': {
      if (!embedder) throw new Error('Embedding model not loaded.');
      const res = await embedder.computeEmbeddingBatch(
        msg.texts.map((t) => EMBED_PREFIX[msg.kind] + t),
        { normalize: true },
      );
      const vectors = res.map((r) => Float32Array.from(r.embedding));
      post({ type: 'embeddings', id: msg.id, vectors }, vectors.map((v) => v.buffer));
      return;
    }

    case 'generate': {
      if (!llm) throw new Error('Language model not loaded.');
      // A fresh conversation per call: context is managed by the app, not by LiteRT-LM history.
      const conversation = await llm.createConversation({
        sessionConfig: msg.maxOutputTokens ? { maxOutputTokens: msg.maxOutputTokens } : undefined,
        preface: msg.system ? { messages: [{ role: 'system', content: msg.system }] } : undefined,
      });
      activeConversations.set(msg.id, conversation);
      try {
        const reader = conversation.sendMessageStreaming(msg.prompt).getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const text = textOf(value);
          if (text) post({ type: 'token', id: msg.id, text });
          if (cancelled.has(msg.id)) {
            await reader.cancel();
            break;
          }
        }
        if (cancelled.has(msg.id)) {
          post({ type: 'cancelled', id: msg.id });
        } else {
          let tokenCount: number | undefined;
          try {
            tokenCount = await conversation.getTokenCount();
          } catch {
            tokenCount = undefined;
          }
          post({ type: 'done', id: msg.id, tokenCount });
        }
      } catch (e) {
        if (cancelled.has(msg.id)) post({ type: 'cancelled', id: msg.id });
        else throw e;
      } finally {
        cancelled.delete(msg.id);
        activeConversations.delete(msg.id);
        await conversation.delete().catch(() => undefined);
      }
      return;
    }

    case 'countTokens': {
      // LiteRT-LM only counts tokens of an existing conversation (getTokenCount()),
      // so budgeting uses an estimate (see src/inference/tokens.ts; calibrated by the spike).
      post({ type: 'count', id: msg.id, count: estimateTokens(msg.text), estimated: true });
      return;
    }

    case 'resources': {
      const urls = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => e.name);
      post({ type: 'resources', id: msg.id, urls });
      return;
    }

    case 'cancel': {
      const conversation = activeConversations.get(msg.id);
      if (conversation) {
        cancelled.add(msg.id);
        conversation.cancel();
      }
      return;
    }
  }
}

scope.onmessage = (event: MessageEvent<unknown>) => {
  const parsed = WorkerIn.safeParse(event.data);
  if (!parsed.success) {
    const id = typeof (event.data as { id?: unknown })?.id === 'string' ? (event.data as { id: string }).id : 'unknown';
    post({ type: 'error', id, message: `Invalid worker message: ${parsed.error.issues[0]?.message ?? 'unknown'}` });
    return;
  }
  handle(parsed.data).catch((e) => post({ type: 'error', id: parsed.data.id, message: errorText(e) }));
};
