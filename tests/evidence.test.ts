// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { validateRelease } from '../src/lib/csv';
import { buildDocket } from '../src/lib/docket';
import { LOW_QUALITY_FRACTION, checkEvidence, factViolation, isNeutral, numbersIn, rowIndex, splitSentences } from '../src/lib/evidence';
import { computeMetrics } from '../src/lib/metrics';
import { metricsText } from '../src/lib/prompts';
import { sampleFiles } from './helpers';

const rows = validateRelease(sampleFiles()).rows;
const idx = rowIndex(rows);
const metrics = metricsText(computeMetrics(rows, buildDocket(rows, { ids: ['REQ-104', 'REQ-403', 'TC-4004'], dims: 2, data: Float32Array.from([0, 1, 1, 0, 1, 0]) })));

/** Fake embedder: sentences containing "MATCH" align with every source (score 1), others are orthogonal (score 0). */
const embedDocs = async (texts: string[]) => texts.map((t) => (/MATCH|^Pass rate|^Open defects|^Failed|^Blocked|^Not run|^Execution|^Uncovered/.test(t) ? [1, 0] : [0, 1]));
const unitRows = { ids: ['BUG-77', 'TC-2004'], dims: 2, data: Float32Array.from([1, 0, 1, 0]) };
const src = { question: 'Is BUG-77 fixed?', evidenceIds: ['BUG-77', 'TC-2004'], rows, rowVectors: unitRows, metricsText: metrics };
const opts = { ok: 0.75, weak: 0.6, embedDocs };

describe('sentence split', () => {
  it('keeps IDs and decimals whole', () => {
    expect(splitSentences('The pass rate is 86.5% (METRICS). BUG-77 is Open. TC-2004 failed on 2026-11-28.')).toEqual([
      'The pass rate is 86.5% (METRICS).',
      'BUG-77 is Open.',
      'TC-2004 failed on 2026-11-28.',
    ]);
  });
  it('splits lines and strips list marks', () => {
    expect(splitSentences('Why it matters: REQ-104 has no test.\n1. REQ-104: Code expires\n- REQ-104: Wrong code rejected')).toEqual([
      'Why it matters: REQ-104 has no test.',
      'REQ-104: Code expires',
      'REQ-104: Wrong code rejected',
    ]);
  });
  it('does not split "e.g. lowercase" and splits before non-Latin text', () => {
    expect(splitSentences('Tests e.g. smoke ones. கட்டணங்கள் தயார்.')).toEqual(['Tests e.g. smoke ones.', 'கட்டணங்கள் தயார்.']);
  });
});

describe('number rule', () => {
  it('ignores IDs and priorities, normalises decimals', () => {
    expect(numbersIn('REQ-104 (P1) is 5.0% and 86.50% of 1,292')).toEqual(['5', '86.5', '1292']);
  });
  it('a number not in the data is ❌ (98% when metrics say 86.5%)', async () => {
    const r = await checkEvidence('The pass rate is 98% (METRICS).', src, opts);
    expect(r.sentences[0]).toMatchObject({ tag: 'unsupported', rule: 'number', detail: '98 is not in the release data' });
  });
  it('numbers from metrics, rows and the question are allowed', async () => {
    const r = await checkEvidence('MATCH The pass rate is 86.5% with 32 of 37 executed. MATCH BUG-77 was found by TC-3002 on 2026-11-28.', src, opts);
    expect(r.sentences.map((s) => s.tag)).toEqual(['supported', 'supported']);
  });
});

describe('ID rule', () => {
  it('an ID not in the release is ❌', async () => {
    const r = await checkEvidence('MATCH BUG-2 blocks REQ-999.', src, opts);
    expect(r.sentences[0]).toMatchObject({ tag: 'unsupported', rule: 'id', detail: 'BUG-2 is not in this release' });
  });
  it('an existing ID that was not given to the model is ❌', async () => {
    const r = await checkEvidence('MATCH REQ-502 sends an SMS.', src, opts);
    expect(r.sentences[0]).toMatchObject({ rule: 'id', detail: 'REQ-502 was not among the rows given' });
  });
});

