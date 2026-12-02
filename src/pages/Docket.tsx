import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChatLiteRT } from '../inference/ChatLiteRT';
import { useInferenceStatus } from '../inference/inferenceClient';
import { DEFAULT_CONFIG, loadAppConfig } from '../inference/config';
import { buildDocket, fmtScore, type DocketCase } from '../lib/docket';
import { docketInputs, docketPrompt } from '../lib/prompts';
import type { ReleaseRecord, ReleaseRows, VectorBlock } from '../lib/schemas';
import { getAppSettings, getMatchVectors, getRelease, getRows } from '../lib/store';
import { select } from '../theme/ui';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Badge } from '../components/ui/badge';
import { Alert } from '../components/ui/alert';
import { DataTable, type ColumnDef } from '../components/ui/data-table';

const EXPLAIN_MAX_TOKENS = 320;
const chain = docketPrompt.pipe(new ChatLiteRT({ maxOutputTokens: EXPLAIN_MAX_TOKENS }));

type ExplainState = { text: string; state: 'streaming' | 'done' | 'stopped' | 'error'; error?: string };

const isAbort = (e: unknown) => e instanceof Error && (e.name === 'AbortError' || /abort/i.test(e.message));

function StatusBadge({ c }: { c: DocketCase }) {
  return c.status === 'UNCOVERED' ? (
    <Badge tone="danger" icon="x">UNCOVERED</Badge>
  ) : c.status === 'AT RISK' ? (
    <Badge tone="warning" icon="warn">AT RISK{c.atRiskDefect ? ' (defect)' : ''}</Badge>
  ) : (
    <Badge tone="success" icon="check">COVERED</Badge>
  );
}

type StatusFilter = 'all' | 'UNCOVERED' | 'AT RISK';

