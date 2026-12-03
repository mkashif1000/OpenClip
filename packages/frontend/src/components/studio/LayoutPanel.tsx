import { useState } from 'react';
import { Crop, FastForward } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
import { NumberControl } from '@/components/styles/EditorControls';
import { Select } from '@/components/ui/Select';
import { LayoutEditorModal, type Rect01 } from '@/components/edit/LayoutEditorModal';
import { formatAspect, type ClipData, type ClipEdits, type ExportSettings } from '@/types';
import { cn } from '@/lib/cn';
import { ColorField } from './controls';
import { FieldLabel, Pills, SettingGroup, Switch } from '@/components/ui/choice';
import type { ReactNode } from 'react';
import { BROLL_TRANSITIONS, resolveOut, type BrollTransition } from '@viral-clipper/shared/rendering/brollFx';
import { BrollSourceList } from '@/components/broll/BrollSourcesEditor';
import { GradeTiles, TransitionTiles } from '@/components/edit/TransitionTiles';
import { MUSIC_BEDS } from '@/data/musicBeds';
import { BrollFitRow, BrollRow, FadeRow, LoudnessRow, SwitchRow, MusicDuckRow, SoundEffectsRow, SpeechCleanupRow } from '@/components/brandkit/KitPanels';

import type { StudioHistory } from './useStudioHistory';

type StudioLayout = 'standard' | 'boxed' | 'post' | 'split-2h' | 'gameplay';

const LAYOUTS: Array<{ id: StudioLayout; label: string; hint: string }> = [
  { id: 'standard', label: 'Full frame', hint: 'Video fills the screen' },
  { id: 'boxed', label: 'Framed', hint: 'Video in a box, room for a title' },
  { id: 'post', label: 'Social post', hint: 'Inside a post card with your name' },
  { id: 'split-2h', label: 'Stacked', hint: 'Two speakers, one above the other' },
  { id: 'gameplay', label: 'Gameplay', hint: 'Face cam on top, the game below' },
];

function LayoutGlyph({ id }: { id: StudioLayout }) {
  return (
    <svg viewBox="0 0 18 32" className="h-9 w-5" aria-hidden="true">
      <rect x="0.75" y="0.75" width="16.5" height="30.5" rx="2.5" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1.5" />
      {id === 'standard' && <rect x="2.5" y="2.5" width="13" height="27" rx="1.2" fill="currentColor" />}
      {id === 'boxed' && <rect x="2.5" y="9" width="13" height="12" rx="1.5" fill="currentColor" />}
      {id === 'post' && <><circle cx="4.5" cy="5.5" r="1.6" fill="currentColor" /><rect x="7" y="4.5" width="7" height="1.2" rx="0.6" fill="currentColor" /><rect x="2.5" y="8" width="13" height="1.2" rx="0.6" fill="currentColor" fillOpacity="0.6" /><rect x="2.5" y="11" width="13" height="13" rx="1.5" fill="currentColor" /></>}
      {id === 'gameplay' && <><rect x="5" y="2.5" width="8" height="9" rx="1.2" fill="currentColor" fillOpacity="0.6" /><rect x="2.5" y="12.5" width="13" height="17" rx="1.2" fill="currentColor" /></>}
      {id === 'split-2h' && <><rect x="2.5" y="2.5" width="13" height="13" rx="1.2" fill="currentColor" /><rect x="2.5" y="16.5" width="13" height="13" rx="1.2" fill="currentColor" fillOpacity="0.6" /></>}
    </svg>
  );
}

