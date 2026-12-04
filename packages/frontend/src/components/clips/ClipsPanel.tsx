/**
 * The clips, once they're found. A header with the source video, a toolbar
 * (select, export, download, search, sort), a list of every clip on the left,
 * and one large card per clip: a playable preview, the virality score and why,
 * the transcript and the post caption to copy, Edit and Export.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, Check, ChevronDown, Copy, Download, ImageDown, Loader2, Pencil, Play, Search, Settings2, Square, Upload, X,
} from 'lucide-react';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
import { useProcessingStore } from '@/stores/processingStore';
import { useStyleStore } from '@/stores/styleStore';
import { useUIStore } from '@/stores/uiStore';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { ThumbnailStudio } from '@/components/thumbnails/ThumbnailStudio';
import { BundleChecks } from '@/components/export/BundleChecks';
import { StudioPreview } from '@/components/studio/StudioPreview';
import { SizesPanel } from '@/components/brandkit/KitPanels';
import { needsLayoutCheck } from '@/lib/autoLayouts';
import { runLayoutCheck } from '@/stores/layoutCheckStore';
import { appliedTemplateInfo } from '@/lib/applyTemplate';
import { FACE_MODEL, isDownloaded } from '@/services/modelManager';
import { downloadBlob, getClipFilename } from '@/services/renderService';
import type { ClipData } from '@/types';
import { cn } from '@/lib/cn';

const fmt = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
const titleOf = (c: ClipData) => c.edits?.customTitle || c.title || `Clip ${c.index}`;
const postText = (c: ClipData) => [c.description, (c.hashtags ?? []).join(' ')].filter(Boolean).join('\n\n');
const transcriptOf = (c: ClipData) => c.entries.map((e) => e.text.trim()).filter(Boolean).join(' ');
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const scoreTone = (v: number) => (v >= 80 ? 'text-success' : v >= 50 ? 'text-accent' : 'text-text-muted');

const SHAPES: Record<string, { label: string; ratio: string; w: number; h: number }> = {
  match_source: { label: '9:16', ratio: '9/16', w: 1080, h: 1920 },
  vertical_9_16: { label: '9:16', ratio: '9/16', w: 1080, h: 1920 },
  portrait_4_5: { label: '4:5', ratio: '4/5', w: 1080, h: 1350 },
  square: { label: '1:1', ratio: '1/1', w: 1080, h: 1080 },
  horizontal: { label: '16:9', ratio: '16/9', w: 1920, h: 1080 },
};
const EXTRA_LABEL: Record<string, string> = { match_source: '9:16', portrait_4_5: '4:5', square: '1:1', horizontal: '16:9' };

type Sort = 'score' | 'time' | 'short';

function CopyButton({ text, label, compact }: { text: string; label: string; compact?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" disabled={!text} title={label} aria-label={label}
      onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1400); }); }}
      className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-40', compact ? 'w-8 justify-center' : 'px-2.5')}>
      {done ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      {!compact && (done ? 'Copied' : label)}
    </button>
  );
}

const chip = (on: boolean) => cn('min-h-8 rounded-full px-3 text-xs font-medium ring-1', on ? 'bg-accent text-[#1a1408] ring-accent' : 'text-text-muted ring-white/15 hover:text-text');

/** Export settings, shown next to the Export button that uses them. */
function ExportSettingsPopover({ count, onExport, onClose, align, up, onThumbnail }: { count: number; onExport: () => void; onClose: () => void; align: 'left' | 'right'; up?: boolean; onThumbnail?: () => void }) {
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
    <div ref={ref} role="dialog" aria-label="Export settings"
      className={cn('absolute z-30 w-[min(340px,90vw)] space-y-4 rounded-xl border border-white/[0.1] bg-panel p-4 text-left shadow-[0_20px_60px_rgba(0,0,0,0.5)]',
        up ? 'bottom-full mb-2' : 'top-full mt-2', align === 'left' ? 'left-0' : 'right-0')}>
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
      <div>
        <BundleChecks stacked label="Add to downloads" />
        {onThumbnail && (
          <button type="button" onClick={() => { onClose(); onThumbnail(); }} className="mt-1 inline-flex items-center gap-1.5 text-xs text-text-muted underline underline-offset-2 hover:text-text">
            <ImageDown className="h-3.5 w-3.5" /> Edit this clip’s thumbnail
          </button>
        )}
      </div>
      <button type="button" onClick={() => { onExport(); onClose(); }} className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
        <Upload className="h-4 w-4" /> Export {count === 1 ? 'this clip' : `${count} clips`}
      </button>
    </div>
  );
}

