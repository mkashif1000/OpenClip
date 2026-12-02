/**
 * Brand kit settings that appear in two places with the same controls:
 * the Brand kit page and the setup after uploading a video. Both edit the
 * open project's settings; the kit status line says when they differ from
 * the chosen kit.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FieldLabel, Pills, SettingGroup, Switch } from '@/components/ui/choice';
import { NumberControl } from '@/components/styles/EditorControls';
import { ColorField } from '@/components/studio/controls';
import {
  RotateCcw, Save, AudioWaveform, Scissors, MessageSquareX, Highlighter, Smile, Film, AudioLines, Blend, ZoomIn, Palette, Languages, Zap, Layers, Crosshair, ImagePlus, Loader2, Move, Check,
} from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useProjectStore } from '@/stores/projectStore';
import { LayoutGlyph } from '@/components/edit/AutoLayoutPanel';
import { AUTO_LAYOUT_OPTIONS, autoLayoutChoices, autoLayoutPatch } from '@/lib/autoLayouts';
import { ModelNeeded } from '@/components/models/ModelControls';
import { FACE_MODEL } from '@/services/modelManager';
import { Select } from '@/components/ui/Select';
import { FORMAT_PRESETS, type ExportSettings, type Template } from '@/types';
import { VIDEO_FILTERS } from '@viral-clipper/shared/rendering/videoGrade';
import { TRANSLATE_TARGETS } from '@/services/translationService';
import { kitChanges, kitStyles, applyBrandKit, saveBrandKit, comparesEverything } from '@/lib/brandKit';
import { savedTemplates, appliedTemplateInfo } from '@/lib/applyTemplate';
import { cn } from '@/lib/cn';

/** A switch with a name and one line on what it does. Big enough to tap. */
export function SwitchRow({ label, desc, checked, onChange, children, icon: Icon }: {
  label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void; children?: ReactNode;
  icon?: React.ElementType;
}) {
  return (
    <div className="border-b border-white/[0.06] py-3 last:border-0">
      <label className="relative flex cursor-pointer items-center gap-3">
        {Icon && <Icon aria-hidden className="h-[18px] w-[18px] shrink-0 text-text-muted" strokeWidth={1.8} />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-text">{label}</span>
          {desc && <span className="mt-0.5 block text-xs leading-5 text-text-dim">{desc}</span>}
        </span>
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span aria-hidden className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent', checked ? 'bg-accent' : 'bg-white/15')}>
          <span className={cn('absolute left-0 top-0.5 h-5 w-5 rounded-full shadow transition-transform', checked ? 'translate-x-[22px] bg-[#16181d]' : 'translate-x-0.5 bg-white')} />
        </span>
      </label>
      {checked && children && <div className={cn('mt-3', Icon && 'pl-[30px]')}>{children}</div>}
    </div>
  );
}

function useExport(): [ExportSettings, (p: Partial<ExportSettings>) => void] {
  const exp = useStyleStore((s) => s.styles.export);
  const set = useStyleStore((s) => s.setExportSettings);
  return [exp, set];
}


/** Automatic edits made to every clip, organized in logical dropdown groups. */
export function AutoEditsPanel() {
  const [exp, set] = useExport();
  const filter = exp.video_filter && exp.video_filter !== 'none' ? exp.video_filter : null;
  const trackMode = (exp.face_tracking_mode ?? 'smart') as 'smart' | 'rapid' | 'active';
  return (
    <div className="max-w-[640px] space-y-8">
      <SettingGroup title="Story" hint="Make each clip start strong and stay on point.">
        <div>
          <SwitchRow icon={Zap} label="Auto hook" desc="If a clip opens slowly, its best moment is moved to the start." checked={!!exp.auto_hook} onChange={(v) => set({ auto_hook: v || undefined })} />
          <SwitchRow icon={Layers} label="Join the best parts" desc="Drops filler sentences and joins parts from anywhere in the video into one story." checked={!!exp.narrative_clip} onChange={(v) => set({ narrative_clip: v || undefined })} />
        </div>
      </SettingGroup>

      <SettingGroup title="Camera and look">
        <div>
          <SwitchRow icon={Crosshair} label="Follow the speaker" desc="Keeps the person talking in frame." checked={exp.face_tracking !== false} onChange={(v) => set({ face_tracking: v })}>
            <Pills label="How the camera follows" value={trackMode} onChange={(v) => set({ face_tracking_mode: v })}
              options={[{ value: 'smart', label: 'Smooth' }, { value: 'rapid', label: 'Locked on' }, { value: 'active', label: 'Switch speakers' }]} />
          </SwitchRow>
          <SwitchRow icon={ZoomIn} label="Zoom in on moments" desc="Keeps a talking shot from sitting still." checked={!!exp.auto_zoom} onChange={(v) => set({ auto_zoom: v || undefined, ...(!v ? { camera_style: undefined } : {}) })}>
            <Pills label="Zoom style" value={exp.camera_style === 'punch' ? 'punch' : 'subtle'} onChange={(v) => set({ camera_style: v === 'subtle' ? undefined : 'punch' })}
              options={[{ value: 'subtle', label: 'Gentle zooms' }, { value: 'punch', label: 'Punch-ins' }]} />
          </SwitchRow>
          <SwitchRow icon={Palette} label="Colour filter" desc="One colour look on every clip." checked={!!filter} onChange={(v) => set({ video_filter: v ? 'vivid' : undefined })}>
            <Select ariaLabel="Colour filter" size="sm" className="w-full max-w-[260px]" value={filter ?? 'vivid'} onChange={(v) => set({ video_filter: v })}
              options={VIDEO_FILTERS.filter((f) => f.id !== 'none').map((f) => ({ value: f.id, label: f.label }))} />
          </SwitchRow>
          <SwitchRow icon={Film} label="Stock B-roll" desc="Adds matching stock video while you talk. Needs a free Pexels or Pixabay key." checked={!!exp.broll} onChange={(v) => set({ broll: v || undefined })} />
          <SwitchRow icon={Blend} label="Fade to black" desc="At the start and end, and a short dip around B-roll." checked={!!exp.fade_transitions} onChange={(v) => set({ fade_transitions: v || undefined })} />
        </div>
      </SettingGroup>

      <SettingGroup title="Sound and pacing">
        <div>
          <SwitchRow icon={AudioWaveform} label="Clean up the voice" desc="Less background noise, clearer speech." checked={!!exp.clean_audio} onChange={(v) => set({ clean_audio: v || undefined })} />
          <SwitchRow icon={Scissors} label="Cut pauses" desc="Removes silences between sentences." checked={!!exp.remove_silences} onChange={(v) => set({ remove_silences: v || undefined })} />
          <SwitchRow icon={MessageSquareX} label="Cut filler words" desc="Removes “um”, “uh”, “you know” and “I mean”." checked={!!exp.remove_filler_phrases}
            onChange={(v) => set({ remove_filler_phrases: v || undefined, ...(v ? { remove_silences: true } : {}) })} />
          <SwitchRow icon={AudioLines} label="Sound effects" desc="Pops on emojis and whooshes on zooms and B-roll cuts." checked={!!exp.sfx_auto}
            onChange={(v) => set({ sfx_auto: v || undefined, ...(v && !exp.sfx_broll ? { sfx_broll: 'whoosh-fast-soft' } : {}), ...(!v ? { sfx_broll: undefined } : {}) })} />
        </div>
      </SettingGroup>

      <SettingGroup title="Captions">
        <div>
          <SwitchRow icon={Highlighter} label="Highlight key words" desc="Colours the important words." checked={!!exp.keyword_highlight} onChange={(v) => set({ keyword_highlight: v || undefined })} />
          <SwitchRow icon={Smile} label="Emojis" desc="An emoji pops above the captions on matching words." checked={!!exp.auto_emoji} onChange={(v) => set({ auto_emoji: v || undefined })} />
          <SwitchRow icon={Languages} label="Translate" desc="Captions in another language, translated on this computer." checked={!!exp.auto_translate} onChange={(v) => set({ auto_translate: v ? 'es' : undefined })}>
            <Select ariaLabel="Translate captions into" size="sm" className="w-full max-w-[260px]" value={exp.auto_translate ?? 'es'} onChange={(v) => set({ auto_translate: v })}
              options={TRANSLATE_TARGETS.map((l) => ({ value: l.code, label: l.name }))} />
          </SwitchRow>
        </div>
      </SettingGroup>
    </div>
  );
}

const CORNERS: Array<{ id: string; label: string; x: number; y: number }> = [
  { id: 'tl', label: 'Top left', x: 24, y: 15 }, { id: 'tr', label: 'Top right', x: 76, y: 15 },
  { id: 'bl', label: 'Bottom left', x: 24, y: 70 }, { id: 'br', label: 'Bottom right', x: 76, y: 70 },
];

/**
 * The settings for the automatic layouts you turned on, and only those:
 * where the host goes in a screen share, where the camera goes in gameplay,
 * the floating box, and the divider line between boxes.
 */
export function LayoutLookPanel() {
  const [exp, set] = useExport();
  const list = autoLayoutChoices(exp);
  const screen = list.includes('screen'), game = list.includes('gameplay');
  const people = list.some((x) => x === 'split-2h' || x === 'split-3' || x === 'split-4');
  const box = exp.cam_box ?? { x: 76, y: 15, w: 40 };
  const anyFloat = (game && exp.gameplay_cam === 'float') || (screen && exp.screen_cam === 'float');
  const corner = CORNERS.find((c) => Math.abs(c.x - box.x) < 3 && Math.abs(c.y - box.y) < 3)?.id ?? 'custom';
  const share = exp.screen_cam_share ?? 0.68;
  const shareId = ([[1 / 3, 'third'], [0.5, 'half'], [2 / 3, 'twothirds']] as const).find(([v]) => Math.abs(share - v) < 0.025)?.[1] ?? 'custom';
  const div = exp.layout_divider;
  if (!list.length) return null;
  return (
    <div className="space-y-5">
      {screen && (
        <div className="space-y-3">
          <FieldLabel>Screen share: the host’s camera</FieldLabel>
          <Pills label="Where the host goes in a screen share" value={exp.screen_cam === 'float' ? 'float' : 'below'}
            onChange={(v) => set({ screen_cam: v === 'float' ? 'float' : undefined })}
            options={[{ value: 'below', label: 'Below the screen' }, { value: 'float', label: 'Floating box' }]} />
          {exp.screen_cam !== 'float' && <>
            <Pills label="Host size" value={shareId}
              onChange={(v) => set({ screen_cam_share: v === 'third' ? 0.33 : v === 'half' ? 0.5 : v === 'twothirds' ? 0.67 : share })}
              options={[{ value: 'third', label: 'A third' }, { value: 'half', label: 'Half' }, { value: 'twothirds', label: 'Two thirds' }, ...(shareId === 'custom' ? [{ value: 'custom' as const, label: `${Math.round(share * 100)}%` }] : [])]} />
            <NumberControl label="Host’s share of the frame" value={Math.round(share * 100)} min={25} max={75} unit="%" onChange={(v) => set({ screen_cam_share: v / 100 })} />
          </>}
        </div>
      )}
      {game && (
        <div className="space-y-3">
          <FieldLabel>Gameplay: the facecam</FieldLabel>
          <Pills label="Where the facecam goes in gameplay" value={exp.gameplay_cam === 'float' ? 'float' : 'top'}
            onChange={(v) => set({ gameplay_cam: v === 'float' ? 'float' : undefined })}
            options={[{ value: 'top', label: 'Across the top' }, { value: 'float', label: 'Floating box' }]} />
        </div>
      )}
      {anyFloat && (
        <div className="space-y-3">
          <FieldLabel>Floating box</FieldLabel>
          <Pills label="Where the floating box goes" value={corner}
            onChange={(id) => { const c = CORNERS.find((x) => x.id === id); if (c) set({ cam_box: { ...box, x: c.x, y: c.y } }); }}
            options={[...CORNERS.map((c) => ({ value: c.id, label: c.label })), ...(corner === 'custom' ? [{ value: 'custom', label: 'Your spot' }] : [])]} />
          <NumberControl label="Box size" value={box.w} min={20} max={70} unit="%" onChange={(v) => set({ cam_box: { ...box, w: v } })} />
          <p className="text-xs leading-5 text-text-dim">You can also drag the box on the preview.</p>
        </div>
      )}
      {(people || screen || game) && (
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="block text-[13px] text-text">Divider line</span>
              <span className="block text-xs leading-5 text-text-dim">A line where the boxes meet, and around a floating box.</span>
            </div>
            <Switch label="Divider line" on={!!div && div.px > 0}
              onChange={(v) => set({ layout_divider: v ? { color: div?.color ?? '#FFFFFF', px: div?.px || 6 } : undefined })} />
          </div>
          {div && div.px > 0 && <>
            <ColorField label="Line colour" value={div.color ?? '#FFFFFF'} onChange={(v) => set({ layout_divider: { px: div.px || 6, color: v } })} />
            <NumberControl label="Thickness" value={div.px ?? 6} min={2} max={24} unit="px" onChange={(v) => set({ layout_divider: { color: div.color ?? '#FFFFFF', px: v } })} />
          </>}
        </div>
      )}
    </div>
  );
}

const SHAPES: Array<{ id: string; label: string; hint: string }> = [
  { id: 'match_source', label: '9:16', hint: 'TikTok, Reels, Shorts' },
  { id: 'square', label: '1:1', hint: 'Feed' },
  { id: 'portrait_4_5', label: '4:5', hint: 'Instagram feed' },
  { id: 'horizontal', label: '16:9', hint: 'YouTube' },
];

/** The sizes each clip is made in: one or more. */
export function SizeTiles() {
  const [exp, set] = useExport();
  const main = exp.format === 'vertical_9_16' || exp.format === 'tiktok' || exp.format === 'instagram_reels' ? 'match_source' : exp.format;
  const chosen = [main, ...(exp.extra_formats ?? []).filter((f) => f !== main)];
  const toggle = (id: string) => {
    let next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    if (!next.length) next = [id];
    const [first, ...rest] = next;
    const p = FORMAT_PRESETS[first];
    set({ format: first, ...(p ? { width: p.width, height: p.height } : {}), extra_formats: rest.length ? rest : undefined });
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Clip sizes">
        {SHAPES.map((s) => {
          const on = chosen.includes(s.id);
          const [w, h] = s.label.split(':').map(Number);
          return (
            <button key={s.id} type="button" aria-pressed={on} onClick={() => toggle(s.id)} title={s.hint}
              className={cn('flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                on ? 'bg-accent/[0.06] text-text ring-accent/70' : 'text-text-muted ring-white/[0.08] hover:text-text hover:ring-white/20')}>
              <span aria-hidden className={cn('rounded-[3px] border-[1.5px]', on ? 'border-accent' : 'border-current')} style={{ width: 20 * Math.min(1, w / h), height: 20 * Math.min(1, h / w) }} />
              <span className="text-xs font-semibold tabular-nums">{s.label}</span>
            </button>
          );
        })}
      </div>
      {chosen.length > 1 && <p className="text-xs text-text-dim">{chosen.length} sizes: each clip is exported {chosen.length} times.</p>}
    </div>
  );
}

/** Which layouts your videos have; every clip switches between them by itself. */
export function AutoLayoutTiles() {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const list = autoLayoutChoices(exp);
  const toggle = (id: (typeof list)[number]) => {
    const now = autoLayoutChoices(useStyleStore.getState().styles.export);
    setExportSettings(autoLayoutPatch(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  };
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Layouts your videos have" className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
        {AUTO_LAYOUT_OPTIONS.map((o) => {
          const on = list.includes(o.id);
          return (
            <button key={o.id} type="button" aria-pressed={on} title={o.hint} onClick={() => toggle(o.id)}
              className={cn('relative flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 text-xs font-medium ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                on ? 'bg-accent/[0.06] text-text ring-accent/70' : 'text-text-muted ring-white/[0.08] hover:text-text hover:ring-white/20')}>
              {on && <Check className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-accent" aria-hidden />}
              <LayoutGlyph id={o.id} className={cn('w-4', on ? 'text-accent' : 'text-text-muted')} />
              {o.label}
            </button>
          );
        })}
      </div>
      {list.length > 0 && <ModelNeeded model={FACE_MODEL} />}
    </div>
  );
}

/** Setup page and export: sizes, then (optionally) the automatic layouts and their settings. */
export function SizesPanel({ layouts = true }: { layouts?: boolean }) {
  return (
    <div className="space-y-5">
      <div><FieldLabel>Sizes (every clip is made in each)</FieldLabel><SizeTiles /></div>
      {layouts && <>
        <div><FieldLabel>Layouts your videos have (one person is always on)</FieldLabel><AutoLayoutTiles /></div>
        <LayoutLookPanel />
      </>}
    </div>
  );
}

/**
 * Intro and outro cards. Each is off, a text card or your own image card. An
 * image card's picture is moved and resized right on the preview ("Show on
 * the preview" pauses there).
 */
export function IntroOutroPanel() {
  const [exp, set] = useExport();
  const anyText = (exp.intro_card && exp.intro_kind !== 'image') || (exp.outro_card && exp.outro_kind !== 'image');
  return (
    <div className="max-w-[640px] space-y-8">
      <CardBlock which="intro" title="Intro" desc="Over the first moments of every clip, before the video plays on." exp={exp} set={set} />
      <CardBlock which="outro" title="Outro" desc="Over the last moments of every clip, usually a call to action." exp={exp} set={set} />
      {(exp.intro_card || exp.outro_card) && (
        <section aria-label="Card look" className="space-y-4 border-t border-white/[0.06] pt-6">
          <div>
            <h4 className="text-[13px] font-semibold text-text">Card look</h4>
            <p className="mt-0.5 text-xs leading-5 text-text-dim">Shared by both cards.</p>
          </div>
          <NumberControl label="Darken the video behind" value={Math.round((exp.card_dim ?? (anyText ? 0.64 : 0)) * 100)} min={0} max={95} unit="%"
            onChange={(v) => set({ card_dim: v / 100 })} />
          {anyText && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <ColorField label="Text colour" value={exp.card_text_color ?? '#FFFFFF'} onChange={(v) => set({ card_text_color: v })} />
              {exp.outro_card && exp.outro_kind !== 'image' && <ColorField label="Handle colour" value={exp.card_accent ?? '#FFD43B'} onChange={(v) => set({ card_accent: v })} />}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function CardBlock({ which, title, desc, exp, set }: {
  which: 'intro' | 'outro'; title: string; desc: string; exp: ExportSettings; set: (p: Partial<ExportSettings>) => void;
}) {
  const on = which === 'intro' ? !!exp.intro_card : !!exp.outro_card;
  const kind = (which === 'intro' ? exp.intro_kind : exp.outro_kind) ?? 'text';
  const img = which === 'intro' ? exp.intro_image : exp.outro_image;
  const secs = (which === 'intro' ? exp.intro_seconds : exp.outro_seconds) ?? (which === 'intro' ? 1.6 : 2);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const input = 'h-10 w-full min-w-0 rounded-lg bg-input px-3 text-[13px] text-text caret-accent outline-none ring-1 ring-white/[0.1] placeholder:text-text-dim focus:ring-white/30';
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const { fileToCardImage } = await import('@/lib/cardImages');
      const src = await fileToCardImage(file);
      const next = { src, x: img?.x ?? 50, y: img?.y ?? 50, w: img?.w ?? 70 };
      set(which === 'intro' ? { intro_image: next, intro_kind: 'image' } : { outro_image: next, outro_kind: 'image' });
    } catch { setErr('That file could not be read as an image. Try a PNG or JPG.'); } finally { setBusy(false); }
  };
  const show = () => window.dispatchEvent(new CustomEvent('openclip:preview-seek', { detail: { at: which } }));
  return (
    <section aria-label={`${title} card`} className="space-y-4 border-t border-white/[0.06] pt-6 first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-text">{title}</h4>
          <p className="mt-0.5 text-xs leading-5 text-text-dim">{desc}</p>
        </div>
        <Switch label={`${title} card`} on={on} onChange={(v) => set(which === 'intro' ? { intro_card: v || undefined } : { outro_card: v || undefined })} />
      </div>
      {on && <>
        <Pills label={`${title} card type`} value={kind} onChange={(v) => set(which === 'intro' ? { intro_kind: v === 'text' ? undefined : v } : { outro_kind: v === 'text' ? undefined : v })}
          options={[{ value: 'text', label: 'Text' }, { value: 'image', label: 'Image' }]} />

        {kind === 'text' ? (
          which === 'intro' ? (
            <label className="block">
              <span className="mb-1.5 block text-xs text-text-muted">Words on the card</span>
              <input value={exp.intro_text ?? ''} placeholder="Leave empty to use each clip’s title" onChange={(e) => set({ intro_text: e.target.value || undefined })} className={input} />
            </label>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-xs text-text-muted">Call to action</span>
                <input value={exp.outro_text ?? ''} placeholder="Follow for more" onChange={(e) => set({ outro_text: e.target.value })} className={input} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs text-text-muted">Your handle</span>
                <input value={exp.outro_handle ?? ''} placeholder="@yourhandle" onChange={(e) => set({ outro_handle: e.target.value })} className={input} />
              </label>
            </div>
          )
        ) : (
          <div className="space-y-3">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" hidden
              onChange={(e) => { void pick(e.target.files?.[0]); e.currentTarget.value = ''; }} />
            {img?.src ? (
              <div className="flex items-center gap-4 rounded-xl border border-white/[0.08] p-3">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#2a2e36_0_25%,#20232a_0_50%)] bg-[length:12px_12px]">
                  <img src={img.src} alt="" className="max-h-full max-w-full object-contain" />
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <button type="button" onClick={show} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-xs font-semibold text-text hover:bg-white/[0.12]">
                    <Move className="h-3.5 w-3.5" /> Show on the preview
                  </button>
                  <p className="text-xs leading-5 text-text-dim">Drag the picture on the preview to move it; pull its corner to resize.</p>
                  <div className="flex gap-3 text-xs">
                    <button type="button" onClick={() => fileRef.current?.click()} className="font-medium text-text-muted underline decoration-white/25 underline-offset-2 hover:text-text">Replace</button>
                    <button type="button" onClick={() => set(which === 'intro' ? { intro_image: undefined } : { outro_image: undefined })} className="font-medium text-text-muted underline decoration-white/25 underline-offset-2 hover:text-error">Remove</button>
                  </div>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}
                onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files?.[0]); }}
                className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/[0.14] px-4 py-6 text-center hover:border-white/25 hover:bg-white/[0.02] disabled:opacity-60">
                {busy ? <Loader2 className="h-5 w-5 animate-spin text-text-dim" /> : <ImagePlus className="h-5 w-5 text-text-dim" />}
                <span className="text-[13px] font-medium text-text">Choose an image</span>
                <span className="text-xs text-text-dim">Or drop one here. PNG with a see-through background works best.</span>
              </button>
            )}
            {img?.src && <NumberControl label="Size" value={img.w} min={10} max={100} unit="%" onChange={(v) => set(which === 'intro' ? { intro_image: { ...img, w: v } } : { outro_image: { ...img, w: v } })} />}
            {err && <p role="alert" className="text-xs text-error">{err}</p>}
          </div>
        )}

        <NumberControl label="How long it shows" value={Math.round(secs * 10) / 10} min={which === 'intro' ? 0.8 : 1} max={which === 'intro' ? 5 : 6} step={0.1} unit="s"
          onChange={(v) => set(which === 'intro' ? { intro_seconds: v } : { outro_seconds: v })} />
      </>}
    </section>
  );
}

/** With more than one music track: one for all, or the AI picks per clip. */
export function MusicChoice() {
  const [exp, set] = useExport();
  const project = useProjectStore((s) => s.currentProject);
  const draftMusic = useStyleStore((s) => s.draftMusic);
  const tracks = project ? (project.music_tracks ?? []) : draftMusic;
  if (tracks.length < 2) return null;
  return (
    <Pills label="Which music each clip gets" value={exp.music_pick === 'one' ? 'one' : 'ai'} onChange={(v) => set({ music_pick: v === 'one' ? 'one' : undefined })}
      options={[{ value: 'ai', label: 'AI picks for each clip' }, { value: 'one', label: 'Same track on every clip' }]} />
  );
}

/**
 * Which kit these settings come from, and whether they still match it.
 * "3 changes" lists what differs, with Reset to the kit and Save into it.
 */
export function KitStatus({ className }: { className?: string }) {
  const styles = useStyleStore((s) => s.styles);
  const draftLogo = useStyleStore((s) => s.draftLogo);
  const draftMusic = useStyleStore((s) => s.draftMusic);
  const project = useProjectStore((s) => s.currentProject);
  const applied = styles.export.applied_template;
  const [saved, setSaved] = useState<Template[]>([]);
  const [info, setInfo] = useState<{ name: string; kind: 'saved' | 'premade' } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const load = () => {
      void savedTemplates().then(setSaved);
      void appliedTemplateInfo().then((i) => setInfo(i ? { name: i.name, kind: i.kind } : null));
    };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, [applied]);

  if (!applied || !info) {
    return <p className={cn('text-xs text-text-dim', className)}>No brand kit chosen. These are this project’s own settings.</p>;
  }
  const kit = kitStyles(applied, saved);
  const t = applied.startsWith('saved:') ? saved.find((x) => `saved:${x.template_id}` === applied) : undefined;
  const media = t?.kit ? {
    currentLogo: project ? (project.logo_config ?? null) : draftLogo,
    kitLogo: t.kit.logo ?? null,
    currentMusic: project ? (project.music_tracks ?? []) : draftMusic,
    kitMusic: t.kit.music ?? [],
  } : undefined;
  const changes = kit ? kitChanges(styles, kit, comparesEverything(applied, saved), media) : [];
  const reset = async () => { setBusy(true); try { await applyBrandKit(applied, saved); } finally { setBusy(false); } };
  const save = async () => { setBusy(true); try { if (t) await saveBrandKit(t.name, t.template_id); } finally { setBusy(false); } };

  if (!changes.length) {
    return (
      <p className={cn('flex items-center gap-2 text-xs text-text-muted', className)}>
        <span aria-hidden className="h-2 w-2 rounded-full bg-success" />
        Using <span className="font-semibold text-text">{info.name}</span> exactly as saved
      </p>
    );
  }
  return (
    <details className={cn('group rounded-lg border border-white/[0.08] text-xs', className)}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 [&::-webkit-details-marker]:hidden" role="status">
        <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-warning" />
        <span className="min-w-0 flex-1 text-text-muted">
          <span className="font-semibold text-text">{info.name}</span>, changed in {changes.length} {changes.length === 1 ? 'place' : 'places'}
          <span className="ml-1.5 text-text-dim underline decoration-white/20 underline-offset-2 group-open:hidden">See what</span>
        </span>
        <span className="flex shrink-0 flex-wrap items-center gap-3">
          <button type="button" disabled={busy} onClick={(e) => { e.preventDefault(); void reset(); }} className="inline-flex items-center gap-1 font-medium text-text hover:text-accent disabled:opacity-50">
            <RotateCcw className="h-3 w-3" /> Back to the kit
          </button>
          {t && (
            <button type="button" disabled={busy} onClick={(e) => { e.preventDefault(); void save(); }} className="inline-flex items-center gap-1 font-medium text-text hover:text-accent disabled:opacity-50">
              <Save className="h-3 w-3" /> Save into “{t.name}”
            </button>
          )}
        </span>
      </summary>
      <ul className="flex flex-wrap gap-1.5 border-t border-white/[0.06] px-3 py-2.5">
        {changes.map((c) => <li key={c} className="rounded-md bg-white/[0.06] px-2 py-0.5 text-text-muted">{c}</li>)}
      </ul>
    </details>
  );
}
