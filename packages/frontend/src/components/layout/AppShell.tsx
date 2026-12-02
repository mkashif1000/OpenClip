import { CommandPalette } from './CommandPalette';
import { Suspense, lazy, useEffect, useState } from 'react';
import { NavSidebar, MobileTopBar } from './NavSidebar';
import { RefreshCw, X } from 'lucide-react';
import { useUIStore } from '@/stores/uiStore';
import { isChunkLoadError, reloadForUpdate } from '@/lib/chunkReload';

import { SettingsModal } from '@/components/settings/SettingsModal';
import { LinkedVideoBanner } from './LinkedVideoBanner';
import { safeImport } from '@/lib/chunkReload';

// Each surface is its own chunk: the landing page never downloads the editor,
// and the editor never downloads the landing page. Big win on phones and slow
// connections.
const LandingPage = lazy(() => safeImport(() => import('@/components/landing/LandingPage'), 'landing').then((m) => ({ default: m.LandingPage })));
const loadImport = () => safeImport(() => import('@/components/tabs/ImportTab'), 'import');
// The editor is the one from the opus-clone branch (full screen, its own top bar).
const loadEdit = () => safeImport(() => import('@/components/opus/OpusEditorPage'), 'edit');
const loadStyle = () => safeImport(() => import('@/components/tabs/StyleTab'), 'style');
const loadProcess = () => safeImport(() => import('@/components/tabs/ProcessTab'), 'process');
const loadPages = () => safeImport(() => import('@/components/pages/SidebarPages'), 'pages');
const loadHome = () => safeImport(() => import('@/components/pages/HomePage'), 'home');
const HomePage = lazy(() => loadHome().then((m) => ({ default: m.HomePage })));
const ProjectsPage = lazy(() => loadPages().then((m) => ({ default: m.ProjectsPage })));
const LibraryPage = lazy(() => loadPages().then((m) => ({ default: m.LibraryPage })));
const ModelsPage = lazy(() => loadPages().then((m) => ({ default: m.ModelsPage })));
const KeysPage = lazy(() => loadPages().then((m) => ({ default: m.KeysPage })));
const ImportTab = lazy(() => loadImport().then((m) => ({ default: m.ImportTab })));
const OpusEditorPage = lazy(() => loadEdit().then((m) => ({ default: m.OpusEditorPage })));
const StyleTab = lazy(() => loadStyle().then((m) => ({ default: m.StyleTab })));
const ProcessTab = lazy(() => loadProcess().then((m) => ({ default: m.ProcessTab })));

/** Warm the other tabs' chunks once the browser is idle, so switching tabs
 *  never flashes a blank loading screen. */
function preloadTabs() {
  const run = () => { void loadHome(); void loadPages(); void loadImport(); void loadEdit(); void loadStyle(); void loadProcess(); };
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (ric) ric(run, { timeout: 3000 }); else setTimeout(run, 1500);
}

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

  // Small keyboard layer for power users: Ctrl/Cmd+1–4 follows the sidebar
  // order. (Escape no longer cancels renders — it closed dialogs AND killed a
  // long export at the same time.) Typing in fields is never intercepted.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
      if (!event.ctrlKey && !event.metaKey) return;
      const tabs = ['home', 'projects', 'library', 'style'] as const; // = sidebar order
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

  useEffect(() => { if (!isLandingPage) preloadTabs(); }, [isLandingPage]);
  // Uploaded fonts must be registered before previews draw captions with them.
  useEffect(() => { void import('@/services/customFonts').then((m) => m.registerCustomFonts()); }, []);

  if (isLandingPage) {
    return (
      <div className="min-h-screen relative">
        <Suspense fallback={null}>
          <LandingPage onOpenWorkspace={() => setLandingPage(false)} />
        </Suspense>
        <SettingsModal />
        {updateAvailable && <UpdateAvailableBanner onDismiss={() => setUpdateAvailable(false)} />}
      </div>
    );
  }

  // Edit: the opus-clone editor takes the whole window (its Back button returns to Import).
  if (activeTab === 'edit') {
    return (
      <div className="opus-editor h-[100dvh] overflow-hidden">
        <Suspense fallback={<Loading />}><OpusEditorPage /></Suspense>
        <SettingsModal />
        <CommandPalette />
        {updateAvailable && <UpdateAvailableBanner onDismiss={() => setUpdateAvailable(false)} />}
      </div>
    );
  }

  return (
    <div className="h-[100dvh] flex flex-col bg-background relative overflow-hidden">
      <MobileTopBar />
      <div className="flex flex-1 overflow-hidden">
        <NavSidebar />
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-clip bg-surface relative z-0">
          <LinkedVideoBanner />
          <div className="flex-1 overflow-auto">
            <div key={activeTab} className="h-full">
              <Suspense fallback={<Loading />}>
                {activeTab === 'home' && <HomePage />}
                {activeTab === 'projects' && <ProjectsPage />}
                {activeTab === 'library' && <LibraryPage />}
                {activeTab === 'models' && <ModelsPage />}
                {activeTab === 'keys' && <KeysPage />}
                {activeTab === 'import' && <ImportTab />}
                {activeTab === 'style' && <StyleTab />}
                {activeTab === 'process' && <ProcessTab />}
              </Suspense>
            </div>
          </div>
        </main>
      </div>
      <SettingsModal />
      <CommandPalette />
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
          <p className="text-[13px] text-text-muted leading-snug mt-0.5">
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
