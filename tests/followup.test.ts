// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cleanRewrite, isFollowUp } from '../src/graph/nodes/questionInput';
import { planIsCached } from '../src/inference/autoLoad';

describe('follow-up detection', () => {
  it.each([
    'What about Refunds?',
    'How about the Login module?',
    'And Notifications?',
    'Also the blocked ones?',
    'Is it fixed now?',
    'Which of these are P1?',
    'Why?',
    'Refunds?',
    'And for P2',
  ])('"%s" after another question is a follow-up', (q) => {
    expect(isFollowUp(q, true)).toBe(true);
  });

  it.each([
    'Can we release Payments?',
    'Which tests are flaky in this release?',
    'Which P1 requirements have no tests?',
    'Is BUG-78 blocking?',
    'Show the failing tests for Refunds',
    'Which tests failed?',
    'What is blocked?',
    'Is anything open?',
    'List flaky tests',
  ])('"%s" is a standalone question', (q) => {
    expect(isFollowUp(q, true)).toBe(false);
  });

  it('is never a follow-up without earlier turns', () => {
    expect(isFollowUp('What about Refunds?', false)).toBe(false);
  });

  it('cleans the rewrite output', () => {
    expect(cleanRewrite('Standalone question: "Can we release Refunds?"\nExplanation: …')).toBe('Can we release Refunds?');
    expect(cleanRewrite('\n\n  Can we   release Refunds?  ')).toBe('Can we release Refunds?');
    expect(cleanRewrite('')).toBe('');
  });
});

describe('auto-load check', () => {
  const plan = {
    embed: { modelId: 'e', url: 'https://hf.example/e.litertlm' },
    llm: [{ modelId: 'a', url: 'https://hf.example/a.litertlm' }],
    backends: ['webgpu' as const],
    timeoutMs: 1,
    maxNumTokens: 1,
  };
  it('loads only when every configured model is cached', () => {
    expect(planIsCached(plan, ['https://hf.example/e.litertlm', 'https://hf.example/a.litertlm'])).toBe(true);
    expect(planIsCached(plan, ['https://hf.example/e.litertlm'])).toBe(false);
    expect(planIsCached({ ...plan, llm: [...plan.llm, { modelId: 'b', url: 'https://hf.example/b.litertlm' }] }, ['https://hf.example/e.litertlm', 'https://hf.example/a.litertlm'])).toBe(false);
    expect(planIsCached({ ...plan, embed: { modelId: 'e', url: '/models/e.litertlm' } }, ['http://localhost:5173/models/e.litertlm', 'https://hf.example/a.litertlm'], 'http://localhost:5173/#/loader')).toBe(true);
  });
});
