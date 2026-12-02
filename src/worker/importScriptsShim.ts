/// <reference lib="webworker" />
/**
 * LiteRT-LM's WASM loader (@litertjs/wasm-utils) loads its Emscripten glue with
 * `importScripts()`, which module workers reject. Vite needs module workers in dev,
 * so in a module worker we replace `importScripts` with an equivalent:
 * a synchronous fetch + global-scope (indirect) eval, which is what importScripts does.
 * Import this module first in every worker that uses LiteRT-LM.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope & { importScripts: (...urls: string[]) => void };

function isModuleWorker(): boolean {
  try {
    scope.importScripts(); // no-op in classic workers; throws in module workers
    return false;
  } catch {
    return true;
  }
}

if (isModuleWorker()) {
  scope.importScripts = (...urls: string[]) => {
    for (const url of urls) {
      const href = new URL(url, scope.location.href).href;
      const xhr = new XMLHttpRequest();
      xhr.open('GET', href, false);
      xhr.send();
      if (xhr.status < 200 || xhr.status >= 300) {
        throw new Error(`Failed to load script ${href} (HTTP ${xhr.status})`);
      }
      // Indirect eval runs in the worker's global scope, like a classic script.
      (0, eval)(`${xhr.responseText}\n//# sourceURL=${href}`);
    }
  };
}

export {};
