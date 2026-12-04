/**
 * Brand kit settings that appear in two places with the same controls:
 * the Brand kit page and the setup after uploading a video. Both edit the
 * open project's settings; the kit status line says when they differ from
 * the chosen kit.
 */

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { FieldLabel, Pills, SettingGroup, Switch } from '@/components/ui/choice';
import { NumberControl } from '@/components/styles/EditorControls';
import { ColorField } from '@/components/studio/controls';
import {
  RotateCcw, Save, ChevronDown, AudioWaveform, Scissors, Highlighter, Smile, Film, AudioLines, Blend, ZoomIn, Palette, Languages, Zap, Layers, Crosshair, ImagePlus, Loader2, Move, Check, Users, Crop, Volume2, Music2, ShieldAlert, ScanEye,
} from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { LayoutGlyph } from '@/components/edit/AutoLayoutPanel';
import { AUTO_LAYOUT_OPTIONS, autoLayoutChoices, autoLayoutPatch } from '@/lib/autoLayouts';
import { ModelNeeded } from '@/components/models/ModelControls';
import { FACE_MODEL, getSelectedObjectModel } from '@/services/modelManager';
import { templateDuck } from '@/lib/musicPlan';
import { Select } from '@/components/ui/Select';
import { FORMAT_PRESETS, type ExportSettings, type Template } from '@/types';
import { VIDEO_FILTERS, videoGradeFilter } from '@viral-clipper/shared/rendering/videoGrade';
import { TRANSLATE_TARGETS } from '@/services/translationService';
import { kitChanges, kitStyles, applyBrandKit, saveBrandKit, comparesEverything } from '@/lib/brandKit';
import { savedTemplates, appliedTemplateInfo } from '@/lib/applyTemplate';
import { cn } from '@/lib/cn';
import { cameraMode, cameraPatch, nearestZoomSize, ZOOM_SIZES, type CameraMode } from '@/lib/camera';

