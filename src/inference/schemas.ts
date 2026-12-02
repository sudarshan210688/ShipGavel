import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Worker message protocol (Architecture §8)                           */
/* ------------------------------------------------------------------ */

export const BackendName = z.enum(['webgpu', 'cpu']);
export type BackendName = z.infer<typeof BackendName>;

/** `fallback`: if the local runtime is missing, load it from the CDN (network fallback allowed). */
export const RuntimeSpec = z.object({ source: z.enum(['cdn', 'local']), fallback: z.boolean().optional() });

/**
 * A model to load (P8): from a URL (cached in Cache Storage when `cache`), or from a picked File.
 * `fallbackUrl` is tried only when the local file is missing and network fallback is allowed.
 */
export const ModelCandidate = z.object({
  modelId: z.string().min(1),
  url: z.string().min(1),
  fileName: z.string().optional(),
  cache: z.boolean().optional(),
  fallbackUrl: z.string().optional(),
  file: z.instanceof(Blob).optional(),
});
export type ModelCandidate = z.infer<typeof ModelCandidate>;

export const LoadPlan = z.object({
  embed: ModelCandidate,
  llm: z.array(ModelCandidate).min(1),
  backends: z.array(BackendName).min(1),
  timeoutMs: z.number().int().positive(),
  maxNumTokens: z.number().int().positive(),
});
export type LoadPlan = z.infer<typeof LoadPlan>;

export const EmbedKindSchema = z.enum(['query', 'doc']);

export const WorkerIn = z.discriminatedUnion('type', [
  z.object({ type: z.literal('init'), id: z.string(), runtime: RuntimeSpec }),
  z.object({ type: z.literal('loadModels'), id: z.string(), plan: LoadPlan }),
  z.object({ type: z.literal('embed'), id: z.string(), text: z.string(), kind: EmbedKindSchema }),
  z.object({
    type: z.literal('embedBatch'),
    id: z.string(),
    texts: z.array(z.string()),
    kind: EmbedKindSchema,
  }),
  z.object({
    type: z.literal('generate'),
    id: z.string(),
    prompt: z.string().min(1),
    system: z.string().optional(),
    maxOutputTokens: z.number().int().positive().optional(),
  }),
  z.object({ type: z.literal('countTokens'), id: z.string(), text: z.string() }),
  z.object({ type: z.literal('cancel'), id: z.string() }),
  /** Self-check (P8): URLs the worker requested (Resource Timing). */
  z.object({ type: z.literal('resources'), id: z.string() }),
]);
export type WorkerIn = z.infer<typeof WorkerIn>;

export const FallbackReason = z.object({
  modelId: z.string(),
  backend: BackendName,
  reason: z.string(),
});
export type FallbackReason = z.infer<typeof FallbackReason>;

export const LoadedModel = z.object({ modelId: z.string(), backend: BackendName });
export type LoadedModel = z.infer<typeof LoadedModel>;

export const ProgressPhase = z.enum(['download', 'cache', 'read', 'init']);

export const WorkerOut = z.discriminatedUnion('type', [
  z.object({ type: z.literal('resources'), id: z.string(), urls: z.array(z.string()) }),
  z.object({ type: z.literal('ready'), id: z.string() }),
  z.object({
    type: z.literal('progress'),
    id: z.string(),
    modelId: z.string(),
    phase: ProgressPhase,
    loadedBytes: z.number(),
    totalBytes: z.number().optional(),
  }),
  z.object({
    type: z.literal('loaded'),
    id: z.string(),
    embed: LoadedModel,
    llm: LoadedModel,
    fallbackReasons: z.array(FallbackReason),
  }),
  z.object({ type: z.literal('embedding'), id: z.string(), vector: z.instanceof(Float32Array) }),
  z.object({
    type: z.literal('embeddings'),
    id: z.string(),
    vectors: z.array(z.instanceof(Float32Array)),
  }),
  z.object({ type: z.literal('token'), id: z.string(), text: z.string() }),
  z.object({ type: z.literal('done'), id: z.string(), tokenCount: z.number().optional() }),
  z.object({ type: z.literal('count'), id: z.string(), count: z.number(), estimated: z.boolean() }),
  z.object({ type: z.literal('cancelled'), id: z.string() }),
  z.object({ type: z.literal('error'), id: z.string(), message: z.string() }),
]);
export type WorkerOut = z.infer<typeof WorkerOut>;
