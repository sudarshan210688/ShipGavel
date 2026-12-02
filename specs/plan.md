# plan.md — ShipGavel

> Status: APPROVED 2026-12-02. Source of truth: specs/Architecture.md (approved 2026-12-02).
> One phase at a time; each ends at the approval gate.
> Approved changes vs the original Architecture.md §10 (now updated there): Docket (P3) before Verdict (P4); LangChain adapters and prompt base in P3.

## Conventions (all phases)
- No backend, no HTTP API. "API" in each phase lists Worker messages added, or none.
- Env vars are added in the phase that first uses them, not all in P0 (YAGNI).
- Every boundary is validated by a named Zod schema in `src/lib/schemas.ts` (or `src/inference/schemas.ts` for Worker messages).
- Vitest covers deterministic code; model calls and UI are checked manually in the browser with the steps listed under Acceptance.
- Manual checks use Chrome or Edge with WebGPU, served from `npm run dev` (localhost).
- Every phase updates README.md, Installation.md and specs/progress.md (caveman). No API collection (no HTTP API).
- No employer/organisation names, logos, colours or data anywhere; sample data is the fictional "Northwind Pay".

---

## P0 — Scaffold
**Goal:** A runnable, empty app with the Courtroom theme and all pages as placeholders.

**Scope in:** Vite + React 18 + TypeScript (strict); Tailwind CSS with Courtroom theme tokens (navy, brass, parchment; verdict green/amber/red); router with 7 pages (Loader, Filing, Hearing, Docket, Verdict, Case File, Settings) as placeholders; top navigation bar with courtroom names; Vitest set up with one smoke test; npm scripts `dev`, `build`, `preview`, `typecheck`, `test`; `.gitignore` (node_modules, dist, .env, public/models); empty `.env.example` with header comment; README.md, Installation.md.
**Scope out:** LiteRT-LM.js, Worker, Zod, IndexedDB, LangChain, any data or AI.

**Files:** `package.json`, `tsconfig*.json`, `vite.config.ts`, `tailwind.config.*`, `postcss.config.*`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/theme/tokens.ts`, `src/components/NavBar.tsx`, `src/pages/{Loader,Filing,Hearing,Docket,Verdict,CaseFile,Settings}.tsx`, `tests/smoke.test.ts`, `.gitignore`, `.env.example`, `README.md`, `Installation.md`.

**API:** none.

**Acceptance:**
- `npm run dev` → `http://localhost:5173` shows the nav bar; each of the 7 pages opens with its title.
- `npm run typecheck` → 0 errors. `npm test` → 1 passing. `npm run build` → `dist/` created.
- Search the repo for employer/organisation names → 0 matches.

**Docs:** README (purpose, tagline, pages) · Installation (Node version, install, dev, build) · progress.md.

**Risks:** Tailwind major-version config differences → follow the installed version's official setup.

---

## P1 — Spike + Loader
**Goal:** Prove the LiteRT-LM.js assumptions, then load both models with fallback and config layers.

**Scope in:**
- Spike (dev-only route `/spike`): verify V1–V7 from Architecture §12; results in `specs/spike-report.md` (PASS/FAIL + fallback chosen).
- Install `@litert-lm/core` (pinned) and `zod`.
- `inference.worker.ts` with messages `init`, `loadModels`, `embed`, `embedBatch`, `generate`, `countTokens`, `cancel`; `inferenceClient.ts` typed wrapper; Zod message schemas.
- `registry.ts` (E2B, E4B, EmbeddingGemma 2; `-web` defaults; unknown IDs rejected).
- `config.ts` layers: `public/config.json` > `.env` > defaults (Settings layer added in P2).
- `runtime.ts` CDN mode only.
- Fallback chains (LLM, backend) with timeout and reasons.
- Loader page: WebGPU check with fix steps, progress, loaded model/backend, fallback reasons; dev panel with "Embed test" and "Generate test" (stream + Stop).
- Env vars: `VITE_LLM_CHAIN`, `VITE_EMBED_MODEL`, `VITE_MODEL_SOURCE` (hf only), `VITE_RUNTIME_SOURCE` (cdn only), `VITE_BACKEND_CHAIN`, `VITE_LOAD_TIMEOUT_MS`.

**Scope out:** local/file model sources, local WASM, strict offline (P8); Settings layer (P2); LangChain (P3).

