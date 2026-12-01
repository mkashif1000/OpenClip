/**
 * Brand kit settings that appear in two places with the same controls:
 * the Brand kit page and the setup after uploading a video. Both edit the
 * open project's settings; the kit status line says when they differ from
 * the chosen kit.
 */

import { useEffect, useState, type ReactNode } from 'react';
import {
  RotateCcw, Save, AudioWaveform, Scissors, MessageSquareX, Highlighter, Smile, Film, AudioLines, Blend, ZoomIn, Palette, Languages, Zap, Layers, Crosshair,
} from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useProjectStore } from '@/stores/projectStore';
import { AutoLayoutChoices } from '@/components/edit/AutoLayoutPanel';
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
    <div className="border-b border-white/[0.06] py-2.5 last:border-0">
      <label className="flex cursor-pointer items-center gap-3">
        {Icon && <Icon aria-hidden className="h-[18px] w-[18px] shrink-0 text-text-muted" strokeWidth={1.8} />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-text">{label}</span>
          {desc && <span className="block text-xs leading-4 text-text-dim">{desc}</span>}
        </span>
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span aria-hidden className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent', checked ? 'bg-accent' : 'bg-white/15')}>
          <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
        </span>
      </label>
      {checked && children && <div className={cn('mt-2.5', Icon && 'pl-[30px]')}>{children}</div>}
    </div>
  );
}

function useExport(): [ExportSettings, (p: Partial<ExportSettings>) => void] {
  const exp = useStyleStore((s) => s.styles.export);
  const set = useStyleStore((s) => s.setExportSettings);
  return [exp, set];
}

const chip = (on: boolean) => cn('min-h-8 rounded-full px-3 text-xs font-medium ring-1', on ? 'bg-accent text-[#1a1408] ring-accent' : 'text-text-muted ring-white/15 hover:text-text');

