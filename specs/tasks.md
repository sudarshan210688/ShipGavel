# tasks.md — ShipGavel

> Status: APPROVED 2026-12-02. Derived from specs/plan.md (approved 2026-12-02) and specs/Architecture.md. One PHASE section per approval gate.
> Format: `- [ ] T<phase>.<n> <action> — done: <check>`. Tick `[x]` when done. Resume from the first unticked task.
> Every phase ends with the gate block (G tasks). Never start the next phase without APPROVE.
> No HTTP API: "worker" lists Worker messages added. Manual checks: Chrome/Edge with WebGPU via `npm run dev` unless stated.
> Pin every new dependency to an exact version (no `^` / `~`).

---

## PHASE 0 — Scaffold
goal: runnable empty app with Courtroom theme and 7 placeholder pages
files: package.json, tsconfig*.json, vite.config.ts, tailwind/postcss config, index.html, src/main.tsx, src/App.tsx, src/theme/tokens.ts, src/components/NavBar.tsx, src/pages/*.tsx, tests/smoke.test.ts, .gitignore, .env.example, README.md, Installation.md
worker: none

### Build
- [x] T0.1 Create Vite + React 18 + TypeScript project in repo root; scripts `dev`, `build`, `preview`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`) — done: `npm run dev` serves localhost:5173
- [x] T0.2 Set `"strict": true` in tsconfig — done: `npm run typecheck` 0 errors
- [x] T0.3 Install and configure Tailwind CSS per the installed version's official setup — done: a utility class renders on the page
- [x] T0.4 `src/theme/tokens.ts`: navy, brass, parchment, ink, verdict-go, verdict-conditional, verdict-nogo; wire into Tailwind theme — done: `bg-navy`, `text-brass`, `bg-verdict-go` render
- [x] T0.5 Router with 7 pages in `src/pages/`: Loader, Filing, Hearing, Docket, Verdict, CaseFile ("Case File"), Settings — each shows its title — done: all 7 routes render
- [x] T0.6 `src/components/NavBar.tsx`: top navigation bar with the 7 names, active-page state, visible focus ring — done: Tab key reaches every link
- [x] T0.7 `.gitignore`: node_modules, dist, .env, public/models — done: file present
- [x] T0.8 `.env.example` with header comment only ("non-secret VITE_* config; no API keys") — done: file present

### Tests
- [x] T0.9 Vitest config + `tests/smoke.test.ts` (renders App or asserts tokens) — done: `npm test` 1 passing

### Docs
- [x] T0.10 README.md: purpose, tagline, pages list, status "P0" — done: file present
- [x] T0.11 Installation.md: Node version, `npm install`, `npm run dev`, `build`, `test` — done: file present

### Gate
- [x] G0.1 Typecheck clean; tests green
- [x] G0.2 Manual: `npm run dev` → 7 pages open from nav; `npm run build` → `dist/` created; repo search for employer/organisation names → 0 matches
- [x] G0.3 README.md and Installation.md updated
- [x] G0.4 progress.md `## P0 Scaffold — DONE` (caveman) incl. verification results
- [x] G0.5 Print `PHASE 0 COMPLETE. Reply APPROVE to start PHASE 1: Spike + Loader.` and STOP

---

## PHASE 1 — Spike + Loader
goal: prove LiteRT-LM.js assumptions V1–V7, then load both models with fallback and config layers (Hugging Face + CDN only)
files: src/spike/Spike.tsx, specs/spike-report.md, src/worker/inference.worker.ts, src/inference/{inferenceClient,registry,config,runtime,schemas}.ts, public/config.json, src/pages/Loader.tsx, .env.example, tests/{config,registry,workerSchemas}.test.ts
worker: init, loadModels, embed, embedBatch, generate, countTokens, cancel

### Spike
- [x] T1.1 Install `@litert-lm/core` and `zod` (exact versions) — done: package.json shows exact versions
- [x] T1.2 `src/spike/Spike.tsx` at `/spike`, registered only in dev mode — done: route absent from `npm run build` output navigation
- [x] T1.3 V1: create Engine inside a module Web Worker — done: PASS/FAIL recorded
- [x] T1.4 V2: load EmbeddingGemma 2 then Gemma 4 E2B together; note load times — done: PASS/FAIL + times recorded
- [x] T1.5 V3: select CPU backend from JS — done: PASS/FAIL + method recorded
- [x] T1.6 V4: system prompt via conversation `preface` — done: PASS/FAIL recorded
- [x] T1.7 V5: locate WASM files in `node_modules/@litert-lm/core` and test `loadLiteRtLm(path)` — done: path recorded
- [x] T1.8 V6: `getTokenCount()` signature and output — done: recorded
- [x] T1.9 V7: `@langchain/langgraph` web entry builds in Vite (scratch import; package removed afterwards) — done: PASS/FAIL recorded; not left in dependencies
- [x] T1.10 Write `specs/spike-report.md`: V1–V7 PASS/FAIL, fallback chosen per FAIL — done: file present. If a FAIL needs an Architecture change → STOP and ask for approval

### Build
- [x] T1.11 `src/inference/schemas.ts`: Zod schemas for all Worker messages (Architecture §8) — done: typecheck clean
- [x] T1.12 `src/inference/registry.ts`: gemma-4-E2B, gemma-4-E4B, embeddinggemma-2-740m with repo, `-web` file, size; `resolveModel(id)` throws on unknown ID — done: unit test
- [x] T1.13 `src/inference/config.ts`: defaults < `.env` < `public/config.json`; Zod-validated; optional `modelUrlOverrides` map (for fallback testing) — done: unit test
- [x] T1.14 `public/config.json` with documented defaults — done: loads without validation errors
- [x] T1.15 `src/inference/runtime.ts`: CDN mode, `loadLiteRtLm` called once per page — done: second call is a no-op
- [x] T1.16 `src/worker/inference.worker.ts`: `init`, `loadModels` (embedder first, LLM via model × backend chain, timeout, fallback reasons), `embed`/`embedBatch` (prefix by kind, normalize), `generate` (new conversation per call, stream tokens), `countTokens`, `cancel` — done: each message answered per §8 (main-thread equivalent if V1 FAIL)
- [x] T1.17 `src/inference/inferenceClient.ts`: typed promise API + async-iterator `stream()`; request ids; error mapping — done: used by Loader
- [x] T1.18 `src/pages/Loader.tsx`: WebGPU check with fix steps, progress, loaded model + backend, fallback reasons — done: visible on load
- [x] T1.19 Loader dev panel: "Embed test" (shows length + norm) and "Generate test" (stream + Stop) — done: both work
- [x] T1.20 `.env.example`: VITE_LLM_CHAIN, VITE_EMBED_MODEL, VITE_MODEL_SOURCE, VITE_RUNTIME_SOURCE, VITE_BACKEND_CHAIN, VITE_LOAD_TIMEOUT_MS with blank values and comments — done: file updated

### Tests
- [x] T1.21 `tests/config.test.ts`: layer precedence, invalid values rejected — done: green
- [x] T1.22 `tests/registry.test.ts`: known IDs resolve, unknown ID throws — done: green
- [x] T1.23 `tests/workerSchemas.test.ts`: valid/invalid messages — done: green

### Docs
- [x] T1.24 README: Loader, models used — done
- [x] T1.25 Installation: config keys, `.env.example`, `config.json`, WebGPU requirements (`chrome://gpu`), first-download sizes — done

### Gate
- [x] G1.1 Typecheck clean; tests green
- [x] G1.2 Manual: Loader loads embedder then LLM (model + backend shown); `modelUrlOverrides` with unreachable E4B URL → E2B loads with E4B reason shown; `llmChain: ["unknown-model"]` → error before any download; Embed test norm ≈ 1; Generate test streams; Stop < 1 s
- [x] G1.3 README.md and Installation.md updated
- [x] G1.4 progress.md `## P1 Spike + Loader — DONE` (caveman) incl. spike results and verification
- [x] G1.5 Print `PHASE 1 COMPLETE. Reply APPROVE to start PHASE 2: Filing.` and STOP

---

## PHASE 2 — Filing
goal: import a release from 3 CSVs, index, persist, export/import
files: src/lib/{schemas,csv,store,indexer,exportImport}.ts, src/inference/config.ts, src/pages/Filing.tsx, public/samples/{requirements,tests,defects}.csv, tests/{csv,store,exportImport}.test.ts
worker: none new

### Build
- [x] T2.1 Install `idb-keyval`, `papaparse` (+ types); dev `fake-indexeddb` (exact versions) — done: package.json
- [x] T2.2 `src/lib/schemas.ts`: Zod row schemas for requirements, tests, defects (Architecture §5.1) — done: typecheck clean
- [x] T2.3 `src/lib/csv.ts`: parse + validate → { rows, errors (missing column, bad enum, duplicate ID), warnings (unknown referenced ID) } — done: unit tests
- [x] T2.4 `public/samples/` Northwind Pay CSVs (~20 requirements, ~40 tests, ~10 defects) containing: an uncovered P1 requirement; an open Critical defect linked to a requirement; failed and flaky tests; one requirement covered only by a similar unlinked test — done: loads with 0 errors
- [x] T2.5 `src/lib/store.ts`: stores `release`, `rows`, `vectors`, `casefile`, `settings` keyed by release id — done: unit tests
- [x] T2.6 `src/lib/indexer.ts`: chunk text per §5.1, `embedBatch` (document prefix) with progress, save vectors — done: progress reaches 100%
- [x] T2.7 `dataHash` + `embedModelId` on release; "Re-index required" when embed model differs — done: manual check
- [x] T2.8 Auto Case File "flaky module" entries from `tests.flaky = Y` — done: entries in `casefile` store
- [x] T2.9 `src/lib/exportImport.ts`: export release `.json`; import with Zod validation — done: round-trip test
- [x] T2.10 `src/inference/config.ts`: add Settings layer (IndexedDB) on top — done: unit test precedence
- [x] T2.11 `src/pages/Filing.tsx`: upload 3 files, "Load sample release", validation report, progress, counts, Export/Import buttons — done: manual

### Tests
- [x] T2.12 `tests/csv.test.ts`: missing column, bad enum, duplicate ID, unknown reference warning — done: green
- [x] T2.13 `tests/store.test.ts` (fake-indexeddb): save/load; `dataHash` stable for same input — done: green
- [x] T2.14 `tests/exportImport.test.ts`: export → import identical counts and hash; invalid JSON rejected — done: green

### Docs
- [x] T2.15 README: Filing, CSV templates — done
- [x] T2.16 Installation: sample data, same-port rule, Export/Import as backup — done

### Gate
- [x] G2.1 Typecheck clean; tests green
- [x] G2.2 Manual: Load sample → 0 errors, 100% indexed; reload keeps data; `tests.csv` without `status` → error names column; duplicate `req_id` → error; unknown `req_ids` → warning; Export → clear site data → Import → same counts + hash; changed embed model → "Re-index required"
- [x] G2.3 README.md and Installation.md updated
- [x] G2.4 progress.md `## P2 Filing — DONE` (caveman) incl. verification results
- [x] G2.5 Print `PHASE 2 COMPLETE. Reply APPROVE to start PHASE 3: Docket.` and STOP

---

## PHASE 3 — Docket (+ LangChain adapters)
goal: uncovered / at-risk requirements with LLM explanations and suggested tests
files: src/inference/{ChatLiteRT,LiteRTEmbeddings}.ts, src/lib/{prompts,docket,similarity}.ts, src/pages/Docket.tsx, tests/{docket,similarity}.test.ts
worker: none new

### Build
- [x] T3.1 Install `@langchain/core` (exact version) — done: package.json
- [x] T3.2 `src/lib/similarity.ts`: `dot`, `topK` — done: unit tests
- [x] T3.3 `src/inference/LiteRTEmbeddings.ts`: extends `Embeddings`; `embedQuery` = query prefix, `embedDocuments` = document prefix, via inferenceClient — done: returns normalized vectors
- [x] T3.4 `src/inference/ChatLiteRT.ts`: extends `SimpleChatModel`; `_llmType`, `_call`, `_streamResponseChunks`; abort → `cancel` — done: streams in Docket
- [x] T3.5 `src/lib/prompts.ts`: shared ICEPOT system rules (cite IDs, only given blocks, no GO/NO-GO, "No evidence on record") + Docket explanation template — done: typecheck clean
- [x] T3.6 `src/lib/docket.ts`: explicit link → inferred (title/description match vectors, unlinked tests only, ≥ `inferredThreshold` default 0.75, configurable), labelled → UNCOVERED → AT RISK (all linked tests Fail/Blocked/Not Run; Open linked defect); `uncovered_pct` — done: unit tests
- [x] T3.7 `src/pages/Docket.tsx`: list sorted P1 first, UNCOVERED, AT RISK; labels incl. "inferred" — done: manual
- [x] T3.8 Docket "Explain" per case and "Explain all": stream why it matters + 2–3 suggested tests citing IDs; Stop — done: manual

### Tests
- [x] T3.9 `tests/docket.test.ts`: fixture covering explicit, inferred, uncovered, at-risk (test), at-risk (defect); `uncovered_pct` — done: green
- [x] T3.10 `tests/similarity.test.ts`: dot of normalized vectors, topK order — done: green

### Docs
- [x] T3.11 README: Docket — done

### Gate
- [x] G3.1 Typecheck clean; tests green
- [x] G3.2 Manual (sample release): uncovered P1 shows UNCOVERED; Critical-linked requirement shows AT RISK (defect); inferred case labelled "inferred"; "Explain" streams tests citing the requirement ID; Stop works
- [x] G3.3 README.md and Installation.md updated (Installation: no change noted)
- [x] G3.4 progress.md `## P3 Docket — DONE` (caveman) incl. verification results
- [x] G3.5 Print `PHASE 3 COMPLETE. Reply APPROVE to start PHASE 4: Verdict.` and STOP

---

## PHASE 4 — Verdict
goal: deterministic Go/No-Go with visible criteria, editable rules and history
files: src/lib/{metrics,rules}.ts, src/lib/store.ts (verdicts), src/pages/Verdict.tsx, tests/{metrics,rules}.test.ts
worker: none

### Build
- [x] T4.1 `src/lib/metrics.ts`: executed, pass_rate, execution_rate, open_blockers, open_criticals, uncovered_pct (from docket); 0 executed → 0% with note — done: unit tests
- [x] T4.2 `src/lib/rules.ts`: default rules (Architecture §6.4) + Zod rule schema; evaluate → verdict + criteria pass/fail — done: unit tests
- [x] T4.3 `verdicts` store: append timestamped snapshot per computation — done: persists after reload
- [x] T4.4 `src/pages/Verdict.tsx`: badge (icon + text), criteria list, metric values — done: manual
- [x] T4.5 Rules editor on Verdict page; save to settings; "Reset to default" — done: manual
- [x] T4.6 History list on Verdict page — done: manual

### Tests
- [x] T4.7 `tests/metrics.test.ts`: sample-release values match hand calculation; zero-executed case — done: green
- [x] T4.8 `tests/rules.test.ts`: GO, CONDITIONAL GO, NO-GO fixtures — done: green

### Docs
- [x] T4.9 README: Verdict and default rules — done

### Gate
- [x] G4.1 Typecheck clean; tests green
- [x] G4.2 Manual: sample release → NO-GO with "open Critical > 0" failing; disable that rule + fixture (pass 96%, uncovered 4%) → GO; Reset restores defaults; history persists after reload
- [x] G4.3 README.md and Installation.md updated
- [x] G4.4 progress.md `## P4 Verdict — DONE` (caveman) incl. verification results
- [x] G4.5 Print `PHASE 4 COMPLETE. Reply APPROVE to start PHASE 5: Hearing core.` and STOP

---

## PHASE 5 — Hearing core (LangGraph)
goal: question → bench routing → retrieval → streamed, cited answer
files: src/graph/{state,hearingGraph}.ts, src/graph/nodes/{questionInput,clerk,retrieve,generate}.ts, src/lib/{clerk,clerk.exemplars,prompts}.ts, src/pages/Hearing.tsx, tests/{clerk,questionInput,retrieve}.test.ts
worker: none new

### Build
- [x] T5.1 Install `@langchain/langgraph` (exact version; web entry per spike V7, or fallback state machine) — done: builds in Vite
- [x] T5.2 `src/graph/state.ts`: state per Architecture §5.4 (fields used up to P5) — done: typecheck clean
- [x] T5.3 `src/lib/clerk.exemplars.ts`: 6–8 exemplars × 5 benches — done: file present
- [x] T5.4 `src/lib/clerk.ts`: max-dot per bench, +0.05 keyword/ID boost, threshold 0.55, margin 0.03 (configurable `clerkThreshold`/`clerkMargin`, `VITE_CLERK_*`) → bench + score — done: unit tests
- [x] T5.5 `nodes/questionInput.ts`: preconditions, trim/collapse, empty error, ≤ 500 chars, ID extraction, single query embedding → `qVec` — done: unit tests
- [x] T5.6 `nodes/clerk.ts`: uses exemplar vectors embedded once per session — done: bench in state
- [x] T5.7 `nodes/retrieve.ts`: top-k 5 by bench focus, mentioned IDs, open Blocker/Critical defects and uncovered requirements always included (max 10 pinned), metrics with row IDs, metrics verbatim, token budget via `countTokens` (drop lowest evidence; never metrics) — done: unit tests
- [x] T5.8 `src/lib/prompts.ts`: 5 bench templates (ICEPOT, `{strictness}` slot) — done: typecheck clean
- [x] T5.9 `nodes/generate.ts`: template → `ChatLiteRT` stream; fresh conversation per call; Stop — done: streams in UI
- [x] T5.10 `src/graph/hearingGraph.ts`: START → questionInput → clerk → retrieve → generate → END — done: one question runs end-to-end
- [x] T5.11 `src/pages/Hearing.tsx`: input, suggestion chips, disabled states with links, streamed answer, bench label + score, override dropdown (re-run from retrieve), source ID list — done: manual

### Tests
- [x] T5.12 `tests/clerk.test.ts` (fixed vectors): Risk / Automation / Defects / Coverage / General cases; margin rule — done: green
- [x] T5.13 `tests/questionInput.test.ts`: empty, 501 chars, ID extraction — done: green
- [x] T5.14 `tests/retrieve.test.ts`: budget trimming keeps metrics and mentioned IDs — done: green

### Docs
- [x] T5.15 README: Hearing and benches — done

### Gate
- [x] G5.1 Typecheck clean; tests green
- [x] G5.2 Manual: "Can we release Payments?" → Risk; "Which tests are flaky?" → Automation; "Is BUG-77 fixed?" → Defects; "Which P1 requirements have no tests?" → Coverage; "Hi" → General; answers stream, cite IDs, never state GO/NO-GO; Stop works; override re-runs; one Tamil/Tanglish question result noted
- [x] G5.3 README.md and Installation.md updated
- [x] G5.4 progress.md `## P5 Hearing core — DONE` (caveman) incl. verification results
- [x] G5.5 Print `PHASE 5 COMPLETE. Reply APPROVE to start PHASE 6: Memory.` and STOP

---

## PHASE 6 — Memory: Record, Case File, chat memory
goal: instant repeat answers, recalled decisions, working follow-ups
files: src/lib/{record,casefile}.ts, src/graph/nodes/{recordCheck,questionInput,retrieve}.ts, src/graph/hearingGraph.ts, src/pages/{CaseFile,Hearing}.tsx, tests/{record,casefile,followup}.test.ts
worker: none new

### Build
- [x] T6.1 `src/lib/record.ts` + `record` store: entry shape §5.2; HIT = dot ≥ 0.92 (configurable `recordThreshold`) AND same mentioned IDs, key tokens, status words; invalidation on dataHash / caseFileVer / rule change; LRU 500 — done: unit tests
- [x] T6.2 `nodes/recordCheck.ts` + graph edge HIT → END — done: repeat question skips generate
- [x] T6.3 Hearing: "From record" badge and "Ask fresh" — done: manual
- [x] T6.4 Temporary dev flag: Record saves every completed answer (removed in T7.8) — done: flag documented in code
- [x] T6.5 `src/lib/casefile.ts`: create/list/delete, types Decision / Flaky module / Note, embed (document prefix), `caseFileVer` bump, recall top 3 ≥ 0.50 (configurable `caseFileThreshold`) — done: unit tests
- [x] T6.6 `nodes/retrieve.ts`: add Case File recall — done: recalled entries in state
- [x] T6.7 `src/pages/CaseFile.tsx`: list by type, edit, delete — done: manual
- [x] T6.8 📌 action on answers → editor pre-filled, type select, save — done: manual
- [x] T6.9 Chat memory: LangGraph MemorySaver thread, last 3 turns in prompt — done: turns visible in state
- [x] T6.10 Follow-up detection + one-call rewrite in `questionInput`; "Interpreted as…" shown — done: manual
- [x] T6.10a Auto-load models on app start when every configured model file is already in browser storage (no download without a click); Loader shows "Loaded automatically" — done: F5 on Hearing → models ready without visiting Loader (user-approved 2026-12-02)

### Tests
- [x] T6.11 `tests/record.test.ts`: HIT, ID-guard MISS, token/status-guard MISS, invalidation, LRU — done: green
- [x] T6.12 `tests/casefile.test.ts`: version bump, recall threshold — done: green
- [x] T6.13 `tests/followup.test.ts`: detection true/false cases — done: green

### Docs
- [x] T6.14 README: Record, Case File, follow-ups — done

### Gate
- [x] G6.1 Typecheck clean; tests green
- [x] G6.2 Manual: F5 with cached models → models load automatically (no download); "Can we release Payments?" then "Is Payments ready to ship?" → "From record"; "Is BUG-77 blocking?" then "Is BUG-78 blocking?" → fresh answer; pin a Decision → next relevant answer cites it and old Record entry not served; "What about Refunds?" after the release question → "Interpreted as" mentions Refunds and Payments
- [x] G6.3 README.md and Installation.md updated
- [x] G6.4 progress.md `## P6 Memory — DONE` (caveman) incl. verification results
- [x] G6.5 Print `PHASE 6 COMPLETE. Reply APPROVE to start PHASE 7: Evidence.` and STOP

---

## PHASE 7 — Evidence and answer display
goal: per-sentence evidence tags; only verified answers remembered; verdict narrative
files: src/lib/evidence.ts, src/graph/nodes/{evidenceCheck,saveAndShow}.ts, src/graph/hearingGraph.ts, src/components/{EvidenceAnswer,SourceChip}.tsx, src/pages/{Hearing,Verdict}.tsx, src/lib/store.ts (hearings, ruling items), tests/evidence.test.ts
worker: none new

### Build
- [x] T7.1 `src/lib/evidence.ts`: sentence split (keeps IDs and decimals), document-prefix embedding, thresholds ✅ ≥ 0.75 / ⚠ 0.60–0.75 / ❌ < 0.60 (configurable), number rule, ID rule, row-fact rule — done: unit tests
- [x] T7.2 `nodes/evidenceCheck.ts` — done: tags in state
- [x] T7.3 Graph retry edge: > 1/3 ❌ and retries = 0 → generate with strict prompt — done: retries = 1 recorded
- [x] T7.4 `src/components/SourceChip.tsx`: ID chip with row preview on hover/focus — done: manual
- [x] T7.5 `src/components/EvidenceAnswer.tsx`: tags (icon + text), struck ❌ with "No evidence on record", metrics strip, Verdict link, "Refined once", low-quality banner — done: manual
- [x] T7.6 `nodes/saveAndShow.ts`: thread → Hearing log → Record only if quality ok; storage failure → "Not saved" — done: manual
- [x] T7.7 `hearings` store + log view on Hearing page — done: persists after reload
- [x] T7.8 Remove T6.4 dev flag — done: low-quality answers not cached
- [x] T7.9 Actions ⧉ Copy and + Add to Ruling (ruling items stored for P9) — done: manual
- [x] T7.10 Verdict narrative: metrics + top risks → generate → Evidence tags on Verdict page — done: manual
- [x] T7.11 Dev-only test hook to inject a seeded bad answer — done: not present in production build

### Tests
- [x] T7.12 `tests/evidence.test.ts`: number mismatch ❌, matching row ✅, split with IDs/decimals, retry trigger fraction — done: green

### Docs
- [x] T7.13 README: Evidence and tags — done

### Gate
- [x] G7.1 Typecheck clean; tests green
- [x] G7.2 Manual: seeded bad answer → one retry + "Refined once"; still bad → banner and no Record entry; chip hover shows row; Hearing log persists after reload; Verdict narrative tagged with numbers matching metrics
- [x] G7.3 README.md and Installation.md updated
- [x] G7.4 progress.md `## P7 Evidence — DONE` (caveman) incl. verification results
- [x] G7.5 Print `PHASE 7 COMPLETE. Reply APPROVE to start PHASE 8: Offline mode.` and STOP

---

## PHASE 8 — Offline mode
goal: full app works with the network off from a local folder or pendrive
files: src/inference/{runtime,config,registry}.ts, scripts/copy-wasm.mjs, package.json (build script), src/pages/{Loader,Settings}.tsx, .env.example, public/config.json, tests/offlineConfig.test.ts
worker: loadModels accepts File sources (enabled)

### Build
- [x] T8.1 `scripts/copy-wasm.mjs`: copy WASM files (path from spike V5) to `public/wasm/`; fail loudly if missing; run before build — done: `dist/wasm/` populated
- [x] T8.2 `runtime.ts`: local mode `loadLiteRtLm('/wasm/')` — done: no jsDelivr request
- [x] T8.3 Model sources `local` (`VITE_MODEL_BASE_URL` + registry file) and `file` (picker) — done: both load
- [x] T8.4 `.env.example` + `config.json`: VITE_MODEL_BASE_URL, VITE_ALLOW_NETWORK_FALLBACK — done: files updated
- [x] T8.5 Strict offline: missing local file → error naming file; no network attempt — done: manual
- [x] T8.6 Offline preset button on Loader and Settings (runtime local, models local, strict) — done: one click sets all three
- [x] T8.7 File picker UI for model files — done: manual
- [x] T8.8 Self-check: Resource Timing list of non-localhost requests — done: shows 0 in offline run

### Tests
- [x] T8.9 `tests/offlineConfig.test.ts`: preset resolution, strict mode blocks network fallback — done: green

### Docs
- [x] T8.10 README: Offline mode — done
- [x] T8.11 Installation: build, copy models to `dist/models/`, `python -m http.server 8000`, pendrive sizes, exFAT, same port, verify file sizes — done

### Gate
- [x] G8.1 Typecheck clean; tests green
- [x] G8.2 Manual: build → models in `dist/models/` → serve `dist/` → network off → Offline preset → Filing, Docket, Verdict, Hearing work; self-check 0 external requests; remove a model file → named error, no huggingface.co request; file picker loads a model from another folder
- [x] G8.3 README.md and Installation.md updated
- [x] G8.4 progress.md `## P8 Offline mode — DONE` (caveman) incl. verification results
- [x] G8.5 Print `PHASE 8 COMPLETE. Reply APPROVE to start PHASE 9: Ruling + polish.` and STOP

---

## PHASE 9 — Ruling, Settings polish, final docs
goal: export the release ruling; finish Settings, accessibility and docs
files: src/lib/ruling.ts, src/pages/{Settings,Verdict}.tsx, tests/ruling.test.ts, README.md, Installation.md
worker: none

### Build
- [x] T9.1 `src/lib/ruling.ts`: Markdown + standalone HTML with A4 print layout (verdict, criteria, metrics, Docket summary, added items) — done: unit test
- [x] T9.2 Verdict page: Export Ruling (.md, .html) + Save as PDF (print dialog) — done: files download, print opens
- [x] T9.3 `src/pages/Settings.tsx`: thresholds, rules link, model/runtime sources, Offline preset, clear Record, Export/Import — done: changes persist and take effect
- [x] T9.4 Accessibility pass: keyboard reachability, focus order, icon + text for all status — done: keyboard-only walkthrough passes

### Tests
- [x] T9.5 `tests/ruling.test.ts`: content sections present; HTML self-contained (no external URLs) — done: green

### Docs
- [x] T9.6 README final incl. end-to-end manual script (online + offline) — done
- [x] T9.7 Installation final — done

### Gate
- [x] G9.1 Typecheck clean; all tests green
- [ ] G9.2 Manual: Ruling .md/.html/PDF for sample release opens standalone; Record threshold 0.99 turns a previous HIT into MISS; keyboard-only walkthrough; end-to-end script online and offline; branding search → 0 matches
- [x] G9.3 README.md and Installation.md updated
- [x] G9.4 progress.md `## P9 Ruling + polish — DONE` (caveman) incl. verification results
- [ ] G9.5 Print `PHASE 9 COMPLETE. ShipGavel v1 done.` and STOP

## PHASE 10 — UI polish (shadcn/ui, refined courtroom)
goal: visible file pickers; consistent enterprise-grade UI on all 7 pages
files: src/components/ui/*, src/lib/cn.ts, src/components/AppHeader.tsx, src/index.css, src/App.tsx, src/pages/*.tsx, tests/ui*.test.tsx, package.json
worker: none

### Build
- [x] T10.1 Dependencies (Radix, cva, clsx, tailwind-merge, lucide-react, sonner, @tanstack/react-table, react-dropzone, @fontsource Inter + Source Serif 4) — React 18 / Tailwind v4 compatible — done: install + build ok
- [x] T10.2 Theme tokens in index.css (navy, brass accent, lighter parchment, 14 px, fonts bundled) — done: build ok
- [x] T10.3 `src/components/ui/`: Button, Badge, Card, PageHeader, Tooltip, Stepper — done: used by pages
- [x] T10.4 FileDrop (react-dropzone, hidden input + labelled button, drag-and-drop, name/size/result, Replace/Remove) — done: unit test
- [x] T10.5 DataTable (TanStack: sort, filter, empty state) — done: unit test
- [x] T10.6 Toast (sonner) + ConfirmDialog (Radix AlertDialog, focus trap, Escape) replacing inline confirms — done: unit test
- [x] T10.7 App header: release name, verdict pill, models pill — done: visible on all pages
- [x] T10.8 Filing: stepper, 3 FileDrop, report table, import FileDrop — done: manual
- [x] T10.9 Loader: FileDrop for model files; page restyle — done: manual
- [x] T10.10 Docket, Hearing log, Case File, Ruling items → DataTable; Hearing, Verdict, Settings restyle — done: manual

### Tests
- [x] T10.11 `tests/ui*.test.tsx`: FileDrop, DataTable, ConfirmDialog; all existing tests green — done: green

### Docs
- [x] T10.12 README (UI section, Tech) and Installation — done

### Gate
- [x] G10.1 Typecheck clean; all tests green; build ok
- [x] G10.2 axe 0 violations on 7 pages; keyboard walkthrough; offline self-check 0 external
- [x] G10.3 Manual (user): every picker visible and works by mouse, keyboard, drag-and-drop; screenshots
- [x] G10.4 progress.md `## P10 UI polish — DONE` incl. verification
- [x] G10.5 Print `PHASE 10 COMPLETE.` and STOP