/** A switch with a name and one line on what it does. Big enough to tap. */
export function SwitchRow({ label, desc, checked, onChange, children, icon: Icon, control, disabled }: {
  label: string; desc?: string; checked: boolean; onChange: (v: boolean) => void; children?: ReactNode;
  icon?: React.ElementType;
  /** Greyed out while the setting it depends on is off (desc says which). */
  disabled?: boolean;
  /** The feature's options next to the switch: shown always, usable once the switch is on. */
  control?: ReactNode;
}) {
  const id = useId();
  const narrow = useContext(NarrowRows);
  const ctl = control && (
    <fieldset disabled={!checked || disabled} aria-label={`${label} options`} className={cn('m-0 min-w-0 border-0 p-0 transition-opacity', !checked && !disabled && 'pointer-events-none opacity-40', disabled && 'pointer-events-none')}>{control}</fieldset>
  );
  return (
    <div className={cn('@container border-b border-white/[0.06] py-3.5 transition-opacity last:border-0', disabled && 'opacity-40')}>
      <div className="flex items-center gap-3">
        <label htmlFor={id} className={cn('flex min-w-0 flex-1 items-center gap-3', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
          {Icon && <Icon aria-hidden className="h-[18px] w-[18px] shrink-0 text-text-muted" strokeWidth={1.8} />}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-text">{label}</span>
            {desc && <span className="mt-0.5 block text-xs leading-5 text-text-dim">{desc}</span>}
          </span>
        </label>
        {ctl && !narrow && <div className="hidden shrink-0 @lg:block">{ctl}</div>}
        <label className={cn('relative shrink-0', disabled ? 'cursor-not-allowed' : 'cursor-pointer')}>
          <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
          <span aria-hidden className={cn('relative block h-6 w-11 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent', checked ? 'bg-accent' : 'bg-white/15')}>
            <span className={cn('absolute left-0 top-0.5 h-5 w-5 rounded-full shadow transition-transform', checked ? 'translate-x-[22px] bg-[#16181d]' : 'translate-x-0.5 bg-white')} />
          </span>
        </label>
      </div>
      {ctl && <div className={cn('mt-3', !narrow && '@lg:hidden', Icon && 'pl-[30px]')}>{ctl}</div>}
      {checked && children && <div className={cn('mt-3', Icon && 'pl-[30px]')}>{children}</div>}
    </div>
  );
}

/** Where a change is recorded for Undo (the brand kit and the editor pass their history). */
export const ExportHistory = createContext<((key: string) => void) | null>(null);

export function useExport(): [ExportSettings, (p: Partial<ExportSettings>) => void] {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const record = useContext(ExportHistory);
  const set = (p: Partial<ExportSettings>) => { record?.(`exp:${Object.keys(p).join()}`); setExportSettings(p); };
  return [exp, set];
}


/** Row dropdowns: readable at a glance, same width so they line up. */
const DROP = 'h-9 w-[196px] max-w-full bg-white/[0.05] px-3 text-[13px] ring-white/[0.14] hover:bg-white/[0.08]';

/** A colour filter option: the look on a real shot, then its name. */
function FilterLook({ id, label }: { id: string; label: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/layouts/host-a.webp" alt="" loading="lazy" draggable={false}
        className="h-11 w-[72px] shrink-0 rounded-md object-cover ring-1 ring-white/10 [.ui-select_&]:h-6 [.ui-select_&]:w-9 [.ui-select_&]:rounded" style={{ filter: videoGradeFilter({ video_filter: id }) || undefined }} />
      <span className="truncate">{label}</span>
    </span>
  );
}

/**
 * A group of automatic edits that opens and closes like a dropdown. Closed, it
 * says which edits are on, so nothing is hidden behind it.
 */
function EditGroup({ title, on, children, defaultOpen }: { title: string; on: string[]; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const id = useId();
  return (
    <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.015]">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-text">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-text-dim">{on.length ? on.join(', ') : 'All off'}</span>
        </span>
        {on.length > 0 && <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-accent">{on.length} on</span>}
        <ChevronDown aria-hidden className={cn('h-4 w-4 shrink-0 text-text-muted transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && <div id={id} className="border-t border-white/[0.06] px-4 pb-1">{children}</div>}
    </section>
  );
}

function Group({ wide, title, on, children }: { wide?: boolean; title: string; on: string[]; children: ReactNode }) {
  return wide ? <EditGroup title={title} on={on}>{children}</EditGroup> : <SettingGroup title={title}>{children}</SettingGroup>;
}

const KEY_COLORS = [
  { value: '#FFD23F', name: 'Yellow' }, { value: '#3DDC84', name: 'Green' }, { value: '#FF4D4D', name: 'Red' },
  { value: '#4DA3FF', name: 'Blue' }, { value: '#C77DFF', name: 'Purple' }, { value: '#FF8A3D', name: 'Orange' },
];

const CUT_SOUND_OPTIONS = [
  { value: 'whoosh-fast-soft', label: 'Soft whoosh' }, { value: 'whoosh-medium-medium', label: 'Whoosh' }, { value: 'whoosh-fast-hard', label: 'Hard whoosh' },
  { value: 'swish-medium', label: 'Swish' }, { value: 'reverse-whoosh-short-soft', label: 'Reverse whoosh' }, { value: 'impact-light-firm', label: 'Light hit' }, { value: 'pop-small-in', label: 'Pop' },
];

/*
 * One row per automatic edit. These are the only controls for these settings:
 * the brand kit, the setup page, the editor and export all use them, so the
 * words, the options and what they change are the same everywhere.
 * `details` shows a row's finer settings (off on the setup page).
 */

export function ZoomRow({ details = true, perClip }: { details?: boolean; perClip?: ReactNode }) {
  const [exp, set] = useExport();
  const mode = cameraMode(exp);
  return (
    <SwitchRow icon={ZoomIn} label="Zoom in on moments" desc="Keeps a talking shot from sitting still." checked={mode !== 'off'}
      onChange={(v) => set(cameraPatch(v ? (exp.camera_style === 'punch' ? 'punch' : 'subtle') : 'off', exp))}
      control={<Pills label="Zoom style" value={mode === 'punch' ? 'punch' : 'subtle'} onChange={(v) => set(cameraPatch(v as CameraMode, exp))}
        options={[{ value: 'subtle', label: 'Gentle zooms' }, { value: 'punch', label: 'Punch-ins' }]} />}>
      {(details || perClip) && <div className="space-y-3">
        {details && mode === 'punch' && (
          <div><FieldLabel>How close</FieldLabel>
            <Pills label="How close the punch-ins go" value={nearestZoomSize(exp.punch_amount ?? 1.7) as string} onChange={(v) => set({ punch_amount: +v })}
              options={ZOOM_SIZES.map((z) => ({ value: z.value as string, label: z.label }))} /></div>
        )}
        {details && (
          <div className="flex items-center justify-between gap-3"><span className="text-[13px] text-text">Slow push-in inside each shot</span>
            <Switch label="Slow push-in inside each shot" on={!!exp.push_in} onChange={(v) => set({ push_in: v || undefined })} /></div>
        )}
        {perClip}
      </div>}
    </SwitchRow>
  );
}

export function ReactionRow() {
  const [exp, set] = useExport();
  return <SwitchRow icon={Users} label="Reaction shots" desc="Cuts to the listener now and then. Needs both people in the same shot." checked={!!exp.reaction_shots} onChange={(v) => set({ reaction_shots: v || undefined })} />;
}

export function BrollRow() {
  const [exp, set] = useExport();
  return (
    <SwitchRow icon={Film} label="Add B-roll" desc="Pictures and video that match what’s said, from your sources: your library, free photos, and stock video with a free key." checked={!!exp.broll} onChange={(v) => set({ broll: v || undefined })}
      control={<Pills label="How much B-roll" value={exp.broll_density ?? 'normal'} onChange={(v) => set({ broll: true, broll_density: v === 'normal' ? undefined : v })}
        options={[{ value: 'light', label: 'A little' }, { value: 'normal', label: 'Some' }, { value: 'dense', label: 'A lot' }]} />} />
  );
}

export function BrollFitRow() {
  const [exp, set] = useExport();
  const off = !exp.broll;
  return <SwitchRow icon={Crop} label="Frame B-roll on its subject" disabled={off}
    desc={off ? 'Turn on Add B-roll to use this. When a picture or video is a different shape, it is cropped around the face or the detail.' : 'When a picture or video is a different shape, it is cropped around the face or the detail. Crops you make by hand stay.'}
    checked={exp.broll_autocrop !== false} onChange={(v) => set({ broll_autocrop: v ? undefined : false })} />;
}

export function FadeRow() {
  const [exp, set] = useExport();
  return <SwitchRow icon={Blend} label="Fade to black" desc="At the start and end, and a short dip around B-roll." checked={!!exp.fade_transitions} onChange={(v) => set({ fade_transitions: v || undefined })} />;
}

export function SoundEffectsRow() {
  const [exp, set] = useExport();
  const all = !!exp.sfx_auto || !!exp.sound_effects;
  const on = all || !!exp.sfx_broll;
  const cut = exp.sfx_broll ?? 'whoosh-fast-soft';
  return (
    <SwitchRow icon={AudioLines} label="Sound effects" desc="Sounds that fit what’s said (money, a win, a mistake), pops on emojis, and a sound when B-roll or a zoom cuts in. Each one can be moved or removed in the editor’s Audio tool." checked={on}
      onChange={(v) => set(v ? { sfx_auto: true, sfx_broll: cut } : { sfx_auto: undefined, sound_effects: undefined, sfx_broll: undefined })}
      control={<Pills label="Which sounds" value={!on || all ? 'all' : 'cuts'}
        onChange={(v) => set(v === 'all' ? { sfx_auto: true, sfx_broll: cut } : { sfx_auto: undefined, sound_effects: undefined, sfx_broll: cut })}
        options={[{ value: 'all', label: 'All of them' }, { value: 'cuts', label: 'Only on B-roll cuts' }]} />}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-[13px] text-text">Sound when B-roll cuts in</span>
        <Select ariaLabel="Sound when B-roll cuts in" size="sm" className={DROP} value={cut}
          onChange={(v) => { set({ sfx_broll: v }); void import('@/lib/sfxSounds').then((m) => m.playSfx(v)); }} options={CUT_SOUND_OPTIONS} />
      </div>
    </SwitchRow>
  );
}

export function SpeechCleanupRow() {
  const [exp, set] = useExport();
  return (
    <SwitchRow icon={Scissors} label="Speech cleanup" desc="Cuts the silences between sentences, and if you like, “um”, “uh” and “you know”." checked={!!exp.remove_silences || !!exp.remove_filler_phrases}
      onChange={(v) => set(v ? { remove_silences: true } : { remove_silences: undefined, remove_filler_phrases: undefined })}
      control={<Pills label="What to cut" value={exp.remove_filler_phrases ? 'both' : 'pauses'}
        onChange={(v) => set({ remove_silences: true, remove_filler_phrases: v === 'both' || undefined })}
        options={[{ value: 'pauses', label: 'Pauses' }, { value: 'both', label: 'Pauses and filler words' }]} />} />
  );
}

export function CleanVoiceRow() {
  const [exp, set] = useExport();
  const cleanLevel = (exp.clean_noise ?? 50) <= 35 ? 'light' : (exp.clean_noise ?? 50) >= 70 ? 'strong' : 'normal';
  return (
    <SwitchRow icon={AudioWaveform} label="Clean up the voice" desc="Less background noise, clearer speech." checked={!!exp.clean_audio} onChange={(v) => set({ clean_audio: v || undefined })}
      control={<Pills label="How strong" value={cleanLevel} onChange={(v) => { const n = v === 'light' ? 30 : v === 'strong' ? 80 : 50; set({ clean_audio: true, clean_noise: n, clean_voice: n }); }}
        options={[{ value: 'light', label: 'Light' }, { value: 'normal', label: 'Normal' }, { value: 'strong', label: 'Strong' }]} />} />
  );
}

/** How loud clips are: one choice for the two old settings (even out, loud for Shorts). */
export function LoudnessRow() {
  const [exp, set] = useExport();
  const v = exp.loudness === 'shorts' ? 'shorts' : exp.normalize_audio ? 'even' : 'off';
  return (
    <SwitchRow icon={Volume2} label="Even out loudness" desc="Matches the volume social apps expect, so clips aren’t too quiet or too loud." checked={v !== 'off'}
      onChange={(on) => set(on ? { normalize_audio: true, loudness: undefined } : { normalize_audio: undefined, loudness: undefined })}
      control={<Pills label="How loud" value={v === 'shorts' ? 'shorts' : 'even'}
        onChange={(x) => set(x === 'shorts' ? { normalize_audio: true, loudness: 'shorts' } : { normalize_audio: true, loudness: undefined })}
        options={[{ value: 'even', label: 'Natural' }, { value: 'shorts', label: 'Loud, for Shorts' }]} />} />
  );
}

/** Background music drops while someone talks. */
export function MusicDuckRow() {
  const [exp, set] = useExport();
  const level = templateDuck(exp);
  const clips = useClipStore((st) => st.clips);
  const own = clips.filter((c) => c.edits?.music?.duck);
  const useForAll = () => {
    for (const c of own) {
      const { duck: _d, ...rest } = c.edits!.music!;
      void useClipStore.getState().updateClipEdits(c.clip_id, { music: Object.keys(rest).length ? rest : undefined });
    }
  };
  return (
    <SwitchRow icon={Music2} label="Lower the music while someone talks" desc="The music drops under speech and comes back in the pauses." checked={level !== 'off'}
      onChange={(on) => set({ music_duck: on ? 'medium' : undefined })}
      control={<Pills label="How much to lower the music" value={level === 'off' ? 'medium' : level} onChange={(x) => set({ music_duck: x })}
        options={[{ value: 'light', label: 'A little' }, { value: 'medium', label: 'Some' }, { value: 'strong', label: 'A lot' }]} />}>
      {own.length > 0 && (
        <p className="text-xs text-text-dim">
          {own.length === 1 ? '1 clip has its own setting' : `${own.length} clips have their own setting`} from the editor.{' '}
          <button type="button" onClick={useForAll} className="text-text-muted underline underline-offset-2 hover:text-text">Use this for all clips</button>
        </p>
      )}
    </SwitchRow>
  );
}

export function CensorRow() {
  const [exp, set] = useExport();
  return (
    <SwitchRow icon={ShieldAlert} label="Censor swear words" desc="Masks them in captions, the title and caption files, e.g. “f***”." checked={!!exp.censor_captions}
      onChange={(v) => set({ censor_captions: v || undefined, ...(v ? {} : { censor_bleep: undefined }) })}>
      <div className="flex items-center justify-between gap-3"><span className="text-[13px] text-text">Bleep them in the audio too</span>
        <Switch label="Bleep them in the audio too" on={!!exp.censor_bleep} onChange={(v) => set({ censor_bleep: v || undefined })} /></div>
    </SwitchRow>
  );
}

export function SubjectRow() {
  const [exp, set] = useExport();
  const model = getSelectedObjectModel();
  return (
    <SwitchRow icon={ScanEye} label="Follow things that aren’t faces" desc={`For pets, products, sports or someone facing away. Slower: a ${model.sizeMB} MB model, a few more seconds per clip.`}
      checked={!!exp.subject_tracking} onChange={(v) => set({ subject_tracking: v || undefined })}>
      <ModelNeeded model={model} />
    </SwitchRow>
  );
}

/** Rows stack their dropdown under the label in narrow panels (the editor's side panel). */
const NarrowRows = createContext(false);

/**
 * Automatic edits made to every clip. The same rows on the brand kit, the
 * setup page (`wide`: grouped, no finer settings) and the editor (`editor`:
 * narrow, with this clip's own hook and punch-ins under their switches).
 */
export function AutoEditsPanel({ wide, narrow, editor }: {
  wide?: boolean;
  /** A narrow column (export page): dropdowns under the labels, translation shown by the page itself. */
  narrow?: boolean;
  editor?: { hook?: ReactNode; zoom?: ReactNode; onAutoHook?: (on: boolean) => void };
} = {}) {
  const [exp, set] = useExport();
  const filter = exp.video_filter && exp.video_filter !== 'none' ? exp.video_filter : null;
  const trackMode = (exp.face_tracking_mode ?? 'smart') as 'smart' | 'rapid' | 'active';
  const kwColor = useStyleStore((s) => s.styles.subtitle.keyword_color) ?? '#FFD23F';
  const setSub = useStyleStore((s) => s.setSubtitleStyle);
  const lbl = (on: Array<[unknown, string]>) => on.filter(([v]) => !!v).map(([, l]) => l);
  const zoom = cameraMode(exp);
  const onStory = lbl([[exp.auto_hook, 'Auto hook'], [exp.narrative_clip, 'Join the best parts']]);
  const onCamera = lbl([[exp.face_tracking !== false, 'Follow the speaker'], [zoom !== 'off', zoom === 'punch' ? 'Punch-ins' : 'Zoom'], [exp.reaction_shots, 'Reaction shots'], [filter, VIDEO_FILTERS.find((f) => f.id === filter)?.label ?? 'Colour filter'], [exp.broll, 'B-roll'], [exp.broll_autocrop !== false, 'B-roll framed'], [exp.fade_transitions, 'Fade to black']]);
  const onSound = lbl([[exp.clean_audio, 'Clean voice'], [exp.remove_silences || exp.remove_filler_phrases, 'Speech cleanup'], [exp.normalize_audio || exp.loudness === 'shorts', 'Even loudness'], [exp.sfx_auto || exp.sound_effects || exp.sfx_broll, 'Sound effects']]);
  const onCaption = lbl([[exp.keyword_highlight, 'Highlight key words'], [exp.auto_emoji, 'Emojis'], [exp.censor_captions, 'Censor'], [exp.auto_translate, 'Translate']]);
  const details = !wide;
  return (
    <NarrowRows.Provider value={!!editor || !!narrow}>
    <div className={cn(wide ? 'space-y-3' : editor || narrow ? 'space-y-6' : 'space-y-8', !wide && !editor && !narrow && 'max-w-[640px]')}>
      <Group wide={wide} title="Story" on={onStory}>
        <div>
          <SwitchRow icon={Zap} label="Auto hook" desc="If a clip opens slowly, its best moment is moved to the start." checked={!!exp.auto_hook}
            onChange={(v) => { set({ auto_hook: v || undefined }); editor?.onAutoHook?.(v); }}>{editor?.hook}</SwitchRow>
          {/* Used when clips are found, so it isn't offered for a clip that already exists. */}
          {!editor && <SwitchRow icon={Layers} label="Join the best parts" desc="Drops filler sentences and joins parts from anywhere in the video into one story, when clips are found." checked={!!exp.narrative_clip} onChange={(v) => set({ narrative_clip: v || undefined })} />}
        </div>
      </Group>

      <Group wide={wide} title="Camera and look" on={onCamera}>
        <div>
          <SwitchRow icon={Crosshair} label="Follow the speaker" desc="Keeps the person talking in frame." checked={exp.face_tracking !== false} onChange={(v) => set({ face_tracking: v })}
            control={<Select ariaLabel="How the camera follows" size="sm" className={DROP} value={trackMode} onChange={(v) => set({ face_tracking: true, face_tracking_mode: v })}
              options={[{ value: 'smart', label: 'Smooth' }, { value: 'rapid', label: 'Locked on' }, { value: 'active', label: 'Switch speakers' }]} />} />
          <ZoomRow details={details} perClip={editor?.zoom} />
          <ReactionRow />
          <SwitchRow icon={Palette} label="Colour filter" desc="One colour look on every clip." checked={!!filter} onChange={(v) => set({ video_filter: v ? 'vivid' : undefined })}
            control={<Select ariaLabel="Colour filter" size="sm" className={DROP} value={filter ?? 'vivid'} onChange={(v) => set({ video_filter: v })}
              options={VIDEO_FILTERS.filter((f) => f.id !== 'none').map((f) => ({ value: f.id, text: f.label, label: <FilterLook id={f.id} label={f.label} /> }))} />} />
          <BrollRow />
          <BrollFitRow />
          <FadeRow />
          {details && <SubjectRow />}
        </div>
      </Group>

      <Group wide={wide} title="Sound and pacing" on={onSound}>
        <div>
          <CleanVoiceRow />
          <SpeechCleanupRow />
          <LoudnessRow />
          <SoundEffectsRow />
        </div>
      </Group>

      <Group wide={wide} title="Caption extras" on={onCaption}>
        <div>
          <SwitchRow icon={Highlighter} label="Highlight key words" desc="Colours the important words." checked={!!exp.keyword_highlight} onChange={(v) => set({ keyword_highlight: v || undefined })}
            control={<Select ariaLabel="Highlight colour" size="sm" className={DROP} value={KEY_COLORS.some((c) => c.value === kwColor.toUpperCase()) ? kwColor.toUpperCase() : '#FFD23F'}
              onChange={(v) => { setSub({ keyword_color: v }); set({ keyword_highlight: true }); }}
              options={KEY_COLORS.map((c) => ({ value: c.value, text: c.name, label: <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full ring-1 ring-white/20" style={{ background: c.value }} />{c.name}</span> }))} />} />
          <SwitchRow icon={Smile} label="Emojis" desc="An emoji pops above the captions on matching words." checked={!!exp.auto_emoji} onChange={(v) => set({ auto_emoji: v || undefined })} />
          <CensorRow />
          {!editor && !narrow && (
            <SwitchRow icon={Languages} label="Translate" desc="Captions in another language, translated on this computer." checked={!!exp.auto_translate} onChange={(v) => set({ auto_translate: v ? 'es' : undefined })}
              control={<Select ariaLabel="Translate captions into" size="sm" className={DROP} value={exp.auto_translate ?? 'es'} onChange={(v) => set({ auto_translate: v })}
                options={TRANSLATE_TARGETS.map((l) => ({ value: l.code, label: l.name }))} />} />
          )}
        </div>
      </Group>
    </div>
    </NarrowRows.Provider>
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
      {(people || screen) && (
        <div className="flex items-center justify-between gap-3">
          <span className="min-w-0"><span className="block text-[13px] text-text">Captions in the middle while split</span>
            <span className="block text-xs leading-5 text-text-dim">Moves the captions to the seam between the two halves.</span></span>
          <Switch label="Captions in the middle while split" on={!!exp.auto_split_center_captions} onChange={(v) => set({ auto_split_center_captions: v || undefined })} />
        </div>
      )}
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

const CHIP = 'inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const CHIP_ON = 'bg-accent/[0.08] text-text ring-accent/70';
const CHIP_OFF = 'text-text-muted ring-white/[0.1] hover:text-text hover:ring-white/25';

/** The size of the clips: one shape. The preview takes it straight away. */
export function SizeTiles({ compact }: { compact?: boolean } = {}) {
  const [exp, set] = useExport();
  const main = !exp.format || exp.format === 'vertical_9_16' || exp.format === 'tiktok' || exp.format === 'instagram_reels' ? 'match_source' : exp.format;
  const chosen = [main];
  const toggle = (id: string) => {
    const p = FORMAT_PRESETS[id];
    const extras = exp.extra_formats?.filter((x) => x !== id);
    set({ format: id, ...(p ? { width: p.width, height: p.height } : {}), extra_formats: extras?.length ? extras : undefined });
  };
  if (compact) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Clip size">
          {SHAPES.map((s) => {
            const on = chosen.includes(s.id);
            const [w, h] = s.label.split(':').map(Number);
            return (
              <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => toggle(s.id)}
                className={cn(CHIP, on ? CHIP_ON : CHIP_OFF)}>
                <span aria-hidden className={cn('rounded-[2px] border-[1.5px]', on ? 'border-accent' : 'border-current')} style={{ width: 13 * Math.min(1, w / h), height: 13 * Math.min(1, h / w) }} />
                <span className="font-semibold tabular-nums">{s.label}</span>
                <span className="font-normal text-text-dim">{s.hint}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Clip size">
        {SHAPES.map((s) => {
          const on = chosen.includes(s.id);
          const [w, h] = s.label.split(':').map(Number);
          return (
            <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => toggle(s.id)} title={s.hint}
              className={cn('flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                on ? 'bg-accent/[0.06] text-text ring-accent/70' : 'text-text-muted ring-white/[0.08] hover:text-text hover:ring-white/20')}>
              <span aria-hidden className={cn('rounded-[3px] border-[1.5px]', on ? 'border-accent' : 'border-current')} style={{ width: 20 * Math.min(1, w / h), height: 20 * Math.min(1, h / w) }} />
              <span className="text-xs font-semibold tabular-nums">{s.label}</span>
              <span className="text-[11px] text-text-dim">{s.hint}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Which layouts your videos have; every clip switches between them by itself. */
export function AutoLayoutTiles({ compact }: { compact?: boolean } = {}) {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const list = autoLayoutChoices(exp);
  const toggle = (id: (typeof list)[number]) => {
    const now = autoLayoutChoices(useStyleStore.getState().styles.export);
    setExportSettings(autoLayoutPatch(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  };
  if (compact) {
    return (
      <div className="space-y-3">
        <div role="group" aria-label="Layouts your videos have" className="flex flex-wrap gap-2">
          {AUTO_LAYOUT_OPTIONS.map((o) => {
            const on = list.includes(o.id);
            return (
              <button key={o.id} type="button" aria-pressed={on} title={o.hint} onClick={() => toggle(o.id)} className={cn(CHIP, on ? CHIP_ON : CHIP_OFF)}>
                <LayoutGlyph id={o.id} className={cn('w-3', on ? 'text-accent' : 'text-text-muted')} />
                {o.label}
                {on && <Check className="h-3.5 w-3.5 text-accent" aria-hidden />}
              </button>
            );
          })}
        </div>
        {list.length > 0 && <ModelNeeded model={FACE_MODEL} />}
      </div>
    );
  }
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
      <div><FieldLabel>Size</FieldLabel><SizeTiles /></div>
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
