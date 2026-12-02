import { useEffect, useRef, useState } from 'react';
import { inferenceClient, useInferenceStatus } from '../inference/inferenceClient';
import { ConfigError, isOfflinePreset, loadAppConfig, withOfflinePreset, type AppConfig } from '../inference/config';
import { localModelUrl } from '../inference/inferenceClient';
import { getAppSettings, updateAppSettings } from '../lib/store';
import { btn, card, input } from '../theme/ui';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Badge } from '../components/ui/badge';
import { Alert } from '../components/ui/alert';
import { FileDrop } from '../components/ui/file-drop';
import { DataTable, type ColumnDef } from '../components/ui/data-table';
import { toast } from '../components/ui/toaster';
import { formatBytes, resolveModel } from '../inference/registry';
import { estimateTokens } from '../inference/tokens';

type GpuCheck =
  | { state: 'checking' }
  | { state: 'ok'; vendor: string; architecture: string }
  | { state: 'missing'; reason: string };

async function checkWebGpu(): Promise<GpuCheck> {
  if (!('gpu' in navigator) || !navigator.gpu) {
    return {
      state: 'missing',
      reason: self.isSecureContext
        ? 'This browser does not expose WebGPU.'
        : 'WebGPU needs a secure page. Open the app via http://localhost or https, not as a file.',
    };
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return { state: 'missing', reason: 'No GPU adapter available (GPU or driver may be blocklisted).' };
    return { state: 'ok', vendor: adapter.info.vendor || 'unknown', architecture: adapter.info.architecture || 'unknown' };
  } catch (e) {
    return { state: 'missing', reason: String(e) };
  }
}


function DevPanel() {
  const [embedText, setEmbedText] = useState('hello');
  const [embedResult, setEmbedResult] = useState('');
  const [prompt, setPrompt] = useState('Reply with OK');
  const [output, setOutput] = useState('');
  const [genState, setGenState] = useState('');
  const cancelRef = useRef<(() => void) | undefined>(undefined);
  const stopAt = useRef(0);

  const runEmbed = async () => {
    setEmbedResult('…');
    try {
      const t0 = performance.now();
      const v = await inferenceClient.embed(embedText, 'query');
      const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
      setEmbedResult(`length ${v.length} · norm ${norm.toFixed(4)} · ${Math.round(performance.now() - t0)} ms`);
    } catch (e) {
      setEmbedResult(`Error: ${(e as Error).message}`);
    }
  };

  const runPrefill = async () => {
    const block =
      'REQ-101 [Payments] (P1) Refund to original payment method within 5 working days. TC-2001 refund to card failed on 28 Nov. BUG-77 Critical open: refund fails for UPI. ';
    const evidence = Array.from({ length: 26 }, () => block).join('');
    const prompt = `${evidence}\n\nIn one sentence, what is the main release risk?`;
    const estTokens = estimateTokens(prompt);
    setOutput('');
    setGenState(`prefill test: ~${estTokens} tokens…`);
    const t0 = performance.now();
    let ttft = 0;
    const s = inferenceClient.stream(prompt, { maxOutputTokens: 48 });
    try {
      for await (const t of s.tokens) {
        if (!ttft) ttft = performance.now() - t0;
        setOutput((o) => o + t);
      }
      await s.result;
      setGenState(
        `prefill test: ~${estTokens} prompt tokens · first token after ${(ttft / 1000).toFixed(1)} s (≈ ${Math.round(estTokens / (ttft / 1000))} tokens/s prefill) · total ${((performance.now() - t0) / 1000).toFixed(1)} s`,
      );
    } catch (e) {
      setGenState(`Error: ${(e as Error).message}`);
    }
  };

  const runGenerate = async () => {
    setOutput('');
    setGenState('generating…');
    const t0 = performance.now();
    const s = inferenceClient.stream(prompt, { maxOutputTokens: 256 });
    cancelRef.current = () => {
      stopAt.current = performance.now();
      s.cancel();
    };
    try {
      for await (const t of s.tokens) setOutput((o) => o + t);
      const r = await s.result;
      setGenState(
        r.cancelled
          ? `stopped in ${Math.round(performance.now() - stopAt.current)} ms`
          : `done in ${Math.round(performance.now() - t0)} ms${r.tokenCount ? ` · ${r.tokenCount} tokens in conversation` : ''}`,
      );
    } catch (e) {
      setGenState(`Error: ${(e as Error).message}`);
    } finally {
      cancelRef.current = undefined;
    }
  };

  return (
    <div className={card}>
      <h2 className="font-display text-xl text-navy">Dev checks</h2>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="embed-text" className="text-sm">Embed test</label>
        <input id="embed-text" className={input} value={embedText} onChange={(e) => setEmbedText(e.target.value)} />
        <button className={btn} onClick={runEmbed}>Embed</button>
        <span className="text-sm">{embedResult}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="gen-prompt" className="text-sm">Generate test</label>
        <input id="gen-prompt" className={`${input} min-w-64`} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <button className={btn} onClick={runGenerate} disabled={!!cancelRef.current}>Generate</button>
        <button className={btn} onClick={() => cancelRef.current?.()}>Stop</button>
        <button className={btn} onClick={runPrefill}>Prefill test (~1,000 tokens)</button>
        <span className="text-sm">{genState}</span>
      </div>
      <pre className="min-h-12 whitespace-pre-wrap rounded-lg border border-line bg-parchment p-2 text-sm">{output}</pre>
    </div>
  );
}

