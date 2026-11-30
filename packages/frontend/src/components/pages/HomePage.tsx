import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ArrowRight, HardDrive, Loader2, Upload } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useUIStore } from '@/stores/uiStore';
import { LinkImport } from '@/components/import/LinkImport';
import { ImportFeedback, useFileImport, VIDEO_ACCEPT } from '@/components/import/AdvancedImportSource';
import { rememberHandle } from '@/services/opfs';
import { ProjectGrid, byNewest } from './ProjectCard';
import { cn } from '@/lib/cn';
import '@/components/import/advanced-import-source.css';

const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|mkv|mov|avi|webm)$/i.test(f.name);
const nameOf = (f: File) => f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'New project';

/** A project for this video: the open one if it has no video yet, else a new one. */
async function projectFor(file: File) {
  const store = useProjectStore.getState();
  const cur = store.currentProject;
  if (cur && !cur.video_file) {
    if (/^Project \d+$/.test(cur.name)) await store.renameProject(cur.project_id, nameOf(file));
    return;
  }
  await store.createProject(nameOf(file));
}

/**
 * Home: one place to start (paste a link or upload a video), and your recent
 * projects underneath. Starting here makes the project; the setup comes next.
 */
export function HomePage() {
  const projects = useProjectStore((s) => s.projects);
  const loadProjects = useProjectStore((s) => s.loadProjects);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const [batchNote, setBatchNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  useEffect(() => { void loadProjects(); }, [loadProjects]);

  const state = useFileImport(VIDEO_ACCEPT, 'video',
    async () => setActiveTab('import'),
    async (files) => {
      const { importVideos } = await import('@/services/batchImport');
      await importVideos(files, setBatchNote);
      setBatchNote(null);
      setActiveTab('projects');
    });

  const begin = async (files: File[]) => {
    if (state.busyRef.current) return;
    if (files.length === 1 && isVideo(files[0])) await projectFor(files[0]);
    await state.importFiles(files);
  };

  const choose = () => {
    if (state.busyRef.current) return;
    const picker = (window as unknown as { showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
    if (picker && !navigator.webdriver) {
      picker({ types: [{ description: 'Video', accept: { 'video/*': VIDEO_ACCEPT.split(',') } }], multiple: true })
        .then(async (handles) => {
          const files = await Promise.all(handles.map(async (h) => { const f = await h.getFile(); rememberHandle(f, h); return f; }));
          await begin(files);
        })
        .catch((err: Error) => { if (err?.name !== 'AbortError') state.inputRef.current?.click(); });
      return;
    }
    state.inputRef.current?.click();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    const items = Array.from(e.dataTransfer.items ?? []) as Array<DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }>;
    const handles = items.filter((i) => i.kind === 'file').map((i) => i.getAsFileSystemHandle?.().catch(() => null) ?? Promise.resolve(null));
    void Promise.all(handles).then((hs) => {
      hs.forEach((h, i) => { if (h?.kind === 'file' && files[i]) rememberHandle(files[i], h as FileSystemFileHandle); });
      void begin(files);
    });
  };

  const recent = byNewest(projects).slice(0, 8);
  const busy = state.uploading;

  return (
    <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-10 px-4 pb-16 pt-10 sm:px-8 sm:pt-16">
      <section aria-labelledby="home-title" className="mx-auto flex w-full max-w-[680px] flex-col items-center text-center">
        <h1 id="home-title" className="font-display text-[28px] font-bold leading-tight tracking-tight text-text sm:text-[34px]">
          Turn a long video into short clips
        </h1>
        <p className="mt-2 text-sm text-text-muted">Paste a link or upload a video. You choose the details on the next step.</p>

        <div
          className={cn('mt-7 w-full rounded-2xl border bg-panel p-3 text-left sm:p-4', dragging ? 'border-accent' : 'border-border-light')}
          onDragEnter={(e) => { if (!Array.from(e.dataTransfer.types).includes('Files')) return; e.preventDefault(); depth.current += 1; setDragging(true); }}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = busy ? 'none' : 'copy'; }}
          onDragLeave={(e) => { e.preventDefault(); depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDragging(false); }}
          onDrop={onDrop}
          aria-busy={busy}
        >
          <LinkImport
            alwaysOpen
            disabled={busy}
            onFile={(file) => begin([file])}
            extra={(
              <button id="home-upload" type="button" onClick={choose} disabled={busy}
                className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-[#1a1408] hover:bg-accent-hover disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                Upload video
              </button>
            )}
          />
          <input ref={state.inputRef} type="file" multiple accept={VIDEO_ACCEPT} hidden onChange={(e) => { const f = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ''; if (f.length) void begin(f); }} aria-label="Upload video" />
          <p className="mt-2 flex items-center gap-1.5 px-1 text-xs text-text-dim">
            <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {dragging ? 'Drop to start a project.' : 'Or drop video files here. They stay in this browser.'}
          </p>
          {batchNote && <p className="mt-2 px-1 text-xs text-text-muted" role="status">{batchNote}</p>}
          <ImportFeedback state={state} fileType="video" id="home-upload-feedback" />
        </div>
      </section>

      {recent.length > 0 && (
        <section aria-labelledby="home-recent">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="home-recent" className="text-sm font-semibold text-text">Recent projects</h2>
            {projects.length > recent.length && (
              <button type="button" onClick={() => setActiveTab('projects')} className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text">
                All projects <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <ProjectGrid projects={recent} />
        </section>
      )}
    </div>
  );
}
