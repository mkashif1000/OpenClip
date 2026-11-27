import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FolderArchive, Loader2, X, Crosshair } from 'lucide-react';
import type { ClipData } from '@/types';
import { useClipStore } from '@/stores/clipStore';
import { Select } from '@/components/ui/Select';
import { FONT_OPTIONS } from '@viral-clipper/shared/rendering/fonts';
import {
  DEFAULT_THUMB_STYLE, THUMB_PRESETS, drawThumbnail, frameImage, renderThumbnail, saveThumbStyle, savedThumbStyle, thumbTime,
  type ThumbnailStyle,
} from '@/services/thumbnailStyle';
import { downloadBlob, getClipFilename } from '@/services/renderService';
import { cn } from '@/lib/cn';

/** One live thumbnail, redrawn when the style changes (small, for the grid). */
function ThumbCard({ videoId, clip, style, long, selected, onClick, onPan }: { videoId: string; clip: ClipData; style: ThumbnailStyle; long: number; selected?: boolean; onClick?: () => void;
  /** Drag the picture to frame it (big preview only). */
  onPan?: (x: number, y: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const frame = useRef<{ at: number; img: ImageBitmap } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(async () => {
      try {
        const at = thumbTime(clip, style);
        if (!frame.current || Math.abs(frame.current.at - at) > 0.4) {
          frame.current?.img.close();
          frame.current = { at, img: await frameImage(videoId, at) };
        }
        if (live && ref.current && frame.current) await drawThumbnail(ref.current, frame.current.img, clip, style, long);
      } catch { if (live) setFailed(true); }
    }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [videoId, clip, style, long]);
  useEffect(() => () => frame.current?.img.close(), []);
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} title={clip.edits?.customTitle ?? clip.title}
      className={cn('overflow-hidden rounded-lg bg-black/40 ring-1', selected ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/30')}>
      {failed ? <span className="block p-3 text-xs text-text-dim">Couldn’t read this frame</span> : <canvas ref={ref} className={cn('block h-auto w-full', onPan && 'cursor-grab active:cursor-grabbing')} style={onPan ? { touchAction: 'none' } : undefined}
        onPointerDown={onPan ? (e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x0 = e.clientX, y0 = e.clientY;
          const fx0 = style.focus_x ?? clip.edits?.autoFocus?.x ?? 0.5, fy0 = style.focus_y ?? clip.edits?.autoFocus?.y ?? 0.5;
          // Moving the picture right shows more of its left side: the kept point moves the other way.
          const k = 1 / Math.max(1, style.zoom);
          const move = (ev: PointerEvent) => onPan(Math.min(1, Math.max(0, fx0 - ((ev.clientX - x0) / rect.width) * k)), Math.min(1, Math.max(0, fy0 - ((ev.clientY - y0) / rect.height) * k)));
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
        } : undefined} />}
    </button>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="flex items-center justify-between gap-3 text-xs text-text-muted"><span className="shrink-0">{label}</span>{children}</label>
);
const Seg = <T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) => (
  <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
    {options.map(([v, l]) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
        className={cn('rounded-md px-2 py-1 text-xs', value === v ? 'bg-white text-black' : 'bg-white/5 text-text-muted hover:text-text')}>{l}</button>
    ))}
  </div>
);

/**
 * Thumbnail studio: one style for every clip. Pick a look once; each clip's
 * thumbnail uses its own frame and title. Download one or all (.zip).
 */
export function ThumbnailStudio({ open, onClose, videoId, clips, focusClipId, playheadSec }: {
  open: boolean; onClose: () => void; videoId: string; clips: ClipData[]; focusClipId?: string | null; playheadSec?: number;
}) {
  const [style, setStyleState] = useState<ThumbnailStyle>(savedThumbStyle);
  const [sel, setSel] = useState<string | null>(focusClipId ?? clips[0]?.clip_id ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const updateClipEdits = useClipStore((s) => s.updateClipEdits);
  const setStyle = (p: Partial<ThumbnailStyle>) => setStyleState((s) => { const n = { ...s, ...p }; saveThumbStyle(n); return n; });
  useEffect(() => { if (open && focusClipId) setSel(focusClipId); }, [open, focusClipId]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  const clip = clips.find((c) => c.clip_id === sel) ?? clips[0];
  const name = (c: ClipData) => getClipFilename(c, c.index).replace(/\.mp4$/i, '_thumbnail.jpg');

  const downloadOne = async () => {
    if (!clip) return;
    setBusy('one');
    try { downloadBlob(await renderThumbnail(videoId, clip, style), name(clip)); } finally { setBusy(null); }
  };
  const downloadAll = async () => {
    setBusy('all');
    try {
      const { createZip } = await import('@/services/zip');
      const entries = [];
      for (let i = 0; i < clips.length; i++) {
        setBusy(`Making ${i + 1} of ${clips.length}…`);
        entries.push({ name: name(clips[i]), data: new Uint8Array(await (await renderThumbnail(videoId, clips[i], style)).arrayBuffer()) });
      }
      downloadBlob(createZip(entries), 'openclip_thumbnails.zip');
    } finally { setBusy(null); }
  };

  const fonts = FONT_OPTIONS.map((f) => ({ value: f.value, label: f.label }));
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Thumbnails" className="flex h-[min(92dvh,820px)] w-full max-w-[1180px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10">
        <header className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">Thumbnails</h2>
            <p className="text-xs text-text-dim">Design one look; every clip gets a thumbnail in it from its own frame and title. Your look is remembered.</p>
          </div>
          <button type="button" onClick={() => void downloadAll()} disabled={!!busy} className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-50">
            {busy && busy !== 'one' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderArchive className="h-3.5 w-3.5" />} {busy && busy !== 'one' && busy !== 'all' ? busy : `Download all ${clips.length} (.zip)`}
          </button>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
        </header>
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <aside className="w-80 shrink-0 space-y-4 overflow-y-auto border-r border-white/[0.07] p-4 max-md:max-h-[45%] max-md:w-full max-md:border-b max-md:border-r-0">
            <div>
              <p className="mb-1.5 text-xs font-semibold text-text-dim">Looks</p>
              <div className="flex flex-wrap gap-1.5">
                {THUMB_PRESETS.map((p) => (
                  <button key={p.id} type="button" onClick={() => setStyle({ ...DEFAULT_THUMB_STYLE, aspect: style.aspect, frame: style.frame, ...p.style })}
                    className="rounded-full bg-white/5 px-2.5 py-1 text-xs text-text ring-1 ring-white/10 hover:bg-white/10">{p.label}</button>
                ))}
              </div>
            </div>
            <Row label="Shape"><Seg label="Shape" value={style.aspect} onChange={(v) => setStyle({ aspect: v })} options={[['9:16', '9:16'], ['16:9', '16:9'], ['1:1', '1:1'], ['4:5', '4:5']]} /></Row>
            <Row label="Frame"><Seg label="Frame" value={style.frame} onChange={(v) => setStyle({ frame: v })} options={[['hook', 'Start'], ['middle', 'Middle'], ['end', 'End']]} /></Row>
            <Row label="Words"><Seg label="Words" value={style.text} onChange={(v) => setStyle({ text: v })} options={[['title', 'Title'], ['hook', 'Hook'], ['none', 'None']]} /></Row>
            <Row label="Font"><Select ariaLabel="Thumbnail font" value={style.font_name} onChange={(v) => setStyle({ font_name: v })} options={fonts} className="min-w-[150px]" /></Row>
            <Row label="Size"><input type="range" min={0.06} max={0.16} step={0.005} value={style.size} onChange={(e) => setStyle({ size: Number(e.target.value) })} aria-label="Text size" className="w-36 accent-[var(--color-accent)]" /></Row>
            <Row label="Capitals"><input type="checkbox" checked={style.uppercase} onChange={(e) => setStyle({ uppercase: e.target.checked })} className="accent-[var(--color-accent)]" /></Row>
            <Row label="Text colour"><input type="color" value={style.text_color} onChange={(e) => setStyle({ text_color: e.target.value })} aria-label="Text colour" /></Row>
            <Row label="Key words"><input type="color" value={style.accent_color} onChange={(e) => setStyle({ accent_color: e.target.value })} aria-label="Key word colour" /></Row>
            <Row label="Outline"><Seg label="Outline" value={style.outline} onChange={(v) => setStyle({ outline: v })} options={[['none', 'None'], ['thin', 'Thin'], ['thick', 'Thick']]} /></Row>
            <Row label="Box"><Seg label="Box" value={style.box} onChange={(v) => setStyle({ box: v })} options={[['none', 'None'], ['solid', 'Solid'], ['tilted', 'Tilted']]} /></Row>
            {style.box !== 'none' && <Row label="Box colour"><input type="color" value={style.box_color} onChange={(e) => setStyle({ box_color: e.target.value })} aria-label="Box colour" /></Row>}
            <Row label="Place"><Seg label="Text position" value={style.position} onChange={(v) => setStyle({ position: v })} options={[['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]} /></Row>
            <Row label="Picture"><Seg label="Picture overlay" value={style.overlay} onChange={(v) => setStyle({ overlay: v })} options={[['none', 'Plain'], ['shade', 'Shade'], ['dark', 'Dark'], ['vignette', 'Vignette']]} /></Row>
            <Row label="Zoom"><input type="range" min={1} max={2.5} step={0.02} value={style.zoom} onChange={(e) => setStyle({ zoom: Number(e.target.value) })} aria-label="Zoom" className="w-36 accent-[var(--color-accent)]" /></Row>
            <Row label="Framing"><Seg label="Framing" value={style.focus_x == null ? 'face' : 'custom'} onChange={(v) => setStyle(v === 'face' ? { focus_x: undefined, focus_y: undefined } : { focus_x: 0.5, focus_y: 0.4 })} options={[['face', 'On the face'], ['custom', 'Choose']]} /></Row>
            {style.focus_x != null && <>
              <Row label="Left / right"><input type="range" min={0} max={1} step={0.01} value={style.focus_x} onChange={(e) => setStyle({ focus_x: Number(e.target.value) })} aria-label="Framing left or right" className="w-36 accent-[var(--color-accent)]" /></Row>
              <Row label="Up / down"><input type="range" min={0} max={1} step={0.01} value={style.focus_y ?? 0.5} onChange={(e) => setStyle({ focus_y: Number(e.target.value) })} aria-label="Framing up or down" className="w-36 accent-[var(--color-accent)]" /></Row>
              <p className="text-[11px] text-text-dim">Tip: zoom in first, then move the picture. Or drag the preview.</p>
            </>}
            <Row label="Badge"><input value={style.badge} onChange={(e) => setStyle({ badge: e.target.value.slice(0, 16) })} placeholder="e.g. PART 2" aria-label="Badge"
              className="h-8 w-36 rounded-md bg-black/25 px-2 text-xs text-text outline-none ring-1 ring-white/10 focus:ring-accent" /></Row>
          </aside>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {clip && (
              <div className="mb-4 flex flex-wrap items-start gap-4">
                <div className={cn(style.aspect === '16:9' ? 'w-[min(100%,520px)]' : 'w-[min(100%,260px)]')}>
                  <ThumbCard videoId={videoId} clip={clip} style={style} long={960} onPan={(x, y) => setStyle({ focus_x: x, focus_y: y })} />
                </div>
                <div className="min-w-[180px] flex-1 space-y-2">
                  <p className="text-sm font-medium text-text">{clip.edits?.customTitle ?? clip.title}</p>
                  <p className="text-xs text-text-dim">Change the words in Edit → Title. Key words come from the clip’s highlighted words.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void downloadOne()} disabled={!!busy} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50">
                      {busy === 'one' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download this one
                    </button>
                    {playheadSec != null && clip.clip_id === focusClipId && (
                      <button type="button" onClick={() => void updateClipEdits(clip.clip_id, { thumbAt: playheadSec })} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5">
                        <Crosshair className="h-3.5 w-3.5" /> Use the frame at the playhead
                      </button>
                    )}
                    {clip.edits?.thumbAt != null && (
                      <button type="button" onClick={() => void updateClipEdits(clip.clip_id, { thumbAt: undefined })} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Back to the style’s frame</button>
                    )}
                  </div>
                </div>
              </div>
            )}
            <p className="mb-2 text-xs font-semibold text-text-dim">All clips ({clips.length})</p>
            <div className={cn('grid gap-2.5', style.aspect === '16:9' ? 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(110px,1fr))]')}>
              {clips.map((c) => <ThumbCard key={c.clip_id} videoId={videoId} clip={c} style={style} long={360} selected={c.clip_id === clip?.clip_id} onClick={() => setSel(c.clip_id)} />)}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
