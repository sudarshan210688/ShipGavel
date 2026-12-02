# ShipGavel

**Evidence in. Verdict out.**

ShipGavel is a browser-only release readiness assistant for QA teams. It answers *"Are we ready to ship?"* from a release's requirements, test results and defects:

- a **deterministic Go/No-Go verdict** decided by rules, never by the AI
- **evidence-tagged AI answers**, where every sentence shows whether the release data backs it
- **no backend**: the AI models run inside the browser tab with LiteRT-LM.js on WebGPU, and the app can run fully offline

> Status: **v1 complete (P0–P9) + P10 UI polish.** Ruling export (.md, .html, PDF), Settings, accessibility, offline mode and the refreshed interface are done. See `specs/` for the full specification and phase plan.

## Pages

| Page | What it does |
|---|---|
| Loader | Checks WebGPU, loads the in-browser models with fallback, offline preset, file picker, network self-check |
| Filing | Import a release from requirements, tests and defects CSVs; export / import a release |
| Hearing | Ask questions about the release; evidence-tagged answers; Hearing log |
| Docket | Requirements that are uncovered or at risk |
| Verdict | GO / CONDITIONAL GO / NO-GO with the criteria behind it; rules editor; narrative; **Ruling export** |
| Case File | Decisions, flaky modules and notes remembered for the release |
| Settings | Thresholds, model and runtime sources, offline preset, saved answers, backup |

## Loader

- **WebGPU check** with fix steps when it is missing.
- **Configuration** from Settings page > `public/config.json` > `.env` > defaults, validated before anything downloads (unknown model IDs are rejected).
- **Model loading** in a Web Worker: the embedding model first, then the language model through the fallback chain (model × backend). Each failed attempt is listed with its reason.
- **Model storage:** the first load downloads each model file into browser storage (Cache Storage); later loads read it from there.
- **Dev checks** (dev server only): embed a text (vector length and norm) and stream a generation with Stop.

## Filing

- **Upload three CSVs** (requirements, test results, defects) and a release name, or click **Load sample release (Northwind Pay R5)**.
- **Validate** runs without the models: missing columns, bad values and duplicate IDs are **errors** (filing is blocked); IDs that point to rows that do not exist are **warnings**. Each issue shows file, row and column.
- **File release** validates, then indexes every row with the embedding model (progress shown) and stores everything in the browser (IndexedDB). Filing again under the same name replaces the rows and keeps your own Case File entries.
- **Flaky modules**: tests marked `flaky = Y` create one Case File entry per module automatically.
- **Current release** card: counts, indexed state, embedding model and data hash. If the embedding model changes, **Re-index required** is shown with a Re-index button.
- **Export release (.json)** downloads the rows, vectors and Case File; **Import a release** restores it (validated, and rejected if the data was edited or damaged).

### CSV templates

Headers are case-insensitive; extra columns are ignored. Sample files are in `public/samples/` (also linked as **Download … template** under each file card on the Filing page).

| File | Required columns | Optional columns | Allowed values |
|---|---|---|---|
| `requirements.csv` | `req_id`, `module`, `title`, `priority` | `description` | priority: `P1` `P2` `P3` |
| `tests.csv` | `test_id`, `module`, `title`, `type`, `status` | `req_ids`, `last_run`, `flaky` | type: `manual` `auto`; status: `Pass` `Fail` `Blocked` `Not Run`; last_run: `YYYY-MM-DD`; flaky: `Y` `N` |
| `defects.csv` | `bug_id`, `module`, `title`, `severity`, `status` | `req_ids`, `test_ids` | severity: `Blocker` `Critical` `Major` `Minor`; status: `Open` `Fixed` `Closed` `Deferred` |

`req_ids` and `test_ids` hold one or more IDs separated by `;` (for example `REQ-101;REQ-102`).

## Hearing

Ask a question about the filed release (models loaded). A LangGraph pipeline runs in the browser:

`questionInput → recordCheck → clerk → retrieve → generate → evidenceCheck → saveAndShow` (a Record hit goes straight to saveAndShow; a weak answer is regenerated once)

