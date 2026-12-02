/**
 * Auto-load (T6.10a, P8): when the app opens and every configured model file is available
 * without a download — in browser storage (hf source) or on the local server (local source) —
 * load the models without a click. Otherwise nothing is downloaded until Load models is clicked.
 * Picked files (file source) cannot be reopened after a reload, so they are never auto-loaded.
 */
import { loadAppConfig } from './config';
import { InferenceClient, inferenceClient } from './inferenceClient';
import { listCachedModels } from './modelCache';
import type { LoadPlan } from './schemas';

const abs = (url: string, base?: string) => {
  try {
    return new URL(url, base).href;
  } catch {
    return url;
  }
};

/** True when the embedding model and every model in the LLM chain are cached. */
export function planIsCached(plan: LoadPlan, cachedUrls: string[], base?: string): boolean {
  const cached = new Set(cachedUrls.map((u) => abs(u, base)));
  return [plan.embed, ...plan.llm].every((m) => cached.has(abs(m.url, base)));
}

export type AutoLoadResult = 'loaded' | 'not-cached' | 'unsupported' | 'busy' | 'error';

let started: Promise<AutoLoadResult> | undefined;

/** True when every local model file answers on the local server (HEAD, same origin only). */
export async function localFilesPresent(plan: LoadPlan, fetcher: typeof fetch = fetch): Promise<boolean> {
  const all = [plan.embed, ...plan.llm];
  const ok = await Promise.all(
    all.map(async (m) => {
      try {
        const r = await fetcher(m.url, { method: 'HEAD', cache: 'no-store' });
        return r.ok && !r.headers.get('content-type')?.includes('text/html');
      } catch {
        return false;
      }
    }),
  );
  return ok.every(Boolean);
}

/** Runs once per page load. */
export function autoLoadModels(): Promise<AutoLoadResult> {
  started ??= (async (): Promise<AutoLoadResult> => {
    if (typeof caches === 'undefined' || typeof Worker === 'undefined') return 'unsupported';
    if (inferenceClient.getStatus().state !== 'idle') return 'busy';
    try {
      const config = await loadAppConfig();
      const plan = InferenceClient.planFrom(config);
      if (config.modelSource === 'file') return 'not-cached';
      const available = config.modelSource === 'local' ? await localFilesPresent(plan) : planIsCached(plan, await listCachedModels(), location.href);
      if (!available) return 'not-cached';
      await inferenceClient.loadModels(config, { auto: true });
      return inferenceClient.getStatus().state === 'ready' ? 'loaded' : 'error';
    } catch {
      return 'error'; // the Loader page shows config or load errors
    }
  })();
  return started;
}
