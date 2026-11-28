import { timeToSeconds } from '@viral-clipper/shared/utils';
import { useProjectStore } from '@/stores/projectStore';
import { useState, useEffect } from 'react';
import { Download, Film, Play, X, ChevronLeft, ChevronRight, FolderArchive, Loader2, Share2, Copy, Check, FileCode2 } from 'lucide-react';
import { useClipStore } from '@/stores/clipStore';
import { useProcessingStore } from '@/stores/processingStore';
import { downloadBlob, getClipFilename } from '@/services/renderService';
import { cn } from '@/lib/cn';
import type { ClipData } from '@/types';

function useBlobUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!blob) {
      setUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);
  return url;
}

function OutputClipCard({
  clip, blob, idx, onPlay,
}: {
  clip: ClipData; blob: Blob | undefined; idx: number; onPlay: () => void;
}) {
  const url = useBlobUrl(blob);
  const extras = useProcessingStore((s) => s.extraOutputs[clip.clip_id]) ?? [];
  return (
    <div
      className="group rounded-xl glass-subtle overflow-hidden border border-white/8 hover:border-white/20 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-pop animate-rise"
      style={{ animationDelay: `${220 + idx * 30}ms` }}
    >
      <div
        className="aspect-[9/16] bg-black flex items-center justify-center relative cursor-pointer"
        onClick={onPlay}
      >
        <video
          src={url}
          className="w-full h-full object-contain"
          muted
          preload="metadata"
          onMouseEnter={(e) => (e.target as HTMLVideoElement).play().catch(() => {})}
          onMouseLeave={(e) => {
            const v = e.target as HTMLVideoElement;
            v.pause();
            v.currentTime = 0;
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          <div className="w-12 h-12 rounded-full glass-strong flex items-center justify-center">
            <Play className="w-5 h-5 text-white" fill="currentColor" />
          </div>
        </div>
        {clip.score > 0 && (
          <div className="absolute top-1.5 right-1.5 text-xs tabular px-1.5 py-0.5 rounded-md bg-black/70 text-white">
            Score {clip.score}
          </div>
        )}
      </div>
      <div className="p-2.5">
        <p className="text-xs text-text font-medium truncate">{clip.title || clip.output_file}</p>
        <div className="flex items-center justify-between mt-1.5">
          <span className="text-xs text-text-dim font-mono">
            {clip.duration.toFixed(0)}s · {blob ? (blob.size / (1024 * 1024)).toFixed(1) + ' MB' : ''}
          </span>
          <button
            onClick={(e) => { e.stopPropagation(); blob && downloadBlob(blob, getClipFilename(clip, clip.index)); }}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-xs text-text-muted hover:text-text hover:bg-white/8"
            title="Download"
          >
            <Download className="w-3 h-3" />
          </button>
        </div>
        {extras.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {extras.map((x) => (
              <button key={x.format} type="button" onClick={(e) => { e.stopPropagation(); downloadBlob(x.blob, x.filename); }} title={`Download ${x.filename}`}
                className="flex items-center gap-1 rounded bg-white/[.06] px-1.5 py-0.5 text-[11px] text-text-muted hover:bg-white/10 hover:text-text">
                <Download className="h-2.5 w-2.5" />{({ portrait_4_5: '4:5', square: '1:1', horizontal: '16:9' } as Record<string, string>)[x.format] ?? x.format}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function OutputGallery() {
  const clips = useClipStore((s) => s.clips);
  const outputBlobs = useProcessingStore((s) => s.outputBlobs);
  const hydrateOutputs = useProcessingStore((s) => s.hydrateOutputs);
  const completed = clips.filter((c) => c.status === 'completed' && outputBlobs[c.clip_id]);
  const [playingClip, setPlayingClip] = useState<ClipData | null>(null);

  // Restore persisted outputs (OPFS) after a refresh or project switch.
  useEffect(() => {
    hydrateOutputs().catch(() => {});
  }, [clips, hydrateOutputs]);

  if (completed.length === 0) {
    return (
      <section className="rounded-2xl glass p-10 text-center animate-rise hairline-top">
        <div className="mx-auto mb-3 w-14 h-14 rounded-2xl glass flex items-center justify-center">
          <Film className="w-6 h-6 text-text-dim" strokeWidth={1.5} />
        </div>
        <p className="text-sm text-text-muted">No rendered clips yet</p>
        <p className="text-xs text-text-dim mt-1">Process clips to see them here</p>
      </section>
    );
  }

  const playingIdx = playingClip ? completed.findIndex((c) => c.clip_id === playingClip.clip_id) : -1;

  return (
    <section className="rounded-2xl glass p-5 animate-rise hairline-top" style={{ animationDelay: '200ms' }}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-white/8 border border-white/10 flex items-center justify-center">
            <Film className="w-4 h-4 text-text/90" strokeWidth={1.75} />
          </div>
          <h3 className="text-[15px] font-semibold text-text">Finished clips <span className="ml-1 font-normal text-text-dim tabular">{completed.length}</span></h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <NleExportButton clips={completed} />
          {completed.length > 1 && <DownloadAllButton clips={completed} blobs={outputBlobs} />}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {completed.map((clip, idx) => (
          <OutputClipCard
            key={clip.clip_id}
            clip={clip}
            blob={outputBlobs[clip.clip_id]}
            idx={idx}
            onPlay={() => setPlayingClip(clip)}
          />
        ))}
      </div>

      {playingClip && (
        <VideoPlayerModal
          clip={playingClip}
          blob={outputBlobs[playingClip.clip_id]}
          onClose={() => setPlayingClip(null)}
          onPrev={playingIdx > 0 ? () => setPlayingClip(completed[playingIdx - 1]) : undefined}
          onNext={playingIdx < completed.length - 1 ? () => setPlayingClip(completed[playingIdx + 1]) : undefined}
          currentIndex={playingIdx + 1}
          totalClips={completed.length}
        />
      )}
    </section>
  );
}

/** What goes in the zip (remembered). */
interface ZipOptions { videos: boolean; thumbnails: boolean; text: boolean; timestamps: boolean }
const ZIP_KEY = 'openclip_zip_options';
const readZipOpts = (): ZipOptions => { try { return { videos: true, thumbnails: true, text: true, timestamps: true, ...JSON.parse(localStorage.getItem(ZIP_KEY) || '{}') }; } catch { return { videos: true, thumbnails: true, text: true, timestamps: true }; } };

const mmss = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** A readable text file: every clip's title, post caption, hashtags and its captions. */
function captionsText(clips: ClipData[], timestamps: boolean): string {
  const nl = String.fromCharCode(10);
  const out: string[] = [`OpenClip export: ${clips.length} clip${clips.length === 1 ? '' : 's'}`, `Made ${new Date().toLocaleString()}`, ''];
  clips.forEach((c, k) => {
    const title = c.edits?.customTitle || c.title || `Clip ${k + 1}`;
    out.push('='.repeat(60), `${k + 1}. ${title}`, '='.repeat(60));
    out.push(`File: ${getClipFilename(c, c.index)}`, `Length: ${mmss(c.duration)}`, '');
    if (c.description) out.push('Post caption:', c.description, '');
    if (c.hashtags?.length) out.push(`Hashtags: ${c.hashtags.join(' ')}`, '');
    if (c.comment_questions?.length) out.push(`Comment question: ${c.comment_questions[0]}`, '');
    out.push('Captions:');
    for (const e of c.entries ?? []) {
      const t = timeToSeconds(e.start) - c.start_time;
      out.push(timestamps ? `[${mmss(t)}] ${e.text}` : e.text);
    }
    out.push('');
  });
  return out.join(nl);
}

function DownloadAllButton({ clips, blobs }: { clips: ClipData[]; blobs: Record<string, Blob> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [opts, setOpts] = useState<ZipOptions>(readZipOpts);
  const setOpt = (k: keyof ZipOptions, v: boolean) => { const n = { ...opts, [k]: v }; setOpts(n); try { localStorage.setItem(ZIP_KEY, JSON.stringify(n)); } catch { /* ignore */ } };
  const videoId = useProjectStore((st) => st.currentProject?.video_file?.path);

  const handleDownloadAll = async () => {
    setBusy('Packing…');
    try {
      const { createZip } = await import('@/services/zip');
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      const done = clips.filter((c) => blobs[c.clip_id]);
      const extras = useProcessingStore.getState().extraOutputs;
      if (opts.videos) for (const clip of done) {
        entries.push({ name: `videos/${getClipFilename(clip, clip.index)}`, data: new Uint8Array(await blobs[clip.clip_id].arrayBuffer()) });
        for (const x of extras[clip.clip_id] ?? []) entries.push({ name: `videos/${x.filename}`, data: new Uint8Array(await x.blob.arrayBuffer()) });
      }
      if (opts.thumbnails && videoId) {
        const [{ renderThumbnail, savedThumbStyle }] = await Promise.all([import('@/services/thumbnailStyle')]);
        const style = savedThumbStyle();
        for (let i = 0; i < done.length; i++) {
          setBusy(`Thumbnail ${i + 1} of ${done.length}…`);
          try {
            const jpg = await renderThumbnail(videoId, done[i], style);
            entries.push({ name: `thumbnails/${getClipFilename(done[i], done[i].index).replace(/\.mp4$/i, '_thumbnail.jpg')}`, data: new Uint8Array(await jpg.arrayBuffer()) });
          } catch (err) { console.warn('Thumbnail skipped:', err); }
        }
      }
      if (opts.text) entries.push({ name: 'captions.txt', data: new TextEncoder().encode(captionsText(done, opts.timestamps)) });
      if (entries.length) downloadBlob(createZip(entries), 'openclip_clips.zip');
    } catch (err) {
      console.error('ZIP download failed:', err);
    }
    setBusy(null);
  };

  const box = (k: keyof ZipOptions, label: string) => (
    <label className="flex items-center gap-2 py-0.5 text-xs text-text-muted"><input type="checkbox" checked={opts[k]} onChange={(e) => setOpt(k, e.target.checked)} className="accent-[var(--color-accent)]" />{label}</label>
  );
  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => void handleDownloadAll()}
        disabled={!!busy || (!opts.videos && !opts.thumbnails && !opts.text)}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-l-lg bg-white/8 hover:bg-white/15 text-text border border-white/12 text-xs font-medium disabled:opacity-50"
      >
        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderArchive className="w-3.5 h-3.5" />}
        {busy ?? 'Download all (.zip)'}
      </button>
      <details className="relative">
        <summary className="flex h-[30px] cursor-pointer list-none items-center rounded-r-lg border border-white/12 bg-white/8 px-2 text-xs text-text-muted hover:bg-white/15 [&::-webkit-details-marker]:hidden" title="What goes in the zip">▾</summary>
        <div className="absolute right-0 z-30 mt-1 w-60 rounded-xl bg-panel p-3 shadow-xl ring-1 ring-white/10">
          <p className="mb-1 text-xs font-semibold text-text">In the zip</p>
          {box('videos', 'Rendered videos')}
          {box('thumbnails', 'Thumbnails (your thumbnail style)')}
          {box('text', 'captions.txt: titles, post captions, hashtags and captions')}
          {opts.text && <div className="pl-5">{box('timestamps', 'Timestamps on caption lines')}</div>}
        </div>
      </details>
    </div>
  );
}

function VideoPlayerModal({
  clip, blob, onClose, onPrev, onNext, currentIndex, totalClips,
}: {
  clip: ClipData; blob: Blob | undefined; onClose: () => void;
  onPrev?: () => void; onNext?: () => void;
  currentIndex: number; totalClips: number;
}) {
  const url = useBlobUrl(blob);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center animate-fade-in"
      style={{ background: 'rgba(8, 8, 10, 0.85)', backdropFilter: 'blur(14px)' }}
      onClick={onClose}
    >
      <div className="relative max-w-sm w-full mx-4 animate-rise" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white truncate">{clip.title || 'Untitled'}</h3>
            <p className="text-xs text-white/50 font-mono">
              {currentIndex} of {totalClips} · {clip.duration.toFixed(0)}s
            </p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-white/10 text-white/70 hover:text-white shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-2xl overflow-hidden bg-black ring-1 ring-white/10">
          <video src={url} className="block w-full max-h-[70vh] object-contain" controls autoPlay />
        </div>

        <div className="flex items-center justify-between mt-3">
          <button
            onClick={onPrev}
            disabled={!onPrev}
            className={cn(
              'flex items-center gap-1 px-3 py-2 rounded-lg text-sm',
              onPrev ? 'text-white hover:bg-white/10' : 'text-white/20 cursor-not-allowed',
            )}
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>
          <button
            onClick={() => blob && downloadBlob(blob, getClipFilename(clip, clip.index))}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-black hover:bg-accent-hover text-sm font-medium"
          >
            <Download className="w-4 h-4" />
            Download
          </button>
          <button
            onClick={onNext}
            disabled={!onNext}
            className={cn(
              'flex items-center gap-1 px-3 py-2 rounded-lg text-sm',
              onNext ? 'text-white hover:bg-white/10' : 'text-white/20 cursor-not-allowed',
            )}
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        {blob && <PostPanel clip={clip} blob={blob} />}
      </div>
    </div>
  );
}

const UPLOAD_PAGES = [
  { name: 'YouTube', url: 'https://studio.youtube.com/' },
  { name: 'TikTok', url: 'https://www.tiktok.com/tiktokstudio/upload' },
  { name: 'Instagram', url: 'https://www.instagram.com/' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/feed/' },
  { name: 'X', url: 'https://x.com/compose/post' },
  { name: 'Facebook', url: 'https://www.facebook.com/' },
];

/**
 * Posting without a server: on phones the system share sheet sends the file
 * straight to TikTok, Instagram, YouTube and the rest. On computers, copy the
 * caption and open the upload page.
 */
function PostPanel({ clip, blob }: { clip: ClipData; blob: Blob }) {
  const [copied, setCopied] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const title = clip.edits?.customTitle || clip.title || '';
  const caption = [title, clip.description, clip.comment_questions?.[0], (clip.hashtags ?? []).join(' ')].filter(Boolean).join(String.fromCharCode(10, 10));
  const file = new File([blob], getClipFilename(clip, clip.index), { type: 'video/mp4' });
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [file] });

  const share = async () => {
    setShareError(null);
    try {
      await navigator.share({ files: [file], title, text: caption });
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setShareError('Sharing didn’t work here. Download the clip and upload it instead.');
    }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(caption); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ }
  };

  return (
    <div className="mt-4 rounded-xl bg-white/[0.06] p-3">
      <p className="text-xs font-medium text-white/80">Post this clip</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {canShare && (
          <button type="button" onClick={() => void share()} className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-[#16181d]">
            <Share2 className="h-3.5 w-3.5" /> Share to an app
          </button>
        )}
        {title && (
          <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : clip.description || clip.hashtags?.length ? 'Copy caption' : 'Copy title'}
          </button>
        )}
      </div>
      <p className="mt-2 text-xs leading-5 text-white/55">
        {canShare ? 'Or open an upload page: ' : 'Download the clip, then upload it: '}
        {UPLOAD_PAGES.map((p, i) => (
          <span key={p.name}>{i > 0 && ', '}<a href={p.url} target="_blank" rel="noopener noreferrer" className="text-white/80 underline underline-offset-2 hover:text-white">{p.name}</a></span>
        ))}
      </p>
      {shareError && <p role="alert" className="mt-1 text-xs text-error">{shareError}</p>}
    </div>
  );
}

/** Premiere Pro / DaVinci Resolve project (XML) + captions, cut from the original video. */
function NleExportButton({ clips }: { clips: ClipData[] }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const { useProjectStore } = await import('@/stores/projectStore');
      const { useStyleStore } = await import('@/stores/styleStore');
      const { computeOutputDims } = await import('@/lib/outputDims');
      const project = useProjectStore.getState().currentProject;
      if (!project?.video_file) return;
      const exp = useStyleStore.getState().styles.export;
      const dims = computeOutputDims(exp, project.video_file.width, project.video_file.height);
      const { buildNleBundle } = await import('@/services/nleExport');
      const zip = await buildNleBundle(project, clips, dims.width, dims.height, exp.caption_language, !!exp.censor_captions);
      downloadBlob(zip, `${project.name.replace(/[^\w-]+/g, '_') || 'openclip'}_premiere_resolve.zip`);
    } catch (err) {
      console.error('XML export failed:', err);
    } finally { setBusy(false); }
  };
  return (
    <button
      onClick={() => void run()}
      disabled={busy}
      title="Sequences for Premiere Pro or DaVinci Resolve, cut from your original video, with captions as .srt"
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-text border border-white/12 text-xs font-medium disabled:opacity-50"
    >
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileCode2 className="w-3.5 h-3.5" />}
      Premiere / Resolve (.xml)
    </button>
  );
}
