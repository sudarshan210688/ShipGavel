# Architecture.md — ShipGavel

> Status: APPROVED 2026-12-02. Rebuilt in the SpecSangam template from the approved v0.2 content (decisions were made in chat instead of the 15-question interview). Defaults in §12 items 8–10 (theme, Zod, verdict thresholds) accepted with approval.

## 1. Purpose
ShipGavel answers **"Are we ready to ship?"** for one release, using the team's own requirements, test results and defects. Every claim is backed by evidence, and the Go/No-Go is decided by deterministic rules, never by the LLM. It is a static web app with no backend: all AI runs in the browser tab with LiteRT-LM.js on WebGPU, and it can run fully offline.

**Tagline:** Evidence in. Verdict out.

**Example**
```
Input:  Northwind Pay release R5 (requirements.csv, tests.csv, defects.csv)
        Question: "Can we release Payments?"
Output: Verdict page: NO-GO (open Critical BUG-77; pass rate 91%)
        Hearing answer (bench: Risk 0.82):
          ✅ BUG-77 is a Critical open defect in UPI refunds. [BUG-77]
          ✅ TC-2001 (refund to card) failed on 28 Nov. [TC-2001][REQ-101]
          ⚠ Most refund tests passed. [TC-2004]
          ❌ The fix is scheduled for tomorrow. — No evidence on record
```

### 1.1 Vocabulary (courtroom theme)
| Feature | Name | Meaning |
|---|---|---|
| Go/No-Go result | **Verdict** | GO / CONDITIONAL GO / NO-GO |
| Grounding check | **Evidence** | ✅ Admissible · ⚠ Weak · ❌ Inadmissible |
| Coverage gap report | **Docket** | Requirements with open cases |
| Long-term memory | **Case File** | Decisions, flaky modules, notes |
| Router | **Clerk** | Routes each question to a bench |
| Semantic cache | **Record** | Previously answered questions |
| Q&A | **Hearing** | Questions about the release |
| Exported report | **Ruling** | Markdown / HTML report |
| Data import | **Filing** | CSV upload for a release |

UI copy stays neutral ("verdict", "evidence", "open case"); no blame language.

## 2. Scope lock
| Item | In scope | Out of scope |
|---|---|---|
| Runtime | Browser tab, WebGPU, CPU fallback | Backend server, server-side inference |
| Models | Gemma 4 E2B/E4B, EmbeddingGemma 2 via LiteRT-LM.js | Ollama, cloud LLM providers |
| Users | Single local user per browser | Login, users, roles |
| Data input | 3 CSVs per release, sample data | Jira / TestRail / CI integrations |
| Modalities | Text | Image, screenshot, audio |
| Storage | IndexedDB, Export/Import `.json` | Database server, cloud sync |
| Routing | One bench per question, manual override | Multi-bench questions, learning from overrides |
| Decision | Deterministic Verdict rules | LLM-decided Go/No-Go |
| Delivery | Online (Hugging Face) and Offline mode | Executing tests |
| Branding | Independent product | Any employer/organisation names, logos, colours, data |

### 2.1 No backend — what replaces it
| Feature | Typical backend | ShipGavel (browser) |
|---|---|---|
| Inference | Server model / cloud LLM API | LiteRT-LM.js `Engine` in a Web Worker |
| Embeddings / search | Embedding API + vector DB | `EmbeddingEngine` + vectors in IndexedDB, dot product |
| Filing | `POST /files` + DB | `papaparse` + Zod + IndexedDB |
| Verdict / Docket | `GET /verdict`, `GET /docket` | `metrics.ts`, `rules.ts`, `docket.ts` |
| Hearing | `POST /ask` + server LangGraph | LangGraph + LangChain in the tab |
| Cache / memory | Redis / DB | IndexedDB `record`, `casefile` |
| Export | Server job | Browser-generated Markdown / HTML / JSON |

Network traffic is only static file downloads (app, model files, WASM). No API keys, no user data sent. Offline mode removes even those.