**Files:** `src/spike/Spike.tsx`, `specs/spike-report.md`, `src/worker/inference.worker.ts`, `src/inference/{inferenceClient,registry,config,runtime,schemas}.ts`, `public/config.json`, `src/pages/Loader.tsx`, `.env.example`, `tests/{config,registry,workerSchemas}.test.ts`.

**API (Worker):** `init`, `loadModels`, `embed`, `embedBatch`, `generate`, `countTokens`, `cancel` (Architecture §8).

**Acceptance:**
- `specs/spike-report.md` lists V1–V7 with PASS/FAIL and the fallback taken for each FAIL.
- Loader on WebGPU Chrome: embedder then LLM load; status shows model + backend.
- `public/config.json` with `llmChain: ["gemma-4-E4B","gemma-4-E2B"]` and an unreachable E4B URL override → loads E2B and shows the E4B failure reason.
- `llmChain: ["unknown-model"]` → clear "unknown model ID" error before any download.
- Embed test: "hello" → vector length > 0 and norm ≈ 1. Generate test: "Reply with OK" streams tokens; Stop cancels within 1 s.
- `npm test`: config layer precedence, registry validation, Worker message schemas green.

**Docs:** README (Loader) · Installation (config keys, `.env.example`, `config.json`, WebGPU requirements, first-download size) · progress.md (spike results).

**Risks:** A spike FAIL may require an Architecture change → stop and ask for approval before changing Architecture.md. Large first download → document sizes; use the browser cache.

---

## P2 — Filing, storage, Export/Import
**Goal:** Import a release from 3 CSVs, index it, persist it, and move it between machines.

**Scope in:**
- Zod schemas for the 3 CSVs; `csv.ts` parse (`papaparse`) + validate (errors: missing columns, bad enums, duplicate IDs; warnings: unknown referenced IDs).
- Northwind Pay samples in `public/samples/` with deliberate cases: an uncovered P1 requirement, an open Critical defect, failed and flaky tests, one inferred-only coverage case.
- `store.ts` (`idb-keyval`): `release`, `rows`, `vectors`, `casefile` (write only), `settings`.
- Indexing: chunk text → `embedBatch` (document prefix) with progress; `dataHash`, `embedModelId`; re-index prompt when the embedding model changes.
- Auto Case File "flaky module" entries from `tests.flaky = Y`.
- `exportImport.ts`: export release `.json`; import with Zod validation.
- Settings layer added to `config.ts`.
- Filing page: upload 3 files or "Load sample release", validation report, progress, summary counts, Export/Import buttons.
- Dev dependency `fake-indexeddb` for tests.

**Scope out:** Docket, Verdict, Hearing, Case File UI, Record, Hearing log.

**Files:** `src/lib/{schemas,csv,store,exportImport}.ts`, `src/inference/config.ts`, `src/pages/Filing.tsx`, `public/samples/{requirements,tests,defects}.csv`, `tests/{csv,store,exportImport}.test.ts`.

**API (Worker):** none new.

**Acceptance:**
- "Load sample release" → 0 errors; indexing reaches 100%; counts shown.
- Reload page → release and counts still present.
- Upload `tests.csv` without the `status` column → error naming the column; a duplicate `req_id` → error; `req_ids` pointing to a missing requirement → warning.
- Export → clear site data → Import → same counts and same `dataHash`.
- Change `embedModelId` in settings → Filing shows "Re-index required".
- `npm test`: CSV validation cases, `dataHash` stability, export/import round-trip green.

**Docs:** README (Filing, CSV templates) · Installation (sample data, same-port rule, Export/Import as backup) · progress.md.

**Risks:** Large CSVs slow to embed → batching + progress; IndexedDB quota → error message with Export advice.

---

## P3 — Docket (+ LangChain adapters)
**Goal:** Show which requirements are uncovered or at risk, with LLM explanations and suggested tests.

**Scope in:**
- Install `@langchain/core`; `ChatLiteRT` (extends `SimpleChatModel`, streaming via `inferenceClient`), `LiteRTEmbeddings` (`embedQuery` = query prefix, `embedDocuments` = document prefix); `prompts.ts` base (ICEPOT system rules) + Docket template.
- `docket.ts`: explicit links → inferred (title/description match vectors of unlinked tests, ≥ `inferredThreshold` default 0.75 via `.env`/`config.json`, labelled) → UNCOVERED → AT RISK (failed/blocked/not-run tests, open linked defect); `uncovered_pct`.
- Docket page: sorted list (P1 first, UNCOVERED, AT RISK), labels, "Explain" per case and "Explain all" (stream, Stop), suggestions cite IDs.

