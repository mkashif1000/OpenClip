import { useState } from 'react';
import { Crop, FastForward } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
import { NumberControl } from '@/components/styles/EditorControls';
import { LayoutEditorModal, type Rect01 } from '@/components/edit/LayoutEditorModal';
import { formatAspect, type ClipData, type ClipEdits, type ExportSettings } from '@/types';
import { cn } from '@/lib/cn';
import { ColorField } from './controls';
import { FieldLabel, Pills, SettingGroup, Switch } from '@/components/ui/choice';
import { BROLL_TRANSITIONS, resolveOut, type BrollTransition } from '@viral-clipper/shared/rendering/brollFx';
import { BrollSourceList } from '@/components/broll/BrollSourcesEditor';
import { GradeTiles, TransitionTiles } from '@/components/edit/TransitionTiles';
import { KitMusicPanel } from '@/components/music/KitMusic';
import { KitSfxPanel } from '@/components/sfx/SoundPacks';
import { BrollFitRow, BrollRow, FadeRow, LayoutLookPanel, LoudnessRow, SwitchRow, SoundEffectsRow, SpeechCleanupRow } from '@/components/brandkit/KitPanels';
import { LayoutTile } from '@/components/layout/LayoutTile';
import { AUTO_LAYOUT_OPTIONS, autoLayoutChoices, autoLayoutPatch } from '@/lib/autoLayouts';
import { ModelNeeded } from '@/components/models/ModelControls';
import { FACE_MODEL } from '@/services/modelManager';

import type { StudioHistory } from './useStudioHistory';

type StudioLayout = 'standard' | 'boxed' | 'post' | 'split-2h' | 'gameplay';

const FIXED_NAMES: Record<string, string> = { 'split-2h': 'Stacked', gameplay: 'Gameplay' };
const isPostFrame = (f: string | undefined) => f === 'post-light' || f === 'post-dark';

/** The post card's defaults when it is first turned on. */
export const POST_DEFAULTS = (exp: Partial<ExportSettings>): Partial<ExportSettings> => ({
  frame: 'post-light', frame_name: exp.frame_name || 'Your Name', frame_handle: exp.frame_handle || 'yourhandle',
  box_width: 88, box_height: 46, box_y: 35, box_radius: 28,
});

/** Put every clip in one layout (the kit's layout is the clips' layout). */
export async function setAllClipsLayout(layout: NonNullable<ClipEdits['layout']>): Promise<void> {
  const { clips, updateClip } = useClipStore.getState();
  await Promise.all(clips.map((c) => updateClip(c.clip_id, { edits: { ...(c.edits ?? {}), layout, regionCrops: undefined, layoutRange: null, pipConfig: undefined } })));
}