function ExportButton({ clipIds, label, primary, align = 'left', up, onThumbnail }: { clipIds: string[]; label: string; primary?: boolean; align?: 'left' | 'right'; up?: boolean; onThumbnail?: () => void }) {
  const [open, setOpen] = useState(false);
  const renderClips = useProcessingStore((s) => s.renderClips);
  const busy = useProcessingStore((s) => s.isProcessing);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} disabled={busy || !clipIds.length} aria-expanded={open}
        className={cn('inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold disabled:opacity-50',
          primary ? 'bg-accent text-[#1a1408] hover:bg-accent-hover' : 'text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]')}>
        <Upload className="h-4 w-4" /> {label}
      </button>
      {open && <ExportSettingsPopover align={align} up={up} count={clipIds.length} onExport={() => void renderClips(clipIds)} onClose={() => setOpen(false)} onThumbnail={onThumbnail} />}
    </div>
  );
}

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
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => download(clip.clip_id)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-success/15 px-3 text-[13px] font-semibold text-success hover:bg-success/25">
          <Download className="h-4 w-4" /> Download
        </button>
        {extras?.map((x) => (
          <button key={x.format} type="button" onClick={() => downloadExtra(clip.clip_id, x.format)}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-success/10 px-2.5 text-xs font-semibold text-success hover:bg-success/20">
            <Download className="h-3.5 w-3.5" /> {EXTRA_LABEL[x.format] ?? x.format}
          </button>
        ))}
      </div>
    );
  }
  if (busy && progress) {
    return (
      <span className="inline-flex h-9 items-center gap-1.5 px-1 text-xs text-text-muted" role="status">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> {progress.phase || 'Exporting'} {Math.round(progress.percent)}%
      </span>
    );
  }
  return null;
}

function Checkbox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} onClick={onChange}
      className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        checked ? 'border-accent bg-accent text-[#1a1408]' : 'border-white/25 hover:border-white/50')}>
      {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
    </button>
  );
}