## 3. Tech stack
| Layer | Choice |
|---|---|
| Backend | None |
| Frontend | Vite + React 18 + TypeScript (strict), Tailwind CSS (Courtroom theme); P10: shadcn/ui-style components (Radix primitives, class-variance-authority, tailwind-merge), lucide-react icons, sonner toasts, TanStack Table, react-dropzone, bundled @fontsource fonts |
| Data | IndexedDB via `idb-keyval`; CSV via `papaparse` |
| Validation | Zod (CSV rows, config, env, Worker messages, imported JSON, parsed LLM output) |
| AI / models | `@litert-lm/core` (pinned): Gemma 4 E2B/E4B, EmbeddingGemma 2; `@langchain/core` (prompts, `ChatLiteRT`, `LiteRTEmbeddings`); `@langchain/langgraph` web entry (Hearing pipeline). Model IDs from config layers (§9) |
| Concurrency | Module Web Worker |
| Tests | Vitest (pure logic); manual browser checks per phase |

### 3.1 Principles
1. Deterministic first, semantic second, generative last.
2. Engines live only in the Worker, created once; never inside React render.
3. All LiteRT-LM.js calls go through `inferenceClient.ts` (early-preview API isolation).
4. Persistent state in IndexedDB per release; React state is a view.
5. Offline means offline: no silent network fallback in strict mode.

## 4. Folder structure
```
ShipGavel/
├── CLAUDE.md
├── README.md
├── Installation.md
├── .env.example
├── specs/
│   ├── Architecture.md
│   ├── plan.md
│   ├── tasks.md
│   └── progress.md
├── public/
│   ├── config.json
│   ├── samples/            Northwind Pay CSVs
│   ├── wasm/               P8: local LiteRT-LM runtime
│   └── models/             P8: local .litertlm files (git-ignored)
├── src/
│   ├── worker/inference.worker.ts
│   ├── inference/ inferenceClient.ts · registry.ts · runtime.ts · config.ts · ChatLiteRT.ts · LiteRTEmbeddings.ts
│   ├── graph/   hearingGraph.ts · state.ts · nodes/ (questionInput · recordCheck · clerk · retrieve · generate · evidenceCheck · saveAndShow)
│   ├── lib/     csv.ts · schemas.ts · store.ts · similarity.ts · metrics.ts · rules.ts · docket.ts · record.ts · clerk.ts · clerk.exemplars.ts · casefile.ts · evidence.ts · prompts.ts · ruling.ts · exportImport.ts
│   ├── components/
│   ├── pages/   Loader · Filing · Hearing · Docket · Verdict · CaseFile · Settings
│   ├── theme/
│   └── App.tsx
└── tests/
```

## 5. Data model / schemas

### 5.1 CSV templates (Filing)
**requirements.csv**
| Column | Type | Required | Example |
|---|---|---|---|
| req_id | string | ✔ | REQ-101 |
| module | string | ✔ | Payments |
| title | string | ✔ | Refund to original payment method |
| description | string | | Refund within 5 working days… |
| priority | P1/P2/P3 | ✔ | P1 |

**tests.csv**
| Column | Type | Required | Example |
|---|---|---|---|
| test_id | string | ✔ | TC-2001 |
| req_ids | `;`-separated | | REQ-101;REQ-102 |
| module | string | ✔ | Payments |
| title | string | ✔ | Refund to card succeeds |
| type | manual/auto | ✔ | auto |
| status | Pass/Fail/Blocked/Not Run | ✔ | Fail |
| last_run | date | | 2026-11-28 |
| flaky | Y/N | | Y |

**defects.csv**
| Column | Type | Required | Example |
|---|---|---|---|
| bug_id | string | ✔ | BUG-77 |
| module | string | ✔ | Payments |
| title | string | ✔ | Refund fails for UPI |
| severity | Blocker/Critical/Major/Minor | ✔ | Critical |
| status | Open/Fixed/Closed/Deferred | ✔ | Open |
| req_ids | `;`-separated | | REQ-101 |
| test_ids | `;`-separated | | TC-2001 |

