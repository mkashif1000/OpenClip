import type React from 'react';
import { useStyleStore } from '@/stores/styleStore';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useProcessingStore } from '@/stores/processingStore';
import { useClipStore } from '@/stores/clipStore';
import { useLibrary } from '@/components/broll/BrollLibrary';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import { FACE_MODEL, OBJECT_MODEL } from '@/services/modelManager';
import { TranslatePanel } from './TranslatePanel';
import { templateDuck } from '@/lib/musicPlan';
import { cn } from '@/lib/cn';
import {
  Layers, Crosshair, Music2, AudioLines, Film, Captions, Monitor, Wand2, Volume2, ZoomIn, Highlighter, Smile, Users,
  ShieldAlert, Clapperboard, Flag, ScanEye, AlertTriangle,
} from 'lucide-react';

/**
 * The choices that shape every clip: framing, caption extras, cleanup,
 * B-roll and cards. They live in Templates next to the look and are
 * remembered for new projects. Export only picks clips, size and quality.
 */
function useClipOptionState() {
  const { styles, setExportSettings } = useStyleStore();
  const project = useProjectStore((s) => s.currentProject);
  const { pexelsKey, pixabayKey, openSettings } = useSettingsStore();
  const isProcessing = useProcessingStore((s) => s.isProcessing);
  const exp = styles.export;
  const faceNeeded = exp.face_tracking !== false || !!exp.auto_split_faces || !!exp.auto_split_screen_share;
  const { ready: faceReady } = useModelStatus(FACE_MODEL);
  const { ready: objectReady } = useModelStatus(OBJECT_MODEL);
  const libraryCount = useLibrary()?.length ?? 0;
  return {
    styles, setExportSettings, isProcessing, faceNeeded, faceReady, objectReady,
    hasTranscript: !!(project?.whisper_words || project?.srt_file),
    brollReady: true, libraryCount, hasBrollKey: !!(pexelsKey || pixabayKey), openSettings,
  };
}

/** Framing (shown in Templates). */
export function FramingOptions() {
  const st = useClipOptionState();
  const { styles, setExportSettings, isProcessing } = st;
  const { faceNeeded, faceReady, objectReady, hasTranscript, brollReady, libraryCount, hasBrollKey, openSettings } = st;
  void faceNeeded; void faceReady; void objectReady; void hasTranscript; void brollReady; void libraryCount; void hasBrollKey; void openSettings;
  return (
    <div className="flex flex-col divide-y divide-border">
              {faceNeeded && faceReady === false && (
                <div className="py-3">
                  <ModelPrompt model={FACE_MODEL} compact />
                  <p className="mt-1.5 text-xs text-text-dim">Without it, clips are center-cropped and the face options below are skipped.</p>
                </div>
              )}
              <OptionToggle
                icon={<Crosshair className="w-3.5 h-3.5" />}
                title="Auto-center speaker"
                subtitle="Keeps the speaker’s face in frame."
                checked={styles.export.face_tracking !== false}
                onChange={(v) => setExportSettings({ face_tracking: v })}
                disabled={isProcessing}
              />
              <div className="pl-11">
                <OptionToggle
                  icon={<Users className="w-3.5 h-3.5" />}
                  title="Follow whoever is talking"
                  subtitle="With two or more people in the shot, cuts to the person whose mouth is moving."
                  checked={styles.export.face_tracking_mode === 'active'}
                  onChange={(v) => setExportSettings({ face_tracking_mode: v ? 'active' : 'smart' })}
                  disabled={isProcessing || styles.export.face_tracking === false}
                />
              </div>
              <div role="group" aria-label="Automatic split options" className="flex flex-col divide-y divide-border">
                <OptionToggle
                  icon={<Layers className="w-3.5 h-3.5" />}
                  title="Auto-split when several people are on screen"
                  subtitle="Two people stacked, three in thirds, four in a grid, each framed on their face. Decided shot by shot, so one clip can switch between full frame, split and screen share. Checked frame by frame, so exports take longer. Clips with a layout you set in Edit keep it."
                  checked={!!styles.export.auto_split_faces}
                  onChange={(v) => setExportSettings({ auto_split_faces: v })}
                  disabled={isProcessing}
                  extra={styles.export.auto_split_faces ? (
                    <div role="radiogroup" aria-label="Most people in a split" className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-xs text-text-dim">Up to</span>
                      {([2, 3, 4] as const).map((n) => (
                        <button key={n} type="button" role="radio" aria-checked={(styles.export.auto_split_people ?? 4) === n}
                          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setExportSettings({ auto_split_people: n }); }}
                          className={cn('rounded-full px-2.5 py-1 text-xs font-medium ring-1', (styles.export.auto_split_people ?? 4) === n ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
                          {n} people
                        </button>
                      ))}
                    </div>
                  ) : undefined}
                />
                <OptionToggle
                  icon={<Monitor className="w-3.5 h-3.5" />}
                  title="Auto-split screen share"
                  subtitle="When a screen share has a webcam in the corner, shows the screen on top and the speaker below."
                  checked={!!styles.export.auto_split_screen_share}
                  onChange={(v) => setExportSettings({ auto_split_screen_share: v })}
                  disabled={isProcessing}
                />
                <div className="pl-11">
                  <OptionToggle
                    icon={<Captions className="w-3.5 h-3.5" />}
                    title="Center captions while split"
                    subtitle="Moves captions to the middle while the screen is split."
                    checked={!!styles.export.auto_split_center_captions}
                    onChange={(v) => setExportSettings({ auto_split_center_captions: v })}
                    disabled={isProcessing || !(styles.export.auto_split_faces || styles.export.auto_split_screen_share)}
                  />
                </div>
              </div>
              <OptionToggle
                icon={<ZoomIn className="w-3.5 h-3.5" />}
                title="Auto zoom"
                subtitle="Punches in and out as the speaker talks, tighter on key words. Full-frame clips only."
                checked={!!styles.export.auto_zoom}
                onChange={(v) => setExportSettings({ auto_zoom: v })}
                disabled={isProcessing}
              />
            </div>
  );
}