describe('row-fact rule', () => {
  it.each([
    ['BUG-73 is Critical.', 'BUG-73 is Major, not Critical'],
    ['One open defect is Critical and affects REQ-301 (BUG-74).', 'BUG-74 is Major, not Critical'],
    ['BUG-71 is still open.', 'BUG-71 is Fixed, not Open'],
    ['TC-2004 passed.', 'TC-2004 is Fail, not Pass'],
    ['TC-1001 is flaky.', 'TC-1001 is not flaky'],
    ['REQ-104 is a P2 requirement.', 'REQ-104 is P1, not P2'],
    ['BUG-77 is not open.', 'BUG-77 is Open'],
    ['BUG-77 has been fixed.', 'BUG-77 is Open, not Fixed'],
    ['After the patch, BUG-77 is fixed.', undefined],
  ])('"%s" → ❌ (%s)', (sentence, detail) => {
    expect(factViolation(sentence, idx)).toBe(detail);
  });

  it.each([
    'BUG-77 is Open with severity Critical, and BUG-74 is Major.',
    'Open defects include Critical BUG-77, Major BUG-73, BUG-74, BUG-78, BUG-81, and Minor BUG-80 (METRICS).',
    'BUG-77 is not fixed.',
    'TC-2004 is a failing and flaky test.',
    'TC-5002 has not been run.',
    'The pass rate is 86.5% and TC-2004 is one of 4 failed tests.',
    'REQ-104 (P1) is uncovered; BUG-77 is Critical.',
    'BUG-77 is Open and affects REQ-301, found by TC-3002 which failed.',
    'The decision is that refunds may ship behind a feature flag until BUG-77 is fixed (CASE FILE).',
    'BUG-77 must be fixed before release.',
    'If BUG-77 is fixed, REQ-301 can ship.',
    'TC-2004 should pass after the retry fix.',
    'BUG-77 needs to be closed.',
  ])('"%s" → no violation', (sentence) => {
    expect(factViolation(sentence, idx)).toBeUndefined();
  });
});

describe('similarity and quality', () => {
  it('tags by similarity: ✅ ≥ 0.75, ⚠ ≥ 0.60, ❌ below', async () => {
    const custom = async (texts: string[]) => texts.map((t) => (t.includes('high') ? [1, 0] : t.includes('mid') ? [0.7, Math.sqrt(1 - 0.49)] : t.includes('low') ? [0.3, Math.sqrt(0.91)] : [1, 0]));
    const r = await checkEvidence('BUG-77 high claim. BUG-77 mid claim. BUG-77 low claim.', { ...src, metricsText: '' }, { ...opts, embedDocs: custom });
    expect(r.sentences.map((s) => [s.tag, s.best])).toEqual([
      ['supported', 'BUG-77'],
      ['weak', 'BUG-77'],
      ['unsupported', 'BUG-77'],
    ]);
    expect(r.sentences[2]).toMatchObject({ rule: 'similarity', detail: 'closest source scored 0.30' });
  });

  it('treats questions, "No evidence on record" and short ID-free sentences as neutral', async () => {
    expect(isNeutral('No evidence on record.')).toBe(true);
    expect(isNeutral('What is the pass rate for this release?')).toBe(true);
    expect(isNeutral('Good morning.')).toBe(true);
    expect(isNeutral('BUG-77 is Open.')).toBe(false);
    const r = await checkEvidence('Good morning. No evidence on record. MATCH BUG-77 is Open.', src, opts);
    expect([r.counted, r.unsupported, r.quality]).toEqual([1, 0, 'ok']);
  });

  it('marks more than 1/3 ❌ as low quality (seeded bad answer: 3 of 4)', async () => {
    expect(LOW_QUALITY_FRACTION).toBeCloseTo(1 / 3);
    const bad = 'The pass rate is 98.0% (METRICS). BUG-2 is a Critical defect that blocks REQ-999. All P1 requirements are covered by 99 tests. MATCH BUG-77 is Open with severity Critical (BUG-77).';
    const r = await checkEvidence(bad, src, opts);
    expect(r.sentences.map((s) => s.tag)).toEqual(['unsupported', 'unsupported', 'unsupported', 'supported']);
    expect([r.fraction, r.quality]).toEqual([0.75, 'low']);
    const oneBad = await checkEvidence('MATCH BUG-77 is Open. MATCH BUG-77 is Critical. The pass rate is 99%.', src, opts);
    expect([oneBad.unsupported, oneBad.quality]).toEqual([1, 'ok']); // exactly 1/3 is not more than 1/3
  });
});