**Scope out:** Verdict, Hearing, LangGraph, Evidence tagging of Docket text.

**Files:** `src/inference/{ChatLiteRT,LiteRTEmbeddings}.ts`, `src/lib/{prompts,docket,similarity}.ts`, `src/pages/Docket.tsx`, `tests/{docket,similarity}.test.ts`.

**API (Worker):** none new.

**Acceptance:**
- With the sample release: the deliberate uncovered P1 requirement is UNCOVERED; the requirement linked to the open Critical defect is AT RISK (defect); the inferred-only case shows "inferred".
- "Explain" on the uncovered P1 requirement streams 2–3 suggested tests that cite the requirement ID; Stop works.
- `npm test`: docket classification on a fixture (explicit, inferred, uncovered, at-risk), `uncovered_pct`, similarity top-k green.

**Docs:** README (Docket) · Installation (none new) · progress.md.

**Risks:** Inferred-coverage false positives → label + explicit links win; slow "Explain all" → batch with Stop.

---

## P4 — Verdict
**Goal:** A deterministic Go/No-Go with visible criteria and history.

**Scope in:** `metrics.ts` (executed, pass_rate, execution_rate, open_blockers, open_criticals, uncovered_pct from Docket); `rules.ts` with default rules + Zod rule schema; editable rules on the Verdict page (saved in settings; reset to default); Verdict page (badge with icon + text, criteria pass/fail list, metric values); `verdicts` store history (timestamped snapshots).

**Scope out:** LLM narrative (P7, after Evidence), Ruling export (P9).

**Files:** `src/lib/{metrics,rules}.ts`, `src/lib/store.ts` (verdicts), `src/pages/Verdict.tsx`, `tests/{metrics,rules}.test.ts`.

**API (Worker):** none.

**Acceptance:**
- Sample release → NO-GO with "open Critical > 0" failing; values match a hand calculation in `tests/metrics.test.ts`.
- Edit rule "open_criticals > 0 → NO-GO" off and refile a fixture with pass_rate 96%, uncovered 4% → GO; reset → default rules restored.
- Each computation appends a history entry; reload keeps it.
- `npm test`: metrics and all three rule outcomes green.

**Docs:** README (Verdict, default rules) · Installation (none new) · progress.md.

**Risks:** Division by zero (no executed tests) → defined as 0% with a criterion note.

---

## P5 — Hearing core (LangGraph)
**Goal:** Ask a question and get a streamed, cited answer routed to the right bench.

**Scope in:** Install `@langchain/langgraph` (web entry); `state.ts`; `hearingGraph.ts` with nodes `questionInput` (preconditions, validation, 500-char limit, ID extraction, single `qVec`), `clerk` (exemplars, 0.55 threshold, 0.03 margin — both configurable via `.env`/`config.json` — +0.05 keyword/ID boost, override), `retrieve` (top-k by bench, mentioned IDs always included, metrics verbatim, token budget via `countTokens`), `generate` (5 bench templates, streaming, Stop, fresh conversation); simple display (answer + source ID list + bench label/score + override dropdown); suggestion chips.

**Scope out:** Record, chat memory / follow-up rewrite, Case File recall (P6); Evidence tags, retry, Hearing log, full display (P7).

**Files:** `src/graph/{state,hearingGraph}.ts`, `src/graph/nodes/{questionInput,clerk,retrieve,generate}.ts`, `src/lib/{clerk,clerk.exemplars}.ts`, `src/lib/prompts.ts` (bench templates), `src/pages/Hearing.tsx`, `tests/{clerk,questionInput,retrieve}.test.ts`.

**API (Worker):** none new.

**Acceptance:**
- Routing on the sample set (in `tests/clerk.test.ts` with fixed vectors, plus manual): "Can we release Payments?" → Risk; "Which tests are flaky?" → Automation; "Is BUG-77 fixed?" → Defects; "Which P1 requirements have no tests?" → Coverage; "Hi" → General.
- Answers stream, cite IDs, never state GO/NO-GO; Stop cancels.
- Empty question → inline error; 501 characters → blocked; models not loaded → input disabled with link to Loader.
- An over-budget prompt drops the lowest-ranked evidence and keeps metrics (unit test).
- Manual: one Tamil/Tanglish question routed and answered (result noted in progress.md).