Validation (Zod): required columns, enums, duplicate IDs → error; unknown referenced IDs → warning.
Chunking: one row = one chunk, e.g. `REQ-101 [Payments] (P1) Refund to original payment method. Refund within 5 working days…`

### 5.2 IndexedDB stores (keys prefixed by release ID)
| Store | Content |
|---|---|
| `release` | id, name, created, dataHash, embedModelId, caseFileVer |
| `rows` | parsed rows by kind (req / test / defect) |
| `vectors` | row id → Float32Array (chunk text); `<release>:match` → title/description vectors of unlinked requirements and unlinked tests (Docket inference); `<release>:casefile` → Case File vectors |
| `record` | id, question, qVec, mentionedIds, keyTokens, bench, answer, tags, sources, dataHash, caseFileVer, createdAt, hits |
| `casefile` | id, type (decision / flaky / note), text, vec, source, createdAt |
| `hearings` | question, interpretedAs, bench, answer, tags, retries, fromRecord, createdAt |
| `settings` | thresholds, verdict rules, model/runtime sources |
| `verdicts` | verdict history with metrics snapshot |

Data belongs to the browser profile and origin (keep the same `localhost` port). Clearing browser data or incognito loses it; Export/Import is the backup.

### 5.3 Memory types
| Memory | Remembers | Lifetime | Where |
|---|---|---|---|
| Record | Verified past Q&A | Until data / Case File / rules change | IndexedDB `record` |
| Case File | Decisions, flaky modules, notes | Permanent per release | IndexedDB `casefile` |
| Graph state | One question's working data | One run | LangGraph state (RAM) |
| Chat memory | Last 3 turns | Session | LangGraph thread (MemorySaver) |

Evidence rows are release data, re-read per question — not memory.

### 5.4 Hearing graph state
`question, interpretedAs, releaseId, threadId, mentionedIds, qVec, fromRecord, bench, benchScore, evidence[], caseFile[], metrics, answer, sentences[], tags[], sources{}, retries, startedAt`

### 5.5 Embeddings
- Prefixes: questions `task: search query | text: `; rows, Case File entries, answer sentences `task: search result | text: `.
- `computeEmbedding(text, { normalize: true })` → cosine = dot product.
- Embedding-model lock: each release stores `embedModelId`; a change requires re-indexing.

## 6. Core flow

### 6.1 Load (F1–F3)
```
Read config layers → WebGPU check
  ├─ none → fix steps (chrome://gpu, serve via localhost/https) or CPU fallback
  └─ ok → loadLiteRtLm(runtime path)   [once per page; switching runtime = reload]
        → load embedder → load LLM via fallback chain (§7.2)
        → embed Clerk exemplars (background) → Ready
```

### 6.2 Filing (F5–F7)
```
Upload 3 CSVs (or load samples) → parse → Zod validate → report
  → chunk text → embed in batches (progress) → save rows + vectors
  → match text (title + description, no ID/tags) of unlinked requirements and unlinked tests → match vectors
  → set dataHash, embedModelId → clear stale Record
  → auto Case File "flaky module" entries (tests.flaky = Y)
Export: release → .json (rows, vectors, record, casefile, hearings, settings, verdicts)
Import: .json → Zod validate → replace release
```

### 6.3 Hearing — LangGraph (F10–F17)
```
START
 → questionInput   validate, extract IDs, follow-up rewrite (if needed), embed once → qVec
 → recordCheck ──HIT───────────────────────────────────────► showFromRecord → END
 │   MISS
 → clerk           bench + score
 → retrieve        evidence (top-k by bench) + caseFile (top 3) + metrics
 → generate        LangChain template → ChatLiteRT → Worker → LiteRT-LM.js (stream)
 → evidenceCheck
 │   ok, or retries ≥ 1 ─► saveAndShow → END
 └── > 1/3 ❌ and retries = 0 ─► generate (strict prompt), retries = 1
```

