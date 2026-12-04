import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FolderArchive, Loader2, X, Crosshair, ImagePlus, Trash2, Bookmark, RotateCcw } from 'lucide-react';
import type { ClipData } from '@/types';
import { useClipStore } from '@/stores/clipStore';
import { useStyleStore } from '@/stores/styleStore';
import { Select } from '@/components/ui/Select';
import { FONT_OPTIONS } from '@viral-clipper/shared/rendering/fonts';
import {
  EXPORT_LONG, SAMPLE_CLIP, SHAPE_USE, THUMB_PRESETS, activeThumbStyle, drawThumbnail, frameImage, insetImage, insetTime, pictureToDataUrl, presetStyle,
  removeThumbLook, renderThumbnail, sampleFrame, saveThumbLook, saveThumbStyle, savedThumbLooks, thumbSize, thumbText, thumbTime,
  type SavedThumbLook, type ThumbnailStyle,
} from '@/services/thumbnailStyle';
import { downloadBlob, getClipFilename } from '@/services/renderService';
import { cn } from '@/lib/cn';

type Frame = { at: number; img: ImageBitmap };

/** One live thumbnail, redrawn when the style changes. Without a video it uses a stand-in picture. */
export function ThumbCanvas({ videoId, clip, style, long, onPan, className }: { videoId?: string; clip: ClipData; style: ThumbnailStyle; long: number;
  /** Drag the picture to frame it (big preview only). */
  onPan?: (x: number, y: number) => void; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const frame = useRef<Frame | null>(null);
  const inset = useRef<Frame | null>(null);
  const insetSrc = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(async () => {
      try {
        const grab = async (sec: number) => (videoId ? frameImage(videoId, sec) : createImageBitmap(sampleFrame()));
        const at = thumbTime(clip, style);
        if (!frame.current || Math.abs(frame.current.at - at) > 0.4) {
          frame.current?.img.close();
          frame.current = { at, img: await grab(at) };
        }
        if (style.layout === 'panel' && clip.edits?.thumbInsetImage) {
          // Your own picture (reloaded when it changes); at = -1 marks it as not a clip frame.
          if (!inset.current || insetSrc.current !== clip.edits.thumbInsetImage) {
            const own = await insetImage(clip);
            if (own) { inset.current?.img.close(); inset.current = { at: -1, img: own }; insetSrc.current = clip.edits.thumbInsetImage; }
          }
        } else if (style.layout === 'panel') {
          const ia = insetTime(clip, style);
          if (!inset.current || inset.current.at < 0 || Math.abs(inset.current.at - ia) > 0.4) {
            insetSrc.current = null;
            inset.current?.img.close();
            inset.current = { at: ia, img: await grab(ia) };
          }
        }
        if (live && ref.current && frame.current) await drawThumbnail(ref.current, frame.current.img, clip, style, long, style.layout === 'panel' ? inset.current?.img : null);
      } catch { if (live) setFailed(true); }
    }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [videoId, clip, style, long]);
  useEffect(() => () => { frame.current?.img.close(); inset.current?.img.close(); }, []);
  if (failed) return <span className="block p-3 text-xs text-text-dim">Couldn’t read this frame</span>;
  return <canvas ref={ref} className={cn('block h-auto w-full', onPan && 'cursor-grab active:cursor-grabbing', className)} style={onPan ? { touchAction: 'none' } : undefined}
    onPointerDown={onPan ? (e) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x0 = e.clientX, y0 = e.clientY;
      const fx0 = style.focus_x ?? clip.edits?.autoFocus?.x ?? 0.5, fy0 = style.focus_y ?? clip.edits?.autoFocus?.y ?? 0.5;
      // Moving the picture right shows more of its left side: the kept point moves the other way.
      const k = 1 / Math.max(1, style.zoom);
      const move = (ev: PointerEvent) => onPan(Math.min(1, Math.max(0, fx0 - ((ev.clientX - x0) / rect.width) * k)), Math.min(1, Math.max(0, fy0 - ((ev.clientY - y0) / rect.height) * k)));
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    } : undefined} />;
}

