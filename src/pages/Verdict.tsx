import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { DEFAULT_CONFIG, loadAppConfig, type AppConfig } from '../inference/config';
import { ChatLiteRT } from '../inference/ChatLiteRT';
import { inferenceClient, useInferenceStatus } from '../inference/inferenceClient';
import { EvidenceAnswer } from '../components/EvidenceAnswer';
import { checkEvidence, type EvidenceResult } from '../lib/evidence';
import { newLogId, type RulingItem } from '../lib/hearingLog';
import { downloadText, printHtml } from '../lib/download';
import { rulingFileName, rulingHtml, rulingMarkdown, type RulingInput } from '../lib/ruling';
import { needsReindex } from '../lib/indexer';
import { narrativeInputs, narrativePrompt } from '../lib/narrative';
import { metricsText } from '../lib/prompts';
import { buildDocket } from '../lib/docket';
import { computeMetrics, type Metrics } from '../lib/metrics';
import {
  DEFAULT_RULES,
  METRIC_LABELS,
  RULE_OPS,
  RuleSet,
  evaluate,
  formatMetric,
  inputKey,
  parseRules,
  type Criterion,
  type Rule,
  type RuleOp,
  type Verdict,
  type VerdictSnapshot,
} from '../lib/rules';
import type { ReleaseRecord, ReleaseRows, VectorBlock } from '../lib/schemas';
import { appendVerdict, getAppSettings, getMatchVectors, getRelease, getRows, getRuling, getVectors, getVerdicts, saveRuling, updateAppSettings } from '../lib/store';
import { input, select } from '../theme/ui';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Badge, VERDICT_BADGE } from '../components/ui/badge';
import { Alert } from '../components/ui/alert';
import { DataTable, type ColumnDef } from '../components/ui/data-table';
import { toast } from '../components/ui/toaster';
import { notifyDataChanged } from '../lib/events';
import { Check, CircleMinus, X } from 'lucide-react';

function VerdictBadge({ verdict, size = 'lg' }: { verdict: Verdict; size?: 'lg' | 'sm' }) {
  const v = VERDICT_BADGE[verdict];
  return (
    <Badge tone={v.tone} icon={v.icon} size={size === 'lg' ? 'lg' : 'sm'} className={size === 'lg' ? 'rounded-lg font-semibold' : ''} data-verdict={verdict}>
      {verdict}
    </Badge>
  );
}

