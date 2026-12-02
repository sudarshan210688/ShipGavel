/**
 * Clerk router (Architecture §6.3.3). Deterministic given the vectors:
 *   score(bench) = max dot(qVec, exemplar) + 0.05 if a keyword or mentioned ID matches
 *   best < threshold → General · best − second < margin → General · else best
 */
import { BENCHES, BENCH_ID_PREFIX, BENCH_KEYWORDS, CLERK_BOOST, EXEMPLARS, type Bench } from './clerk.exemplars';
import { dot } from './similarity';

export interface ExemplarVector {
  bench: Bench;
  text: string;
  vector: ArrayLike<number>;
}

export interface ClerkResult {
  bench: Bench;
  score: number;
  /** Boosted score per bench. */
  scores: Record<Bench, number>;
  boosted: Bench[];
  reason: 'best' | 'below-threshold' | 'small-margin';
}

export interface ClerkOptions {
  threshold: number;
  margin: number;
}

export function boostedBenches(question: string, mentionedIds: string[]): Bench[] {
  return BENCHES.filter((b) => {
    const kw = BENCH_KEYWORDS[b];
    const prefix = BENCH_ID_PREFIX[b];
    return (kw && kw.test(question)) || (prefix && mentionedIds.some((id) => id.startsWith(prefix)));
  });
}

export function routeQuestion(
  qVec: ArrayLike<number>,
  exemplars: ExemplarVector[],
  question: string,
  mentionedIds: string[],
  opts: ClerkOptions,
): ClerkResult {
  const boosted = boostedBenches(question, mentionedIds);
  const scores = Object.fromEntries(BENCHES.map((b) => [b, -Infinity])) as Record<Bench, number>;
  for (const e of exemplars) scores[e.bench] = Math.max(scores[e.bench], dot(qVec, e.vector));
  for (const b of BENCHES) {
    if (scores[b] === -Infinity) scores[b] = 0;
    if (boosted.includes(b)) scores[b] += CLERK_BOOST;
  }
  const ranked = [...BENCHES].sort((a, b) => scores[b] - scores[a]);
  const [best, second] = ranked;
  const score = scores[best];
  if (score < opts.threshold) return { bench: 'General', score, scores, boosted, reason: 'below-threshold' };
  if (best !== 'General' && score - scores[second] < opts.margin) return { bench: 'General', score, scores, boosted, reason: 'small-margin' };
  return { bench: best, score, scores, boosted, reason: 'best' };
}

/** Exemplar texts in a stable order, for embedding once per session. */
export function exemplarList(): { bench: Bench; text: string }[] {
  return BENCHES.flatMap((bench) => EXEMPLARS[bench].map((text) => ({ bench, text })));
}

let cache: { modelId: string; vectors: Promise<ExemplarVector[]> } | undefined;

/** Embeds the exemplars once per embedding model and session. */
export function exemplarVectors(modelId: string, embedQueries: (texts: string[]) => Promise<ArrayLike<number>[]>): Promise<ExemplarVector[]> {
  if (cache?.modelId !== modelId) {
    const list = exemplarList();
    const vectors = embedQueries(list.map((e) => e.text)).then((vs) => list.map((e, i) => ({ ...e, vector: vs[i] })));
    vectors.catch(() => {
      if (cache?.vectors === vectors) cache = undefined; // retry next time
    });
    cache = { modelId, vectors };
  }
  return cache.vectors;
}

export function resetExemplarCache() {
  cache = undefined;
}
