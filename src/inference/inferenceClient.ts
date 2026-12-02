/**
 * Typed wrapper around the AI Worker. All LiteRT-LM access from the app goes through here.
 * One worker per page, created lazily outside React render (StrictMode-safe).
 */
import { useSyncExternalStore } from 'react';
import { WorkerOut, type FallbackReason, type LoadPlan, type LoadedModel, type ModelCandidate, type WorkerIn } from './schemas';
import type { EmbedKind } from './registry';
import type { AppConfig } from './config';
import { huggingFaceUrl, resolveModel } from './registry';

export interface ModelProgress {
  modelId: string;
  phase: 'download' | 'cache' | 'read' | 'init';
  loadedBytes: number;
  totalBytes?: number;
}

export type InferenceStatus =
  | { state: 'idle' }
  | { state: 'loading'; progress: Record<string, ModelProgress>; startedAt: number }
  | { state: 'ready'; embed: LoadedModel; llm: LoadedModel; fallbackReasons: FallbackReason[]; loadMs: number; auto?: boolean }
  | { state: 'error'; message: string; fallbackReasons?: FallbackReason[] };

type Listener = (msg: WorkerOut) => void;

/** Absolute URL of a local model file (resolved against the page, so the worker fetches the same path). */
export function localModelUrl(base: string, file: string): string {
  const joined = `${base.endsWith('/') ? base : `${base}/`}${file}`;
  return typeof location !== 'undefined' ? new URL(joined, location.href).href : joined;
}

