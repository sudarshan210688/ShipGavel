/**
 * Vector similarity over stored, normalised embeddings (Architecture §6.3.4).
 * Vectors are L2-normalised at embed time, so the dot product is the cosine similarity.
 */
import type { VectorBlock } from './schemas';

export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** The vector stored for `id`, or undefined. Returns a view into the block (no copy). */
export function vectorOf(block: VectorBlock, id: string): Float32Array | undefined {
  const i = block.ids.indexOf(id);
  return i < 0 ? undefined : block.data.subarray(i * block.dims, (i + 1) * block.dims);
}

export interface Scored {
  id: string;
  score: number;
}

/**
 * The k most similar vectors in `block` to `query`, best first.
 * `include` limits the candidates by id. Ties keep block order.
 */
export function topK(query: ArrayLike<number>, block: VectorBlock, k: number, include?: (id: string) => boolean): Scored[] {
  const scored: Scored[] = [];
  for (let i = 0; i < block.ids.length; i++) {
    const id = block.ids[i];
    if (include && !include(id)) continue;
    scored.push({ id, score: dot(query, block.data.subarray(i * block.dims, (i + 1) * block.dims)) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, Math.max(0, k));
}
