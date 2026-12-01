/**
 * The clips, once they're found: each with its virality score, title, post
 * caption and hashtags to copy, an Edit button, and Export (with the export
 * settings right there). Export all does every clip at once.
 */

import { useEffect, useRef, useState } from 'react';
import { Archive, Check, Copy, Download, Loader2, Pencil, Square, Upload, X } from 'lucide-react';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
import { useProcessingStore } from '@/stores/processingStore';
import { useStyleStore } from '@/stores/styleStore';
import { useUIStore } from '@/stores/uiStore';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { StudioPreview } from '@/components/studio/StudioPreview';
import { SizesPanel, KitStatus } from '@/components/brandkit/KitPanels';
import { needsLayoutCheck } from '@/lib/autoLayouts';
import { runLayoutCheck } from '@/stores/layoutCheckStore';
import { FACE_MODEL, isDownloaded } from '@/services/modelManager';
import { downloadBlob, getClipFilename } from '@/services/renderService';
import type { ClipData } from '@/types';
import { cn } from '@/lib/cn';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const titleOf = (c: ClipData) => c.edits?.customTitle || c.title || `Clip ${c.index}`;
const postText = (c: ClipData) => [c.description, (c.hashtags ?? []).join(' ')].filter(Boolean).join('\n\n');

function Score({ value }: { value: number }) {
  const tone = value >= 80 ? 'bg-success/20 text-success ring-success/30' : value >= 50 ? 'bg-accent/15 text-accent ring-accent/30' : 'bg-white/10 text-text-muted ring-white/15';
  return (
    <span className={cn('inline-flex items-baseline gap-0.5 rounded-md px-1.5 py-0.5 text-sm font-bold tabular-nums ring-1', tone)} title="Virality score: how likely this clip is to do well (AI estimate)">
      {value || '–'}<span className="text-[10px] font-medium opacity-70">/100</span>
    </span>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" disabled={!text} onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1400); }); }}
      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted ring-1 ring-white/12 hover:text-text disabled:opacity-40">
      {done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}{done ? 'Copied' : label}
    </button>
  );
}

const chip = (on: boolean) => cn('min-h-8 rounded-full px-3 text-xs font-medium ring-1', on ? 'bg-accent text-[#1a1408] ring-accent' : 'text-text-muted ring-white/15 hover:text-text');

/** Export settings, shown next to the Export button that uses them. */
function ExportSettingsPopover({ count, onExport, onClose, align }: { count: number; onExport: () => void; onClose: () => void; align: 'left' | 'right' }) {
  const exp = useStyleStore((s) => s.styles.export);
  const set = useStyleStore((s) => s.setExportSettings);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const away = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    window.addEventListener('keydown', esc);
    window.addEventListener('pointerdown', away);
    return () => { window.removeEventListener('keydown', esc); window.removeEventListener('pointerdown', away); };
  }, [onClose]);
  const res = exp.export_res ?? 'auto';
  const q = exp.video_quality ?? 'standard';
  return (
    <div ref={ref} role="dialog" aria-label="Export settings" className={cn('absolute top-full z-30 mt-2 w-[min(340px,90vw)]', align === 'left' ? 'left-0' : 'right-0', 'space-y-4 rounded-xl bg-panel p-4 text-left shadow-2xl ring-1 ring-white/10')}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-text">Export settings</h3>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/5"><X className="h-4 w-4" /></button>
      </div>
      <div>
        <p className="mb-1.5 text-xs text-text-muted">Resolution</p>
        <div role="radiogroup" aria-label="Resolution" className="flex flex-wrap gap-1.5">
          {([['auto', 'Like the video'], ['720', '720p'], ['1080', '1080p'], ['2160', '4K']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={res === v} onClick={() => set({ export_res: v === 'auto' ? undefined : v, export_4k: undefined })} className={chip(res === v)}>{l}</button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs text-text-muted">Quality</p>
        <div role="radiogroup" aria-label="Quality" className="flex flex-wrap gap-1.5">
          {([['small', 'Smaller file'], ['standard', 'Standard'], ['high', 'High']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={q === v} onClick={() => set({ video_quality: v === 'standard' ? undefined : v })} className={chip(q === v)}>{l}</button>
          ))}
        </div>
      </div>
      <SizesPanel layouts={false} />
      <button type="button" onClick={() => { onExport(); onClose(); }} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
        <Upload className="h-4 w-4" /> Export {count === 1 ? 'this clip' : `${count} clips`}
      </button>
    </div>
  );
}

function ExportButton({ clipIds, label, primary }: { clipIds: string[]; label: string; primary?: boolean }) {
  // The big "Export all" sits on the right; a card's button opens towards the card.
  const [open, setOpen] = useState(false);
  const renderClips = useProcessingStore((s) => s.renderClips);
  const busy = useProcessingStore((s) => s.isProcessing);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} disabled={busy} aria-expanded={open}
        className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-50',
          primary ? 'bg-accent text-[#1a1408] hover:bg-accent-hover' : 'text-text ring-1 ring-white/15 hover:bg-white/5')}>
        <Upload className="h-4 w-4" /> {label}
      </button>
      {open && <ExportSettingsPopover align={primary ? 'right' : 'left'} count={clipIds.length} onExport={() => void renderClips(clipIds)} onClose={() => setOpen(false)} />}
    </div>
  );
}

