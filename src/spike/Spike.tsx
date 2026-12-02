import { useEffect, useState } from 'react';
import type { SpikeIn, SpikeOut } from './spike.worker';
import { LITERT_VERSION } from '../inference/runtime';

type Result = Extract<SpikeOut, { kind: 'result' }>;

const V7: Result = {
  kind: 'result',
  check: 'V7',
  status: 'PASS',
  detail: {
    note: 'Verified at build time in the cloud workspace: @langchain/langgraph 1.7.6 "/web" entry + MemorySaver builds with Vite 8.4.0 and runs in Chromium.',
  },
};

const CHECKS: Record<string, string> = {
  V1: 'LiteRT-LM runs inside a Web Worker',
  V2: 'Embedder + Gemma 4 E2B loaded together (GPU)',
  V3: 'CPU backend selectable from JS',
  V4: 'System prompt via conversation preface',
  V5: 'Local WASM path (no CDN request)',
  V6: 'getTokenCount() signature and chars/token',
  V7: 'LangGraph web entry works in Vite',
};

async function environment() {
  const env: Record<string, unknown> = {
    userAgent: navigator.userAgent,
    litertVersion: LITERT_VERSION,
    webgpu: 'gpu' in navigator,
    jspi: 'Suspending' in WebAssembly,
    crossOriginIsolated: self.crossOriginIsolated,
  };
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (adapter) {
      env.adapter = { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description };
      env.maxBufferSize = adapter.limits.maxBufferSize;
      env.maxStorageBufferBindingSize = adapter.limits.maxStorageBufferBindingSize;
    } else env.adapter = null;
  } catch (e) {
    env.adapterError = String(e);
  }
  try {
    const est = await navigator.storage.estimate();
    env.storage = { usageMB: Math.round((est.usage ?? 0) / 1e6), quotaMB: Math.round((est.quota ?? 0) / 1e6) };
  } catch {
    /* ignore */
  }
  return env;
}

function runInWorker(msg: SpikeIn, onLog: (t: string) => void, onResult: (r: Result) => void): Promise<void> {
  return new Promise((resolve) => {
    const w = new Worker(new URL('./spike.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<SpikeOut>) => {
      if (e.data.kind === 'log') onLog(e.data.text);
      else if (e.data.kind === 'result') onResult(e.data);
      else {
        w.terminate();
        resolve();
      }
    };
    w.onerror = (e) => {
      onLog(`Worker error: ${e.message}`);
      w.terminate();
      resolve();
    };
    w.postMessage(msg);
  });
}

export default function SpikePage() {
  const [env, setEnv] = useState<Record<string, unknown>>({});
  const [results, setResults] = useState<Record<string, Result>>({ V7 });
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [llmCpu, setLlmCpu] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    environment().then(setEnv);
  }, []);

  const addLog = (t: string) => setLog((l) => [...l.slice(-200), `${new Date().toLocaleTimeString()}  ${t}`]);
  const addResult = (r: Result) => setResults((s) => ({ ...s, [r.check]: r }));

  const run = async (msgs: SpikeIn[]) => {
    setBusy(true);
    for (const m of msgs) {
      addLog(`— start run: ${m.run}`);
      await runInWorker(m, addLog, addResult);
      addLog(`— end run: ${m.run}`);
    }
    setBusy(false);
  };

  const gpu: SpikeIn = { run: 'gpu' };
  const cpu: SpikeIn = { run: 'cpu', llmCpu };
  const local: SpikeIn = { run: 'local', wasmPath: '/node_modules/@litert-lm/core/wasm/' };

  const report = JSON.stringify(
    {
      report: 'ShipGavel P1 spike',
      at: new Date().toISOString(),
      environment: env,
      results: Object.keys(CHECKS).map((k) => ({ check: k, name: CHECKS[k], status: results[k]?.status ?? 'NOT RUN', detail: results[k]?.detail ?? {} })),
    },
    null,
    2,
  );

  const btn =
    'rounded bg-navy px-4 py-2 text-sm font-medium text-parchment hover:bg-navy-deep disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass';

  return (
    <section className="space-y-6">
      <div>
        <h1 className="font-display text-3xl text-navy">P1 Spike (dev only)</h1>
        <p className="text-ink/80">
          Checks the LiteRT-LM.js assumptions on this machine. First run downloads about 2.5 GB (EmbeddingGemma 2 + Gemma 4 E2B) into browser storage; later runs and the Loader reuse it.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button className={btn} disabled={busy} onClick={() => run([gpu, cpu, local])}>Run all</button>
        <button className={btn} disabled={busy} onClick={() => run([gpu])}>GPU: V1 V2 V4 V6</button>
        <button className={btn} disabled={busy} onClick={() => run([cpu])}>CPU: V3</button>
        <button className={btn} disabled={busy} onClick={() => run([local])}>Local WASM: V5</button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={llmCpu} onChange={(e) => setLlmCpu(e.target.checked)} disabled={busy} />
          Also try Gemma on CPU in V3 (slow)
        </label>
      </div>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-brass text-left">
            <th className="py-2 pr-4">Check</th>
            <th className="py-2 pr-4">What</th>
            <th className="py-2">Result</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(CHECKS).map(([k, name]) => {
            const r = results[k];
            return (
              <tr key={k} className="border-b border-brass-light align-top">
                <td className="py-2 pr-4 font-medium">{k}</td>
                <td className="py-2 pr-4">{name}</td>
                <td className="py-2">
                  {r ? (
                    <span className={r.status === 'PASS' ? 'text-verdict-go' : 'text-verdict-nogo'}>
                      {r.status === 'PASS' ? '✅ PASS' : '❌ FAIL'}
                    </span>
                  ) : (
                    <span className="text-ink/70">— not run</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-xl text-navy">Report</h2>
          <button
            className={btn}
            onClick={async () => {
              await navigator.clipboard.writeText(report);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          >
            {copied ? 'Copied' : 'Copy report'}
          </button>
        </div>
        <pre className="max-h-96 overflow-auto rounded border border-brass bg-white/60 p-3 text-xs">{report}</pre>
      </div>

      <div className="space-y-2">
        <h2 className="font-display text-xl text-navy">Log</h2>
        <pre className="max-h-64 overflow-auto rounded border border-brass-light bg-white/40 p-3 text-xs">{log.join('\n') || '—'}</pre>
      </div>
    </section>
  );
}
