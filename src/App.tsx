import { lazy, Suspense, useEffect } from 'react';
import { autoLoadModels } from './inference/autoLoad';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PAGES } from './pages/pages';
import { AppHeader } from './components/AppHeader';
import { TooltipProvider } from './components/ui/tooltip';
import { Toaster } from './components/ui/toaster';
import { COPYRIGHT } from './lib/copyright';
import LoaderPage from './pages/Loader';
import FilingPage from './pages/Filing';
import HearingPage from './pages/Hearing';
import DocketPage from './pages/Docket';
import VerdictPage from './pages/Verdict';
import CaseFilePage from './pages/CaseFile';
import SettingsPage from './pages/Settings';

// Dev-only P1 spike page (removed from production builds).
const SpikePage = import.meta.env.DEV ? lazy(() => import('./spike/Spike')) : null;

export default function App() {
  // Load the models without a click when they are already in browser storage (T6.10a).
  useEffect(() => {
    void autoLoadModels();
  }, []);

  // A page title per route, so the tab and screen readers name the current page.
  const { pathname } = useLocation();
  useEffect(() => {
    const page = PAGES.find((p) => p.path === pathname);
    document.title = page ? `${page.name} · ShipGavel` : 'ShipGavel';
  }, [pathname]);

  return (
    <TooltipProvider delayDuration={200}>
    <div className="flex min-h-full flex-col">
      <a href="#main" className="skip-link" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
        Skip to content
      </a>
      <AppHeader />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 px-6 py-8 outline-none">
        <Routes>
          <Route path="/" element={<Navigate to="/loader" replace />} />
          <Route path="/loader" element={<LoaderPage />} />
          <Route path="/filing" element={<FilingPage />} />
          <Route path="/hearing" element={<HearingPage />} />
          <Route path="/docket" element={<DocketPage />} />
          <Route path="/verdict" element={<VerdictPage />} />
          <Route path="/case-file" element={<CaseFilePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          {SpikePage && (
            <Route
              path="/spike"
              element={
                <Suspense fallback={<p>Loading spike…</p>}>
                  <SpikePage />
                </Suspense>
              }
            />
          )}
          <Route path="*" element={<Navigate to="/loader" replace />} />
        </Routes>
      </main>
      <footer className="border-t border-line py-4 text-center text-xs text-muted">ShipGavel · {COPYRIGHT}</footer>
      <Toaster />
    </div>
    </TooltipProvider>
  );
}
