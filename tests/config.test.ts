import { describe, expect, it } from 'vitest';
import { ConfigError, DEFAULT_CONFIG, envLayer, parseLayer, resolveConfig } from '../src/inference/config';

describe('config layers', () => {
  it('uses defaults when no layer is given', () => {
    expect(resolveConfig()).toEqual(DEFAULT_CONFIG);
  });

  it('applies precedence: config.json > .env > defaults', () => {
    const env = envLayer({ VITE_LLM_CHAIN: 'gemma-4-E2B', VITE_LOAD_TIMEOUT_MS: '5000', VITE_EMBED_MODEL: '' });
    const json = parseLayer({ loadTimeoutMs: 9000 }, 'config.json');
    const c = resolveConfig(env, json);
    expect(c.llmChain).toEqual(['gemma-4-E2B']); // from .env
    expect(c.loadTimeoutMs).toBe(9000); // config.json wins over .env
    expect(c.embedModel).toBe(DEFAULT_CONFIG.embedModel); // blank .env value ignored
  });

  it('parses comma lists with spaces', () => {
    expect(envLayer({ VITE_BACKEND_CHAIN: ' webgpu , cpu ' }).backendChain).toEqual(['webgpu', 'cpu']);
  });

  it('rejects unknown keys and bad values in config.json', () => {
    expect(() => parseLayer({ llmChians: ['x'] }, 'config.json')).toThrow(ConfigError);
    expect(() => parseLayer({ backendChain: ['tpu'] }, 'config.json')).toThrow(/backendChain/);
    expect(() => parseLayer({ loadTimeoutMs: -1 }, 'config.json')).toThrow(ConfigError);
    expect(() => envLayer({ VITE_LOAD_TIMEOUT_MS: 'abc' })).toThrow(/\.env/);
  });

  it('rejects unknown model IDs before any download', () => {
    expect(() => resolveConfig(parseLayer({ llmChain: ['unknown-model'] }, 'config.json'))).toThrow(/Unknown model ID "unknown-model"/);
  });

  it('rejects a model of the wrong kind', () => {
    expect(() => resolveConfig(parseLayer({ embedModel: 'gemma-4-E2B' }, 'config.json'))).toThrow(/embedding model is required/);
  });

  it('accepts URL overrides only for known models', () => {
    const ok = resolveConfig(parseLayer({ modelUrlOverrides: { 'gemma-4-E4B': 'https://example.invalid/x.litertlm' } }, 'config.json'));
    expect(ok.modelUrlOverrides['gemma-4-E4B']).toContain('example.invalid');
    expect(() => resolveConfig(parseLayer({ modelUrlOverrides: { nope: 'x' } }, 'config.json'))).toThrow(ConfigError);
  });
});

describe('inferredThreshold', () => {
  it('defaults to 0.75', () => {
    expect(DEFAULT_CONFIG.inferredThreshold).toBe(0.75);
    expect(resolveConfig().inferredThreshold).toBe(0.75);
  });

  it('reads VITE_INFERRED_THRESHOLD from .env, below config.json', () => {
    expect(resolveConfig(envLayer({ VITE_INFERRED_THRESHOLD: '0.8' })).inferredThreshold).toBe(0.8);
    const json = parseLayer({ inferredThreshold: 0.7 }, 'config.json');
    expect(resolveConfig(envLayer({ VITE_INFERRED_THRESHOLD: '0.8' }), json).inferredThreshold).toBe(0.7);
  });

  it('rejects values outside (0, 1]', () => {
    expect(() => envLayer({ VITE_INFERRED_THRESHOLD: 'high' })).toThrow(/Invalid \.env: inferredThreshold/);
    expect(() => envLayer({ VITE_INFERRED_THRESHOLD: '1.5' })).toThrow(/inferredThreshold/);
    expect(() => parseLayer({ inferredThreshold: 0 }, 'config.json')).toThrow(/inferredThreshold/);
  });
});

describe('Settings layer', () => {
  it('has the highest priority', () => {
    const env = envLayer({ VITE_LOAD_TIMEOUT_MS: '5000' });
    const json = parseLayer({ loadTimeoutMs: 9000, llmChain: ['gemma-4-E2B'] }, 'config.json');
    const settings = parseLayer({ loadTimeoutMs: 1234 }, 'Settings');
    const c = resolveConfig(env, json, settings);
    expect(c.loadTimeoutMs).toBe(1234);
    expect(c.llmChain).toEqual(['gemma-4-E2B']);
  });

  it('treats a missing Settings layer as empty', () => {
    expect(parseLayer(undefined, 'Settings')).toEqual({});
  });
});

describe('Record and Case File thresholds', () => {
  it('default to 0.92 and 0.5 and read .env', () => {
    expect([DEFAULT_CONFIG.recordThreshold, DEFAULT_CONFIG.caseFileThreshold]).toEqual([0.92, 0.5]);
    const c = resolveConfig(envLayer({ VITE_RECORD_THRESHOLD: '0.88', VITE_CASEFILE_THRESHOLD: '0.7', VITE_CLERK_THRESHOLD: '0.6', VITE_CLERK_MARGIN: '0.05' }));
    expect([c.recordThreshold, c.caseFileThreshold, c.clerkThreshold, c.clerkMargin]).toEqual([0.88, 0.7, 0.6, 0.05]);
    expect(() => envLayer({ VITE_RECORD_THRESHOLD: '2' })).toThrow(/recordThreshold/);
    expect(() => envLayer({ VITE_CLERK_MARGIN: '1' })).toThrow(/clerkMargin/);
  });
});