**6.3.1 questionInput (F10–F11)**
- Preconditions: models loaded, release filed, indexing finished.
- Trim, collapse spaces; empty → inline error; ≤ 500 chars; keep original + normalised; extract IDs (`REQ-`, `TC-`, `BUG-`).
- Follow-up detection (short, pronouns, "what about", prior turn) → one LLM rewrite to a standalone question from the last 3 turns → shown as "Interpreted as…".
- Embed once (query prefix) → `qVec`, reused by Record, Clerk, Retrieve, Case File.

**6.3.2 recordCheck (F12)**
- Candidates: same release, same `dataHash`, same `caseFileVer`.
- HIT if dot ≥ 0.92 **and** guards pass: same mentioned IDs; same key tokens (P1–P3, severities, module names); same status words (pass/fail/blocked/open/fixed…).
- HIT → stored answer + tags + sources, "From record" badge, "Ask fresh", `hits++`.
- Invalidation: re-filing, Case File change, verdict rule/threshold change (Risk entries), manual clear.

**6.3.3 clerk (F13)**
- Benches: Coverage · Defects · Risk · Automation · General; 6–8 exemplars each, embedded once per session.
- Score = max dot(qVec, exemplar) + keyword/ID boost (+0.05).
- best < 0.55 → General; best − second < 0.03 → General; else best.
- UI: "Bench: Risk (0.82)" + override dropdown (re-runs from retrieve).

| Bench | Prompt focus | Retrieve focus | Case File focus |
|---|---|---|---|
| Coverage | Traceability, gaps | Requirements + tests | Notes |
| Defects | Defect analysis | Defects (+ linked tests) | Decisions |
| Risk | Risk, conditions for GO | All rows + metrics | Decisions + flaky |
| Automation | Automation health | Tests (type, status, flaky) | Flaky |
| General | Concise summary | All rows | All |

**6.3.4 retrieve (F14)**
- Top-k (k = 5) by dot product, filtered/boosted by bench; rows with mentioned IDs always included; open Blocker/Critical defects and uncovered requirements always included (METRICS counts them, so their rows must be present; max 10 pinned, defects first).
- Case File: top 3 with sim ≥ 0.50. Metrics injected verbatim, each count with its row IDs (max 20 per line, then "and N more").
- Token budget: if over context, drop lowest-ranked evidence first; never drop metrics, mentioned rows or pinned rows.

**6.3.5 generate (F15)**
- LangChain `ChatPromptTemplate` per bench, ICEPOT-structured; `{strictness}` empty first, strict on retry.
- Rules: only METRICS / EVIDENCE / CASE FILE; cite IDs in every sentence; one fact per sentence; never state GO/NO-GO; "No evidence on record" when missing.
- `ChatLiteRT` (extends `SimpleChatModel`) → `inferenceClient.stream()` → Worker → new conversation per call → `sendMessageStreaming()`; Stop → `conversation.cancel()`. Thinking mode off.

**6.3.6 evidenceCheck (F16)**
- Split into sentences → embed (document prefix) → max dot vs evidence ∪ metrics text.
- ✅ ≥ 0.75 · ⚠ 0.60–0.75 · ❌ < 0.60 (configurable `evidenceOk` / `evidenceWeak`). Number rule: a number not present in evidence/metrics → ❌. ID rule: an ID not in the release or not given to the model → ❌. Row-fact rule: an ID stated with a severity/status/priority/flaky its row contradicts → ❌ (added 2026-12-02, user-approved). Questions, "No evidence on record" and short ID/number-free sentences are neutral (not counted).
- > 1/3 ❌ and no retry yet → regenerate once with strict prompt.

**6.3.7 saveAndShow (F17)**
- Tags (icon + text), source chips with row preview, ❌ sentences struck with "No evidence on record", metrics strip, link to Verdict, "Refined once" note.
- Still > 1/3 ❌ → warning banner; not cached.
- Actions: 📌 Add to Case File · ↻ Ask fresh · ⧉ Copy · + Add to Ruling.
- Order: chat thread → Hearing log → (quality ok) Record → END. Storage failure → "Not saved" note.

