import { loadLiteRtLm } from '@litert-lm/core';

/**
 * LiteRT-LM WASM runtime loading (inside the AI Worker).
 * CDN mode: jsDelivr, pinned to the installed package version.
 * Local mode: `/wasm/`, copied from node_modules by scripts/copy-wasm.mjs before dev/build.
 */
export type RuntimeSource = 'cdn' | 'local';

/** Local runtime folder, next to the app (dist/wasm/ after a build). */
export const LOCAL_WASM_PATH = `${import.meta.env.BASE_URL ?? '/'}wasm/`;

/** Must match the exact version pinned in package.json (checked by a unit test). */
export const LITERT_VERSION = '0.20.0';

export function defaultWasmPath(): string {
  return `https://cdn.jsdelivr.net/npm/@litert-lm/core@${LITERT_VERSION}/wasm/`;
}

/**
 * Loads the runtime from a directory of LiteRT-LM WASM files.
 *
 * In a worker, the Emscripten glue resolves the `.wasm` file relative to the
 * worker script (self.location), not relative to the glue script, so it would
 * request it from the app's own folder. `Module.locateFile` (read once by the
 * loader, then cleared) points it at the runtime directory instead.
 */
export async function loadRuntimeFrom(dir: string): Promise<void> {
  const base = new URL(dir.endsWith('/') ? dir : `${dir}/`, self.location.href).href;
  (self as unknown as { Module?: { locateFile: (file: string) => string } }).Module = {
    locateFile: (file: string) => new URL(file, base).href,
  };
  try {
    await loadLiteRtLm(base);
  } catch (e) {
    const hint = base.startsWith('https://cdn.jsdelivr.net')
      ? 'check the internet connection (CDN mode)'
      : 'the runtime files are missing from the wasm/ folder: run `npm run build` (or `npm run wasm`) and copy the whole dist folder';
    throw new Error(`Could not load the LiteRT-LM runtime from ${base} — ${hint}. Details: ${(e as Error).message}`);
  }
}

let loading: Promise<void> | undefined;

/**
 * Loads the runtime once per worker; later calls return the same promise (no-op).
 * Local mode never touches the network unless `fallback` is true (network fallback allowed).
 */
export function ensureRuntime(source: RuntimeSource, fallback = false): Promise<void> {
  if (!loading) {
    loading = (async () => {
      switch (source) {
        case 'cdn':
          await loadRuntimeFrom(defaultWasmPath());
          return;
        case 'local':
          try {
            await loadRuntimeFrom(LOCAL_WASM_PATH);
          } catch (e) {
            if (!fallback) throw e;
            await loadRuntimeFrom(defaultWasmPath());
          }
          return;
      }
    })().catch((e) => {
      loading = undefined;
      throw e;
    });
  }
  return loading;
}
