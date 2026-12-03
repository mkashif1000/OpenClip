/**
 * The top of the setup page, laid out like the video card people know from
 * other clip tools: the video with its speech language and genre, the part to
 * use (on a strip of frames), the sizes and layouts menu, subtitles; then the
 * big Brand kit button with the kits as small cards, and the clipping card.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Upload, Loader2, Palette, Plus, Ban, Scissors } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { useUIStore } from '@/stores/uiStore';
import { getClipThumbnail } from '@/services/thumbnails';
import { PODCAST_TEMPLATES, type PodcastTemplate } from '@/data/premadeTemplates';
import { TemplateGalleryCard } from '@/components/styles/TemplateGalleryCard';
import { asCard } from '@/components/studio/TemplatesPanel';
import { KitStatus } from '@/components/brandkit/KitPanels';
import { ModelNeeded } from '@/components/models/ModelControls';
import { FACE_MODEL } from '@/services/modelManager';
import { Switch, Pills } from '@/components/ui/choice';
import { ImportFileButton, ImportFeedback, useFileImport, VIDEO_ACCEPT } from '@/components/import/AdvancedImportSource';
import { applyBrandKit } from '@/lib/brandKit';
import { savedTemplates, appliedTemplateInfo } from '@/lib/applyTemplate';
import { AUTO_LAYOUT_OPTIONS, autoLayoutChoices, autoLayoutPatch } from '@/lib/autoLayouts';
import { GENRES, useClipFindPrefs } from '@/lib/clipFindPrefs';
import { ClipChoices } from '@/components/import/ClipChoices';
import { goTo } from '@/lib/navigate';
import { FORMAT_PRESETS, formatAspect, type ExportSettings, type Template } from '@/types';
import { cn } from '@/lib/cn';

const fmt = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
const parseTime = (v: string): number | null => {
  const parts = v.trim().split(':').map((p) => Number(p));
  if (!parts.length || parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
};

export const SPEECH_LANGUAGES = [
  ['auto', 'Auto'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['it', 'Italian'],
  ['nl', 'Dutch'], ['hi', 'Hindi'], ['ur', 'Urdu'], ['ar', 'Arabic'], ['tr', 'Turkish'], ['ru', 'Russian'], ['pl', 'Polish'],
  ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['id', 'Indonesian'],
].map(([value, label]) => ({ value, label }));

// ─── Small pieces ──────────────────────────────────────────────────────

/** Open/close with click-outside and Escape. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  return { open, setOpen, ref };
}

const MENU = 'absolute top-full z-40 mt-1.5 overflow-y-auto rounded-xl border border-white/[0.1] bg-panel-light p-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)]';

/** "Label: Value ⌄" that opens a short list. */
function MenuButton<T extends string>({ label, value, options, onChange, disabled, align = 'left', tone = 'panel' }: {
  label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void;
  disabled?: boolean; align?: 'left' | 'right'; tone?: 'panel' | 'video';
}) {
  const p = usePopover();
  const cur = options.find((o) => o.value === value);
  return (
    <div ref={p.ref} className="relative min-w-0">
      <button type="button" aria-haspopup="listbox" aria-expanded={p.open} disabled={disabled} onClick={() => p.setOpen(!p.open)}
        className={cn('inline-flex h-8 max-w-full items-center gap-1 rounded-md px-1.5 text-[13px] focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50',
          tone === 'video' ? 'text-white/75 hover:text-white' : 'text-text-muted hover:text-text')}>
        <span className="shrink-0">{label}:</span>
        <span className={cn('truncate font-medium', tone === 'video' ? 'text-white' : 'text-text')}>{cur?.label ?? value}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', p.open && 'rotate-180')} aria-hidden />
      </button>
      {p.open && (
        <div role="listbox" aria-label={label} className={cn(MENU, 'max-h-[260px] min-w-[200px]', align === 'right' ? 'right-0' : 'left-0')}>
          {options.map((o) => (
            <button key={o.value} type="button" role="option" aria-selected={o.value === value} onClick={() => { onChange(o.value); p.setOpen(false); }}
              className="flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2 text-left text-[13px] text-text hover:bg-white/[0.06]">
              {o.label}{o.value === value && <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Frames from the video at these times (null until ready). */
function useFrames(fileId: string | undefined, times: number[]): Array<string | null> {
  const key = times.map((t) => Math.round(t)).join(',');
  const [urls, setUrls] = useState<Array<string | null>>(() => times.map(() => null));
  useEffect(() => {
    let alive = true;
    setUrls(times.map(() => null));
    if (!fileId) return;
    times.forEach((t, i) => {
      void getClipThumbnail(fileId, t).then((u) => { if (alive) setUrls((prev) => prev.map((x, j) => (j === i ? u : x))); }).catch(() => {});
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, key]);
  return urls;
}

// ─── The video box ─────────────────────────────────────────────────────

export function VideoBox({ language, onLanguage, disabled, showSrt, transcriptOnly }: {
  language: string; onLanguage: (v: string) => void; disabled?: boolean; showSrt?: boolean;
  /** Before the transcript: only what the transcript needs (language, part of the video, your own SRT). */
  transcriptOnly?: boolean;
}) {
  const file = useProjectStore((s) => s.currentProject?.video_file);
  const genre = useClipFindPrefs((s) => s.genre);
  const setGenre = useClipFindPrefs((s) => s.setGenre);
  const state = useFileImport(VIDEO_ACCEPT, 'video', async () => { /* useFileImport stores it */ });
  const [dragging, setDragging] = useState(false);
  const dur = file?.duration ?? 0;
  const [cover] = useFrames(file?.path, [Math.min(30, dur * 0.2 || 1)]);
  if (!file) return null;

  return (
    <section aria-label="Your video"
      className={cn('grid gap-5 rounded-2xl border bg-panel p-4 sm:p-5 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)] md:gap-6', dragging ? 'border-accent' : 'border-white/[0.08]')}
      onDragOver={(e) => { if (!Array.from(e.dataTransfer.types).includes('Files')) return; e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const f = Array.from(e.dataTransfer.files).slice(0, 1); if (f.length) void state.importFiles(f); }}>
      {/* The video, with how it's spoken and what kind of video it is. */}
      <div className="min-w-0 self-start">
       <div className="relative">
        <div className="relative aspect-video overflow-hidden rounded-xl bg-input">
          {cover && <img src={cover} alt="" className="h-full w-full object-cover" />}
          {dur > 0 && <span className="absolute left-2.5 top-2.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">{fmt(dur)}</span>}
          {dragging && <span className="absolute inset-0 flex items-center justify-center bg-black/65 text-sm font-semibold text-accent">Drop to replace</span>}
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 to-transparent" />
        </div>
        <button type="button" onClick={state.chooseFile} disabled={state.uploading || disabled} title="Replace the video" aria-label="Replace the video"
          className="absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 disabled:opacity-50">
          {state.uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        </button>
        <div className="absolute inset-x-1.5 bottom-1 flex min-w-0 items-center gap-1">
          <MenuButton tone="video" label="Language" value={language} onChange={onLanguage} disabled={disabled} options={SPEECH_LANGUAGES} />
          {!transcriptOnly && <MenuButton tone="video" label="Genre" value={genre} onChange={setGenre} disabled={disabled} options={GENRES.map((g) => ({ value: g.id, label: g.label }))} />}
        </div>
       </div>
        <p className="mt-2 truncate px-0.5 text-xs text-text-dim" title={file.filename}>{file.filename}</p>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <RangeStrip disabled={disabled} />
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
          {!transcriptOnly && <LayoutButton />}
          {showSrt && <ImportFileButton accept=".srt" fileType="srt" label="Upload SRT" variant="ghost" onUploaded={async () => { /* stored by the button */ }} />}
        </div>
      </div>
      <input ref={state.inputRef} type="file" accept={VIDEO_ACCEPT} onChange={state.onInputChange} hidden aria-label="Replace video" />
      {(state.uploading || state.error) && <div className="md:col-span-2"><ImportFeedback state={state} fileType="video" id="setup-replace-feedback" /></div>}
    </section>
  );
}

/** The part of the video to use, on a strip of frames, with start / length / end. */
function RangeStrip({ disabled }: { disabled?: boolean }) {
  const project = useProjectStore((s) => s.currentProject);
  const update = useProjectStore((s) => s.updateCurrentProject);
  const dur = project?.video_file?.duration ?? 0;
  const range = project?.clip_range ?? null;
  const start = range?.start ?? 0, end = range?.end ?? dur;
  const [draft, setDraft] = useState({ a: fmt(start), b: fmt(end) });
  useEffect(() => { setDraft({ a: fmt(start), b: fmt(end) }); }, [start, end]);
  const times = dur ? Array.from({ length: 8 }, (_, i) => (dur * (i + 0.5)) / 8) : [];
  const frames = useFrames(project?.video_file?.path, times);
  if (!dur) return null;

  const save = (s0: number, e0: number) => {
    const s = Math.max(0, Math.min(dur - 5, s0));
    const e = Math.max(s + 5, Math.min(dur, e0));
    void update({ clip_range: s <= 0.5 && e >= dur - 0.5 ? null : { start: s, end: e } });
  };
  const commit = () => {
    const a = parseTime(draft.a), b = parseTime(draft.b);
    if (a == null || b == null) { setDraft({ a: fmt(start), b: fmt(end) }); return; }
    save(a, b);
  };
  const box = 'h-9 w-full min-w-0 rounded-lg bg-input px-2 text-center text-[13px] tabular-nums text-text outline-none ring-1 ring-white/[0.08] focus:ring-accent disabled:opacity-50';
  const l = (start / dur) * 100, r = (end / dur) * 100;

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-text">Part of the video</h3>
        {range
          ? <button type="button" disabled={disabled} onClick={() => void update({ clip_range: null })} className="text-xs font-medium text-text-muted underline decoration-white/20 underline-offset-2 hover:text-text">Use the whole video</button>
          : <span className="text-xs text-text-dim">Drag the ends to use only a part</span>}
      </div>
      <div className="relative h-14">
        <div className="absolute inset-0 grid grid-cols-8 overflow-hidden rounded-lg bg-input">
          {frames.map((u, i) => <div key={i} className="h-full min-w-0 border-r border-black/40 last:border-0">{u && <img src={u} alt="" className="h-full w-full object-cover" />}</div>)}
        </div>
        <div aria-hidden className="absolute inset-y-0 left-0 rounded-l-lg bg-black/70" style={{ width: `${l}%` }} />
        <div aria-hidden className="absolute inset-y-0 right-0 rounded-r-lg bg-black/70" style={{ width: `${100 - r}%` }} />
        <div aria-hidden className="absolute inset-y-0 rounded-lg ring-2 ring-inset ring-accent" style={{ left: `${l}%`, width: `${r - l}%` }}>
          <span className="absolute inset-y-3 left-1 w-1 rounded-full bg-accent" />
          <span className="absolute inset-y-3 right-1 w-1 rounded-full bg-accent" />
        </div>
        <input type="range" aria-label="Start of the part" min={0} max={dur} step={1} value={start} disabled={disabled}
          onChange={(e) => save(Math.min(Number(e.target.value), end - 5), end)}
          className="range-strip pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent" />
        <input type="range" aria-label="End of the part" min={0} max={dur} step={1} value={end} disabled={disabled}
          onChange={(e) => save(start, Math.max(Number(e.target.value), start + 5))}
          className="range-strip pointer-events-none absolute inset-0 h-full w-full appearance-none bg-transparent" />
      </div>
      <div className="grid grid-cols-3 items-center gap-2">
        <input aria-label="Start time" className={box} value={draft.a} disabled={disabled} onChange={(e) => setDraft({ ...draft, a: e.target.value })} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
        <span className="text-center text-[13px] tabular-nums text-text-muted" aria-label="Length of the part">{fmt(end - start)}</span>
        <input aria-label="End time" className={box} value={draft.b} disabled={disabled} onChange={(e) => setDraft({ ...draft, b: e.target.value })} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
      </div>
    </div>
  );
}

// ─── Sizes and layouts ─────────────────────────────────────────────────

const RATIOS: Array<{ id: string; label: string; w: number; h: number; hint: string }> = [
  { id: 'match_source', label: '9:16', w: 9, h: 16, hint: 'TikTok, Reels, Shorts' },
  { id: 'horizontal', label: '16:9', w: 16, h: 9, hint: 'YouTube' },
  { id: 'square', label: '1:1', w: 1, h: 1, hint: 'Feed' },
  { id: 'portrait_4_5', label: '4:5', w: 4, h: 5, hint: 'Instagram feed' },
];
const ratioLabel = (format: string | undefined) => RATIOS.find((r) => r.id === format)?.label ?? '9:16';
const mainFormat = (exp: ExportSettings) => (exp.format === 'vertical_9_16' || exp.format === 'tiktok' || exp.format === 'instagram_reels' ? 'match_source' : exp.format || 'match_source');
type FitCrop = NonNullable<ExportSettings['fit_crop']>;
const isPost = (frame: string | undefined) => frame === 'post-light' || frame === 'post-dark';

/** The video box for the Fit layout: full width, the crop's shape, centred. */
function fitPatch(format: string, crop: FitCrop, srcAspect: number): Partial<ExportSettings> {
  const out = formatAspect(format);
  const boxAspect = crop === '1:1' ? 1 : crop === '4:3' ? 4 / 3 : srcAspect;
  let h = (out / boxAspect) * 100, w = 100;
  if (h > 100) { w = 10000 / h; h = 100; }
  return { box_width: Math.round(w), box_height: Math.round(h * 10) / 10, box_y: Math.round(((100 - h) / 2) * 10) / 10, box_radius: 0 };
}

function LayoutButton() {
  const exp = useStyleStore((s) => s.styles.export);
  const set = useStyleStore((s) => s.setExportSettings);
  const file = useProjectStore((s) => s.currentProject?.video_file);
  const p = usePopover();
  const srcAspect = file?.width && file?.height ? file.width / file.height : 16 / 9;

  const main = mainFormat(exp);
  const auto = autoLayoutChoices(exp);
  const fit = exp.start_layout === 'boxed' && !isPost(exp.frame);
  const fill = !exp.start_layout || exp.start_layout === 'standard';
  const crop: FitCrop = exp.fit_crop ?? 'original';

  const applyFit = (c: FitCrop, format = main) => set({
    start_layout: 'boxed', fit_crop: c, ...fitPatch(format, c, srcAspect),
    ...(!exp.frame || exp.frame === 'none' || isPost(exp.frame) ? { frame: 'blur' } : {}),
  });
  const pickRatio = (id: string) => {
    const pr = FORMAT_PRESETS[id];
    set({ format: id, ...(pr ? { width: pr.width, height: pr.height } : {}), extra_formats: undefined, ...(fit ? fitPatch(id, crop, srcAspect) : {}) });
  };
  const pickCrop = (c: FitCrop) => (fit ? applyFit(c) : set({ fit_crop: c }));
  const toggleAuto = (id: (typeof auto)[number]) => set(autoLayoutPatch(auto.includes(id) ? auto.filter((x) => x !== id) : [...auto, id]));
  const count = 1 + auto.length;
  const shape = RATIOS.find((r) => r.id === main) ?? RATIOS[0];

  return (
    <div ref={p.ref} className="relative">
      <button type="button" aria-haspopup="dialog" aria-expanded={p.open} onClick={() => p.setOpen(!p.open)}
        className="inline-flex h-9 items-center gap-2 rounded-lg px-1 text-[13px] text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-accent">
        Layout
        <span className="inline-flex items-center gap-1.5 font-medium text-text">
          <span aria-hidden className="rounded-[2px] border-[1.5px] border-current" style={{ width: 12 * Math.min(1, shape.w / shape.h), height: 12 * Math.min(1, shape.h / shape.w) }} />
          {ratioLabel(main)}, {count} {count === 1 ? 'layout' : 'layouts'}
        </span>
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', p.open && 'rotate-180')} aria-hidden />
      </button>
      {p.open && (
        <div role="dialog" aria-label="Sizes and layouts"
          className="absolute left-0 top-full z-40 mt-2 w-[min(600px,calc(100vw-40px))] space-y-6 rounded-2xl border border-white/[0.1] bg-panel-light p-5 shadow-[0_24px_60px_rgba(0,0,0,0.55)]">
          <div>
            <h4 className="text-[13px] font-semibold text-text">Ratio</h4>
            <p className="mt-0.5 text-xs text-text-dim">The shape of every clip.</p>
            <div role="radiogroup" aria-label="Ratio" className="mt-3 flex flex-wrap items-end gap-3">
              {RATIOS.map((r) => {
                const on = main === r.id;
                const H = 76, W = Math.round((H * r.w) / r.h);
                return (
                  <button key={r.id} type="button" role="radio" aria-checked={on} title={r.hint} onClick={() => pickRatio(r.id)} className="group flex flex-col items-center gap-1.5 focus-visible:outline-none">
                    <span className={cn('relative rounded-lg transition-colors group-focus-visible:outline-2 group-focus-visible:outline-accent',
                      on ? 'bg-white/[0.14] ring-2 ring-accent' : 'bg-white/[0.07] ring-1 ring-white/[0.1] group-hover:bg-white/[0.1]')}
                      style={{ width: Math.min(W, 112), height: r.w > r.h ? Math.round((Math.min(W, 112) * r.h) / r.w) : H }}>
                      {on && <Tick />}
                    </span>
                    <span className={cn('text-xs font-medium', on ? 'text-text' : 'text-text-muted')}>{r.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <h4 className="text-[13px] font-semibold text-text">Layouts it can use</h4>
            <p className="mt-0.5 text-xs text-text-dim">Fill or Fit is how every clip starts. The others take over by themselves when more people or a screen show up.</p>
            <div className="mt-3 grid grid-cols-4 gap-2.5 sm:grid-cols-7">
              <LayoutTile id="fill" label="Fill" on={fill} onClick={() => set({ start_layout: undefined })} radio />
              <LayoutTile id="fit" label="Fit" on={fit} onClick={() => applyFit(crop)} radio />
              {AUTO_LAYOUT_OPTIONS.map((o) => (
                <LayoutTile key={o.id} id={o.id} label={o.label} hint={o.hint} on={auto.includes(o.id)} onClick={() => toggleAuto(o.id)} />
              ))}
            </div>
            {auto.length > 0 && <ModelNeeded model={FACE_MODEL} className="mt-3" />}
          </div>

          {(
            <div>
              <h4 className="text-[13px] font-semibold text-text">Fit layout: crop ratio</h4>
              <p className="mt-0.5 text-xs text-text-dim">{fit ? 'The shape of the video box. A blurred copy of the video fills the rest.' : 'Used when Fit is on: the shape of the video box.'}</p>
              <div role="radiogroup" aria-label="Fit layout crop" className="mt-3 flex gap-3">
                {(['original', '4:3', '1:1'] as const).map((c) => {
                  const on = crop === c;
                  const band = Math.min(100, (formatAspect(main) / (c === '1:1' ? 1 : c === '4:3' ? 4 / 3 : srcAspect)) * 100);
                  return (
                    <button key={c} type="button" role="radio" aria-checked={on} onClick={() => pickCrop(c)} className="group flex flex-col items-center gap-1.5 focus-visible:outline-none">
                      <span className={cn('relative block w-14 overflow-hidden rounded-lg bg-white/[0.07]', on ? 'ring-2 ring-accent' : 'ring-1 ring-white/[0.1] group-hover:bg-white/[0.1]')} style={{ aspectRatio: String(formatAspect(main)) }}>
                        <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 overflow-hidden bg-white/25" style={{ height: `${band}%` }}>
                          <img src={PIC('wide')} alt="" loading="lazy" className="h-full w-full object-cover" />
                        </span>
                        {on && <Tick />}
                      </span>
                      <span className={cn('text-xs font-medium', on ? 'text-text' : 'text-text-muted')}>{c === 'original' ? 'Original' : c}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Tick() {
  return (
    <span aria-hidden className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[#1a1408] shadow">
      <Check className="h-3 w-3" strokeWidth={3} />
    </span>
  );
}

const PIC = (name: string) => `/layouts/${name}.webp`;

/** A layout, drawn with stills from real podcasts (see public/layouts/CREDITS.md). */
function LayoutTile({ id, label, hint, on, onClick, radio }: {
  id: string; label: string; hint?: string; on: boolean; onClick: () => void; radio?: boolean;
}) {
  const img = (name: string, pos = '50% 30%', contain = false) => (
    <img src={PIC(name)} alt="" loading="lazy" draggable={false} className={cn('h-full w-full', contain ? 'object-contain' : 'object-cover')} style={{ objectPosition: pos }} />
  );
  const pane = (name: string, pos?: string) => <div className="min-h-0 min-w-0 overflow-hidden">{img(name, pos)}</div>;
  let pic: ReactNode;
  switch (id) {
    case 'fill': pic = img('host-a'); break;
    case 'fit': pic = (
      <div className="relative h-full w-full">
        <div className="absolute inset-0 scale-125 opacity-70 blur-[3px]">{img('wide', '50% 50%')}</div>
        <div className="absolute inset-x-0 top-1/2 aspect-video -translate-y-1/2">{img('wide', '50% 50%')}</div>
      </div>
    ); break;
    case 'split-2h': pic = <div className="grid h-full grid-rows-2 gap-px bg-black">{pane('host-a')}{pane('host-b')}</div>; break;
    case 'split-3': pic = <div className="grid h-full grid-rows-2 gap-px bg-black">{pane('host-a')}<div className="grid min-h-0 grid-cols-2 gap-px">{pane('host-b')}{pane('host-c')}</div></div>; break;
    case 'split-4': pic = <div className="grid h-full grid-cols-2 grid-rows-2 gap-px bg-black">{pane('host-a')}{pane('host-b')}{pane('host-c')}{pane('host-d')}</div>; break;
    case 'screen': pic = <div className="grid h-full grid-rows-[45%_1fr] gap-px bg-black"><div className="flex min-h-0 items-center bg-[#0d0f13]">{img('screen', '50% 50%', true)}</div>{pane('host-c')}</div>; break;
    case 'gameplay': pic = <div className="grid h-full grid-rows-[38%_1fr] gap-px bg-black">{pane('host-c')}{pane('game', '50% 50%')}</div>; break;
    default: pic = img('host-a');
  }
  return (
    <button type="button" role={radio ? 'radio' : undefined} aria-checked={radio ? on : undefined} aria-pressed={radio ? undefined : on} title={hint} onClick={onClick}
      className="group flex min-w-0 flex-col items-center gap-1.5 focus-visible:outline-none">
      <span className={cn('relative block aspect-[9/16] w-full overflow-hidden rounded-lg bg-input transition',
        on ? 'ring-2 ring-accent' : 'opacity-75 ring-1 ring-white/[0.1] group-hover:opacity-100', 'group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent')}>
        {pic}
        {on && <Tick />}
      </span>
      <span className={cn('w-full truncate text-center text-[11px] font-medium', on ? 'text-text' : 'text-text-muted')}>{label}</span>
    </button>
  );
}

// ─── Brand kit ─────────────────────────────────────────────────────────

const KIT_GROUPS: Array<{ id: NonNullable<PodcastTemplate['category']>; label: string }> = [
  { id: 'podcast', label: 'Podcast' }, { id: 'creator', label: 'Talking head' }, { id: 'gaming', label: 'Gaming' }, { id: 'any', label: 'Story and more' },
];

/** A big button with the chosen kit; opens every kit as a small card. */
export function BrandKitButton({ disabled }: { disabled?: boolean }) {
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const styles = useStyleStore((s) => s.styles);
  const resetToDefaults = useStyleStore((s) => s.resetToDefaults);
  const [saved, setSaved] = useState<Template[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'yours' | NonNullable<PodcastTemplate['category']>>('all');
  const [busy, setBusy] = useState(false);
  const p = usePopover();
  useEffect(() => {
    const load = () => { void savedTemplates().then(setSaved); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);
  useEffect(() => {
    let alive = true;
    void appliedTemplateInfo().then((i) => { if (alive) setName(i?.name ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [applied, styles]);

  const pick = async (id: string | null) => {
    setBusy(true);
    try { if (id) await applyBrandKit(id, saved); else resetToDefaults(); p.setOpen(false); } finally { setBusy(false); }
  };
  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(84px,92px))] justify-between gap-x-2.5 gap-y-3 sm:justify-start';
  const filters = [{ value: 'all' as const, label: 'All' }, ...(saved.length ? [{ value: 'yours' as const, label: 'Yours' }] : []), ...KIT_GROUPS.map((g) => ({ value: g.id, label: g.label }))];
  const heading = (t: string) => filter === 'all' && <h5 className="mb-2 text-xs font-medium text-text-dim">{t}</h5>;

  return (
    <div className="space-y-2.5">
      <div ref={p.ref} className="relative">
        <button type="button" aria-haspopup="dialog" aria-expanded={p.open} disabled={disabled} onClick={() => p.setOpen(!p.open)}
          className={cn('flex w-full items-center gap-3 rounded-2xl border bg-panel px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60',
            p.open ? 'border-white/25' : 'border-white/[0.08] hover:border-white/20')}>
          <Palette aria-hidden className="h-[18px] w-[18px] shrink-0 text-text-muted" />
          <span className="text-sm font-semibold text-text">Brand kit</span>
          <span className="ml-auto min-w-0 truncate text-[13px] text-text-muted">{busy ? 'Applying…' : name ?? 'No brand kit'}</span>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-muted transition-transform', p.open && 'rotate-180')} aria-hidden />
        </button>
        {p.open && (
          <div role="dialog" aria-label="Brand kits"
            className="absolute inset-x-0 top-full z-40 mt-2 max-h-[min(70vh,640px)] space-y-5 overflow-y-auto rounded-2xl border border-white/[0.1] bg-panel-light p-4 shadow-[0_24px_60px_rgba(0,0,0,0.55)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-text-dim">A kit fills in captions, text, sizes and edits. Change anything after.</p>
              <Pills<typeof filter> label="Show brand kits" value={filter} onChange={(v) => setFilter(v)} options={filters} />
            </div>

            {(filter === 'all' || filter === 'yours') && (
              <section>
                {heading('Yours')}
                <div className={grid}>
                  {filter === 'all' && (
                    <button type="button" onClick={() => void pick(null)} aria-pressed={!applied}
                      className={cn('flex aspect-[9/16] flex-col items-center justify-center gap-2 rounded-xl text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-accent',
                        !applied ? 'text-text ring-2 ring-accent' : 'text-text-muted ring-1 ring-white/[0.12] hover:text-text hover:ring-white/25')}>
                      <Ban className="h-5 w-5" aria-hidden /> No brand kit
                    </button>
                  )}
                  {saved.map((t) => {
                    const id = `saved:${t.template_id}`;
                    return <TemplateGalleryCard key={id} template={asCard(t)} onClick={() => void pick(id)} selected={applied === id} label={`Use ${t.name}`} />;
                  })}
                  <button type="button" onClick={() => { p.setOpen(false); goTo({ tab: 'style' }); }}
                    className="flex aspect-[9/16] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.16] text-xs font-medium text-text-muted transition hover:border-white/30 hover:text-text focus-visible:outline-2 focus-visible:outline-accent">
                    <Plus className="h-5 w-5" aria-hidden /> New brand kit
                  </button>
                </div>
              </section>
            )}

            {KIT_GROUPS.filter((g) => filter === 'all' || filter === g.id).map((g) => {
              const list = PODCAST_TEMPLATES.filter((t) => (t.category ?? 'podcast') === g.id);
              if (!list.length) return null;
              return (
                <section key={g.id}>
                  {heading(g.label)}
                  <div className={grid}>
                    {list.map((t) => <TemplateGalleryCard key={t.id} template={t} onClick={() => void pick(t.id)} selected={applied === t.id} />)}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      <KitStatus />
    </div>
  );
}

// ─── Clipping ──────────────────────────────────────────────────────────

/** Find the best moments (on) or pick them yourself (off); how many, how long, and what to include. */
export function ClippingCard({ disabled }: { disabled?: boolean }) {
  const findMode = useUIStore((s) => s.findMode);
  const setFindMode = useUIStore((s) => s.setFindMode);
  const moments = useClipFindPrefs((s) => s.moments);
  const setMoments = useClipFindPrefs((s) => s.setMoments);
  const on = findMode === 'ai';
  return (
    <div>
      <div className="flex items-center gap-3">
        <Scissors className="h-[18px] w-[18px] shrink-0 text-text-muted" aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-text">Find the best moments</h3>
          <p className="mt-0.5 text-xs leading-5 text-text-dim">{on ? 'The AI picks the clips. Turn off to pick and edit them yourself.' : 'Off: after the transcript, you pick the part you want and edit it.'}</p>
        </div>
        <Switch label="Find the best moments" on={on} onChange={(v) => { if (!disabled) setFindMode(v ? 'ai' : 'self'); }} />
      </div>
      {on && (
        <div className="mt-4 space-y-5 border-t border-white/[0.06] pt-4">
          <ClipChoices disabled={disabled} />
          <label className="!mt-6 block">
            <span className="mb-2 block text-[13px] font-medium text-text-muted">Moments to include <span className="font-normal text-text-dim">(optional)</span></span>
            <input value={moments} disabled={disabled} onChange={(e) => setMoments(e.target.value)} placeholder="Example: every time they talk about money"
              className="h-10 w-full rounded-lg bg-input px-3 text-[13px] text-text caret-accent outline-none ring-1 ring-white/[0.08] placeholder:text-text-dim focus:ring-white/30" />
          </label>
        </div>
      )}
    </div>
  );
}