function ThumbCard({ selected, onClick, title, ...p }: Parameters<typeof ThumbCanvas>[0] & { selected?: boolean; onClick?: () => void; title?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} title={title ?? p.clip.edits?.customTitle ?? p.clip.title}
      className={cn('block w-full overflow-hidden rounded-lg bg-black/40 ring-1', selected ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/30')}>
      <ThumbCanvas {...p} />
    </button>
  );
}

/**
 * The look tiles: the premade looks, then yours (with remove). Picking one
 * keeps the shape, frame, framing and badge you already chose.
 */
export function ThumbLookTiles({ videoId, clip, style, onPick, mine, onRemove, columns = 3 }: {
  videoId?: string; clip: ClipData; style: ThumbnailStyle; onPick: (s: ThumbnailStyle) => void;
  mine: SavedThumbLook[]; onRemove?: (id: string) => void; columns?: 2 | 3 | 4;
}) {
  const keep = (s: ThumbnailStyle): ThumbnailStyle => ({ ...s, aspect: style.aspect, frame: style.frame, focus_x: style.focus_x, focus_y: style.focus_y });
  const grid = cn('grid gap-2', style.aspect === '16:9' ? 'grid-cols-2' : columns === 4 ? 'grid-cols-4' : columns === 2 ? 'grid-cols-2' : 'grid-cols-3');
  const tile = (id: string, label: string, s: ThumbnailStyle, remove?: () => void) => (
    <div key={id} className="relative min-w-0">
      <ThumbCard videoId={videoId} clip={clip} style={s} long={240} selected={style.look_id === id} title={label} onClick={() => onPick(s)} />
      <p className={cn('mt-1 truncate text-center text-[11px]', style.look_id === id ? 'text-text' : 'text-text-muted')}>{label}</p>
      {remove && (
        <button type="button" onClick={remove} aria-label={`Remove the look ${label}`}
          className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-md bg-black/70 text-white/80 hover:text-error">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
  return (
    <div className="space-y-3">
      {mine.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-medium text-text-dim">Your looks</p>
          <div className={grid}>{mine.map((l) => tile(l.id, l.label, keep({ ...l.style, look_id: l.id }), onRemove ? () => onRemove(l.id) : undefined))}</div>
        </div>
      )}
      <div>
        {mine.length > 0 && <p className="mb-1.5 text-[11px] font-medium text-text-dim">Premade</p>}
        <div className={grid}>
          {THUMB_PRESETS.map((p) => tile(p.id, p.label, { ...keep(presetStyle(p.id, { aspect: style.aspect, frame: style.frame })), badge: p.style.badge ?? style.badge }))}
        </div>
      </div>
    </div>
  );
}

/** The thumbnail design in use (the brand kit's, else your last look), and how to change it. */
export function useThumbStyle(): [ThumbnailStyle, (p: Partial<ThumbnailStyle>) => void, (s: ThumbnailStyle) => void] {
  const kitThumb = useStyleStore((s) => s.styles.export.thumbnail);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const [rev, setRev] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const style = useMemo(() => activeThumbStyle({ thumbnail: kitThumb }), [kitThumb, rev]);
  const setWhole = (n: ThumbnailStyle) => { saveThumbStyle(n); setExportSettings({ thumbnail: n }); setRev((r) => r + 1); };
  const set = (p: Partial<ThumbnailStyle>) => setWhole({ ...style, ...p });
  return [style, set, setWhole];
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <label className="flex items-center justify-between gap-3 text-xs text-text-muted"><span className="shrink-0">{label}</span>{children}</label>
);
const Seg = <T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) => (
  <div role="radiogroup" aria-label={label} className="flex flex-wrap justify-end gap-1">
    {options.map(([v, l]) => (
      <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
        className={cn('rounded-md px-2 py-1 text-xs', value === v ? 'bg-white text-black' : 'bg-white/5 text-text-muted hover:text-text')}>{l}</button>
    ))}
  </div>
);
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-3 border-t border-white/[0.06] pt-4 first:border-t-0 first:pt-0">
    <h3 className="text-xs font-semibold text-text-dim">{title}</h3>
    {children}
  </section>
);
const Color = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
  <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="h-7 w-10 cursor-pointer rounded bg-transparent" />
);

