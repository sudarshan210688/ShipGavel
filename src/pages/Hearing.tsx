import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { runHearing } from '../graph/hearingGraph';
import { MAX_QUESTION_CHARS, prepareQuestion } from '../graph/nodes/questionInput';
import { HearingError, freshQuestion, type HearingDeps, type HearingStateT } from '../graph/state';
import { ChatLiteRT } from '../inference/ChatLiteRT';
import { loadAppConfig, type AppConfig } from '../inference/config';
import { inferenceClient, useInferenceStatus } from '../inference/inferenceClient';
import { CASEFILE_TYPES, addCaseFileEntry, typeLabel, type CaseFileType } from '../lib/casefile';
import { BENCHES, type Bench } from '../lib/clerk.exemplars';
import { buildDocket } from '../lib/docket';
import { needsReindex } from '../lib/indexer';
import { computeMetrics } from '../lib/metrics';
import { parseRules, type RuleSet } from '../lib/rules';
import type { CaseFileEntry, ReleaseRecord, ReleaseRows, VectorBlock } from '../lib/schemas';
import { getAppSettings, getCaseFile, getCaseFileVectors, getHearings, getMatchVectors, getRecord, getRelease, getRows, getRuling, getVectors, saveHearings, saveRecord, saveRuling } from '../lib/store';
import { newLogId, type HearingLogEntry } from '../lib/hearingLog';
import type { Metrics } from '../lib/metrics';
import { EvidenceAnswer } from '../components/EvidenceAnswer';
import { SourceChip } from '../components/SourceChip';
import { card, select } from '../theme/ui';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Badge } from '../components/ui/badge';
import { Alert } from '../components/ui/alert';
import { DataTable, type ColumnDef } from '../components/ui/data-table';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { toast } from '../components/ui/toaster';
import { Check, Copy, CornerDownRight, FolderOpen, MessageSquare, Pin, Plus, RotateCcw } from 'lucide-react';

/** Architecture §9: context 8192, output 1024; a small reserve for the chat template. */
const MAX_OUTPUT_TOKENS = 1024;
const REWRITE_MAX_TOKENS = 80;
const TOKEN_RESERVE = 256;
const TOP_K = 5;

interface Turn {
  id: number;
  question: string;
  answer: string;
  status: 'running' | 'done' | 'stopped' | 'error';
  error?: string;
  state?: HearingStateT;
  /** A low-quality first answer is being regenerated with the strict prompt. */
  refining?: boolean;
}

/** Dev-only test hook (T7.11): a deliberately bad answer (3 of 4 sentences without evidence). Not in production builds. */
const DEV_BAD_ANSWER = import.meta.env.DEV
  ? 'The pass rate is 98.0% (METRICS). BUG-2 is a Critical defect that blocks REQ-999. All P1 requirements are covered by 99 tests. BUG-77 is Open with severity Critical (BUG-77).'
  : '';
type DevSeed = 'off' | 'once' | 'twice';

/** One conversation per release per browser tab: kept while you move between pages; F5 starts a new one. */
const sessions = new Map<string, { threadId: string; turns: Turn[]; nextId: number }>();
function sessionFor(releaseId: string) {
  let s = sessions.get(releaseId);
  if (!s) sessions.set(releaseId, (s = { threadId: `${releaseId}-${Date.now()}`, turns: [], nextId: 1 }));
  return s;
}

const REASON_TEXT: Record<string, string> = {
  'below-threshold': 'no bench scored high enough',
  'small-margin': 'two benches scored too close',
};

function chipsFor(rows?: ReleaseRows): string[] {
  const bug = rows?.defects.find((d) => d.status === 'Open' && (d.severity === 'Blocker' || d.severity === 'Critical')) ?? rows?.defects.find((d) => d.status === 'Open');
  return ['Are we ready to ship?', 'Which tests are flaky?', bug ? `Is ${bug.bug_id} fixed?` : 'Which defects are still open?', 'Which P1 requirements have no tests?'];
}