export default function DocketPage() {
  const ai = useInferenceStatus();
  const modelsReady = ai.state === 'ready';
  const [loading, setLoading] = useState(true);
  const [release, setRelease] = useState<ReleaseRecord | undefined>();
  const [rows, setRows] = useState<ReleaseRows | undefined>();
  const [vectors, setVectors] = useState<VectorBlock | undefined>();
  const [loadError, setLoadError] = useState<string | undefined>();
  const [threshold, setThreshold] = useState(DEFAULT_CONFIG.inferredThreshold);
  const [configError, setConfigError] = useState<string | undefined>();
  const [explained, setExplained] = useState<Record<string, ExplainState>>({});
  const [active, setActive] = useState<string | undefined>();
  const [runningAll, setRunningAll] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const abortRef = useRef<AbortController | undefined>(undefined);
  const stopAllRef = useRef(false);

  useEffect(() => {
    let alive = true; // ignore results that arrive after the page is left
    loadAppConfig()
      .then((c) => alive && setThreshold(c.inferredThreshold))
      .catch((e) => alive && setConfigError(e instanceof Error ? e.message : String(e)));
    (async () => {
      const { activeReleaseId } = await getAppSettings();
      if (!activeReleaseId) return;
      const rec = await getRelease(activeReleaseId);
      const rows = rec && (await getRows(rec.id));
      const vectors = rec && (await getMatchVectors(rec.id));
      if (!alive) return;
      setRelease(rec);
      setRows(rows);
      setVectors(vectors);
    })()
      .catch((e) => alive && setLoadError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const docket = useMemo(() => (rows ? buildDocket(rows, vectors, threshold) : undefined), [rows, vectors, threshold]);
  const inferred = docket?.cases.filter((c) => c.coverage === 'inferred' && c.status === 'COVERED') ?? [];

  const explain = useCallback(async (c: DocketCase): Promise<boolean> => {
    const id = c.req.req_id;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setActive(id);
    let text = '';
    setExplained((m) => ({ ...m, [id]: { text, state: 'streaming' } }));
    try {
      const stream = await chain.stream(docketInputs(c), { signal: ctrl.signal });
      for await (const chunk of stream) {
        text += typeof chunk.content === 'string' ? chunk.content : chunk.text;
        setExplained((m) => ({ ...m, [id]: { text, state: 'streaming' } }));
      }
      setExplained((m) => ({ ...m, [id]: { text, state: ctrl.signal.aborted ? 'stopped' : 'done' } }));
      return !ctrl.signal.aborted;
    } catch (e) {
      if (ctrl.signal.aborted || isAbort(e)) {
        setExplained((m) => ({ ...m, [id]: { text, state: 'stopped' } }));
        return false;
      }
      setExplained((m) => ({ ...m, [id]: { text, state: 'error', error: e instanceof Error ? e.message : String(e) } }));
      return true;
    } finally {
      if (abortRef.current === ctrl) abortRef.current = undefined;
      setActive(undefined);
    }
  }, []);

  const explainAll = async () => {
    if (!docket) return;
    stopAllRef.current = false;
    setRunningAll(true);
    try {
      for (const c of docket.open) {
        if (stopAllRef.current) break;
        if (explained[c.req.req_id]?.state === 'done') continue;
        const finished = await explain(c);
        if (!finished) break;
      }
    } finally {
      setRunningAll(false);
    }
  };

  const stop = () => {
    stopAllRef.current = true;
    abortRef.current?.abort();
  };

  const busy = !!active || runningAll;

  const columns = useMemo<ColumnDef<DocketCase>[]>(
    () => [
      {
        id: 'req',
        header: 'Requirement',
        accessorFn: (c) => `${c.req.req_id} ${c.req.title} ${c.req.module}`,
        sortingFn: (a, b) => a.original.req.req_id.localeCompare(b.original.req.req_id),
        cell: ({ row }) => {
          const c = row.original;
          const ex = explained[c.req.req_id];
          return (
            <div className="min-w-64 space-y-1.5" data-req={c.req.req_id}>
              <div>
                <span className="font-mono font-semibold text-navy">{c.req.req_id}</span> <span className="font-medium">{c.req.title}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="outline">{c.req.module}</Badge>
                {c.coverage === 'inferred' && <Badge tone="info">Inferred</Badge>}
              </div>
              {ex && (
                <div className="rounded-lg border border-line bg-parchment p-3 text-[13px]" aria-live="polite" aria-label={`Explanation for ${c.req.req_id}`}>
                  <p className="whitespace-pre-wrap">{ex.text || (ex.state === 'streaming' ? '…' : '')}</p>
                  {ex.state === 'stopped' && <p className="mt-2 text-xs text-amber-800">Stopped.</p>}
                  {ex.state === 'error' && <p className="mt-2 text-xs text-red-800">Error: {ex.error}</p>}
                </div>
              )}
            </div>
          );
        },
      },
      { id: 'priority', header: 'Priority', accessorFn: (c) => c.req.priority },
      { id: 'status', header: 'Status', accessorFn: (c) => c.status, cell: ({ row }) => <StatusBadge c={row.original} /> },
      {
        id: 'reasons',
        header: 'Reasons',
        enableSorting: false,
        accessorFn: (c) => c.reasons.join(' '),
        cell: ({ row }) => (
          <ul className="min-w-56 list-disc space-y-0.5 pl-4 text-slate-700">
            {row.original.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => explain(c)} disabled={!modelsReady || busy} disabledReason={!modelsReady ? 'Load the models first' : 'An explanation is running'} aria-label={`${explained[c.req.req_id] ? 'Explain again' : 'Explain'} ${c.req.req_id}`}>
                {explained[c.req.req_id] ? 'Explain again' : 'Explain'}
              </Button>
              {active === c.req.req_id && (
                <Button size="sm" variant="quiet" onClick={stop}>
                  Stop
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [explained, active, busy, modelsReady],
  );

  const shown = docket ? docket.open.filter((c) => statusFilter === 'all' || c.status === statusFilter) : [];

  return (
    <section className="space-y-6">
      <PageHeader
        title="Docket"
        description="Requirements that are uncovered or at risk. Coverage and risk are decided by rules; the AI only explains."
        actions={
          release && docket ? (
            <>
              <Button onClick={explainAll} disabled={!modelsReady || busy || !docket.open.length} disabledReason={!modelsReady ? 'Load the models first' : busy ? 'An explanation is running' : 'No open cases'}>
                Explain all
              </Button>
              <Button variant="secondary" onClick={stop} disabled={!busy}>
                Stop
              </Button>
            </>
          ) : undefined
        }
      />

      {loading && <p className="text-muted">Loading release…</p>}
      {configError && <Alert tone="warning">{configError} Using the default inference threshold {fmtScore(threshold)}.</Alert>}
      {loadError && <Alert tone="error" role="alert">Browser storage unavailable: {loadError}</Alert>}

      {!loading && !loadError && !release && (
        <Alert tone="info">
          No release filed yet.{' '}
          <Link to="/filing" className="font-medium underline">
            File a release
          </Link>{' '}
          first.
        </Alert>
      )}

      {release && docket && (
        <>
          <Card>
            <CardHeader title={release.name} description={`Inference threshold ${fmtScore(docket.threshold)}`} />
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5" aria-label="Docket summary">
              {[
                ['Requirements', String(docket.counts.total)],
                ['Covered by link', String(docket.counts.explicit)],
                ['Covered by inference', String(docket.counts.inferred)],
                ['Uncovered', `${docket.counts.uncovered} (${docket.uncoveredPct.toFixed(1)}%)`],
                ['At risk', String(docket.counts.atRisk)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="text-lg font-semibold text-navy">{v}</dd>
                </div>
              ))}
            </dl>
            {docket.inferenceSkipped && (
              <Alert tone="warning">
                Inferred coverage was not checked: this release was indexed before title matching was added.{' '}
                <Link to="/filing" className="font-medium underline">
                  Re-index it on Filing
                </Link>
                .
              </Alert>
            )}
          </Card>

          {!modelsReady && (
            <Alert tone="info" role="note">
              Explanations need the models.{' '}
              <Link to="/loader" className="font-medium underline">
                Load the models
              </Link>{' '}
              first. The Docket itself works without them.
            </Alert>
          )}

          <Card aria-label="Open cases">
            <CardHeader title={`Open cases (${docket.open.length})`} />
            {!docket.open.length ? (
              <Alert tone="success">No uncovered or at-risk requirements.</Alert>
            ) : (
              <DataTable
                label="Open cases"
                columns={columns}
                data={shown}
                getRowId={(c) => c.req.req_id}
                filterPlaceholder="Filter by ID, title or module"
                toolbar={
                  <>
                    <label htmlFor="docket-status" className="text-[13px] text-slate-700">
                      Status
                    </label>
                    <select id="docket-status" className={select} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
                      <option value="all">All open ({docket.open.length})</option>
                      <option value="UNCOVERED">Uncovered ({docket.open.filter((c) => c.status === 'UNCOVERED').length})</option>
                      <option value="AT RISK">At risk ({docket.open.filter((c) => c.status === 'AT RISK').length})</option>
                    </select>
                  </>
                }
              />
            )}
          </Card>

          {inferred.length > 0 && (
            <Card aria-label="Covered by inference">
              <CardHeader
                title={`Covered by inference (${inferred.length})`}
                description="No test is linked to these requirements; a similar unlinked test was found. Check the match, then link the test in your CSV."
              />
              <ul className="space-y-2 text-[13px]" aria-label="Covered by inference">
                {inferred.map((c) => (
                  <li key={c.req.req_id} data-req={c.req.req_id} className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-navy">{c.req.req_id}</span> {c.req.title} → <span className="font-mono">{c.tests[0].test_id}</span> {c.tests[0].title}
                    <Badge tone="info">Inferred {fmtScore(c.bestMatch!.score)}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </section>
  );
}
