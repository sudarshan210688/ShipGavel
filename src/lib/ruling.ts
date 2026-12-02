/**
 * Ruling (Architecture §6.7, F19): the release report as Markdown and as one self-contained
 * HTML page (inline styles, no external URLs) with an A4 print layout for "Save as PDF".
 * The verdict comes from the rules; AI text (narrative, answers) is shown with its evidence tags.
 */
import type { Docket } from './docket';
import { TAG_UI, type SentenceCheck } from './evidence';
import type { RulingItem } from './hearingLog';
import type { Metrics } from './metrics';
import { formatMetric, type Evaluation, type Verdict } from './rules';
import type { ReleaseRecord } from './schemas';
import { COPYRIGHT } from './copyright';

export interface RulingInput {
  release: Pick<ReleaseRecord, 'id' | 'name' | 'dataHash' | 'counts'>;
  generatedAt: Date;
  evaluation: Evaluation;
  metrics: Metrics;
  docket: Docket;
  /** The narrative written on the Verdict page this session, if any (used when none is in the items). */
  narrative?: { text: string; sentences: SentenceCheck[] };
  items: RulingItem[];
}

export const RULING_DOCKET_LIMIT = 30;
export const VERDICT_ICON: Record<Verdict, string> = { GO: '✅', 'CONDITIONAL GO': '⚠', 'NO-GO': '⛔' };

const date = (d: Date) => d.toISOString().slice(0, 10);
const when = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

export function rulingFileName(release: Pick<ReleaseRecord, 'id'>, ext: 'md' | 'html', d = new Date()): string {
  return `shipgavel-ruling-${release.id}-${date(d)}.${ext}`;
}

/** The narrative to show: the latest one added to the Ruling, else the one on the page. */
export function rulingNarrative(input: RulingInput): { text: string; sentences: SentenceCheck[] } | undefined {
  const added = [...input.items].reverse().find((i) => i.kind === 'narrative');
  return added ? { text: added.answer, sentences: added.sentences } : input.narrative;
}

function criteriaRows(e: Evaluation) {
  return e.criteria.map((c) => ({
    group: c.group === 'noGo' ? 'NO-GO if' : 'GO needs',
    rule: c.text,
    actual: formatMetric(c.rule.metric, c.actual),
    state: c.met === undefined ? '— off' : c.group === 'noGo' ? (c.met ? '✅ not triggered' : '❌ triggered') : c.met ? '✅ met' : '❌ not met',
  }));
}

function metricRows(m: Metrics): [string, string][] {
  return [
    ['Pass rate', `${m.pass_rate.toFixed(1)}% (${m.passed} of ${m.executed} executed)`],
    ['Execution rate', `${m.execution_rate.toFixed(1)}% (${m.executed} of ${m.totalTests} tests)`],
    ['Failed / blocked / not run', `${m.failed} / ${m.blocked} / ${m.notRun}`],
    ['Open Blocker / Critical defects', `${m.open_blockers} / ${m.open_criticals}`],
    ['Open defects (all severities)', String(m.openDefects)],
    ['Uncovered requirements', `${m.uncovered_pct.toFixed(1)}% (${m.uncovered} of ${m.totalRequirements})`],
  ];
}

const sentenceLine = (s: SentenceCheck) => `${TAG_UI[s.tag].icon} ${TAG_UI[s.tag].text}: ${s.text}${s.detail ? ` (${s.detail})` : ''}`;

/* ---------------- Markdown ---------------- */

