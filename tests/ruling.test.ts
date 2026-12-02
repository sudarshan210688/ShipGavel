// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { validateRelease } from '../src/lib/csv';
import { buildDocket } from '../src/lib/docket';
import { computeMetrics } from '../src/lib/metrics';
import { DEFAULT_RULES, evaluate } from '../src/lib/rules';
import { escapeHtml, rulingFileName, rulingHtml, rulingMarkdown, rulingNarrative, RULING_CSS, type RulingInput } from '../src/lib/ruling';
import type { RulingItem } from '../src/lib/hearingLog';
import { ConfigError, DEFAULT_CONFIG, resolveConfig, settingsLayerFor } from '../src/inference/config';
import { sampleFiles } from './helpers';

const AT = new Date('2026-12-02T10:30:00Z');

function input(items: RulingItem[] = [], over: Partial<RulingInput> = {}): RulingInput {
  const v = validateRelease(sampleFiles());
  expect(v.errors).toEqual([]);
  const docket = buildDocket(v.rows);
  const metrics = computeMetrics(v.rows, docket);
  return {
    release: { id: 'northwind-pay-r5', name: 'Northwind Pay R5', dataHash: 'abcdef0123456789', counts: { requirements: v.rows.requirements.length, tests: v.rows.tests.length, defects: v.rows.defects.length, caseFile: 0 } },
    generatedAt: AT,
    evaluation: evaluate(metrics, DEFAULT_RULES),
    metrics,
    docket,
    items,
    ...over,
  };
}

const answer = (over: Partial<RulingItem> = {}): RulingItem => ({
  id: 'a1',
  at: AT.toISOString(),
  kind: 'answer',
  question: 'Is <BUG-77> blocking?',
  answer: 'BUG-77 is open.',
  sentences: [
    { text: 'BUG-77 is an open Critical defect.', tag: 'supported' },
    { text: 'It was fixed yesterday & closed.', tag: 'unsupported', detail: 'BUG-77 status is Open' },
  ],
  quality: 'ok',
  sources: ['BUG-77'],
  ...over,
});

describe('Ruling export', () => {
  it('file names use the release id and date', () => {
    expect(rulingFileName({ id: 'northwind-pay-r5' }, 'md', AT)).toBe('shipgavel-ruling-northwind-pay-r5-2026-12-02.md');
    expect(rulingFileName({ id: 'northwind-pay-r5' }, 'html', AT)).toBe('shipgavel-ruling-northwind-pay-r5-2026-12-02.html');
  });

  it('Markdown has every section and says the verdict came from rules', () => {
    const md = rulingMarkdown(input([answer()]));
    expect(md.startsWith('# Ruling: Northwind Pay R5')).toBe(true);
    expect(md).toMatch(/\*\*Verdict: ⛔ NO-GO\*\* — decided by rules, not by AI\./);
    for (const h of ['## Criteria', '## Metrics', '## Docket', '## Hearing answers (AI, evidence-checked)']) expect(md).toContain(h);
    expect(md).toContain('| REQ-104 ');
    expect(md).toContain('❌ No evidence on record: It was fixed yesterday & closed. (BUG-77 status is Open)');
    expect(md).toContain('Sources: BUG-77');
    expect(md).toContain('© 2026 Sudarshan Ramanujam');
  });

  it('HTML is one self-contained page: inline CSS, no external URLs, no scripts', () => {
    const html = rulingHtml(input([answer()]));
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<style>');
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<script|<link|<img|@import|url\(/i);
    expect(html).toContain('data-verdict="NO-GO"');
    for (const h of ['<h2>Criteria</h2>', '<h2>Metrics</h2>', '<h2>Docket</h2>', '<h2>Hearing answers']) expect(html).toContain(h);
    expect(html).toContain('Decided by rules from the release data, not by AI.');
    expect(html).toContain('© 2026 Sudarshan Ramanujam. All rights reserved.');
  });

  it('HTML escapes data and AI text', () => {
    const html = rulingHtml(input([answer()], { release: { ...input().release, name: 'R5 <script>alert(1)</script>' } }));
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('R5 &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Is &lt;BUG-77&gt; blocking?');
    expect(html).toContain('fixed yesterday &amp; closed.');
    expect(escapeHtml(`a"b'c`)).toBe('a&quot;b&#39;c');
  });

  it('print layout: A4 page with page numbers, the Save as PDF button is hidden', () => {
    expect(RULING_CSS).toMatch(/@page\{size:A4/);
    expect(RULING_CSS).toContain('counter(page)');
    expect(RULING_CSS).toMatch(/@media print\{[\s\S]*\.actions\{display:none\}/);
    expect(rulingHtml(input())).toContain('<div class="actions"><button type="button" onclick="window.print()">Save as PDF</button></div>');
  });

  it('low-quality answers carry the warning; the latest added narrative wins over the page one', () => {
    const items = [answer({ quality: 'low' }), answer({ id: 'n1', kind: 'narrative', question: undefined, answer: 'Older', sentences: [] }), answer({ id: 'n2', kind: 'narrative', question: undefined, answer: 'Newest', sentences: [] })];
    const inp = input(items, { narrative: { text: 'On the page', sentences: [] } });
    expect(rulingNarrative(inp)?.text).toBe('Newest');
    expect(rulingNarrative(input([], { narrative: { text: 'On the page', sentences: [] } }))?.text).toBe('On the page');
    expect(rulingMarkdown(inp)).toContain('> ⚠ More than a third of this answer is not backed by the release data.');
    expect(rulingHtml(inp)).toContain('<p>Newest</p>');
  });

  it('no AI sections when nothing was added', () => {
    const md = rulingMarkdown(input());
    expect(md).not.toContain('## Narrative');
    expect(md).not.toContain('## Hearing answers');
  });
});

describe('Settings layer', () => {
  it('stores only the keys that differ from .env / config.json', () => {
    const base = resolveConfig({ recordThreshold: 0.85 });
    expect(settingsLayerFor(base, { ...base, recordThreshold: 0.99, clerkThreshold: base.clerkThreshold })).toEqual({ recordThreshold: 0.99 });
    expect(settingsLayerFor(base, { ...base })).toEqual({});
    expect(resolveConfig(base, settingsLayerFor(base, { recordThreshold: 0.99 })).recordThreshold).toBe(0.99);
  });

  it('rejects invalid values and combinations', () => {
    expect(() => settingsLayerFor(DEFAULT_CONFIG, { recordThreshold: 1.5 })).toThrow(ConfigError);
    expect(() => settingsLayerFor(DEFAULT_CONFIG, { evidenceWeak: 0.9, evidenceOk: 0.75 })).toThrow(ConfigError);
  });
});