/** The score, the AI's reason, and (opened) how the score was made up. */
function ScoreBox({ clip, rank, total }: { clip: ClipData; rank: number; total: number }) {
  const [open, setOpen] = useState(false);
  const v = clip.score || 0;
  const raw: Array<[string, number | undefined]> = [['Hook', clip.scores?.hook], ['Flow', clip.scores?.flow], ['Payoff', clip.scores?.value], ['Shareable', clip.scores?.trend]];
  const parts = raw.filter((p): p is [string, number] => typeof p[1] === 'number');
  const why = clip.reason || clip.description || '';
  const notes = (clip.scoreReasons ?? []).filter((r) => r !== why);
  if (clip.ai_score && Math.abs(clip.ai_score - v) >= 3) notes.push(`The AI gave it ${clip.ai_score}; the checks above and the length for this kind of video make it ${v}.`);
  const more = parts.length > 0 || notes.length > 0 || why.length > 140;
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
      <button type="button" onClick={() => more && setOpen((o) => !o)} aria-expanded={more ? open : undefined} disabled={!more}
        className="flex w-full items-baseline gap-2.5 text-left disabled:cursor-default">
        {v ? (
          <>
            <span className={cn('font-display text-[28px] font-bold leading-none tabular-nums', scoreTone(v))}>{v}</span>
            <span className="text-xs text-text-dim">score out of 100, {ordinal(rank)} of {total}</span>
          </>
        ) : <span className="text-[13px] font-medium text-text-muted">Not scored</span>}
        {more && <ChevronDown className={cn('ml-auto h-4 w-4 self-center text-text-dim transition-transform', open && 'rotate-180')} aria-hidden />}
      </button>
      {why && <p className={cn('mt-2 text-[13px] leading-5 text-text-muted', !open && 'line-clamp-2')}>{why}</p>}
      {open && parts.length > 0 && (
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
          {parts.map(([k, n]) => (
            <div key={k}>
              <dt className="flex justify-between text-xs text-text-dim"><span>{k}</span><span className="tabular-nums text-text-muted">{n}</span></dt>
              <dd className="mt-1 h-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-white/50" style={{ width: `${n}%` }} /></dd>
            </div>
          ))}
        </dl>
      )}
      {open && notes.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs leading-5 text-text-muted">
          {notes.map((r) => <li key={r} className="flex gap-2"><span aria-hidden className="mt-2 h-1 w-1 shrink-0 rounded-full bg-text-dim" />{r}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Transcript or post caption, with a copy button for whichever is showing. */
function TextTabs({ clip }: { clip: ClipData }) {
  const [tab, setTab] = useState<'transcript' | 'caption'>('transcript');
  const transcript = transcriptOf(clip);
  const caption = postText(clip);
  const hashtags = (clip.hashtags ?? []).join(' ');
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2">
        <div role="tablist" aria-label="Clip text" className="flex gap-0.5 rounded-lg bg-input p-0.5 ring-1 ring-white/[0.07]">
          {([['transcript', 'Transcript'], ['caption', 'Post caption']] as const).map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
              className={cn('rounded-md px-3 py-1.5 text-xs font-medium', tab === v ? 'bg-white/[0.1] text-text' : 'text-text-muted hover:text-text')}>{l}</button>
          ))}
        </div>
        <CopyButton compact text={tab === 'transcript' ? transcript : caption} label={tab === 'transcript' ? 'Copy transcript' : 'Copy caption and hashtags'} />
      </div>
      <div role="tabpanel" className="mt-3 max-h-[188px] overflow-y-auto pr-2 text-[14px] leading-6 text-text-muted [scrollbar-gutter:stable]">
        {tab === 'transcript'
          ? (transcript || <span className="text-text-dim">No words in this clip.</span>)
          : caption ? (
            <>
              {clip.description && <p>{clip.description}</p>}
              {hashtags && <p className="mt-2 text-accent/90">{hashtags}</p>}
            </>
          ) : <span className="text-text-dim">No post caption was written for this clip.</span>}
      </div>
    </div>
  );
}

function ClipCard({ clip, rank, total, videoId, shape, active, onActivate, checked, onCheck, autoHookOn, clips, onThumbnail }: {
  clip: ClipData; rank: number; total: number; videoId?: string; shape: typeof SHAPES[string]; active: boolean; onActivate: () => void;
  checked: boolean; onCheck: () => void; autoHookOn: boolean; clips: ClipData[]; onThumbnail: () => void;
}) {
  const edit = () => { useClipStore.getState().selectClip(clip.clip_id); useUIStore.getState().setActiveTab('edit'); };
  const exported = useProcessingStore((s) => !!s.outputBlobs[clip.clip_id]);
  const hasAutoHook = autoHookOn && !clip.edits?.hookDisabled && !!clip.edits?.hookSegment;
  const sections = clip.segments?.length ?? 0;
  const wide = shape.w > shape.h;
  return (
    <article id={`clip-card-${clip.clip_id}`} aria-labelledby={`clip-title-${clip.clip_id}`}
      className={cn('scroll-mt-28 rounded-2xl border bg-panel p-4 sm:p-5', checked ? 'border-accent/50' : 'border-white/[0.07]')}>
      <header className="flex items-center gap-3">
        <Checkbox checked={checked} onChange={onCheck} label={`Select ${titleOf(clip)}`} />
        <span className="text-[15px] font-semibold tabular-nums text-text-dim">#{rank}</span>
        <h3 id={`clip-title-${clip.clip_id}`} className="min-w-0 flex-1 truncate text-[16px] font-semibold text-text" title={titleOf(clip)}>{titleOf(clip)}</h3>
        {(hasAutoHook || sections > 1) && (
          <span className="hidden shrink-0 gap-1.5 sm:flex">
            {hasAutoHook && <span className="rounded-md bg-accent/12 px-2 py-0.5 text-[11px] font-medium text-accent">Auto hook</span>}
            {sections > 1 && <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-text-muted">{sections} parts joined</span>}
          </span>
        )}
      </header>

      <div className={cn('mt-4 grid gap-5', wide ? 'md:grid-cols-[minmax(0,360px)_minmax(0,1fr)]' : 'sm:grid-cols-[220px_minmax(0,1fr)]')}>
        {/* The preview: a frame until you press play, then the live player (one at a time). */}
        <div className={cn('mx-auto w-full', wide ? 'max-w-[420px]' : 'max-w-[260px] sm:max-w-none')}>
          {active && videoId ? (
            <div className="w-full" style={{ height: wide ? 300 : 440 }}>
              <StudioPreview bare clips={clips} clip={clip} onClip={() => {}} />
            </div>
          ) : (
            <button type="button" onClick={onActivate} aria-label={`Play ${titleOf(clip)}`}
              className="group relative block w-full overflow-hidden rounded-xl bg-black" style={{ aspectRatio: shape.ratio }}>
              {videoId && <ClipThumbnail fileId={videoId} timeSec={clip.start_time + Math.min(2, clip.duration / 3)} className="h-full w-full rounded-none border-0 object-cover" />}
              <span aria-hidden className="absolute inset-0 flex items-center justify-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/20 transition group-hover:bg-black/80">
                  <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
                </span>
              </span>
              <span className="absolute bottom-2 right-2.5 text-xs font-medium tabular-nums text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">{fmt(clip.duration)}</span>
            </button>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <ScoreBox clip={clip} rank={rank} total={total} />
          <TextTabs clip={clip} />
        </div>
      </div>

      <footer className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
        <button type="button" onClick={edit}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-[#1a1408] hover:bg-accent-hover">
          <Pencil className="h-4 w-4" /> Edit
        </button>
        <ExportButton clipIds={[clip.clip_id]} label="Export" up onThumbnail={videoId ? onThumbnail : undefined} />
        <button type="button" onClick={onThumbnail} disabled={!videoId}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-40">
          <ImageDown className="h-4 w-4" /> Thumbnail
        </button>
        <ExportState clip={clip} />
        <span className="ml-auto text-xs text-text-dim">
          {exported ? 'Exported' : `${fmt(clip.start_time)} to ${fmt(clip.end_time)} in the video`}
        </span>
      </footer>
    </article>
  );
}

export function ClipsPanel({ onRefine, onSetup }: { onRefine?: () => void; onSetup?: () => void }) {
  const clips = useClipStore((s) => s.clips);
  const project = useProjectStore((s) => s.currentProject);
  const videoId = project?.video_file?.path;
  const exp = useStyleStore((s) => s.styles.export);
  const styles = useStyleStore((s) => s.styles);
  const isProcessing = useProcessingStore((s) => s.isProcessing);
  const cancelRendering = useProcessingStore((s) => s.cancelRendering);
  const hydrateOutputs = useProcessingStore((s) => s.hydrateOutputs);
  const outputBlobs = useProcessingStore((s) => s.outputBlobs);
  const extraOutputs = useProcessingStore((s) => s.extraOutputs);
  const [sort, setSort] = useState<Sort>('score');
  const [q, setQ] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  /** The thumbnail studio: open on one clip, or on the first of the list. */
  const [thumbFor, setThumbFor] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [zipping, setZipping] = useState(false);
  const [kit, setKit] = useState<string | null>(null);

  const byScore = useMemo(() => [...clips].sort((a, b) => (b.score || 0) - (a.score || 0)), [clips]);
  const rankOf = useMemo(() => new Map(byScore.map((c, i) => [c.clip_id, i + 1])), [byScore]);
  const shown = useMemo(() => {
    const list = sort === 'score' ? byScore : sort === 'time' ? [...clips].sort((a, b) => a.start_time - b.start_time) : [...clips].sort((a, b) => a.duration - b.duration);
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((c) => `${titleOf(c)} ${c.description ?? ''} ${transcriptOf(c)}`.toLowerCase().includes(needle)) : list;
  }, [byScore, clips, sort, q]);
  const active = clips.find((c) => c.clip_id === activeId) ?? shown[0] ?? null;
  const shape = SHAPES[exp.format ?? 'match_source'] ?? SHAPES.match_source;

  useEffect(() => { void hydrateOutputs(); }, [project?.project_id, clips.length, hydrateOutputs]);
  useEffect(() => {
    let alive = true;
    void appliedTemplateInfo().then((i) => { if (alive) setKit(i ? i.name : null); }).catch(() => {});
    return () => { alive = false; };
  }, [styles]);

  // Check the layout of the clip being previewed when the face model is already here,
  // so the preview shows the adjusted layout straight away.
  useEffect(() => {
    if (!active || !videoId || !needsLayoutCheck(active, exp)) return;
    let alive = true;
    void isDownloaded(FACE_MODEL).then((ready) => { if (alive && ready) void runLayoutCheck(active.clip_id); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.clip_id, videoId, exp.auto_layouts, exp.auto_split_faces, exp.auto_split_people, exp.auto_split_screen_share]);

  const toggle = (id: string) => setChecked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allChecked = clips.length > 0 && checked.size === clips.length;
  const targetIds = checked.size ? byScore.filter((c) => checked.has(c.clip_id)).map((c) => c.clip_id) : byScore.map((c) => c.clip_id);
  const readyCount = byScore.filter((c) => !!outputBlobs[c.clip_id]).length;
  const focusClip = (id: string) => {
    setActiveId(id);
    document.getElementById(`clip-card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const downloadAllZip = async () => {
    if (zipping) return;
    setZipping(true);
    try {
      const { createZip } = await import('@/services/zip');
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      const done: ClipData[] = [];
      for (const c of byScore) {
        if (checked.size && !checked.has(c.clip_id)) continue;
        const b = outputBlobs[c.clip_id];
        if (!b) continue;
        done.push(c);
        entries.push({ name: getClipFilename(c, c.index), data: new Uint8Array(await b.arrayBuffer()) });
        for (const x of extraOutputs[c.clip_id] ?? []) entries.push({ name: x.filename, data: new Uint8Array(await x.blob.arrayBuffer()) });
      }
      const bundle = await import('@/lib/exportBundle');
      const choices = bundle.bundleChoices(exp);
      if (done.length && bundle.bundlesExtras(choices)) {
        entries.push(...await bundle.extraEntries(done, { choices, exp, videoId, projectName: project?.name, folders: true }));
      }
      if (entries.length) {
        const slug = (project?.name || 'openclip').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40) || 'clips';
        downloadBlob(createZip(entries), `${slug}_clips.zip`);
      }
    } finally {
      setZipping(false);
    }
  };

  const video = project?.video_file;
  const range = project?.clip_range;
  const meta = [
    range ? `${fmt(range.start)} to ${fmt(range.end)}` : video?.duration ? `Whole video, ${fmt(video.duration)}` : null,
    kit ? `Brand kit: ${kit}` : null,
    `${shape.label}, ${shape.w}×${shape.h}`,
    `${clips.length} ${clips.length === 1 ? 'clip' : 'clips'}`,
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      {/* The source video and what these clips are. */}
      <header className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-[300px] items-center gap-4">
        <div className="relative aspect-video w-[96px] shrink-0 overflow-hidden rounded-lg bg-input sm:w-[128px]">
          {videoId && <ClipThumbnail fileId={videoId} timeSec={Math.min(30, (video?.duration ?? 10) * 0.2)} className="h-full w-full rounded-none border-0" />}
          {video?.duration ? <span className="absolute bottom-1 right-1.5 text-[11px] font-medium tabular-nums text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">{fmt(video.duration)}</span> : null}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-[20px] font-bold tracking-[-0.015em] text-text sm:text-[22px]" title={project?.name}>{project?.name}</h1>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {meta.map((m) => <li key={m} className="rounded-md bg-white/[0.05] px-2 py-1 text-xs text-text-muted">{m}</li>)}
          </ul>
        </div>
        </div>
        {onSetup && (
          <button type="button" onClick={onSetup} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text-muted ring-1 ring-white/[0.12] hover:bg-white/[0.05] hover:text-text">
            <Settings2 className="h-4 w-4" /> Video and setup
          </button>
        )}
      </header>

      {/* What you can do with them. Stays at the top while the cards scroll. */}
      <div className="sticky top-0 z-20 -mx-3 mt-5 flex flex-wrap items-center gap-2 border-b border-white/[0.07] bg-surface px-3 py-3 sm:-mx-6 sm:px-6">
        <label className="flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-[13px] text-text-muted hover:bg-white/[0.04]">
          <Checkbox checked={allChecked} onChange={() => setChecked(allChecked ? new Set() : new Set(clips.map((c) => c.clip_id)))} label="Select all clips" />
          {checked.size ? `${checked.size} selected` : `Select all (${clips.length})`}
        </label>
        <ExportButton clipIds={targetIds} primary label={checked.size ? `Export ${checked.size}` : `Export all ${clips.length}`} />
        <BundleChecks className="order-last w-full sm:order-none sm:w-auto" />
        {readyCount >= 2 && !isProcessing && (
          <button type="button" disabled={zipping} onClick={() => void downloadAllZip()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-success/15 px-3 text-[13px] font-semibold text-success hover:bg-success/25 disabled:opacity-50">
            {zipping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />} Download {checked.size ? 'selected' : 'all'} (.zip)
          </button>
        )}
        <button type="button" onClick={() => setThumbFor(checked.size ? [...checked][0] : (byScore[0]?.clip_id ?? null))} disabled={!videoId || !clips.length}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-40">
          <ImageDown className="h-4 w-4" /> Thumbnails
        </button>
        {isProcessing && (
          <button type="button" onClick={cancelRendering} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-error/15 px-3 text-[13px] font-semibold text-error hover:bg-error/25">
            <Square className="h-3.5 w-3.5 fill-current" /> Stop export
          </button>
        )}
        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto">
          <label className="flex h-9 w-full items-center gap-2 rounded-lg bg-input px-3 sm:w-[200px] ring-1 ring-white/[0.08] focus-within:ring-white/25">
            <Search className="h-4 w-4 text-text-dim" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clips" aria-label="Search clips"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text caret-accent outline-none placeholder:text-text-dim" />
          </label>
          <label className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] text-text-muted">
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort clips"
              className="h-9 rounded-lg bg-transparent pr-1 font-medium text-text outline-none">
              <option value="score">Best score</option>
              <option value="time">Order in the video</option>
              <option value="short">Shortest first</option>
            </select>
          </label>
          {onRefine && (
            <button type="button" onClick={onRefine} className="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">
              Find different clips
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-[236px_minmax(0,1fr)]">
        {/* Every clip at a glance; click one to jump to it. */}
        <nav aria-label="Clips" className="hidden lg:block">
          <div className="sticky top-[76px] max-h-[calc(100vh-120px)] overflow-y-auto rounded-2xl border border-white/[0.07] p-2">
            <p className="px-2.5 pb-1.5 pt-1 text-xs text-text-dim">{shown.length} {shown.length === 1 ? 'clip' : 'clips'}</p>
            <ol className="flex flex-col gap-0.5">
              {shown.map((c) => {
                const on = c.clip_id === active?.clip_id;
                return (
                  <li key={c.clip_id}>
                    <button type="button" onClick={() => focusClip(c.clip_id)} aria-current={on ? 'true' : undefined}
                      className={cn('flex w-full gap-2.5 rounded-lg px-2.5 py-2 text-left', on ? 'bg-white/[0.07]' : 'hover:bg-white/[0.04]')}>
                      <span className="w-5 shrink-0 pt-px text-xs tabular-nums text-text-dim">{rankOf.get(c.clip_id)}</span>
                      <span className="min-w-0 flex-1">
                        <span className={cn('line-clamp-2 text-[13px] font-medium leading-[18px]', on ? 'text-text' : 'text-text-muted')}>{titleOf(c)}</span>
                        <span className="mt-1 flex gap-3 text-xs tabular-nums">
                          <span className="text-text-dim">{fmt(c.duration)}</span>
                          <span className={cn('font-semibold', scoreTone(c.score || 0))}>{c.score || '–'}</span>
                          {outputBlobs[c.clip_id] && <span className="text-success">Exported</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </nav>

        <div className="flex min-w-0 flex-col gap-4">
          {shown.map((c) => (
            <ClipCard key={c.clip_id} clip={c} rank={rankOf.get(c.clip_id) ?? c.index} total={clips.length} videoId={videoId} shape={shape}
              active={c.clip_id === active?.clip_id} onActivate={() => setActiveId(c.clip_id)}
              checked={checked.has(c.clip_id)} onCheck={() => toggle(c.clip_id)} autoHookOn={!!exp.auto_hook} clips={byScore}
              onThumbnail={() => setThumbFor(c.clip_id)} />
          ))}
          {thumbFor && videoId && (
            <ThumbnailStudio open onClose={() => setThumbFor(null)} videoId={videoId}
              clips={checked.size && checked.has(thumbFor) ? byScore.filter((c) => checked.has(c.clip_id)) : byScore} focusClipId={thumbFor} />
          )}
          {!shown.length && (
            <p className="rounded-2xl border border-dashed border-white/[0.1] py-12 text-center text-sm text-text-muted">
              No clip matches “{q}”. <button type="button" onClick={() => setQ('')} className="text-text underline underline-offset-2">Clear the search</button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