/** Every setting of the design (shared by the studio and nothing else; kept apart for reading). */
function DesignSettings({ style, set }: { style: ThumbnailStyle; set: (p: Partial<ThumbnailStyle>) => void }) {
  const fonts = FONT_OPTIONS.map((f) => ({ value: f.value, label: f.label }));
  const textCase = style.text_case ?? (style.uppercase ? 'upper' : 'original');
  const panel = style.layout === 'panel';
  const out = thumbSize(style.aspect, EXPORT_LONG[style.aspect]);
  return (
    <div className="space-y-4">
      <Group title="Layout">
        <Row label="Shape"><Seg label="Shape" value={style.aspect} onChange={(v) => set({ aspect: v })} options={[['9:16', '9:16'], ['16:9', '16:9'], ['1:1', '1:1'], ['4:5', '4:5']]} /></Row>
        <p className="-mt-1 text-right text-[11px] text-text-dim">{SHAPE_USE[style.aspect]}: {out.w}×{out.h}</p>
        <Row label="Layout"><Seg label="Layout" value={style.layout ?? 'full'} onChange={(v) => set({ layout: v })} options={[['full', 'Full picture'], ['panel', 'Headline + picture box']]} /></Row>
        <Row label="Frame"><Seg label="Frame" value={style.frame} onChange={(v) => set({ frame: v })} options={[['hook', 'Start'], ['middle', 'Middle'], ['end', 'End']]} /></Row>
        {panel && <>
          <Row label="Picture box shows"><Seg label="Picture box shows" value={style.inset_at ?? 'middle'} onChange={(v) => set({ inset_at: v })} options={[['middle', 'Middle'], ['end', 'Near the end']]} /></Row>
          <p className="-mt-1 text-[11px] text-text-dim">A frame from the clip, unless the clip has its own picture (upload it under the preview).</p>
          <Row label="Box border"><Color label="Picture box border colour" value={style.inset_color ?? '#FFD400'} onChange={(v) => set({ inset_color: v })} /></Row>
        </>}
        {!panel && <Row label="Place"><Seg label="Text position" value={style.position} onChange={(v) => set({ position: v })} options={[['top', 'Top'], ['middle', 'Middle'], ['lower', 'Lower'], ['bottom', 'Bottom']]} /></Row>}
      </Group>

      <Group title="Words">
        <Row label="Words"><Seg label="Words" value={style.text} onChange={(v) => set({ text: v })} options={[['title', 'Title'], ['hook', 'Hook'], ['none', 'None']]} /></Row>
        <Row label="Font"><Select ariaLabel="Thumbnail font" value={style.font_name} onChange={(v) => set({ font_name: v })} options={fonts} className="min-w-[150px]" /></Row>
        <Row label="Size"><input type="range" min={0.06} max={0.16} step={0.005} value={style.size} onChange={(e) => set({ size: Number(e.target.value) })} aria-label="Text size" className="w-36 accent-[var(--color-accent)]" /></Row>
        <Row label="Case"><Seg label="Letter case" value={textCase} onChange={(v) => set({ text_case: v, uppercase: v === 'upper' })} options={[['upper', 'AA'], ['title', 'Aa Aa'], ['original', 'As written']]} /></Row>
        <Row label="Stack to full width"><input type="checkbox" checked={!!style.fit_lines} onChange={(e) => set({ fit_lines: e.target.checked })} aria-label="Size each line to fill the width" className="accent-[var(--color-accent)]" /></Row>
        <Row label="Text colour"><Color label="Text colour" value={style.text_color} onChange={(v) => set({ text_color: v })} /></Row>
        <Row label="Outline"><Seg label="Outline" value={style.outline} onChange={(v) => set({ outline: v })} options={[['none', 'None'], ['thin', 'Thin'], ['thick', 'Thick']]} /></Row>
        {style.outline === 'none' && style.box === 'none' && (
          <Row label="Shadow"><Seg label="Shadow" value={style.shadow ?? 'soft'} onChange={(v) => set({ shadow: v })} options={[['none', 'None'], ['soft', 'Soft'], ['drop', 'Drop'], ['glow', 'Glow']]} /></Row>
        )}
        <Row label="Line box"><Seg label="Box behind each line" value={style.box} onChange={(v) => set({ box: v })} options={[['none', 'None'], ['solid', 'Solid'], ['tilted', 'Tilted']]} /></Row>
        {style.box !== 'none' && <Row label="Line box colour"><Color label="Line box colour" value={style.box_color} onChange={(v) => set({ box_color: v })} /></Row>}
      </Group>

      <Group title="Stand-out words">
        <Row label="Which"><Seg label="Which words stand out" value={style.accent_words ?? 'keywords'} onChange={(v) => set({ accent_words: v })} options={[['keywords', 'Key words'], ['last_line', 'Last line']]} /></Row>
        <Row label="Shown as"><Seg label="Stand-out words shown as" value={style.accent_style ?? 'color'} onChange={(v) => set({ accent_style: v })} options={[['color', 'Colour'], ['box', 'Box']]} /></Row>
        <Row label={style.accent_style === 'box' ? 'Box colour' : 'Colour'}><Color label="Stand-out colour" value={style.accent_color} onChange={(v) => set({ accent_color: v })} /></Row>
        {style.accent_style === 'box' && <Row label="Text on the box"><Color label="Text colour on the stand-out box" value={style.accent_text ?? style.text_color} onChange={(v) => set({ accent_text: v })} /></Row>}
      </Group>

      <Group title="Picture">
        <Row label="Colour"><Seg label="Picture colour" value={style.grade ?? 'none'} onChange={(v) => set({ grade: v })} options={[['none', 'Natural'], ['moody', 'Moody'], ['warm', 'Warm'], ['bw', 'B&W'], ['vivid', 'Vivid']]} /></Row>
        <Row label="Darken"><Seg label="Picture overlay" value={style.overlay} onChange={(v) => set({ overlay: v })} options={[['none', 'Plain'], ['shade', 'Shade'], ['fade', 'Fade'], ['dark', 'Dark'], ['vignette', 'Vignette']]} /></Row>
        <Row label="Zoom"><input type="range" min={1} max={2.5} step={0.02} value={style.zoom} onChange={(e) => set({ zoom: Number(e.target.value) })} aria-label="Zoom" className="w-36 accent-[var(--color-accent)]" /></Row>
        <Row label="Framing"><Seg label="Framing" value={style.focus_x == null ? 'face' : 'custom'} onChange={(v) => set(v === 'face' ? { focus_x: undefined, focus_y: undefined } : { focus_x: 0.5, focus_y: 0.4 })} options={[['face', 'On the face'], ['custom', 'Choose']]} /></Row>
        {style.focus_x != null && <>
          <Row label="Left / right"><input type="range" min={0} max={1} step={0.01} value={style.focus_x} onChange={(e) => set({ focus_x: Number(e.target.value) })} aria-label="Framing left or right" className="w-36 accent-[var(--color-accent)]" /></Row>
          <Row label="Up / down"><input type="range" min={0} max={1} step={0.01} value={style.focus_y ?? 0.5} onChange={(e) => set({ focus_y: Number(e.target.value) })} aria-label="Framing up or down" className="w-36 accent-[var(--color-accent)]" /></Row>
          <p className="text-[11px] text-text-dim">Tip: zoom in first, then move the picture. Or drag the preview.</p>
        </>}
        <Row label="Badge"><input value={style.badge} onChange={(e) => set({ badge: e.target.value.slice(0, 16) })} placeholder="e.g. PART 2" aria-label="Badge"
          className="h-8 w-36 rounded-md bg-black/25 px-2 text-xs text-text outline-none ring-1 ring-white/10 focus:ring-accent" /></Row>
      </Group>
    </div>
  );
}

