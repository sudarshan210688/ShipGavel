import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { inferenceClient, useInferenceStatus } from '../inference/inferenceClient';
import { CASEFILE_TYPES, addCaseFileEntry, deleteCaseFileEntry, updateCaseFileEntry, type CaseFileType } from '../lib/casefile';
import type { CaseFileEntry, ReleaseRecord } from '../lib/schemas';
import { getAppSettings, getCaseFile, getRelease } from '../lib/store';
import { input, select } from '../theme/ui';
import { Button } from '../components/ui/button';
import { Card, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Badge } from '../components/ui/badge';
import { Alert } from '../components/ui/alert';
import { DataTable, type ColumnDef } from '../components/ui/data-table';
import { ConfirmDialog } from '../components/ui/confirm-dialog';
import { toast } from '../components/ui/toaster';

const embedDocs = (texts: string[]) => inferenceClient.embedBatch(texts, 'doc');
const SOURCE_LABEL: Record<string, string> = { auto: 'From test data', answer: 'From a Hearing answer', user: 'Added here' };
const TYPE_LABEL = Object.fromEntries(CASEFILE_TYPES.map((t) => [t.type, t.label])) as Record<CaseFileType, string>;
const TYPE_TONE: Record<CaseFileType, 'navy' | 'warning' | 'neutral'> = { decision: 'navy', flaky: 'warning', note: 'neutral' } as Record<CaseFileType, 'navy' | 'warning' | 'neutral'>;
const textarea = 'w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm';