export function rulingMarkdown(input: RulingInput): string {
  const { release, evaluation: e, metrics: m, docket: d } = input;
  const out: string[] = [];
  out.push(`# Ruling: ${release.name}`, '');
  out.push(`**Verdict: ${VERDICT_ICON[e.verdict]} ${e.verdict}** — decided by rules, not by AI.`, '');
  out.push(`Generated ${when(input.generatedAt)} · data hash \`${release.dataHash.slice(0, 12)}\` · ${release.counts.requirements} requirements, ${release.counts.tests} tests, ${release.counts.defects} defects`, '');
  out.push('## Criteria', '', '| | Rule | Actual | State |', '|---|---|---|---|');
  for (const r of criteriaRows(e)) out.push(`| ${r.group} | ${r.rule} | ${r.actual} | ${r.state} |`);
  if (e.notes.length) out.push('', ...e.notes.map((n) => `> ⚠ ${n}`));
  out.push('', '## Metrics', '', '| Metric | Value |', '|---|---|', ...metricRows(m).map(([k, v]) => `| ${k} | ${v} |`));
  if (m.notes.length) out.push('', ...m.notes.map((n) => `> ⚠ ${n}`));
  out.push('', '## Docket', '', `${d.counts.uncovered} uncovered, ${d.counts.atRisk} at risk, ${d.counts.inferred} covered by inference (threshold ${d.threshold.toFixed(2)}).`, '');
  if (d.open.length) {
    out.push('| Requirement | Priority | Status | Reasons |', '|---|---|---|---|');
    for (const c of d.open.slice(0, RULING_DOCKET_LIMIT)) out.push(`| ${c.req.req_id} ${c.req.title.replace(/\|/g, '/')} | ${c.req.priority} | ${c.status === 'UNCOVERED' ? '❌' : '⚠'} ${c.status} | ${c.reasons.join(' ').replace(/\|/g, '/')} |`);
    if (d.open.length > RULING_DOCKET_LIMIT) out.push('', `…and ${d.open.length - RULING_DOCKET_LIMIT} more open cases (see the Docket page).`);
  } else out.push('✅ No uncovered or at-risk requirements.');
  const narrative = rulingNarrative(input);
  if (narrative) {
    out.push('', '## Narrative (AI, evidence-checked)', '');
    out.push(...(narrative.sentences.length ? narrative.sentences.map((s) => `- ${sentenceLine(s)}`) : [narrative.text]));
  }
  const answers = input.items.filter((i) => i.kind === 'answer');
  if (answers.length) {
    out.push('', '## Hearing answers (AI, evidence-checked)');
    for (const a of answers) {
      out.push('', `### ${a.question ?? 'Answer'}`, '');
      if (a.quality === 'low') out.push('> ⚠ More than a third of this answer is not backed by the release data.', '');
      out.push(...(a.sentences.length ? a.sentences.map((s) => `- ${sentenceLine(s)}`) : [a.answer]));
      if (a.sources.length) out.push('', `Sources: ${a.sources.join(', ')}`);
    }
  }
  out.push('', '---', '', 'Generated in the browser by ShipGavel. Tags: ✅ supported · ⚠ weak support · ❌ no evidence on record · · not a claim.', '', COPYRIGHT, '');
  return out.join('\n');
}

/* ---------------- HTML (self-contained, print-ready) ---------------- */

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const VERDICT_COLOR: Record<Verdict, string> = { GO: '#2E7D4F', 'CONDITIONAL GO': '#8A5A12', 'NO-GO': '#B3261E' };
const TAG_COLOR: Record<SentenceCheck['tag'], string> = { supported: '#2E7D4F', weak: '#8A5A12', unsupported: '#B3261E', neutral: '#6b6b6b' };

function sentencesHtml(list: SentenceCheck[], fallback: string): string {
  if (!list.length) return `<p>${escapeHtml(fallback)}</p>`;
  return `<ul class="tags">${list
    .map(
      (s) =>
        `<li><span class="tag" style="color:${TAG_COLOR[s.tag]}">${TAG_UI[s.tag].icon} ${TAG_UI[s.tag].text}</span> <span class="${s.tag === 'unsupported' ? 'struck' : ''}">${escapeHtml(s.text)}</span>${s.detail ? ` <span class="why">(${escapeHtml(s.detail)})</span>` : ''}</li>`,
    )
    .join('')}</ul>`;
}

export const RULING_CSS = `
:root{--navy:#1F2A44;--brass:#B08D57;--brass-light:#D9C29A;--parchment:#F6F1E7;--ink:#1E1E1E}
*{box-sizing:border-box}
body{margin:0;background:var(--parchment);color:var(--ink);font:14px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
main{max-width:860px;margin:0 auto;padding:32px 24px}
h1,h2,h3{font-family:Georgia,'Times New Roman',serif;color:var(--navy);margin:0 0 8px}
h1{font-size:26px}h2{font-size:19px;margin-top:28px;border-bottom:2px solid var(--brass);padding-bottom:4px}h3{font-size:15px;margin-top:16px}
.meta{color:#555;font-size:12px}
.verdict{display:inline-block;color:#fff;font-weight:700;font-size:22px;padding:10px 18px;border-radius:6px;margin:12px 0 4px}
.by-rules{font-size:12px;color:#555;margin:0 0 8px}
table{width:100%;border-collapse:collapse;margin:8px 0}
th,td{text-align:left;vertical-align:top;padding:5px 8px;border-bottom:1px solid var(--brass-light);font-size:13px}
th{color:var(--navy)}
.note{border-left:3px solid var(--brass);background:#fff8;padding:6px 10px;font-size:12px}
ul.tags{list-style:none;padding:0;margin:6px 0}
ul.tags li{margin:4px 0}
.tag{font-size:12px;font-weight:600;margin-right:4px}
.struck{text-decoration:line-through;color:#777}
.why{font-size:11px;color:#777}
.sources{font-size:12px;color:#555}
.actions{margin:16px 0}
.actions button{font:inherit;padding:6px 14px;border:1px solid var(--navy);background:var(--navy);color:var(--parchment);border-radius:4px;cursor:pointer}
footer{margin-top:32px;font-size:11px;color:#666;border-top:1px solid var(--brass-light);padding-top:8px}
@page{size:A4;margin:16mm 14mm 18mm;@bottom-right{content:"Page " counter(page) " of " counter(pages);font:10px system-ui,sans-serif;color:#666}@bottom-left{content:"ShipGavel Ruling · © 2026 Sudarshan Ramanujam";font:10px system-ui,sans-serif;color:#666}}
@media print{
  body{background:#fff;font-size:11pt}
  main{max-width:none;padding:0}
  .actions{display:none}
  h2{break-after:avoid}
  tr,li,.answer{break-inside:avoid}
  .verdict,.tag{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}`;

