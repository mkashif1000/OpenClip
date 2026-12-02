import { useEffect, useState } from 'react';
import {
  House, Plus, FolderOpen, Images, Palette, Cpu, KeyRound, Search, Settings, PanelLeftClose, PanelLeftOpen, Film, Menu, X, ChevronDown,
} from 'lucide-react';
import { useUIStore } from '@/stores/uiStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { cn } from '@/lib/cn';
import { byNewest, openProject } from '@/components/pages/ProjectCard';
import type { TabId } from '@/types';

/** The pages in the sidebar, top to bottom. */
type Page = { id: TabId; label: string; icon: typeof House };
const PAGES: Page[] = [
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

function NavItem({ label, icon: Icon, active, compact, onClick, hint, nested, kbd }: {
  label: string; icon: typeof House; active?: boolean; compact: boolean; onClick: () => void; hint?: string; nested?: boolean; kbd?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title={compact ? label : hint}
      aria-label={compact ? label : undefined}
      className={cn(
        'group relative flex w-full items-center gap-3 rounded-[9px] text-[13.5px] transition-colors duration-100',
        'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent',
        nested && !compact ? 'min-h-8 pl-[38px] pr-2.5 text-[13px]' : 'min-h-9 px-2.5',
        compact && 'justify-center px-0',
        active ? 'bg-white/[0.08] font-semibold text-text' : 'font-medium text-text-muted hover:bg-white/[0.04] hover:text-text',
      )}
    >
      {nested && !compact ? (
        <span aria-hidden className={cn('absolute left-[19px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full', active ? 'bg-accent' : 'bg-white/25')} />
      ) : (
        <Icon className={cn('h-[17px] w-[17px] shrink-0', active ? 'text-accent' : 'text-text-dim group-hover:text-text-muted')} strokeWidth={1.9} />
      )}
      {!compact && <span className="min-w-0 flex-1 truncate text-left">{label}</span>}
      {!compact && kbd && <kbd className="hidden lg:inline-block rounded-[5px] px-1.5 py-px font-sans text-[11px] text-text-dim ring-1 ring-white/10">{kbd}</kbd>}
    </button>
  );
}

function SidebarBody({ compact, onClose }: { compact: boolean; onClose?: () => void }) {
  const activeTab = useUIStore((s) => s.activeTab);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const setNavCompact = useUIStore((s) => s.setNavCompact);
  const projects = useProjectStore((s) => s.projects);
  const currentId = useProjectStore((s) => s.currentProjectId);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const inProject = PROJECT_STEPS.includes(activeTab);
  const [showProjects, setShowProjects] = useState(true);
  const list = byNewest(projects);
  const shown = list.slice(0, 6);
  const go = (id: TabId) => { setActiveTab(id); onClose?.(); };
  const item = (p: Page) => (
    <NavItem key={p.id} label={p.label} icon={p.icon} compact={compact} active={activeTab === p.id} onClick={() => go(p.id)} />
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-3 pb-3 pt-3.5">
      <div className={cn('mb-4 flex h-9 shrink-0 items-center gap-2', compact ? 'justify-center' : 'justify-between pl-1')}>
        {!compact && (
          <button type="button" onClick={() => go('home')} className="rounded-lg focus-visible:outline-2 focus-visible:outline-accent" aria-label="OpenClip home">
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
            className="flex h-8 w-8 items-center justify-center rounded-lg text-text-dim hover:bg-white/5 hover:text-text"
          >
            {compact ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => { onClose?.(); startNewProject(); }}
        title={compact ? 'New project' : undefined}
        aria-label={compact ? 'New project' : undefined}
        className={cn(
          'mb-5 flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-accent text-sm font-semibold text-[#1a1408] transition-colors hover:bg-accent-hover',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          compact ? 'w-10 self-center' : 'w-full',
        )}
      >
        <Plus className="h-4 w-4" strokeWidth={2.4} />
        {!compact && 'New project'}
      </button>

      <nav aria-label="Main" className="flex min-h-[120px] flex-1 flex-col">
        <div className="flex flex-col gap-0.5">
          {PAGES.map((p) => p.id !== 'projects' ? item(p) : (
            <div key={p.id} className="flex flex-col gap-0.5">
              <div className="relative">
                {item(p)}
                {!compact && list.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowProjects((v) => !v)}
                    aria-expanded={showProjects}
                    aria-controls="nav-project-list"
                    aria-label={showProjects ? 'Hide project list' : 'Show project list'}
                    title={showProjects ? 'Hide project list' : 'Show project list'}
                    className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-text-dim hover:bg-white/[0.08] hover:text-text focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <ChevronDown className={cn('h-4 w-4 transition-transform duration-150 motion-reduce:transition-none', !showProjects && '-rotate-90')} />
                  </button>
                )}
              </div>
              {/* Every project, newest first: one click opens it. */}
              {!compact && showProjects && list.length > 0 && (
                <div id="nav-project-list" className="flex flex-col gap-0.5">
                  {shown.map((proj) => (
                    <NavItem
                      key={proj.project_id}
                      label={proj.name}
                      icon={Film}
                      nested
                      compact={false}
                      active={inProject && proj.project_id === currentId}
                      hint={proj.name}
                      onClick={() => { onClose?.(); void openProject(proj.project_id); }}
                    />
                  ))}
                  {list.length > shown.length && (
                    <button type="button" onClick={() => go('projects')}
                      className="min-h-8 rounded-[9px] pl-[38px] text-left text-[12.5px] font-medium text-text-dim hover:bg-white/[0.04] hover:text-text">
                      See all {list.length}
                    </button>
                  )}
                </div>
              )}
              {compact && inProject && currentId && (
                <NavItem label="Open project" icon={Film} compact active hint="Back to the project you have open" onClick={() => go('import')} />
              )}
            </div>
          ))}
        </div>
      </nav>

      <div className="mt-4 flex shrink-0 flex-col gap-0.5">
        <NavItem label="Search settings" icon={Search} compact={compact} hint="Search every setting" kbd="Ctrl K"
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
        className={cn('hidden shrink-0 border-r border-white/[0.06] bg-input lg:block', compact ? 'w-[68px]' : 'w-[232px]')}
      >
        <SidebarBody compact={compact} />
      </aside>
      {drawerOpen && (
        <div className="lg:hidden">
          <div aria-hidden className="fixed inset-0 z-30 bg-[#06040e]/60" onClick={toggle} />
          <aside aria-label="Sidebar" className="fixed inset-y-0 left-0 z-40 w-[272px] max-w-[85vw] border-r border-white/[0.08] bg-input shadow-pop">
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
