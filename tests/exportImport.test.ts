// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { validateRelease } from '../src/lib/csv';
import { INDEX_VERSION, fileRelease, needsReindex } from '../src/lib/indexer';
import { buildExport, exportFileName, importRelease, parseExport } from '../src/lib/exportImport';
import { appendVerdict, getCaseFile, getHearings, getMatchVectors, getRecord, getRelease, getRows, getRuling, getVectors, getVerdicts, saveHearings, saveRecord, saveRuling } from '../src/lib/store';
import { DEFAULT_RULES, type VerdictSnapshot } from '../src/lib/rules';
import { fakeEmbed, freshIndexedDb, sampleFiles } from './helpers';

describe('export / import', () => {
  beforeEach(freshIndexedDb);

  it('round-trips a release through a cleared database', async () => {
    const rec = await fileRelease({ name: 'Northwind Pay R5', rows: validateRelease(sampleFiles()).rows, embedModelId: 'm', embed: fakeEmbed });
    const json = JSON.stringify(await buildExport(rec.id));
    const before = { rows: await getRows(rec.id), vectors: await getVectors(rec.id), cf: await getCaseFile(rec.id), match: await getMatchVectors(rec.id) };

    freshIndexedDb(); // "clear site data"
    expect(await getRelease(rec.id)).toBeUndefined();

    const imported = await importRelease(await parseExport(json));
    expect(imported.counts).toEqual(rec.counts);
    expect(imported.dataHash).toBe(rec.dataHash);
    expect(imported.indexed).toBe(true);
    expect(await getRows(rec.id)).toEqual(before.rows);
    expect(await getCaseFile(rec.id)).toEqual(before.cf);
    const v = (await getVectors(rec.id))!;
    expect(v.ids).toEqual(before.vectors!.ids);
    expect(Array.from(v.data)).toEqual(Array.from(before.vectors!.data));
    const m = (await getMatchVectors(rec.id))!;
    expect(m.ids).toEqual(before.match!.ids);
    expect(Array.from(m.data)).toEqual(Array.from(before.match!.data));
    expect(imported.indexVersion).toBe(INDEX_VERSION);
    expect(needsReindex(imported, 'm')).toBe(false);
  });

  it('imports an older export without match vectors and asks for a re-index', async () => {
    const rec = await fileRelease({ name: 'R1', rows: validateRelease(sampleFiles()).rows, embedModelId: 'm', embed: fakeEmbed });
    const data = await buildExport(rec.id);
    delete data.matchVectors;
    delete data.release.indexVersion;
    freshIndexedDb();
    const imported = await importRelease(await parseExport(JSON.stringify(data)));
    expect(imported.indexed).toBe(true);
    expect(needsReindex(imported, 'm')).toBe(true);
    expect(await getMatchVectors(rec.id)).toBeUndefined();
  });

  it('carries the verdict history and saved answers', async () => {
    const rec = await fileRelease({ name: 'R1', rows: validateRelease(sampleFiles()).rows, embedModelId: 'm', embed: fakeEmbed });
    const snap = { id: 'v1', at: '2026-12-02T10:00:00Z', releaseId: rec.id, dataHash: rec.dataHash, verdict: 'NO-GO', metrics: { pass_rate: 86.5, notes: [] }, rules: DEFAULT_RULES, inputKey: 'k' } as unknown as VerdictSnapshot;
    await appendVerdict(snap);
    const saved = { id: 'rec-1', releaseId: rec.id, question: 'q', qVec: [1, 0], mentionedIds: [], keyTokens: [], statusWords: [], bench: 'Risk' as const, benchScore: 0.9, answer: 'a', sources: [], dataHash: rec.dataHash, caseFileVer: 1, embedModelId: 'm', inferredThreshold: 0.75, rulesKey: 'k', createdAt: 'x', lastUsedAt: 'x', hits: 2 };
    await saveRecord(rec.id, [saved]);
    const logged = { id: 'hl-1', at: 'x', releaseId: rec.id, question: 'q', bench: 'Risk', answer: 'a', sentences: [{ text: 'a', tag: 'supported' as const, score: 0.8 }], quality: 'ok' as const, retries: 0, fromRecord: false, sources: ['BUG-77'] };
    const ruled = { id: 'ru-1', at: 'x', kind: 'narrative' as const, answer: 'n', sentences: [], quality: 'ok' as const, sources: [] };
    await saveHearings(rec.id, [logged]);
    await saveRuling(rec.id, [ruled]);
    const json = JSON.stringify(await buildExport(rec.id));
    freshIndexedDb();
    await importRelease(await parseExport(json));
    expect(await getVerdicts(rec.id)).toEqual([snap]);
    expect(await getRecord(rec.id)).toEqual([saved]);
    expect(await getHearings(rec.id)).toEqual([logged]);
    expect(await getRuling(rec.id)).toEqual([ruled]);
  });

  it('rejects invalid files', async () => {
    await expect(parseExport('not json')).rejects.toThrow('Not a valid JSON file.');
    await expect(parseExport(JSON.stringify({ format: 'other' }))).rejects.toThrow(/Not a ShipGavel release export/);
  });

  it('rejects an export whose rows were edited', async () => {
    const rec = await fileRelease({ name: 'R1', rows: validateRelease(sampleFiles()).rows, embedModelId: 'm', embed: fakeEmbed });
    const data = await buildExport(rec.id);
    data.rows.tests[0].status = 'Fail';
    await expect(parseExport(JSON.stringify(data))).rejects.toThrow(/damaged/);
  });

  it('names export files by release and date', () => {
    expect(exportFileName({ id: 'northwind-pay-r5' }, new Date('2026-12-02T10:00:00Z'))).toBe('shipgavel-northwind-pay-r5-2026-12-02.json');
  });
});