class InferenceClient {
  private worker: Worker | undefined;
  private listeners = new Map<string, Listener>();
  private seq = 0;
  private status: InferenceStatus = { state: 'idle' };
  private statusListeners = new Set<() => void>();
  private initPromise: Promise<void> | undefined;

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../worker/inference.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<unknown>) => {
        const parsed = WorkerOut.safeParse(e.data);
        if (!parsed.success) return;
        this.listeners.get(parsed.data.id)?.(parsed.data);
      };
      this.worker.onerror = (e: ErrorEvent) => {
        const message = `AI worker crashed: ${e.message || 'unknown error'}`;
        for (const [id, fn] of this.listeners) fn({ type: 'error', id, message });
        this.listeners.clear();
        this.worker?.terminate();
        this.worker = undefined;
        this.initPromise = undefined;
        if (this.status.state === 'loading') this.setStatus({ state: 'error', message });
      };
    }
    return this.worker;
  }

  private nextId(prefix: string) {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  private send(msg: WorkerIn) {
    this.getWorker().postMessage(msg);
  }

  /** Sends a request and resolves on the first terminal reply. */
  private request<T extends WorkerOut['type']>(
    msg: WorkerIn,
    terminal: T,
    onOther?: (m: WorkerOut) => void,
  ): Promise<Extract<WorkerOut, { type: T }>> {
    return new Promise((resolve, reject) => {
      this.listeners.set(msg.id, (m) => {
        if (m.type === terminal) {
          this.listeners.delete(msg.id);
          resolve(m as Extract<WorkerOut, { type: T }>);
        } else if (m.type === 'error') {
          this.listeners.delete(msg.id);
          reject(new Error(m.message));
        } else {
          onOther?.(m);
        }
      });
      this.send(msg);
    });
  }

  /* ---------------- status store (for React) ---------------- */

  getStatus = (): InferenceStatus => this.status;

  subscribe = (fn: () => void): (() => void) => {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  };

  private setStatus(s: InferenceStatus) {
    this.status = s;
    this.statusListeners.forEach((fn) => fn());
  }

  /* ---------------- API ---------------- */

  /** Loads the runtime once per worker (a page reload is needed to switch CDN ↔ local). */
  init(runtime: AppConfig['runtimeSource'], fallback = false): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.request({ type: 'init', id: this.nextId('init'), runtime: { source: runtime, fallback } }, 'ready')
        .then(() => undefined)
        .catch((e) => {
          this.initPromise = undefined;
          throw e;
        });
    }
    return this.initPromise;
  }

  /**
   * Builds the load plan from config (registry files, overrides, chains) and the model source:
   *   hf    → Hugging Face URL, cached in Cache Storage
   *   local → modelBaseUrl + file name, streamed from the local server; Hugging Face only if
   *           allowNetworkFallback (strict offline otherwise)
   *   file  → the picked files (`files` by model ID)
   */
  static planFrom(config: AppConfig, files: Record<string, Blob> = {}): LoadPlan {
    const candidate = (id: string): ModelCandidate => {
      const entry = resolveModel(id);
      const override = config.modelUrlOverrides[id];
      const hf = huggingFaceUrl(entry);
      switch (config.modelSource) {
        case 'local':
          return { modelId: id, url: override ?? localModelUrl(config.modelBaseUrl, entry.file), fileName: entry.file, cache: false, fallbackUrl: config.allowNetworkFallback ? hf : undefined };
        case 'file':
          return { modelId: id, url: `file:${entry.file}`, fileName: entry.file, cache: false, file: files[id] };
        default:
          return { modelId: id, url: override ?? hf, fileName: entry.file };
      }
    };
    return {
      embed: candidate(config.embedModel),
      llm: config.llmChain.map(candidate),
      backends: config.backendChain,
      timeoutMs: config.loadTimeoutMs,
      maxNumTokens: config.maxNumTokens,
    };
  }

  async loadModels(config: AppConfig, opts: { auto?: boolean; files?: Record<string, Blob> } = {}): Promise<void> {
    if (this.status.state === 'loading') return;
    const startedAt = Date.now();
    const progress: Record<string, ModelProgress> = {};
    this.setStatus({ state: 'loading', progress: {}, startedAt });
    try {
      await this.init(config.runtimeSource, config.allowNetworkFallback);
      const loaded = await this.request(
        { type: 'loadModels', id: this.nextId('load'), plan: InferenceClient.planFrom(config, opts.files) },
        'loaded',
        (m) => {
          if (m.type === 'progress') {
            progress[m.modelId] = { modelId: m.modelId, phase: m.phase, loadedBytes: m.loadedBytes, totalBytes: m.totalBytes };
            this.setStatus({ state: 'loading', progress: { ...progress }, startedAt });
          }
        },
      );
      this.setStatus({
        state: 'ready',
        embed: loaded.embed,
        llm: loaded.llm,
        fallbackReasons: loaded.fallbackReasons,
        loadMs: Date.now() - startedAt,
        auto: opts.auto,
      });
    } catch (e) {
      this.setStatus({ state: 'error', message: (e as Error).message });
    }
  }

  /** Self-check (P8): every URL the worker requested (runtime, models). */
  async workerResources(): Promise<string[]> {
    if (!this.worker) return [];
    return (await this.request({ type: 'resources', id: this.nextId('res') }, 'resources')).urls;
  }

  async embed(text: string, kind: EmbedKind): Promise<Float32Array> {
    const r = await this.request({ type: 'embed', id: this.nextId('emb'), text, kind }, 'embedding');
    return r.vector;
  }

  async embedBatch(texts: string[], kind: EmbedKind): Promise<Float32Array[]> {
    const r = await this.request({ type: 'embedBatch', id: this.nextId('embb'), texts, kind }, 'embeddings');
    return r.vectors;
  }

  async countTokens(text: string): Promise<{ count: number; estimated: boolean }> {
    const r = await this.request({ type: 'countTokens', id: this.nextId('tok'), text }, 'count');
    return { count: r.count, estimated: r.estimated };
  }

  /**
   * Streams generated text. Call `cancel()` on the returned handle to stop;
   * the iterator then ends and `result` resolves with `cancelled: true`.
   */
  stream(prompt: string, opts: { system?: string; maxOutputTokens?: number } = {}) {
    const id = this.nextId('gen');
    const queue: string[] = [];
    let wake: (() => void) | undefined;
    let finished = false;
    let failure: Error | undefined;
    let resolveResult!: (r: { cancelled: boolean; tokenCount?: number }) => void;
    let rejectResult!: (e: Error) => void;
    const result = new Promise<{ cancelled: boolean; tokenCount?: number }>((res, rej) => {
      resolveResult = res;
      rejectResult = rej;
    });
    result.catch(() => undefined);

    const finish = () => {
      finished = true;
      this.listeners.delete(id);
      wake?.();
    };

    this.listeners.set(id, (m) => {
      if (m.type === 'token') {
        queue.push(m.text);
        wake?.();
      } else if (m.type === 'done') {
        resolveResult({ cancelled: false, tokenCount: m.tokenCount });
        finish();
      } else if (m.type === 'cancelled') {
        resolveResult({ cancelled: true });
        finish();
      } else if (m.type === 'error') {
        failure = new Error(m.message);
        rejectResult(failure);
        finish();
      }
    });
    this.send({ type: 'generate', id, prompt, ...opts });

    const tokens: AsyncIterable<string> = {
      [Symbol.asyncIterator]: async function* () {
        for (;;) {
          if (queue.length) {
            yield queue.shift()!;
            continue;
          }
          if (finished) {
            if (failure) throw failure;
            return;
          }
          await new Promise<void>((r) => (wake = r));
          wake = undefined;
        }
      },
    };

    return {
      tokens,
      result,
      cancel: () => this.send({ type: 'cancel', id }),
    };
  }

  /** Convenience: full text of a generation. */
  async generate(prompt: string, opts: { system?: string; maxOutputTokens?: number } = {}): Promise<string> {
    const s = this.stream(prompt, opts);
    let out = '';
    for await (const t of s.tokens) out += t;
    await s.result;
    return out;
  }
}

export const inferenceClient = new InferenceClient();
export { InferenceClient };

export function useInferenceStatus(): InferenceStatus {
  return useSyncExternalStore(inferenceClient.subscribe, inferenceClient.getStatus, inferenceClient.getStatus);
}