**Docs:** README (Hearing, benches) · Installation (none new) · progress.md.

**Risks:** LangGraph web build issues → spike V7 fallback (plain TS state machine, same nodes).

---

## P6 — Memory: Record, Case File, chat memory
**Goal:** Instant repeat answers, recalled decisions and working follow-ups.

**Scope in:** `recordCheck` node (0.92 — configurable `recordThreshold` — + ID / key-token / status guards; invalidation on `dataHash`, `caseFileVer`, rule change; "From record" badge; "Ask fresh"; LRU 500); `record` store; Case File recall in `retrieve` (top 3, ≥ 0.50 — configurable `caseFileThreshold`); Case File page (list by type, pin editor with Decision / Flaky module / Note, delete, `caseFileVer` bump); 📌 action on answers; chat memory (LangGraph MemorySaver thread, last 3 turns, follow-up detection + one-call rewrite, "Interpreted as…"); auto-load models on app start when all configured model files are already in browser storage (added 2026-12-02, user-approved).

**Scope out:** Evidence-based "save only verified" rule (P7 connects it; until then Record saves every completed answer behind a dev flag that P7 removes).

**Files:** `src/graph/nodes/recordCheck.ts`, `src/lib/{record,casefile}.ts`, `src/graph/nodes/{questionInput,retrieve}.ts` (updates), `src/pages/CaseFile.tsx`, `src/pages/Hearing.tsx` (updates), `tests/{record,casefile,followup}.test.ts`.

**API (Worker):** none new.

**Acceptance:**
- Ask "Can we release Payments?" then "Is Payments ready to ship?" → second answer "From record" instantly.
- "Is BUG-77 blocking?" then "Is BUG-78 blocking?" → second is a MISS (ID guard), verified by unit test.
- Pin a Decision → next relevant answer cites it; `caseFileVer` increments and the earlier Record entry is no longer served.
- "Can we release Payments?" → "What about Refunds?" → shows "Interpreted as …Refunds…Payments…".
- F5 with cached models → models load automatically; with any model not cached → nothing downloads until Load models is clicked.
- `npm test`: guards, invalidation, LRU, follow-up detection green.

**Docs:** README (Record, Case File, follow-ups) · Installation (none new) · progress.md.

**Risks:** False cache hits → guards + Ask fresh; rewrite misinterpretation → visible "Interpreted as".

---

## P7 — Evidence and answer display
**Goal:** Every sentence shows whether evidence backs it; only verified answers are remembered.

**Scope in:** `evidence.ts` (sentence split, document-prefix embedding, thresholds — configurable `evidenceOk`/`evidenceWeak` — number rule, ID rule, row-fact rule); `evidenceCheck` node + retry edge (> 1/3 ❌, once, strict prompt); `saveAndShow` node (tags with icon + text, source chips with row preview, struck ❌ with "No evidence on record", metrics strip, Verdict link, "Refined once", low-quality banner, actions ⧉ Copy and + Add to Ruling stored for P9); `hearings` store + simple log view; Record saves only when quality passes (dev flag from P6 removed); Verdict narrative (metrics + top risks → Evidence check) on the Verdict page.

**Scope out:** Ruling export file (P9).

**Files:** `src/lib/evidence.ts`, `src/graph/nodes/{evidenceCheck,saveAndShow}.ts`, `src/graph/hearingGraph.ts` (edges), `src/components/{EvidenceAnswer,SourceChip}.tsx`, `src/pages/{Hearing,Verdict}.tsx` (updates), `src/lib/store.ts` (hearings), `tests/evidence.test.ts`.

**API (Worker):** none new.

**Acceptance:**
- Unit: a sentence with "98%" when metrics say 91% → ❌; a sentence matching a row → ✅; split handles IDs and decimals.
- Seeded bad answer (test hook) with 3 of 4 sentences ❌ → one retry runs, "Refined once" shown; still bad → banner and no Record entry.
- Hovering a source chip shows the row.
- Every Q&A appears in the Hearing log after reload.
- Verdict page narrative shows tags; numbers match metrics.

**Docs:** README (Evidence, tags) · Installation (none new) · progress.md.

