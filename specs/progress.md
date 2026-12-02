# progress.md — ShipGavel (caveman log)

> Working memory between sessions. Terse lines, no prose. Newest entry at the bottom.
> Keep it short: this file is read at the start of every session.

## P- SETUP — DONE 2026-12-02
did: name ShipGavel locked, SpecSangam templates applied, CLAUDE.md created
files: CLAUDE.md, specs/progress.md
api: none
decide: browser-only no backend; LiteRT-LM.js engine; LangChain core + LangGraph on top; IndexedDB only; no login; offline = P8; courtroom vocab; -web model files; specs/ folder for spec files
issue: none
next: ARCH Architecture.md approval

## ARCH Architecture.md — DONE 2026-12-02
did: Architecture.md rebuilt in SpecSangam template from approved v0.2 content (decisions made in chat, not 15-question interview); APPROVED
files: specs/Architecture.md
api: none (no HTTP API; internal Worker protocol only)
decide: Zod for validation; Courtroom theme; default verdict thresholds; CLAUDE.md at root, specs in specs/
issue: spike V1–V7 unverified (P1)
next: PLAN plan.md approval

## PLAN plan.md — DONE 2026-12-02
did: plan.md P0–P9 APPROVED; Architecture §10 updated to match
files: specs/plan.md, specs/Architecture.md
api: none
decide: Docket P3 before Verdict P4; LangChain adapters in P3; verdict narrative in P7
issue: none
next: TASKS tasks.md approval

## TASKS tasks.md — DONE 2026-12-02
did: tasks.md APPROVED, one section per phase, Build/Tests/Docs/Gate, G<N>.1–5 gates
files: specs/tasks.md
api: none
decide: exact-version pins; indexer.ts added in P2; dev flag P6 removed P7; spike FAIL needing arch change = STOP
issue: none
next: P0 Scaffold

## P0 Scaffold — DONE 2026-12-02
did: Vite+React18+TS strict, Tailwind v4 Courtroom theme, HashRouter, 7 placeholder pages, top NavBar, Vitest smoke, README, Installation, .gitignore, .env.example
files: package.json, tsconfig.json, vite.config.ts, index.html, src/{main,App}.tsx, src/index.css, src/theme/tokens.ts, src/pages/{pages.ts,*.tsx}, src/components/{NavBar,PagePlaceholder}.tsx, tests/{setup.ts,smoke.test.tsx}
api: none
decide: HashRouter (static servers, no rewrites); Tailwind v4 via @tailwindcss/vite + CSS @theme (no tailwind/postcss config); tokens.ts mirrored in index.css, test keeps in sync; verdict-conditional darkened to #8A5A12 for AA contrast; pins: vite 8.4.0, react 18.3.1, react-router-dom 7.18.7, tailwindcss 4.3.5, typescript 7.0.2, vitest 5.1.2; Node >=22.12
issue: none
verify: typecheck 0 errors; tests 9/9; build ok (dist 183 kB js); preview: 7 pages, Tab reaches all nav links, Enter navigates, 0 console errors; branding search 0
next: P1 Spike + Loader

## P1 Spike + Loader — DONE 2026-12-02
did: P1 part 1 built in cloud: worker+aiClient, registry, config layers, modelCache, Loader page, dev /spike page, tests 26/26, build ok; V7 PASS; V5 runtime-from-local-path PASS in cloud
files: src/ai/{aiClient,registry,config,runtime,schemas,modelCache,tokens}.ts, src/worker/{ai.worker,importScriptsShim}.ts, src/spike/{Spike.tsx,spike.worker.ts}, src/pages/Loader.tsx, src/App.tsx, public/config.json, vite.config.ts, .env.example, tests/{config,registry,workerSchemas}.test.ts, specs/spike-report.md (partial)
api: worker init, loadModels, embed, embedBatch, generate, countTokens, cancel
decide: module worker + importScripts shim (LiteRT loader uses importScripts; classic worker breaks Vite dev); Module.locateFile for .wasm in workers; Cache Storage model cache (Engine.create has no persistent cache) — modelCache.ts not in plan; token budget = char estimate (getTokenCount is per conversation); explicit -web URLs + Backend.GPU; worker.format es; pins @litert-lm/core 0.20.0, zod 4.6.7, @webgpu/types 0.1.74
spike: V1–V7 PASS on Intel Gen12LP/Chrome 158; E2B load 72 s (1st, incl. download), decode 10.4 tok/s, TTFT 6.2 s short prompt; CPU embed 24 s; 5.21 chars/token → CHARS_PER_TOKEN 4; Loader dev 'Prefill test' added
verify (user machine): typecheck 0; tests 26/26; fallback E4B(bad URL)→E2B webgpu, reasons shown; download failure now skips other backends; unknown-model → config error, no download; reload from storage 9.4 s; embed 768/norm 1/767 ms; prefill ~1092 tok → TTFT 2.1 s (~512 tok/s); Stop 86 ms
decide: shipped config.json llmChain = [gemma-4-E2B] (code default stays E4B→E2B per Architecture)
issue: E4B on iGPU untested; storage persist not granted by browser (models may be evicted under disk pressure)
next: P2 Filing

