# Installation

## Requirements

- **Node.js 22.12 or newer** (check with `node -v`)
- **Chrome or Edge** with **WebGPU**. Check `chrome://gpu`: "WebGPU: Hardware accelerated" should be listed. If not, update the browser and GPU driver.
- **Free disk space** for the models in browser storage: about 2.5 GB (E2B + embedder), about 5.5 GB if Gemma 4 E4B also loads.

## Install

```
cd D:\ShipGavel
npm install
```

## Run

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server at http://localhost:5173 |
| `npm run build` | Typecheck, then build the static app into `dist/` |
| `npm run preview` | Serve the built `dist/` at http://localhost:4173 |
| `npm run typecheck` | TypeScript check only |
| `npm test` | Run unit tests (Vitest) |

The app uses hash URLs (for example `http://localhost:5173/#/loader`), so the built `dist/` folder works on any static file server.

Always open the app through `http://localhost` (or https). WebGPU is not available when an HTML file is opened directly from disk.

## First model load

1. Open **Loader** and click **Load models**.
2. The first time, each model is downloaded from Hugging Face into browser storage (progress is shown). Later loads read from storage.
3. The browser may ask to allow persistent storage; allow it so the models are not evicted.
4. Keep the same address and port (`localhost:5173`): browser storage is per address.

Download sizes: EmbeddingGemma 2 — 485 MB · Gemma 4 E2B — 2.01 GB. The shipped `public/config.json` loads **Gemma 4 E2B only**. Gemma 4 E4B (2.97 GB) is downloaded only if you add it to `llmChain`.

## Configuration

Precedence: **Settings (stored in the browser) > `public/config.json` > `.env` > built-in defaults**. The **Settings** page writes the top layer (only the values you change). Invalid values or unknown model IDs are reported on the Loader before anything downloads.

| `config.json` key | `.env` variable | Default | Meaning |
|---|---|---|---|
| `llmChain` | `VITE_LLM_CHAIN` | `["gemma-4-E4B","gemma-4-E2B"]` (shipped `config.json`: `["gemma-4-E2B"]`) | Language models to try, in order |
| `embedModel` | `VITE_EMBED_MODEL` | `embeddinggemma-2-740m` | Embedding model |
| `modelSource` | `VITE_MODEL_SOURCE` | `hf` | Where model files come from: `hf` (Hugging Face → browser storage), `local` (`modelBaseUrl` folder), `file` (picked on the Loader) |
| `runtimeSource` | `VITE_RUNTIME_SOURCE` | `cdn` | Where the LiteRT-LM WASM runtime comes from: `cdn` (jsDelivr) or `local` (`wasm/` next to the app) |
| `backendChain` | `VITE_BACKEND_CHAIN` | `["webgpu","cpu"]` | Backends to try, in order |
| `loadTimeoutMs` | `VITE_LOAD_TIMEOUT_MS` | `180000` | Timeout per load attempt |
| `clerkThreshold` | `VITE_CLERK_THRESHOLD` | `0.55` | Hearing: minimum bench score (above 0, up to 1); below it the question goes to General |
| `clerkMargin` | `VITE_CLERK_MARGIN` | `0.03` | Hearing: the best bench must lead the second by at least this much (0 to below 1), else General |
| `recordThreshold` | `VITE_RECORD_THRESHOLD` | `0.92` | Hearing: minimum similarity to reuse a saved answer (above 0, up to 1). The ID, keyword and status guards apply as well |
| `caseFileThreshold` | `VITE_CASEFILE_THRESHOLD` | `0.5` | Hearing: minimum similarity for a Case File entry to be recalled into an answer (above 0, up to 1) |
| `evidenceOk` | `VITE_EVIDENCE_OK` | `0.75` | Evidence: sentence similarity for ✅ supported (above 0, up to 1) |
| `evidenceWeak` | `VITE_EVIDENCE_WEAK` | `0.6` | Evidence: sentence similarity for ⚠ weak; below it ❌. Must not be higher than `evidenceOk` |
| `inferredThreshold` | `VITE_INFERRED_THRESHOLD` | `0.75` | Docket: minimum similarity (above 0, up to 1) for an unlinked test to count as inferred coverage. Higher = fewer, safer matches |
| `maxNumTokens` | — | `8192` | Context size of the language model |
| `modelUrlOverrides` | — | `{}` | Per-model URL override, e.g. `{"gemma-4-E4B": "https://example.invalid/x.litertlm"}` to test the fallback |

- `.env.example` lists the `.env` variables. Copy it to `.env` and fill in only what you want to change. Only non-secret values belong there: they are bundled into the public build.
- `public/config.json` is plain JSON (no comments); unknown keys are rejected.
- The shipped `config.json` uses `"llmChain": ["gemma-4-E2B"]` (fast on integrated GPUs, smaller download). To try E4B first with E2B as fallback, set `"llmChain": ["gemma-4-E4B", "gemma-4-E2B"]`.