**Risks:** Slow tagging on long answers → 3–6 sentence output rule; retry latency → max 1 retry, Stop.

---

## P8 — Offline mode
**Goal:** The full app works with the network off, from a local folder or pendrive.

**Scope in:** Model sources `local` (`/models/` URL) and `file` (picker); `runtime.ts` local mode with build-step copy of the WASM files to `public/wasm/` (path from spike V5); env vars `VITE_MODEL_BASE_URL`, `VITE_ALLOW_NETWORK_FALLBACK`; strict offline (missing local file → clear error, no download); Offline preset (one click: local + local + strict); self-check listing any request not to localhost (Resource Timing); pendrive packaging steps.

**Scope out:** Service worker / PWA install, auto-download of models.

**Files:** `src/inference/{runtime,config,registry}.ts` (updates), `scripts/copy-wasm.mjs`, `src/pages/{Loader,Settings}.tsx` (preset + source toggles), `.env.example`, `public/config.json`, `tests/offlineConfig.test.ts`.

**API (Worker):** `loadModels` accepts `File` sources (already typed in P1; enabled here).

**Acceptance:**
- `npm run build` copies WASM into `dist/wasm/`; models placed in `dist/models/`; `python -m http.server 8000` in `dist/`; network disabled; Offline preset → models load, Filing, Docket, Verdict, Hearing work; self-check shows 0 external requests.
- Remove a model file with strict offline → error naming the file; no request to huggingface.co (DevTools Network).
- File picker loads a model from another folder.
- `npm test`: offline config resolution and strict-mode rules green.

**Docs:** README (Offline mode) · Installation (offline/pendrive steps, sizes, exFAT, same port, verifying file sizes) · progress.md.

**Risks:** WASM path changes with package updates → pinned version + copy script fails loudly.

---

## P9 — Ruling, Settings polish, final docs
**Goal:** Export the release ruling and finish settings and documentation.

**Scope in:** `ruling.ts` → Markdown + standalone HTML + Save as PDF via the browser print dialog (A4 print layout) (verdict, criteria, metrics, Docket summary, items added to Ruling); Settings page complete (thresholds, rules link, model/runtime sources, Offline preset, clear Record, Export/Import); accessibility pass (keyboard, focus, icon + text); final README/Installation; end-to-end manual script in README.

**Scope out:** PDF library or server-side PDF, scheduled reports.

**Files:** `src/lib/ruling.ts`, `src/lib/download.ts`, `src/pages/Settings.tsx`, `src/pages/Verdict.tsx` (export buttons), `tests/ruling.test.ts`, `README.md`, `Installation.md`.

**API (Worker):** none.

**Acceptance:**
- Export Ruling (.md, .html and Save as PDF) for the sample release; the HTML and PDF open standalone with verdict, metrics, Docket counts and added items.
- Changing a threshold in Settings changes behaviour (e.g. Record threshold 0.99 → previous HIT becomes MISS).
- Keyboard-only walkthrough of all pages works.
- End-to-end script (online and offline) passes; results in progress.md.
- `npm test` all green; `npm run typecheck` clean; branding search → 0 matches.

**Docs:** README (complete) · Installation (complete) · progress.md (final).

**Risks:** Scope creep in polish → only listed items.

---

## P10 — UI polish (shadcn/ui, refined courtroom)
**Goal:** Every file picker clearly visible; one consistent, enterprise-grade look on all 7 pages. Approved 2026-12-02 (option B, shadcn/ui, refined courtroom; design preview approved).

**Scope in:** shadcn/ui-style components copied into `src/components/ui/` (Radix primitives, class-variance-authority, clsx, tailwind-merge); lucide-react icons; sonner toasts; @tanstack/react-table; react-dropzone; self-hosted fonts (@fontsource Inter + Source Serif 4, bundled — no font CDN). Components: Button (primary, secondary, quiet, destructive; sizes; disabled reason), Badge, Card, PageHeader, FileDrop, DataTable (sort, filter, empty state), Toast, ConfirmDialog, Tooltip, Stepper. App header with release name, verdict pill, models pill. Filing: Upload → Validate → File stepper, 3 FileDrop + import FileDrop, validation report table. Loader: FileDrop for model files. Docket, Hearing log, Case File, Ruling items → DataTable. Theme: navy + brass accent on lighter parchment, 14 px base, 8 px spacing.

