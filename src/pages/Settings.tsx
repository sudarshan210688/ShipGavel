import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ConfigError, OFFLINE_PRESET, loadConfigLayers, settingsLayerFor, type AppConfig, type ConfigLayers } from '../inference/config';
import { buildExport, exportFileName } from '../lib/exportImport';
import { downloadText } from '../lib/download';
import type { ReleaseRecord } from '../lib/schemas';
import { getAppSettings, getRecord, getRelease, saveRecord, updateAppSettings } from '../lib/store';
import { btnLight, input } from '../theme/ui';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Badge } from '../components/ui/badge';
import { Alert } from '../components/ui/alert';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { toast } from '../components/ui/toaster';

type NumKey = 'inferredThreshold' | 'clerkThreshold' | 'clerkMargin' | 'recordThreshold' | 'caseFileThreshold' | 'evidenceOk' | 'evidenceWeak';

const THRESHOLDS: { key: NumKey; label: string; help: string; min: number; max: number }[] = [
  { key: 'clerkThreshold', label: 'Clerk threshold', help: 'Hearing: below this bench score the question goes to General.', min: 0.01, max: 1 },
  { key: 'clerkMargin', label: 'Clerk margin', help: 'Hearing: the best bench must lead the second by this much, else General.', min: 0, max: 0.99 },
  { key: 'recordThreshold', label: 'Record threshold', help: 'Hearing: similarity needed to reuse a saved answer (ID, keyword and status checks also apply).', min: 0.01, max: 1 },
  { key: 'caseFileThreshold', label: 'Case File threshold', help: 'Hearing: similarity needed to recall a Case File entry into an answer.', min: 0.01, max: 1 },
  { key: 'evidenceOk', label: 'Evidence: Supported', help: 'Sentence similarity for Supported.', min: 0.01, max: 1 },
  { key: 'evidenceWeak', label: 'Evidence: Weak support', help: 'Sentence similarity for Weak support; below it No evidence on record. Not higher than the Supported threshold.', min: 0.01, max: 1 },
  { key: 'inferredThreshold', label: 'Docket inference threshold', help: 'Docket: similarity for an unlinked test to count as inferred coverage.', min: 0.01, max: 1 },
];

/** Changing these needs a page reload (the runtime and models are loaded once per page). */
const RELOAD_KEYS = ['runtimeSource', 'modelSource', 'modelBaseUrl', 'allowNetworkFallback'] as const;

type Draft = Pick<AppConfig, NumKey | (typeof RELOAD_KEYS)[number]>;
const DRAFT_KEYS: (keyof Draft)[] = [...THRESHOLDS.map((t) => t.key), ...RELOAD_KEYS];
const pick = (c: AppConfig): Draft => Object.fromEntries(DRAFT_KEYS.map((k) => [k, c[k]])) as Draft;