## P2 Filing — DONE 2026-12-02
did: CSV parse+validate, Northwind Pay samples, IndexedDB store, indexer (embedBatch doc prefix, progress), dataHash + embedModelId + Re-index banner, auto flaky Case File entries, export/import .json, Settings config layer, Filing page
files: src/lib/{schemas,csv,store,indexer,exportImport}.ts, src/ai/config.ts, src/pages/Filing.tsx, public/samples/{requirements,tests,defects}.csv, tests/{csv,store,exportImport,config}.test.ts, tests/helpers.ts, tests/setup.ts, package.json
api: none (worker embedBatch reused)
decide: one idb-keyval DB per store, keys = release id (casefile vectors `<id>:casefile`); release id = slug of name; re-filing same name keeps user Case File entries, bumps caseFileVer; vectors as Float32Array blocks, base64 in export; import rejects dataHash mismatch; enums matched case/space-insensitive, stored canonical; `;` separates IDs; unknown refs = warnings; replace-on-import confirm is inline (no window.confirm); tests/helpers.ts (fake embed, fresh IDB) not in plan
verify (cloud): typecheck 0; tests 49/49; build ok (js 329 kB); headless Chromium 12/12 — page renders, models notice, samples 0 errors/0 warnings without models, missing `status` named, duplicate REQ-101 reported, import → counts 20/40/10, export hash+counts match, reload keeps release, re-import asks replace, embedModelId changed → Re-index required, 0 page errors
verify (user machine): sample filed + indexed with embeddinggemma-2-740m, 20/40/10, Case File 3, hash 2ecfaebb6a5f (= cloud); reload keeps release; missing `status` named; duplicate REQ-101 (row 22, first row 2); unknown refs = warnings; export → clear site data → import → same counts + hash; edited export embedModelId → Re-index required banner, Re-index disabled until models load
issue: when a file has a structural error (e.g. tests missing `status` → 0 tests) cross-file reference warnings flood (defects test_ids unknown) — cosmetic, not fixed (user to decide)
decide: G2.2 model-change check done via edited export (config embedModel accepts only registry IDs; one embedder)
next: P3 Docket

