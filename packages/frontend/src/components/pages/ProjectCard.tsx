import { useEffect, useState } from 'react';
import { Pencil, Trash2, Film, Play, Scissors } from 'lucide-react';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { useProjectStore } from '@/stores/projectStore';
import { useUIStore } from '@/stores/uiStore';
import { dbGetClips } from '@/services/db';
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

function resLabel(width?: number, height?: number): string | null {
  const short = Math.min(width || 0, height || 0);
  if (!short) return null;
  if (short >= 2100) return '4K';
  if (short >= 1000) return '1080p';
  if (short >= 700) return '720p';
  return `${short}p`;
}

/** Open a project where it left off. */
export async function openProject(id: string) {
  await useProjectStore.getState().selectProject(id);
  useUIStore.getState().setActiveTab('import');
}

/** One project card: video frame, clip count, length, resolution, date, rename and delete. */
export function ProjectCard({ project }: { project: Project }) {
  const renameProject = useProjectStore((s) => s.renameProject);
  const deleteProject = useProjectStore((s) => s.deleteProject);
  const currentId = useProjectStore((s) => s.currentProjectId);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(project.name);
  const [clipCount, setClipCount] = useState<number | null>(null);
  const video = project.video_file;
  const duration = fmtDuration(video?.duration);
  const res = resLabel(video?.width, video?.height);
  const isOpen = currentId === project.project_id;

  useEffect(() => {
    let alive = true;
    void dbGetClips(project.project_id)
      .then((list) => { if (alive) setClipCount(list.length); })
      .catch(() => { if (alive) setClipCount(0); });
    return () => { alive = false; };
  }, [project.project_id]);

  const commit = async () => {
    setRenaming(false);
    if (draft.trim() && draft.trim() !== project.name) await renameProject(project.project_id, draft.trim());
  };

  return (
    <article
      className={cn(
        'group flex flex-col overflow-hidden rounded-xl bg-panel ring-1 transition-[box-shadow,background-color] duration-150',
        isOpen ? 'ring-accent/50' : 'ring-white/[0.06] hover:bg-panel-light/50 hover:ring-white/[0.14]',
      )}
    >
      <button
        type="button"
        onClick={() => void openProject(project.project_id)}
        className="relative block aspect-video w-full overflow-hidden bg-input text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
        aria-label={`Open ${project.name}`}
      >
        {video?.path ? (
          <ClipThumbnail
            fileId={video.path}
            timeSec={Math.min(30, (video.duration ?? 10) * 0.2)}
            className="h-full w-full rounded-none border-0 transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          />
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-xs text-text-dim">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.04] ring-1 ring-white/[0.08]">
              <Film className="h-4 w-4" aria-hidden />
            </span>
            No video yet
          </span>
        )}
        <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/70 to-transparent" />
        {isOpen && (
          <span className="absolute left-2 top-2 rounded-[5px] bg-accent px-1.5 py-px text-[11px] font-semibold text-[#1a1408]">
            Open now
          </span>
        )}
        {clipCount != null && clipCount > 0 && (
          <span className="absolute bottom-2 left-2.5 inline-flex items-center gap-1 text-[12px] font-medium text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
            <Scissors className="h-3 w-3 text-accent" aria-hidden />
            {clipCount} {clipCount === 1 ? 'clip' : 'clips'}
          </span>
        )}
        {duration && (
          <span className="absolute bottom-2 right-2.5 text-[12px] font-medium tabular-nums text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]">
            {duration}
          </span>
        )}
        <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-150 group-hover:opacity-100">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-black/70 text-white ring-1 ring-white/20">
            <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
          </span>
        </span>
      </button>
      <div className="flex items-start gap-1 py-2.5 pl-3.5 pr-2">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <input
              autoFocus
              value={draft}
              aria-label="Project name"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => void commit()}
              onKeyDown={(e) => { if (e.key === 'Enter') void commit(); if (e.key === 'Escape') { setDraft(project.name); setRenaming(false); } }}
              className="w-full rounded-md border border-white/25 bg-input px-2 py-0.5 text-sm text-text focus:border-accent focus:outline-none"
            />
          ) : (
            <h3 className="truncate text-sm font-semibold text-text" title={project.name}>{project.name}</h3>
          )}
          <p className="mt-0.5 flex items-center gap-2.5 text-xs text-text-dim">
            <span>{fmtDate(project.created_at)}</span>
            {res && <span className="tabular-nums">{res}</span>}
          </p>
        </div>
        <button type="button" onClick={() => { setDraft(project.name); setRenaming(true); }} aria-label={`Rename ${project.name}`} title="Rename"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-dim transition hover:bg-white/[0.06] hover:text-text [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100">
          <Pencil className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={() => { if (confirm(`Delete “${project.name}”? Its video and clips are removed from this browser.`)) void deleteProject(project.project_id); }}
          aria-label={`Delete ${project.name}`} title="Delete"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-dim transition hover:bg-error/15 hover:text-error [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </article>
  );
}

export function ProjectGrid({ projects }: { projects: Project[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {projects.map((p) => <ProjectCard key={p.project_id} project={p} />)}
    </div>
  );
}

/** Newest first. */
export function byNewest(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}
