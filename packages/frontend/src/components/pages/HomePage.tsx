import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Film, Link2, Loader2, Upload } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useUIStore } from '@/stores/uiStore';
import { LinkImport } from '@/components/import/LinkImport';
import { ImportFeedback, useFileImport, VIDEO_ACCEPT } from '@/components/import/AdvancedImportSource';
import { rememberHandle } from '@/services/opfs';
import { ProjectGrid, byNewest } from './ProjectCard';
import { cn } from '@/lib/cn';
import '@/components/import/advanced-import-source.css';
import { shortName } from '@/lib/shortName';

const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|mkv|mov|avi|webm)$/i.test(f.name);
const nameOf = (f: File) => shortName(f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '), 80) || 'New project';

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
 * Home: one import box (paste a link, upload or drop a video) and the recent
 * projects under it. Starting here creates the project and opens Setup.
 */
export function HomePage() {
  const projects = useProjectStore((s) => s.projects);
  const loading = useProjectStore((s) => s.loading);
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
    <div className="mx-auto flex w-full max-w-[1120px] flex-col px-5 pb-16 pt-12 sm:px-10 sm:pt-[13vh]">
      <section aria-labelledby="home-title" className="mx-auto flex w-full max-w-[760px] flex-col items-center text-center">
        <h1 id="home-title" className="font-display text-[34px] font-bold leading-[1.04] tracking-[-0.03em] text-balance text-text sm:text-[54px]">
          Turn a long video into short clips
        </h1>
        <p className="mt-4 max-w-[54ch] text-[15px] leading-6 text-text-muted sm:text-base">
          Paste a link or upload a video. On the next step you pick the brand kit, captions and how long each clip is.
        </p>

        {/* One bar: paste a link or drop a video anywhere on it. The button uploads a file until a link is typed. */}
        <div
          className={cn('home-link-bar mt-9 w-full rounded-2xl border p-2 text-left transition-colors duration-150',
            dragging ? 'is-dragging border-accent bg-panel-light' : 'border-white/[0.09] bg-panel hover:border-white/[0.16] focus-within:border-white/[0.28]')}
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
            leading={dragging
              ? <Upload className="home-bar-icon text-accent" aria-hidden />
              : <Link2 className="home-bar-icon" aria-hidden />}
            placeholder={dragging ? 'Drop to start a project' : 'Paste a link or drop a video'}
            submitLabel="Get video"
            progressTarget="home-link-progress"
            idleAction={(
              <button id="home-upload" type="button" onClick={choose} disabled={busy} className="home-bar-action" aria-label="Upload video">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" strokeWidth={2.2} aria-hidden />}
                <span>Upload<span className="max-[480px]:hidden"> video</span></span>
              </button>
            )}
          />
          <input
            ref={state.inputRef}
            type="file"
            multiple
            accept={VIDEO_ACCEPT}
            hidden
            onChange={(e) => { const f = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ''; if (f.length) void begin(f); }}
            aria-label="Upload video"
          />
          {(batchNote || state.uploading || state.error || state.quotaInfo) && (
            <div className="px-3 pb-1.5">
              {batchNote && <p className="mt-2 text-xs text-text-muted" role="status">{batchNote}</p>}
              <ImportFeedback state={state} fileType="video" id="home-upload-feedback" />
            </div>
          )}
        </div>
        {/* The link download shows here, in its own box under the bar. */}
        <div id="home-link-progress" className="w-full" />

        <ClipStrip />

      </section>

      <section aria-labelledby="home-recent" className="mt-20 sm:mt-24">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h2 id="home-recent" className="text-[15px] font-semibold text-text">
            Recent projects
            {projects.length > 0 && <span className="ml-2 font-normal tabular-nums text-text-dim">{projects.length}</span>}
          </h2>
          {projects.length > recent.length && (
            <button type="button" onClick={() => setActiveTab('projects')}
              className="rounded-md px-2 py-1 text-[13px] font-medium text-text-muted hover:bg-white/[0.05] hover:text-text">
              See all projects
            </button>
          )}
        </div>

        {recent.length > 0 ? (
          <ProjectGrid projects={recent} />
        ) : loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="overflow-hidden rounded-xl bg-panel">
                <div className="aspect-video animate-pulse bg-white/[0.04]" />
                <div className="space-y-2 p-3.5">
                  <div className="h-3.5 w-2/3 animate-pulse rounded bg-white/[0.06]" />
                  <div className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-4 rounded-xl border border-dashed border-white/[0.1] px-5 py-6">
            <Film className="h-5 w-5 shrink-0 text-text-dim" aria-hidden />
            <p className="text-sm text-text-muted">
              Your projects show up here. They are saved in this browser, so you can close the tab and come back.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

/** Bar heights for the strip: a fixed, speech-like rhythm (same on every load). */
const BARS = Array.from({ length: 96 }, (_, i) => {
  const v = Math.abs(Math.sin(i * 1.7) * 0.55 + Math.sin(i * 0.43) * 0.35 + Math.sin(i * 3.1) * 0.15);
  return 0.18 + Math.min(1, v) * 0.82;
});
/** Where the clips sit on the strip (start and end, 0 to 1) and their lengths. */
const CLIPS = [
  { from: 0.08, to: 0.2, len: '0:42' },
  { from: 0.41, to: 0.5, len: '0:31' },
  { from: 0.71, to: 0.87, len: '0:58' },
];

/**
 * What OpenClip does, in one picture: a long video's sound as a strip, with
 * the clips it finds cut out in caption yellow. The clips draw in once.
 */
function ClipStrip() {
  return (
    <div aria-hidden className="home-strip relative mt-6 h-12 w-full select-none">
      <div className="absolute inset-x-0 bottom-0 flex h-8 items-center gap-[2px]">
        {BARS.map((h, i) => {
          const x = (i + 0.5) / BARS.length;
          const inClip = CLIPS.some((c) => x >= c.from && x <= c.to);
          return <span key={i} className={cn('flex-1 rounded-full', inClip ? 'home-strip-bar-on' : 'bg-white/[0.1]')} style={{ height: `${Math.round(h * 100)}%` }} />;
        })}
      </div>
      {CLIPS.map((c, i) => (
        <span key={i} className="home-strip-clip absolute bottom-0 h-8 rounded-[5px] border border-accent/70"
          style={{ left: `${c.from * 100}%`, width: `${(c.to - c.from) * 100}%`, animationDelay: `${180 + i * 140}ms` }}>
          <span className="absolute -top-[18px] left-0 text-[11px] font-medium tabular-nums text-accent">{c.len}</span>
        </span>
      ))}
    </div>
  );
}
