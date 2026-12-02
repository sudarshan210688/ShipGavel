// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, OFFLINE_PRESET, envLayer, isOfflinePreset, parseLayer, resolveConfig, withOfflinePreset } from '../src/inference/config';
import { InferenceClient, localModelUrl } from '../src/inference/inferenceClient';
import { localFilesPresent } from '../src/inference/autoLoad';
import { openModel } from '../src/inference/modelCache';
import { LITERT_VERSION } from '../src/inference/runtime';
import { externalRequests } from '../src/pages/Loader';

const offline = () => resolveConfig(parseLayer(OFFLINE_PRESET, 'Settings'));

describe('Offline preset', () => {
  it('sets local runtime, local models and strict offline in one layer', () => {
    expect(OFFLINE_PRESET).toEqual({ runtimeSource: 'local', modelSource: 'local', allowNetworkFallback: false });
    expect(isOfflinePreset(offline())).toBe(true);
    expect(isOfflinePreset(DEFAULT_CONFIG)).toBe(false);
  });

  it('wins over .env and config.json (Settings layer) and can be removed again', () => {
    const env = envLayer({ VITE_MODEL_SOURCE: 'hf', VITE_RUNTIME_SOURCE: 'cdn', VITE_ALLOW_NETWORK_FALLBACK: 'true' });
    const json = parseLayer({ modelSource: 'hf', loadTimeoutMs: 5000 }, 'config.json');
    const settings = withOfflinePreset({ recordThreshold: 0.85 }, true);
    expect(settings).toEqual({ recordThreshold: 0.85, ...OFFLINE_PRESET });
    const c = resolveConfig(env, json, settings);
    expect([c.runtimeSource, c.modelSource, c.allowNetworkFallback, c.loadTimeoutMs, c.recordThreshold]).toEqual(['local', 'local', false, 5000, 0.85]);
    const off = withOfflinePreset(settings, false);
    expect(off).toEqual({ recordThreshold: 0.85 });
    expect(resolveConfig(env, json, off).modelSource).toBe('hf');
  });

  it('reads VITE_MODEL_BASE_URL and VITE_ALLOW_NETWORK_FALLBACK', () => {
    const c = resolveConfig(envLayer({ VITE_MODEL_BASE_URL: '/pendrive/models', VITE_ALLOW_NETWORK_FALLBACK: 'true', VITE_MODEL_SOURCE: 'local', VITE_RUNTIME_SOURCE: 'local' }));
    expect([c.modelBaseUrl, c.allowNetworkFallback, c.modelSource, c.runtimeSource]).toEqual(['/pendrive/models', true, 'local', 'local']);
    expect(() => envLayer({ VITE_ALLOW_NETWORK_FALLBACK: 'maybe' })).toThrow(/allowNetworkFallback/);
    expect(() => envLayer({ VITE_MODEL_SOURCE: 'pendrive' })).toThrow(/modelSource/);
    expect(DEFAULT_CONFIG.allowNetworkFallback).toBe(false);
  });
});

