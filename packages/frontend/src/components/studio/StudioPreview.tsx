import { TextHandles } from './TextHandles';
import { useAutoFocus } from '@/lib/useAutoFocus';
import { musicBedUrl } from '@/data/musicBeds';
import { pickLookExport } from '@/types';
import { memo, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Redo2, Undo2, Loader2, Volume2, VolumeX } from 'lucide-react';
import { RemotionPreview } from '@/components/player/RemotionPreview';
import { useClipLook } from '@/lib/useClipLook';
import type { PlayerRef } from '@remotion/player';
import { Select } from '@/components/ui/Select';
import { dbGetTemplates } from '@/services/db';
import { PODCAST_TEMPLATES } from '@/data/premadeTemplates';
import { applyTemplate } from '@/lib/applyTemplate';
import { TemplateSample } from '@/components/styles/TemplateSample';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { opfsGetBlobUrl } from '@/services/opfs';
import { useImageRatio } from '@/lib/useImageRatio';
import { usePreviewMedia, usePreviewSource } from '@/lib/usePreviewSource';
import { useStudioMedia } from '@/stores/studioMediaStore';
import { computeOutputDims } from '@/lib/outputDims';
import type { ClipData, Template } from '@/types';
import type { StudioHistory } from './useStudioHistory';
import { PlatformOverlay } from '@/components/player/PlatformOverlay';
import { SafeAreaPicker, safePlatformOf } from '@/components/player/SafeAreaPicker';

