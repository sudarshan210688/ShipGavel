// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { dot, topK, vectorOf } from '../src/lib/similarity';
import type { VectorBlock } from '../src/lib/schemas';

const norm = (v: number[]) => {
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};

const block = (vs: Record<string, number[]>): VectorBlock => {
  const ids = Object.keys(vs);
  const dims = vs[ids[0]].length;
  return { ids, dims, data: Float32Array.from(ids.flatMap((id) => norm(vs[id]))) };
};

describe('similarity', () => {
  it('dot of normalised vectors is cosine similarity', () => {
    expect(dot(norm([1, 0]), norm([1, 0]))).toBeCloseTo(1);
    expect(dot(norm([1, 0]), norm([0, 1]))).toBeCloseTo(0);
    expect(dot(norm([1, 1]), norm([1, 0]))).toBeCloseTo(Math.SQRT1_2);
    expect(dot(norm([1, 0]), norm([-1, 0]))).toBeCloseTo(-1);
  });

  it('rejects vectors of different length', () => {
    expect(() => dot([1, 0], [1, 0, 0])).toThrow(/length mismatch/);
  });

  it('topK returns best first, limited to k, ties in block order', () => {
    const b = block({ a: [1, 0], b: [0, 1], c: [1, 1], d: [1, 0] });
    const r = topK(norm([1, 0]), b, 3);
    expect(r.map((x) => x.id)).toEqual(['a', 'd', 'c']);
    expect(r[0].score).toBeCloseTo(1);
    expect(r[2].score).toBeCloseTo(Math.SQRT1_2);
    expect(topK(norm([1, 0]), b, 0)).toEqual([]);
  });

  it('topK honours the include filter', () => {
    const b = block({ a: [1, 0], b: [0, 1], c: [1, 1] });
    expect(topK(norm([1, 0]), b, 5, (id) => id !== 'a').map((x) => x.id)).toEqual(['c', 'b']);
  });

  it('vectorOf returns the stored vector or undefined', () => {
    const b = block({ a: [3, 4], b: [0, 1] });
    expect(Array.from(vectorOf(b, 'a')!)).toEqual([expect.closeTo(0.6), expect.closeTo(0.8)]);
    expect(vectorOf(b, 'zz')).toBeUndefined();
  });
});
