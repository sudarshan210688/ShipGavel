import { describe, expect, it } from 'vitest';
import { WorkerIn, WorkerOut } from '../src/inference/schemas';
import { estimateTokens } from '../src/inference/tokens';

describe('worker message schemas', () => {
  it('accepts valid inbound messages', () => {
    const plan = {
      embed: { modelId: 'embeddinggemma-2-740m', url: 'https://x/e' },
      llm: [{ modelId: 'gemma-4-E2B', url: 'https://x/l' }],
      backends: ['webgpu', 'cpu'],
      timeoutMs: 1000,
      maxNumTokens: 8192,
    };
    for (const m of [
      { type: 'init', id: '1', runtime: { source: 'cdn' } },
      { type: 'loadModels', id: '2', plan },
      { type: 'embed', id: '3', text: 'hi', kind: 'query' },
      { type: 'embedBatch', id: '4', texts: ['a', 'b'], kind: 'doc' },
      { type: 'generate', id: '5', prompt: 'hi', system: 'be brief', maxOutputTokens: 64 },
      { type: 'countTokens', id: '6', text: 'hello' },
      { type: 'cancel', id: '5' },
    ]) {
      expect(WorkerIn.safeParse(m).success, JSON.stringify(m)).toBe(true);
    }
  });

  it('rejects invalid inbound messages', () => {
    for (const m of [
      { type: 'nope', id: '1' },
      { type: 'embed', id: '1', text: 'hi', kind: 'other' },
      { type: 'generate', id: '1', prompt: '' },
      { type: 'loadModels', id: '1', plan: { embed: { modelId: 'x', url: 'y' }, llm: [], backends: ['webgpu'], timeoutMs: 1, maxNumTokens: 1 } },
      { type: 'init', id: '1', runtime: { source: 'pendrive' } },
      { type: 'loadModels', id: '1', plan: { embed: { modelId: 'x', url: 'y', file: 'not a blob' }, llm: [{ modelId: 'a', url: 'b' }], backends: ['webgpu'], timeoutMs: 1, maxNumTokens: 1 } },
    ]) {
      expect(WorkerIn.safeParse(m).success, JSON.stringify(m)).toBe(false);
    }
  });

  it('accepts the P8 sources: local runtime with fallback, local and picked-file models, resources', () => {
    expect(WorkerIn.safeParse({ type: 'init', id: '1', runtime: { source: 'local', fallback: false } }).success).toBe(true);
    const plan = {
      embed: { modelId: 'e', url: 'file:e.litertlm', fileName: 'e.litertlm', cache: false, file: new Blob(['x']) },
      llm: [{ modelId: 'a', url: 'http://localhost:8000/models/a.litertlm', fileName: 'a.litertlm', cache: false, fallbackUrl: 'https://huggingface.co/a' }],
      backends: ['webgpu'],
      timeoutMs: 1,
      maxNumTokens: 1,
    };
    expect(WorkerIn.safeParse({ type: 'loadModels', id: '1', plan }).success).toBe(true);
    expect(WorkerIn.safeParse({ type: 'resources', id: '1' }).success).toBe(true);
  });

  it('accepts outbound messages incl. Float32Array vectors', () => {
    expect(WorkerOut.safeParse({ type: 'embedding', id: '1', vector: new Float32Array([0.1]) }).success).toBe(true);
    expect(WorkerOut.safeParse({ type: 'embedding', id: '1', vector: [0.1] }).success).toBe(false);
    expect(
      WorkerOut.safeParse({
        type: 'loaded',
        id: '2',
        embed: { modelId: 'e', backend: 'webgpu' },
        llm: { modelId: 'l', backend: 'cpu' },
        fallbackReasons: [{ modelId: 'x', backend: 'webgpu', reason: 'OOM' }],
      }).success,
    ).toBe(true);
  });

  it('estimates tokens', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('a'.repeat(40))).toBe(10);
    expect(estimateTokens('a'.repeat(41))).toBe(11);
  });
});
