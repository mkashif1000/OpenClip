import { useState } from 'react';
import { Crop } from 'lucide-react';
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

/** Transition sounds offered for B-roll cuts (from the SFX library). */
const CUT_SOUNDS = [
  { value: 'whoosh-fast-soft', label: 'Soft whoosh' }, { value: 'whoosh-medium-medium', label: 'Whoosh' },
  { value: 'whoosh-fast-hard', label: 'Hard whoosh' }, { value: 'swish-medium', label: 'Swish' },
  { value: 'reverse-whoosh-short-soft', label: 'Reverse whoosh' }, { value: 'impact-light-firm', label: 'Light hit' },
  { value: 'pop-small-in', label: 'Pop' },
];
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
          <div className="flex items-center justify-between gap-3"><span className="text-[13px] text-text">Lower the music while someone talks</span>
            <Switch label="Lower the music while someone talks" on={!!exp.music_duck} onChange={(v) => setExp({ music_duck: v || undefined })} /></div>
        </>}
      </SettingGroup>

      <SettingGroup title="Sound effects">
        <div className="flex items-start justify-between gap-3">
          <span><span className="block text-[13px] text-text">Pops and whooshes</span><span className="block text-xs leading-5 text-text-dim">A pop on each emoji and a whoosh on zoom-ins.</span></span>
          <Switch label="Pops and whooshes" on={!!exp.sfx_auto} onChange={(v) => setExp({ sfx_auto: v || undefined })} />
        </div>
        <label className="block">
          <FieldLabel>Sound when B-roll cuts in (you hear it when you pick one)</FieldLabel>
          <Select ariaLabel="Sound on B-roll cuts" className="w-full max-w-[320px]" value={exp.sfx_broll ?? 'none'}
            onChange={(v) => { setExp({ sfx_broll: v === 'none' ? undefined : v }); if (v !== 'none') void import('@/lib/sfxSounds').then((m) => m.playSfx(v)); }}
            options={[{ value: 'none', label: 'No sound' }, ...CUT_SOUNDS]} />
        </label>
      </SettingGroup>

      <SettingGroup title="Loudness and pacing">
        <div><FieldLabel>Loudness</FieldLabel>
          <Pills label="Loudness" value={(exp.loudness ?? 'standard') as 'standard' | 'shorts'} onChange={(v) => setExp({ loudness: v })}
            options={[{ value: 'standard', label: 'Natural' }, { value: 'shorts', label: 'Loud, for Shorts' }]} /></div>
        <div className="flex items-start justify-between gap-3">
          <span><span className="block text-[13px] text-text">Cut every pause</span><span className="block text-xs leading-5 text-text-dim">No gaps at all between words. Fast, but can feel rushed.</span></span>
          <Switch label="Cut every pause" on={exp.pacing === 'gapless'} onChange={(v) => setExp({ pacing: v ? 'gapless' : undefined })} />
        </div>
      </SettingGroup>
    </div>
  );
  if (part === 'sound') return soundSection;

  // Several B-roll effects, each piece picks one at random (lists start from the single choices).
  const mix = !!exp.broll_transition_mix;
  const pickedIn = exp.broll_transitions_in?.length ? exp.broll_transitions_in : [exp.broll_transition ?? 'fade'];
  const pickedOut = exp.broll_transitions_out?.length ? exp.broll_transitions_out : [resolveOut(exp.broll_transition, exp.broll_transition_out)];
  const setMix = (on: boolean) => setExp(on ? { broll_transition_mix: true, broll_transitions_in: pickedIn, broll_transitions_out: pickedOut } : { broll_transition_mix: undefined }, 'broll_transition_mix');
  const toggle = (key: 'broll_transitions_in' | 'broll_transitions_out', cur: BrollTransition[], v: BrollTransition) => {
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    if (next.length) setExp({ [key]: next }, key);
  };
  if (part === 'broll') return (
    <div className="space-y-8">
      <SettingGroup title="Where B-roll comes from" hint="Turn sources on or off, and move them up or down. The top one is tried first.">
        <BrollSourceList />
      </SettingGroup>
      <SettingGroup title="B-roll" hint="How new B-roll looks on every clip. Each piece can still be changed in the editor.">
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
        <div><FieldLabel>How much the AI adds</FieldLabel>
          <Pills label="How much AI B-roll" value={(exp.broll_density ?? 'normal') as 'light' | 'normal' | 'dense'} onChange={(v) => setExp({ broll_density: v })}
            options={[{ value: 'light', label: 'A little' }, { value: 'normal', label: 'Normal' }, { value: 'dense', label: 'A lot' }]} /></div>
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
        <div className="flex items-start justify-between gap-3">
          <span><span className="block text-[13px] text-text">Fade to black</span><span className="block text-xs leading-5 text-text-dim">At the start and end of each clip, and a short dip around B-roll.</span></span>
          <Switch label="Fade to black" on={!!exp.fade_transitions} onChange={(v) => setExp({ fade_transitions: v || undefined })} />
        </div>
      </SettingGroup>
    </div>
  );

  const camera = (exp.camera_style === 'punch' ? 'punch' : exp.auto_zoom ? 'subtle' : 'off') as 'off' | 'subtle' | 'punch';
  const input = 'h-10 w-full min-w-0 rounded-lg bg-input px-3 text-[13px] text-text caret-accent outline-none ring-1 ring-white/[0.1] placeholder:text-text-dim focus:ring-white/30';

  return (
    <div className="space-y-8">
      <SettingGroup title="Main layout" hint="How every clip starts. The automatic layouts below take over when more people or a screen show up.">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Main layout">
          {LAYOUTS.map((l) => (
            <button key={l.id} type="button" role="radio" aria-checked={layout === l.id} onClick={() => pickLayout(l.id)}
              className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-left ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                layout === l.id ? 'bg-accent/[0.06] text-accent ring-accent/70' : 'text-text-muted ring-white/[0.08] hover:text-text hover:ring-white/20')}>
              <LayoutGlyph id={l.id} />
              <span className="min-w-0">
                <span className={cn('block text-[13px] font-semibold', layout === l.id ? 'text-text' : '')}>{l.label}</span>
                <span className="block text-xs leading-4 text-text-dim">{l.hint}</span>
              </span>
            </button>
          ))}
        </div>
        {!['standard', 'boxed', 'post', 'split-2h', 'gameplay'].includes(layout) && (
          <p className="text-xs text-text-dim">This clip uses a layout set in the editor. Picking one here replaces it on every clip.</p>
        )}
        {split && (
          <button type="button" onClick={() => void openCrop()} disabled={!project?.video_file}
            className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-40">
            <Crop className="h-3.5 w-3.5" aria-hidden="true" /> Choose who goes where
          </button>
        )}
        {(layout === 'boxed' || layout === 'post') && (
          <div className="space-y-4 rounded-xl border border-white/[0.07] p-4">
            {layout === 'post' ? <>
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
            </> : <>
              <div><FieldLabel>Around the video</FieldLabel>
                <Pills label="Around the video" value={frame as 'none' | 'blur' | 'color'} onChange={(v) => setExp({ frame: v })}
                  options={[{ value: 'none', label: 'Plain' }, { value: 'blur', label: 'Blurred video' }, { value: 'color', label: 'Colour' }]} /></div>
              {frame === 'color' && <ColorField label="Frame colour" value={exp.frame_bg ?? '#5B34F5'} onChange={(v) => setExp({ frame_bg: v })} />}
            </>}
            <NumberControl label="Box width" value={exp.box_width ?? 84} min={30} max={100} unit="%" onChange={(v) => setExp({ box_width: v })} />
            <NumberControl label="Box height" value={exp.box_height ?? 52} min={20} max={100} unit="%" onChange={(v) => setExp({ box_height: v })} />
            <NumberControl label="Height (from the top)" value={exp.box_y ?? 20} min={0} max={80} unit="%" onChange={(v) => setExp({ box_y: v })} />
            <NumberControl label="Rounded corners" value={exp.box_radius ?? 40} min={0} max={160} unit="px" onChange={(v) => setExp({ box_radius: v })} />
          </div>
        )}
      </SettingGroup>

      {autoLayouts}

      {layout === 'standard' && (
        <SettingGroup title="Camera" hint="Movement on the speaker, so a talking shot doesn’t sit still.">
          <Pills label="Zoom on the speaker" value={camera}
            onChange={(v) => setExp(v === 'off' ? { auto_zoom: false, camera_style: undefined } : v === 'subtle' ? { auto_zoom: true, camera_style: 'subtle' } : { camera_style: 'punch', punch_amount: exp.punch_amount ?? 1.7 }, 'camera')}
            options={[{ value: 'off', label: 'Still' }, { value: 'subtle', label: 'Gentle zooms' }, { value: 'punch', label: 'Punch-ins' }]} />
          {camera === 'punch' && <>
            <NumberControl label="Close-up size" value={Math.round((exp.punch_amount ?? 1.7) * 100)} min={130} max={220} step={5} unit="%" onChange={(v) => setExp({ punch_amount: v / 100 })} />
            <p className="text-xs leading-5 text-text-dim">Cuts between a wide shot and a close-up on line changes and key words, like a two-camera edit. Big close-ups look soft on 1080p videos.</p>
          </>}
          {camera !== 'off' && (
            <div className="flex items-center justify-between gap-3"><span className="text-[13px] text-text">Slow push-in inside each shot</span>
              <Switch label="Slow push-in inside each shot" on={!!exp.push_in} onChange={(v) => setExp({ push_in: v || undefined })} /></div>
          )}
          <div className="flex items-start justify-between gap-3">
            <span><span className="block text-[13px] text-text">Reaction shots</span><span className="block text-xs leading-5 text-text-dim">Cuts to the listener now and then. Needs both people in the same shot; shows in the export.</span></span>
            <Switch label="Reaction shots" on={!!exp.reaction_shots} onChange={(v) => setExp({ reaction_shots: v || undefined })} />
          </div>
        </SettingGroup>
      )}

      {layout === 'standard' && (
        <SettingGroup title="Opening card" hint="Start in a card under the title, then grow to full screen."
          control={<Switch label="Opening card" on={!!exp.hook_card}
            onChange={(v) => setExp(v ? { hook_card: true, hook_seconds: exp.hook_seconds ?? 0, hook_width: exp.hook_width ?? 94, hook_height: exp.hook_height ?? 52,
              hook_y: exp.hook_y ?? 24, hook_radius: exp.hook_radius ?? 10, hook_bg: exp.hook_bg ?? '#000000' } : { hook_card: false }, 'hook_card')} />}>
          {exp.hook_card ? <>
            <NumberControl label="Grows after (0 = after the first sentence)" value={exp.hook_seconds ?? 0} min={0} max={10} step={0.5} unit="s" onChange={(v) => setExp({ hook_seconds: v })} />
            <NumberControl label="Card width" value={exp.hook_width ?? 94} min={40} max={100} unit="%" onChange={(v) => setExp({ hook_width: v })} />
            <NumberControl label="Card height" value={exp.hook_height ?? 52} min={20} max={90} unit="%" onChange={(v) => setExp({ hook_height: v })} />
            <NumberControl label="Height (from the top)" value={exp.hook_y ?? 24} min={0} max={70} unit="%" onChange={(v) => setExp({ hook_y: v })} />
            <NumberControl label="Rounded corners" value={exp.hook_radius ?? 10} min={0} max={30} unit="%" onChange={(v) => setExp({ hook_radius: v })} />
            <ColorField label="Background" value={exp.hook_bg ?? '#000000'} onChange={(v) => setExp({ hook_bg: v })} />
          </> : null}
        </SettingGroup>
      )}

      <SettingGroup title="Frame rate" hint="Leave it like the video unless you need a fixed rate.">
        <Pills label="Frame rate" value={String(exp.frame_rate ?? 0) as '0' | '24' | '30'}
          onChange={(v) => setExp({ frame_rate: v === '0' ? undefined : (Number(v) as ExportSettings['frame_rate']) })}
          options={[{ value: '0', label: 'Like the video' }, { value: '24', label: '24 fps (film)' }, { value: '30', label: '30 fps' }]} />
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