function CriterionRow({ c }: { c: Criterion }) {
  const state = c.met === undefined ? 'off' : c.met ? (c.group === 'noGo' ? 'not triggered' : 'met') : c.group === 'noGo' ? 'triggered' : 'not met';
  const Icon = c.met === undefined ? CircleMinus : c.met ? Check : X;
  const color = c.met === undefined ? 'text-slate-400' : c.met ? 'text-green-700' : 'text-red-700';
  return (
    <li className={`flex items-start gap-2 py-1 text-sm ${c.met === undefined ? 'text-muted' : ''}`} data-rule={c.rule.id}>
      <Icon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${color}`} strokeWidth={2.5} />
      <span>
        {c.text} <span className="text-muted">— actual {formatMetric(c.rule.metric, c.actual)} · {state}</span>
      </span>
    </li>
  );
}

function RuleEditorRow({ rule, onChange }: { rule: Rule; onChange: (r: Rule) => void }) {
  const m = METRIC_LABELS[rule.metric];
  return (
    <tr className="border-t border-slate-200">
      <td className="px-3 py-2">
        <input
          type="checkbox"
          aria-label={`Enable rule ${rule.id}`}
          className="size-4 accent-navy"
          checked={rule.enabled}
          onChange={(e) => onChange({ ...rule, enabled: e.target.checked })}
        />
      </td>
      <td className="px-3 py-2">{m.name}</td>
      <td className="px-3 py-2">
        <select
          aria-label={`Operator for ${rule.id}`}
          className={select}
          value={rule.op}
          onChange={(e) => onChange({ ...rule, op: e.target.value as RuleOp })}
        >
          {RULE_OPS.map((op) => (
            <option key={op}>{op}</option>
          ))}
        </select>
      </td>
      <td className="px-3 py-2">
        <input
          type="number"
          min={0}
          step={m.percent ? 0.5 : 1}
          aria-label={`Value for ${rule.id}`}
          className={`${input} h-9 w-24`}
          value={Number.isFinite(rule.value) ? rule.value : ''}
          onChange={(e) => onChange({ ...rule, value: e.target.value === '' ? NaN : Number(e.target.value) })}
        />
        {m.percent ? ' %' : ''}
      </td>
    </tr>
  );
}

function MetricsGrid({ m }: { m: Metrics }) {
  const items: [string, string][] = [
    ['Pass rate', `${m.pass_rate.toFixed(1)}% (${m.passed} of ${m.executed} executed)`],
    ['Execution rate', `${m.execution_rate.toFixed(1)}% (${m.executed} of ${m.totalTests} tests)`],
    ['Tests failed / blocked / not run', `${m.failed} / ${m.blocked} / ${m.notRun}`],
    ['Open Blocker defects', String(m.open_blockers)],
    ['Open Critical defects', String(m.open_criticals)],
    ['Open defects (all severities)', String(m.openDefects)],
    ['Uncovered requirements', `${m.uncovered_pct.toFixed(1)}% (${m.uncovered} of ${m.totalRequirements})`],
  ];
  return (
    <dl className="grid grid-cols-1 gap-x-8 text-sm sm:grid-cols-2" aria-label="Metrics">
      {items.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2 border-b border-slate-100 py-2">
          <dt className="text-muted">{k}</dt>
          <dd className="font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const sameRules = (a: RuleSet, b: RuleSet) => JSON.stringify(a) === JSON.stringify(b);

const HISTORY_COLUMNS: ColumnDef<VerdictSnapshot>[] = [
  { id: 'at', header: 'When', accessorFn: (h) => h.at, cell: ({ row }) => new Date(row.original.at).toLocaleString() },
  { id: 'verdict', header: 'Verdict', accessorFn: (h) => h.verdict, cell: ({ row }) => <VerdictBadge verdict={row.original.verdict} size="sm" /> },
  { id: 'pass', header: 'Pass rate', accessorFn: (h) => h.metrics.pass_rate, cell: ({ getValue }) => `${(getValue() as number).toFixed(1)}%` },
  { id: 'unc', header: 'Uncovered', accessorFn: (h) => h.metrics.uncovered_pct, cell: ({ getValue }) => `${(getValue() as number).toFixed(1)}%` },
  { id: 'bc', header: 'Open Blocker / Critical', enableSorting: false, cell: ({ row }) => `${row.original.metrics.open_blockers} / ${row.original.metrics.open_criticals}` },
  { id: 'data', header: 'Data', enableSorting: false, cell: ({ row }) => <code>{row.original.dataHash.slice(0, 8)}</code> },
];

const NARRATIVE_MAX_TOKENS = 400;
const narrativeChain = narrativePrompt.pipe(new ChatLiteRT({ maxOutputTokens: NARRATIVE_MAX_TOKENS }));

type NarrativeState = { text: string; status: 'running' | 'done' | 'stopped' | 'error'; error?: string; check?: EvidenceResult; key: string; ruled?: boolean };

export default function VerdictPage() {
  const ai = useInferenceStatus();
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [rowVectors, setRowVectors] = useState<VectorBlock | undefined>();
  const [narrative, setNarrative] = useState<NarrativeState | undefined>();
  const narrativeAbort = useRef<AbortController | undefined>(undefined);
  const [ruling, setRuling] = useState<RulingItem[]>([]);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [release, setRelease] = useState<ReleaseRecord | undefined>();
  const [rows, setRows] = useState<ReleaseRows | undefined>();
  const [vectors, setVectors] = useState<VectorBlock | undefined>();
  const [threshold, setThreshold] = useState(DEFAULT_CONFIG.inferredThreshold);
  const [rules, setRules] = useState<RuleSet>(DEFAULT_RULES);
  const [draft, setDraft] = useState<RuleSet>(DEFAULT_RULES);
  const [rulesNote, setRulesNote] = useState<{ ok: boolean; text: string } | undefined>();
  const [history, setHistory] = useState<VerdictSnapshot[]>([]);
  const appended = useRef<string | undefined>(undefined);

  useEffect(() => {
    let alive = true; // ignore results that arrive after the page is left
    (async () => {
      const cfg = await loadAppConfig().catch(() => DEFAULT_CONFIG);
      const settings = await getAppSettings();
      const parsed = parseRules(settings.verdictRules);
      const rec = settings.activeReleaseId ? await getRelease(settings.activeReleaseId) : undefined;
      const data = rec && { rows: await getRows(rec.id), vectors: await getMatchVectors(rec.id), rowVectors: await getVectors(rec.id), history: await getVerdicts(rec.id), ruling: await getRuling(rec.id) };
      if (!alive) return;
      setThreshold(cfg.inferredThreshold);
      setConfig(cfg);
      setRules(parsed.rules);
      setDraft(parsed.rules);
      if (parsed.error) setRulesNote({ ok: false, text: parsed.error });
      setRelease(rec);
      if (data) {
        setRows(data.rows);
        setVectors(data.vectors);
        setRowVectors(data.rowVectors);
        setHistory(data.history);
        setRuling(data.ruling);
      }
    })()
      .catch((e) => alive && setLoadError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
      narrativeAbort.current?.abort();
    };
  }, []);

  const result = useMemo(() => {
    if (!rows || !release) return undefined;
    const docket = buildDocket(rows, vectors, threshold);
    const metrics = computeMetrics(rows, docket);
    const evaluation = evaluate(metrics, rules);
    return { docket, metrics, evaluation, key: inputKey(release.dataHash, rules, threshold, docket.inferenceSkipped) };
  }, [rows, vectors, threshold, rules, release]);

  // Each new combination of data + rules + threshold adds one history entry.
  useEffect(() => {
    if (loading || !result || !release) return;
    if (history[0]?.inputKey === result.key || appended.current === result.key) return;
    appended.current = result.key;
    const snapshot: VerdictSnapshot = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: new Date().toISOString(),
      releaseId: release.id,
      dataHash: release.dataHash,
      verdict: result.evaluation.verdict,
      metrics: result.metrics,
      rules,
      inputKey: result.key,
    };
    appendVerdict(snapshot)
      .then((h) => {
        setHistory(h);
        notifyDataChanged();
      })
      .catch((e) => setLoadError(`History not saved: ${e instanceof Error ? e.message : String(e)}`));
  }, [loading, result, release, rules, history]);

  const modelsReady = ai.state === 'ready';
  const canNarrate = modelsReady && !!release && !!rowVectors && !needsReindex(release, ai.state === 'ready' ? ai.embed.modelId : config.embedModel);

  const writeNarrative = async () => {
    if (!result || !rows || !release) return;
    const { riskIds, criteria, inputs } = narrativeInputs(result.evaluation, result.metrics, result.docket, rows);
    const ctrl = new AbortController();
    narrativeAbort.current = ctrl;
    let text = '';
    setNarrative({ text, status: 'running', key: result.key });
    try {
      const stream = await narrativeChain.stream(inputs, { signal: ctrl.signal });
      for await (const chunk of stream) {
        text += typeof chunk.content === 'string' ? chunk.content : chunk.text;
        setNarrative({ text, status: 'running', key: result.key });
      }
      const check = await checkEvidence(
        text,
        { question: `Verdict: ${result.evaluation.verdict}`, evidenceIds: riskIds, rows, rowVectors, metricsText: metricsText(result.metrics), extraLines: [`Verdict: ${result.evaluation.verdict}`, ...criteria] },
        { ok: config.evidenceOk, weak: config.evidenceWeak, embedDocs: (ts) => inferenceClient.embedBatch(ts, 'doc') },
      );
      setNarrative({ text: text.trim(), status: 'done', check, key: result.key });
    } catch (e) {
      setNarrative({ text, status: ctrl.signal.aborted ? 'stopped' : 'error', error: e instanceof Error ? e.message : String(e), key: result.key });
    } finally {
      if (narrativeAbort.current === ctrl) narrativeAbort.current = undefined;
    }
  };

  const narrativeToRuling = async () => {
    if (!release || !narrative?.check) return;
    const item = { id: newLogId('ru'), at: new Date().toISOString(), kind: 'narrative' as const, question: `Verdict: ${result?.evaluation.verdict}`, answer: narrative.text, sentences: narrative.check.sentences, quality: narrative.check.quality, sources: result ? narrativeInputs(result.evaluation, result.metrics, result.docket, rows!).riskIds : [] };
    const next = [...(await getRuling(release.id)), item];
    await saveRuling(release.id, next);
    setRuling(next);
    setNarrative({ ...narrative, ruled: true });
  };

  const removeRulingItem = async (id: string) => {
    if (!release) return;
    const next = (await getRuling(release.id)).filter((i) => i.id !== id);
    await saveRuling(release.id, next);
    setRuling(next);
  };

  const rulingInput = (): RulingInput | undefined =>
    release && result
      ? {
          release,
          generatedAt: new Date(),
          evaluation: result.evaluation,
          metrics: result.metrics,
          docket: result.docket,
          narrative: narrative?.status === 'done' && narrative.check && narrative.key === result.key ? { text: narrative.text, sentences: narrative.check.sentences } : undefined,
          items: ruling,
        }
      : undefined;

  const exportRuling = (kind: 'md' | 'html' | 'pdf') => {
    const input = rulingInput();
    if (!input) return;
    if (kind === 'md') {
      downloadText(rulingFileName(input.release, 'md', input.generatedAt), rulingMarkdown(input), 'text/markdown;charset=utf-8');
      toast.success('Ruling exported', { description: rulingFileName(input.release, 'md', input.generatedAt) });
    } else if (kind === 'html') {
      downloadText(rulingFileName(input.release, 'html', input.generatedAt), rulingHtml(input), 'text/html;charset=utf-8');
      toast.success('Ruling exported', { description: rulingFileName(input.release, 'html', input.generatedAt) });
    }
    else printHtml(rulingHtml(input), rulingFileName(input.release, 'html', input.generatedAt).replace(/\.html$/, ''));
  };

  const draftValid = RuleSet.safeParse(draft);
  const dirty = !sameRules(draft, rules);

  const saveRules = async () => {
    if (!draftValid.success) {
      const i = draftValid.error.issues[0];
      setRulesNote({ ok: false, text: `Not saved: ${i?.path.join('.')} ${i?.message}` });
      return;
    }
    await updateAppSettings({ verdictRules: draftValid.data });
    setRules(draftValid.data);
    setRulesNote({ ok: true, text: 'Rules saved.' });
  };

  const resetRules = async () => {
    await updateAppSettings({ verdictRules: undefined });
    setRules(DEFAULT_RULES);
    setDraft(DEFAULT_RULES);
    setRulesNote({ ok: true, text: 'Rules reset to default.' });
  };

  const updateDraft = (group: keyof RuleSet, i: number, r: Rule) =>
    setDraft((d) => ({ ...d, [group]: d[group].map((x, j) => (j === i ? r : x)) }));

  const criteria = result?.evaluation.criteria ?? [];

  return (
    <section className="space-y-6">
      <PageHeader title="Verdict" description="GO / CONDITIONAL GO / NO-GO, decided by the rules below from the release data. The AI is not involved." />

      {loading && <p className="text-muted">Loading release…</p>}
      {loadError && <Alert tone="error" role="alert">{loadError}</Alert>}

      {!loading && !release && (
        <Alert tone="info">
          No release filed yet.{' '}
          <Link to="/filing" className="font-medium underline">
            File a release
          </Link>{' '}
          first.
        </Alert>
      )}

      {release && result && (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-xl text-navy">{release.name}</h2>
                <p className="text-[13px] text-muted">Decided by rules from the release data, not by AI.</p>
              </div>
              <div aria-label="Verdict">
                <VerdictBadge verdict={result.evaluation.verdict} />
              </div>
            </div>
            <div className="grid gap-6 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <div>
                <h3 className="text-[13px] font-semibold uppercase tracking-wide text-slate-600">NO-GO if any of these is triggered</h3>
                <ul aria-label="NO-GO criteria">
                  {criteria.filter((c) => c.group === 'noGo').map((c) => (
                    <CriterionRow key={c.rule.id} c={c} />
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-[13px] font-semibold uppercase tracking-wide text-slate-600">GO if all of these are met</h3>
                <ul aria-label="GO criteria">
                  {criteria.filter((c) => c.group === 'go').map((c) => (
                    <CriterionRow key={c.rule.id} c={c} />
                  ))}
                </ul>
              </div>
            </div>
            <p className="text-xs text-muted">Otherwise the verdict is CONDITIONAL GO. Disabled rules (—) are ignored; at least one GO rule must be on for GO.</p>
            {[...result.evaluation.notes, ...result.metrics.notes].map((n) => (
              <Alert key={n} tone="warning">
                {n}
              </Alert>
            ))}
          </Card>

          <Card aria-label="Ruling">
            <CardHeader
              title="Ruling"
              description={
                <>
                  The release report: verdict, criteria, metrics, Docket summary, the narrative and the answers you added with <strong>+ Add to Ruling</strong>. Made in this browser; nothing is uploaded.
                </>
              }
              actions={
                <>
                  <Button onClick={() => exportRuling('pdf')}>Save as PDF</Button>
                  <Button variant="secondary" onClick={() => exportRuling('html')}>
                    Export .html
                  </Button>
                  <Button variant="secondary" onClick={() => exportRuling('md')}>
                    Export .md
                  </Button>
                </>
              }
            />
            <p className="text-xs text-muted">Save as PDF opens the print dialog: choose “Save as PDF” as the destination and turn off “Headers and footers”.</p>
            <DataTable
              label="Ruling items"
              columns={[
                { id: 'kind', header: 'Kind', accessorFn: (i: RulingItem) => (i.kind === 'narrative' ? 'Narrative' : 'Answer') },
                { id: 'item', header: 'Item', accessorFn: (i: RulingItem) => i.question ?? i.answer.slice(0, 80) },
                {
                  id: 'evidence',
                  header: 'Evidence',
                  accessorFn: (i: RulingItem) => i.quality,
                  cell: ({ row }) => (row.original.quality === 'low' ? <Badge tone="warning" icon="warn">Low evidence</Badge> : <Badge tone="success" icon="check">Evidence ok</Badge>),
                },
                { id: 'added', header: 'Added', accessorFn: (i: RulingItem) => i.at, cell: ({ row }) => new Date(row.original.at).toLocaleString() },
                {
                  id: 'actions',
                  header: () => <span className="sr-only">Actions</span>,
                  enableSorting: false,
                  cell: ({ row }) => (
                    <Button size="sm" variant="quiet" onClick={() => removeRulingItem(row.original.id)} aria-label={`Remove from Ruling: ${row.original.question ?? 'item'}`}>
                      Remove
                    </Button>
                  ),
                },
              ]}
              data={ruling}
              getRowId={(i) => i.id}
              empty="None yet. Use + Add to Ruling on a Hearing answer or on the narrative below."
            />
          </Card>

          <Card aria-label="Narrative">
            <CardHeader
              title="Narrative (AI)"
              description="The AI explains the verdict above from the metrics, criteria and top risks. It cannot change the verdict; each sentence is checked against the data."
              actions={
                <>
                  <Button onClick={writeNarrative} disabled={!canNarrate || narrative?.status === 'running'} disabledReason={!modelsReady ? 'Load the models first (Loader)' : narrative?.status === 'running' ? 'Writing…' : 'Re-index the release on Filing first'}>
                    {narrative ? 'Write again' : 'Write narrative'}
                  </Button>
                  <Button variant="secondary" onClick={() => narrativeAbort.current?.abort()} disabled={narrative?.status !== 'running'}>
                    Stop
                  </Button>
                  {narrative?.status === 'done' && (
                    <Button variant="secondary" onClick={narrativeToRuling} disabled={narrative.ruled}>
                      {narrative.ruled ? '+ Added to Ruling' : '+ Add to Ruling'}
                    </Button>
                  )}
                </>
              }
            />
            {!modelsReady && (
              <Alert tone="info" role="note">
                Needs the models:{' '}
                <Link to="/loader" className="font-medium underline">
                  Loader
                </Link>
                .
              </Alert>
            )}
            {narrative && (
              <div className="rounded-lg border border-line bg-parchment p-3 text-sm" aria-live="polite">
                {narrative.status === 'done' && narrative.check ? (
                  <EvidenceAnswer sentences={narrative.check.sentences} quality={narrative.check.quality} />
                ) : (
                  <p className="whitespace-pre-wrap">{narrative.text || '…'}</p>
                )}
                {narrative.key !== result.key && <p className="mt-2 text-xs text-amber-800">The data or rules changed since this narrative was written. Write it again.</p>}
                {narrative.status === 'stopped' && <p className="mt-2 text-xs text-amber-800">Stopped.</p>}
                {narrative.status === 'error' && <p className="mt-2 text-xs text-red-800">Error: {narrative.error}</p>}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Metrics" />
            <MetricsGrid m={result.metrics} />
            <p className="text-xs text-muted">
              Uncovered comes from the{' '}
              <Link to="/docket" className="underline">
                Docket
              </Link>{' '}
              (inferred coverage counts as covered).
            </p>
          </Card>

          <Card>
            <CardHeader title="Rules" id="rules" description="Rules are saved in this browser and apply to every release." />
            <div className="grid gap-6 lg:grid-cols-2">
              {(['noGo', 'go'] as const).map((group) => (
                <div key={group} className="space-y-2">
                  <h3 className="text-[13px] font-semibold uppercase tracking-wide text-slate-600">{group === 'noGo' ? 'NO-GO rules (any triggered → NO-GO)' : 'GO rules (all met → GO)'}</h3>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-sm" aria-label={group === 'noGo' ? 'NO-GO rules' : 'GO rules'}>
                      <thead>
                        <tr className="bg-[#F8F5EE] text-left text-[13px] text-slate-700">
                          <th className="px-3 py-2 font-semibold">On</th>
                          <th className="px-3 py-2 font-semibold">Metric</th>
                          <th className="px-3 py-2 font-semibold">Condition</th>
                          <th className="px-3 py-2 font-semibold">Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {draft[group].map((r, i) => (
                          <RuleEditorRow key={r.id} rule={r} onChange={(nr) => updateDraft(group, i, nr)} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={saveRules} disabled={!dirty} disabledReason="No changes to save">
                Save rules
              </Button>
              <Button variant="secondary" onClick={() => setDraft(rules)} disabled={!dirty}>
                Discard changes
              </Button>
              <Button variant="secondary" onClick={resetRules} disabled={sameRules(rules, DEFAULT_RULES) && !dirty}>
                Reset to default
              </Button>
              {dirty && <Badge tone="warning" icon="warn">Unsaved changes</Badge>}
            </div>
            {rulesNote && <Alert tone={rulesNote.ok ? 'success' : 'error'}>{rulesNote.text}</Alert>}
          </Card>

          <Card>
            <CardHeader title={`History (${history.length})`} description="A new entry is added when the release data, the rules or the inference threshold change." />
            <DataTable label="Verdict history" columns={HISTORY_COLUMNS} data={history} getRowId={(h) => h.id} />
          </Card>
        </>
      )}
    </section>
  );
}