export function LayoutPanel({
  history,
  clip,
  part,
  fallbackLayout,
  onLayoutPick,
}: {
  history: StudioHistory;
  clip: ClipData | null;
  /** Which slice of settings to render (Brand Kit splits them cleanly into Background, Layout, and Music & Sound). */
  part?: 'video' | 'frame' | 'sound' | 'broll';
  fallbackLayout?: NonNullable<ClipEdits['layout']>;
  onLayoutPick?: (layout: NonNullable<ClipEdits['layout']>) => void;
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
  const isPost = isPostFrame(exp.frame);
  const pickLayout = (id: StudioLayout) => {
    void applyToAll({ layout: id === 'post' ? 'boxed' : id, regionCrops: undefined, layoutRange: null, pipConfig: undefined }, `layout:${id}`);
  };
  const framed = rawLayout === 'boxed';
  const fixed = FIXED_NAMES[rawLayout];
  const split = rawLayout === 'split-2h';
  const frame = exp.frame ?? 'none';
  const auto = autoLayoutChoices(exp);
  const toggleAuto = (id: (typeof auto)[number]) => {
    const now = autoLayoutChoices(useStyleStore.getState().styles.export);
    setExp(autoLayoutPatch(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]), 'auto_layouts');
  };
  // "Video in a frame": the whole clip (the boxed layout) or only at the start (the opening card that grows).
  const frameMode: 'whole' | 'start' | null = framed ? 'whole' : exp.hook_card ? 'start' : null;
  const setFrameMode = (m: 'whole' | 'start' | null) => {
    if (m === 'whole') {
      setExp({ hook_card: false, ...(!exp.frame || exp.frame === 'none' ? { frame: 'blur' as const } : {}) }, 'frame');
      if (!framed) pickLayout('boxed');
    } else {
      setExp(m === 'start' ? { hook_card: true, hook_seconds: exp.hook_seconds ?? 0, hook_width: exp.hook_width ?? 94, hook_height: exp.hook_height ?? 52,
        hook_y: exp.hook_y ?? 24, hook_radius: exp.hook_radius ?? 10, hook_bg: exp.hook_bg ?? '#000000' } : { hook_card: false }, 'hook_card');
      if (framed) pickLayout('standard');
    }
  };
  const pickAround = (v: 'none' | 'blur' | 'color' | 'post') => {
    if (v === 'post') { if (!isPost) setExp(POST_DEFAULTS(exp), 'post'); }
    else setExp({ frame: v }, 'frame');
  };

  const openCrop = async () => {
    if (!project?.video_file?.path) return;
    const { opfsGetBlobUrl } = await import('@/services/opfs');
    setVideoUrl(await opfsGetBlobUrl(project.video_file.path));
    setCropOpen(true);
  };

  const soundSection = (
    <div className="space-y-8">
      <KitMusicPanel />

      <SettingGroup title="Sound effects">
        <SoundEffectsRow />
        <KitSfxPanel />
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
      <fieldset disabled={!exp.broll} aria-label="Automatic B-roll options" className={cn('m-0 min-w-0 space-y-8 border-0 p-0 transition-opacity', !exp.broll && 'opacity-40')}>
        {!exp.broll && <p className="-mb-4 text-xs text-text-muted">Turn on Add B-roll to change these. B-roll you add by hand is set up in the editor.</p>}
        <SettingGroup title="Where B-roll comes from" hint="Turn sources on or off, and move them up or down. The top one is tried first.">
          <BrollSourceList />
        </SettingGroup>
        <SettingGroup title="How B-roll looks" hint="For every clip. Each piece can still be changed in the editor.">
          <BrollLookSettings history={history} />
        </SettingGroup>
      </fieldset>
    </div>
  );


  return (
    <div className="space-y-8">
      <SettingGroup title="Layout" hint="Every clip starts with one person filling the screen. Turn on what your videos have: each clip switches by itself when more people or a screen show up, even mid-clip.">
        <fieldset disabled={framed} aria-label="Layouts" className={cn('m-0 min-w-0 space-y-4 border-0 p-0 transition-opacity', framed && 'opacity-40')}>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5">
            <LayoutTile id="fill" label="1 person" hint="Always on: one person fills the screen" on={!framed && !fixed}
              onClick={() => { if (fixed) pickLayout('standard'); }} />
            {AUTO_LAYOUT_OPTIONS.map((o) => (
              <LayoutTile key={o.id} id={o.id} label={o.label} hint={o.hint} on={!fixed && auto.includes(o.id)} onClick={() => toggleAuto(o.id)} />
            ))}
          </div>
          {fixed && (
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-xs leading-5 text-text-dim">Every clip is {fixed} all the way through (picked in the editor or by an older brand kit), so it doesn’t switch.</p>
              <button type="button" onClick={() => pickLayout('standard')}
                className="inline-flex h-9 items-center rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">Switch by themselves</button>
              {split && (
                <button type="button" onClick={() => void openCrop()} disabled={!project?.video_file}
                  className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-40">
                  <Crop className="h-3.5 w-3.5" aria-hidden="true" /> Choose who goes where
                </button>
              )}
            </div>
          )}
          {!fixed && auto.length > 0 && <ModelNeeded model={FACE_MODEL} />}
          {!fixed && <LayoutLookPanel />}
        </fieldset>
        {framed && <p className="text-xs leading-5 text-text-dim">The video is in a frame, so clips keep one layout. Pick “For a set time” under Video in a frame to use these.</p>}
      </SettingGroup>

      <SettingGroup title="Video in a frame" hint={!frameMode ? 'The video sits in a box with the title above it: for the whole video, or for a set time at the start.'
        : frameMode === 'whole' ? 'The video stays in a box with the title above it all the way through, so it keeps one layout.'
        : 'The video starts in a box under the title, then grows to full screen.'}
        control={<Switch label="Video in a frame" on={!!frameMode} onChange={(v) => setFrameMode(v ? 'whole' : null)} />}>
        {frameMode && <>
          <div><FieldLabel>How long</FieldLabel>
            <Pills label="How long the video is in a frame" value={frameMode} onChange={(v) => setFrameMode(v)}
              options={[{ value: 'whole', label: 'The whole video' }, { value: 'start', label: 'For a set time' }]} /></div>
        </>}
        {frameMode === 'whole' && <>
          <div><FieldLabel>Around the video</FieldLabel>
            <Pills label="Around the video" value={isPost ? 'post' : (frame as 'none' | 'blur' | 'color')} onChange={pickAround}
              options={[{ value: 'none', label: 'Plain' }, { value: 'blur', label: 'Blurred video' }, { value: 'color', label: 'Colour' }, { value: 'post', label: 'Social post' }]} /></div>
          {frame === 'color' && <ColorField label="Frame colour" value={exp.frame_bg ?? '#5B34F5'} onChange={(v) => setExp({ frame_bg: v })} />}
          {isPost && <PostCardFields exp={exp} set={(patch) => setExp(patch)} />}
          <NumberControl label="Box width" value={exp.box_width ?? 84} min={30} max={100} unit="%" onChange={(v) => setExp({ box_width: v })} />
          <NumberControl label="Box height" value={exp.box_height ?? 52} min={20} max={100} unit="%" onChange={(v) => setExp({ box_height: v })} />
          <NumberControl label="Height (from the top)" value={exp.box_y ?? 20} min={0} max={80} unit="%" onChange={(v) => setExp({ box_y: v })} />
          <NumberControl label="Rounded corners" value={exp.box_radius ?? 40} min={0} max={160} unit="px" onChange={(v) => setExp({ box_radius: v })} />
        </>}
        {frameMode === 'start' && <>
          <NumberControl label="Time in the frame (0 = until the first sentence ends)" value={exp.hook_seconds ?? 0} min={0} max={10} step={0.5} unit="s" onChange={(v) => setExp({ hook_seconds: v })} />
          <NumberControl label="Grow time" value={exp.hook_grow ?? 0.6} min={0.1} max={3} step={0.1} unit="s" onChange={(v) => setExp({ hook_grow: v === 0.6 ? undefined : v })} />
          <div><FieldLabel>How it grows</FieldLabel>
            <Pills label="How the card grows" value={exp.hook_ease ?? 'smooth'} onChange={(v) => setExp({ hook_ease: v === 'smooth' ? undefined : v })}
              options={[{ value: 'smooth', label: 'Smooth', title: 'Starts slow, speeds up, settles' }, { value: 'quick', label: 'Quick', title: 'Fast at first, then settles' }, { value: 'steady', label: 'Steady', title: 'The same speed all the way' }]} /></div>
          <div><FieldLabel>The title as it grows</FieldLabel>
            <Pills label="What the title does as the card grows" value={exp.hook_title_exit ?? 'slide'} onChange={(v) => setExp({ hook_title_exit: v === 'slide' ? undefined : v })}
              options={[{ value: 'slide', label: 'Slides up and fades' }, { value: 'fade', label: 'Fades' }, { value: 'stay', label: 'Stays' }]} /></div>
          <NumberControl label="Captions in the frame (from its top)" value={exp.hook_caption_y ?? 86} min={10} max={100} unit="%" onChange={(v) => setExp({ hook_caption_y: v === 86 ? undefined : v })} />
          <NumberControl label="Frame width" value={exp.hook_width ?? 94} min={40} max={100} unit="%" onChange={(v) => setExp({ hook_width: v })} />
          <NumberControl label="Frame height" value={exp.hook_height ?? 52} min={20} max={90} unit="%" onChange={(v) => setExp({ hook_height: v })} />
          <NumberControl label="Height (from the top)" value={exp.hook_y ?? 24} min={0} max={70} unit="%" onChange={(v) => setExp({ hook_y: v })} />
          <NumberControl label="Rounded corners" value={exp.hook_radius ?? 10} min={0} max={30} unit="%" onChange={(v) => setExp({ hook_radius: v })} />
          <ColorField label="Background" value={exp.hook_bg ?? '#000000'} onChange={(v) => setExp({ hook_bg: v })} />
        </>}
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

/** The social post card: light or dark, name, handle, badge. Shown in Layout (Video in a frame) and Text (Social post). */
export function PostCardFields({ exp, set }: { exp: ExportSettings; set: (patch: Partial<ExportSettings>) => void }) {
  const input = 'h-10 w-full min-w-0 rounded-lg bg-input px-3 text-[13px] text-text caret-accent outline-none ring-1 ring-white/[0.1] placeholder:text-text-dim focus:ring-white/30';
  return (
    <div className="space-y-4">
      <div><FieldLabel>Card</FieldLabel>
        <Pills label="Post card colour" value={exp.frame === 'post-dark' ? 'post-dark' : 'post-light'} onChange={(v) => set({ frame: v })}
          options={[{ value: 'post-light', label: 'Light' }, { value: 'post-dark', label: 'Dark' }]} /></div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block"><FieldLabel>Name</FieldLabel><input aria-label="Name on the post card" value={exp.frame_name ?? ''} placeholder="Your name" onChange={(e) => set({ frame_name: e.target.value })} className={input} /></label>
        <label className="block"><FieldLabel>Handle</FieldLabel><input aria-label="Handle on the post card" value={exp.frame_handle ?? ''} placeholder="yourhandle" onChange={(e) => set({ frame_handle: e.target.value.replace(/^@/, '') })} className={input} /></label>
      </div>
      <div className="flex items-center justify-between gap-3"><span className="text-[13px] text-text">Verified badge</span>
        <Switch label="Verified badge" on={!!exp.frame_verified} onChange={(v) => set({ frame_verified: v })} /></div>
      <p className="text-xs leading-5 text-text-dim">Each clip’s title is the post text, and your logo is the post’s picture.</p>
    </div>
  );
}