function PinEditor({ text, onSave, onCancel }: { text: string; onSave: (type: CaseFileType, text: string) => Promise<void>; onCancel: () => void }) {
  const [type, setType] = useState<CaseFileType>('decision');
  const [value, setValue] = useState(text);
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border border-brass bg-[#FFFDF8] p-3 text-sm" role="group" aria-label="Add to Case File">
      <p className="flex items-center gap-1.5 font-medium"><Pin aria-hidden="true" className="size-4" /> Add to Case File — trim it to what the team decided or wants remembered.</p>
      <textarea aria-label="Case File text" rows={4} className="w-full rounded-lg border border-slate-300 bg-white p-2.5" value={value} onChange={(e) => setValue(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Case File type" className={select} value={type} onChange={(e) => setType(e.target.value as CaseFileType)}>
          {CASEFILE_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          disabled={saving || !value.trim()}
          onClick={async () => {
            setSaving(true);
            setError(undefined);
            try {
              await onSave(type, value);
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
              setSaving(false);
            }
          }}
        >
          Save
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

function TurnView(props: {
  t: Turn;
  busy: boolean;
  latest: boolean;
  metrics?: Metrics;
  onOverride: (b: Bench) => void;
  onAskFresh: () => void;
  onPin: (type: CaseFileType, text: string) => Promise<void>;
  onRuling: () => Promise<void>;
}) {
  const { t, busy } = props;
  const s = t.state;
  const [pinning, setPinning] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [copied, setCopied] = useState(false);
  const [ruled, setRuled] = useState<'no' | 'yes' | 'error'>('no');
  const rows = new Map(s?.evidence?.map((e) => [e.id, e]) ?? []);
  const sourceIds = s?.evidence?.length ? s.evidence.map((e) => e.id) : (s?.sources ?? []);
  return (
    <li className={card} aria-label={`Answer to: ${t.question}`}>
      <p className="flex items-start gap-2 font-semibold text-navy">
        <MessageSquare aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> {t.question}
      </p>
      {s?.interpretedAs && (
        <p className="flex items-center gap-1.5 text-sm text-slate-700" aria-label="Interpreted as">
          <CornerDownRight aria-hidden="true" className="size-4" /> Interpreted as: <em>{s.interpretedAs}</em>
        </p>
      )}
      {s?.bench && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="outline" size="md" data-bench={s.bench}>
            Bench: {s.bench} ({s.benchScore?.toFixed(2) ?? '—'})
          </Badge>
          {s.benchReason && REASON_TEXT[s.benchReason] && <span className="text-xs text-muted">→ General because {REASON_TEXT[s.benchReason]}</span>}
          {s.benchReason === 'override' && <span className="text-xs text-muted">(chosen by you)</span>}
          {s.fromRecord && (
            <span data-from-record>
              <Badge tone="navy" size="md">
                <FolderOpen aria-hidden="true" className="size-3.5" /> From record ({s.recordScore?.toFixed(2)})
              </Badge>
            </span>
          )}
          <label className="ml-auto flex items-center gap-2 text-xs text-slate-700">
            Use bench
            <select aria-label="Override bench" className={select} value={s.bench} disabled={busy || !s.qVec?.length} onChange={(e) => props.onOverride(e.target.value as Bench)}>
              {BENCHES.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {s?.benchScores && !s.fromRecord && <p className="text-xs text-muted">Scores: {BENCHES.map((b) => `${b} ${s.benchScores[b].toFixed(2)}`).join(' · ')}</p>}
      {s && !s.fromRecord && s.recordClosest && t.status === 'done' && (
        <p className="text-xs text-muted">
          Record: no reuse — closest saved question {s.recordClosest.score.toFixed(2)} (“{s.recordClosest.question}”)
          {s.recordClosest.guardFailed ? `, ${s.recordClosest.guardFailed === 'ids' ? 'different IDs' : s.recordClosest.guardFailed === 'tokens' ? 'different priorities/severities/modules' : 'different status words'}` : ''}
        </p>
      )}
      <div className="rounded-lg border border-line bg-parchment p-3 text-sm" aria-live="polite">
        {t.refining && t.status === 'running' && <p className="mb-1 text-xs text-amber-800">↻ The first answer had too little evidence — refining once with a strict prompt…</p>}
        {t.status === 'done' && s?.sentences?.length ? (
          <EvidenceAnswer sentences={s.sentences} quality={s.quality} retries={s.retries} metrics={props.metrics} />
        ) : (
          <p className="whitespace-pre-wrap">{t.answer || (t.status === 'running' ? '…' : '')}</p>
        )}
        {t.status === 'stopped' && <p className="mt-2 text-xs text-amber-800">Stopped.</p>}
        {t.status === 'error' && <p className="mt-2 text-xs text-red-800">Error: {t.error}</p>}
      </div>
      {s?.caseFile && s.caseFile.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label="Case File recalled">
          <span className="text-muted">Case File recalled:</span>
          {s.caseFile.map((r) => (
            <span key={r.entry.id} className="inline-block rounded-full border border-line bg-white px-2 py-0.5" title={r.entry.text}>
              {typeLabel(r.entry.type)}: {r.entry.text.length > 60 ? `${r.entry.text.slice(0, 60)}…` : r.entry.text} ({r.score.toFixed(2)})
            </span>
          ))}
        </div>
      )}
      {sourceIds.length > 0 && (
        <div className="text-xs">
          <span className="text-muted">Sources: </span>
          {sourceIds.map((id) => {
            const e = rows.get(id);
            return <SourceChip key={id} id={id} text={e?.text} mentioned={e?.mentioned} pinned={e?.pinned} cited={t.answer.includes(id)} />;
          })}
          <span className="ml-1 text-muted">(★ named in the question; ⚑ open Blocker/Critical defect or uncovered requirement, always included; dark = cited in the answer; hover or Tab to a chip for the row)</span>
          {s?.dropped?.length ? <p className="text-muted">Left out to fit the model's context: {s.dropped.join(', ')}</p> : null}
        </div>
      )}
      {s?.recordNote && <Alert tone="warning">{s.recordNote}</Alert>}
      {t.status === 'done' && (
        <div className="flex flex-wrap gap-2">
          {s?.fromRecord && props.latest && (
            <Button size="sm" variant="secondary" onClick={props.onAskFresh} disabled={busy}>
              <RotateCcw aria-hidden="true" /> Ask fresh
            </Button>
          )}
          {!pinning && (
            <Button size="sm" variant="secondary" onClick={() => setPinning(true)} disabled={busy || pinned}>
              {pinned ? <Check aria-hidden="true" /> : <Pin aria-hidden="true" />} {pinned ? 'Added to Case File' : 'Add to Case File'}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              const sources = sourceIds.length ? `\n\nSources: ${sourceIds.join(', ')}` : '';
              try {
                await navigator.clipboard.writeText(`${t.question}\n\n${t.answer}${sources}`);
                setCopied(true);
                toast.success('Copied question, answer and sources');
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={ruled === 'yes'}
            onClick={() =>
              props
                .onRuling()
                .then(() => setRuled('yes'))
                .catch(() => setRuled('error'))
            }
          >
            {ruled === 'yes' ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {ruled === 'yes' ? 'Added to Ruling' : ruled === 'error' ? 'Add to Ruling (failed, retry)' : 'Add to Ruling'}
          </Button>
        </div>
      )}
      {pinning && (
        <PinEditor
          text={t.answer}
          onCancel={() => setPinning(false)}
          onSave={async (type, text) => {
            await props.onPin(type, text);
            setPinning(false);
            setPinned(true);
          }}
        />
      )}
      <p className="text-xs text-muted">
        Verdicts are decided on the <Link to="/verdict" className="underline">Verdict</Link> page, not by the AI.
      </p>
    </li>
  );
}

const LOG_COLUMNS: ColumnDef<HearingLogEntry>[] = [
  { id: 'at', header: 'When', accessorFn: (e) => e.at, cell: ({ row }) => <span className="whitespace-nowrap">{new Date(row.original.at).toLocaleString()}</span> },
  {
    id: 'question',
    header: 'Question and answer',
    accessorFn: (e) => `${e.question} ${e.interpretedAs ?? ''}`,
    cell: ({ row }) => {
      const e = row.original;
      return (
        <details className="min-w-72" data-log={e.id}>
          <summary className="cursor-pointer font-medium">{e.question}</summary>
          <div className="mt-2 space-y-1">
            {e.interpretedAs && <p className="text-xs text-muted">↪ Interpreted as: {e.interpretedAs}</p>}
            <EvidenceAnswer sentences={e.sentences} quality={e.quality} retries={e.retries} />
          </div>
        </details>
      );
    },
  },
  { id: 'bench', header: 'Bench', accessorFn: (e) => e.bench },
  {
    id: 'how',
    header: 'Answered',
    accessorFn: (e) => (e.fromRecord ? 'From record' : e.retries ? 'Refined once' : 'Fresh'),
    cell: ({ getValue }) => <Badge tone={getValue() === 'From record' ? 'navy' : 'neutral'}>{String(getValue())}</Badge>,
  },
  {
    id: 'quality',
    header: 'Evidence',
    accessorFn: (e) => e.quality,
    cell: ({ row }) => (row.original.quality === 'low' ? <Badge tone="warning" icon="warn">Low evidence</Badge> : <Badge tone="success" icon="check">Evidence ok</Badge>),
  },
];

function HearingLog({ entries }: { entries: HearingLogEntry[] }) {
  return (
    <Card aria-label="Hearing log">
      <CardHeader title={`Hearing log (${entries.length})`} description="Every answer, newest first. Kept after reload and included in Export." />
      <DataTable label="Hearing log" columns={LOG_COLUMNS} data={entries} getRowId={(e) => e.id} filterPlaceholder="Filter questions" empty="No answers yet." />
    </Card>
  );
}

export default function HearingPage() {
  const ai = useInferenceStatus();
  const modelsReady = ai.state === 'ready';
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [config, setConfig] = useState<AppConfig | undefined>();
  const [rules, setRules] = useState<RuleSet | undefined>();
  const [release, setRelease] = useState<ReleaseRecord | undefined>();
  const [rows, setRows] = useState<ReleaseRows | undefined>();
  const [rowVectors, setRowVectors] = useState<VectorBlock | undefined>();
  const [matchVectors, setMatchVectors] = useState<VectorBlock | undefined>();
  const [caseFile, setCaseFile] = useState<{ entries: CaseFileEntry[]; vectors?: VectorBlock }>({ entries: [] });
  const [recordCount, setRecordCount] = useState(0);
  const [log, setLog] = useState<HearingLogEntry[]>([]);
  const [devSeed, setDevSeed] = useState<DevSeed>('off');
  const [question, setQuestion] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [inputError, setInputError] = useState<string | undefined>();
  const [turns, setTurnsState] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | undefined>(undefined);

  const setTurns = useCallback(
    (fn: (ts: Turn[]) => Turn[]) =>
      setTurnsState((ts) => {
        const next = fn(ts);
        if (release) sessionFor(release.id).turns = next;
        return next;
      }),
    [release],
  );

  const refreshMemory = useCallback(async (releaseId: string) => {
    const [rec, entries, vectors, record] = await Promise.all([getRelease(releaseId), getCaseFile(releaseId), getCaseFileVectors(releaseId), getRecord(releaseId)]);
    setRelease(rec);
    setCaseFile({ entries, vectors });
    setRecordCount(record.length);
  }, []);

  useEffect(() => {
    let alive = true; // ignore results that arrive after the page is left
    (async () => {
      const cfg = await loadAppConfig();
      const settings = await getAppSettings();
      const rec = settings.activeReleaseId ? await getRelease(settings.activeReleaseId) : undefined;
      const data = rec && {
        rows: await getRows(rec.id),
        vectors: await getVectors(rec.id),
        match: await getMatchVectors(rec.id),
        entries: await getCaseFile(rec.id),
        cfVectors: await getCaseFileVectors(rec.id),
        record: await getRecord(rec.id),
        log: await getHearings(rec.id),
      };
      if (!alive) return;
      setConfig(cfg);
      setRules(parseRules(settings.verdictRules).rules);
      setRelease(rec);
      if (rec && data) {
        setRows(data.rows);
        setRowVectors(data.vectors);
        setMatchVectors(data.match);
        setCaseFile({ entries: data.entries, vectors: data.cfVectors });
        setRecordCount(data.record.length);
        setLog(data.log);
        setTurnsState(sessionFor(rec.id).turns);
      }
    })()
      .catch((e) => alive && setLoadError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, []);

  const embedModelId = modelsReady ? ai.embed.modelId : config?.embedModel;
  const indexed = !!release && !!rowVectors && !!embedModelId && !needsReindex(release, embedModelId);
  const blocker = !modelsReady ? 'models' : !release ? 'release' : !indexed ? 'index' : undefined;

  const deps = useMemo((): HearingDeps | undefined => {
    if (!config || !rows || !rowVectors || !release || !rules) return undefined;
    const metrics = computeMetrics(rows, buildDocket(rows, matchVectors, config.inferredThreshold));
    return {
      modelsReady,
      releaseId: release.id,
      releaseIndexed: indexed,
      rows,
      rowVectors,
      metrics,
      modules: [...new Set([...rows.requirements, ...rows.tests, ...rows.defects].map((r) => r.module))],
      record: {
        context: {
          releaseId: release.id,
          dataHash: release.dataHash,
          caseFileVer: release.caseFileVer,
          embedModelId: embedModelId ?? '',
          inferredThreshold: config.inferredThreshold,
          rulesKey: JSON.stringify(rules),
        },
        threshold: config.recordThreshold,
        load: () => getRecord(release.id),
        save: async (entries) => {
          await saveRecord(release.id, entries);
          setRecordCount(entries.length);
        },
      },
      caseFile: { ...caseFile, threshold: config.caseFileThreshold },
      evidence: { ok: config.evidenceOk, weak: config.evidenceWeak },
      embedDocs: (ts) => inferenceClient.embedBatch(ts, 'doc'),
      hearings: {
        load: () => getHearings(release.id),
        save: async (list) => {
          await saveHearings(release.id, list);
          setLog(list);
        },
      },
      rewriteChat: new ChatLiteRT({ maxOutputTokens: REWRITE_MAX_TOKENS }),
      embedModelId: embedModelId ?? '',
      embedQuery: (t) => inferenceClient.embed(t, 'query'),
      embedQueries: (ts) => inferenceClient.embedBatch(ts, 'query'),
      countTokens: async (t) => (await inferenceClient.countTokens(t)).count,
      chat: new ChatLiteRT({ maxOutputTokens: MAX_OUTPUT_TOKENS }),
      clerk: { threshold: config.clerkThreshold, margin: config.clerkMargin },
      topK: TOP_K,
      budgetTokens: config.maxNumTokens - MAX_OUTPUT_TOKENS - TOKEN_RESERVE,
    };
  }, [config, rules, rows, rowVectors, matchVectors, release, caseFile, modelsReady, indexed, embedModelId]);

  const updateTurn = (id: number, patch: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  const run = async (turnId: number, input: Partial<HearingStateT>) => {
    if (!deps || !release) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    let text = '';
    try {
      const seedAnswers = import.meta.env.DEV && devSeed !== 'off' ? (devSeed === 'once' ? [DEV_BAD_ANSWER] : [DEV_BAD_ANSWER, DEV_BAD_ANSWER]) : undefined;
      const onRetry = () => {
        text = '';
        updateTurn(turnId, { answer: '', refining: true });
      };
      const state = await runHearing(input, { ...deps, seedAnswers, onRetry, onToken: (t) => updateTurn(turnId, { answer: (text += t) }) }, ctrl.signal, sessionFor(release.id).threadId);
      updateTurn(turnId, { state, answer: state.answer, status: 'done', refining: false });
    } catch (e) {
      if (ctrl.signal.aborted) updateTurn(turnId, { status: 'stopped' });
      else updateTurn(turnId, { status: 'error', error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (abortRef.current === ctrl) abortRef.current = undefined;
      setBusy(false);
    }
  };

  const ask = (text: string) => {
    if (!release) return;
    setInputError(undefined);
    try {
      prepareQuestion(text);
    } catch (e) {
      if (e instanceof HearingError) return setInputError(e.message);
      throw e;
    }
    const id = sessionFor(release.id).nextId++;
    setTurns((ts) => [...ts, { id, question: text.trim(), answer: '', status: 'running' }]);
    setQuestion('');
    void run(id, freshQuestion(text));
  };

  const askFresh = (t: Turn) => {
    updateTurn(t.id, { answer: '', status: 'running', state: undefined });
    void run(t.id, freshQuestion(t.question, { skipRecord: true, replaceRecordId: t.state?.recordId }));
  };

  const override = (t: Turn, bench: Bench) => {
    if (!t.state || bench === t.state.bench) return;
    const { turns: _turns, ...prev } = t.state;
    updateTurn(t.id, { answer: '', status: 'running', error: undefined, state: { ...t.state, bench, benchScore: prev.benchScores?.[bench], benchReason: 'override', evidence: [], dropped: [], fromRecord: false } });
    void run(t.id, { ...prev, bench, benchOverride: bench, answer: undefined, fromRecord: false, recordId: undefined, skipRecord: undefined });
  };

  const pin = async (type: CaseFileType, text: string) => {
    if (!release) return;
    await addCaseFileEntry(release.id, { type, text, source: 'answer' }, (ts) => inferenceClient.embedBatch(ts, 'doc'));
    await refreshMemory(release.id);
  };

  const addToRuling = async (t: Turn) => {
    if (!release || !t.state) return;
    const s = t.state;
    const item = { id: newLogId('ru'), at: new Date().toISOString(), kind: 'answer' as const, question: t.question, answer: t.answer, sentences: s.sentences ?? [], quality: s.quality ?? 'ok', sources: s.sources ?? [] };
    await saveRuling(release.id, [...(await getRuling(release.id)), item]);
  };

  const clearRecord = async () => {
    if (!release) return;
    await saveRecord(release.id, []);
    setRecordCount(0);
    toast.success('Saved answers cleared');
  };

  const chips = chipsFor(rows);
  const tooLong = question.trim().replace(/\s+/g, ' ').length > MAX_QUESTION_CHARS;

  return (
    <section className="space-y-6">
      <PageHeader
        title="Hearing"
        description="Ask about the release. The Clerk picks a bench, the answer cites the rows it uses, and it never gives the verdict."
        actions={
          release ? (
            <Button variant="secondary" onClick={() => setConfirmClear(true)} disabled={busy || recordCount === 0} disabledReason={busy ? 'An answer is running' : 'No saved answers'}>
              Clear saved answers
            </Button>
          ) : undefined
        }
      />

      {loading && <p className="text-muted">Loading release…</p>}
      {loadError && <Alert tone="error" role="alert">{loadError}</Alert>}

      {!loading && blocker === 'models' && (
        <Alert tone="warning" role="note">
          {ai.state === 'loading' ? (
            <>
              Loading the models… (progress on the{' '}
              <Link to="/loader" className="font-medium underline">
                Loader
              </Link>{' '}
              page)
            </>
          ) : (
            <>
              Load the models first:{' '}
              <Link to="/loader" className="font-medium underline">
                Loader
              </Link>
              .
            </>
          )}
        </Alert>
      )}
      {!loading && blocker === 'release' && (
        <Alert tone="info" role="note">
          No release filed yet:{' '}
          <Link to="/filing" className="font-medium underline">
            File a release
          </Link>
          .
        </Alert>
      )}
      {!loading && blocker === 'index' && (
        <Alert tone="warning" role="note">
          This release must be re-indexed for the current model:{' '}
          <Link to="/filing" className="font-medium underline">
            Re-index on Filing
          </Link>
          .
        </Alert>
      )}

      {release && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm" aria-label="Hearing context">
          <div>
            <dt className="text-xs text-muted">Release</dt>
            <dd className="font-semibold text-navy">{release.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Case File</dt>
            <dd className="font-semibold text-navy">{caseFile.entries.length} entries</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Saved answers</dt>
            <dd className="font-semibold text-navy">{recordCount}</dd>
          </div>
        </dl>
      )}

      {turns.length > 0 && (
        <ol className="space-y-3" aria-label="Hearing">
          {turns.map((t, i) => (
            <TurnView
              key={t.id}
              t={t}
              busy={busy}
              latest={i === turns.length - 1}
              metrics={deps?.metrics}
              onOverride={(b) => override(t, b)}
              onAskFresh={() => askFresh(t)}
              onPin={pin}
              onRuling={() => addToRuling(t)}
            />
          ))}
        </ol>
      )}

      <Card aria-label="Ask a question" className="sticky bottom-3 z-10 shadow-[0_8px_24px_rgba(15,23,42,0.10)]">
        <label htmlFor="question" className="font-semibold">
          Your question
        </label>
        <textarea
          id="question"
          rows={2}
          className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm disabled:opacity-60"
          placeholder={blocker ? 'Not available yet (see above).' : 'e.g. Which P1 requirements have no tests? Follow-ups like “What about Refunds?” work too.'}
          value={question}
          disabled={!!blocker || busy}
          onChange={(e) => {
            setQuestion(e.target.value);
            setInputError(undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (!busy && !blocker && !tooLong) ask(question);
            }
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => ask(question)} disabled={!!blocker || busy || tooLong} disabledReason={blocker ? 'Not available yet (see above)' : busy ? 'An answer is running' : 'The question is too long'}>
            Ask
          </Button>
          <Button variant="secondary" onClick={() => abortRef.current?.abort()} disabled={!busy}>
            Stop
          </Button>
          <span className={`text-xs ${tooLong ? 'text-red-800' : 'text-muted'}`}>
            {question.trim().replace(/\s+/g, ' ').length} / {MAX_QUESTION_CHARS}
          </span>
        </div>
        {inputError && <Alert tone="error">{inputError}</Alert>}
        <div className="flex flex-wrap gap-2" aria-label="Suggestions">
          {chips.map((c) => (
            <button key={c} type="button" className="rounded-full border border-line bg-white px-3 py-1 text-[13px] text-navy hover:bg-parchment disabled:cursor-not-allowed disabled:opacity-55" disabled={!!blocker || busy} onClick={() => ask(c)}>
              {c}
            </button>
          ))}
        </div>
        {import.meta.env.DEV && (
          <label className="block text-xs text-muted">
            Dev only — seed a bad answer (3 of 4 sentences without evidence):{' '}
            <select aria-label="Dev seed" className={select} value={devSeed} onChange={(e) => setDevSeed(e.target.value as DevSeed)}>
              <option value="off">off</option>
              <option value="once">bad once (retry fixes it)</option>
              <option value="twice">bad twice (stays bad)</option>
            </select>
          </label>
        )}
      </Card>

      {release && <HearingLog entries={log} />}

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Clear saved answers?"
        description={`${recordCount} saved answer(s) for ${release?.name ?? 'this release'} will be removed. The Case File and Hearing log stay.`}
        confirmLabel="Clear answers"
        destructive
        onConfirm={() => {
          setConfirmClear(false);
          void clearRecord();
        }}
      />
    </section>
  );
}