Measured on an Intel integrated GPU (Chrome): models load from storage in ~9 s; ~1,000-token prompt → first token in ~2 s; ~10 tokens/s generation; Stop within ~0.1 s.

## Hearing Clerk thresholds

The Hearing page shows every bench's score for each question. If questions land on General too often, lower `clerkThreshold` (e.g. `VITE_CLERK_THRESHOLD=0.5`); if they land on the wrong bench, raise it or raise `clerkMargin`. Restart `npm run dev` after editing `.env`, or reload the page after editing `public/config.json`.

## Offline mode (local folder or pendrive)

1. **Get the model files** (once, on a machine with internet) from Hugging Face `litert-community`:

   | File | Size | Needed for |
   |---|---|---|
   | `embeddinggemma-2-740m.litertlm` | about 485 MB | always |
   | `gemma-4-E2B-it-web.litertlm` | about 2.01 GB | default `llmChain` |
   | `gemma-4-E4B-it-web.litertlm` | about 2.97 GB | only if `llmChain` includes `gemma-4-E4B` |

   Download links: [EmbeddingGemma 2](https://huggingface.co/litert-community/embeddinggemma-2-740m-litert-lm/resolve/main/embeddinggemma-2-740m.litertlm) · [Gemma 4 E2B](https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-web.litertlm). The Loader page lists the exact file names it expects.
2. **Put them in `public\models\`** (create the folder). Check each file's size in Explorer (Properties) against the table: a partly copied file fails to load. `public/models/` is in `.gitignore`, so the files are never committed.
3. **Build** (needs the internet once, for `npm install`):
   ```
   npm install
   npm run build
   ```
   `npm run build` empties `dist/`, then builds the app, copies the LiteRT-LM runtime into `dist/wasm/` (8 files, about 116 MB) and copies everything in `public/` into `dist/` (so `public/models/` becomes `dist/models/`). If the runtime package is missing or not version 0.20.0 it stops with an error.
4. **Serve `dist`** (any static server works; Python is built into most machines):
   ```
   cd dist
   python -m http.server 8000
   ```
   Open `http://localhost:8000`. Do not open `index.html` by double-clicking: WebGPU and the worker need `http://localhost`.
5. **Network off.** On **Loader**, click **Offline preset** (the page reloads). The models load (automatically next time). Run **Network self-check** → `0 external requests`.

**Rebuild after code changes:** `dist/` is a snapshot. After pulling or changing code, run `npm run build` again. Every build empties `dist/` and refills it, so keep the model files in `public\models\` (not only in `dist\models\`) — they are copied back automatically. A build with the models in place takes a little longer because it copies about 2.5 GB.

**Pendrive:** copy the whole `dist` folder (app + `wasm/` + `models/`, about 2.7 GB with E2B) to the pendrive and run step 4 from the pendrive's `dist` folder. Use **exFAT** (recommended for large files; FAT32 also works because every model file is under its 4 GB per-file limit, but exFAT avoids surprises if a larger model is added). Reading 2.5 GB from a USB 2 stick takes noticeably longer than from an internal disk.

**Same address and port:** releases, the Record, the Case File and the Hearing log live in the browser per address and port. `http://localhost:8000` (offline) does not see what you filed at `http://localhost:5173` (dev). Use **Filing → Export release (.json)** on one and **Import a release** on the other. Always start the server on the same port.

**Without a server:** on **Loader → Load from files on this computer**, drop or choose the model files from any folder (still served as `http://localhost`, but the models can live anywhere). Picked files are read directly and must be picked again after a reload.

**Config keys** (`.env` or `public/config.json`; the Offline preset sets the first three in the browser):

| Key (`config.json`) | `.env` | Default | Meaning |
|---|---|---|---|
| `runtimeSource` | `VITE_RUNTIME_SOURCE` | `cdn` | `cdn` (jsDelivr) or `local` (`wasm/` next to the app) |
| `modelSource` | `VITE_MODEL_SOURCE` | `hf` | `hf` (Hugging Face, kept in browser storage), `local` (files under `modelBaseUrl`) or `file` (picked on Loader) |
| `allowNetworkFallback` | `VITE_ALLOW_NETWORK_FALLBACK` | `false` | `true` = download a missing local file / runtime from the network |
| `modelBaseUrl` | `VITE_MODEL_BASE_URL` | `/models/` | Where local model files are served |

## Record and Case File thresholds

A Hearing answer shows the closest saved question's score when the Record is not used, and each recalled Case File entry's score. If clearly repeated questions are not reused, lower `recordThreshold` slightly (e.g. `0.88`); if unrelated Case File entries are recalled, raise `caseFileThreshold` (e.g. `0.7`).

## Evidence thresholds

Each tagged sentence shows its closest source and score. The number, ID and row-fact rules mark wrong sentences ❌ whatever the similarity; the thresholds only grade the rest. If too many correct sentences show ⚠, lower `evidenceOk` a little; if loosely related sentences show ✅, raise it.

## Dev test hook (dev server only)

On **Hearing** with `npm run dev`, a **Dev only — seed a bad answer** control replaces the model's answer with a deliberately bad one (3 of 4 sentences without evidence): **bad once** shows the retry and "Refined once"; **bad twice** shows the warning banner and the answer is not saved to the Record. It is not part of `npm run build`.

## Models load automatically

After the first download, opening the app (or pressing F5) loads the models on its own when every model in `llmChain` and `embedModel` is in browser storage. If you add a model to `llmChain` that is not downloaded yet, open **Loader** and click **Load models** once.

## Docket inference threshold

To change it, set `VITE_INFERRED_THRESHOLD=0.8` in `.env` (restart `npm run dev`), or `"inferredThreshold": 0.8` in `public/config.json` (reload the page). No re-index is needed; the Docket shows each inferred match's score and, for uncovered requirements, the closest unlinked test's score, so you can see where the line falls on your data.

## Sample data

1. Load the models on **Loader** (indexing needs the embedding model).
2. Open **Filing** and click **Load sample release (Northwind Pay R5)**: 20 requirements, 40 tests, 10 defects. Validation should show 0 errors and indexing should reach 100%.
3. The sample files are in `public/samples/`; copy them as templates for your own release.

**Validate** works without the models, so you can check your own CSVs before loading anything.

## Verdict rules

Verdict rules are edited on the **Verdict** page and stored in this browser (not in `.env` or `config.json`). They apply to every release; **Reset to default** restores the built-in rules. Clearing site data also resets them.

`tests/fixtures/go-release/` holds a small test release (96% pass, 4% uncovered, 1 open Critical) used to check that turning off the Critical rule gives GO. File it on Filing like any release; **Load sample release** switches back to Northwind Pay.

## Settings page

**Settings** changes thresholds and sources without editing files. Values are stored in this browser (per address and port) and win over `public/config.json` and `.env`.

1. Change a value → **Save**. Invalid values are refused with the reason (nothing is stored).
2. Threshold changes apply to the next question or page visit. Source changes (runtime, models, folder URL, network fallback, Offline preset) show **Reload now**.
3. **Reset** next to a value, or **Reset all to .env / config.json**, removes the stored values.

To change a value for every browser and machine, use `.env` or `public/config.json` instead and leave Settings empty.

## Ruling and PDF

The Ruling (Verdict page) exports `.md`, `.html` and PDF. PDF uses the browser's print dialog: choose **Save as PDF** as the destination, paper **A4**, and keep **Background graphics** on so the verdict colour prints. No extra install is needed. The `.html` file is self-contained and opens from disk with the network off.

## After updating to P10 (UI polish)

P10 adds UI packages (Radix UI, lucide-react, sonner, TanStack Table, react-dropzone, fonts). Run `npm install` once after pulling, then `npm run dev` or `npm run build` as before. Nothing else changes: data, settings and models stay in the browser.

## Where release data lives

- Releases are stored in **this browser's IndexedDB**, separately for each address and port. Data filed at `localhost:5173` (dev) is not visible at `localhost:4173` (preview). Keep using the same address.
- Clearing site data (browser settings, or DevTools → Application → Clear site data) deletes the releases and the downloaded models.

**See it:** DevTools (F12) → **Application** → **Storage → IndexedDB** → open a `shipgavel-…` database → click **kv**. Every database has one table `kv` (key → value); the key is the release ID (e.g. `northwind-pay-r5`), so all filed releases sit side by side.

| Database | Holds (key = release ID unless noted) |
|---|---|
| `shipgavel-release` | Release name, counts, data hash, index state |
| `shipgavel-rows` | Requirements, tests and defects rows |
| `shipgavel-vectors` | Row embeddings; `<release-id>:match` = title vectors for the Docket, `<release-id>:casefile` = Case File vectors |
| `shipgavel-casefile` | Case File entries |
| `shipgavel-record` | Saved answers (Record) |
| `shipgavel-hearings` | Hearing log |
| `shipgavel-verdicts` | Verdict history |
| `shipgavel-ruling` | Items added to the Ruling |
| `shipgavel-settings` | Key `app`: active release, Settings-page values, Verdict rules |

Look but do not edit values there: change data through the app or with Export / Import. Edited data can break a release, and an edited export is rejected on import.

## Backup and move a release

1. **Filing → Export release (.json)** downloads the release (rows, vectors, Case File, verdict history, saved answers, Hearing log and Ruling items), for example `shipgavel-northwind-pay-r5-2026-12-02.json`.
2. On another machine, another port or after clearing site data: **Filing → Import a release** and pick the file. If a release with the same name exists you are asked to replace it.
3. Counts and data hash match the exported release. If the embedding model is different on the new machine, **Re-index required** is shown; click **Re-index** after loading the models.

## Spike page (dev server only)

1. `npm run dev`, then open http://localhost:5173/#/spike
2. Click **Run all** (first run downloads about 2.5 GB into browser storage).
3. Click **Copy report**. Results for the reference machine are in `specs/spike-report.md`.
