// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { addCaseFileEntry, deleteCaseFileEntry, recallCaseFile, updateCaseFileEntry } from '../src/lib/casefile';
import { validateRelease } from '../src/lib/csv';
import { fileRelease } from '../src/lib/indexer';
import { getCaseFile, getCaseFileVectors, getRelease } from '../src/lib/store';
import { fakeEmbed, freshIndexedDb, sampleFiles } from './helpers';

const embed = (texts: string[]) => fakeEmbed(texts);

describe('Case File', () => {
  beforeEach(freshIndexedDb);

  it('adds, edits and deletes entries, re-embedding and bumping the version each time', async () => {
    const rec = await fileRelease({ name: 'R1', rows: validateRelease(sampleFiles()).rows, embedModelId: 'm', embed: fakeEmbed });
    expect(rec.counts.caseFile).toBe(3); // auto flaky entries

    const { entry, release } = await addCaseFileEntry(rec.id, { type: 'decision', text: '  Ship Refunds behind a flag.  ', source: 'user' }, embed);
    expect(entry.text).toBe('Ship Refunds behind a flag.');
    expect(release.caseFileVer).toBe(rec.caseFileVer + 1);
    expect(release.counts.caseFile).toBe(4);
    expect((await getCaseFileVectors(rec.id))!.ids).toContain(entry.id);

    const before = Array.from((await getCaseFileVectors(rec.id))!.data);
    const typeOnly = await updateCaseFileEntry(rec.id, entry.id, { type: 'note' }, async () => {
      throw new Error('should not embed for a type change');
    });
    expect(typeOnly.caseFileVer).toBe(release.caseFileVer + 1);
    expect(Array.from((await getCaseFileVectors(rec.id))!.data)).toEqual(before);
    expect((await getCaseFile(rec.id)).find((e) => e.id === entry.id)!.type).toBe('note');

    const reworded = await updateCaseFileEntry(rec.id, entry.id, { text: 'Ship Refunds only after BUG-77 is fixed.' }, embed);
    expect(reworded.caseFileVer).toBe(typeOnly.caseFileVer + 1);
    expect(Array.from((await getCaseFileVectors(rec.id))!.data)).not.toEqual(before);

    const deleted = await deleteCaseFileEntry(rec.id, entry.id);
    expect(deleted.counts.caseFile).toBe(3);
    expect((await getCaseFileVectors(rec.id))!.ids).not.toContain(entry.id);
    expect((await getRelease(rec.id))!.caseFileVer).toBe(reworded.caseFileVer + 1);
  });

  it('rejects empty entries', async () => {
    const rec = await fileRelease({ name: 'R1', rows: validateRelease(sampleFiles()).rows, embedModelId: 'm', embed: fakeEmbed });
    await expect(addCaseFileEntry(rec.id, { type: 'note', text: '   ', source: 'user' }, embed)).rejects.toThrow('The entry is empty.');
  });

  it('recalls the top entries of the bench types at or above the threshold', () => {
    const entries = [
      { id: 'd1', type: 'decision' as const, text: 'a', source: 'user', createdAt: 'x' },
      { id: 'd2', type: 'decision' as const, text: 'b', source: 'user', createdAt: 'x' },
      { id: 'f1', type: 'flaky' as const, text: 'c', source: 'auto', createdAt: 'x' },
      { id: 'n1', type: 'note' as const, text: 'd', source: 'user', createdAt: 'x' },
    ];
    // scores vs q=[1,0]: d1 0.9, d2 0.4, f1 0.8, n1 1.0
    const v = (x: number) => [x, Math.sqrt(1 - x * x)];
    const vectors = { ids: ['d1', 'd2', 'f1', 'n1'], dims: 2, data: Float32Array.from([...v(0.9), ...v(0.4), ...v(0.8), ...v(1)]) };
    const ids = (bench: Parameters<typeof recallCaseFile>[3], th = 0.5) => recallCaseFile([1, 0], entries, vectors, bench, th).map((r) => r.entry.id);
    expect(ids('Risk')).toEqual(['d1', 'f1']); // decisions + flaky; d2 below 0.5
    expect(ids('Defects')).toEqual(['d1']);
    expect(ids('Automation')).toEqual(['f1']);
    expect(ids('Coverage')).toEqual(['n1']);
    expect(ids('General')).toEqual(['n1', 'd1', 'f1']); // top 3
    expect(ids('General', 0.85)).toEqual(['n1', 'd1']);
    expect(recallCaseFile([1, 0, 0], entries, vectors, 'Risk', 0.5)).toEqual([]); // dims mismatch
  });
});