/** Requests that left this machine: anything not on this page's origin (data:/blob: excluded). */
export function externalRequests(urls: string[], origin: string): string[] {
  return [...new Set(urls.filter((u) => !u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')))];
}

function OfflineCard({ config }: { config: AppConfig }) {
  const offline = isOfflinePreset(config);
  const [busy, setBusy] = useState(false);
  const apply = async (on: boolean) => {
    setBusy(true);
    const { configLayer } = await getAppSettings();
    await updateAppSettings({ configLayer: withOfflinePreset(configLayer, on) });
    location.reload(); // the runtime is loaded once per page: start clean with the new sources
  };
  const files = [config.embedModel, ...config.llmChain].map((id) => resolveModel(id));
  return (
    <Card aria-label="Offline mode">
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            Offline mode {offline ? <Badge tone="success" icon="check">ON</Badge> : <Badge tone="neutral">OFF</Badge>}
          </span>
        }
        description="Offline preset = local runtime + local models + no network fallback, saved in this browser. The page reloads to apply it."
        actions={
          <>
            <Button disabled={busy || offline} onClick={() => apply(true)}>
              Offline preset
            </Button>
            <Button variant="secondary" disabled={busy || !offline} onClick={() => apply(false)}>
              Back to online sources
            </Button>
          </>
        }
      />
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted">Runtime</dt>
          <dd>{config.runtimeSource === 'local' ? 'Local (wasm/ next to the app)' : 'CDN (jsDelivr)'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Models</dt>
          <dd>{config.modelSource === 'local' ? `Local (${localModelUrl(config.modelBaseUrl, '')})` : config.modelSource === 'file' ? 'Files picked on this page' : 'Hugging Face, kept in browser storage'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Network fallback</dt>
          <dd>{config.allowNetworkFallback ? 'Allowed (a missing local file is downloaded)' : 'Off — strict offline, nothing is downloaded'}</dd>
        </div>
      </dl>
      {(config.modelSource === 'local' || offline) && (
        <p className="text-xs text-muted">Expected files in the models folder: {files.map((f) => `${f.file} (${formatBytes(f.sizeBytes)})`).join(', ')}</p>
      )}
    </Card>
  );
}

function FilePickerCard({ config, busy }: { config: AppConfig; busy: boolean }) {
  const ids = [config.embedModel, ...config.llmChain];
  const [files, setFiles] = useState<Record<string, File>>({});
  const ready = !!files[config.embedModel] && config.llmChain.some((id) => files[id]);
  const set = (id: string, file?: File) =>
    setFiles((fs) => {
      const next = { ...fs };
      if (file) next[id] = file;
      else delete next[id];
      return next;
    });
  return (
    <Card aria-label="Load from files">
      <CardHeader
        title="Load from files on this computer"
        description="Pick the .litertlm files from any folder (for example a pendrive). They are read directly, not copied into browser storage, so pick them again after a reload."
      />
      <div className="grid gap-4 md:grid-cols-2">
        {ids.map((id) => {
          const m = resolveModel(id);
          const f = files[id];
          const nameOk = f?.name === m.file;
          return (
            <FileDrop
              key={id}
              id={`model-file-${id}`}
              label={m.label}
              sublabel={`${m.file} · about ${formatBytes(m.sizeBytes)}`}
              accept={{ 'application/octet-stream': ['.litertlm'] }}
              expect={m.file}
              hint="A .litertlm model file from a local folder or pendrive."
              compact
              file={f && { name: f.name, size: f.size }}
              status={f && (nameOk ? { tone: 'ok', text: 'Name matches the expected file' } : { tone: 'error', text: 'Not the expected file name — check it is the right model' })}
              onFile={(file) => set(id, file)}
              onRemove={() => set(id)}
              disabled={busy}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={busy || !ready}
          disabledReason={busy ? 'Models are loading' : 'Pick the embedding model and at least one language model'}
          onClick={() => inferenceClient.loadModels({ ...config, modelSource: 'file' }, { files })}
        >
          Load models from these files
        </Button>
        <span className="text-xs text-muted">The embedding model and at least one language model are needed.</span>
      </div>
    </Card>
  );
}

function SelfCheckCard() {
  const [result, setResult] = useState<{ total: number; external: string[] } | undefined>();
  const run = async () => {
    const main = (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => e.name);
    const worker = await inferenceClient.workerResources().catch(() => []);
    const all = [...main, ...worker];
    setResult({ total: all.length, external: externalRequests(all, location.origin) });
  };
  return (
    <Card aria-label="Self-check">
      <CardHeader
        title="Network self-check"
        description={`Lists every request this page and the AI worker made to anywhere other than ${location.origin}.`}
        actions={
          <Button variant="secondary" onClick={run}>
            Run self-check
          </Button>
        }
      />
      {result &&
        (result.external.length === 0 ? (
          <Alert tone="success">0 external requests ({result.total} requests, all to this machine).</Alert>
        ) : (
          <Alert tone="error" title={`${result.external.length} external request(s)`}>
            <ul className="list-disc pl-5 text-xs">
              {result.external.map((u) => (
                <li key={u} className="break-all">{u}</li>
              ))}
            </ul>
          </Alert>
        ))}
    </Card>
  );
}

interface ModelRow {
  role: string;
  model: string;
  backend: string;
  status: 'ready' | 'loading' | 'idle' | 'error';
  detail: string;
}

const MODEL_COLUMNS: ColumnDef<ModelRow>[] = [
  { accessorKey: 'role', header: 'Role' },
  { accessorKey: 'model', header: 'Model' },
  { accessorKey: 'backend', header: 'Backend' },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => {
      const s = row.original.status;
      return s === 'ready' ? (
        <Badge tone="success" icon="check">Ready</Badge>
      ) : s === 'loading' ? (
        <Badge tone="info">Loading</Badge>
      ) : s === 'error' ? (
        <Badge tone="danger" icon="x">Failed</Badge>
      ) : (
        <Badge tone="neutral">Not loaded</Badge>
      );
    },
  },
  { accessorKey: 'detail', header: 'Detail', enableSorting: false },
];

export default function LoaderPage() {
  const status = useInferenceStatus();
  const [gpu, setGpu] = useState<GpuCheck>({ state: 'checking' });
  const [config, setConfig] = useState<AppConfig | undefined>();
  const [configError, setConfigError] = useState<string | undefined>();
  const [storage, setStorage] = useState<string>('');

  useEffect(() => {
    checkWebGpu().then(setGpu);
    loadAppConfig()
      .then(setConfig)
      .catch((e) => setConfigError(e instanceof ConfigError ? e.message : `Could not read config: ${(e as Error).message}`));
    (async () => {
      try {
        const persisted = await navigator.storage.persisted();
        const est = await navigator.storage.estimate();
        setStorage(`${formatBytes(est.usage ?? 0)} used of ${formatBytes(est.quota ?? 0)} · persistent: ${persisted ? 'yes' : 'no'}`);
      } catch {
        setStorage('unavailable');
      }
    })();
  }, []);

  const prev = useRef(status.state);
  useEffect(() => {
    if (prev.current === 'loading' && status.state === 'ready') toast.success('Models ready', { description: `Loaded in ${(status.loadMs / 1000).toFixed(1)} s` });
    prev.current = status.state;
  }, [status]);

  const load = async () => {
    if (!config) return;
    try {
      await navigator.storage.persist();
    } catch {
      /* optional */
    }
    await inferenceClient.loadModels(config);
  };

  const modelRows: ModelRow[] = config
    ? [
        { role: 'Embedding', id: config.embedModel, loaded: status.state === 'ready' ? status.embed : undefined },
        { role: 'Language', id: status.state === 'ready' ? status.llm.modelId : config.llmChain[0], loaded: status.state === 'ready' ? status.llm : undefined },
      ].map(({ role, id, loaded }) => {
        const p = status.state === 'loading' ? status.progress[id] : undefined;
        const label = p ? (p.phase === 'download' ? 'Downloading' : p.phase === 'cache' ? 'Reading from storage' : p.phase === 'read' ? 'Reading the local file' : 'Initialising on device') : '';
        return {
          role,
          model: resolveModel(loaded?.modelId ?? id).label,
          backend: loaded?.backend ?? '—',
          status: status.state === 'ready' ? 'ready' : status.state === 'loading' ? 'loading' : status.state === 'error' ? 'error' : 'idle',
          detail: p ? `${label}${p.phase !== 'init' ? ` ${formatBytes(p.loadedBytes)}${p.totalBytes ? ` / ${formatBytes(p.totalBytes)}` : ''}` : ''}` : `about ${formatBytes(resolveModel(loaded?.modelId ?? id).sizeBytes)}`,
        };
      })
    : [];

  return (
    <section className="space-y-6">
      <PageHeader
        title="Loader"
        description="Load the in-browser models. Everything runs on this machine; nothing is sent anywhere."
        actions={
          <Button onClick={load} disabled={!config || status.state === 'loading'} disabledReason={status.state === 'loading' ? 'Models are loading' : 'Reading configuration'}>
            {status.state === 'ready' ? 'Reload models' : 'Load models'}
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="WebGPU" />
          {gpu.state === 'checking' && <p className="text-muted">Checking…</p>}
          {gpu.state === 'ok' && (
            <p className="flex flex-wrap items-center gap-2">
              <Badge tone="success" icon="check">Available</Badge>
              <span className="text-muted">{gpu.vendor} / {gpu.architecture}</span>
            </p>
          )}
          {gpu.state === 'missing' && (
            <Alert tone="error" role="alert" title={`Not available: ${gpu.reason}`}>
              <ul className="list-disc pl-5 text-[13px]">
                <li>Use the latest Chrome or Edge.</li>
                <li>Open the app via http://localhost or https (not by double-clicking the file).</li>
                <li>Check chrome://gpu — "WebGPU: Hardware accelerated" should be shown. Update the GPU driver if not.</li>
                <li>Without WebGPU, ShipGavel tries the CPU backend (much slower).</li>
              </ul>
            </Alert>
          )}
        </Card>

        <Card>
          <CardHeader title="Configuration" />
          {configError && <Alert tone="error" role="alert">{configError}</Alert>}
          {!config && !configError && <p className="text-muted">Reading configuration…</p>}
          {config && (
            <dl className="grid gap-y-1.5 text-[13px] sm:grid-cols-[9rem_1fr]">
              <dt className="text-muted">LLM chain</dt>
              <dd>{config.llmChain.map((id) => `${resolveModel(id).label} (${formatBytes(resolveModel(id).sizeBytes)})`).join(' → ')}</dd>
              <dt className="text-muted">Embedding</dt>
              <dd>{resolveModel(config.embedModel).label} ({formatBytes(resolveModel(config.embedModel).sizeBytes)})</dd>
              <dt className="text-muted">Backends</dt>
              <dd>{config.backendChain.join(' → ')}</dd>
              <dt className="text-muted">Sources</dt>
              <dd>Models: {config.modelSource} · Runtime: {config.runtimeSource}</dd>
              {Object.keys(config.modelUrlOverrides).length > 0 && (
                <>
                  <dt className="text-muted">URL overrides</dt>
                  <dd>{Object.keys(config.modelUrlOverrides).join(', ')}</dd>
                </>
              )}
              <dt className="text-muted">Browser storage</dt>
              <dd>{storage}</dd>
            </dl>
          )}
          <p className="text-xs text-muted">
            {config?.modelSource === 'local'
              ? 'Reads the model files from the local models folder; nothing is downloaded.'
              : 'First load downloads the models into browser storage; later loads read them from there.'}
          </p>
        </Card>
      </div>

      {config && (
        <Card aria-live="polite">
          <CardHeader
            title="Models"
            description={
              status.state === 'ready'
                ? `Loaded in ${(status.loadMs / 1000).toFixed(1)} s${status.auto ? ` — loaded automatically ${config.modelSource === 'local' ? 'from the local models folder' : 'from browser storage'}` : ''}`
                : status.state === 'loading'
                  ? Object.keys(status.progress).length === 0 ? 'Starting the runtime…' : 'Loading…'
                  : undefined
            }
          />
          <DataTable label="Models" columns={MODEL_COLUMNS} data={modelRows} />
          {status.state === 'loading' &&
            Object.values(status.progress).map((p) => {
              const pct = p.totalBytes ? Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100)) : undefined;
              return pct !== undefined && p.phase !== 'init' ? (
                <div key={p.modelId} className="space-y-1">
                  <div className="text-xs text-muted">{resolveModel(p.modelId).label}: {pct}%</div>
                  <div className="h-2 w-full rounded-full bg-slate-200" role="progressbar" aria-label={`${resolveModel(p.modelId).label} progress`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-2 rounded-full bg-navy" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              ) : null;
            })}
          {status.state === 'ready' && status.fallbackReasons.length > 0 && (
            <Alert tone="warning" title="Fallbacks">
              <ul className="list-disc pl-5 text-[13px]">
                {status.fallbackReasons.map((r, i) => (
                  <li key={i}>
                    {resolveModel(r.modelId).label} on {r.backend}: {r.reason}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          {status.state === 'error' && <Alert tone="error" role="alert">{status.message}</Alert>}
        </Card>
      )}

      {config && <FilePickerCard config={config} busy={status.state === 'loading'} />}
      {config && <OfflineCard config={config} />}

      <SelfCheckCard />

      {import.meta.env.DEV && status.state === 'ready' && <DevPanel />}
    </section>
  );
}
