import { z } from 'zod';
import { BackendName } from './schemas';
import { resolveModel } from './registry';
import { getAppSettings } from '../lib/store';

/**
 * Config layers (highest priority first):
 *   Settings (IndexedDB)  >  public/config.json  >  .env (VITE_*)  >  defaults
 * The Settings page that edits the top layer arrives in P9.
 */

export const AppConfig = z.object({
  llmChain: z.array(z.string().min(1)).min(1),
  embedModel: z.string().min(1),
  /** hf = Hugging Face (cached in the browser) · local = files under modelBaseUrl · file = picked from disk. */
  modelSource: z.enum(['hf', 'local', 'file']),
  /** cdn = jsDelivr · local = /wasm/ copied at build time. */
  runtimeSource: z.enum(['cdn', 'local']),
  /** Where local model files are served (local source). */
  modelBaseUrl: z.string().min(1),
  /** Offline mode: false = never fall back to the network when a local file is missing. */
  allowNetworkFallback: z.boolean(),
  backendChain: z.array(BackendName).min(1),
  loadTimeoutMs: z.number().int().positive(),
  maxNumTokens: z.number().int().positive(),
  /** Docket: minimum similarity for an unlinked test to count as inferred coverage (0–1]. */
  inferredThreshold: z.number().gt(0).lte(1),
  /** Clerk: minimum bench score; below it the question goes to General (0–1]. */
  clerkThreshold: z.number().gt(0).lte(1),
  /** Clerk: minimum lead of the best bench over the second; smaller → General [0–1). */
  clerkMargin: z.number().gte(0).lt(1),
  /** Record: minimum question similarity to reuse a saved answer (0–1]. */
  recordThreshold: z.number().gt(0).lte(1),
  /** Case File: minimum similarity for an entry to be recalled into an answer (0–1]. */
  caseFileThreshold: z.number().gt(0).lte(1),
  /** Evidence: sentence similarity for ✅ supported (0–1]. */
  evidenceOk: z.number().gt(0).lte(1),
  /** Evidence: sentence similarity for ⚠ weak; below it ❌ (0–1], must be ≤ evidenceOk. */
  evidenceWeak: z.number().gt(0).lte(1),
  /** Optional per-model URL overrides (e.g. to test fallback with an unreachable URL). */
  modelUrlOverrides: z.record(z.string(), z.string().min(1)),
});
export type AppConfig = z.infer<typeof AppConfig>;

export const DEFAULT_CONFIG: AppConfig = {
  llmChain: ['gemma-4-E4B', 'gemma-4-E2B'],
  embedModel: 'embeddinggemma-2-740m',
  modelSource: 'hf',
  runtimeSource: 'cdn',
  modelBaseUrl: '/models/',
  allowNetworkFallback: false,
  backendChain: ['webgpu', 'cpu'],
  loadTimeoutMs: 180_000,
  maxNumTokens: 8192,
  inferredThreshold: 0.75,
  clerkThreshold: 0.55,
  clerkMargin: 0.03,
  recordThreshold: 0.92,
  caseFileThreshold: 0.5,
  evidenceOk: 0.75,
  evidenceWeak: 0.6,
  modelUrlOverrides: {},
};

/** A partial layer: any subset of keys. */
export const ConfigLayer = AppConfig.partial().strict();
export type ConfigLayer = z.infer<typeof ConfigLayer>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const list = (v: string) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Reads the VITE_* variables into a partial layer. Blank values are ignored. */
export function envLayer(env: Record<string, string | boolean | undefined>): ConfigLayer {
  const get = (k: string) => {
    const v = env[k];
    return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
  };
  const layer: Record<string, unknown> = {};
  const llm = get('VITE_LLM_CHAIN');
  if (llm) layer.llmChain = list(llm);
  const embed = get('VITE_EMBED_MODEL');
  if (embed) layer.embedModel = embed;
  const src = get('VITE_MODEL_SOURCE');
  if (src) layer.modelSource = src;
  const rt = get('VITE_RUNTIME_SOURCE');
  if (rt) layer.runtimeSource = rt;
  const base = get('VITE_MODEL_BASE_URL');
  if (base) layer.modelBaseUrl = base;
  const fb = get('VITE_ALLOW_NETWORK_FALLBACK');
  if (fb) layer.allowNetworkFallback = fb === 'true' ? true : fb === 'false' ? false : fb;
  const be = get('VITE_BACKEND_CHAIN');
  if (be) layer.backendChain = list(be);
  const to = get('VITE_LOAD_TIMEOUT_MS');
  if (to) layer.loadTimeoutMs = Number(to);
  const th = get('VITE_INFERRED_THRESHOLD');
  if (th) layer.inferredThreshold = Number(th);
  const ct = get('VITE_CLERK_THRESHOLD');
  if (ct) layer.clerkThreshold = Number(ct);
  const cm = get('VITE_CLERK_MARGIN');
  if (cm) layer.clerkMargin = Number(cm);
  const rt2 = get('VITE_RECORD_THRESHOLD');
  if (rt2) layer.recordThreshold = Number(rt2);
  const cf = get('VITE_CASEFILE_THRESHOLD');
  if (cf) layer.caseFileThreshold = Number(cf);
  const eo = get('VITE_EVIDENCE_OK');
  if (eo) layer.evidenceOk = Number(eo);
  const ew = get('VITE_EVIDENCE_WEAK');
  if (ew) layer.evidenceWeak = Number(ew);
  return parseLayer(layer, '.env');
}