### 6.4 Verdict (F8) — deterministic
- `executed` = tests with status ≠ Not Run; `pass_rate` = Pass / executed; `execution_rate` = executed / total
- `open_blockers`, `open_criticals` = Open defects by severity
- `uncovered_pct` = uncovered requirements / total (from Docket)
```
NO-GO           if open_blockers > 0 OR open_criticals > 0 OR pass_rate < 85%
GO              if pass_rate ≥ 95% AND uncovered_pct ≤ 5% AND no NO-GO condition
                (editable rules: at least one GO rule must be on, else never GO)
CONDITIONAL GO  otherwise
```
Output: verdict, criteria pass/fail, metric values, history entry. LLM narrative from metrics + top risks, passed through the Evidence check.

### 6.5 Docket (F9)
```
For each requirement:
  1. Explicit link (tests.req_ids)                     → covered [deterministic]
  2. No link → best unlinked-test match ≥ threshold    → covered (inferred, labelled)
     (match vectors: title + description only; threshold `inferredThreshold`, default 0.75)
                                    else               → UNCOVERED
  3. Covered but all linked tests Fail/Blocked/Not Run → AT RISK
  4. Open defect linked                                → AT RISK (defect)
LLM per open case (on demand / batch): why it matters + 2–3 suggested tests (cite IDs).
Sort: P1 first, then UNCOVERED, AT RISK.
```

### 6.6 Case File (F18)
- 📌 opens editor pre-filled with the answer; user trims; type Decision / Flaky module / Note.
- Saved with embedding and source; increments `caseFileVer`. Auto flaky entries at Filing.

### 6.7 Ruling and Settings (F19–F20)
- Ruling: verdict, criteria, metrics, Docket summary (top 30 open), narrative + answers added to the Ruling (with evidence tags) → Markdown + standalone HTML (inline CSS, no external URLs). Save as PDF = same HTML in a hidden iframe → browser print dialog (A4 `@page`, page numbers, buttons hidden in print). No PDF library, no server.
- Settings layer stores only keys that differ from .env / config.json; Save validates the combination; source changes need a reload.
- Settings: thresholds, rules, sources, Offline preset, clear Record, Export/Import.

### 6.7.1 UI components (P10)
- `src/components/ui/` holds copied shadcn/ui-style components (owned code, no runtime CDN): Button, Badge, Card, PageHeader, Tooltip, Stepper, FileDrop, DataTable, ConfirmDialog, Toaster.
- FileDrop: react-dropzone; hidden `<input type=file>` driven by a labelled button; drag-and-drop; shows name, size, result; Replace / Remove.
- Status always icon + text. Fonts bundled (@fontsource) so offline needs no font server.

### 6.8 Offline mode (F4) — P8
```
Offline preset → runtimeSource=local, modelSource=local, allowNetworkFallback=false
(P8 as built: local model files are streamed from the server each load, not copied into Cache Storage; picked files are used for the session only; worker message `resources` returns the worker's Resource Timing URLs for the self-check; the preset is stored in the Settings layer and the page reloads to apply it)
One local static server serves app + models:
  <drive>\dist\          app + /wasm/
  <drive>\dist\models\   .litertlm files
Start: cd <drive>\dist && python -m http.server 8000 → http://localhost:8000
Optional file picker for models from any folder.
Missing local file in strict mode → clear error, never downloads.
Self-check confirms no requests left localhost.
```
Pendrive sizing: minimum ≈ 2.6 GB (8 GB drive); recommended with E4B ≈ 5.5 GB (16 GB USB 3.0). exFAT. Verify sizes after copying.

## 7. External services
No external APIs. Only static file sources:

