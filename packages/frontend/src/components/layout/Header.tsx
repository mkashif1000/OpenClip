import { Settings, FolderOpen, Check, Search } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useProcessingStore } from '@/stores/processingStore';
import { useUIStore } from '@/stores/uiStore';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { cn } from '@/lib/cn';
import type { TabId } from '@/types';

/** The workspace is a pipeline, so the tabs are numbered steps: get clips, set the
 *  look once (every clip), polish one clip, export. */
const STEPS: { id: TabId; label: string }[] = [
  { id: 'import', label: 'Import' },
  { id: 'style', label: 'Templates' },
  { id: 'edit', label: 'Edit' },
  { id: 'process', label: 'Export' },
];

/** The numbered step tabs (Import, Templates, Edit, Export). Used in the
 *  workspace header and in the Edit tab's own top bar. */
export function StepTabs({ className }: { className?: string }) {
  const clipCount = useClipStore((s) => s.clips.length);
  const rendered = useProcessingStore((s) => Object.keys(s.outputBlobs).length);
  const activeTab = useUIStore((s) => s.activeTab);
  const setActiveTab = useUIStore((s) => s.setActiveTab);

  // A step is "done" when its output exists; it never blocks navigation.
  const done: Record<TabId, boolean> = {
    import: clipCount > 0,
    edit: false,
    style: false,
    process: rendered > 0,
  };

  return (
    <nav aria-label="Workspace" className={cn('flex min-w-0 items-center gap-1', className)}>
      {STEPS.map(({ id, label }, i) => {
        const active = activeTab === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group flex min-h-9 min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-[13px] font-medium sm:gap-2 sm:px-3 sm:text-sm lg:flex-none',
              active ? 'bg-panel-light text-text' : 'text-text-muted hover:bg-panel hover:text-text',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'hidden h-5 w-5 shrink-0 items-center justify-center rounded-full text-[13px] font-bold min-[400px]:flex',
                active ? 'bg-accent text-[#1a1408]' : done[id] ? 'bg-success/20 text-success' : 'bg-panel-light text-text-dim',
              )}
            >
              {done[id] && !active ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            {label}
          </button>
        );
      })}
    </nav>
  );
}

export function Header() {
  const project = useProjectStore((s) => s.currentProject);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const setLandingPage = useUIStore((s) => s.setLandingPage);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const sidebarOpen = useUIStore((s) => !s.sidebarCollapsed);

  return (
    <header className="relative z-20 flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-surface px-3 py-2 sm:px-5">
      <button
        type="button"
        onClick={() => setLandingPage(true)}
        className="shrink-0 rounded-lg"
        title="Back to the home page"
        aria-label="OpenClip home"
      >
        <BrandLogo />
      </button>

      <button
        type="button"
        onClick={toggleSidebar}
        aria-expanded={sidebarOpen}
        className={cn(
          'flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border px-2.5 text-sm lg:max-w-[14rem] lg:flex-none',
          sidebarOpen ? 'border-accent/50 bg-accent-soft text-text' : 'border-border-light text-text-muted hover:text-text',
        )}
        title="Your projects"
        aria-label={`Projects${project ? `: ${project.name}` : ''}`}
      >
        <FolderOpen className="h-4 w-4 shrink-0" />
        <span className="truncate">{project?.name ?? 'Projects'}</span>
      </button>

      <StepTabs className="order-last w-full lg:order-none lg:mx-auto lg:w-auto" />

      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event('openclip:search'))}
        className="flex h-9 shrink-0 items-center gap-2 rounded-lg border border-border-light px-2.5 text-text-muted hover:text-text"
        title="Search every setting (Ctrl+K)"
        aria-label="Search settings"
      >
        <Search className="h-4 w-4" />
        <kbd className="hidden rounded bg-white/5 px-1 text-[10px] lg:inline">Ctrl K</kbd>
      </button>
      <button
        type="button"
        onClick={openSettings}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border-light text-text-muted hover:text-text"
        title="Settings and API keys"
        aria-label="Open settings"
      >
        <Settings className="h-4 w-4" />
      </button>
    </header>
  );
}
