/**
 * An answer with per-sentence evidence tags (Architecture §6.3.7): icon + text per sentence,
 * ❌ sentences struck through with "No evidence on record", metrics strip, Verdict link,
 * "Refined once" and the low-quality banner.
 */
import { Link } from 'react-router-dom';
import { TAG_UI, type SentenceCheck } from '../lib/evidence';
import type { Metrics } from '../lib/metrics';
import { Badge } from './ui/badge';
import { Alert } from './ui/alert';

const TAG_BADGE: Record<SentenceCheck['tag'], { tone: 'success' | 'warning' | 'danger' | 'neutral'; icon?: 'check' | 'warn' | 'x' }> = {
  supported: { tone: 'success', icon: 'check' },
  weak: { tone: 'warning', icon: 'warn' },
  unsupported: { tone: 'danger', icon: 'x' },
  neutral: { tone: 'neutral' },
};

export function MetricsStrip({ m }: { m: Metrics }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2 text-xs text-muted" aria-label="Metrics strip">
      <span>Pass rate {m.pass_rate.toFixed(1)}%</span>
      <span>Executed {m.execution_rate.toFixed(1)}%</span>
      <span>Open Blocker / Critical {m.open_blockers} / {m.open_criticals}</span>
      <span>Uncovered {m.uncovered_pct.toFixed(1)}%</span>
      <Link to="/verdict" className="underline">
        Verdict →
      </Link>
    </p>
  );
}

export function EvidenceAnswer({ sentences, quality, retries, metrics }: { sentences: SentenceCheck[]; quality?: 'ok' | 'low'; retries?: number; metrics?: Metrics }) {
  return (
    <div className="space-y-2">
      {quality === 'low' && (
        <Alert tone="error" role="alert">
          More than a third of this answer is not backed by the release data. Check the sources before using it. It was not saved to the Record.
        </Alert>
      )}
      <ul className="space-y-1.5 text-sm" aria-label="Answer with evidence tags">
        {sentences.map((s, i) => {
          const ui = TAG_UI[s.tag];
          const why = s.detail ?? (s.score !== undefined ? `closest source ${s.best ?? ''} ${s.score.toFixed(2)}`.trim() : undefined);
          return (
            <li key={i} className="flex items-start gap-2" data-tag={s.tag}>
              <Badge tone={TAG_BADGE[s.tag].tone} icon={TAG_BADGE[s.tag].icon} className="mt-0.5" title={why}>
                {ui.text}
              </Badge>
              <span>
                {s.tag === 'unsupported' ? <span className="text-muted line-through">{s.text}</span> : s.text}
                {why && s.tag !== 'neutral' && <span className="ml-1 text-xs text-muted">({why})</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {(retries ?? 0) > 0 && <Badge tone="outline">↻ Refined once</Badge>}
      </div>
      {metrics && <MetricsStrip m={metrics} />}
    </div>
  );
}
