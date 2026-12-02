// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { validateRelease } from '../src/lib/csv';
import { INDEX_VERSION, chunksOf, fileRelease, flakyCaseFileEntries, matchChunksOf, needsReindex, reindexRelease, requirementText } from '../src/lib/indexer';
import { dataHash, getAppSettings, getCaseFile, getCaseFileVectors, getMatchVectors, getRelease, getRows, getVectors, releaseIdFromName, saveCaseFile } from '../src/lib/store';
import { fakeEmbed, freshIndexedDb, sampleFiles } from './helpers';

const rows = () => validateRelease(sampleFiles()).rows;

describe('store + indexer', () => {
  beforeEach(freshIndexedDb);

  it('files and indexes the sample release', async () => {
    const progress: string[] = [];
    const rec = await fileRelease({ name: 'Northwind Pay R5', rows: rows(), embedModelId: 'embeddinggemma-2-740m', embed: fakeEmbed, onProgress: (p) => progress.push(`${p.phase}:${p.done}/${p.total}`) });
    expect(rec.id).toBe('northwind-pay-r5');
    expect(rec.indexed).toBe(true);
    expect(rec.counts).toEqual({ requirements: 20, tests: 40, defects: 10, caseFile: 3 });
    expect(progress.at(-1)).toBe('casefile:3/3');
    expect(progress).toContain('rows:70/70');
    expect(progress).toContain('match:3/3');
    expect(rec.indexVersion).toBe(INDEX_VERSION);
    expect((await getMatchVectors(rec.id))!.ids).toEqual(['REQ-104', 'REQ-403', 'TC-4004']);

    const vectors = (await getVectors(rec.id))!;
    expect(vectors.ids).toHaveLength(70);
    expect(vectors.data).toHaveLength(70 * vectors.dims);
    expect((await getCaseFileVectors(rec.id))!.ids).toHaveLength(3);
    expect((await getRows(rec.id))!.tests).toHaveLength(40);
    expect((await getAppSettings()).activeReleaseId).toBe(rec.id);
  });

  it('persists across store handle resets (reload)', async () => {
    const rec = await fileRelease({ name: 'R1', rows: rows(), embedModelId: 'm', embed: fakeEmbed });
    const { resetStoreHandles } = await import('../src/lib/store');
    resetStoreHandles();
    expect(await getRelease(rec.id)).toEqual(rec);
  });

  it('creates one flaky Case File entry per module', () => {
    const e = flakyCaseFileEntries(rows(), 'now');
    expect(e.map((x) => x.text)).toEqual([
      'Flaky module: Login. Flaky tests: TC-1008.',
      'Flaky module: Notifications. Flaky tests: TC-5001.',
      'Flaky module: Payments. Flaky tests: TC-2001, TC-2004.',
    ]);
  });

  it('keeps user Case File entries when re-filing and bumps the version', async () => {
    const first = await fileRelease({ name: 'R1', rows: rows(), embedModelId: 'm', embed: fakeEmbed });
    await saveCaseFile(first.id, [...(await getCaseFile(first.id)), { id: 'd1', type: 'decision', text: 'Accepted risk on UPI refunds.', source: 'user', createdAt: 'x' }]);
    const second = await fileRelease({ name: 'R1', rows: rows(), embedModelId: 'm', embed: fakeEmbed });
    const cf = await getCaseFile(second.id);
    expect(cf.filter((e) => e.source === 'user')).toHaveLength(1);
    expect(cf.filter((e) => e.source === 'auto')).toHaveLength(3);
    expect(second.caseFileVer).toBe(first.caseFileVer + 1);
    expect(second.createdAt).toBe(first.createdAt);
  });

  it('computes a stable data hash', async () => {
    const a = await dataHash(rows());
    const reordered = rows();
    reordered.requirements = reordered.requirements.map((r) => ({ priority: r.priority, title: r.title, module: r.module, req_id: r.req_id, description: r.description }));
    expect(await dataHash(reordered)).toBe(a);
    const changed = rows();
    changed.tests[0].status = 'Fail';
    expect(await dataHash(changed)).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('detects when re-indexing is needed and re-indexes', async () => {
    const rec = await fileRelease({ name: 'R1', rows: rows(), embedModelId: 'model-a', embed: fakeEmbed });
    expect(needsReindex(rec, 'model-a')).toBe(false);
    expect(needsReindex(rec, 'model-b')).toBe(true);
    expect(needsReindex({ indexed: false, embedModelId: 'model-a' }, 'model-a')).toBe(true);
    expect(needsReindex({ indexed: true, embedModelId: 'model-a' }, 'model-a')).toBe(true); // index version 1
    expect(needsReindex({ indexed: true, embedModelId: 'model-a', indexVersion: INDEX_VERSION }, 'model-a')).toBe(false);
    const again = await reindexRelease(rec.id, 'model-b', fakeEmbed);
    expect(again.embedModelId).toBe('model-b');
    expect(needsReindex(again, 'model-b')).toBe(false);
  });

  it('builds chunk text per Architecture §5.1', () => {
    const r = rows();
    expect(requirementText(r.requirements[0])).toMatch(/^REQ-101 \[Login\] \(P1\) Login with email and password\. /);
    const chunks = chunksOf(r);
    expect(chunks.find((c) => c.id === 'TC-2004')!.text).toBe('TC-2004 [Payments] (auto, Fail, flaky) UPI payment timeout leaves no pending charge. Covers REQ-202. Last run 2026-11-28.');
    expect(chunks.find((c) => c.id === 'BUG-77')!.text).toBe('BUG-77 [Refunds] (Critical, Open) Refund to UPI fails with error 502. Affects REQ-301. Found by TC-3002.');
  });

  it('builds match text from titles and descriptions only', () => {
    expect(matchChunksOf(rows())).toEqual([
      { id: 'REQ-104', text: 'Two-factor login with SMS one-time code. Users who enable two-factor sign-in must enter a 6-digit code sent by SMS.' },
      { id: 'REQ-403', text: 'Apply discount coupon at checkout. A valid coupon code reduces the order total before payment.' },
      { id: 'TC-4004', text: 'Coupon code reduces the cart total' },
    ]);
    const all = rows();
    all.tests = all.tests.filter((t) => t.req_ids.length > 0);
    expect(matchChunksOf(all)).toEqual([]);
  });

  it('derives release IDs from names', () => {
    expect(releaseIdFromName('Northwind Pay R5')).toBe('northwind-pay-r5');
    expect(releaseIdFromName('  ***  ')).toBe('release');
  });
});
