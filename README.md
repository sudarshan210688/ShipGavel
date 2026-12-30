# ShipGavel

![ShipGavel](./ShipGavel-banner.png)

**Would you ship a release with 86.5% of executed tests passing?** In the Northwind Pay R5 sample, a single open critical defect blocks the release. ShipGavel shows which rule failed and which record triggered it.

![TypeScript](https://img.shields.io/badge/TypeScript-26282B?style=flat-square&logo=typescript)
![React](https://img.shields.io/badge/React-26282B?style=flat-square&logo=react)
![WebGPU](https://img.shields.io/badge/WebGPU-934A25?style=flat-square)
![LangGraph](https://img.shields.io/badge/LangGraph-26282B?style=flat-square)

[Installation](./Installation.md) · [User manual (PDF)](./ShipGavel-User-Manual.pdf) · [Architecture](./specs/Architecture.md) · [Release rules](#release-rules)

ShipGavel helps QA leads decide whether a release meets their criteria. It runs in the browser. The rules calculate the verdict, and local AI helps you examine the supporting records. You decide whether to ship.

## Run locally

Use Node.js 22.12 or newer and Chrome or Edge with WebGPU hardware acceleration. Allow about 2.5 GB for the default models, or about 5.5 GB if you also load Gemma 4 E4B.

```sh
git clone https://github.com/sudarshan210688/ShipGavel.git
cd ShipGavel
npm install
npm run dev
```

Open the address printed by Vite, usually [localhost:5173](http://localhost:5173). In **Loader**, select **Load models**. Wait for EmbeddingGemma 2 and Gemma 4 E2B to show ready. The first load downloads model files from Hugging Face. Use the same browser profile, host and port to reuse cached files.

## Try the sample release

| Where | What to do | What to check |
| --- | --- | --- |
| Filing | Select **Load sample release**, then **File release**. | Northwind Pay R5 has 20 requirements, 40 tests and 10 defects. |
| Docket | Open the uncovered requirements. | Find `REQ-104` among the eight open cases. |
| Verdict | Review the default criteria. | **NO-GO**. The pass rate is 86.5% and 5% of requirements are uncovered. The open critical defect `BUG-77` blocks release. |
| Hearing | Ask “Can we release Payments?” | Compare the answer's evidence tags and source records with the verdict. |
| Ruling | Add a reviewed answer and export the report. | Open the Markdown, HTML or PDF output and check that it includes the supporting evidence. |

For your own release, import the requirements, test results and defects as three CSV files in **Filing**. Resolve duplicate IDs and missing columns. Investigate warnings about references to missing records before relying on coverage figures.

## Release rules

ShipGavel evaluates these defaults in order. The pass rate excludes tests marked **Not Run**. When no tests ran, the app reports 0% with a note.

| Verdict | Default conditions |
| --- | --- |
| **NO-GO** | Any open blocker, any open critical defect, or a pass rate below 85%. |
| **GO** | No blocking condition, a pass rate of at least 95% and uncovered requirements at or below 5%. |
| **CONDITIONAL GO** | All remaining cases. |

**Why the distinction matters** — If only the critical defect were closed and the other sample metrics stayed the same, the verdict would become **CONDITIONAL GO**. The 86.5% pass rate would still fall short of 95%.

Rule changes persist in this browser and apply across releases. Restore the defaults before reproducing the sample.

## How it works

```mermaid
flowchart TD
    A[Three CSV files or sample] --> B[Validate and link records]
    B --> C[Calculate release metrics]
    C --> D[Apply configured rules]
    D --> E[Verdict and failed criteria]
    B --> F[Retrieve evidence in the browser]
    F --> G[Local model and evidence checks]
    G --> H[Reviewer selects explanations]
    E --> I[Export ruling]
    H --> I
```

The AI explanation has no path back to the rule engine. Check source records before including generated text in a release decision. A missing test link can reflect incomplete input data.

## Offline use and verification

For offline use, follow the [local model instructions](./Installation.md#offline-mode-local-folder-or-pendrive). Keep the files in `public/models/` and rebuild after adding them. The build replaces `dist/`. Serve the result over localhost or HTTPS so WebGPU can run.

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

For deeper implementation notes, see the [phase plan](./specs/plan.md), [progress log](./specs/progress.md) and [full technical reference at revision 3cd4002](https://github.com/sudarshan210688/ShipGavel/blob/3cd4002c85d820ecda09d04286b2cf78b5d19458/README.md).

## Project status and rights

The v1 workflow includes release import, rule editing, evidence review and report export. See [GitHub Releases](https://github.com/sudarshan210688/ShipGavel/releases) for published versions.

© 2026 [Sudarshan Ramanujam](https://github.com/sudarshan210688). All rights reserved.