export function LayoutPanel({
  history,
  clip,
  part,
  fallbackLayout,
  onLayoutPick,
  autoLayouts,
}: {
  history: StudioHistory;
  clip: ClipData | null;
  /** Which slice of settings to render (Brand Kit splits them cleanly into Background, Layout, and Music & Sound). */
  part?: 'video' | 'frame' | 'sound' | 'broll';
  fallbackLayout?: NonNullable<ClipEdits['layout']>;
  onLayoutPick?: (layout: NonNullable<ClipEdits['layout']>) => void;
  /** Shown right after the main layout (the Brand kit's automatic layouts). */
  autoLayouts?: ReactNode;
}) {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const clips = useClipStore((s) => s.clips);
  const updateClip = useClipStore((s) => s.updateClip);
  const project = useProjectStore((s) => s.currentProject);
  const [cropOpen, setCropOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const rawLayout = (clip?.edits?.layout ?? fallbackLayout ?? 'standard') as string;
  const setExp = (patch: Partial<ExportSettings>, key = Object.keys(patch).join()) => { history.record(`exp:${key}`); setExportSettings(patch); };

  const applyToAll = async (patch: Partial<ClipEdits>, key: string) => {
    history.record(key);
    if (patch.layout) onLayoutPick?.(patch.layout);
    await Promise.all(clips.map((c) => updateClip(c.clip_id, { edits: { ...(c.edits ?? {}), ...patch } })));
  };
  const isPost = exp.frame === 'post-light' || exp.frame === 'post-dark';
  const pickLayout = (id: StudioLayout) => {
    // "Social post" is the boxed layout with a post-card frame around it.
    if (id === 'post') {
      if (!isPost) setExp({ frame: 'post-light', frame_name: exp.frame_name || 'Your Name', frame_handle: exp.frame_handle || 'yourhandle',
        box_width: 88, box_height: 46, box_y: 35, box_radius: 28 }, 'post');
    } else if (id === 'boxed' && isPost) setExp({ frame: 'none' }, 'frame');
    void applyToAll({ layout: id === 'post' ? 'boxed' : id, regionCrops: undefined, layoutRange: null, pipConfig: undefined }, `layout:${id}`);
  };
  const layout = rawLayout === 'boxed' && isPost ? 'post' : rawLayout;
  const split = layout === 'split-2h';
  const frame = exp.frame ?? 'none';

  const openCrop = async () => {
    if (!project?.video_file?.path) return;
    const { opfsGetBlobUrl } = await import('@/services/opfs');
    setVideoUrl(await opfsGetBlobUrl(project.video_file.path));
    setCropOpen(true);
  };

  const soundSection = (
    <div className="space-y-8">
      <SettingGroup title="Built-in music" hint="Plays when you haven’t added a track of your own.">
        <Select ariaLabel="Built-in music" className="w-full max-w-[320px]" value={exp.music_bed ?? 'none'}
          onChange={(v) => setExp({ music_bed: v === 'none' ? undefined : v })}
          options={[{ value: 'none', label: 'No music' }, ...MUSIC_BEDS.map((b) => ({ value: b.id, label: b.name }))]} />
        {exp.music_bed && <>
          <NumberControl label="Music volume" value={Math.round((exp.music_bed_volume ?? 0.14) * 100)} min={2} max={60} unit="%" onChange={(v) => setExp({ music_bed_volume: v / 100 })} />
        </>}
        <MusicDuckRow />
      </SettingGroup>

      <SettingGroup title="Sound effects">
        <SoundEffectsRow />
      </SettingGroup>

      <SettingGroup title="Loudness and pacing">
        <div><LoudnessRow /></div>
        <div>
          <SpeechCleanupRow />
          <SwitchRow icon={FastForward} label="No gaps at all" desc="Joins every word to the next. Fast, but can feel rushed." checked={exp.pacing === 'gapless'} onChange={(v) => setExp({ pacing: v ? 'gapless' : undefined })} />
        </div>
      </SettingGroup>
    </div>
  );
  if (part === 'sound') return soundSection;

  if (part === 'broll') return (
    <div className="space-y-8">
      <SettingGroup title="Automatic B-roll" hint="The same switches as Auto edits.">
        <div><BrollRow /><BrollFitRow /></div>
      </SettingGroup>
      <SettingGroup title="Where B-roll comes from" hint="Turn sources on or off, and move them up or down. The top one is tried first.">
        <BrollSourceList />
      </SettingGroup>
      <SettingGroup title="How B-roll looks" hint="For every clip. Each piece can still be changed in the editor.">
        <BrollLookSettings history={history} />
      </SettingGroup>
    </div>
  );

  const input = 'h-10 w-full min-w-0 rounded-lg bg-input px-3 text-[13px] text-text caret-accent outline-none ring-1 ring-white/[0.1] placeholder:text-text-dim focus:ring-white/30';
  const current = LAYOUTS.find((l) => l.id === layout);

  return (
    <div className="space-y-8">
      <SettingGroup title="Layout" hint="How every clip starts. Its settings are right under it.">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2" role="radiogroup" aria-label="Layout">
          {LAYOUTS.map((l) => {
            const on = layout === l.id;
            return (
              <button key={l.id} type="button" role="radio" aria-checked={on} onClick={() => pickLayout(l.id)} title={l.hint}
                className={cn('flex flex-col items-center gap-1.5 rounded-lg px-1 py-2.5 ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                  on ? 'bg-accent/[0.06] text-accent ring-accent/70' : 'text-text-muted ring-white/[0.08] hover:text-text hover:ring-white/20')}>
                <LayoutGlyph id={l.id} />
                <span className={cn('text-xs font-semibold', on && 'text-text')}>{l.label}</span>
              </button>
            );
          })}
        </div>
        {current ? <p className="text-xs leading-5 text-text-dim">{current.label}: {current.hint.toLowerCase()}.</p>
          : <p className="text-xs leading-5 text-text-dim">This clip uses a layout set in the editor. Picking one here replaces it on every clip.</p>}

        {split && (
          <button type="button" onClick={() => void openCrop()} disabled={!project?.video_file}
            className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-40">
            <Crop className="h-3.5 w-3.5" aria-hidden="true" /> Choose who goes where
          </button>
        )}
        {layout === 'post' && <>
          <div><FieldLabel>Card</FieldLabel>
            <Pills label="Post card colour" value={frame === 'post-dark' ? 'post-dark' : 'post-light'} onChange={(v) => setExp({ frame: v })}
              options={[{ value: 'post-light', label: 'Light' }, { value: 'post-dark', label: 'Dark' }]} /></div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block"><FieldLabel>Name</FieldLabel><input aria-label="Name on the post card" value={exp.frame_name ?? ''} placeholder="Your name" onChange={(e) => setExp({ frame_name: e.target.value })} className={input} /></label>
            <label className="block"><FieldLabel>Handle</FieldLabel><input aria-label="Handle on the post card" value={exp.frame_handle ?? ''} placeholder="@handle" onChange={(e) => setExp({ frame_handle: e.target.value })} className={input} /></label>
          </div>
          <div className="flex items-center justify-between gap-3"><span className="text-[13px] text-text">Verified badge</span>
            <Switch label="Verified badge" on={!!exp.frame_verified} onChange={(v) => setExp({ frame_verified: v })} /></div>
          <p className="text-xs leading-5 text-text-dim">Each clip’s title is the post text, and your logo is the post’s picture.</p>
        </>}
        {layout === 'boxed' && <>
          <div><FieldLabel>Around the video</FieldLabel>
            <Pills label="Around the video" value={frame as 'none' | 'blur' | 'color'} onChange={(v) => setExp({ frame: v })}
              options={[{ value: 'none', label: 'Plain' }, { value: 'blur', label: 'Blurred video' }, { value: 'color', label: 'Colour' }]} /></div>
          {frame === 'color' && <ColorField label="Frame colour" value={exp.frame_bg ?? '#5B34F5'} onChange={(v) => setExp({ frame_bg: v })} />}
        </>}
        {(layout === 'boxed' || layout === 'post') && <>
          <NumberControl label="Box width" value={exp.box_width ?? 84} min={30} max={100} unit="%" onChange={(v) => setExp({ box_width: v })} />
          <NumberControl label="Box height" value={exp.box_height ?? 52} min={20} max={100} unit="%" onChange={(v) => setExp({ box_height: v })} />
          <NumberControl label="Height (from the top)" value={exp.box_y ?? 20} min={0} max={80} unit="%" onChange={(v) => setExp({ box_y: v })} />
          <NumberControl label="Rounded corners" value={exp.box_radius ?? 40} min={0} max={160} unit="px" onChange={(v) => setExp({ box_radius: v })} />
        </>}
      </SettingGroup>

      {autoLayouts}

      <SettingGroup title="Opening card" hint={layout === 'standard' ? 'The clip starts as a card under the title, then grows to full screen.' : 'Shows when the layout is Full frame.'}
        control={<Switch label="Opening card" on={!!exp.hook_card}
          onChange={(v) => setExp(v ? { hook_card: true, hook_seconds: exp.hook_seconds ?? 0, hook_width: exp.hook_width ?? 94, hook_height: exp.hook_height ?? 52,
            hook_y: exp.hook_y ?? 24, hook_radius: exp.hook_radius ?? 10, hook_bg: exp.hook_bg ?? '#000000' } : { hook_card: false }, 'hook_card')} />}>
        {exp.hook_card ? <>
          <NumberControl label="Grows after (0 = after the first sentence)" value={exp.hook_seconds ?? 0} min={0} max={10} step={0.5} unit="s" onChange={(v) => setExp({ hook_seconds: v })} />
          <NumberControl label="Grow time" value={exp.hook_grow ?? 0.6} min={0.1} max={3} step={0.1} unit="s" onChange={(v) => setExp({ hook_grow: v === 0.6 ? undefined : v })} />
          <div><FieldLabel>How it grows</FieldLabel>
            <Pills label="How the card grows" value={exp.hook_ease ?? 'smooth'} onChange={(v) => setExp({ hook_ease: v === 'smooth' ? undefined : v })}
              options={[{ value: 'smooth', label: 'Smooth', title: 'Starts slow, speeds up, settles' }, { value: 'quick', label: 'Quick', title: 'Fast at first, then settles' }, { value: 'steady', label: 'Steady', title: 'The same speed all the way' }]} /></div>
          <div><FieldLabel>The title as it grows</FieldLabel>
            <Pills label="What the title does as the card grows" value={exp.hook_title_exit ?? 'slide'} onChange={(v) => setExp({ hook_title_exit: v === 'slide' ? undefined : v })}
              options={[{ value: 'slide', label: 'Slides up and fades' }, { value: 'fade', label: 'Fades' }, { value: 'stay', label: 'Stays' }]} /></div>
          <NumberControl label="Captions in the card (from the card's top)" value={exp.hook_caption_y ?? 86} min={10} max={100} unit="%" onChange={(v) => setExp({ hook_caption_y: v === 86 ? undefined : v })} />
          <NumberControl label="Card width" value={exp.hook_width ?? 94} min={40} max={100} unit="%" onChange={(v) => setExp({ hook_width: v })} />
          <NumberControl label="Card height" value={exp.hook_height ?? 52} min={20} max={90} unit="%" onChange={(v) => setExp({ hook_height: v })} />
          <NumberControl label="Height (from the top)" value={exp.hook_y ?? 24} min={0} max={70} unit="%" onChange={(v) => setExp({ hook_y: v })} />
          <NumberControl label="Rounded corners" value={exp.hook_radius ?? 10} min={0} max={30} unit="%" onChange={(v) => setExp({ hook_radius: v })} />
          <ColorField label="Background" value={exp.hook_bg ?? '#000000'} onChange={(v) => setExp({ hook_bg: v })} />
        </> : null}
      </SettingGroup>

      <SettingGroup title="Frame rate" hint="Leave it like the video unless you need a fixed rate.">
        <Pills label="Frame rate" value={String(exp.frame_rate ?? 0) as '0' | '24' | '30' | '60'}
          onChange={(v) => setExp({ frame_rate: v === '0' ? undefined : (Number(v) as ExportSettings['frame_rate']) })}
          options={[{ value: '0', label: 'Like the video' }, { value: '24', label: '24 fps' }, { value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }]} />
      </SettingGroup>

      {split && clip && (
        <LayoutEditorModal
          open={cropOpen}
          layout="split-2h"
          videoUrl={videoUrl}
          previewSec={clip.start_time}
          sourceAspect={(project?.video_file?.width ?? 1280) / (project?.video_file?.height ?? 720)}
          outputAspect={formatAspect(exp.format)}
          initialCrops={clip.edits?.regionCrops as Rect01[] | undefined}
          clipDuration={clip.duration}
          initialRange={clip.edits?.layoutRange ?? null}
          onApply={(crops, range) => { void applyToAll({ regionCrops: crops, layoutRange: range }, 'crops'); setCropOpen(false); }}
          onClose={() => { setCropOpen(false); if (videoUrl) URL.revokeObjectURL(videoUrl); setVideoUrl(null); }}
        />
      )}
    </div>
  );
}

/**
 * How B-roll looks on every clip: where it goes, its effects in and out, its
 * colour. The brand kit's B-roll section and the editor's Transitions tool
 * both show this, so the choices match.
 */
export function BrollLookSettings({ history }: { history?: StudioHistory }) {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const setExp = (patch: Partial<ExportSettings>, key = Object.keys(patch).join()) => { history?.record(`exp:${key}`); setExportSettings(patch); };
  // Several B-roll effects, each piece picks one at random (lists start from the single choices).
  const mix = !!exp.broll_transition_mix;
  const pickedIn = exp.broll_transitions_in?.length ? exp.broll_transitions_in : [exp.broll_transition ?? 'fade'];
  const pickedOut = exp.broll_transitions_out?.length ? exp.broll_transitions_out : [resolveOut(exp.broll_transition, exp.broll_transition_out)];
  const setMix = (on: boolean) => setExp(on ? { broll_transition_mix: true, broll_transitions_in: pickedIn, broll_transitions_out: pickedOut } : { broll_transition_mix: undefined }, 'broll_transition_mix');
  const toggle = (key: 'broll_transitions_in' | 'broll_transitions_out', cur: BrollTransition[], v: BrollTransition) => {
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    if (next.length) setExp({ [key]: next }, key);
  };
  return (
    <div className="space-y-5">
      <div><FieldLabel>Where it goes</FieldLabel>
        <Pills label="Where new B-roll goes" value={(exp.broll_layout ?? 'full') as 'full' | 'split' | 'mix'} onChange={(v) => setExp({ broll_layout: v === 'full' ? undefined : v })}
          options={[{ value: 'full', label: 'Full screen' }, { value: 'split', label: 'Split screen' }, { value: 'mix', label: 'A mix' }]} /></div>
      {(exp.broll_layout === 'split' || exp.broll_layout === 'mix') && (
        <div className="flex items-center justify-between gap-3"><span className="text-[13px] text-text">Line between the halves</span>
          <Switch label="Line between the halves" on={!!exp.split_line_color} onChange={(v) => setExp({ split_line_color: v ? '#E0201B' : undefined })} /></div>
      )}
      {exp.split_line_color && (exp.broll_layout === 'split' || exp.broll_layout === 'mix') && <>
        <ColorField label="Line colour" value={exp.split_line_color} onChange={(v) => setExp({ split_line_color: v })} />
        <NumberControl label="Line thickness" value={exp.split_line_width ?? 8} min={2} max={40} unit="px" onChange={(v) => setExp({ split_line_width: v === 8 ? undefined : v }, 'split_line_width')} />
      </>}
      <div><FieldLabel>Effects</FieldLabel>
        <Pills label="How many effects" value={mix ? 'mix' : 'one'} onChange={(v) => setMix(v === 'mix')}
          options={[{ value: 'one', label: 'One effect' }, { value: 'mix', label: 'Several, picked at random' }]} />
        {mix && <p className="mt-2 text-xs leading-5 text-text-dim">Tick the effects to use. Each B-roll piece gets one of them at random.</p>}</div>
      <div><FieldLabel>Comes in with{mix && <span className="font-normal text-text-dim"> · {pickedIn.length} picked</span>}</FieldLabel>
        {mix
          ? <TransitionTiles dir="in" value={pickedIn[0]} options={BROLL_TRANSITIONS} picked={pickedIn} onPick={(v) => toggle('broll_transitions_in', pickedIn, v)} />
          : <TransitionTiles dir="in" value={exp.broll_transition ?? 'fade'} options={BROLL_TRANSITIONS} onPick={(v) => setExp({ broll_transition: v })} />}</div>
      <div><FieldLabel>Goes out with{mix && <span className="font-normal text-text-dim"> · {pickedOut.length} picked</span>}</FieldLabel>
        {mix
          ? <TransitionTiles dir="out" value={pickedOut[0]} options={BROLL_TRANSITIONS} picked={pickedOut} onPick={(v) => toggle('broll_transitions_out', pickedOut, v)} />
          : <TransitionTiles dir="out" value={resolveOut(exp.broll_transition, exp.broll_transition_out)} options={BROLL_TRANSITIONS} onPick={(v) => setExp({ broll_transition_out: v })} />}</div>
      <div><FieldLabel>Colour</FieldLabel>
        <GradeTiles value={exp.broll_grade ?? 'none'} onPick={(v) => setExp({ broll_grade: v === 'none' ? undefined : v })} /></div>
      <FadeRow />
    </div>
  );
}