| Source | Used for | Limits | Failure handling |
|---|---|---|---|
| Hugging Face (`litert-community`) | Model file download (first load, then browser cache) | Multi-GB downloads | Error with retry; Offline mode alternative |
| jsDelivr CDN | LiteRT-LM WASM runtime (CDN mode) | Needs internet | Local WASM (P8) |
| Local static server | App + local models + WASM (Offline mode) | Same port required for IndexedDB | Clear error, no silent network fallback |

### 7.1 Model registry
| ID | Repo | Browser file | Size |
|---|---|---|---|
| `gemma-4-E2B` | `gemma-4-E2B-it-litert-lm` | `gemma-4-E2B-it-web.litertlm` | 2.01 GB |
| `gemma-4-E4B` | `gemma-4-E4B-it-litert-lm` | `gemma-4-E4B-it-web.litertlm` | 2.97 GB |
| `embeddinggemma-2-740m` | `embeddinggemma-2-740m-litert-lm` | `embeddinggemma-2-740m.litertlm` | 485 MB |
Alternatives: `-gpu.litertlm` (E2B 2.34 GB, E4B 3.31 GB). Chip-specific, `.task` and plain `.litertlm` not used. Unknown IDs rejected.

### 7.2 Fallback
```
for model in llmChain:          (default gemma-4-E4B, gemma-4-E2B)
  for backend in backendChain:  (default webgpu, cpu)
    try load (timeout) → success → stop; catch → record reason
none → show reasons + fix steps
```
Loader shows e.g. "Loaded Gemma 4 E2B on WebGPU (fell back from E4B: insufficient GPU memory)". Embedder loads first. Run-time device loss may use LangChain `withFallbacks()`.

## 8. API contract
No HTTP API (no backend). The only internal contract is the Worker protocol:

| Message (UI → Worker) | Payload | Reply |
|---|---|---|
| `init` | runtime path | `ready` / `error` |
| `loadModels` | llm chain, embed model, source, backend chain | `progress`, `loaded` {model, backend, fallbackReasons} |
| `embed` | id, text, kind (query/doc) | `embedding` (Float32Array, transferable) |
| `embedBatch` | items[] | `progress`, `embeddings` |
| `generate` | id, prompt, maxTokens | `token` (stream), `done` |
| `countTokens` | id, text | `count` |
| `cancel` | id | `cancelled` |

Every message carries `id`; errors: `{ type: 'error', id, message }`. Messages validated with Zod.

## 9. Environment variables
Config layers (highest first): Settings (IndexedDB) > `public/config.json` (editable without rebuild) > `.env` (`VITE_*`, build-time, public in bundle — no secrets) > defaults.

```
VITE_LLM_CHAIN=gemma-4-E4B,gemma-4-E2B     # LLM fallback order
VITE_EMBED_MODEL=embeddinggemma-2-740m     # embedding model ID
VITE_MODEL_SOURCE=hf                       # hf | local | file
VITE_MODEL_BASE_URL=/models/               # used when source = local
VITE_RUNTIME_SOURCE=cdn                    # cdn | local
VITE_BACKEND_CHAIN=webgpu,cpu              # backend fallback order
VITE_ALLOW_NETWORK_FALLBACK=false          # strict offline when false
VITE_LOAD_TIMEOUT_MS=180000                # per load attempt
```

Thresholds (Settings, defaults):
| Setting | Default |
|---|---|
| Max context / output tokens | 8192 / 1024 |
| Retrieval top-k | 5 |
| Record threshold, max entries | 0.92 (configurable `recordThreshold` / `VITE_RECORD_THRESHOLD`), 500 (LRU) |
| Clerk threshold / margin / boost | 0.55 / 0.03 / +0.05 (threshold and margin configurable: `clerkThreshold` / `VITE_CLERK_THRESHOLD`, `clerkMargin` / `VITE_CLERK_MARGIN`) |
| Case File recall threshold / count | 0.50 (configurable `caseFileThreshold` / `VITE_CASEFILE_THRESHOLD`) / 3 |
| Evidence ✅ / ⚠ / ❌ | ≥ 0.75 / 0.60–0.75 / < 0.60 (configurable `evidenceOk` / `evidenceWeak`; plus number, ID and row-fact rules) |
| Evidence retry trigger | > 1/3 sentences ❌ |
| Docket inferred-coverage threshold | 0.75 (configurable: `inferredThreshold` / `VITE_INFERRED_THRESHOLD`) |
| Chat memory turns | 3 |