export function rulingHtml(input: RulingInput): string {
  const { release, evaluation: e, metrics: m, docket: d } = input;
  const title = `Ruling: ${release.name} (${date(input.generatedAt)})`;
  const notes = (list: string[]) => list.map((n) => `<p class="note">⚠ ${escapeHtml(n)}</p>`).join('');
  const narrative = rulingNarrative(input);
  const answers = input.items.filter((i) => i.kind === 'answer');
  const body = [
    `<h1>${escapeHtml(`Ruling: ${release.name}`)}</h1>`,
    `<p class="meta">Generated ${escapeHtml(when(input.generatedAt))} · data hash <code>${escapeHtml(release.dataHash.slice(0, 12))}</code> · ${release.counts.requirements} requirements, ${release.counts.tests} tests, ${release.counts.defects} defects</p>`,
    `<div class="verdict" style="background:${VERDICT_COLOR[e.verdict]}" data-verdict="${e.verdict}">${VERDICT_ICON[e.verdict]} ${e.verdict}</div>`,
    `<p class="by-rules">Decided by rules from the release data, not by AI.</p>`,
    `<div class="actions"><button type="button" onclick="window.print()">Save as PDF</button></div>`,
    `<h2>Criteria</h2><table><thead><tr><th></th><th>Rule</th><th>Actual</th><th>State</th></tr></thead><tbody>${criteriaRows(e)
      .map((r) => `<tr><td>${r.group}</td><td>${escapeHtml(r.rule)}</td><td>${escapeHtml(r.actual)}</td><td>${r.state}</td></tr>`)
      .join('')}</tbody></table>${notes(e.notes)}`,
    `<h2>Metrics</h2><table><tbody>${metricRows(m)
      .map(([k, v]) => `<tr><th>${k}</th><td>${escapeHtml(v)}</td></tr>`)
      .join('')}</tbody></table>${notes(m.notes)}`,
    `<h2>Docket</h2><p>${d.counts.uncovered} uncovered, ${d.counts.atRisk} at risk, ${d.counts.inferred} covered by inference (threshold ${d.threshold.toFixed(2)}).</p>`,
    d.open.length
      ? `<table><thead><tr><th>Requirement</th><th>Priority</th><th>Status</th><th>Reasons</th></tr></thead><tbody>${d.open
          .slice(0, RULING_DOCKET_LIMIT)
          .map(
            (c) =>
              `<tr><td><strong>${c.req.req_id}</strong> ${escapeHtml(c.req.title)}</td><td>${c.req.priority}</td><td>${c.status === 'UNCOVERED' ? '❌' : '⚠'} ${c.status}</td><td>${escapeHtml(c.reasons.join(' '))}</td></tr>`,
          )
          .join('')}</tbody></table>${d.open.length > RULING_DOCKET_LIMIT ? `<p class="meta">…and ${d.open.length - RULING_DOCKET_LIMIT} more open cases (see the Docket page).</p>` : ''}`
      : '<p>✅ No uncovered or at-risk requirements.</p>',
    narrative ? `<h2>Narrative <span class="meta">(AI, evidence-checked)</span></h2>${sentencesHtml(narrative.sentences, narrative.text)}` : '',
    answers.length
      ? `<h2>Hearing answers <span class="meta">(AI, evidence-checked)</span></h2>${answers
          .map(
            (a) =>
              `<section class="answer"><h3>${escapeHtml(a.question ?? 'Answer')}</h3>${a.quality === 'low' ? '<p class="note">⚠ More than a third of this answer is not backed by the release data.</p>' : ''}${sentencesHtml(a.sentences, a.answer)}${a.sources.length ? `<p class="sources">Sources: ${escapeHtml(a.sources.join(', '))}</p>` : ''}</section>`,
          )
          .join('')}`
      : '',
    `<footer>Generated in the browser by ShipGavel. Tags: ✅ supported · ⚠ weak support · ❌ no evidence on record · · not a claim.<br>${escapeHtml(COPYRIGHT)}</footer>`,
  ].join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${RULING_CSS}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}