export function parseLayer(raw: unknown, name: string): ConfigLayer {
  if (raw === undefined || raw === null) return {};
  const result = ConfigLayer.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    throw new ConfigError(`Invalid ${name}: ${issues}`);
  }
  return result.data;
}

/** Merges layers (later wins) and validates model IDs against the registry. */
export function resolveConfig(...layers: ConfigLayer[]): AppConfig {
  const merged = AppConfig.parse(Object.assign({}, DEFAULT_CONFIG, ...layers));
  if (merged.evidenceWeak > merged.evidenceOk) {
    throw new ConfigError(`evidenceWeak (${merged.evidenceWeak}) must not be higher than evidenceOk (${merged.evidenceOk}).`);
  }
  try {
    merged.llmChain.forEach((id) => resolveModel(id, 'llm'));
    resolveModel(merged.embedModel, 'embedding');
    Object.keys(merged.modelUrlOverrides).forEach((id) => resolveModel(id));
  } catch (e) {
    throw new ConfigError((e as Error).message);
  }
  return merged;
}

export interface ConfigLayers {
  /** .env + config.json + defaults (what Settings → Reset returns to). */
  base: AppConfig;
  /** Values saved on the Settings page (this browser). */
  settings: ConfigLayer;
  /** What the app uses. */
  effective: AppConfig;
}

/** The layers separately, for the Settings page. */
export async function loadConfigLayers(): Promise<ConfigLayers> {
  let json: unknown = undefined;
  const res = await fetch(`${import.meta.env.BASE_URL}config.json`, { cache: 'no-store' });
  if (res.ok) {
    try {
      json = await res.json();
    } catch {
      throw new ConfigError('Invalid config.json: not valid JSON.');
    }
  }
  const env = envLayer(import.meta.env);
  const file = parseLayer(json, 'config.json');
  let settings: ConfigLayer = {};
  try {
    settings = parseLayer((await getAppSettings()).configLayer, 'Settings');
  } catch (e) {
    if (e instanceof ConfigError) throw e;
  }
  return { base: resolveConfig(env, file), settings, effective: resolveConfig(env, file, settings) };
}

/**
 * The Settings layer to store for a draft: only keys that differ from `base`, so .env and
 * config.json keep applying to everything not changed here. Throws ConfigError if invalid.
 */
export function settingsLayerFor(base: AppConfig, draft: Partial<AppConfig>): ConfigLayer {
  const layer: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(draft)) {
    if (JSON.stringify(v) !== JSON.stringify(base[k as keyof AppConfig])) layer[k] = v;
  }
  const parsed = parseLayer(layer, 'Settings');
  resolveConfig(base, parsed); // validates the combination (e.g. evidenceWeak ≤ evidenceOk, known model IDs)
  return parsed;
}

/** Browser helper: loads public/config.json (missing file = empty layer) and the Settings layer. */
export async function loadAppConfig(): Promise<AppConfig> {
  let json: unknown = undefined;
  const res = await fetch(`${import.meta.env.BASE_URL}config.json`, { cache: 'no-store' });
  if (res.ok) {
    try {
      json = await res.json();
    } catch {
      throw new ConfigError('Invalid config.json: not valid JSON.');
    }
  }
  let settingsLayer: unknown = undefined;
  try {
    settingsLayer = (await getAppSettings()).configLayer;
  } catch {
    settingsLayer = undefined; // storage unavailable: Settings layer is simply absent
  }
  return resolveConfig(envLayer(import.meta.env), parseLayer(json, 'config.json'), parseLayer(settingsLayer, 'Settings'));
}

/* ---------------- Offline mode (P8) ---------------- */

/** One click: local runtime, local models, strict offline (stored in the Settings layer). */
export const OFFLINE_PRESET: ConfigLayer = { runtimeSource: 'local', modelSource: 'local', allowNetworkFallback: false };
export const OFFLINE_KEYS = Object.keys(OFFLINE_PRESET) as (keyof ConfigLayer)[];

export function isOfflinePreset(c: Pick<AppConfig, 'runtimeSource' | 'modelSource' | 'allowNetworkFallback'>): boolean {
  return c.runtimeSource === 'local' && c.modelSource === 'local' && !c.allowNetworkFallback;
}

/** Settings layer with the Offline preset applied, or removed (back to config.json / .env / defaults). */
export function withOfflinePreset(layer: ConfigLayer | undefined, on: boolean): ConfigLayer {
  const rest = Object.fromEntries(Object.entries(layer ?? {}).filter(([k]) => !OFFLINE_KEYS.includes(k as keyof ConfigLayer))) as ConfigLayer;
  return on ? { ...rest, ...OFFLINE_PRESET } : rest;
}