/** Captions (shown in Templates). */
export function CaptionExtraOptions() {
  const st = useClipOptionState();
  const { styles, setExportSettings, isProcessing } = st;
  const { faceNeeded, faceReady, objectReady, hasTranscript, brollReady, libraryCount, hasBrollKey, openSettings } = st;
  void faceNeeded; void faceReady; void objectReady; void hasTranscript; void brollReady; void libraryCount; void hasBrollKey; void openSettings;
  return (
    <div className="flex flex-col divide-y divide-border">
              <TranslatePanel disabled={isProcessing} />
              <OptionToggle
                icon={<Highlighter className="w-3.5 h-3.5" />}
                title="Highlight keywords"
                subtitle="Colors the important words in the captions. Uses the AI’s keywords, or picks them itself."
                checked={!!styles.export.keyword_highlight}
                onChange={(v) => setExportSettings({ keyword_highlight: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<Smile className="w-3.5 h-3.5" />}
                title="Emoji in captions"
                subtitle={useClipStore.getState().clips.some((c) => c.emojis?.length) ? 'Pops an emoji above the captions on the words the AI picked.' : 'Needs clips found with the AI prompt, which suggests the emoji.'}
                checked={!!styles.export.auto_emoji}
                onChange={(v) => setExportSettings({ auto_emoji: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<ShieldAlert className="w-3.5 h-3.5" />}
                title="Censor swear words"
                subtitle="Masks them in captions, the title and caption files, e.g. “f***”."
                checked={!!styles.export.censor_captions}
                onChange={(v) => setExportSettings({ censor_captions: v, ...(v ? {} : { censor_bleep: false }) })}
                disabled={isProcessing}
              />
              <div className="pl-11">
                <OptionToggle
                  icon={<AudioLines className="w-3.5 h-3.5" />}
                  title="Bleep them in the audio"
                  subtitle="Replaces each swear word with a beep."
                  checked={!!styles.export.censor_bleep}
                  onChange={(v) => setExportSettings({ censor_bleep: v })}
                  disabled={isProcessing || !styles.export.censor_captions}
                />
              </div>
            </div>
  );
}

/** Audio and B-roll (shown in Templates). */
export function AudioOptions() {
  const st = useClipOptionState();
  const { styles, setExportSettings, isProcessing } = st;
  const { faceNeeded, faceReady, objectReady, hasTranscript, brollReady, libraryCount, hasBrollKey, openSettings } = st;
  void faceNeeded; void faceReady; void objectReady; void hasTranscript; void brollReady; void libraryCount; void hasBrollKey; void openSettings;
  return (
    <div className="flex flex-col divide-y divide-border">
              <OptionToggle
                icon={<AudioLines className="w-3.5 h-3.5" />}
                title="Remove silences & fillers"
                subtitle={hasTranscript ? 'Cuts dead air, “um”, “uh” and stutters.' : 'Needs a transcript. Add one in Import.'}
                checked={!!styles.export.remove_silences && hasTranscript}
                onChange={(v) => setExportSettings({ remove_silences: v })}
                disabled={isProcessing || !hasTranscript}
                extra={styles.export.remove_silences && hasTranscript ? (
                  <div className="space-y-1.5 pt-1" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
                    <div role="radiogroup" aria-label="Pacing" className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-text-dim">Pacing</span>
                      {(['natural', 'tight', 'gapless'] as const).map((l) => (
                        <button key={l} type="button" role="radio" aria-checked={(styles.export.silence_level ?? 'natural') === l}
                          onClick={() => setExportSettings({ silence_level: l })}
                          className={cn('rounded-full px-2.5 py-1 text-xs font-medium ring-1', (styles.export.silence_level ?? 'natural') === l ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
                          {l === 'natural' ? 'Natural' : l === 'tight' ? 'Fast' : 'No gaps'}
                        </button>
                      ))}
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-text-muted">
                      <input type="checkbox" checked={styles.export.remove_filler_phrases !== false} onChange={(e) => setExportSettings({ remove_filler_phrases: e.target.checked })} />
                      Also cut “you know” / “I mean”
                    </label>
                  </div>
                ) : undefined}
              />
              <OptionToggle
                icon={<Wand2 className="w-3.5 h-3.5" />}
                title="Enhance speech"
                subtitle="Reduces hum, hiss and room noise, and evens out the voice."
                checked={!!styles.export.clean_audio}
                onChange={(v) => setExportSettings({ clean_audio: v })}
                disabled={isProcessing}
                extra={styles.export.clean_audio ? <SpeechSliders /> : undefined}
              />
              <OptionToggle
                icon={<Volume2 className="w-3.5 h-3.5" />}
                title="Even out loudness"
                subtitle="Matches the volume social apps expect, so clips aren’t too quiet or too loud."
                checked={!!styles.export.normalize_audio}
                onChange={(v) => setExportSettings({ normalize_audio: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<Music2 className="w-3.5 h-3.5" />}
                title="Lower the music while someone talks"
                subtitle="Auto duck: background music drops under speech and comes back in the pauses."
                checked={!!styles.export.music_duck}
                onChange={(v) => setExportSettings({ music_duck: v ? 'medium' : undefined })}
                disabled={isProcessing}
                extra={<DuckExtra />}
              />
            </div>
  );
}

/** Cards and transitions (shown in Templates). */
export function CardOptions() {
  const st = useClipOptionState();
  const { styles, setExportSettings, isProcessing } = st;
  const { faceNeeded, faceReady, objectReady, hasTranscript, brollReady, libraryCount, hasBrollKey, openSettings } = st;
  void faceNeeded; void faceReady; void objectReady; void hasTranscript; void brollReady; void libraryCount; void hasBrollKey; void openSettings;
  return (
    <div className="flex flex-col divide-y divide-border">
              <OptionToggle
                icon={<Clapperboard className="w-3.5 h-3.5" />}
                title="Intro card"
                subtitle="Shows the clip’s title big over the first 1.6 seconds, as a hook."
                checked={!!styles.export.intro_card}
                onChange={(v) => setExportSettings({ intro_card: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<Flag className="w-3.5 h-3.5" />}
                title="End card"
                subtitle="A call to action over the last 2 seconds. Doesn’t make the clip longer."
                checked={!!styles.export.outro_card}
                onChange={(v) => setExportSettings({ outro_card: v })}
                disabled={isProcessing}
              />
              <CardCustomizer />
            </div>
  );
}

/** Heavy extras (optional) (shown in Templates). */
export function HeavyOptions() {
  const st = useClipOptionState();
  const { styles, setExportSettings, isProcessing } = st;
  const { faceNeeded, faceReady, objectReady, hasTranscript, brollReady, libraryCount, hasBrollKey, openSettings } = st;
  void faceNeeded; void faceReady; void objectReady; void hasTranscript; void brollReady; void libraryCount; void hasBrollKey; void openSettings;
  return (
    <div className="flex flex-col divide-y divide-border">
              <p className="flex gap-2 py-3 text-xs leading-5 text-text-muted">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                <span>These run on this computer and make exports noticeably slower. On an older laptop or a phone, try one clip first.
                  Dubbing is under Captions → Caption language; voice-over is in Edit → Sounds. Fades and B-roll sounds are template settings (Templates → Layout).</span>
              </p>
              <OptionToggle
                icon={<ScanEye className="w-3.5 h-3.5" />}
                title="Track the subject when there’s no face"
                subtitle={<>For pets, products, sports or someone facing away: follows the main person or object instead. Needs a {OBJECT_MODEL.sizeMB} MB model and adds a few seconds per clip. For games, or to choose exactly what to follow, use Edit → Layout → <b>Follow something</b>.</>}
                checked={!!styles.export.subject_tracking}
                onChange={(v) => setExportSettings({ subject_tracking: v })}
                disabled={isProcessing}
              />
              {styles.export.subject_tracking && objectReady === false && (
                <div className="pb-3 pl-11"><ModelPrompt model={OBJECT_MODEL} compact /></div>
              )}
            </div>
  );
}

function OptionToggle({
  icon, title, subtitle, checked, onChange, disabled, extra,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  extra?: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        'group flex items-start gap-3 py-3.5 select-none',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
      )}
    >
      <div className="mt-0.5 w-8 h-8 rounded-full bg-white/[0.05] flex items-center justify-center text-text-muted shrink-0 [&>svg]:w-4 [&>svg]:h-4">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-text font-medium leading-tight">{title}</p>
        {subtitle && <p className="text-[13px] text-text-dim leading-snug mt-1">{subtitle}</p>}
        {extra && <div className="mt-1">{extra}</div>}
      </div>
      <input
        type="checkbox"
        aria-label={title}
        className="switch mt-1.5"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/* ─── Small action pill button used on each clip row ───────────────────── */

/** Intro and end cards: what they say, how long, colours. */
function CardCustomizer() {
  const exp = useStyleStore((st) => st.styles.export);
  const set = useStyleStore((st) => st.setExportSettings);
  if (!exp.intro_card && !exp.outro_card) return null;
  const input = 'min-w-0 rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text focus:border-accent focus:outline-none';
  return (
    <div className="space-y-2.5 py-3 pl-11">
      {exp.intro_card && <div className="grid grid-cols-[1fr_auto] gap-2">
        <input aria-label="Intro card text" value={exp.intro_text ?? ''} placeholder="Intro text (empty = the clip’s title)" onChange={(e) => set({ intro_text: e.target.value || undefined })} className={input} />
        <label className="flex items-center gap-1 text-[11px] text-text-dim"><input type="number" min={0.8} max={5} step={0.1} value={exp.intro_seconds ?? 1.6} onChange={(e) => set({ intro_seconds: Number(e.target.value) || undefined })} className={cn(input, 'w-16')} aria-label="Intro seconds" />s</label>
      </div>}
      {exp.outro_card && <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <input aria-label="End card text" value={exp.outro_text ?? ''} placeholder="Follow for more" onChange={(e) => set({ outro_text: e.target.value })} className={input} />
        <input aria-label="End card handle" value={exp.outro_handle ?? ''} placeholder="@yourhandle" onChange={(e) => set({ outro_handle: e.target.value })} className={input} />
        <label className="flex items-center gap-1 text-[11px] text-text-dim"><input type="number" min={1} max={6} step={0.1} value={exp.outro_seconds ?? 2} onChange={(e) => set({ outro_seconds: Number(e.target.value) || undefined })} className={cn(input, 'w-16')} aria-label="End card seconds" />s</label>
      </div>}
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-dim">
        <label className="flex items-center gap-1.5">Text <input type="color" value={exp.card_text_color ?? '#FFFFFF'} onChange={(e) => set({ card_text_color: e.target.value })} aria-label="Card text colour" className="h-6 w-7 bg-transparent" /></label>
        {exp.outro_card && <label className="flex items-center gap-1.5">Handle <input type="color" value={exp.card_accent ?? '#FFD43B'} onChange={(e) => set({ card_accent: e.target.value })} aria-label="Handle colour" className="h-6 w-7 bg-transparent" /></label>}
        <label className="flex items-center gap-1.5">Background darkness <input type="range" min={0} max={0.95} step={0.05} value={exp.card_dim ?? 0.64} onChange={(e) => set({ card_dim: Number(e.target.value) })} aria-label="Background darkness" className="w-24 accent-[var(--color-accent)]" /></label>
      </div>
    </div>
  );
}


/** How far the music drops, and clips that set their own level in Edit. */
function DuckExtra() {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const clips = useClipStore((s) => s.clips);
  const level = templateDuck(exp);
  const own = clips.filter((c) => c.edits?.music?.duck);
  const stop = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
  const clearOwn = () => {
    for (const c of own) {
      const { duck: _d, ...rest } = c.edits!.music!;
      void useClipStore.getState().updateClipEdits(c.clip_id, { music: Object.keys(rest).length ? rest : undefined });
    }
  };
  return (
    <div className="space-y-1.5">
      {level !== 'off' && (
        <div role="radiogroup" aria-label="How much to lower the music" className="flex gap-1">
          {(['light', 'medium', 'strong'] as const).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={level === l}
              onClick={(e) => { stop(e); setExportSettings({ music_duck: l }); }}
              className={cn('rounded-full px-2.5 py-1 text-xs font-medium ring-1', level === l ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
              {l[0].toUpperCase() + l.slice(1)}
            </button>
          ))}
        </div>
      )}
      {own.length > 0 && (
        <p className="text-xs text-text-dim">
          {own.length === 1 ? '1 clip has its own setting' : `${own.length} clips have their own setting`} from Edit.{' '}
          <button type="button" onClick={(e) => { stop(e); clearOwn(); }} className="text-text-muted underline underline-offset-2 hover:text-text">Use this for all clips</button>
        </p>
      )}
    </div>
  );
}


/** How much noise to remove and how much to lift the voice (Enhance speech). */
function SpeechSliders() {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const row = (label: string, key: 'clean_noise' | 'clean_voice') => (
    <label className="flex items-center gap-2 text-xs text-text-muted" onClick={(e) => { e.preventDefault(); stop(e); }}>
      <span className="w-28 shrink-0">{label}</span>
      <input type="range" min={0} max={100} step={5} value={exp[key] ?? 50} aria-label={label}
        onPointerDown={stop} onClick={stop}
        onChange={(e) => setExportSettings({ [key]: Number(e.target.value) })}
        className="min-w-0 flex-1 accent-[var(--color-accent)]" />
      <span className="w-8 text-right font-mono text-text">{exp[key] ?? 50}</span>
    </label>
  );
  return <div className="space-y-1.5 pt-1">{row('Noise reduction', 'clean_noise')}{row('Voice boost', 'clean_voice')}</div>;
}


/** Automatic B-roll on export (shown in Templates → Video). */
export function BrollAutoOption() {
  const { styles, setExportSettings, isProcessing, libraryCount, hasBrollKey, brollReady, openSettings } = useClipOptionState();
  return (
    <div className="flex flex-col divide-y divide-border">
              <OptionToggle
                icon={<Film className="w-3.5 h-3.5" />}
                title="Add B-roll automatically when exporting"
                subtitle={
                  `Adds pictures at the moments the AI picked, on clips without B-roll: ${[libraryCount ? 'your library' : '', hasBrollKey ? 'stock video' : '', 'free photos'].filter(Boolean).join(', then ')}.`
                }
                checked={!!styles.export.broll && brollReady}
                onChange={(v) => setExportSettings({ broll: v })}
                disabled={isProcessing || !brollReady}
                extra={
                  !brollReady && (
                    <button
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); openSettings(); }}
                      className="text-xs text-text/90 underline underline-offset-2 hover:text-text"
                    >
                      Add a key in Settings
                    </button>
                  )
                }
              />
    </div>
  );
}
