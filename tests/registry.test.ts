import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMBED_PREFIX, MODELS, UnknownModelError, huggingFaceUrl, resolveModel } from '../src/inference/registry';
import { InferenceClient } from '../src/inference/inferenceClient';
import { DEFAULT_CONFIG } from '../src/inference/config';
import { LITERT_VERSION } from '../src/inference/runtime';

describe('model registry', () => {
  it('resolves known IDs to -web browser files', () => {
    const e2b = resolveModel('gemma-4-E2B', 'llm');
    expect(e2b.file).toBe('gemma-4-E2B-it-web.litertlm');
    expect(huggingFaceUrl(e2b)).toBe(
      'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-web.litertlm',
    );
    expect(resolveModel('embeddinggemma-2-740m', 'embedding').file).toBe('embeddinggemma-2-740m.litertlm');
  });

  it('throws on unknown IDs', () => {
    expect(() => resolveModel('gemma-4-31B')).toThrow(UnknownModelError);
  });

  it('has unique IDs and no chip-specific files', () => {
    expect(new Set(MODELS.map((m) => m.id)).size).toBe(MODELS.length);
    for (const m of MODELS) expect(m.file).not.toMatch(/Tensor|Qualcomm|Intel|MediaTek|NPU|\.task$/);
  });

  it('defines query and document prefixes', () => {
    expect(EMBED_PREFIX.query).toBe('task: search query | text: ');
    expect(EMBED_PREFIX.doc).toBe('task: search result | text: ');
  });

  it('builds a load plan with overrides', () => {
    const plan = InferenceClient.planFrom({ ...DEFAULT_CONFIG, modelUrlOverrides: { 'gemma-4-E4B': 'https://example.invalid/x' } });
    expect(plan.llm.map((c) => c.modelId)).toEqual(['gemma-4-E4B', 'gemma-4-E2B']);
    expect(plan.llm[0].url).toBe('https://example.invalid/x');
    expect(plan.llm[1].url).toContain('gemma-4-E2B-it-web.litertlm');
    expect(plan.embed.modelId).toBe('embeddinggemma-2-740m');
  });

  it('pins the CDN runtime version to the installed package version', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
    expect(pkg.dependencies['@litert-lm/core']).toBe(LITERT_VERSION);
  });
});