/**
 * Thumbnail studio: one design for every clip (the brand kit's). Looks on the
 * left, the clip's thumbnail and its words in the middle, every setting on the
 * right. Without a video (the brand kit) it designs on a stand-in picture.
 */
export function ThumbnailStudio({ open, onClose, videoId, clips, focusClipId, playheadSec }: {
  open: boolean; onClose: () => void; videoId?: string; clips: ClipData[]; focusClipId?: string | null; playheadSec?: number;
}) {
  const [style, setStyle, setWhole] = useThumbStyle();
  const [sel, setSel] = useState<string | null>(focusClipId ?? clips[0]?.clip_id ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mine, setMine] = useState<SavedThumbLook[]>(savedThumbLooks);
  const [naming, setNaming] = useState<string | null>(null);
  const [sampleText, setSampleText] = useState('');
  const updateClipEdits = useClipStore((s) => s.updateClipEdits);
  const auto = useStyleStore((s) => !!s.styles.export.thumbnail_auto);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  useEffect(() => { if (open && focusClipId) setSel(focusClipId); }, [open, focusClipId]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  const sampleMode = !videoId || !clips.length;
  const sampleClip = useMemo(() => ({ ...SAMPLE_CLIP, edits: { ...SAMPLE_CLIP.edits, thumbText: sampleText || undefined } }) as ClipData, [sampleText]);
  if (!open) return null;
  const clip = sampleMode ? sampleClip : (clips.find((c) => c.clip_id === sel) ?? clips[0]);
  const name = (c: ClipData) => getClipFilename(c, c.index).replace(/\.mp4$/i, '_thumbnail.jpg');
  const panel = style.layout === 'panel';
  const playheadHere = !sampleMode && playheadSec != null && clip.clip_id === focusClipId;
  const out = thumbSize(style.aspect, EXPORT_LONG[style.aspect]);
  const ownWords = sampleMode ? sampleText : (clip.edits?.thumbText ?? '');
  const setWords = (v: string) => (sampleMode ? setSampleText(v) : void updateClipEdits(clip.clip_id, { thumbText: v.trim() ? v : undefined }));

  const pickPicture = (file: File | undefined) => {
    if (!file || sampleMode) return;
    void pictureToDataUrl(file).then((url) => updateClipEdits(clip.clip_id, { thumbInsetImage: url })).catch(() => {});
  };
  const downloadOne = async () => {
    if (sampleMode || !videoId) return;
    setBusy('one');
    try { downloadBlob(await renderThumbnail(videoId, clip, style), name(clip)); } finally { setBusy(null); }
  };
  const downloadAll = async () => {
    if (!videoId) return;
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
  const saveLook = () => {
    const label = (naming ?? '').trim();
    if (!label) return;
    const next = saveThumbLook(label, style);
    setMine(next);
    setWhole({ ...style, look_id: next[next.length - 1].id });
    setNaming(null);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Thumbnails" className="flex h-[min(94dvh,900px)] w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10">
        <header className="flex flex-wrap items-center gap-3 border-b border-white/[0.07] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">Thumbnails</h2>
            <p className="text-xs text-text-dim">{sampleMode
              ? 'Design the thumbnail for this brand kit. Clips made with it get it, from their own frame and title.'
              : 'One design for every clip, from its own frame and title. It’s saved in the brand kit.'}</p>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-text-muted">
            <input type="checkbox" checked={auto} onChange={(e) => setExportSettings({ thumbnail_auto: e.target.checked || undefined })} className="accent-[var(--color-accent)]" />
            Add thumbnails to clip downloads
          </label>
          {!sampleMode && (
            <button type="button" onClick={() => void downloadAll()} disabled={!!busy} className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-50">
              {busy && busy !== 'one' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderArchive className="h-3.5 w-3.5" />} {busy && busy !== 'one' && busy !== 'all' ? busy : `Download all ${clips.length} (.zip)`}
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
        </header>
        <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
          {/* Looks */}
          <aside aria-label="Looks" className="shrink-0 space-y-3 border-white/[0.07] p-4 lg:w-[300px] lg:overflow-y-auto lg:border-r max-lg:border-b">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-text-dim">Looks</p>
              <button type="button" onClick={() => setNaming(naming == null ? '' : null)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-text-muted ring-1 ring-white/10 hover:text-text">
                <Bookmark className="h-3.5 w-3.5" /> Save as my look
              </button>
            </div>
            {naming != null && (
              <form onSubmit={(e) => { e.preventDefault(); saveLook(); }} className="flex gap-2">
                <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value.slice(0, 32))} placeholder="Name this look" aria-label="Look name"
                  className="h-8 min-w-0 flex-1 rounded-lg bg-black/25 px-2.5 text-xs text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
                <button disabled={!naming.trim()} className="rounded-lg bg-accent px-3 text-xs font-semibold text-[#1a1408] disabled:opacity-40">Save</button>
              </form>
            )}
            <ThumbLookTiles videoId={sampleMode ? undefined : videoId} clip={clip} style={style} onPick={setWhole} mine={mine} onRemove={(id) => setMine(removeThumbLook(id))} />
          </aside>

          {/* The clip */}
          <div className="min-w-0 flex-1 p-4 lg:overflow-y-auto">
            <div className="flex flex-wrap items-start gap-4">
              <div className={cn('overflow-hidden rounded-lg ring-1 ring-white/10', style.aspect === '16:9' ? 'w-[min(100%,520px)]' : 'w-[min(100%,300px)]')}>
                <ThumbCanvas videoId={sampleMode ? undefined : videoId} clip={clip} style={style} long={960} onPan={(x, y) => setStyle({ focus_x: x, focus_y: y })} />
              </div>
              <div className="min-w-[200px] flex-1 space-y-3">
                <div>
                  <label htmlFor="thumb-words" className="text-xs font-semibold text-text-dim">{sampleMode ? 'Sample words' : 'Words on this thumbnail'}</label>
                  <textarea id="thumb-words" value={ownWords} onChange={(e) => setWords(e.target.value)} rows={3}
                    placeholder={thumbText({ ...clip, edits: { ...clip.edits, thumbText: undefined } } as ClipData, { ...style, text_case: 'original', uppercase: false }) || 'Type the words'}
                    className="mt-1 w-full resize-y rounded-lg bg-black/25 px-3 py-2 text-sm text-text outline-none ring-1 ring-white/10 placeholder:text-text-dim focus:ring-accent" />
                  <p className="mt-1 text-[11px] text-text-dim">Empty = the clip’s {style.text === 'hook' ? 'hook' : 'title'}. A new line starts a new line on the thumbnail. 3–6 words read best.</p>
                  {ownWords && (
                    <button type="button" onClick={() => setWords('')} className="mt-1 inline-flex items-center gap-1 text-xs text-text-muted underline underline-offset-2 hover:text-text">
                      <RotateCcw className="h-3 w-3" /> Back to the {style.text === 'hook' ? 'hook' : 'title'}
                    </button>
                  )}
                </div>
                <p className="text-xs text-text-dim">Downloads are {out.w}×{out.h}.{style.aspect === '9:16' ? ' TikTok and Instagram show a 3:4 crop of the middle on your profile grid, so keep the words away from the very top and bottom.' : ''}</p>
                {!sampleMode && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => void downloadOne()} disabled={!!busy} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50">
                      {busy === 'one' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download this one
                    </button>
                    {playheadHere && (
                      <button type="button" onClick={() => void updateClipEdits(clip.clip_id, { thumbAt: playheadSec })} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5">
                        <Crosshair className="h-3.5 w-3.5" /> Use the frame at the playhead
                      </button>
                    )}
                    {playheadHere && panel && (
                      <button type="button" onClick={() => void updateClipEdits(clip.clip_id, { thumbInsetAt: playheadSec })} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5">
                        <Crosshair className="h-3.5 w-3.5" /> Put the playhead frame in the picture box
                      </button>
                    )}
                    {panel && (
                      <label className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5 focus-within:ring-accent">
                        <ImagePlus className="h-3.5 w-3.5" /> {clip.edits?.thumbInsetImage ? 'Change the picture in the box' : 'Upload a picture for the box'}
                        <input type="file" accept="image/*" className="sr-only" onChange={(e) => { pickPicture(e.target.files?.[0]); e.target.value = ''; }} />
                      </label>
                    )}
                    {panel && clip.edits?.thumbInsetImage && (
                      <button type="button" onClick={() => void updateClipEdits(clip.clip_id, { thumbInsetImage: undefined })} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text-muted ring-1 ring-white/15 hover:bg-white/5 hover:text-text">
                        <Trash2 className="h-3.5 w-3.5" /> Remove the picture
                      </button>
                    )}
                    {(clip.edits?.thumbAt != null || clip.edits?.thumbInsetAt != null) && (
                      <button type="button" onClick={() => void updateClipEdits(clip.clip_id, { thumbAt: undefined, thumbInsetAt: undefined })} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Back to the style’s frames</button>
                    )}
                  </div>
                )}
              </div>
            </div>
            {!sampleMode && <>
              <p className="mb-2 mt-5 text-xs font-semibold text-text-dim">All clips ({clips.length})</p>
              <div className={cn('grid gap-2.5', style.aspect === '16:9' ? 'grid-cols-[repeat(auto-fill,minmax(200px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(110px,1fr))]')}>
                {clips.map((c) => <ThumbCard key={c.clip_id} videoId={videoId} clip={c} style={style} long={360} selected={c.clip_id === clip.clip_id} onClick={() => setSel(c.clip_id)} />)}
              </div>
            </>}
          </div>

          {/* Settings */}
          <aside aria-label="Thumbnail settings" className="shrink-0 border-white/[0.07] p-4 lg:w-[340px] lg:overflow-y-auto lg:border-l max-lg:border-t">
            <DesignSettings style={style} set={setStyle} />
          </aside>
        </div>
      </div>
    </div>,
    document.body,
  );
}
