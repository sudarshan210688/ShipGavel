import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Gavel } from 'lucide-react';
import { PAGES } from '../pages/pages';
import { useInferenceStatus } from '../inference/inferenceClient';
import { getAppSettings, getRelease, getVerdicts } from '../lib/store';
import { DATA_CHANGED } from '../lib/events';
import { Badge, VERDICT_BADGE, type VerdictValue } from './ui/badge';
import { cn } from '../lib/cn';

interface HeaderState {
  release?: string;
  verdict?: VerdictValue;
}

/** Navy app bar: brand, page navigation, current release, its verdict and the models' state. */
export function AppHeader() {
  const ai = useInferenceStatus();
  const { pathname } = useLocation();
  const [s, setS] = useState<HeaderState>({});

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const { activeReleaseId } = await getAppSettings();
        const rec = activeReleaseId ? await getRelease(activeReleaseId) : undefined;
        const verdicts = rec ? await getVerdicts(rec.id) : [];
        const latest = verdicts.find((v) => v.dataHash === rec?.dataHash); // newest first
        if (alive) setS({ release: rec?.name, verdict: latest?.verdict });
      } catch {
        if (alive) setS({});
      }
    };
    void load();
    window.addEventListener(DATA_CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener(DATA_CHANGED, load);
    };
  }, [pathname]);

  const models =
    ai.state === 'ready'
      ? { dot: 'bg-green-400', text: 'Models ready' }
      : ai.state === 'loading'
        ? { dot: 'bg-sky-300 animate-pulse', text: 'Models loading' }
        : ai.state === 'error'
          ? { dot: 'bg-red-400', text: 'Models failed' }
          : { dot: 'bg-amber-300', text: 'Models not loaded' };

  return (
    <header className="border-b-[3px] border-brass bg-navy text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
        <Link to="/loader" className="flex items-center gap-2 rounded" aria-label="ShipGavel home">
          <Gavel aria-hidden="true" className="size-5 text-brass-light" />
          <span className="font-display text-lg tracking-wide">ShipGavel</span>
        </Link>
        <nav aria-label="Main">
          <ul className="flex flex-wrap gap-1">
            {PAGES.map((page) => (
              <li key={page.path}>
                <NavLink
                  to={page.path}
                  className={({ isActive }) =>
                    cn(
                      'block rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass-light',
                      isActive ? 'bg-white/15 text-white' : 'text-slate-200 hover:bg-white/10 hover:text-white',
                    )
                  }
                >
                  {page.name}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2" aria-label="Release status">
          {s.release && <span className="max-w-56 truncate text-[13px] text-slate-200" title={s.release}>{s.release}</span>}
          {s.verdict && (
            <Link to="/verdict" className="rounded-full" aria-label={`Verdict: ${s.verdict}`}>
              <Badge tone={VERDICT_BADGE[s.verdict].tone} icon={VERDICT_BADGE[s.verdict].icon}>
                {s.verdict}
              </Badge>
            </Link>
          )}
          <Link to="/loader" className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium" aria-label={models.text}>
            <span aria-hidden="true" className={cn('size-2 rounded-full', models.dot)} />
            {models.text}
          </Link>
        </div>
      </div>
    </header>
  );
}
