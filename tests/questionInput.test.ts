// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_QUESTION_CHARS, checkPreconditions, extractIds, normalizeQuestion, prepareQuestion, questionInputNode } from '../src/graph/nodes/questionInput';
import type { HearingStateT } from '../src/graph/state';
import { sampleDeps } from './hearingFakes';

describe('questionInput', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeQuestion('  Is   BUG-77\n fixed? ')).toBe('Is BUG-77 fixed?');
  });

  it('rejects an empty question', () => {
    expect(() => prepareQuestion('   \n ')).toThrow('Type a question.');
  });

  it('allows 500 characters and blocks 501', () => {
    expect(prepareQuestion('a'.repeat(MAX_QUESTION_CHARS)).normalized).toHaveLength(500);
    expect(() => prepareQuestion('a'.repeat(501))).toThrow(/limited to 500 characters \(this one has 501\)/);
    // collapsed whitespace does not count: 498 + ' ' + 'b' = 500
    expect(prepareQuestion('a'.repeat(498) + '      b').normalized).toHaveLength(500);
  });

  it('extracts REQ-, TC- and BUG- IDs, upper-cased and unique', () => {
    expect(extractIds('Is bug-77 linked to REQ-301 and TC-3002? And BUG-77 again')).toEqual(['BUG-77', 'REQ-301', 'TC-3002']);
    expect(extractIds('No ids here, REQ-x or TC-')).toEqual([]);
  });

  it('checks preconditions in order', () => {
    expect(() => checkPreconditions({ modelsReady: false, releaseId: 'r', releaseIndexed: true })).toThrow(/Load the models/);
    expect(() => checkPreconditions({ modelsReady: true, releaseIndexed: true })).toThrow(/File a release/);
    expect(() => checkPreconditions({ modelsReady: true, releaseId: 'r', releaseIndexed: false })).toThrow(/Re-index/);
  });

  it('embeds the normalised question once into qVec', async () => {
    let calls = 0;
    const deps = await sampleDeps({ embedQuery: async (t) => (calls++, t === 'Is BUG-77 fixed?' ? [1, 2] : [0, 0]) });
    const out = await questionInputNode({ question: ' Is  BUG-77 fixed? ' } as HearingStateT, { configurable: { deps } });
    expect(out).toMatchObject({ normalized: 'Is BUG-77 fixed?', mentionedIds: ['BUG-77'], qVec: [1, 2], releaseId: 'northwind-pay-r5' });
    expect(calls).toBe(1);
  });
});