/** Automatic edits made to every clip. */
export function AutoEditsPanel() {
  const [exp, set] = useExport();
  const filter = exp.video_filter && exp.video_filter !== 'none' ? exp.video_filter : null;
  return (
    <div>
      <SwitchRow icon={Zap} label="Auto hook" desc="Checks if a clip opens strong; if not, puts the best hook moment at the start." checked={!!exp.auto_hook} onChange={(v) => set({ auto_hook: v || undefined })} />
      <SwitchRow icon={Layers} label="Multi-section clips" desc="Removes fluff sentences and stitches parts from anywhere in the video into one story." checked={!!exp.narrative_clip} onChange={(v) => set({ narrative_clip: v || undefined })} />
      <SwitchRow icon={Scissors} label="Remove pauses" desc="Cuts silences between sentences." checked={!!exp.remove_silences} onChange={(v) => set({ remove_silences: v || undefined })} />
      <SwitchRow icon={MessageSquareX} label="Remove filler words" desc="Cuts “um”, “uh”, “you know”, “I mean”." checked={!!exp.remove_filler_phrases}
        onChange={(v) => set({ remove_filler_phrases: v || undefined, ...(v ? { remove_silences: true } : {}) })} />
      <SwitchRow icon={AudioWaveform} label="Enhance audio" desc="Less background noise, clearer voice." checked={!!exp.clean_audio} onChange={(v) => set({ clean_audio: v || undefined })} />
      <SwitchRow icon={Highlighter} label="Highlight keywords" desc="Colours the important words in the captions." checked={!!exp.keyword_highlight} onChange={(v) => set({ keyword_highlight: v || undefined })} />
      <SwitchRow icon={Smile} label="Emojis" desc="An emoji pops above the captions on matching words." checked={!!exp.auto_emoji} onChange={(v) => set({ auto_emoji: v || undefined })} />
      <SwitchRow icon={Film} label="Stock B-roll" desc="Adds matching stock clips while you talk (needs a free Pexels or Pixabay key)." checked={!!exp.broll} onChange={(v) => set({ broll: v || undefined })} />
      <SwitchRow icon={AudioLines} label="Sound effects" desc="Pops on emoji and whooshes on zooms and B-roll cuts." checked={!!exp.sfx_auto}
        onChange={(v) => set({ sfx_auto: v || undefined, ...(v && !exp.sfx_broll ? { sfx_broll: 'whoosh-fast-soft' } : {}), ...(!v ? { sfx_broll: undefined } : {}) })} />
      <SwitchRow icon={Blend} label="Transitions" desc="Smooth fades in and out, and around B-roll." checked={!!exp.fade_transitions} onChange={(v) => set({ fade_transitions: v || undefined })} />
      <SwitchRow icon={ZoomIn} label="Auto zoom" desc="Zooms on the speaker to keep it moving." checked={!!exp.auto_zoom} onChange={(v) => set({ auto_zoom: v || undefined, ...(!v ? { camera_style: undefined } : {}) })}>
        <div role="radiogroup" aria-label="Zoom style" className="flex flex-wrap gap-1.5">
          {([['subtle', 'Gentle'], ['punch', 'Punch-ins']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={(exp.camera_style ?? 'subtle') === v} onClick={() => set({ camera_style: v === 'subtle' ? undefined : v })} className={chip((exp.camera_style ?? 'subtle') === v)}>{l}</button>
          ))}
        </div>
      </SwitchRow>
      <SwitchRow icon={Crosshair} label="Camera tracking" desc="Follows the speaker’s face smoothly, or stays rapidly locked to their face." checked={exp.face_tracking !== false} onChange={(v) => set({ face_tracking: v })}>
        <div role="radiogroup" aria-label="Camera tracking style" className="flex flex-wrap gap-1.5">
          {([
            ['smart', 'Smooth'],
            ['rapid', 'Rapid face-lock'],
            ['active', 'Active speaker'],
          ] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={(exp.face_tracking_mode ?? 'smart') === v} onClick={() => set({ face_tracking_mode: v })} className={chip((exp.face_tracking_mode ?? 'smart') === v)}>{l}</button>
          ))}
        </div>
      </SwitchRow>
      <SwitchRow icon={Palette} label="Colour filter" desc="One colour look on every clip." checked={!!filter} onChange={(v) => set({ video_filter: v ? 'vivid' : undefined })}>
        <div role="radiogroup" aria-label="Colour filter" className="flex flex-wrap gap-1.5">
          {VIDEO_FILTERS.filter((f) => f.id !== 'none').map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={filter === f.id} onClick={() => set({ video_filter: f.id })} className={chip(filter === f.id)}>{f.label}</button>
          ))}
        </div>
      </SwitchRow>
      <SwitchRow icon={Languages} label="Translate captions" desc="Captions in another language (runs on this computer)." checked={!!exp.auto_translate} onChange={(v) => set({ auto_translate: v ? 'es' : undefined })}>
        <select aria-label="Translate captions into" value={exp.auto_translate ?? 'es'} onChange={(e) => set({ auto_translate: e.target.value })}
          className="min-h-9 w-full rounded-lg border border-border-light bg-input px-2.5 text-sm text-text focus:border-accent focus:outline-none">
          {TRANSLATE_TARGETS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select>
      </SwitchRow>
    </div>
  );
}

const CORNERS: Array<{ id: string; label: string; x: number; y: number }> = [
  { id: 'tl', label: 'Top left', x: 24, y: 15 }, { id: 'tr', label: 'Top right', x: 76, y: 15 },
  { id: 'bl', label: 'Bottom left', x: 24, y: 70 }, { id: 'br', label: 'Bottom right', x: 76, y: 70 },
];

