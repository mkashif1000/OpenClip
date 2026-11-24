import { Suspense, lazy, useEffect, useState } from 'react';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
import { RefreshCw, X } from 'lucide-react';
import { useUIStore } from '@/stores/uiStore';
import { isChunkLoadError, reloadForUpdate } from '@/lib/chunkReload';

import { SettingsModal } from '@/components/settings/SettingsModal';
import { safeImport } from '@/lib/chunkReload';

// Each surface is its own chunk: the landing page never downloads the editor,
// and the editor never downloads the landing page. Big win on phones and slow
// connections.
const LandingPage = lazy(() => safeImport(() => import('@/components/landing/LandingPage'), 'landing').then((m) => ({ default: m.LandingPage })));
const QuickModeWorkspace = lazy(() => safeImport(() => import('@/components/quick/QuickModeWorkspace'), 'quick').then((m) => ({ default: m.QuickModeWorkspace })));
const ImportTab = lazy(() => safeImport(() => import('@/components/tabs/ImportTab'), 'import').then((m) => ({ default: m.ImportTab })));
const EditTab = lazy(() => safeImport(() => import('@/components/tabs/EditTab'), 'edit').then((m) => ({ default: m.EditTab })));
const StyleTab = lazy(() => safeImport(() => import('@/components/tabs/StyleTab'), 'style').then((m) => ({ default: m.StyleTab })));
const ProcessTab = lazy(() => safeImport(() => import('@/components/tabs/ProcessTab'), 'process').then((m) => ({ default: m.ProcessTab })));

function Loading() {
  return (
    <div className="flex h-full min-h-[50vh] items-center justify-center" role="status" aria-label="Loading">
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/15 border-t-white/70" />
    </div>
  );
}

export function AppShell() {
  const activeTab = useUIStore((s) => s.activeTab);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const workspaceMode = useUIStore((s) => s.workspaceMode);
  const isLandingPage = useUIStore((s) => s.isLandingPage);
  const setLandingPage = useUIStore((s) => s.setLandingPage);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  // Ask the browser to mark OPFS as persistent so multi-GB videos don't get
  // evicted under disk pressure. Best-effort and idempotent — most browsers
  // grant it silently for installed-PWA / engaged sites; we don't gate on it.
  useEffect(() => {
    (async () => {
      try {
        const { opfsRequestPersistent } = await import('@/services/opfs');
        await opfsRequestPersistent();
      } catch { /* best-effort */ }
    })();
  }, []);

  // Small keyboard layer for power users: Ctrl/Cmd+1–4 follows the header tab
  // order. (Escape no longer cancels renders — it closed dialogs AND killed a
  // long export at the same time.) Typing in fields is never intercepted.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
      if (!event.ctrlKey && !event.metaKey) return;
      const tabs = ['import', 'edit', 'style', 'process'] as const; // = header order
      const index = Number(event.key) - 1;
      if (index >= 0 && index < tabs.length) {
        event.preventDefault();
        setActiveTab(tabs[index]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setActiveTab]);

  // Stale-deploy detection. Vite emits `vite:preloadError` when a hashed
  // chunk URL referenced by index.html no longer exists on the CDN (which
  // happens after we redeploy and the user's tab was already open). We also
  // listen for any uncaught promise rejection that looks like a chunk error,
  // plus a custom event from our safeImport() helper.
  useEffect(() => {
    const onChunkProblem = () => setUpdateAvailable(true);
    const onPreloadError = (e: Event) => {
      e.preventDefault();
      setUpdateAvailable(true);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      if (isChunkLoadError(e.reason)) {
        e.preventDefault();
        setUpdateAvailable(true);
      }
    };
    const onError = (e: ErrorEvent) => {
      if (isChunkLoadError(e.error) || isChunkLoadError({ message: e.message })) {
        setUpdateAvailable(true);
      }
    };
    window.addEventListener('vite:preloadError', onPreloadError as EventListener);
    window.addEventListener('app:chunk-reload-required', onChunkProblem);
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('error', onError);
    return () => {
      window.removeEventListener('vite:preloadError', onPreloadError as EventListener);
      window.removeEventListener('app:chunk-reload-required', onChunkProblem);
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('error', onError);
    };
  }, []);

  if (isLandingPage) {
    return (
      <div className="min-h-screen bg-[#070709] text-text relative">
        <Suspense fallback={<Loading />}>
          <LandingPage onOpenWorkspace={() => setLandingPage(false)} />
        </Suspense>
        <SettingsModal />
        {updateAvailable && <UpdateAvailableBanner onDismiss={() => setUpdateAvailable(false)} />}
      </div>
    );
  }

  if (workspaceMode === 'quick') {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#080808]"><Loading /></div>}>
        <QuickModeWorkspace />
      </Suspense>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#080808] relative overflow-hidden">
      {/* Ambient light bloom — purely cosmetic, fixed behind everything. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-70"
        style={{
          background:
            'radial-gradient(800px 380px at 14% 8%, rgba(255,255,255,0.06), transparent 70%),' +
            'radial-gradient(700px 380px at 90% 95%, rgba(255,255,255,0.04), transparent 70%)',
        }}
      />
      <div className="px-3 pt-3 pb-2 sm:px-6 sm:pt-4">
        <Header />
      </div>
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <div className="flex-1 flex flex-col overflow-hidden bg-surface rounded-tl-2xl border-t border-l border-border relative z-0">
          <div className="flex-1 overflow-auto">
            <div key={activeTab} className="animate-rise h-full">
              <Suspense fallback={<Loading />}>
                {activeTab === 'import' && <ImportTab />}
                {activeTab === 'edit' && <EditTab />}
                {activeTab === 'style' && <StyleTab />}
                {activeTab === 'process' && <ProcessTab />}
              </Suspense>
            </div>
          </div>
        </div>
      </div>
      <SettingsModal />
      {updateAvailable && <UpdateAvailableBanner onDismiss={() => setUpdateAvailable(false)} />}
    </div>
  );
}

function UpdateAvailableBanner({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-stretch gap-0 rounded-2xl glass-strong border border-white/15 shadow-pop max-w-md animate-rise"
    >
      <div className="flex items-center gap-3 pl-4 pr-2 py-3">
        <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
          <RefreshCw className="w-4 h-4 text-text" strokeWidth={2} />
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-text leading-tight">A newer version of OpenClip is live</p>
          <p className="text-[11px] text-text-muted leading-snug mt-0.5">
            Reload to pick up the latest build. Your projects + media stay safe in browser storage.
          </p>
        </div>
      </div>
      <button
        onClick={reloadForUpdate}
        className="px-4 py-3 bg-white text-black hover:bg-accent-hover text-sm font-medium border-l border-white/15"
      >
        Reload
      </button>
      <button
        onClick={onDismiss}
        className="p-2 text-text-muted hover:text-text border-l border-white/8"
        title="Dismiss"
        aria-label="Dismiss"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