- **questionInput:** checks models, release and index; trims the question (max 500 characters); picks out `REQ-`, `TC-`, `BUG-` IDs; embeds the question once.
- **clerk:** compares the question with 6–8 example questions per bench (+0.05 for a matching keyword or ID type). Best score below **0.55**, or less than **0.03** ahead of the second → **General**. Both values are configurable (see Installation.md).
- **retrieve:** the 5 most similar rows of the bench's kinds, plus every row named in the question, every open Blocker/Critical defect and every uncovered requirement (up to 10; the metrics count them, so the model sees which rows they are). Release metrics are passed word for word **with the IDs behind each count** (e.g. `Uncovered requirements: 5.0% (1 of 20): REQ-104`). If the prompt is too long for the model, the lowest-ranked rows are left out first (never metrics, named rows or ⚑ rows).
- **generate:** a bench prompt streams the answer. It cites row IDs (or METRICS), uses only the given rows and never says GO or NO-GO — the Verdict page decides.

| Bench | Answers about | Rows it looks at |
|---|---|---|
| Coverage | which requirements are tested, gaps | requirements, tests |
| Defects | defect status, severity, impact | defects, tests |
| Risk | what is failing, open or untested | all |
| Automation | automated/manual, failing, blocked, not run, flaky tests | tests |
| General | greetings, overviews, unclear questions | all |

The page shows **Bench: Risk (0.82)** with all five scores, a **Use bench** dropdown to re-run the same question on another bench, and the source IDs (★ named in the question, ⚑ open Blocker/Critical defect or uncovered requirement, dark = cited). **Stop** ends the answer. Suggestion chips give example questions.

## Offline mode

ShipGavel can run with no network at all, from a local folder or a pendrive.

- **Offline preset** (Loader page, one click): local runtime (`wasm/` next to the app, copied from the pinned LiteRT-LM package at build time) + local models (`models/` next to the app) + strict offline. The page reloads to apply it; **Back to online sources** undoes it.
- **Strict offline:** a missing model file stops with an error naming the file. Nothing is downloaded (no Hugging Face, no CDN). Set `VITE_ALLOW_NETWORK_FALLBACK=true` to allow a download instead.
- **Load from files on this computer** (Loader): drop or choose the `.litertlm` files from any folder (one card per model). They are read directly, not copied into browser storage, so pick them again after a reload.
- Local models are read from the folder each time (not copied into browser storage); when all files are there, they load automatically when the app opens.
- Keep the model files in `public/models/` (git-ignored). Every `npm run build` empties `dist/` and copies them into `dist/models/` again, so rebuild after code changes without re-copying models.
- **Network self-check** (Loader): lists every request the page and the AI worker made to anywhere other than this machine. An offline run shows **0 external requests**.