/** How the layouts look: where the camera goes in gameplay and screen share, the floating box, divider lines. */
export function LayoutLookPanel() {
  const [exp, set] = useExport();
  const box = exp.cam_box ?? { x: 76, y: 15, w: 40 };
  const anyFloat = exp.gameplay_cam === 'float' || exp.screen_cam === 'float';
  const corner = CORNERS.find((c) => Math.abs(c.x - box.x) < 3 && Math.abs(c.y - box.y) < 3)?.id;
  const share = exp.screen_cam_share ?? 0.68;
  const div = exp.layout_divider;
  const row = 'grid grid-cols-[auto_1fr_auto] items-center gap-x-2 text-xs text-text-muted';
  return (
    <div className="space-y-4 border-t border-white/[0.07] pt-4">
      <p className="text-xs leading-5 text-text-dim">
        Two people: stacked top and bottom. Three: the speaker on top, two below. Four: a 2×2 grid.
        Drag a floating camera box directly on the preview, or adjust boxes per clip in Edit.
      </p>
      <div>
        <p className="mb-1.5 text-xs text-text-muted">Gameplay: the player’s camera</p>
        <div role="radiogroup" aria-label="Gameplay camera" className="flex flex-wrap gap-1.5">
          <button type="button" role="radio" aria-checked={exp.gameplay_cam !== 'float'} onClick={() => set({ gameplay_cam: undefined })} className={chip(exp.gameplay_cam !== 'float')}>Across the top</button>
          <button type="button" role="radio" aria-checked={exp.gameplay_cam === 'float'} onClick={() => set({ gameplay_cam: 'float' })} className={chip(exp.gameplay_cam === 'float')}>Small box over the game</button>
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs text-text-muted">Screen share: the host</p>
        <div role="radiogroup" aria-label="Screen share host" className="flex flex-wrap gap-1.5">
          <button type="button" role="radio" aria-checked={exp.screen_cam !== 'float'} onClick={() => set({ screen_cam: undefined })} className={chip(exp.screen_cam !== 'float')}>Below the screen</button>
          <button type="button" role="radio" aria-checked={exp.screen_cam === 'float'} onClick={() => set({ screen_cam: 'float' })} className={chip(exp.screen_cam === 'float')}>Small box over the screen</button>
        </div>
        {exp.screen_cam !== 'float' && (
          <div className="mt-2.5 space-y-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick host size">
              {([[1 / 3, '⅓ (33%)'], [0.5, '½ (50%)'], [2 / 3, '⅔ (67%)']] as const).map(([v, l]) => (
                <button key={l} type="button" onClick={() => set({ screen_cam_share: Number(v.toFixed(2)) })} className={chip(Math.abs(share - v) < 0.025)}>{l}</button>
              ))}
            </div>
            <label className={row}>
              Host gets
              <input type="range" min={25} max={75} value={Math.round(share * 100)} onChange={(e) => set({ screen_cam_share: Number(e.target.value) / 100 })} aria-label="How much of the frame the host gets" className="accent-[var(--color-accent)]" />
              <span className="w-16 text-right tabular-nums">{Math.round(share * 100)}%{Math.abs(share - 1 / 3) < 0.03 ? ' (⅓)' : ''}</span>
            </label>
          </div>
        )}
      </div>
      {anyFloat && (
        <div>
          <p className="mb-1.5 text-xs text-text-muted">Floating box</p>
          <div role="radiogroup" aria-label="Where the box goes" className="grid grid-cols-2 gap-1.5">
            {CORNERS.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={corner === c.id} onClick={() => set({ cam_box: { ...box, x: c.x, y: c.y } })} className={chip(corner === c.id)}>{c.label}</button>
            ))}
          </div>
          <div className="mt-2.5 space-y-2">
            <label className={row}>Left–right<input type="range" min={10} max={90} value={box.x} onChange={(e) => set({ cam_box: { ...box, x: Number(e.target.value) } })} aria-label="Box left to right" className="accent-[var(--color-accent)]" /><span className="w-10 text-right tabular-nums">{box.x}%</span></label>
            <label className={row}>Top–bottom<input type="range" min={8} max={92} value={box.y} onChange={(e) => set({ cam_box: { ...box, y: Number(e.target.value) } })} aria-label="Box top to bottom" className="accent-[var(--color-accent)]" /><span className="w-10 text-right tabular-nums">{box.y}%</span></label>
            <label className={row}>Size<input type="range" min={20} max={70} value={box.w} onChange={(e) => set({ cam_box: { ...box, w: Number(e.target.value) } })} aria-label="Box size" className="accent-[var(--color-accent)]" /><span className="w-10 text-right tabular-nums">{box.w}%</span></label>
          </div>
        </div>
      )}
      <SwitchRow label="Divider line" desc="A line where the boxes meet, and around a floating box." checked={!!div && div.px > 0}
        onChange={(v) => set({ layout_divider: v ? { color: div?.color ?? '#FFFFFF', px: div?.px || 6 } : undefined })}>
        <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
          <label className="flex items-center gap-1.5">Colour <input type="color" value={div?.color ?? '#FFFFFF'} onChange={(e) => set({ layout_divider: { px: div?.px || 6, color: e.target.value } })} aria-label="Divider colour" className="h-7 w-8 bg-transparent" /></label>
          <label className="flex flex-1 items-center gap-1.5">Thickness
            <input type="range" min={2} max={24} value={div?.px ?? 6} onChange={(e) => set({ layout_divider: { color: div?.color ?? '#FFFFFF', px: Number(e.target.value) } })} aria-label="Divider thickness" className="flex-1 accent-[var(--color-accent)]" />
            <span className="w-8 text-right tabular-nums">{div?.px ?? 6}px</span>
          </label>
        </div>
      </SwitchRow>
    </div>
  );
}