function useMediaUrl(id?: string | null) {
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    let cancelled = false; let made: string | undefined;
    setUrl(undefined);
    if (id) void opfsGetBlobUrl(id).then((u) => { made = u; if (cancelled) URL.revokeObjectURL(u); else setUrl(u); }).catch(() => {});
    return () => { cancelled = true; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url;
}

export function StudioPreview({ clips, clip, onClip, history, templatePicker, hideUndo = false }: {
  clips: ClipData[]; clip: ClipData | null; onClip: (id: string) => void; history?: StudioHistory;
  /** The page has its own undo/redo (Brand kit top bar). */
  hideUndo?: boolean;
  /** Show a template dropdown under the preview (Import tab). */
  templatePicker?: boolean;
}) {
  const project = useProjectStore((s) => s.currentProject);
  const styles = useStyleStore((s) => s.styles);
  const draftLogo = useStyleStore((s) => s.draftLogo);
  const draftMusic = useStyleStore((s) => s.draftMusic);
  const activeLogo = project ? project.logo_config : draftLogo;
  const activeMusicTracks = project ? (project.music_tracks ?? []) : draftMusic;
  const previewSrc = usePreviewSource(clip);
  const previewMedia = usePreviewMedia(previewSrc);
  const videoUrl = previewMedia.url;
  useAutoFocus(clip, project?.video_file?.path);
  const logoUrl = useMediaUrl(activeLogo?.file_id);
  const logoRatio = useImageRatio(logoUrl);
  const music = activeMusicTracks.find((t) => t.selected);
  const musicUrl = useMediaUrl(music?.path);
  const dims = computeOutputDims(styles.export, project?.video_file?.width, project?.video_file?.height);
  // Template cards play this same clip when hovered.
  useEffect(() => {
    useStudioMedia.setState({ clip, url: videoUrl, offsetSec: previewMedia.offsetSec, width: dims.width, height: dims.height,
      sourceAspect: project?.video_file?.width && project?.video_file?.height ? project.video_file.width / project.video_file.height : undefined });
  }, [clip, videoUrl, previewMedia.offsetSec, dims.width, dims.height, project?.video_file?.width, project?.video_file?.height]);
  useEffect(() => () => useStudioMedia.setState({ clip: null, url: null }), []);
  const idx = clip ? clips.findIndex((c) => c.clip_id === clip.clip_id) : -1;
  const [player, setPlayer] = useState<PlayerRef | null>(null);
  const [playing, setPlaying] = useState(false);
  const [relTime, setRelTime] = useState(0);
  useEffect(() => {
    if (!player) return;
    const on = () => setPlaying(true), off = () => { setPlaying(false); setRelTime((player.getCurrentFrame?.() ?? 0) / 30); };
    const onFrame = (e: { detail: { frame: number } }) => { if (!player.isPlaying?.()) setRelTime(e.detail.frame / 30); };
    player.addEventListener('play', on);
    player.addEventListener('pause', off);
    player.addEventListener('frameupdate', onFrame);
    setRelTime((player.getCurrentFrame?.() ?? 0) / 30);
    return () => {
      player.removeEventListener('play', on);
      player.removeEventListener('pause', off);
      player.removeEventListener('frameupdate', onFrame);
    };
  }, [player]);
  const vertical = dims.height > dims.width;

  return (
    <div className="flex h-full w-full min-w-0 min-h-0 flex-col items-center gap-3">
      <div className="flex w-full min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <button type="button" aria-label="Previous clip" disabled={idx <= 0} onClick={() => onClip(clips[idx - 1].clip_id)}
            className="shrink-0 rounded-lg p-1.5 text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
          {clip ? (
            <Select ariaLabel="Clip to preview" size="sm" className="min-w-0 flex-1 max-w-[340px]" value={clip.clip_id} onChange={onClip}
              options={clips.map((c, i) => ({ value: c.clip_id, label: `${i + 1}. ${c.edits?.customTitle ?? c.title}`, hint: `${Math.round(c.duration)} s${c.score ? ` · score ${c.score}` : ''}` }))} />
          ) : <p className="text-[13px] text-text-muted">Sample preview</p>}
          <button type="button" aria-label="Next clip" disabled={idx < 0 || idx >= clips.length - 1} onClick={() => onClip(clips[idx + 1].clip_id)}
            className="shrink-0 rounded-lg p-1.5 text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {history && !hideUndo && <div className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={() => void history.undo()}
            className="rounded-lg p-2 text-text-muted ring-1 ring-white/10 hover:text-text disabled:opacity-30"><Undo2 className="h-4 w-4" /></button>
          <button type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.canRedo} onClick={() => void history.redo()}
            className="rounded-lg p-2 text-text-muted ring-1 ring-white/10 hover:text-text disabled:opacity-30"><Redo2 className="h-4 w-4" /></button>
        </div>}
      </div>

      <div className="flex min-h-0 w-full flex-1 items-center justify-center" style={{ containerType: 'size' }}>
        <div
          className="relative overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/10"
          style={{
            aspectRatio: `${dims.width}/${dims.height}`,
            width: `min(100cqw, calc(100cqh * ${dims.width} / ${dims.height}))`,
            height: `min(100cqh, calc(100cqw * ${dims.height} / ${dims.width}))`,
          }}
        >
          {project?.video_file && clip ? (
            videoUrl ? (
              <StudioPlayer clip={clip} videoUrl={videoUrl} videoOffsetSec={previewMedia.offsetSec} width={dims.width} height={dims.height} onPlayer={setPlayer}
                logoUrl={logoUrl} musicUrl={musicUrl ?? musicBedUrl(styles.export.music_bed) ?? undefined}
                musicVolume={music?.volume ?? (styles.export.music_bed ? styles.export.music_bed_volume ?? 0.14 : undefined)}
                sourceAspect={project.video_file.width && project.video_file.height ? project.video_file.width / project.video_file.height : undefined} />
            ) : <div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-text-dim" aria-label="Loading preview" /></div>
          ) : (
            <TemplateSample styles={styles}
              title="Your next clip starts here" colors={[0, 0, 1, 0, 0]}
              layout={(clip?.edits?.layout as 'standard') ?? 'standard'} width={dims.width} height={dims.height}
              logoUrl={logoUrl} logoConfig={activeLogo} />
          )}
          {vertical && <PlatformOverlay platform={safePlatformOf(styles.export)} />}
          {(!player || !playing) && <TextHandles hasTitle={clip ? !!(clip.edits?.customTitle ?? clip.title) : true} history={history} aspect={dims.width / dims.height} clip={clip} relTime={relTime}
            logo={activeLogo && logoUrl ? { x: activeLogo.x ?? 50, y: activeLogo.y ?? 85, size: activeLogo.size ?? 15, ratio: logoRatio } : null} />}
          {player && (
            <button type="button" onClick={() => (playing ? player.pause() : player.play())} aria-label={playing ? 'Pause' : 'Play'}
              className="absolute inset-0 z-10 flex items-center justify-center focus-visible:outline-none">
              {!playing && (
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
                  <Play className="ml-0.5 h-6 w-6" fill="currentColor" />
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {player && clip && <PlayerBar player={player} playing={playing} durationSec={clip.duration} />}
      {vertical && <SafeAreaPicker />}
      {templatePicker && <TemplatePicker />}
      <p className="text-xs tabular-nums text-text-dim">{dims.width}×{dims.height}{history ? ' · saved automatically' : ''}</p>
      {!project?.video_file && <p className="text-center text-xs text-text-dim">Add a video in Import to preview your own clips.</p>}
    </div>
  );
}

const StudioPlayer = memo(function StudioPlayer({ clip, videoUrl, videoOffsetSec, width, height, logoUrl, musicUrl, musicVolume, sourceAspect, onPlayer }: {
  clip: ClipData; videoUrl: string; videoOffsetSec?: number; width: number; height: number; onPlayer: (p: PlayerRef | null) => void;
  logoUrl?: string; musicUrl?: string; musicVolume?: number; sourceAspect?: number;
}) {
  const project = useProjectStore((s) => s.currentProject);
  const projectExp = useStyleStore((s) => s.styles.export);
  const edits = clip.edits;
  const look = useClipLook(edits?.templateId);
  const exp = look ? { ...projectExp, ...pickLookExport(look.export) } : projectExp;
  const layout = edits?.layout;
  const split = (layout === 'pip' && !edits?.pipConfig) || layout === 'gameplay' || layout === 'split-2v'
    || layout === 'split-2h' || layout === 'split-3' || layout === 'split-4' ? layout : undefined;
  const previewClip = edits?.customTitle != null ? { ...clip, title: edits.customTitle } : clip;
  return (
    <RemotionPreview
      key={clip.clip_id}
      playerRef={onPlayer}
      overrideLook={look}
      clip={previewClip}
      videoSegmentUrl={videoUrl}
      videoOffsetSec={videoOffsetSec}
      width={width}
      height={height}
      musicSrc={musicUrl}
      musicVolume={musicVolume}
      logoSrc={logoUrl}
      logoX={project?.logo_config?.x}
      logoY={project?.logo_config?.y}
      logoSize={project?.logo_config?.size}
      logoOpacity={project?.logo_config?.opacity}
      overridePip={layout === 'pip' && edits?.pipConfig ? edits.pipConfig : undefined}
      splitLayout={split}
      sourceAspect={sourceAspect}
      frameFocus={edits?.frameFocus ?? edits?.autoFocus ?? null}
      regionCrops={edits?.regionCrops}
      splitRange={edits?.layoutRange ?? null}
      titleFontName={edits?.titleFont}
      titleWordColors={edits?.titleColors}
      boxed={layout === 'boxed'}
      frame={{ style: exp.frame ?? 'none', name: exp.frame_name, handle: exp.frame_handle, verified: exp.frame_verified, bg: exp.frame_bg }}
      boxRadiusPx={exp.box_radius}
      boxWidthPct={exp.box_width}
      boxHeightPct={exp.box_height}
      boxYPct={exp.box_y}
      controls={false}
      autoPlay={false}
      initialSec={Math.min(1.2, clip.duration / 3)}
      loop
    />
  );
});

/** Pick a premade or saved template; the choice is applied and remembered for new projects. */
function TemplatePicker() {
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const [saved, setSaved] = useState<Template[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { dbGetTemplates().then(setSaved).catch(() => {}); }, []);
  const groups = { podcast: 'Podcasts and interviews', creator: 'Creators and talking heads', gaming: 'Gaming', any: 'Any video' } as const;
  return (
    <div className="flex w-full max-w-[420px] items-center gap-2">
      <Select ariaLabel="Brand kit" className="min-w-0 flex-1" value={applied ?? ''} placeholder="Choose a brand kit"
        disabled={busy}
        onChange={async (v) => { setBusy(true); try { await applyTemplate(v, saved); } finally { setBusy(false); } }}
        collapsibleGroups
        options={(() => {
          const premade = PODCAST_TEMPLATES.map((t) => ({ value: t.id, label: t.name, group: groups[t.category ?? 'podcast'] as string, hint: t.blurb }));
          // Your own brand kits first when you have some; otherwise a quiet note at the end.
          return saved.length
            ? [...saved.map((t) => ({ value: `saved:${t.template_id}`, label: t.name, group: 'Your brand kits' })), ...premade]
            : [...premade, { value: '__none', label: 'No saved brand kits yet', group: 'Your brand kits', disabled: true }];
        })()} />
      {busy && <Loader2 className="h-4 w-4 animate-spin text-text-dim" aria-label="Applying" />}
    </div>
  );
}

const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Play, scrub, time and sound under the preview, where no app interface covers them. */
function PlayerBar({ player, playing, durationSec }: { player: PlayerRef; playing: boolean; durationSec: number }) {
  const fps = 30;
  const [frame, setFrame] = useState(0);
  const [muted, setMuted] = useState(() => player.isMuted());
  useEffect(() => {
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onMute = () => setMuted(player.isMuted());
    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('mutechange', onMute);
    setFrame(player.getCurrentFrame());
    return () => { player.removeEventListener('frameupdate', onFrame); player.removeEventListener('mutechange', onMute); };
  }, [player]);
  const total = Math.max(1, Math.round(durationSec * fps));
  return (
    <div className="flex w-full max-w-[420px] items-center gap-2.5">
      <button type="button" onClick={() => (playing ? player.pause() : player.play())} aria-label={playing ? 'Pause' : 'Play'}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black hover:bg-accent-hover">
        {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
      </button>
      <input type="range" min={0} max={total - 1} value={Math.min(frame, total - 1)} aria-label="Seek"
        onChange={(e) => player.seekTo(Number(e.target.value))} className="h-1 min-w-0 flex-1 cursor-pointer accent-[var(--color-accent)]" />
      <span className="shrink-0 font-mono text-xs tabular-nums text-text-muted">{fmtTime(frame / fps)} / {fmtTime(durationSec)}</span>
      <button type="button" onClick={() => (muted ? player.unmute() : player.mute())} aria-label={muted ? 'Unmute' : 'Mute'}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted ring-1 ring-white/10 hover:text-text">
        {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>
    </div>
  );
}
