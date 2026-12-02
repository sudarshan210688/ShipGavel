/**
 * Model registry: the only models ShipGavel will load.
 * Config refers to short IDs; this maps them to files on Hugging Face (litert-community).
 */
export type ModelKind = 'llm' | 'embedding';

export interface ModelEntry {
  id: string;
  kind: ModelKind;
  label: string;
  repo: string;
  /** Browser model file (the `-web` variant for LLMs). */
  file: string;
  /** Approximate download size in bytes (from the Hugging Face file listing). */
  sizeBytes: number;
}

const GB = 1_000_000_000;
const MB = 1_000_000;

export const MODELS: readonly ModelEntry[] = [
  {
    id: 'gemma-4-E2B',
    kind: 'llm',
    label: 'Gemma 4 E2B',
    repo: 'litert-community/gemma-4-E2B-it-litert-lm',
    file: 'gemma-4-E2B-it-web.litertlm',
    sizeBytes: 2.01 * GB,
  },
  {
    id: 'gemma-4-E4B',
    kind: 'llm',
    label: 'Gemma 4 E4B',
    repo: 'litert-community/gemma-4-E4B-it-litert-lm',
    file: 'gemma-4-E4B-it-web.litertlm',
    sizeBytes: 2.97 * GB,
  },
  {
    id: 'embeddinggemma-2-740m',
    kind: 'embedding',
    label: 'EmbeddingGemma 2 (740M)',
    repo: 'litert-community/embeddinggemma-2-740m-litert-lm',
    file: 'embeddinggemma-2-740m.litertlm',
    sizeBytes: 485 * MB,
  },
];

/** Task prefixes for EmbeddingGemma: queries vs. documents (rows, Case File, answer sentences). */
export const EMBED_PREFIX = {
  query: 'task: search query | text: ',
  doc: 'task: search result | text: ',
} as const;

export type EmbedKind = keyof typeof EMBED_PREFIX;

export class UnknownModelError extends Error {
  constructor(id: string) {
    super(`Unknown model ID "${id}". Known IDs: ${MODELS.map((m) => m.id).join(', ')}.`);
    this.name = 'UnknownModelError';
  }
}

export function resolveModel(id: string, kind?: ModelKind): ModelEntry {
  const entry = MODELS.find((m) => m.id === id);
  if (!entry) throw new UnknownModelError(id);
  if (kind && entry.kind !== kind) {
    throw new Error(`Model "${id}" is a ${entry.kind} model, but a ${kind} model is required here.`);
  }
  return entry;
}

/** Direct download URL on Hugging Face (no hf:// lookup needed). */
export function huggingFaceUrl(entry: ModelEntry): string {
  return `https://huggingface.co/${entry.repo}/resolve/main/${entry.file}`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return `${Math.round(bytes / 1000)} kB`;
}
