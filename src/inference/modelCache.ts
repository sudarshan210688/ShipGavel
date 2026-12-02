/**
 * Persistent model cache (Cache Storage), usable inside the AI Worker.
 *
 * LiteRT-LM streams the model from its URL on every Engine.create() and has no
 * built-in persistent cache, and multi-GB responses are not reliably kept by the
 * browser's HTTP cache. So the first load downloads the file into Cache Storage
 * (with progress), and every load streams it back from there.
 */
export const MODEL_CACHE_NAME = 'shipgavel-models-v1';

export interface ByteProgress {
  phase: 'download' | 'cache' | 'read';
  loadedBytes: number;
  totalBytes?: number;
}

function countingStream(
  body: ReadableStream<Uint8Array>,
  phase: ByteProgress['phase'],
  totalBytes: number | undefined,
  onProgress: (p: ByteProgress) => void,
): ReadableStream<Uint8Array> {
  let loaded = 0;
  let lastReport = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        loaded += chunk.byteLength;
        const now = Date.now();
        if (now - lastReport > 250) {
          lastReport = now;
          onProgress({ phase, loadedBytes: loaded, totalBytes });
        }
        controller.enqueue(chunk);
      },
      flush() {
        onProgress({ phase, loadedBytes: loaded, totalBytes });
      },
    }),
  );
}

function sizeOf(res: Response): number | undefined {
  const n = Number(res.headers.get('content-length'));
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Downloads `url` into Cache Storage if needed, then returns a stream of the cached file. */
export async function openModelStream(
  url: string,
  onProgress: (p: ByteProgress) => void,
): Promise<ReadableStream<Uint8Array>> {
  const cache = await caches.open(MODEL_CACHE_NAME);
  let cached = await cache.match(url);

  if (!cached) {
    const res = await fetch(url);
    if (!res.ok || !res.body) {
      throw new Error(`Download failed (${res.status} ${res.statusText}) for ${url}`);
    }
    const total = sizeOf(res);
    const headers = new Headers({ 'content-type': 'application/octet-stream' });
    if (total) headers.set('content-length', String(total));
    try {
      await cache.put(url, new Response(countingStream(res.body, 'download', total, onProgress), { headers }));
    } catch (e) {
      throw new Error(`Could not store the model in browser storage (${(e as Error).message}). Free disk space or allow persistent storage.`);
    }
    cached = await cache.match(url);
    if (!cached?.body) throw new Error(`Model was downloaded but could not be read back from cache: ${url}`);
  }

  return countingStream(cached.body!, 'cache', sizeOf(cached), onProgress);
}

/** What the worker needs to open one model (see schemas.ts ModelCandidate). */
export interface ModelSourceSpec {
  url: string;
  fileName?: string;
  cache?: boolean;
  fallbackUrl?: string;
  file?: Blob;
}

/**
 * Opens a model from its source (P8):
 *   file     → read the picked file
 *   cache:false (local) → stream from the local server; missing → fallbackUrl if allowed, else a named error
 *   otherwise (hf) → Cache Storage, downloading once
 */
export async function openModel(src: ModelSourceSpec, onProgress: (p: ByteProgress) => void): Promise<ReadableStream<Uint8Array>> {
  if (src.file) return countingStream(src.file.stream(), 'read', src.file.size, onProgress);
  if (src.url.startsWith('file:')) throw new Error(`No file picked for ${src.fileName ?? 'this model'}. Choose it on the Loader page.`);
  if (src.cache === false) {
    let res: Response | undefined;
    try {
      res = await fetch(src.url, { cache: 'no-store' });
    } catch {
      res = undefined;
    }
    // A dev server answers unknown paths with index.html: that is a missing file too.
    const isHtml = res?.headers.get('content-type')?.includes('text/html');
    if (res?.ok && res.body && !isHtml) return countingStream(res.body, 'read', sizeOf(res), onProgress);
    await res?.body?.cancel();
    if (src.fallbackUrl) return openModelStream(src.fallbackUrl, onProgress);
    const status = res ? (isHtml ? 'not found' : `${res.status} ${res.statusText}`.trim()) : 'server not reachable';
    throw new Error(`Model file missing: ${src.fileName ?? src.url} (${status} at ${src.url}). Copy it into the models folder — Offline mode does not download it.`);
  }
  return openModelStream(src.url, onProgress);
}

/** Lists cached model URLs (for the Loader). */
export async function listCachedModels(): Promise<string[]> {
  const cache = await caches.open(MODEL_CACHE_NAME);
  return (await cache.keys()).map((r) => r.url);
}

export async function deleteCachedModel(url: string): Promise<boolean> {
  const cache = await caches.open(MODEL_CACHE_NAME);
  return cache.delete(url);
}
