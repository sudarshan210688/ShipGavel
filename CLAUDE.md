# CLAUDE.md — ShipGavel (SpecSangam driver)

## Project
ShipGavel is a browser-only release readiness assistant for QA teams. It answers "Are we ready to ship?" from a release's requirements, test results and defects, with a deterministic Go/No-Go verdict and evidence-tagged AI answers. No backend: all inference runs in the browser tab with LiteRT-LM.js on WebGPU, and it can run fully offline.

## Read order every session
1. CLAUDE.md  2. specs/progress.md
Then follow the Phase start ritual. Read specs/Architecture.md, specs/plan.md and specs/tasks.md only when the ritual or the current task needs them.
Use specs/progress.md as working memory. Don't re-read source already summarized there unless the task needs it.

## Phase start ritual (mandatory before every phase)
On session start, after /clear, or after APPROVE:
1. Read CLAUDE.md and specs/progress.md only.
2. Print a 5-line caveman summary:
   done: <phases completed>
   last-decide: <last key decision>
   issue: <open issues or none>
   next: P<N> <name>
   need: <files/sections to read for P<N>>
3. Wait for "GO" before reading specs/tasks.md or any source file.
4. On GO: read only the PHASE <N> section of specs/tasks.md, then implement.
If specs/progress.md shows P<N> IN-PROGRESS: resume from the first unticked task in specs/tasks.md for P<N>; do not redo ticked tasks.

## Hard rules
- Spec-first: no code until specs/Architecture.md and specs/plan.md are approved.
- One phase at a time, in plan order.
- Approval gate: at the end of each phase STOP and print:
  "PHASE <N> COMPLETE. Reply APPROVE to start PHASE <N+1>: <name>."
  Do not start the next phase without the word APPROVE.
- Never edit specs/Architecture.md, specs/plan.md or specs/tasks.md without explicit approval (ticking task boxes is allowed).
- YAGNI: build only what the current task in specs/tasks.md names. No backend, no server code, no database server, no login. Storage is IndexedDB only.
- Engine: all LiteRT-LM.js (`@litert-lm/core`) calls go through `src/inference/inferenceClient.ts`; engines are created only in `src/worker/inference.worker.ts`, never inside React render.
- The LLM never decides the verdict. Verdict = deterministic rules in `src/lib/rules.ts`.
- Validate every boundary with Zod: CSV rows, `public/config.json`, `.env` values, Worker messages, imported JSON, LLM output that is parsed.
- No secrets in this project. `.env` holds only non-secret `VITE_*` config (bundled publicly). Never add API keys. Never read `.env`; use `.env.example`.
- Branding: independent product. No employer or organisation names, logos, colours or data anywhere (code, samples, docs, UI).
- Offline means offline: when strict offline is on, never fall back to the network silently.
- Within a phase, work without asking for confirmation on routine steps (file edits, install, build, test, dev server). Ask only at the approval gate or when blocked.

## Tech stack
- No backend. Static React SPA: Vite + React 18 + TypeScript (strict)
- Engine: `@litert-lm/core` (pinned) — Gemma 4 E2B/E4B + EmbeddingGemma 2, WebGPU, CPU fallback
- Orchestration: `@langchain/core` (prompts, `ChatLiteRT`, `LiteRTEmbeddings`) and `@langchain/langgraph` (Hearing pipeline)
- Concurrency: module Web Worker
- Storage: IndexedDB via `idb-keyval`
- CSV: `papaparse`; validation: Zod
- Styling: Tailwind CSS, Courtroom theme tokens
- Model IDs and sources from config layers (Settings > `public/config.json` > `.env` > defaults), never hardcoded in features
- Unit tests: Vitest for pure logic (csv, metrics, rules, docket, similarity, record guards, clerk scoring, evidence rules, config)
- Manual checks: browser checks listed per phase (no API collection: there is no HTTP API)

## Scope lock
- In: Model Loader + fallback + config layers, Filing (3 CSVs), Export/Import, Verdict, Docket, Hearing agent (Question, chat memory, Record, Clerk, Retrieve, Generate, Evidence, display + save), Case File, Ruling export, Settings, Offline mode
- Out: login/users, backend APIs, Ollama/cloud providers, Jira/TestRail/CI integrations, image/audio input, multi-bench questions, learning from Clerk overrides, executing tests

## Project layout
```
ShipGavel/
  CLAUDE.md  README.md  Installation.md  .env.example
  specs/  Architecture.md  plan.md  tasks.md  progress.md
  public/  config.json  samples/  wasm/  models/
  src/  worker/  inference/  graph/  lib/  components/  pages/  theme/
  tests/
```

## End-of-phase checklist (all required before the gate)
- [ ] specs/tasks.md items for this phase ticked
- [ ] `npm run typecheck` clean; `npm test` green for this phase's code
- [ ] specs/progress.md updated (caveman)
- [ ] README.md updated (features, screens)
- [ ] Installation.md updated (setup, config keys, run commands, offline steps when relevant)
- [ ] Manual browser checks run; results noted in specs/progress.md

## Context hygiene
- Between phases the user runs /clear, then sends: "APPROVE. Run the phase start ritual for PHASE <N>."
- If context fills mid-phase: append partial progress to specs/progress.md marked IN-PROGRESS before the user clears.

## progress.md format (caveman: terse, no prose)
```
## P<N> <name> — DONE | IN-PROGRESS <YYYY-MM-DD>
did: <comma list>
files: <paths>
api: none
decide: <key decisions>
issue: <open issues or none>
next: P<N+1> <name>
```