describe('load plan per source', () => {
  it('local + strict: local URLs, not cached, no Hugging Face fallback', () => {
    const plan = InferenceClient.planFrom({ ...offline(), llmChain: ['gemma-4-E2B'] });
    expect(plan.embed).toEqual({ modelId: 'embeddinggemma-2-740m', url: '/models/embeddinggemma-2-740m.litertlm', fileName: 'embeddinggemma-2-740m.litertlm', cache: false, fallbackUrl: undefined });
    expect(plan.llm[0].url).toBe('/models/gemma-4-E2B-it-web.litertlm');
    expect(JSON.stringify(plan)).not.toContain('huggingface.co');
  });

  it('local + network fallback allowed: Hugging Face as fallback only', () => {
    const plan = InferenceClient.planFrom({ ...offline(), allowNetworkFallback: true });
    expect(plan.embed.url).toBe('/models/embeddinggemma-2-740m.litertlm');
    expect(plan.embed.fallbackUrl).toMatch(/^https:\/\/huggingface\.co\/.+embeddinggemma-2-740m\.litertlm$/);
  });

  it('file: uses the picked files', () => {
    const blob = new Blob(['model']);
    const plan = InferenceClient.planFrom({ ...DEFAULT_CONFIG, modelSource: 'file', llmChain: ['gemma-4-E2B'] }, { 'embeddinggemma-2-740m': blob });
    expect(plan.embed.file).toBe(blob);
    expect(plan.llm[0].file).toBeUndefined();
  });

  it('hf (default): Hugging Face URLs, cached', () => {
    const plan = InferenceClient.planFrom(DEFAULT_CONFIG);
    expect(plan.embed.url).toMatch(/^https:\/\/huggingface\.co\//);
    expect(plan.embed.cache).toBeUndefined();
  });

  it('joins the base URL with or without a trailing slash', () => {
    expect(localModelUrl('/models', 'a.litertlm')).toBe('/models/a.litertlm');
    expect(localModelUrl('/models/', 'a.litertlm')).toBe('/models/a.litertlm');
  });
});

describe('strict offline when a local file is missing', () => {
  it('names the missing file and makes no network request', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response('Not found', { status: 404, statusText: 'File not found' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(openModel({ url: 'http://localhost:8000/models/gemma-4-E2B-it-web.litertlm', fileName: 'gemma-4-E2B-it-web.litertlm', cache: false }, () => {})).rejects.toThrow(
      /Model file missing: gemma-4-E2B-it-web\.litertlm \(404 File not found at http:\/\/localhost:8000\/models\/gemma-4-E2B-it-web\.litertlm\)\. Copy it into the models folder/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toMatch(/^http:\/\/localhost/);
    vi.unstubAllGlobals();
  });

  it('treats a dev server index.html answer as missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })));
    await expect(openModel({ url: '/models/x.litertlm', fileName: 'x.litertlm', cache: false }, () => {})).rejects.toThrow(/x\.litertlm \(not found/);
    vi.unstubAllGlobals();
  });

  it('streams a present local file and a picked file without caching', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-length': '3' } })));
    const progress: string[] = [];
    const stream = await openModel({ url: '/models/x.litertlm', cache: false }, (p) => progress.push(`${p.phase}:${p.loadedBytes}`));
    expect((await new Response(stream).arrayBuffer()).byteLength).toBe(3);
    expect(progress.at(-1)).toBe('read:3');
    vi.unstubAllGlobals();
    const fromFile = await openModel({ url: 'file:x', file: new Blob([new Uint8Array(5)]) }, () => {});
    expect((await new Response(fromFile).arrayBuffer()).byteLength).toBe(5);
    await expect(openModel({ url: 'file:x.litertlm', fileName: 'x.litertlm', cache: false }, () => {})).rejects.toThrow('No file picked for x.litertlm');
  });

  it('auto-loads local models only when every file answers', async () => {
    const plan = InferenceClient.planFrom({ ...offline(), llmChain: ['gemma-4-E2B'] });
    const ok = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 200, headers: { 'content-type': 'application/octet-stream' } }));
    expect(await localFilesPresent(plan, ok as unknown as typeof fetch)).toBe(true);
    expect(ok.mock.calls.every((c) => c[1]?.method === 'HEAD')).toBe(true);
    const oneMissing = vi.fn(async (url: string) => new Response(null, { status: url.includes('gemma-4-E2B') ? 404 : 200 }));
    expect(await localFilesPresent(plan, oneMissing as unknown as typeof fetch)).toBe(false);
  });
});

describe('self-check and packaging', () => {
  it('counts only requests that left this origin', () => {
    expect(
      externalRequests(
        ['http://localhost:8000/wasm/a.wasm', 'http://localhost:8000/models/m.litertlm', 'data:x', 'blob:http://localhost:8000/1', 'https://cdn.jsdelivr.net/x.js', 'https://huggingface.co/m', 'https://cdn.jsdelivr.net/x.js'],
        'http://localhost:8000',
      ),
    ).toEqual(['https://cdn.jsdelivr.net/x.js', 'https://huggingface.co/m']);
  });

  it('copy-wasm script is pinned to the same LiteRT-LM version', () => {
    const script = readFileSync(resolve(__dirname, '../scripts/copy-wasm.mjs'), 'utf8');
    expect(script).toContain(`const PINNED = '${LITERT_VERSION}'`);
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
    expect(pkg.scripts.build).toMatch(/^node scripts\/copy-wasm\.mjs && /);
  });
});