## 10. Phases (approval-gated)
| Phase | Name | Deliverable |
|---|---|---|
| P0 | Scaffold | Vite + React + TS + Tailwind, Courtroom theme, page shell, routing, `.env.example`, `config.json`, README, Installation |
| P1 | Spike + Loader | Spike report V1–V7; Loader (Hugging Face), registry, fallback chains, config layers (F1–F3) |
| P2 | Filing | CSV templates + samples, Zod validation, indexing, IndexedDB, Export/Import (F5–F7) |
| P3 | Docket | LangChain adapters (`ChatLiteRT`, `LiteRTEmbeddings`), prompt base; explicit + inferred coverage, at-risk, LLM explanations (F9) |
| P4 | Verdict | Metrics, editable rules, history (F8); narrative added in P7 |
| P5 | Hearing core | LangGraph, questionInput, clerk, retrieve, generate (F10, F13–F15) |

> §10 updated 2026-12-02 with plan.md approval: Docket before Verdict (Verdict needs `uncovered_pct`); adapters moved to P3.
| P6 | Memory | Record, Case File, chat memory (F11, F12, F18) |
| P7 | Evidence | Evidence check, answer display + save, Hearing log (F16, F17) |
| P8 | Offline mode | Local models URL, local WASM, strict offline, preset, file picker, self-check (F4) |
| P9 | Ruling + polish | Ruling export, Settings polish, README/Installation final (F19, F20) |
| P10 | UI polish | Shared UI components (`src/components/ui/`), visible file pickers, app header pills, tables; no logic change |

## 11. Scaling notes
Not built now (YAGNI).
- **10× rows (~50k):** brute-force dot product in the Worker still feasible but slower; move search into the Worker and batch; consider int8 vector quantisation.
- **100× rows (~500k):** approximate nearest-neighbour index (e.g. HNSW in WASM) and IndexedDB quota checks; filing in background with resume.
- **Team use:** shared releases, real login, integrations and larger models require a backend; keep feature modules as-is and expose them behind APIs; swap `ChatLiteRT` for a server model adapter.
- **Weaker devices:** E2B-only chain, CPU fallback, smaller top-k.

## 12. Assumptions and open questions
1. V1 — `@litert-lm/core` runs inside a Web Worker. Verify P1. Fallback: engines on main thread (async).
2. V2 — Embedder + E2B fit in GPU memory together. Verify P1. Fallback: embedder first, E2B only, unload/reload.
3. V3 — CPU backend selectable from JS. Verify P1. Fallback: "WebGPU required" message.
4. V4 — System prompt via conversation `preface`. Verify P1. Fallback: flatten system + user text.
5. V5 — WASM folder path inside the npm package. Verify P1 (used in P8). Fallback: build-step copy.
6. V6 — `getTokenCount()` signature. Verify P1. Fallback: character estimate.
7. V7 — LangGraph web entry works in Vite. Verify P1. Fallback: plain TS state machine with the same nodes.
8. Theme "Courtroom" (navy + brass on parchment; green/amber/red verdicts) is a default — confirm or change before P0.
9. Zod added as the validation library (SpecSangam boundary rule) — confirm.
10. Verdict default thresholds (§6.4) — confirm or adjust.
11. Tamil / Tanglish questions expected to work (multilingual models) — test in P5.
12. Risks: early-preview API changes (pin version, `inferenceClient.ts`); hallucinated numbers (verbatim metrics, number rule); inferred-coverage false positives (labelled, explicit links win); Record false hits (guards, Ask fresh); data loss from cleared browser or port change (Export/Import, fixed port).
