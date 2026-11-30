import { useEffect, useRef, type ReactNode } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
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

const ghost = 'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-light px-3 text-sm text-text-muted hover:bg-white/5 hover:text-text disabled:opacity-40';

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

  return (
    <Page
      wide
      title="Projects"
      intro="Every video you have worked on. They are saved in this browser."
      actions={<>
        <button type="button" className={ghost} disabled={!current} onClick={() => current && downloadProjectBackup(current, clips)} title="Save the open project's clips and settings as a file">
          <Download className="h-4 w-4" /> Back up open project
        </button>
        <button type="button" className={ghost} onClick={() => fileRef.current?.click()}>
          <Upload className="h-4 w-4" /> Restore a backup
        </button>
        <input ref={fileRef} type="file" accept=".json,.openclip.json,application/json" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.currentTarget.value = ''; }} />
        <button type="button" onClick={startNewProject} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
          <Plus className="h-4 w-4" /> New project
        </button>
      </>}
    >
      {projects.length ? <ProjectGrid projects={byNewest(projects)} /> : (
        <p className="rounded-xl border border-dashed border-border-light px-6 py-12 text-center text-sm text-text-muted">
          No projects yet. Press New project to add your first video.
        </p>
      )}
    </Page>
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
    <Page title="API keys" intro="Keys for the free online services OpenClip can use. Each is saved in this browser only and sent only to its own service.">
      {/* Each block has its own heading (Transcription, AI chat, Stock footage). */}
      <div className="flex flex-col gap-10">
        <SettingsConnections section="transcription" />
        <AiChatPanel />
        <SettingsConnections section="footage" />
      </div>
    </Page>
  );
}
