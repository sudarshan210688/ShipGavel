import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { inferenceClient, useInferenceStatus } from '../inference/inferenceClient';
import { loadAppConfig, type AppConfig } from '../inference/config';
import { validateRelease, type Issue, type ReleaseFiles, type ValidationResult } from '../lib/csv';
import { fileRelease, needsReindex, reindexRelease, type IndexProgress } from '../lib/indexer';
import { buildExport, exportFileName, importRelease, parseExport, type ReleaseExport } from '../lib/exportImport';
import { getAppSettings, getRelease } from '../lib/store';
import type { FileKind, ReleaseRecord } from '../lib/schemas';
import { input } from '../theme/ui';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Badge } from '../components/ui/badge';
import { Alert } from '../components/ui/alert';
import { FileDrop, type PickedFile } from '../components/ui/file-drop';
import { DataTable, type ColumnDef } from '../components/ui/data-table';
import { Stepper, type StepState } from '../components/ui/stepper';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { toast } from '../components/ui/toaster';
import { notifyDataChanged } from '../lib/events';

const KINDS: { kind: FileKind; label: string }[] = [
  { kind: 'requirements', label: 'Requirements' },
  { kind: 'tests', label: 'Test results' },
  { kind: 'defects', label: 'Defects' },
];

const SAMPLE_NAME = 'Northwind Pay R5';


type ReportRow = Issue & { level: 'Error' | 'Warning' };

const REPORT_COLUMNS: ColumnDef<ReportRow>[] = [
  {
    accessorKey: 'level',
    header: 'Level',
    cell: ({ row }) =>
      row.original.level === 'Error' ? (
        <Badge tone="danger" icon="x">Error</Badge>
      ) : (
        <Badge tone="warning" icon="warn">Warning</Badge>
      ),
  },
  { accessorFn: (r) => `${r.file}.csv`, id: 'file', header: 'File' },
  { accessorFn: (r) => r.row ?? '', id: 'row', header: 'Row' },
  { accessorFn: (r) => r.column ?? '', id: 'column', header: 'Column', cell: ({ getValue }) => <code className="text-xs">{String(getValue())}</code> },
  { accessorKey: 'message', header: 'Issue', enableSorting: false },
];