const EXTRA_LABEL: Record<string, string> = { match_source: '9:16', portrait_4_5: '4:5', square: '1:1', horizontal: '16:9' };

/** Where a clip's export is: working (with %), ready to download, or nothing yet. */
function ExportState({ clip }: { clip: ClipData }) {
  const progress = useProcessingStore((s) => s.clipProgress[clip.clip_id]);
  const blob = useProcessingStore((s) => s.outputBlobs[clip.clip_id]);
  const extras = useProcessingStore((s) => s.extraOutputs[clip.clip_id]);
  const download = useProcessingStore((s) => s.downloadClip);
  const downloadExtra = useProcessingStore((s) => s.downloadExtra);
  const busy = useProcessingStore((s) => s.isProcessing);
  if (blob) {
    return (
      <>
        <button type="button" onClick={() => download(clip.clip_id)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-success/15 px-3 text-sm font-semibold text-success ring-1 ring-success/30 hover:bg-success/25">
          <Download className="h-4 w-4" /> Download
        </button>
        {extras?.map((x) => (
          <button key={x.format} type="button" onClick={() => downloadExtra(clip.clip_id, x.format)}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-success/10 px-2.5 text-xs font-semibold text-success ring-1 ring-success/25 hover:bg-success/20">
            <Download className="h-3.5 w-3.5" /> {EXTRA_LABEL[x.format] ?? x.format}
          </button>
        ))}
      </>
    );
  }
  if (busy && progress) {
    return (
      <span className="inline-flex min-h-9 items-center gap-1.5 px-1 text-xs text-text-muted" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> {progress.phase || 'Exporting'} {Math.round(progress.percent)}%
      </span>
    );
  }
  return null;
}

function ClipCard({ clip, selected, onSelect, videoId, autoHookOn }: { clip: ClipData; selected: boolean; onSelect: () => void; videoId?: string; autoHookOn: boolean }) {
  const edit = () => { useClipStore.getState().selectClip(clip.clip_id); useUIStore.getState().setActiveTab('edit'); };
  const hashtags = (clip.hashtags ?? []).join(' ');
  const hasAutoHook = autoHookOn && !clip.edits?.hookDisabled && !!clip.edits?.hookSegment;
  const sectionCount = clip.segments?.length ?? 0;
  return (
    <li className={cn('flex min-w-0 gap-3 rounded-xl bg-panel p-3 ring-1', selected ? 'ring-accent/60' : 'ring-white/[0.07] hover:ring-white/15')}>
      <button type="button" onClick={onSelect} aria-pressed={selected} aria-label={`Preview ${titleOf(clip)}`}
        className="relative aspect-[9/16] w-[72px] shrink-0 overflow-hidden rounded-lg bg-input sm:w-[104px]">
        {videoId && <ClipThumbnail fileId={videoId} timeSec={clip.start_time + Math.min(2, clip.duration / 3)} className="h-full w-full rounded-none border-0" />}
        <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[10px] text-white">{fmt(clip.duration)}</span>
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start gap-2">
          <Score value={clip.score || 0} />
          <h3 className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-5 text-text">{titleOf(clip)}</h3>
          <button type="button" onClick={edit} aria-label={`Edit ${titleOf(clip)}`} title="Edit this clip"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-muted ring-1 ring-white/12 hover:bg-white/5 hover:text-text">
            <Pencil className="h-4 w-4" />
          </button>
        </div>
        {(hasAutoHook || sectionCount > 1) && (
          <div className="flex flex-wrap gap-1.5">
            {hasAutoHook && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-medium text-accent ring-1 ring-accent/30">Auto hook</span>}
            {sectionCount > 1 && <span className="rounded-full bg-white/8 px-2 py-0.5 text-[10px] font-medium text-text-muted ring-1 ring-white/10">{sectionCount} sections stitched</span>}
          </div>
        )}
        {clip.description && <p className="line-clamp-2 text-xs leading-4 text-text-muted">{clip.description}</p>}
        {hashtags && <p className="truncate text-xs text-accent/90" title={hashtags}>{hashtags}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2">
          <CopyButton text={postText(clip)} label="Copy caption and hashtags" />
          <ExportButton clipIds={[clip.clip_id]} label="Export" />
          <ExportState clip={clip} />
        </div>
      </div>
    </li>
  );
}

export function ClipsPanel({ onRefine }: { onRefine?: () => void }) {
  const clips = useClipStore((s) => s.clips);
  const project = useProjectStore((s) => s.currentProject);
  const videoId = project?.video_file?.path;
  const exp = useStyleStore((s) => s.styles.export);
  const isProcessing = useProcessingStore((s) => s.isProcessing);
  const cancelRendering = useProcessingStore((s) => s.cancelRendering);
  const hydrateOutputs = useProcessingStore((s) => s.hydrateOutputs);
  const outputBlobs = useProcessingStore((s) => s.outputBlobs);
  const extraOutputs = useProcessingStore((s) => s.extraOutputs);
  const sorted = [...clips].sort((a, b) => (b.score || 0) - (a.score || 0));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const selected = clips.find((c) => c.clip_id === selectedId) ?? sorted[0] ?? null;

  useEffect(() => { void hydrateOutputs(); }, [project?.project_id, clips.length, hydrateOutputs]);

  // Run automatic layout check on the previewed clip when the face model is already on this device,
  // so ClipsPanel previews the adjusted layout straight away.
  useEffect(() => {
    if (!selected || !videoId || !needsLayoutCheck(selected, exp)) return;
    let alive = true;
    void isDownloaded(FACE_MODEL).then((ready) => {
      if (alive && ready) void runLayoutCheck(selected.clip_id);
    });
    return () => { alive = false; };
  }, [selected?.clip_id, videoId, exp.auto_layouts, exp.auto_split_faces, exp.auto_split_people, exp.auto_split_screen_share]);

  const readyCount = sorted.filter((c) => !!outputBlobs[c.clip_id]).length;
  const downloadAllZip = async () => {
    if (zipping) return;
    setZipping(true);
    try {
      const { createZip } = await import('@/services/zip');
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      for (const c of sorted) {
        const b = outputBlobs[c.clip_id];
        if (b) entries.push({ name: getClipFilename(c, c.index), data: new Uint8Array(await b.arrayBuffer()) });
        for (const x of extraOutputs[c.clip_id] ?? []) {
          entries.push({ name: x.filename, data: new Uint8Array(await x.blob.arrayBuffer()) });
        }
      }
      if (entries.length) {
        const slug = (project?.name || 'openclip').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40) || 'clips';
        downloadBlob(createZip(entries), `${slug}_clips.zip`);
      }
    } finally {
      setZipping(false);
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-[1280px] grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-labelledby="clips-title" className="min-w-0">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="clips-title" className="font-display text-xl font-bold text-text">{clips.length} {clips.length === 1 ? 'clip' : 'clips'}</h2>
            <p className="text-xs text-text-muted">Best first. Your brand kit is already applied: layout, captions, sound and edits.</p>
            <KitStatus className="mt-1.5" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onRefine && <button type="button" onClick={onRefine} className="min-h-9 px-2 text-xs text-text-muted underline underline-offset-2 hover:text-text">Find different clips</button>}
            {isProcessing && (
              <button type="button" onClick={cancelRendering} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-error/15 px-3 text-sm font-semibold text-error ring-1 ring-error/30 hover:bg-error/25">
                <Square className="h-3.5 w-3.5 fill-current" /> Cancel
              </button>
            )}
            {readyCount >= 2 && !isProcessing && (
              <button type="button" disabled={zipping} onClick={() => void downloadAllZip()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-success/15 px-3 text-sm font-semibold text-success ring-1 ring-success/30 hover:bg-success/25 disabled:opacity-50">
                {zipping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />} Download all (.zip)
              </button>
            )}
            <ExportButton clipIds={sorted.map((c) => c.clip_id)} label={`Export all ${clips.length}`} primary />
          </div>
        </header>
        <ul className="grid gap-3 xl:grid-cols-2">
          {sorted.map((c) => <ClipCard key={c.clip_id} clip={c} selected={c.clip_id === selected?.clip_id} onSelect={() => setSelectedId(c.clip_id)} videoId={videoId} autoHookOn={!!exp.auto_hook} />)}
        </ul>
      </section>
      {selected && videoId && (
        <section aria-label="Preview" className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <div className="h-[min(70vh,640px)] min-h-[360px] w-full min-w-0">
            <StudioPreview clips={sorted} clip={selected} onClip={setSelectedId} />
          </div>
        </section>
      )}
    </div>
  );
}
