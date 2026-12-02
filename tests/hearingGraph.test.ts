// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { hearingThread, runHearing } from '../src/graph/hearingGraph';
import { freshQuestion } from '../src/graph/state';
import type { RecordEntry } from '../src/lib/record';
import type { HearingLogEntry } from '../src/lib/hearingLog';
import { benchVec, fakeChat, sampleDeps } from './hearingFakes';

let n = 0;
const thread = () => `t-${++n}`;

describe('Hearing graph', () => {
  it('runs a question end to end and streams the answer', async () => {
    const tokens: string[] = [];
    const { chat, calls } = fakeChat(['BUG-77 is Open ', 'with severity Critical (BUG-77).']);
    const deps = await sampleDeps({ chat, onToken: (t) => tokens.push(t) });
    const s = await runHearing(freshQuestion('Is BUG-77 fixed?'), deps, undefined, thread());
    expect(s.bench).toBe('Defects');
    expect(s.benchReason).toBe('best');
    expect(s.evidence[0]).toMatchObject({ id: 'BUG-77', mentioned: true });
    expect(s.answer).toBe('BUG-77 is Open with severity Critical (BUG-77).');
    expect(tokens.join('')).toBe(s.answer);
    expect(s.sources[0]).toBe('BUG-77');
    expect(calls[0].system).toMatch(/Never say whether the release should ship/);
    expect(calls[0].prompt).toContain('QUESTION: Is BUG-77 fixed?');
    expect(calls[0].prompt).toContain('Focus on defects');
    expect(calls[0].prompt).toContain('- BUG-77 [Refunds] (Critical, Open) Refund to UPI fails with error 502.');
    expect(calls[0].prompt).not.toMatch(/\{(question|metrics|evidence|strictness|focus)\}/);
  });

  it('re-runs from retrieve with an overridden bench, without re-embedding', async () => {
    const t = thread();
    const first = await runHearing(freshQuestion('Is BUG-77 fixed?'), await sampleDeps(), undefined, t);
    let embeds = 0;
    const { chat, calls } = fakeChat(['ok']);
    const deps = await sampleDeps({ chat, embedQuery: async () => (embeds++, benchVec('Risk')) });
    const { turns: _t, ...prev } = first;
    const again = await runHearing({ ...prev, bench: 'Automation', benchOverride: 'Automation', answer: undefined }, deps, undefined, t);
    expect((await hearingThread(t))!.turns).toHaveLength(1); // override replaces the turn
    expect(embeds).toBe(0);
    expect([again.bench, again.benchReason]).toEqual(['Automation', 'override']);
    expect(again.benchScore).toBe(first.benchScores.Automation);
    expect(again.evidence.filter((e) => !e.mentioned && !e.pinned).every((e) => e.kind === 'test')).toBe(true);
    expect(calls[0].prompt).toContain('Focus on test execution health');
  });

  it('stops generation when aborted', async () => {
    const tokens: string[] = [];
    const fake = fakeChat(['a ', 'b ', 'c'], { hang: true });
    const deps = await sampleDeps({ chat: fake.chat, onToken: (t) => tokens.push(t) });
    const ctrl = new AbortController();
    const run = runHearing(freshQuestion('Is BUG-77 fixed?'), { ...deps, onToken: (t) => (tokens.push(t), tokens.length === 2 && ctrl.abort()) }, ctrl.signal, thread());
    await expect(run).rejects.toThrow();
    expect(fake.cancelled()).toBeGreaterThan(0);
    expect(tokens.length).toBeGreaterThanOrEqual(2);
  });

  it('reports preconditions as HearingError', async () => {
    await expect(runHearing(freshQuestion('Hi'), await sampleDeps({ modelsReady: false }), undefined, thread())).rejects.toMatchObject({ name: 'HearingError', code: 'models-not-loaded' });
    await expect(runHearing(freshQuestion('  '), await sampleDeps(), undefined, thread())).rejects.toMatchObject({ code: 'empty' });
  });

  it('saves the answer to the Record and serves a repeat from it without generating', async () => {
    let stored: RecordEntry[] = [];
    const record = {
      context: { releaseId: 'northwind-pay-r5', dataHash: 'h', caseFileVer: 1, embedModelId: 'm', inferredThreshold: 0.75, rulesKey: 'r' },
      threshold: 0.92,
      load: async () => stored,
      save: async (e: RecordEntry[]) => void (stored = e),
    };
    const first = fakeChat(['BUG-77 is Open (BUG-77).']);
    const t = thread();
    await runHearing(freshQuestion('Is BUG-77 fixed?'), await sampleDeps({ chat: first.chat, record }), undefined, t);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ question: 'Is BUG-77 fixed?', mentionedIds: ['BUG-77'], statusWords: ['fixed'], bench: 'Defects', hits: 0 });

    const second = fakeChat(['should not run']);
    const hit = await runHearing(freshQuestion('is BUG-77 fixed'), await sampleDeps({ chat: second.chat, record }), undefined, t);
    expect(hit.fromRecord).toBe(true);
    expect(hit.answer).toBe('BUG-77 is Open (BUG-77).');
    expect(second.calls).toHaveLength(0);
    expect(stored[0].hits).toBe(1);

    // Ask fresh: skips the Record, generates again and replaces the saved entry
    const fresh = fakeChat(['Fresh answer about BUG-77.']);
    const again = await runHearing(freshQuestion('Is BUG-77 fixed?', { skipRecord: true, replaceRecordId: stored[0].id }), await sampleDeps({ chat: fresh.chat, record }), undefined, t);
    expect(again.fromRecord).toBe(false);
    expect(fresh.calls).toHaveLength(1);
    expect(stored.map((e) => e.answer)).toEqual(['Fresh answer about BUG-77.']);

    // a different ID is a MISS (ID guard)
    const other = fakeChat(['BUG-78 is Open.']);
    const miss = await runHearing(freshQuestion('Is BUG-78 fixed?'), await sampleDeps({ chat: other.chat, record }), undefined, t);
    expect(miss.fromRecord).toBe(false);
    expect(miss.recordClosest?.guardFailed).toBe('ids');
  });

  it('keeps the last 3 turns and rewrites a follow-up once', async () => {
    const rewrite = fakeChat(['Can we release Refunds?']);
    const t = thread();
    let lastQuery = '';
    const deps = await sampleDeps({ rewriteChat: rewrite.chat, embedQuery: async (q) => ((lastQuery = q), benchVec('Risk')) });
    await runHearing(freshQuestion('Can we release Payments?'), deps, undefined, t);
    expect(rewrite.calls).toHaveLength(0); // first question is not a follow-up
    const s = await runHearing(freshQuestion('What about Refunds?'), deps, undefined, t);
    expect(rewrite.calls).toHaveLength(1);
    expect(rewrite.calls[0].prompt).toContain('1. Can we release Payments?');
    expect(rewrite.calls[0].prompt).toContain('Follow-up: What about Refunds?');
    expect(s.interpretedAs).toBe('Can we release Refunds?');
    expect(s.query).toBe('Can we release Refunds?');
    expect(lastQuery).toBe('Can we release Refunds?'); // embedded once, the rewrite
    for (const q of ['Which tests are flaky?', 'Is BUG-77 fixed?']) await runHearing(freshQuestion(q), deps, undefined, t);
    const state = (await hearingThread(t))!;
    expect(state.turns.map((x) => x.question)).toEqual(['What about Refunds?', 'Which tests are flaky?', 'Is BUG-77 fixed?']);
  });

  it('puts recalled Case File entries and earlier turns in the prompt', async () => {
    const chat = fakeChat(['ok']);
    const t = thread();
    const entry = { id: 'cf-1', type: 'decision' as const, text: 'Ship Refunds behind a flag if BUG-77 is open.', source: 'user', createdAt: 'x' };
    const deps = await sampleDeps({
      chat: chat.chat,
      embedQuery: async () => benchVec('Risk'),
      caseFile: { entries: [entry], vectors: { ids: ['cf-1'], dims: 8, data: Float32Array.from(benchVec('Risk')) }, threshold: 0.5 },
    });
    await runHearing(freshQuestion('Can we release Payments?'), deps, undefined, t);
    const s = await runHearing(freshQuestion('Are we ready to ship Refunds?'), deps, undefined, t);
    expect(s.caseFile.map((r) => r.entry.id)).toEqual(['cf-1']);
    expect(chat.calls[1].prompt).toContain('- [Decision] Ship Refunds behind a flag if BUG-77 is open.');
    expect(chat.calls[1].prompt).toContain('- Q: Can we release Payments?');
  });

  describe('Evidence check', () => {
    const BAD = 'The pass rate is 98.0% (METRICS). BUG-2 is a Critical defect that blocks REQ-999. All P1 requirements are covered by 99 tests. BUG-77 is Open with severity Critical (BUG-77).';
    const GOOD = 'BUG-77 is Open with severity Critical (BUG-77). The pass rate is 86.5% (METRICS).';

    async function harness(seedAnswers: string[]) {
      let stored: RecordEntry[] = [];
      let log: HearingLogEntry[] = [];
      let retried = 0;
      const deps = await sampleDeps({
        seedAnswers,
        onRetry: () => retried++,
        record: {
          context: { releaseId: 'northwind-pay-r5', dataHash: 'h', caseFileVer: 1, embedModelId: 'm', inferredThreshold: 0.75, rulesKey: 'r' },
          threshold: 0.92,
          load: async () => stored,
          save: async (e) => void (stored = e),
        },
        hearings: { load: async () => log, save: async (l) => void (log = l) },
      });
      const s = await runHearing(freshQuestion('Is BUG-77 fixed?'), deps, undefined, thread());
      return { s, stored: () => stored, log: () => log, retried: () => retried };
    }

    it('tags sentences and saves a good answer to the Record and the log', async () => {
      const h = await harness([GOOD]);
      expect(h.s.sentences.map((x) => x.tag)).toEqual(['supported', 'supported']);
      expect([h.s.quality, h.s.retries, h.retried()]).toEqual(['ok', 0, 0]);
      expect(h.stored()).toHaveLength(1);
      expect(h.stored()[0].sentences).toHaveLength(2);
      expect(h.log()).toHaveLength(1);
      expect(h.log()[0]).toMatchObject({ question: 'Is BUG-77 fixed?', quality: 'ok', retries: 0, fromRecord: false });
    });

    it('a bad answer (3 of 4 ❌) is retried once; a good retry is saved', async () => {
      const h = await harness([BAD, GOOD]);
      expect([h.s.retries, h.retried(), h.s.quality]).toEqual([1, 1, 'ok']);
      expect(h.s.answer).toBe(GOOD);
      expect(h.stored()).toHaveLength(1);
      expect(h.log()[0].retries).toBe(1);
    });

    it('still bad after the retry → low quality, logged, not saved to the Record', async () => {
      const h = await harness([BAD, BAD]);
      expect([h.s.retries, h.retried(), h.s.quality]).toEqual([1, 1, 'low']);
      expect(h.s.sentences.filter((x) => x.tag === 'unsupported')).toHaveLength(3);
      expect(h.stored()).toHaveLength(0);
      expect(h.s.recordNote).toMatch(/Not saved to the Record: too many sentences without evidence/);
      expect(h.log()[0]).toMatchObject({ quality: 'low', retries: 1 });
    });

    it('the retry uses the strict prompt', async () => {
      const chat = fakeChat(['BUG-2 is Critical and 98% pass.']);
      const strict = fakeChat([GOOD]);
      let calls = 0;
      const both = { stream: (p: string, o: { system?: string }) => (calls++ === 0 ? chat : strict).chat['client'].stream(p, o) };
      const deps = await sampleDeps({ chat: new (await import('../src/inference/ChatLiteRT')).ChatLiteRT({ client: both }) });
      const s = await runHearing(freshQuestion('Is BUG-77 fixed?'), deps, undefined, thread());
      expect(s.retries).toBe(1);
      expect(chat.calls[0].prompt).not.toContain('STRICT:');
      expect(strict.calls[0].prompt).toContain('STRICT:');
    });
  });
});