Setup steps, sizes and the pendrive layout are in [Installation.md](Installation.md#offline-mode-local-folder-or-pendrive).

## Evidence

Every sentence of an answer is checked against the release data and tagged:

| Tag | Meaning |
|---|---|
| ✅ Supported | close to an evidence row, a METRICS line or a recalled Case File entry (similarity ≥ 0.75) |
| ⚠ Weak support | similarity 0.60–0.75 |
| ❌ No evidence on record | struck through; similarity below 0.60, **or** a rule failed |
| · Not a claim | questions, "No evidence on record", short sentences without IDs or numbers |

Rules that make a sentence ❌ regardless of similarity:
- **Number rule:** a number that appears nowhere in the rows, metrics, Case File or question (e.g. "98%" when the pass rate is 86.5%).
- **ID rule:** a row ID that is not in this release or was not given to the model.
- **Row-fact rule:** an ID stated with a severity, status, priority or "flaky" that its row contradicts (e.g. "BUG-73 is Critical" when BUG-73 is Major; "BUG-71 is open" when it is Fixed). Negations ("not fixed") are understood.

If more than a third of the sentences are ❌, the answer is regenerated **once** with a strict prompt (**↻ Refined once**). If it is still weak, a banner warns you and the answer is **not saved to the Record**. Hover or Tab to a source chip to see the row. Every answer is kept in the **Hearing log** (newest first, kept after reload, included in Export). **Copy** copies question, answer and sources; **+ Add to Ruling** keeps an answer for the [Ruling](#ruling) report.

The **Verdict** page can write an AI **narrative** that explains the rule-decided verdict from the criteria, metrics and top risks; it cannot change the verdict, and its sentences get the same tags. The ✅/⚠ thresholds are configurable (see Installation.md).

## Memory

**Record (saved answers).** Every answer that passes the Evidence check is saved for the release. A new question reuses a saved answer (**From record** badge, instant) only when it is very similar (≥ 0.92) **and** names the same IDs, the same priorities/severities/modules and the same status words — so "Is BUG-77 blocking?" never reuses "Is BUG-78 blocking?". Saved answers stop being used when the release data, the Case File, the embedding model or the inference threshold change (Risk answers also when the Verdict rules change). **Ask fresh** answers again and replaces the saved one; **Clear saved answers** empties the Record. Up to 500 per release (least recently used dropped). A miss shows the closest saved question and its score.

**Case File.** Decisions, flaky modules and notes for the release (page **Case File**: one table with a type filter; add, edit, delete with a confirm dialog). **Add to Case File** on any answer opens an editor pre-filled with the answer. Answers recall up to 3 relevant entries (similarity ≥ 0.50) of the types their bench uses (Coverage → notes, Defects → decisions, Risk → decisions + flaky, Automation → flaky, General → all) and cite them as CASE FILE. Every change re-embeds the entry and makes saved answers fresh again.

**Follow-ups.** The last 3 turns are kept (LangGraph memory thread, per release and browser tab). A short or referring question ("What about Refunds?", "Is it fixed?") is rewritten once by the model into a standalone question, shown as ↪ **Interpreted as…**, and earlier turns are given to the model only to understand the question. F5 starts a new conversation; the Record and Case File stay.

**Models load automatically** when the app opens and every configured model file is already in browser storage (the Loader shows "loaded automatically"). If any file is missing, nothing downloads until you click **Load models**.

The Record and Case File thresholds are configurable (see Installation.md).

## Docket

The Docket lists the requirements that need attention. Coverage and risk are decided by rules; the AI only explains.

| Rule (in order) | Result |
|---|---|
| A test lists the requirement in `req_ids` | covered (link) |
| No link, but an **unlinked** test (empty `req_ids`) is similar enough (similarity ≥ 0.75 by default) | covered, labelled **Inferred** |
| No link and no similar unlinked test | **UNCOVERED** |
| Every covering test is Fail, Blocked or Not Run | **AT RISK** |
| An Open defect lists the requirement in `req_ids` | **AT RISK (defect)** |

- Sorted P1 first, then UNCOVERED, then AT RISK. Each case shows its reasons; uncovered cases show the closest unlinked test and its score.
- Tests already linked to another requirement are never used for inference (explicit links win).
- Similarity compares **titles and descriptions only** (no IDs or tags, which make unrelated rows look alike). These vectors are made at Filing, so the Docket works **without loading the models**.
- The threshold is configurable: `inferredThreshold` in `public/config.json` or `VITE_INFERRED_THRESHOLD` in `.env` (see Installation.md). Releases indexed before this change show **Re-index required** on Filing.
- **Explain** (needs the models) streams why the case matters and 2–3 suggested tests citing the requirement ID. **Explain all** runs through every open case; **Stop** ends the current one.
- The summary shows `uncovered %` (uncovered ÷ all requirements), which the Verdict uses in P4.

## Verdict

The verdict is decided by rules from the release data. The AI is not involved.

**Metrics**
- `pass_rate` = Pass ÷ executed tests (executed = not "Not Run"); 0% with a note when nothing was executed
- `execution_rate` = executed ÷ all tests
- `open_blockers`, `open_criticals` = Open defects with severity Blocker / Critical
- `uncovered_pct` = uncovered requirements ÷ all requirements, from the Docket (inferred coverage counts as covered)

**Default rules**

| Verdict | When |
|---|---|
| ⛔ **NO-GO** | any of: open Blocker defects > 0 · open Critical defects > 0 · pass rate < 85% |
| ✅ **GO** | no NO-GO rule triggered, and all of: pass rate ≥ 95% · uncovered ≤ 5% (at least one GO rule must be on) |
| ⚠ **CONDITIONAL GO** | otherwise |

- The page shows the verdict, each criterion with its actual value (✅ / ❌, — when turned off) and all metrics.
- **Rules editor:** turn rules on or off, change the condition and value, then **Save rules**. **Reset to default** restores the table above. Rules are stored in the browser and apply to every release.
- **History:** a new entry is added whenever the release data, the rules or the inference threshold change (reopening the page adds nothing). History is per release and included in Export.
- Sample release: pass rate 86.5%, 1 open Critical (BUG-77), uncovered 5.0% → **NO-GO**.

## Ruling

The Ruling is the release report. On the **Verdict** page, card **Ruling**:

- **Save as PDF** opens the browser's print dialog with an A4 layout (page numbers, buttons hidden). Choose **Save as PDF** as the printer. No PDF library and no server: the browser makes the PDF.
- **Export .html** downloads one self-contained page (styles inside, no links to the internet). It opens offline, and its own **Save as PDF** button prints it the same way.
- **Export .md** downloads Markdown for wikis, tickets and pull requests.

Contents: release name, date and data hash · verdict with "Decided by rules from the release data, not by AI." · criteria with actual values · metrics · Docket (counts + up to 30 open cases with reasons) · the narrative (the latest one added, else the one on the page) · answers added with **+ Add to Ruling**, each sentence with its evidence tag and low-quality warning. The **Ruling items** table lists what is included; **Remove** takes an item out. Files are named `shipgavel-ruling-<release>-<date>`.

## Settings

Changes are stored in this browser and win over `public/config.json` and `.env`. Only values you change are stored; everything else keeps following the files.

- **Thresholds:** Docket inference, Hearing Clerk (minimum score, margin), Record reuse, Case File recall, Evidence ✅ / ⚠. Each changed value has **Reset**. **Save** checks the values first (for example ⚠ may not be higher than ✅).
- **Models and runtime:** runtime source (CDN or local `wasm/`), model source (Hugging Face, local `models/` folder, or picked files), local folder URL, network fallback, and the **Offline preset** button. Source changes apply after **Reload now**.
- **Discard changes** · **Reset all to .env / config.json**.
- **Release data:** **Clear saved answers** (Record), **Export release (.json)**, a link to Import on Filing and a link to the Verdict rules editor.

## Accessibility

- Every page works with the keyboard alone: **Skip to content** is the first Tab stop, every control is reachable in reading order and shows a brass focus ring.
- Every status has an icon **and** text (✅ Supported, ⛔ NO-GO, ❌ UNCOVERED …), never colour alone.
- Each page sets its own browser title (`Verdict · ShipGavel`), and text meets WCAG AA contrast (axe: 0 violations on all 7 pages).

## End-to-end check (manual)

**Online** (`npm run dev`, Chrome or Edge with WebGPU):
1. **Loader** → **Load models**. Wait for EmbeddingGemma 2 and Gemma 4 E2B to show *ready*.
2. **Filing** → **Load sample release (Northwind Pay R5)** → **File release**. Indexing finishes; counts 20 / 40 / 10.
3. **Docket** → 8 open cases; REQ-104 **UNCOVERED**; 1 covered by inference.
4. **Verdict** → **⛔ NO-GO** (open Critical BUG-77, pass rate 86.5%). Click **Write narrative** → sentences tagged ✅ → **+ Add to Ruling**.
5. **Hearing** → ask *Can we release Payments?* → answer with ✅ tags and source chips → **+ Add to Ruling**. Ask it again → **From record**.
6. **Case File** → add a Decision → back on Hearing the same question answers fresh (Case File changed).
7. **Verdict** → **Ruling** card shows 2 items → **Export .md**, **Export .html**, **Save as PDF**. Open the .html with the network off; the PDF has the verdict, tables and the 2 items.
8. **Settings** → Record threshold **0.99** → **Save**. On Hearing, ask a reworded question (*Is Payments ready to ship?*) → fresh answer, closest saved question shown with its score. **Reset all** afterwards.

**Offline** (models in `public/models/`, then `npm run build` — the build copies them into `dist/models/`; see Installation.md):
1. Network off. `cd dist && python -m http.server 8000` → open `http://localhost:8000`.
2. **Loader** → **Offline preset** (or Settings → Offline preset → Save → Reload now). Models load automatically from `models/`.
3. Repeat steps 2–7 above. **Loader** → **Run self-check** → **0 external requests**.

## Models

| ID | Model | File | Size |
|---|---|---|---|
| `gemma-4-E2B` | Gemma 4 E2B | `gemma-4-E2B-it-web.litertlm` | 2.01 GB |
| `gemma-4-E4B` | Gemma 4 E4B | `gemma-4-E4B-it-web.litertlm` | 2.97 GB |
| `embeddinggemma-2-740m` | EmbeddingGemma 2 (740M) | `embeddinggemma-2-740m.litertlm` | 485 MB |

All from the `litert-community` repos on Hugging Face, loaded with LiteRT-LM.js `@litert-lm/core` 0.20.0. The shipped `config.json` loads Gemma 4 E2B; E4B is optional.

### Where the models live

| Source | Where the bytes come from | Copy in Cache Storage? | After F5 |
|---|---|---|---|
| Hugging Face (online, default) | Downloaded once from huggingface.co | Yes — `shipgavel-models-v1` | Read from Cache Storage, no download |
| Local folder (offline) | `models/` next to the app, served by the local server | No | Read from the folder again |
| Picked files (Loader) | The files you drop or choose | No | Pick the files again |

How a model reaches the GPU: disk or Hugging Face → local server or download → AI worker → LiteRT-LM engine (WASM) → WebGPU → GPU memory. The engine unpacks the file and copies the weights into GPU memory once; every answer then runs on the GPU and the file is not read again until the next load. Load speed depends on the source (SSD or Cache Storage fast, USB 2 pendrive slow); answer speed is the same in every mode (Loader shows **Backend: webgpu**).

To see the cached models (online): **F12 → Application → Cache storage → `shipgavel-models-v1`** — one entry per model with its size (EmbeddingGemma 2: 484,622,336 bytes; Gemma 4 E2B: 2,008,432,640 bytes). Right-click → Delete removes one; the next **Load models** downloads it again. With a local folder or picked files this cache stays empty (unless **Network fallback** is on and a local file is missing). Each address and port has its own cache.

## Interface

- **App bar** on every page: navigation, the current release, its verdict pill (from the Verdict page) and the models pill (Ready / Not loaded / Loading / Failed — click to open the Loader).
- **File pickers** (Filing: three CSVs and the release import; Loader: the model files) are drop zones with a **Choose file** button. Drop a file, click the button, or Tab to it and press Enter. A picked file shows its name, size and result (Valid / errors) with **Replace** and **Remove**.
- **Filing** shows the steps Upload → Validate → File; the validation report is a table (Level, File, Row, Column, Issue) with a filter.
- **Tables** (Docket open cases, Hearing log, Case File, Ruling items, Verdict history, Loader models) sort by clicking a column header and filter with the search box.
- **Confirm dialogs** for actions that remove data (Clear saved answers, Delete entry, Replace release, Reset all). Escape cancels.
- **Pop-up messages** (bottom right) confirm filing, import, export, saves and copies. Problems that need action stay on the page.
- A disabled button tells you why when you hover or Tab to it (for example "Load the models first").
- Fonts (Inter, Source Serif 4) are bundled with the app, so offline mode needs no font server.

## Tech

React 18 · TypeScript (strict) · Vite · Tailwind CSS (Courtroom theme) · shadcn/ui-style components (Radix UI, class-variance-authority, tailwind-merge) · lucide-react icons · sonner · TanStack Table · react-dropzone · @fontsource (Inter, Source Serif 4) · Zod · LiteRT-LM.js · IndexedDB (idb-keyval) · Papa Parse · Vitest.
LangChain core (`ChatLiteRT` and `LiteRTEmbeddings` adapters, prompt templates) · LangGraph (`@langchain/langgraph/web`, Hearing pipeline).

## Project docs

- `specs/Architecture.md` — what is built and why
- `specs/plan.md` — phases, scope and acceptance criteria
- `specs/tasks.md` — task checklist per phase
- `specs/progress.md` — progress log
- `Installation.md` — setup, configuration and run commands

---

© 2026 Sudarshan Ramanujam. All rights reserved.
