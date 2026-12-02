import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { resetStoreHandles } from '../src/lib/store';
import type { ReleaseFiles } from '../src/lib/csv';

/** Fresh, empty IndexedDB for each test. */
export function freshIndexedDb() {
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  resetStoreHandles();
}

export function sampleFiles(): ReleaseFiles {
  const read = (k: string) => readFileSync(resolve(__dirname, `../public/samples/${k}.csv`), 'utf8');
  return { requirements: read('requirements'), tests: read('tests'), defects: read('defects') };
}

/** Deterministic fake embedder: 8-dim normalised vector from the text. */
export async function fakeEmbed(texts: string[]): Promise<Float32Array[]> {
  return texts.map((t) => {
    const v = new Float32Array(8);
    for (let i = 0; i < t.length; i++) v[i % 8] += t.charCodeAt(i);
    const n = Math.hypot(...v);
    return v.map((x) => x / n);
  });
}
