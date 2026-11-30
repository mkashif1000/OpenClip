import { useState } from 'react';
import { Pencil, Trash2, Film } from 'lucide-react';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { useProjectStore } from '@/stores/projectStore';
import { useUIStore } from '@/stores/uiStore';
import type { Project } from '@/types';
import { cn } from '@/lib/cn';

function fmtDuration(sec?: number): string | null {
  if (!sec || !Number.isFinite(sec)) return null;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

/** Open a project where it left off. */
export async function openProject(id: string) {
  await useProjectStore.getState().selectProject(id);
  useUIStore.getState().setActiveTab('import');
}

/** One project: a frame from its video, name, length and date. Rename and delete stay visible. */
export function ProjectCard({ project }: { project: Project }) {
  const renameProject = useProjectStore((s) => s.renameProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const currentId = useProjectStore((s) => s.currentProjectId);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(project.name);
  const video = project.video_file;
  const duration = fmtDuration(video?.duration);
  const isOpen = currentId === project.project_id;

  const commit = async () => {
    setRenaming(false);
    if (draft.trim() && draft.trim() !== project.name) await renameProject(project.project_id, draft.trim());
  };

  return (
    <article className={cn('group flex flex-col overflow-hidden rounded-xl border bg-panel', isOpen ? 'border-accent/40' : 'border-border hover:border-border-light')}>
      <button
        type="button"
        onClick={() => void openProject(project.project_id)}
        className="relative block aspect-video w-full overflow-hidden bg-input"
        aria-label={`Open ${project.name}`}
      >
        {video?.path ? (
          <ClipThumbnail fileId={video.path} timeSec={Math.min(30, (video.duration ?? 10) * 0.2)} className="h-full w-full rounded-none border-0" />
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-text-dim">
            <Film className="h-5 w-5" /> No video yet
          </span>
        )}
        {duration && <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px] text-white">{duration}</span>}
        {isOpen && <span className="absolute left-1.5 top-1.5 rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-[#1a1408]">Open</span>}
      </button>
      <div className="flex items-start gap-1 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <input
              autoFocus
              value={draft}
              aria-label="Project name"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => void commit()}
              onKeyDown={(e) => { if (e.key === 'Enter') void commit(); if (e.key === 'Escape') { setDraft(project.name); setRenaming(false); } }}
              className="w-full rounded border border-white/30 bg-white/5 px-1.5 py-0.5 text-sm text-text focus:outline-none"
            />
          ) : (
            <h3 className="truncate text-sm font-medium text-text" title={project.name}>{project.name}</h3>
          )}
          <p className="mt-0.5 text-xs text-text-dim">{fmtDate(project.created_at)}</p>
        </div>
        <button type="button" onClick={() => { setDraft(project.name); setRenaming(true); }} aria-label={`Rename ${project.name}`} title="Rename"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-dim hover:bg-white/5 hover:text-text">
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={() => { if (confirm(`Delete “${project.name}”? Its video and clips are removed from this browser.`)) void deleteProject(project.project_id); }}
          aria-label={`Delete ${project.name}`} title="Delete"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-dim hover:bg-error/15 hover:text-error">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}

export function ProjectGrid({ projects }: { projects: Project[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] sm:gap-4">
      {projects.map((p) => <ProjectCard key={p.project_id} project={p} />)}
    </div>
  );
}

/** Newest first. */
export function byNewest(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}