export default function CaseFilePage() {
  const ai = useInferenceStatus();
  const canEmbed = ai.state === 'ready';
  const [loading, setLoading] = useState(true);
  const [release, setRelease] = useState<ReleaseRecord | undefined>();
  const [entries, setEntries] = useState<CaseFileEntry[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | undefined>();
  const [newText, setNewText] = useState('');
  const [newType, setNewType] = useState<CaseFileType>('decision');
  const [typeFilter, setTypeFilter] = useState<CaseFileType | 'all'>('all');
  const [editing, setEditing] = useState<{ id: string; text: string; type: CaseFileType; orig: string } | undefined>();
  const [deleting, setDeleting] = useState<CaseFileEntry | undefined>();

  const refresh = useCallback(async (id: string) => {
    const [rec, list] = await Promise.all([getRelease(id), getCaseFile(id)]);
    setRelease(rec);
    setEntries(list);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { activeReleaseId } = await getAppSettings();
      const rec = activeReleaseId ? await getRelease(activeReleaseId) : undefined;
      const list = rec ? await getCaseFile(rec.id) : [];
      if (!alive) return;
      setRelease(rec);
      setEntries(list);
    })()
      .catch((e) => alive && setMessage({ ok: false, text: `Browser storage unavailable: ${e instanceof Error ? e.message : String(e)}` }))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const change = async (p: Promise<unknown>, done: string) => {
    try {
      await p;
      if (release) await refresh(release.id);
      setMessage(undefined);
      toast.success(done, { description: 'Saved answers that depended on it will be answered fresh.' });
      return true;
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
      return false;
    }
  };

  const add = async () => {
    if (!release) return;
    if (await change(addCaseFileEntry(release.id, { type: newType, text: newText, source: 'user' }, embedDocs), 'Entry added')) setNewText('');
  };

  const columns = useMemo<ColumnDef<CaseFileEntry>[]>(
    () => [
      {
        id: 'type',
        header: 'Type',
        accessorFn: (e) => TYPE_LABEL[e.type],
        cell: ({ row }) =>
          editing?.id === row.original.id ? (
            <select aria-label="Entry type" className={select} value={editing.type} onChange={(x) => setEditing({ ...editing, type: x.target.value as CaseFileType })}>
              {CASEFILE_TYPES.map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </select>
          ) : (
            <Badge tone={TYPE_TONE[row.original.type] ?? 'neutral'}>{TYPE_LABEL[row.original.type]}</Badge>
          ),
      },
      {
        id: 'text',
        header: 'Entry',
        accessorFn: (e) => e.text,
        cell: ({ row }) =>
          editing?.id === row.original.id ? (
            <textarea aria-label="Edit entry" rows={3} className={`${textarea} min-w-72`} value={editing.text} onChange={(x) => setEditing({ ...editing, text: x.target.value })} />
          ) : (
            <p className="min-w-72 whitespace-pre-wrap" data-entry={row.original.id}>
              {row.original.text}
            </p>
          ),
      },
      { id: 'source', header: 'Source', accessorFn: (e) => SOURCE_LABEL[e.source] ?? e.source },
      { id: 'added', header: 'Added', accessorFn: (e) => e.createdAt, cell: ({ row }) => <span className="whitespace-nowrap">{new Date(row.original.createdAt).toLocaleString()}</span> },
      {
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const e = row.original;
          if (editing?.id === e.id) {
            const reworded = editing.text.trim() !== editing.orig;
            return (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={!editing.text.trim() || (!canEmbed && reworded)}
                  disabledReason={!editing.text.trim() ? 'The entry is empty' : 'Rewording needs the models (Loader)'}
                  onClick={() => release && change(updateCaseFileEntry(release.id, e.id, { text: editing.text, type: editing.type }, embedDocs), 'Entry saved').then((ok) => ok && setEditing(undefined))}
                >
                  Save
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing(undefined)}>
                  Cancel
                </Button>
              </div>
            );
          }
          return (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setEditing({ id: e.id, text: e.text, type: e.type, orig: e.text })} aria-label={`Edit entry: ${e.text.slice(0, 40)}`}>
                Edit
              </Button>
              <Button size="sm" variant="quiet" className="text-red-800" onClick={() => setDeleting(e)} aria-label={`Delete entry: ${e.text.slice(0, 40)}`}>
                Delete
              </Button>
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, canEmbed, release],
  );

  const shown = entries.filter((e) => typeFilter === 'all' || e.type === typeFilter);

  return (
    <section className="space-y-6">
      <PageHeader title="Case File" description="Decisions, flaky modules and notes kept for this release. Hearing answers recall the relevant ones." />

      {loading && <p className="text-muted">Loading…</p>}
      {!loading && !release && (
        <Alert tone="info">
          No release filed yet.{' '}
          <Link to="/filing" className="font-medium underline">
            File a release
          </Link>{' '}
          first.
        </Alert>
      )}
      {message && <Alert tone={message.ok ? 'success' : 'error'}>{message.text}</Alert>}

      {release && (
        <>
          {!canEmbed && (
            <Alert tone="info" role="note">
              Adding or rewording entries needs the models (
              <Link to="/loader" className="font-medium underline">
                Loader
              </Link>
              ). Deleting and changing the type work without them.
            </Alert>
          )}

          <Card aria-label="Add an entry">
            <CardHeader title="Add an entry" />
            <div className="flex flex-wrap items-start gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="new-entry-type" className="font-semibold">
                  Type
                </label>
                <select id="new-entry-type" aria-label="New entry type" className={input} value={newType} onChange={(e) => setNewType(e.target.value as CaseFileType)}>
                  {CASEFILE_TYPES.map((t) => (
                    <option key={t.type} value={t.type}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex min-w-72 flex-1 flex-col gap-1.5">
                <label htmlFor="new-entry" className="font-semibold">
                  Entry
                </label>
                <textarea id="new-entry" aria-label="New entry" rows={2} className={textarea} placeholder="e.g. Decision: Refund to UPI may ship behind a feature flag if BUG-77 is not fixed." value={newText} onChange={(e) => setNewText(e.target.value)} />
              </div>
              <Button className="mt-7" onClick={add} disabled={!canEmbed || !newText.trim()} disabledReason={!canEmbed ? 'Load the models first (Loader)' : 'Write the entry first'}>
                Add
              </Button>
            </div>
          </Card>

          <Card aria-label="Entries">
            <CardHeader title={`Entries (${entries.length})`} description={`Release ${release.name} · version ${release.caseFileVer}`} />
            <DataTable
              label="Case File entries"
              columns={columns}
              data={shown}
              getRowId={(e) => e.id}
              filterPlaceholder="Filter entries"
              empty="No entries yet. Add one above or use Add to Case File on a Hearing answer."
              toolbar={
                <>
                  <label htmlFor="casefile-type" className="text-[13px] text-slate-700">
                    Type
                  </label>
                  <select id="casefile-type" className={select} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as CaseFileType | 'all')}>
                    <option value="all">All ({entries.length})</option>
                    {CASEFILE_TYPES.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.label} ({entries.filter((e) => e.type === t.type).length})
                      </option>
                    ))}
                  </select>
                </>
              }
            />
          </Card>

          <ConfirmDialog
            open={!!deleting}
            onOpenChange={(o) => !o && setDeleting(undefined)}
            title="Delete this entry?"
            description={deleting ? `"${deleting.text.slice(0, 160)}${deleting.text.length > 160 ? '…' : ''}" will be removed from the Case File.` : ''}
            confirmLabel="Delete"
            destructive
            onConfirm={() => {
              if (release && deleting) void change(deleteCaseFileEntry(release.id, deleting.id), 'Entry deleted');
              setDeleting(undefined);
            }}
          />
        </>
      )}
    </section>
  );
}