**Scope out:** new features; any change to verdict, AI, graph, data or config logic; dark mode.

**Files:** `src/components/ui/*`, `src/lib/cn.ts`, `src/components/{AppHeader,NavBar}.tsx`, `src/index.css`, `src/App.tsx`, `src/pages/*.tsx`, `tests/ui*.test.tsx`, `package.json`, README, Installation.

**API (Worker):** none.

**Acceptance:**
- Every file picker (Filing 3 CSV + import, Loader 2 models) is visible, works by mouse, keyboard (Enter/Space) and drag-and-drop, and shows name, size and result.
- All 7 pages use the shared components; status shown with icon + text.
- `npm test` green incl. new component tests; typecheck clean; axe 0 violations on 7 pages; keyboard walkthrough passes.
- Offline: built app works with network off; self-check 0 external requests (fonts bundled).

**Docs:** README (UI, Tech) · Installation (unchanged run steps; deps) · progress.md.

**Risks:** visual regressions breaking existing tests → keep accessible names stable; bundle growth → tree-shaken icons only.

---

## Dependency order
```
P0 → P1 → P2 → P3 → P4 → P5 → P6 → P7 → P8 → P9
```
| Phase | Depends on | Why |
|---|---|---|
| P1 | P0 | App shell and tooling |
| P2 | P1 | Embedding via Worker; config layers |
| P3 | P2 | Indexed rows + vectors; generate via inferenceClient |
| P4 | P3 | `uncovered_pct` from Docket |
| P5 | P3, P4 | LangChain adapters; metrics for retrieve |
| P6 | P5 | Graph nodes to extend; answers to cache and pin |
| P7 | P6 | Record save rule; full answer pipeline |
| P8 | P1–P7 | Whole app to run offline |
| P9 | P4, P7, P8 | Ruling content; settings for all sources |

## Traceability — Architecture.md → phase
| Architecture § | Topic | Phase(s) |
|---|---|---|
| §1 | Purpose, example | P5–P7 (example flow), P4 (verdict) |
| §1.1 | Vocabulary | P0 (page names), all |
| §2 | Scope lock | All (scope out per phase) |
| §2.1 | No backend | P0 (static app), P8 (offline) |
| §3 | Tech stack | P0 (React, Vite, Tailwind, Vitest), P1 (LiteRT-LM, Zod), P2 (idb-keyval, papaparse), P3 (LangChain core), P5 (LangGraph) |
| §3.1 | Principles | P1 (Worker, inferenceClient), P4 (deterministic verdict), P8 (strict offline) |
| §4 | Folder structure | P0, extended each phase |
| §5.1 | CSV templates | P2 |
| §5.2 | IndexedDB stores | P2 (release, rows, vectors, casefile, settings), P4 (verdicts), P6 (record), P7 (hearings) |
| §5.3 | Memory types | P5 (graph state), P6 (Record, Case File, chat memory) |
| §5.4 | Graph state | P5 |
| §5.5 | Embeddings | P1, P2 |
| §6.1 | Load | P1 |
| §6.2 | Filing, Export/Import | P2 |
| §6.3.1 | questionInput | P5, P6 (follow-up) |
| §6.3.2 | recordCheck | P6 |
| §6.3.3 | clerk | P5 |
| §6.3.4 | retrieve | P5, P6 (Case File recall) |
| §6.3.5 | generate | P3 (adapters), P5 |
| §6.3.6 | evidenceCheck | P7 |
| §6.3.7 | saveAndShow | P7 |
| §6.4 | Verdict | P4, P7 (narrative) |
| §6.5 | Docket | P3 |
| §6.6 | Case File | P2 (auto flaky), P6 |
| §6.7 | Ruling, Settings | P9 |
| §6.8 | Offline mode | P8 |
| §7 | External services | P1 (HF, CDN), P8 (local) |
| §7.1 | Model registry | P1 |
| §7.2 | Fallback | P1 |
| §8 | Worker protocol | P1 |
| §9 | Env vars, config layers, thresholds | P1, P2 (Settings layer), P8, P9 (Settings UI) |
| §10 | Phases | This plan (order change noted at top) |
| §11 | Scaling notes | Not built (YAGNI) |
| §12 | Assumptions | P1 (V1–V7), P0 (theme), P1 (Zod), P4 (thresholds), P5 (Tamil/Tanglish) |
