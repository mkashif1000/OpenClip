import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, Film, Plus, Search, Upload } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { LibraryManager } from '@/components/broll/BrollLibrary';
import { ModelsPanel } from '@/components/models/ModelsPanel';
import { SettingsConnections } from '@/components/settings/SettingsConnections';
import { AiChatPanel } from '@/components/settings/AiChatPanel';
import { downloadProjectBackup, readProjectBackup } from '@/services/projectBackup';
import { startNewProject } from '@/components/layout/NavSidebar';
import { ProjectGrid, byNewest } from './ProjectCard';
import '@/components/settings/settings-modal.css';

function Page({ title, intro, actions, children, wide }: { title: string; intro?: string; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto w-full ${wide ? 'max-w-[1200px]' : 'max-w-[880px]'} px-4 pb-16 pt-8 sm:px-8`}>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-text">{title}</h1>
          {intro && <p className="mt-1 max-w-[60ch] text-sm text-text-muted">{intro}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}


/** Every project as a card. Backups live here too. */
export function ProjectsPage() {
  const projects = useProjectStore((s) => s.projects);
  const loadProjects = useProjectStore((s) => s.loadProjects);
  const current = useProjectStore((s) => s.currentProject);
  const clips = useClipStore((s) => s.clips);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { void loadProjects(); }, [loadProjects]);

  const restore = async (file: File) => {
    try {
      const backup = await readProjectBackup(file);
      const { createProject, selectProject } = useProjectStore.getState();
      const project = await createProject(`${backup.project.name} (restored)`);
      const { useStyleStore } = await import('@/stores/styleStore');
      useStyleStore.getState().setStyles(backup.project.styles);
      await useStyleStore.getState().saveStyles();
      const { dbSaveClips } = await import('@/services/db');
      await dbSaveClips(project.project_id, backup.project.clips.map((clip, index) => ({ ...clip, index: index + 1, status: 'pending' as const, output_file: null })));
      await selectProject(project.project_id);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Could not read this backup.');
    }
  };

  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'new' | 'name'>('new');
  const shown = (sort === 'name' ? [...projects].sort((x, y) => x.name.localeCompare(y.name)) : byNewest(projects))
    .filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const quiet = 'inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text-muted hover:bg-white/[0.05] hover:text-text disabled:opacity-40';

  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 pb-16 pt-8 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-text">
            Projects{projects.length > 0 && <span className="ml-2.5 text-lg font-medium tabular-nums text-text-dim">{projects.length}</span>}
          </h1>
          <p className="mt-1 max-w-[60ch] text-sm text-text-muted">Every video you have worked on, saved in this browser.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={quiet} disabled={!current} onClick={() => current && downloadProjectBackup(current, clips)} title="Save the open project's clips and settings as a file">
            <Download className="h-4 w-4" /> Back up open project
          </button>
          <button type="button" className={quiet} onClick={() => fileRef.current?.click()} title="Open a backup file you saved before">
            <Upload className="h-4 w-4" /> Restore a backup
          </button>
          <input ref={fileRef} type="file" accept=".json,.openclip.json,application/json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.currentTarget.value = ''; }} />
          <button type="button" onClick={startNewProject} className="ml-1.5 inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-[#1a1408] hover:bg-accent-hover">
            <Plus className="h-4 w-4" strokeWidth={2.4} /> New project
          </button>
        </div>
      </header>

      {projects.length > 0 && (
        <div className="mt-7 flex flex-wrap items-center gap-3 border-b border-white/[0.06] pb-4">
          <label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-lg bg-input px-3 ring-1 ring-white/[0.08] focus-within:ring-white/25 sm:max-w-[320px]">
            <Search className="h-4 w-4 text-text-dim" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects" aria-label="Search projects"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text caret-accent outline-none placeholder:text-text-dim" />
          </label>
          <div role="radiogroup" aria-label="Sort projects" className="flex gap-0.5 rounded-lg bg-input p-0.5 ring-1 ring-white/[0.08]">
            {([['new', 'Newest'], ['name', 'Name']] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={sort === v} onClick={() => setSort(v)}
                className={sort === v ? 'rounded-md bg-white/[0.1] px-3 py-1.5 text-xs font-medium text-text' : 'rounded-md px-3 py-1.5 text-xs font-medium text-text-muted hover:text-text'}>
                {l}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6">
        {!projects.length ? (
          <button type="button" onClick={startNewProject}
            className="flex min-h-[260px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/[0.12] px-6 text-center hover:border-white/25 hover:bg-white/[0.02]">
            <Film className="h-7 w-7 text-text-dim" strokeWidth={1.6} aria-hidden />
            <span className="text-[15px] font-semibold text-text">No projects yet</span>
            <span className="max-w-[44ch] text-[13px] leading-5 text-text-muted">Start one with a long video. Your projects are saved in this browser, so you can close the tab and come back.</span>
            <span className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-[#1a1408]"><Plus className="h-4 w-4" /> New project</span>
          </button>
        ) : shown.length ? <ProjectGrid projects={shown} /> : (
          <p className="py-12 text-center text-sm text-text-muted">No project is called “{q}”. <button type="button" onClick={() => setQ('')} className="text-text underline underline-offset-2">Clear the search</button></p>
        )}
      </div>
    </div>
  );
}

/** Photos, videos, sounds and music for every project. */
export function LibraryPage() {
  return (
    <div className="h-full">
      <LibraryManager open inline onClose={() => {}} />
    </div>
  );
}

/** Speech-to-text and other on-device models. */
export function ModelsPage() {
  return (
    <Page title="Models" intro="The AI models that run on this computer. Downloaded once, then they work offline.">
      <ModelsPanel />
    </Page>
  );
}

/** Every key in one place. */
export function KeysPage() {
  return (
    <Page title="API keys" intro="Every key here is optional: OpenClip works without any of them. Each key is saved in this browser only and sent only to its own service.">
      {/* Each block has its own heading (Transcription, AI chat, Stock footage). */}
      <div className="flex flex-col gap-12">
        <SettingsConnections section="transcription" />
        <AiChatPanel />
        <SettingsConnections section="footage" />
      </div>
    </Page>
  );
}