function Field({ label, help, changed, onReset, children, id }: { label: string; help: string; changed: boolean; onReset: () => void; children: ReactNode; id: string }) {
  return (
    <div className="grid grid-cols-1 gap-1.5 border-t border-slate-100 py-3 first:border-t-0 sm:grid-cols-[15rem_1fr_auto] sm:items-start">
      <label htmlFor={id} className="pt-2 font-semibold">
        {label}
      </label>
      <div>
        {children}
        <p className="mt-1 text-xs text-muted" id={`${id}-help`}>
          {help}
        </p>
      </div>
      <div className="pt-1.5">
        {changed ? (
          <Button size="sm" variant="secondary" onClick={onReset} aria-label={`Reset ${label}`}>
            Reset
          </Button>
        ) : (
          <Badge tone="neutral">Default</Badge>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const [layers, setLayers] = useState<ConfigLayers | undefined>();
  const [draft, setDraft] = useState<Draft | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<{ ok: boolean; text: string; reload?: boolean } | undefined>();
  const [release, setRelease] = useState<ReleaseRecord | undefined>();
  const [recordCount, setRecordCount] = useState(0);
  const [confirm, setConfirm] = useState<'clear' | 'reset' | undefined>();

  useEffect(() => {
    let alive = true;
    (async () => {
      const l = await loadConfigLayers();
      const { activeReleaseId } = await getAppSettings();
      const rec = activeReleaseId ? await getRelease(activeReleaseId) : undefined;
      const count = rec ? (await getRecord(rec.id)).length : 0;
      if (!alive) return;
      setLayers(l);
      setDraft(pick(l.effective));
      setRelease(rec);
      setRecordCount(count);
    })().catch((e) => alive && setError(e instanceof ConfigError ? e.message : `Could not read settings: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, []);

  const saved = useMemo(() => (layers ? pick(layers.effective) : undefined), [layers]);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  const save = async (next: Draft = draft!) => {
    if (!layers) return;
    try {
      const { configLayer } = await getAppSettings();
      // keep keys this page does not edit (e.g. llmChain) that were saved earlier
      const others = Object.fromEntries(Object.entries(configLayer ?? {}).filter(([k]) => !DRAFT_KEYS.includes(k as keyof Draft)));
      const layer = { ...others, ...settingsLayerFor(layers.base, next) };
      await updateAppSettings({ configLayer: layer });
      const reload = RELOAD_KEYS.some((k) => next[k] !== layers.effective[k]);
      const l = await loadConfigLayers();
      setLayers(l);
      setDraft(pick(l.effective));
      setMessage({ ok: true, text: reload ? 'Saved. Reload the page to use the new sources.' : 'Saved. New questions and pages use these values.', reload });
      toast.success('Settings saved');
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const resetAll = async () => {
    if (!layers) return;
    await save(pick(layers.base));
  };

  const clearRecord = async () => {
    if (!release) return;
    await saveRecord(release.id, []);
    setRecordCount(0);
    setMessage({ ok: true, text: `Saved answers cleared for ${release.name}.` });
    toast.success('Saved answers cleared');
  };

  const exportRelease = async () => {
    if (!release) return;
    downloadText(exportFileName(release), JSON.stringify(await buildExport(release.id)), 'application/json');
    toast.success('Release exported', { description: exportFileName(release) });
  };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setMessage(undefined);
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title="Settings"
        description={
          <>
            Thresholds, sources and data for this browser. Values saved here win over <code>public/config.json</code> and <code>.env</code>; Reset goes back to them.
          </>
        }
      />

      {error && <Alert tone="error" role="alert">{error}</Alert>}
      {!layers && !error && <p className="text-muted">Loading…</p>}

      {layers && draft && (
        <>
          <Card aria-label="Thresholds">
            <CardHeader title="Thresholds" description="Similarity scores from 0 to 1. Higher = stricter." />
            <div>
            {THRESHOLDS.map((t) => (
              <Field key={t.key} id={`set-${t.key}`} label={t.label} help={`${t.help} Default here: ${layers.base[t.key]}.`} changed={draft[t.key] !== layers.base[t.key]} onReset={() => set(t.key, layers.base[t.key])}>
                <input
                  id={`set-${t.key}`}
                  type="number"
                  step={0.01}
                  min={t.min}
                  max={t.max}
                  aria-describedby={`set-${t.key}-help`}
                  className={`${input} w-28`}
                  value={Number.isFinite(draft[t.key]) ? draft[t.key] : ''}
                  onChange={(e) => set(t.key, e.target.value === '' ? NaN : Number(e.target.value))}
                />
              </Field>
            ))}
            </div>
          </Card>

          <Card aria-label="Sources">
            <CardHeader
              title="Models and runtime"
              description="Changes here apply after a page reload."
              actions={
                <Button variant="secondary" onClick={() => setDraft({ ...draft, ...(OFFLINE_PRESET as Partial<Draft>) })}>
                  Offline preset
                </Button>
              }
            />
            <div>
            <Field id="set-runtimeSource" label="Runtime" help="Where the LiteRT-LM runtime comes from." changed={draft.runtimeSource !== layers.base.runtimeSource} onReset={() => set('runtimeSource', layers.base.runtimeSource)}>
              <select id="set-runtimeSource" className={input} value={draft.runtimeSource} onChange={(e) => set('runtimeSource', e.target.value as Draft['runtimeSource'])}>
                <option value="cdn">CDN (jsDelivr, needs internet)</option>
                <option value="local">Local (wasm/ next to the app)</option>
              </select>
            </Field>
            <Field id="set-modelSource" label="Models" help="Where the model files come from." changed={draft.modelSource !== layers.base.modelSource} onReset={() => set('modelSource', layers.base.modelSource)}>
              <select id="set-modelSource" className={input} value={draft.modelSource} onChange={(e) => set('modelSource', e.target.value as Draft['modelSource'])}>
                <option value="hf">Hugging Face (kept in browser storage)</option>
                <option value="local">Local folder (models/ next to the app)</option>
                <option value="file">Pick files on the Loader page</option>
              </select>
            </Field>
            <Field id="set-modelBaseUrl" label="Local models folder" help="URL of the local models folder (Local source)." changed={draft.modelBaseUrl !== layers.base.modelBaseUrl} onReset={() => set('modelBaseUrl', layers.base.modelBaseUrl)}>
              <input id="set-modelBaseUrl" className={`${input} w-64`} value={draft.modelBaseUrl} onChange={(e) => set('modelBaseUrl', e.target.value)} />
            </Field>
            <Field id="set-allowNetworkFallback" label="Network fallback" help="Off = strict offline: a missing local file or runtime is an error, never a download." changed={draft.allowNetworkFallback !== layers.base.allowNetworkFallback} onReset={() => set('allowNetworkFallback', layers.base.allowNetworkFallback)}>
              <label className="flex items-center gap-2 pt-2 text-sm">
                <input id="set-allowNetworkFallback" className="size-4 accent-navy" type="checkbox" checked={draft.allowNetworkFallback} onChange={(e) => set('allowNetworkFallback', e.target.checked)} />
                Allow downloads when a local file is missing
              </label>
            </Field>
            </div>
            <p className="text-xs text-muted">Offline preset sets local runtime, local models and strict offline in the form above — then Save.</p>
            <p className="text-xs text-muted">
              Language model chain: {layers.effective.llmChain.join(' → ')} · Embedding: {layers.effective.embedModel} (change in <code>.env</code> or <code>public/config.json</code>).
            </p>
          </Card>

          <div className="sticky bottom-0 z-10 -mx-2 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] backdrop-blur">
            <Button onClick={() => save()} disabled={!dirty} disabledReason="No changes to save">
              Save
            </Button>
            <Button variant="secondary" onClick={() => setDraft(saved)} disabled={!dirty}>
              Discard changes
            </Button>
            <Button variant="secondary" onClick={() => setConfirm('reset')} disabled={Object.keys(layers.settings).length === 0 && !dirty}>
              Reset all to .env / config.json
            </Button>
            {dirty && <Badge tone="warning" icon="warn">Unsaved changes</Badge>}
          </div>
          {message && (
            <Alert tone={message.ok ? 'success' : 'error'}>
              {message.text}{' '}
              {message.reload && (
                <Button size="sm" className="ml-2" onClick={() => location.reload()}>
                  Reload now
                </Button>
              )}
            </Alert>
          )}

          <Card aria-label="Data">
            <CardHeader title="Release data" />
            {!release ? (
              <Alert tone="info">
                No release filed yet.{' '}
                <Link to="/filing" className="font-medium underline">
                  File a release
                </Link>
                .
              </Alert>
            ) : (
              <>
                <p className="text-sm">
                  Current release: <strong>{release.name}</strong> · saved answers: {recordCount}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className="text-red-800" onClick={() => setConfirm('clear')} disabled={recordCount === 0} disabledReason="No saved answers">
                    Clear saved answers
                  </Button>
                  <Button variant="secondary" onClick={exportRelease}>
                    Export release (.json)
                  </Button>
                  <Link to="/filing" className={btnLight}>
                    Import a release (Filing)
                  </Link>
                  <Link to="/verdict#rules" className={btnLight}>
                    Verdict rules
                  </Link>
                </div>
              </>
            )}
          </Card>

          <ConfirmDialog
            open={confirm === 'clear'}
            onOpenChange={(o) => !o && setConfirm(undefined)}
            title="Clear saved answers?"
            description={`${recordCount} saved answer(s) for ${release?.name ?? 'this release'} will be removed. The Case File and Hearing log stay.`}
            confirmLabel="Clear answers"
            destructive
            onConfirm={() => {
              setConfirm(undefined);
              void clearRecord();
            }}
          />
          <ConfirmDialog
            open={confirm === 'reset'}
            onOpenChange={(o) => !o && setConfirm(undefined)}
            title="Reset all settings?"
            description="Every value saved on this page is removed; .env and public/config.json apply again."
            confirmLabel="Reset all"
            destructive
            onConfirm={() => {
              setConfirm(undefined);
              void resetAll();
            }}
          />
        </>
      )}
    </section>
  );
}