function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ProgressBar({ progress }: { progress: IndexProgress }) {
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 100;
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="text-[13px] text-muted">
        Indexing {progress.phase === 'rows' ? 'rows' : progress.phase === 'match' ? 'titles for the Docket' : 'Case File'}: {progress.done} / {progress.total} ({pct}%)
      </div>
      <div className="h-2 w-full rounded-full bg-slate-200" role="progressbar" aria-label="Indexing progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-2 rounded-full bg-navy" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function FilingPage() {
  const ai = useInferenceStatus();
  const modelsReady = ai.state === 'ready';
  const [config, setConfig] = useState<AppConfig | undefined>();
  const [release, setRelease] = useState<ReleaseRecord | undefined>();
  const [name, setName] = useState('');
  const [files, setFiles] = useState<Partial<ReleaseFiles>>({});
  const [fileNames, setFileNames] = useState<Partial<Record<FileKind, PickedFile>>>({});
  const [filed, setFiled] = useState(false);
  const [result, setResult] = useState<ValidationResult | undefined>();
  const [progress, setProgress] = useState<IndexProgress | undefined>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | undefined>();
  const [pendingImport, setPendingImport] = useState<ReleaseExport | undefined>();

  const refresh = useCallback(async (alive: () => boolean = () => true) => {
    const { activeReleaseId } = await getAppSettings();
    const rec = activeReleaseId ? await getRelease(activeReleaseId) : undefined;
    if (alive()) setRelease(rec);
  }, []);

  useEffect(() => {
    let alive = true; // ignore results that arrive after the page is left
    refresh(() => alive).catch((e) => alive && setMessage({ ok: false, text: `Browser storage unavailable: ${e instanceof Error ? e.message : String(e)}` }));
    loadAppConfig()
      .then((c) => alive && setConfig(c))
      .catch(() => alive && setConfig(undefined));
    return () => {
      alive = false;
    };
  }, [refresh]);

  // Current embedding model: the loaded one if models are ready, else the configured one.
  const embedModelId = ai.state === 'ready' ? ai.embed.modelId : config?.embedModel;
  const reindexNeeded = !!release && !!embedModelId && needsReindex(release, embedModelId);

  const onPick = async (kind: FileKind, file: File | undefined) => {
    setResult(undefined);
    setMessage(undefined);
    setFiled(false);
    if (!file) {
      setFiles((f) => ({ ...f, [kind]: undefined }));
      setFileNames((f) => ({ ...f, [kind]: undefined }));
      return;
    }
    const text = await file.text();
    setFiles((f) => ({ ...f, [kind]: text }));
    setFileNames((f) => ({ ...f, [kind]: { name: file.name, size: file.size } }));
  };

  const allPicked = KINDS.every(({ kind }) => typeof files[kind] === 'string');

  const validate = (input: Partial<ReleaseFiles> = files): ValidationResult | undefined => {
    if (!KINDS.every(({ kind }) => typeof input[kind] === 'string')) return undefined;
    const r = validateRelease(input as ReleaseFiles);
    setResult(r);
    return r;
  };

  const index = async (releaseName: string, input: Partial<ReleaseFiles>) => {
    setMessage(undefined);
    const r = validate(input);
    if (!r) return;
    if (r.errors.length) {
      setMessage({ ok: false, text: `Fix ${r.errors.length} error(s) before filing.` });
      return;
    }
    if (!releaseName.trim()) {
      setMessage({ ok: false, text: 'Enter a release name.' });
      return;
    }
    if (ai.state !== 'ready') {
      setMessage({ ok: false, text: 'Load the models first (Loader page): indexing needs the embedding model.' });
      return;
    }
    setBusy(true);
    try {
      const rec = await fileRelease({
        name: releaseName,
        rows: r.rows,
        embedModelId: ai.embed.modelId,
        embed: (texts) => inferenceClient.embedBatch(texts, 'doc'),
        onProgress: setProgress,
      });
      setRelease(rec);
      setFiled(true);
      setMessage({ ok: true, text: `Filed and indexed "${rec.name}".` });
      toast.success(`Filed and indexed "${rec.name}"`, { description: `${rec.counts.requirements} requirements · ${rec.counts.tests} tests · ${rec.counts.defects} defects` });
      notifyDataChanged();
    } catch (e) {
      setMessage({ ok: false, text: `Filing failed: ${(e as Error).message}` });
      await refresh();
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };

  const loadSample = async () => {
    setMessage(undefined);
    const base = `${import.meta.env.BASE_URL}samples/`;
    const texts = await Promise.all(KINDS.map(({ kind }) => fetch(`${base}${kind}.csv`).then((res) => res.text())));
    const input: ReleaseFiles = { requirements: texts[0], tests: texts[1], defects: texts[2] };
    setFiles(input);
    setFileNames(Object.fromEntries(KINDS.map(({ kind }, n) => [kind, { name: `${kind}.csv (sample)`, size: new Blob([texts[n]]).size }])));
    setName(SAMPLE_NAME);
    await index(SAMPLE_NAME, input);
  };

  const reindex = async () => {
    if (!release || ai.state !== 'ready') return;
    setBusy(true);
    setMessage(undefined);
    try {
      const rec = await reindexRelease(release.id, ai.embed.modelId, (texts) => inferenceClient.embedBatch(texts, 'doc'), setProgress);
      setRelease(rec);
      setMessage({ ok: true, text: `Re-indexed "${rec.name}".` });
      notifyDataChanged();
    } catch (e) {
      setMessage({ ok: false, text: `Re-index failed: ${(e as Error).message}` });
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };

  const doExport = async () => {
    if (!release) return;
    try {
      const name = exportFileName(release);
      downloadJson(name, await buildExport(release.id));
      toast.success('Release exported', { description: name });
    } catch (e) {
      setMessage({ ok: false, text: `Export failed: ${(e as Error).message}` });
    }
  };

  const onImportFile = async (file: File | undefined) => {
    setMessage(undefined);
    if (!file) return;
    try {
      const data = await parseExport(await file.text());
      if (await getRelease(data.release.id)) setPendingImport(data);
      else await finishImport(data);
    } catch (e) {
      setMessage({ ok: false, text: `Import failed: ${(e as Error).message}` });
    }
  };

  const finishImport = async (data: ReleaseExport) => {
    setPendingImport(undefined);
    try {
      const rec = await importRelease(data);
      setRelease(rec);
      setMessage({ ok: true, text: `Imported "${rec.name}".` });
      toast.success(`Imported "${rec.name}"`);
      notifyDataChanged();
    } catch (e) {
      setMessage({ ok: false, text: `Import failed: ${(e as Error).message}` });
    }
  };

  const errorsFor = (kind: FileKind) => (result ? result.errors.filter((i) => i.file === kind).length : 0);
  const warningsFor = (kind: FileKind) => (result ? result.warnings.filter((i) => i.file === kind).length : 0);
  const valid = !!result && result.errors.length === 0;
  const steps: { label: string; state: StepState }[] = [
    { label: 'Upload', state: allPicked ? 'done' : 'current' },
    { label: 'Validate', state: !allPicked ? 'todo' : valid ? 'done' : 'current' },
    { label: 'File', state: !valid ? 'todo' : filed ? 'done' : 'current' },
  ];
  const report: ReportRow[] = result
    ? [...result.errors.map((i) => ({ ...i, level: 'Error' as const })), ...result.warnings.map((i) => ({ ...i, level: 'Warning' as const }))]
    : [];
  const fileReason = busy
    ? 'Filing is running'
    : !allPicked
      ? `Add ${KINDS.filter(({ kind }) => typeof files[kind] !== 'string').map(({ kind }) => `${kind}.csv`).join(', ')} to file`
      : '';

  return (
    <section className="space-y-6">
      <PageHeader
        title="Filing"
        description="Import a release from three CSV files. Data is validated, indexed and kept in this browser only."
        actions={
          <Button variant="secondary" onClick={loadSample} disabled={busy}>
            Load sample release ({SAMPLE_NAME})
          </Button>
        }
      />

      {!modelsReady && (
        <Alert tone="warning" role="note">
          Indexing needs the models.{' '}
          <Link to="/loader" className="font-medium underline">
            Load the models
          </Link>{' '}
          first. Validation works without them.
        </Alert>
      )}

      {release && (
        <Card aria-label="Current release">
          <CardHeader
            title={`Current release: ${release.name}`}
            description={`Updated ${new Date(release.updatedAt).toLocaleString()}`}
            actions={
              <>
                {reindexNeeded && (
                  <Button onClick={reindex} disabled={busy || !modelsReady} disabledReason="Load the models first">
                    Re-index
                  </Button>
                )}
                <Button variant="secondary" onClick={doExport} disabled={busy}>
                  Export release (.json)
                </Button>
              </>
            }
          />
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
            {[
              ['Requirements', release.counts.requirements],
              ['Tests', release.counts.tests],
              ['Defects', release.counts.defects],
              ['Case File entries', release.counts.caseFile],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="text-lg font-semibold text-navy">{v}</dd>
              </div>
            ))}
            <div>
              <dt className="text-xs text-muted">Indexed</dt>
              <dd>{release.indexed ? <Badge tone="success" icon="check">Yes</Badge> : <Badge tone="danger" icon="x">No</Badge>}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Embedding model</dt>
              <dd>{release.embedModelId ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Data hash</dt>
              <dd>
                <code>{release.dataHash.slice(0, 12)}</code>
              </dd>
            </div>
          </dl>
          {reindexNeeded && (
            <Alert tone="warning">
              Re-index required: this release is {release.indexed ? `indexed with "${release.embedModelId}" but the current embedding model is "${embedModelId}"` : 'not indexed yet'}.
            </Alert>
          )}
        </Card>
      )}

      <Card aria-label="File a release">
        <CardHeader title="File a release" actions={<Stepper label="Filing steps" steps={steps} />} />
        <div className="flex max-w-sm flex-col gap-1.5">
          <label htmlFor="release-name" className="font-semibold">
            Release name
          </label>
          <input id="release-name" className={input} placeholder="e.g. Northwind Pay R5" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {KINDS.map(({ kind, label }) => {
            const err = errorsFor(kind);
            const warn = warningsFor(kind);
            const picked = fileNames[kind];
            return (
              <FileDrop
                key={kind}
                id={`file-${kind}`}
                label={label}
                sublabel={`${kind}.csv`}
                accept={{ 'text/csv': ['.csv'] }}
                expect={`${kind}.csv`}
                file={picked}
                status={
                  !picked
                    ? undefined
                    : !result
                      ? { tone: 'info', text: 'Not validated yet' }
                      : err
                        ? { tone: 'error', text: `${err} error(s) · see report below` }
                        : { tone: 'ok', text: `Valid · ${warn ? `${warn} warning(s)` : '0 errors'}` }
                }
                onFile={(f) => onPick(kind, f)}
                onRemove={() => onPick(kind, undefined)}
                disabled={busy}
                extra={
                  <a className="text-xs text-navy underline" href={`${import.meta.env.BASE_URL}samples/${kind}.csv`} download>
                    Download {kind}.csv template
                  </a>
                }
              />
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => validate()} disabled={!allPicked || busy} disabledReason={fileReason || 'Filing is running'}>
            Validate
          </Button>
          <Button onClick={() => index(name, files)} disabled={!allPicked || busy} disabledReason={fileReason || 'Filing is running'}>
            File release
          </Button>
          {fileReason && <span className="text-[13px] text-muted">{fileReason}.</span>}
        </div>

        {progress && <ProgressBar progress={progress} />}
        {message && <Alert tone={message.ok ? 'success' : 'error'}>{message.text}</Alert>}

        {result && (
          <div className="space-y-3" aria-label="Validation report">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold">Validation report</h3>
              <span className="text-[13px] text-muted">
                Parsed: {result.rows.requirements.length} requirements · {result.rows.tests.length} tests · {result.rows.defects.length} defects
              </span>
              <Badge tone={result.errors.length ? 'danger' : 'success'} icon={result.errors.length ? 'x' : 'check'}>
                {result.errors.length} error(s)
              </Badge>
              <Badge tone={result.warnings.length ? 'warning' : 'neutral'} icon="warn">
                {result.warnings.length} warning(s)
              </Badge>
            </div>
            {report.length > 0 && <DataTable label="Validation issues" columns={REPORT_COLUMNS} data={report} filterPlaceholder="Filter issues" />}
          </div>
        )}
      </Card>

      <Card aria-label="Import a release">
        <CardHeader title="Import a release" description="Restore a release exported from ShipGavel (for example from another machine or after clearing browser data)." />
        <div className="max-w-xl">
          <FileDrop
            id="import-file"
            label="Release export (.json)"
            accept={{ 'application/json': ['.json'] }}
            expect="a release export (.json)"
            hint="shipgavel-<release>-<date>.json, made with Export release."
            compact
            onFile={(f) => onImportFile(f)}
          />
        </div>
        <ConfirmDialog
          open={!!pendingImport}
          onOpenChange={(o) => !o && setPendingImport(undefined)}
          title="Replace release?"
          description={`A release named "${pendingImport?.release.name ?? ''}" already exists here. Replace it with the imported data?`}
          confirmLabel="Replace"
          destructive
          onConfirm={() => pendingImport && finishImport(pendingImport)}
        />
      </Card>
    </section>
  );
}