## P3 Docket — DONE 2026-12-02
did: renamed src/ai → src/inference (aiClient → inferenceClient, ai.worker → inference.worker; CLAUDE.md, Architecture, plan, tasks paths updated, user-approved option D); @langchain/core; ChatLiteRT + LiteRTEmbeddings adapters; similarity dot/topK; ICEPOT system rules + Docket prompt; docket rules + uncovered_pct; Docket page with Explain / Explain all / Stop; shared theme/ui.ts classes (Filing uses them)
files: src/inference/* (moved), src/worker/inference.worker.ts (moved), src/inference/{ChatLiteRT,LiteRTEmbeddings}.ts, src/lib/{similarity,docket,prompts}.ts, src/pages/{Docket,Filing,Loader}.tsx, src/theme/ui.ts, tests/{docket,similarity,adapters}.test.ts, package.json, CLAUDE.md, specs/{Architecture,plan,tasks}.md, README.md
api: none
decide: pins @langchain/core 1.5.1 (LangGraph 1.7.6 peer ^1.3.4 ok); inferred coverage only from unlinked tests (empty req_ids) — explicit links win; Docket similarity uses stored doc vectors (no model needed); Explain output kept in page state only; tests/adapters.test.ts added (fake client) — not in plan
issue: bundle 329 → 916 kB (langsmith comes with @langchain/core; tracing inactive, 0 outside requests) — chunk-size warning only; old src/ai/ + src/worker/ai.worker.ts must be deleted on the user machine (bridge cannot delete)
verify (cloud): typecheck 0; tests 66/66; build ok; headless 11/11 on sample with controlled vectors — REQ-104 UNCOVERED first, REQ-301 AT RISK (defect) BUG-77, REQ-502 AT RISK (TC-5002/5003 Not Run), REQ-403 inferred from TC-4004 and not open, Explain disabled without models, 0 page errors, 0 outside requests; sample: 20 reqs, 18 linked, 1 inferred, 1 uncovered (5.0%), 7 at risk
verify (user machine, before change below): REQ-104 UNCOVERED first; REQ-301 AT RISK (defect) BUG-77; REQ-403 inferred from TC-4004 0.80; REQ-104 ↔ TC-4004 0.68 (unrelated, near 0.70); Explain REQ-104 streams 2 tests citing REQ-104; Stop → Stopped; tests 9 failed = sample CSVs edited during G2.2, user restored
change (user-approved, spec updated): inferred coverage compares title + description only (match vectors `<id>:match`, unlinked reqs + unlinked tests, embedded at Filing, phase 'match'); threshold 0.70 → 0.75, configurable `inferredThreshold` / VITE_INFERRED_THRESHOLD (config.json > .env > default); INDEX_VERSION 2 → older releases/exports show Re-index required; export carries optional matchVectors (format v1 unchanged)
verify (cloud, after change): typecheck 0; tests 73/73; build ok; headless 8/8 — old export → Re-index required (Filing) + Docket re-index note; new export → threshold 0.75 shown, REQ-403 inferred, REQ-104 UNCOVERED, 0 page errors, 0 outside requests
verify (user machine, after change): tests 73/73; re-indexed; threshold 0.75 shown; REQ-403 ← TC-4004 inferred 0.91 (was 0.80); REQ-104 closest TC-4004 ≈0.6 (low-res screenshot), UNCOVERED; 20 reqs, 18 linked, 1 inferred, 1 uncovered (5.0%), 7 at risk
next: P4 Verdict

## P4 Verdict — DONE 2026-12-02
did: metrics (executed, pass_rate, execution_rate, open_blockers, open_criticals, uncovered_pct from Docket; 0 executed → 0% + note); rules (Zod RuleSet, default §6.4, evaluate → verdict + criteria); verdicts store (history per release); Verdict page (badge, criteria with actuals, metrics, rules editor Save/Discard/Reset, history); GO fixture tests/fixtures/go-release
files: src/lib/{metrics,rules}.ts, src/lib/store.ts (verdicts, settings.verdictRules), src/lib/exportImport.ts (optional verdicts), src/pages/{Verdict,Docket}.tsx, tests/{metrics,rules,exportImport}.test.ts, tests/fixtures/go-release/*, README.md, Installation.md
api: none
decide: rules = noGo list (any triggered) + go list (all met), each rule on/off + op + value, metric fixed; rules in settings store (global, not per release), invalid stored rules → defaults + message; history entry only when data hash / rules / threshold / inference state change (no duplicate on reopen); history per release, carried in export (optional field, format v1); GO fixture in tests/fixtures (samples untouched); Docket/Verdict ignore async results after unmount (smoke-test race)
issue: none
verify (cloud): typecheck 0; tests 89/89; build ok; headless 16/16 — sample NO-GO with "Open Critical defects > 0" triggered, 86.5% (32/37), 92.5% (37/40), uncovered 5.0%; reload no duplicate history; GO fixture NO-GO → Critical rule off + Save → GO; reload keeps GO, rules, history; empty value rejected; Reset → defaults, NO-GO; 0 page errors; 0 outside requests
change (user-approved, spec updated): every GO rule off → never GO (CONDITIONAL GO + note "No GO rule is on"); found when user turned off all 5 rules and got GO
verify (user machine): tests 90/90; sample NO-GO, Critical triggered, 86.5% (32/37), 92.5%, uncovered 5.0%; GO fixture filed (hash 2db8f327 = cloud) → NO-GO 96.0% / 4.0%; Critical rule off → GO; Reset → NO-GO, all rules on; history 3 entries kept after reload; all GO rules off → CONDITIONAL GO + "No GO rule is on"
next: P5 Hearing core

## P5 Hearing core — DONE 2026-12-02
did: @langchain/langgraph 1.7.6 (/web); state (§5.4 subset); clerk exemplars 6–7 × 5 benches + keywords/ID boost; routeQuestion (max-dot, +0.05, threshold, margin → General); exemplars embedded once per model/session; nodes questionInput (preconditions, trim/collapse, ≤500, ID extraction, one qVec), clerk, retrieve (top-5 by bench kinds, mentioned IDs always, metrics verbatim, token budget via countTokens), generate (bench template → ChatLiteRT stream, Stop); graph START→questionInput→clerk→retrieve→generate→END, START→retrieve when benchOverride; Hearing page (input + counter, Enter to ask, chips, disabled states with links, streamed answer, bench + all scores, override dropdown, sources ★/cited, dropped list)
files: src/graph/{state,hearingGraph}.ts, src/graph/nodes/{questionInput,clerk,retrieve,generate}.ts, src/lib/{clerk,clerk.exemplars,prompts}.ts, src/inference/config.ts, src/pages/Hearing.tsx, .env.example, tests/{clerk,questionInput,retrieve,hearingGraph}.test.ts, tests/hearingFakes.ts, README.md, Installation.md, specs/{Architecture,plan,tasks}.md
api: none (worker embed, embedBatch, countTokens, generate reused)
decide (user-approved): clerkThreshold 0.55 / clerkMargin 0.03 configurable (config.json > .env > default; VITE_CLERK_THRESHOLD, VITE_CLERK_MARGIN)
decide: deps injected via configurable.deps (nodes testable with fakes); override = conditional START edge → retrieve (no re-embed, no clerk); evidence = mentioned rows (any kind) + top-5 of bench kinds; budget = maxNumTokens − 1024 output − 256 reserve, drop lowest non-mentioned, never metrics/mentioned; metrics block excludes the verdict; SYSTEM_RULES: figures from METRICS cite "METRICS" (Docket shares rules); answers in the language of the question; turns kept in page state only (memory = P6); tests/hearingGraph.test.ts + hearingFakes.ts not in plan
issue: bundle 916 → 1,292 kB (LangGraph) — chunk-size warning only, 0 outside requests
verify (cloud): typecheck 0; tests 117/117; build ok; headless 6/6 — Hearing renders, notice + Loader link, input/Ask/chips disabled without models; real LangGraph graph run in Chromium with fake models: Defects bench, 3 tokens streamed, BUG-77 first, override → Automation; 0 page errors; 0 outside requests
verify (user machine, partial): GO fixture active; "Which tests are flaky?" → Automation 1.05 (exemplar text, +0.05); new wording "What happened with the UPI refund defect?" → Defects 0.89 (next Risk 0.73); "Good morning" → General 0.86 (next 0.74); Tanglish "Payments release panna mudiyuma?" → Risk 0.95 (next 0.77); Stop OK; real off-bench scores 0.67–0.86 → threshold 0.55 rarely fires, margin decides
issue (found): answers attached the METRICS open-Critical count to the wrong defect/requirement (BUG-2 Fixed called Critical; REQ-007 instead of REQ-001) because BUG-1 was not in the evidence
change (user-approved, spec updated): retrieve always includes open Blocker/Critical defects (pinned, ⚑, never dropped by budget)
verify (user machine, Northwind): "Is BUG-77 fixed?" → Defects 1.05 (answer correct: Open, Critical, REQ-301, TC-3002); "Can we release Payments?" → Risk 1.05; "Which P1 requirements have no tests?" → Coverage 1.00 but answer wrong (said none; REQ-104 not in evidence); "Hi" → General 1.00; "Is the payment flow safe to launch this week?" → Risk 0.87 (next 0.79); overrides re-run; BUG-77 ⚑ present; no GO/NO-GO
fix: override label said "General because chosen by you" and kept the old score → now "(chosen by you)" with that bench's score
change (user-approved, spec updated): METRICS lines carry row IDs per count (failed/blocked/not run tests, open defects by severity, uncovered reqs; max 20 per line); uncovered requirements pinned with open Blocker/Critical defects (max 10, defects first)
verify (user machine, after fixes): "Which P1 requirements have no tests?" → Coverage 1.00 (next 0.88), names REQ-104 (⚑); "Which automated checks keep passing and failing randomly?" → Automation 0.94 (next 0.79), names flaky TC-2004, TC-2001; "Do all the login features have test cases?" → Coverage 0.90 (next 0.81), REQ-104 uncovered; Tanglish "Payments release panna mudiyuma?" → Risk 0.98 (next 0.79), correct BUG-77/BUG-74 facts; tests 120/120
routing summary: 9/9 correct incl. 4 new wordings + Tanglish; margins 0.08–0.19; off-bench scores 0.67–0.88 → threshold 0.55 never fires, margin + exemplars decide (kept defaults)
decide (user): auto-load cached models on app start → added to P6 (T6.10a, plan P6 acceptance)
next: P6 Memory

## P6 Memory — DONE 2026-12-02
did: Record (record store, entry §5.2 + context, HIT = dot ≥ recordThreshold + same IDs/key tokens/status words, invalidation dataHash/caseFileVer/embed model/inferredThreshold + rules for Risk, LRU 500, stale dropped on write); recordCheck node (HIT → remember, skips clerk/retrieve/generate); RECORD_SAVES_ALL dev flag (T6.4, removed in T7.8); Case File lib (add/edit/delete, re-embed changed text, caseFileVer bump, counts) + recall top 3 ≥ caseFileThreshold by bench types; retrieve adds CASE FILE block; chat memory (MemorySaver, thread per release per tab, last 3 turns, EARLIER block); follow-up detection + one-call rewrite (80 tokens) → "Interpreted as"; remember node (turns, Record save/hit count); Hearing: From record badge + score, Ask fresh (replaces saved entry), closest-miss line, Case File recalled chips, 📌 editor, counts + Clear saved answers; Case File page (by type, add, edit, delete with confirm); auto-load cached models on app start (T6.10a) + Loader "loaded automatically"; export carries Record
files: src/lib/{record,casefile}.ts, src/graph/{state,hearingGraph}.ts, src/graph/nodes/{questionInput,recordCheck,remember,retrieve}.ts, src/lib/{prompts,store,exportImport}.ts, src/inference/{config,autoLoad,inferenceClient}.ts, src/pages/{Hearing,CaseFile,Loader}.tsx, src/App.tsx, .env.example, tests/{record,casefile,followup,hearingGraph,config,exportImport}.test.ts, tests/hearingFakes.ts, README.md, Installation.md, specs/{Architecture,plan,tasks}.md
api: none
decide (user-approved): recordThreshold 0.92 / caseFileThreshold 0.5 configurable (VITE_RECORD_THRESHOLD, VITE_CASEFILE_THRESHOLD)
decide: per-question fields reset via freshQuestion (explicit undefined; verified with MemorySaver); HIT path goes through remember (keeps turns, counts hits) instead of straight to END; override/Ask fresh replace the latest turn; override runs not saved to Record; Case File focus = filter by bench types (§6.3.3 table); type change without new text needs no model; follow-up = earlier turn AND (what/how about, and/also/then…, pronoun outside "this release", or ≤ 3 words without ID); rewrite uses earlier questions only; auto-load only when embed + every llmChain model is cached; new files remember.ts, autoLoad.ts not in plan
issue: chat memory lost on F5 (by design); auto-load cannot be fully run in cloud (CDN blocked) — trigger verified
verify (cloud): typecheck 0; tests 152/152; build ok; headless 8/10 + 2 expected: Case File 3 auto flaky entries grouped, Add disabled without models, type change + delete without models (version bumps), Hearing counts + Clear; browser graph: MISS → repeat HIT from record with 0 generations, follow-up rewritten once ("Can we release Refunds?"), 3 turns; auto-load: with all model files cached, reload fetched the runtime without a click (CDN blocked in cloud); 0 page errors
verify (user machine): F5 → models loaded automatically; "Is BUG-77 blocking?" → "Is BUG-78 blocking?" fresh (closest 0.95, different IDs); 📌 Decision → "Can we release Refunds?" recalled Decision 0.91, cited CASE FILE, not from record; after pin "Can we release Payments?" fresh (closest 0.87 "Can we release Refunds?", different modules); "What about Refunds?" → Interpreted as "Can we release Refunds?" → From record 1.00; Case File page: Decision + 3 flaky, version 4
issue: "Is Payments ready to ship?" after "Can we release Payments?" not reused at default 0.92 (closest ≈0.88, guards passed); Payments answer recalled Refunds decision 0.73 and Notifications flaky 0.67 at caseFileThreshold 0.5 (relevant: 0.76, 0.91)
decide (user, option B): defaults kept (recordThreshold 0.92, caseFileThreshold 0.5); user sets VITE_RECORD_THRESHOLD=0.85, VITE_CASEFILE_THRESHOLD=0.75 in own .env — with 0.85 the 0.88 paraphrase is reused (guards already passed); safety comes from ID/module/status guards
next: P7 Evidence

## P7 Evidence — DONE 2026-12-02
did: evidence.ts (split keeps IDs/decimals, lines + list marks; number rule; ID rule; row-fact rule with clause/adjacency attachment + negation; similarity vs evidence rows, METRICS lines, recalled Case File; neutral sentences; quality low > 1/3 ❌); evidenceCheck node + one strict retry (STRICT_RETRY, onRetry clears stream); saveAndShow replaces remember (thread → Hearing log → Record only if quality ok; "Not saved" notes); RECORD_SAVES_ALL removed (T7.8); hearings + ruling stores (export/import); SourceChip (hover/focus tooltip); EvidenceAnswer (icon+text tags, struck ❌ + reason, metrics strip + Verdict link, Refined once, low-quality banner); Hearing: tagged answers, refining note, ⧉ Copy, + Add to Ruling, Hearing log (expandable, persisted); Verdict narrative (criteria + metrics + top risks → stream → evidence tags, Stop, + Add to Ruling, stale warning); dev-only seed hook (bad once / bad twice); Filing effect unmount guard
files: src/lib/{evidence,hearingLog,narrative,record,store,exportImport,prompts}.ts, src/graph/{state,hearingGraph}.ts, src/graph/nodes/{evidenceCheck,saveAndShow,generate,recordCheck}.ts (remember.ts removed), src/components/{EvidenceAnswer,SourceChip}.tsx, src/pages/{Hearing,Verdict,Filing}.tsx, src/inference/config.ts, .env.example, tests/{evidence,evidenceAnswer.test.tsx,hearingGraph,exportImport}.test.ts, tests/hearingFakes.ts, README.md, Installation.md, specs/{Architecture,plan,tasks}.md
api: none
decide (user-approved): ID rule + row-fact rule added; evidenceOk 0.75 / evidenceWeak 0.6 configurable (VITE_EVIDENCE_OK/WEAK, weak ≤ ok enforced)
decide: fact words attach to the ID right after them (fillers: defect(s), including…), else nearest before, else nearest after, per ';' clause; "pass rate"/"fail rate" not test statuses; neutral = question / "No evidence on record" / ≤ 4 words without ID or number; record HIT shows stored tags; override runs logged but not saved to Record; Hearing log cap 200; narrative system prompt states the verdict as given; seed hook guarded by import.meta.env.DEV (verified absent from build); new files hearingLog.ts, narrative.ts, evidenceAnswer.test.tsx not in plan
issue: none
verify (cloud): typecheck 0; tests 186/186 (×4 stable); build ok, seed text + dev control absent from dist; unit: 98% vs 86.5% ❌, BUG-2/REQ-999 ❌ (ID), BUG-73 Critical ❌ (Major), metrics-style lists and negations pass, seeded 3/4 ❌ → low; graph: bad→good retry saved, bad→bad low + logged + not in Record, strict prompt on retry; headless 7/7 — Hearing log 2 entries, expandable tags + banner, persists after reload, no dev control in build, Verdict narrative disabled without models, 0 page errors, 0 outside requests
verify (user machine, run 1): bad once → Refined once ✅; bad twice → banner, 3 ❌ with reasons (98, BUG-2, 99), not saved ✅; Hearing log 3 entries after reload ✅
fix (from run 1): row-fact rule skipped conditions/modals ("until BUG-77 is fixed" was ❌ "BUG-77 is Open, not Fixed"; also must/should/needs to be …); follow-up short rule no longer fires on short questions starting with which/what/how/is/can… ("Which tests failed?" was rewritten "…for BUG-77"); Record never reuses entries without evidence tags (P6 entries served untagged)
known limit: a real claim after a condition word ("After the patch, BUG-77 is fixed") is graded by similarity only
verify (user machine, run 2): "Can we release Payments?" fresh (not from record), 6/6 ✅ (METRICS 0.91–0.97, BUG-74 0.94, CASE FILE 0.96), metrics strip shown; Verdict reset → NO-GO; narrative 3/3 ✅: states NO-GO, Critical rule triggered by BUG-77, 86.5% vs GO ≥ 95%, risks BUG-77 + REQ-104 (numbers match metrics)
verify (cloud): SourceChip in Chromium — row box hidden, shown on hover and on keyboard focus
note: Payments answer recalled the Refunds decision (0.73) — caseFileThreshold still 0.5 (user's .env 0.75 not set yet)
next: P8 Offline mode

## P8 Offline mode — DONE 2026-12-02
did: scripts/copy-wasm.mjs (pinned 0.20.0, fails loudly, skips same-size files; runs in dev + build + `npm run wasm`); runtime local (`/wasm/`, CDN only if network fallback); config modelSource hf|local|file, runtimeSource cdn|local, modelBaseUrl, allowNetworkFallback (+ VITE_MODEL_BASE_URL, VITE_ALLOW_NETWORK_FALLBACK); planFrom per source (local: base + registry file, not cached, Hugging Face only as fallback when allowed; file: picked Blobs); openModel (file / local stream / cached hf; missing local → error naming the file; dev index.html treated as missing); worker File candidates + `resources` message; auto-load local when every file answers HEAD; Loader: Offline mode card (preset / back to online, expected files), Load from files (picker per model, name/size shown), Network self-check (page + worker Resource Timing, non-origin list); .gitignore public/wasm/
files: scripts/copy-wasm.mjs, package.json, .gitignore, .env.example, src/inference/{config,runtime,schemas,modelCache,inferenceClient,autoLoad}.ts, src/worker/inference.worker.ts, src/pages/Loader.tsx, tests/{offlineConfig,workerSchemas}.test.ts, README.md, Installation.md, specs/{Architecture,tasks}.md
api: worker loadModels accepts File/local candidates (planned); new `resources` message (self-check — not in plan, needed because worker fetches are not in the page's Resource Timing)
decide (user GO on the 3 defaults): preset on Loader only (Settings page in P9); local models streamed, not copied to browser storage; picked files session-only; public/config.json not changed (offline keys documented)
issue: none
verify (cloud): typecheck 0; tests 213/213; build copies 8 runtime files to dist/wasm (116 MB); Chromium + python -m http.server 8000 with every non-localhost request blocked, 16/16: preset → local/local/strict after reload; Load models → runtime from local wasm/ (4 GETs) and "Model file missing: embeddinggemma-2-740m.litertlm"; self-check 0 external; 0 blocked attempts (no huggingface.co/jsdelivr); fake files in dist/models → auto-load HEAD 200 → GET (engine rejects fake bytes, as expected); file picker reads picked files; Docket, Verdict, Case File, Hearing work offline
verify (user machine, http://localhost:8000 from dist, network off): Offline preset ON (local runtime, local models, strict); models loaded automatically from local folder (8.4 s / 13.0 s, E2B + EmbeddingGemma on webgpu); self-check 0 external (11 requests); Filing sample hash 2ecfaebb6a5f, Docket 8 open / 1 inferred, Verdict NO-GO, Hearing "Can we release Payments?" 6/6 ✅, Hearing log kept; file picker loaded both picked files (9.8 s), self-check 0 external
note: missing-file check (G8.2) verified in cloud only (Chromium + python http.server, network blocked: error names embeddinggemma-2-740m.litertlm, 0 attempts to huggingface.co); not re-run by user
next: P9 Ruling + polish


## P9 Ruling + polish — DONE 2026-12-02
did: ruling.ts (Markdown + self-contained HTML: header, verdict badge "Decided by rules…", criteria, metrics, Docket counts + top 30 open, narrative = latest added else page one, added answers with tags + low-quality note, footer; A4 print CSS with page numbers, .actions hidden in print); download.ts (downloadText, printHtml = hidden iframe + window.print, title = file name); Verdict Ruling card (Save as PDF, Export .html, Export .md, Items added + Remove); Settings page (7 thresholds + per-field Reset, runtime/model source, folder URL, network fallback, Offline preset, Save/Discard/Reset all, Reload now for source changes, Clear saved answers, Export release, links to Import + rules); config: loadConfigLayers, settingsLayerFor (only keys that differ, validated); accessibility: Skip to content, main focus target, brass focus-visible ring, per-page document.title, grey text raised to ink/70 (AA)
files: src/lib/{ruling,download}.ts, src/inference/config.ts, src/pages/{Verdict,Settings,Filing,Hearing,CaseFile}.tsx, src/components/{SourceChip,EvidenceAnswer}.tsx, src/spike/Spike.tsx, src/App.tsx, src/index.css, tests/{ruling,record}.test.ts, README.md, Installation.md, specs/{Architecture,plan,tasks}.md
api: none
decide (user-approved, option A): PDF in scope via browser print dialog (no library, no server); spec scope updated
decide: Settings stores only changed keys (files keep applying); keys not on the page kept on save; source changes need reload; Ruling Docket capped at 30 rows; download.ts not in plan
issue: none
verify (cloud): typecheck 0; tests 223/223; build ok; axe 0 violations on 7 pages (was color-contrast 4.33:1 on ink/60); keyboard 18/18 — all 7 pages Tab from Skip to content through every visible control with visible focus, skip link → main, Settings by keyboard (0.99 saved, persists after reload, Reset offered; weak > ok refused; Reset all → 0.92); Ruling .html + .md downloaded (shipgavel-ruling-northwind-pay-r5-2026-12-02), no external URLs, opens from file:// with every request blocked, print media hides button, PDF A4 2 pages (verdict, criteria, metrics, Docket); in-app Save as PDF → print called with verdict ⛔ NO-GO, iframe removed, title restored, 0 page errors; Record lookup 0.95 HIT at 0.92, MISS at 0.99 (unit); branding search 0 matches
add (user request): copyright "© 2026 Sudarshan Ramanujam. All rights reserved." — src/lib/copyright.ts; app footer on every page; Ruling .md/.html footer + PDF page footer; README end; package.json author
next: G9.2 manual on user machine (online + offline), then v1 done

## P10 UI polish — DONE 2026-12-03
did: shadcn/ui-style components in src/components/ui (Button with variants + disabledReason tooltip, Badge, Card/CardHeader, PageHeader, Alert, Stepper, Tooltip, FileDrop, DataTable, ConfirmDialog, Toaster) + src/lib/cn.ts; AppHeader (nav, release name, verdict pill from latest snapshot, models pill) replaces NavBar; theme: lighter parchment #FAF7F0, line #E7DFCF, muted #4B5563, Inter + Source Serif 4 bundled via @fontsource, 14 px base; Filing: stepper Upload → Validate → File, 3 FileDrop cards (name, size, Valid / n errors, Replace, Remove, template link), report table, import FileDrop + Replace dialog; Loader: WebGPU + Configuration side by side, Models table, FileDrop per model, Offline + Self-check cards; Docket: open cases table (filter + status select, Explain per row); Hearing: page actions, context strip, sticky question card, pill suggestions, icon buttons (Ask fresh, Add to Case File, Copy, Add to Ruling), Hearing log table, Clear dialog; Verdict: header card with badge, Ruling items table, rules tables, history table; Case File: one table with type filter, inline edit, Delete dialog; Settings: cards, Default/Reset per field, sticky save bar, Clear / Reset all dialogs; toasts for filed, imported, exported, saved, copied, models ready; header refresh via `shipgavel:data-changed` event (src/lib/events.ts)
files: src/components/ui/{button,badge,card,page-header,alert,stepper,tooltip,file-drop,data-table,confirm-dialog,toaster}.tsx, src/components/{AppHeader,EvidenceAnswer,SourceChip}.tsx (NavBar.tsx, PagePlaceholder.tsx removed), src/lib/{cn,events}.ts, src/theme/{tokens,ui}.ts, src/index.css, src/main.tsx, src/App.tsx, src/pages/{Loader,Filing,Hearing,Docket,Verdict,CaseFile,Settings}.tsx, tests/{ui,evidenceAnswer}.test.tsx, package.json, README.md, Installation.md, specs/{Architecture,plan,tasks}.md
api: none
deps (pinned): @radix-ui/react-alert-dialog 1.2.1, @radix-ui/react-tooltip 1.4.1, @radix-ui/react-slot 1.5.0, class-variance-authority 0.7.1, clsx 2.1.1, tailwind-merge 3.7.3, lucide-react 1.86.0, sonner 2.0.8, @tanstack/react-table 8.21.3 (v8 API, not v9), react-dropzone 20.2.1, @fontsource/inter 5.3.0, @fontsource/source-serif-4 5.3.1 — all React 18 compatible
decide (user-approved): option B, shadcn/ui, refined courtroom; design preview canvas approved
decide: hidden file inputs keep their ids (file-requirements/tests/defects, import-file, model-file-<id>); disabled-with-reason buttons use aria-disabled (stay focusable, tooltip + sr-only description outside the name); FileDrop keeps its own drag state (library flag stayed set after a drop); verdict pill only after the Verdict page has evaluated the current data; evidence test now expects SVG icons instead of emoji; no logic change
issue: none
verify (cloud): typecheck 0; tests 233/233 (10 new UI tests); build ok (fonts in dist/assets, no font CDN); axe 0 violations on 7 pages; keyboard 20/20 (every page Tab-reachable with visible focus, Settings by keyboard, Reset all dialog: focus inside, Escape keeps value, confirm resets; Ruling .md/.html/PDF); pickers 11/11 with every non-localhost request blocked: 4 Choose buttons visible on Filing, Enter on a focused Choose opens the picker, click opens it, drag-and-drop accepted, stepper and Valid states, Remove empties the card and the reason updates, both model pickers on Loader with name check, self-check 0 external, 0 blocked attempts, 0 page errors
verify (user, 2026-12-03): G10.3 passed on the user's machine — own release "Southern Swift R1" (25 requirements, 25 tests, 2 defects) picked into the 3 file cards (name, size, Valid · 0 errors, Replace/Remove), filed and indexed; Settings → Clear saved answers opened the confirm dialog (Cancel / Clear answers)
next: none — P10 closed

