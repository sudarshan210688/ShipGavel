# spike-report.md — ShipGavel P1 (LiteRT-LM.js assumptions)

> Status: DONE 2026-12-02. All checks PASS. No Architecture change required.
> Package: `@litert-lm/core` 0.20.0 (exact pin).
> Test machine: Windows 10/11, Chrome 158, Intel Gen12LP integrated GPU (WebGPU on, JSPI on), maxBufferSize 2 GB, storage quota ~10.7 GB.

| # | Assumption | Result | Evidence | Fallback |
|---|---|---|---|---|
| V1 | LiteRT-LM runs inside a Web Worker | PASS | EmbeddingGemma 2 in a module worker: 768 dims, norm 1.0; load 14.1 s (incl. first download), one embedding 3.4 s (first call) | — (needs the two worker fixes below) |
| V2 | Embedder + E2B fit in GPU memory together | PASS | E2B load 71.7 s (incl. first 2 GB download); reply "OK"; embedder still works afterwards; first token 6.2 s; decode 10.4 tokens/s | — |
| V3 | CPU backend selectable from JS | PASS | `backend: Backend.CPU` works; embedder load 2.9 s but one embedding took **24 s** | CPU stays as last resort only (see impact) |
| V4 | System prompt via conversation `preface` | PASS | Reply "BANANA" to an unrelated question | — |
| V5 | WASM folder path in the npm package | PASS | `node_modules/@litert-lm/core/wasm/` (4 builds: JSPI/Asyncify × relaxed-SIMD/compat, ~120 MB); runtime loaded from local path; 0 CDN requests | P8 copies this folder to `public/wasm/` |
| V6 | `getTokenCount()` signature | PASS | `Conversation.getTokenCount(): Promise<number>` (whole conversation, no text argument). 245 chars → 47 tokens = 5.21 chars/token | Budgeting uses an estimate: `CHARS_PER_TOKEN = 4` (conservative for IDs/CSV text) |
| V7 | LangGraph web entry works in Vite | PASS | `@langchain/langgraph` 1.7.6 `/web` + MemorySaver built with Vite 8.4.0 and ran in Chromium | — |

## Fixes required by the package (inside `src/ai` / `src/worker` only)
1. **`importScripts` in module workers** — LiteRT-LM's loader (`@litertjs/wasm-utils`) uses `importScripts()`, rejected by module workers (needed by Vite dev). Fix: `src/worker/importScriptsShim.ts`.
2. **`.wasm` location in a worker** — glue resolves `.wasm` relative to the worker script. Fix: `Module.locateFile` in `loadRuntimeFrom()` (`src/ai/runtime.ts`).
3. **No persistent model cache in `Engine.create()`** — Fix: `src/ai/modelCache.ts` (Cache Storage, download once, then stream from storage).
4. **`hf://` file choice depends on backend** — registry uses explicit `-web.litertlm` URLs with `Backend.GPU`.

## Impact on later phases (to watch, no spec change yet)
- **Prefill speed is the key unknown.** The spike measured 2.6 tokens/s prefill on a ~16-token prompt (dominated by first-call overhead). Hearing prompts carry ~1,000–2,000 tokens of evidence. The Loader dev panel now has a "Prefill test (~1,000 tokens)" to measure this at the P1 gate. If prefill stays slow, P5 lowers top-k / trims evidence harder, and P7's retry becomes optional.
- **Embedding speed:** ~3.4 s for the first embedding on GPU (warm-up). P2 indexing time per row is measured at P2; batch embedding (`computeEmbeddingBatch`) is used there.
- **CPU fallback is too slow for embeddings** (24 s each): kept in the chain as a last resort with a clear "very slow" warning; not usable for Filing at scale.
- **Hardware:** an integrated Intel GPU runs E2B. E4B (2.97 GB) on this machine is untested; the default chain tries E4B first.
