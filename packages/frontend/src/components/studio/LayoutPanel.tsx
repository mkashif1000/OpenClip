import { useState } from 'react';
import { Crop } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
import { NumberControl, Toggle } from '@/components/styles/EditorControls';
import { LayoutEditorModal, type Rect01 } from '@/components/edit/LayoutEditorModal';
import { FORMAT_PRESETS, formatAspect, type ClipData, type ClipEdits, type ExportSettings } from '@/types';
import { cn } from '@/lib/cn';
import { Chips, ColorField, Section, Segmented } from './controls';
import { BROLL_TRANSITIONS, resolveOut } from '@viral-clipper/shared/rendering/brollFx';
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

const SHAPES = [
  { value: 'match_source', label: '9:16' },
  { value: 'portrait_4_5', label: '4:5' },
  { value: 'square', label: '1:1' },
  { value: 'horizontal', label: '16:9' },
];

export function LayoutPanel({ history, clip, part }: { history: StudioHistory; clip: ClipData | null;
  /** Only the video settings, or only the sound ones (the Templates tab shows them in separate groups). */
  part?: 'video' | 'sound' }) {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const clips = useClipStore((s) => s.clips);
  const updateClip = useClipStore((s) => s.updateClip);
  const project = useProjectStore((s) => s.currentProject);
  const [cropOpen, setCropOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const rawLayout = (clip?.edits?.layout ?? 'standard') as string;
  const setExp = (patch: Partial<ExportSettings>, key = Object.keys(patch).join()) => { history.record(`exp:${key}`); setExportSettings(patch); };

  const applyToAll = async (patch: Partial<ClipEdits>, key: string) => {
    history.record(key);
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
  const shape = SHAPES.find((s) => s.value === exp.format)?.value
    ?? (formatAspect(exp.format) < 0.7 ? 'match_source' : formatAspect(exp.format) < 0.9 ? 'portrait_4_5' : formatAspect(exp.format) < 1.2 ? 'square' : 'horizontal');
  const split = layout === 'split-2h';
  const frame = exp.frame ?? 'none';

  const openCrop = async () => {
    if (!project?.video_file?.path) return;
    const { opfsGetBlobUrl } = await import('@/services/opfs');
    setVideoUrl(await opfsGetBlobUrl(project.video_file.path));
    setCropOpen(true);
  };

  const soundSection = (
      <Section title="Sound" hint={exp.music_bed ? MUSIC_BEDS.find((b) => b.id === exp.music_bed)?.name : 'No music bed'} closed>
        <Chips label="Music bed (when the project has no music)" value={exp.music_bed ?? 'none'} onChange={(v) => setExp({ music_bed: v === 'none' ? undefined : v })}
          options={[{ value: 'none', label: 'None' }, ...MUSIC_BEDS.map((b) => ({ value: b.id, label: b.name }))]} />
        {exp.music_bed && <>
          <NumberControl label="Music volume" value={Math.round((exp.music_bed_volume ?? 0.14) * 100)} min={2} max={60} unit="%" onChange={(v) => setExp({ music_bed_volume: v / 100 })} />
          <Toggle label="Lower the music while someone talks" checked={!!exp.music_duck} onChange={(v) => setExp({ music_duck: v || undefined })} />
        </>}
        <Segmented label="Loudness" value={exp.loudness ?? 'standard'} onChange={(v) => setExp({ loudness: v })}
          options={[{ value: 'standard', label: 'Natural' }, { value: 'shorts', label: 'Loud (shorts)' }]} />
        <Toggle label="No pauses at all (cuts every gap)" checked={exp.pacing === 'gapless'} onChange={(v) => setExp({ pacing: v ? 'gapless' : undefined })} />
        <p className="text-xs text-text-dim">Your own music (Brand → Background music) plays instead of the bed.</p>
        <Chips label="Sound on B-roll cuts" value={exp.sfx_broll ?? 'none'} onChange={(v) => { setExp({ sfx_broll: v === 'none' ? undefined : v }); if (v !== 'none') void import('@/lib/sfxSounds').then((m) => m.playSfx(v)); }}
          options={[{ value: 'none', label: 'None' }, ...CUT_SOUNDS]} />
        <Toggle label="Pops on emoji and whooshes on zoom-ins" checked={!!exp.sfx_auto} onChange={(v) => setExp({ sfx_auto: v || undefined })} />
      </Section>
  );
  if (part === 'sound') return <div className="space-y-1">{soundSection}</div>;

  return (
    <div className="space-y-1">
      <Section title="Layout" hint="Applies to every clip">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Layout">
          {LAYOUTS.map((l) => (
            <button key={l.id} type="button" role="radio" aria-checked={layout === l.id} onClick={() => pickLayout(l.id)}
              className={cn('flex items-center gap-3 rounded-xl p-3 text-left ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                layout === l.id ? 'bg-accent/10 text-accent ring-accent/70' : 'text-text-muted ring-white/10 hover:ring-white/25 hover:text-text')}>
              <LayoutGlyph id={l.id} />
              <span className="min-w-0">
                <span className={cn('block text-[13px] font-semibold', layout === l.id ? 'text-text' : '')}>{l.label}</span>
                <span className="block text-xs leading-4 text-text-dim">{l.hint}</span>
              </span>
            </button>
          ))}
        </div>
        {!['standard', 'boxed', 'post', 'split-2h', 'gameplay'].includes(layout) && (
          <p className="text-xs text-text-dim">This clip uses a layout set in Edit. Picking one here replaces it on every clip.</p>
        )}
        {split && (
          <button type="button" onClick={() => void openCrop()} disabled={!project?.video_file}
            className="flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-40">
            <Crop className="h-3.5 w-3.5" aria-hidden="true" /> Choose who goes where
          </button>
        )}
      </Section>

      <Section title="Shape" hint={`${shape} · 9:16 for TikTok, Reels, Shorts`}>
        <Segmented label="Aspect ratio" value={shape} onChange={(v) => setExp({ format: v, width: FORMAT_PRESETS[v].width, height: FORMAT_PRESETS[v].height })} options={SHAPES} />
        <p className="text-xs text-text-dim">9:16 for TikTok, Reels and Shorts. 4:5 and 1:1 for feed posts.</p>
        <Segmented label="Frame rate" value={exp.frame_rate ?? 0} onChange={(v) => setExp({ frame_rate: v === 0 ? undefined : v })}
          options={[{ value: 0, label: 'Like the video' }, { value: 24, label: '24 (film)' }, { value: 30, label: '30' }]} />
      </Section>

      {layout === 'standard' && (
        <Section title="Opening card" hint={exp.hook_card ? 'On' : 'Off'} closed={!exp.hook_card} advanced={!exp.hook_card}>
          <Toggle label="Start in a card under the title, then grow to full screen" checked={!!exp.hook_card}
            onChange={(v) => setExp(v ? { hook_card: true, hook_seconds: exp.hook_seconds ?? 0, hook_width: exp.hook_width ?? 94, hook_height: exp.hook_height ?? 52,
              hook_y: exp.hook_y ?? 24, hook_radius: exp.hook_radius ?? 10, hook_bg: exp.hook_bg ?? '#000000' } : { hook_card: false }, 'hook_card')} />
          {exp.hook_card && <>
            <NumberControl label="Grows after" value={exp.hook_seconds ?? 0} min={0} max={10} step={0.5} unit={exp.hook_seconds ? 's' : 's (0 = first sentence)'} onChange={(v) => setExp({ hook_seconds: v })} />
            <NumberControl label="Card width" value={exp.hook_width ?? 94} min={40} max={100} unit="%" onChange={(v) => setExp({ hook_width: v })} />
            <NumberControl label="Card height" value={exp.hook_height ?? 52} min={20} max={90} unit="%" onChange={(v) => setExp({ hook_height: v })} />
            <NumberControl label="From the top" value={exp.hook_y ?? 24} min={0} max={70} unit="%" onChange={(v) => setExp({ hook_y: v })} />
            <NumberControl label="Corners" value={exp.hook_radius ?? 10} min={0} max={30} unit="%" onChange={(v) => setExp({ hook_radius: v })} />
            <ColorField label="Background" value={exp.hook_bg ?? '#000000'} onChange={(v) => setExp({ hook_bg: v })} />
            <p className="text-xs text-text-dim">The title shows above the card and slides away as it grows. Captions sit inside the card.</p>
          </>}
        </Section>
      )}

      {layout === 'standard' && (
        <Section title="Camera" hint={exp.camera_style === 'punch' ? 'Punch-ins' : exp.auto_zoom ? 'Gentle zooms' : 'Still'} closed advanced={exp.camera_style !== 'punch' && !exp.auto_zoom}>
          <Segmented label="Zoom on the speaker" value={exp.camera_style === 'punch' ? 'punch' : exp.auto_zoom ? 'subtle' : 'off'}
            onChange={(v) => setExp(v === 'off' ? { auto_zoom: false, camera_style: undefined } : v === 'subtle' ? { auto_zoom: true, camera_style: 'subtle' } : { camera_style: 'punch', punch_amount: exp.punch_amount ?? 1.7 }, 'camera')}
            options={[{ value: 'off', label: 'Still' }, { value: 'subtle', label: 'Gentle' }, { value: 'punch', label: 'Punch-ins' }]} />
          {exp.camera_style === 'punch' && <>
            <NumberControl label="Close-up size" value={Math.round((exp.punch_amount ?? 1.7) * 100)} min={130} max={220} step={5} unit="%" onChange={(v) => setExp({ punch_amount: v / 100 })} />
            <p className="text-xs text-text-dim">Cuts between a wide shot and a close-up on line changes and key words, like a two-camera edit. Big close-ups look soft on 1080p sources.</p>
          </>}
          {(exp.camera_style === 'punch' || exp.auto_zoom) && <Toggle label="Slow push-in inside each shot" checked={!!exp.push_in} onChange={(v) => setExp({ push_in: v || undefined })} />}
          <Toggle label="Reaction shots (cut to the listener now and then)" checked={!!exp.reaction_shots} onChange={(v) => setExp({ reaction_shots: v || undefined })} />
          {exp.reaction_shots && <p className="text-xs text-text-dim">Needs “Follow the speaker” and both people in the same shot. Shows in the export; the preview keeps the speaker.</p>}
        </Section>
      )}

      <Section title="B-roll style" hint="For B-roll you add from now on" closed advanced={!exp.broll_transition && !exp.broll_grade && !exp.broll_density}>
        <Segmented label="Where new B-roll goes" value={exp.broll_layout ?? 'full'} onChange={(v) => setExp({ broll_layout: v === 'full' ? undefined : v })}
          options={[{ value: 'full', label: 'Full screen' }, { value: 'split', label: 'Split screen' }, { value: 'mix', label: 'Mix' }]} />
        {(exp.broll_layout === 'split' || exp.broll_layout === 'mix') && <>
          <p className="text-[11px] leading-5 text-text-dim">Split screen puts the B-roll in the bottom half and moves the speaker to the top half, framed on their face.</p>
          <Toggle label="Line between the halves" checked={!!exp.split_line_color} onChange={(v) => setExp({ split_line_color: v ? '#E0201B' : undefined })} />
          {exp.split_line_color && <ColorField label="Line colour" value={exp.split_line_color} onChange={(v) => setExp({ split_line_color: v })} />}
        </>}
        <p className="text-xs text-text-muted">In animation</p>
        <TransitionTiles dir="in" value={exp.broll_transition ?? 'fade'} options={BROLL_TRANSITIONS} onPick={(v) => setExp({ broll_transition: v })} />
        <p className="pt-1 text-xs text-text-muted">Out animation</p>
        <TransitionTiles dir="out" value={resolveOut(exp.broll_transition, exp.broll_transition_out)} options={BROLL_TRANSITIONS} onPick={(v) => setExp({ broll_transition_out: v })} />
        <p className="pt-1 text-xs text-text-muted">Colour</p>
        <GradeTiles value={exp.broll_grade ?? 'none'} onPick={(v) => setExp({ broll_grade: v === 'none' ? undefined : v })} />
        <Toggle label="Fade in and out, and dip to black around B-roll" checked={!!exp.fade_transitions} onChange={(v) => setExp({ fade_transitions: v || undefined })} />
        <p className="text-[11px] leading-5 text-text-dim">New B-roll gets these, plus the cut sound from Sound below. Change or remove them per piece in Edit.</p>
        <Segmented label="How much AI B-roll" value={exp.broll_density ?? 'normal'} onChange={(v) => setExp({ broll_density: v })}
          options={[{ value: 'light', label: 'A little' }, { value: 'normal', label: 'Normal' }, { value: 'dense', label: 'A lot' }]} />
      </Section>

      {part !== 'video' && soundSection}

      {(layout === 'boxed' || layout === 'post') && (
        <Section title={layout === 'post' ? 'Post card' : 'Frame'}>
          {layout === 'post' ? (
            <Segmented label="Card" value={frame === 'post-dark' ? 'post-dark' : 'post-light'} onChange={(v) => setExp({ frame: v })}
              options={[{ value: 'post-light', label: 'Light' }, { value: 'post-dark', label: 'Dark' }]} />
          ) : (
            <Chips label="Around the video" value={frame} onChange={(v) => setExp({ frame: v })}
              options={[{ value: 'none', label: 'Plain' }, { value: 'blur', label: 'Blurred video' }, { value: 'color', label: 'Colour' }]} />
          )}
          {layout === 'post' && <p className="text-xs text-text-dim">The post text is each clip’s title (edit it in the Title tab). Your logo becomes the avatar (Brand tab).</p>}
          {frame === 'color' && <ColorField label="Frame colour" value={exp.frame_bg ?? '#5B34F5'} onChange={(v) => setExp({ frame_bg: v })} />}
          {(frame === 'post-light' || frame === 'post-dark') && (
            <div className="grid grid-cols-2 gap-2">
              <input aria-label="Name on the post card" value={exp.frame_name ?? ''} placeholder="Your name" onChange={(e) => setExp({ frame_name: e.target.value })}
                className="min-w-0 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
              <input aria-label="Handle on the post card" value={exp.frame_handle ?? ''} placeholder="@handle" onChange={(e) => setExp({ frame_handle: e.target.value })}
                className="min-w-0 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
              <div className="col-span-2"><Toggle label="Verified badge" checked={!!exp.frame_verified} onChange={(v) => setExp({ frame_verified: v })} /></div>
            </div>
          )}
          <NumberControl label="Box width" value={exp.box_width ?? 84} min={30} max={100} unit="%" onChange={(v) => setExp({ box_width: v })} />
          <NumberControl label="Box height" value={exp.box_height ?? 52} min={20} max={100} unit="%" onChange={(v) => setExp({ box_height: v })} />
          <NumberControl label="From the top" value={exp.box_y ?? 20} min={0} max={80} unit="%" onChange={(v) => setExp({ box_y: v })} />
          <NumberControl label="Corners" value={exp.box_radius ?? 40} min={0} max={160} unit="px" onChange={(v) => setExp({ box_radius: v })} />
        </Section>
      )}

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