const SHAPES: Array<{ id: string; label: string; hint: string }> = [
  { id: 'match_source', label: '9:16', hint: 'TikTok, Reels, Shorts' },
  { id: 'square', label: '1:1', hint: 'Feed' },
  { id: 'portrait_4_5', label: '4:5', hint: 'Instagram feed' },
  { id: 'horizontal', label: '16:9', hint: 'YouTube' },
];

/** The sizes each clip is made in (one or more), and the layouts the videos have. */
export function SizesPanel({ layouts = true }: { layouts?: boolean }) {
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
    <div className="space-y-4">
      <div>
        <p className="mb-1.5 text-xs text-text-muted">Sizes (pick one or more; every clip is made in each)</p>
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Clip sizes">
          {SHAPES.map((s) => {
            const on = chosen.includes(s.id);
            const [w, h] = s.label.split(':').map(Number);
            return (
              <button key={s.id} type="button" aria-pressed={on} onClick={() => toggle(s.id)} title={s.hint}
                className={cn('flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-lg ring-1', on ? 'bg-accent/10 text-text ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
                <span aria-hidden className={cn('rounded-[3px] border-2', on ? 'border-accent' : 'border-current')} style={{ width: 22 * Math.min(1, w / h), height: 22 * Math.min(1, h / w) }} />
                <span className="text-xs font-semibold">{s.label}</span>
              </button>
            );
          })}
        </div>
        {chosen.length > 1 && <p className="mt-1.5 text-[11px] text-text-dim">{chosen.length} sizes: each clip exports {chosen.length} times.</p>}
      </div>
      {layouts && (
        <div>
          <p className="mb-1.5 text-xs text-text-muted">Layouts your videos have</p>
          <AutoLayoutChoices compact />
        </div>
      )}
      {layouts && <LayoutLookPanel />}
    </div>
  );
}

/** Intro card (opening) and outro card (end), on every clip. */
export function IntroOutroPanel() {
  const [exp, set] = useExport();
  const input = 'min-h-9 w-full min-w-0 rounded-lg border border-border-light bg-input px-2.5 text-sm text-text focus:border-accent focus:outline-none';
  const secs = (v: number | undefined, d: number) => (v ?? d).toFixed(1);
  return (
    <div>
      <SwitchRow label="Intro" desc="A title card over the first moment of every clip." checked={!!exp.intro_card} onChange={(v) => set({ intro_card: v || undefined })}>
        <div className="grid grid-cols-[1fr_auto] items-center gap-2">
          <input aria-label="Intro text" value={exp.intro_text ?? ''} placeholder="Text (empty = the clip’s title)" onChange={(e) => set({ intro_text: e.target.value || undefined })} className={input} />
          <label className="flex items-center gap-1.5 text-xs text-text-dim">
            <input type="range" min={0.8} max={5} step={0.1} value={exp.intro_seconds ?? 1.6} onChange={(e) => set({ intro_seconds: Number(e.target.value) })} aria-label="Intro length" className="w-20 accent-[var(--color-accent)]" />
            <span className="w-8 tabular-nums">{secs(exp.intro_seconds, 1.6)}s</span>
          </label>
        </div>
      </SwitchRow>
      <SwitchRow label="Outro" desc="An end card with a call to action." checked={!!exp.outro_card} onChange={(v) => set({ outro_card: v || undefined })}>
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Outro text" value={exp.outro_text ?? ''} placeholder="Follow for more" onChange={(e) => set({ outro_text: e.target.value })} className={input} />
          <input aria-label="Outro handle" value={exp.outro_handle ?? ''} placeholder="@yourhandle" onChange={(e) => set({ outro_handle: e.target.value })} className={input} />
          <label className="col-span-2 flex items-center gap-1.5 text-xs text-text-dim">Length
            <input type="range" min={1} max={6} step={0.1} value={exp.outro_seconds ?? 2} onChange={(e) => set({ outro_seconds: Number(e.target.value) })} aria-label="Outro length" className="flex-1 accent-[var(--color-accent)]" />
            <span className="w-8 tabular-nums">{secs(exp.outro_seconds, 2)}s</span>
          </label>
        </div>
      </SwitchRow>
      {(exp.intro_card || exp.outro_card) && (
        <div className="flex flex-wrap items-center gap-4 pt-2.5 text-xs text-text-dim">
          <label className="flex items-center gap-1.5">Text <input type="color" value={exp.card_text_color ?? '#FFFFFF'} onChange={(e) => set({ card_text_color: e.target.value })} aria-label="Card text colour" className="h-7 w-8 bg-transparent" /></label>
          {exp.outro_card && <label className="flex items-center gap-1.5">Handle <input type="color" value={exp.card_accent ?? '#FFD43B'} onChange={(e) => set({ card_accent: e.target.value })} aria-label="Handle colour" className="h-7 w-8 bg-transparent" /></label>}
          <label className="flex items-center gap-1.5">Darken video <input type="range" min={0} max={0.95} step={0.05} value={exp.card_dim ?? 0.64} onChange={(e) => set({ card_dim: Number(e.target.value) })} aria-label="Background darkness" className="w-24 accent-[var(--color-accent)]" /></label>
        </div>
      )}
    </div>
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
    <div role="radiogroup" aria-label="Which music each clip gets" className="flex flex-wrap gap-1.5">
      <button type="button" role="radio" aria-checked={exp.music_pick !== 'one'} onClick={() => set({ music_pick: undefined })} className={chip(exp.music_pick !== 'one')}>AI picks per clip</button>
      <button type="button" role="radio" aria-checked={exp.music_pick === 'one'} onClick={() => set({ music_pick: 'one' })} className={chip(exp.music_pick === 'one')}>Same for all</button>
    </div>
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
    <div className={cn('rounded-lg bg-warning/[.08] px-3 py-2 ring-1 ring-warning/25', className)} role="status">
      <p className="text-xs text-text-muted">
        <span className="font-semibold text-text">{info.name}</span> with {changes.length} {changes.length === 1 ? 'change' : 'changes'}: not the kit’s default settings
      </p>
      <p className="mt-0.5 truncate text-[11px] text-text-dim" title={changes.join(', ')}>{changes.join(' · ')}</p>
      <div className="mt-1.5 flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => void reset()} className="inline-flex items-center gap-1 text-xs font-medium text-text hover:text-accent disabled:opacity-50">
          <RotateCcw className="h-3 w-3" /> Back to the kit
        </button>
        {t && (
          <button type="button" disabled={busy} onClick={() => void save()} className="inline-flex items-center gap-1 text-xs font-medium text-text hover:text-accent disabled:opacity-50">
            <Save className="h-3 w-3" /> Save into “{t.name}”
          </button>
        )}
      </div>
    </div>
  );
}
