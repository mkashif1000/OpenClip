import { useEffect } from 'react';
import {
  House, Plus, FolderOpen, Images, Palette, Cpu, KeyRound, Search, Settings, PanelLeftClose, PanelLeftOpen, Film, Menu, X,
} from 'lucide-react';
import { useUIStore } from '@/stores/uiStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { cn } from '@/lib/cn';
import type { TabId } from '@/types';

/** The pages in the sidebar, top to bottom. */
const PAGES: { id: TabId; label: string; icon: typeof House }[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'projects', label: 'Projects', icon: FolderOpen },
  { id: 'library', label: 'Library', icon: Images },
  { id: 'style', label: 'Brand kit', icon: Palette },
  { id: 'models', label: 'Models', icon: Cpu },
  { id: 'keys', label: 'API keys', icon: KeyRound },
];

/** Steps inside one project: these keep the project's entry lit. */
const PROJECT_STEPS: TabId[] = ['import', 'edit', 'process'];

export const PAGE_TITLES: Partial<Record<TabId, string>> = {
  home: 'Home', projects: 'Projects', library: 'Library', style: 'Brand kit', models: 'Models', keys: 'API keys',
  import: 'Project', process: 'Export',
};

/** Start a new project: Home's upload box is where it begins. */
export function startNewProject() {
  useUIStore.getState().setActiveTab('home');
  window.setTimeout(() => document.getElementById('home-upload')?.focus(), 60);
}

function NavItem({ label, icon: Icon, active, compact, onClick, hint }: {
  label: string; icon: typeof House; active?: boolean; compact: boolean; onClick: () => void; hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title={compact ? label : hint}
      aria-label={compact ? label : undefined}
      className={cn(
        'group relative flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium',
        compact && 'justify-center px-0',
        active ? 'bg-white/[0.07] text-text' : 'text-text-muted hover:bg-white/[0.04] hover:text-text',
      )}
    >
      {active && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-accent" />}
      <Icon className={cn('h-[18px] w-[18px] shrink-0', active ? 'text-accent' : '')} strokeWidth={1.9} />
      {!compact && <span className="truncate">{label}</span>}
    </button>
  );
}

function SidebarBody({ compact, onClose }: { compact: boolean; onClose?: () => void }) {
  const activeTab = useUIStore((s) => s.activeTab);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const setNavCompact = useUIStore((s) => s.setNavCompact);
  const project = useProjectStore((s) => s.currentProject);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const inProject = PROJECT_STEPS.includes(activeTab);

  return (
    <div className="flex h-full min-h-0 flex-col gap-1 overflow-y-auto px-3 py-3">
      <div className={cn('mb-2 flex shrink-0 items-center gap-2', compact ? 'justify-center' : 'justify-between pl-1')}>
        {!compact && (
          <button type="button" onClick={() => setActiveTab('home')} className="rounded-lg" aria-label="OpenClip home">
            <BrandLogo />
          </button>
        )}
        {onClose ? (
          <button type="button" onClick={onClose} aria-label="Close menu" className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text">
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setNavCompact(!compact)}
            aria-label={compact ? 'Show labels' : 'Show icons only'}
            title={compact ? 'Show labels' : 'Show icons only'}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-text-dim hover:bg-white/5 hover:text-text"
          >
            {compact ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={startNewProject}
        title={compact ? 'New project' : undefined}
        aria-label={compact ? 'New project' : undefined}
        className={cn(
          'mb-3 flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-[#1a1408] hover:bg-accent-hover',
          compact ? 'w-10 self-center' : 'w-full',
        )}
      >
        <Plus className="h-4 w-4" strokeWidth={2.4} />
        {!compact && 'New project'}
      </button>

      <nav aria-label="Main" className="flex min-h-[120px] flex-1 flex-col gap-0.5 overflow-y-auto">
        {PAGES.map((p) => (
          <div key={p.id}>
            <NavItem label={p.label} icon={p.icon} compact={compact} active={activeTab === p.id} onClick={() => setActiveTab(p.id)} />
            {/* The open project sits right under Projects, so getting back to it is one click. */}
            {p.id === 'projects' && project && (
              <NavItem
                label={project.name}
                icon={Film}
                compact={compact}
                active={inProject}
                hint="Back to the project you have open"
                onClick={() => setActiveTab('import')}
              />
            )}
          </div>
        ))}
      </nav>

      <div className="mt-auto flex shrink-0 flex-col gap-0.5 border-t border-border pt-2">
        <NavItem label="Search settings" icon={Search} compact={compact} hint="Search every setting (Ctrl K)"
          onClick={() => { onClose?.(); window.dispatchEvent(new Event('openclip:search')); }} />
        <NavItem label="Settings" icon={Settings} compact={compact} onClick={() => { onClose?.(); openSettings(); }} />
      </div>
    </div>
  );
}

/**
 * The app's main menu. Wide screens: a column on the left (labels, or icons
 * only). Phones and tablets: a top bar with a menu button that opens it as a
 * drawer.
 */
export function NavSidebar() {
  const compact = useUIStore((s) => s.navCompact);
  const drawerOpen = useUIStore((s) => !s.sidebarCollapsed);
  const toggle = useUIStore((s) => s.toggleSidebar);

  useEffect(() => {
    if (!drawerOpen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') toggle(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [drawerOpen, toggle]);

  return (
    <>
      <aside
        aria-label="Sidebar"
        className={cn('hidden shrink-0 border-r border-border bg-panel lg:block', compact ? 'w-[68px]' : 'w-[224px]')}
      >
        <SidebarBody compact={compact} />
      </aside>
      {drawerOpen && (
        <div className="lg:hidden">
          <div aria-hidden className="fixed inset-0 z-30 bg-[#06040e]/60" onClick={toggle} />
          <aside aria-label="Sidebar" className="fixed inset-y-0 left-0 z-40 w-[264px] max-w-[85vw] border-r border-border-light bg-panel shadow-pop">
            <SidebarBody compact={false} onClose={toggle} />
          </aside>
        </div>
      )}
    </>
  );
}

/** Phones and tablets: menu button, logo and where you are. */
export function MobileTopBar() {
  const toggle = useUIStore((s) => s.toggleSidebar);
  const activeTab = useUIStore((s) => s.activeTab);
  const project = useProjectStore((s) => s.currentProject);
  const title = activeTab === 'import' || activeTab === 'process' ? project?.name ?? PAGE_TITLES[activeTab] : PAGE_TITLES[activeTab];
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-surface px-2 lg:hidden">
      <button type="button" onClick={toggle} aria-label="Open menu" className="flex h-10 w-10 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text">
        <Menu className="h-5 w-5" />
      </button>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{title}</span>
      <button type="button" onClick={startNewProject} aria-label="New project" className="flex h-10 w-10 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text">
        <Plus className="h-5 w-5" />
      </button>
    </header>
  );
}
