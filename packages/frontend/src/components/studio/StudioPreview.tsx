import { TextHandles } from './TextHandles';
import { useAutoFocus } from '@/lib/useAutoFocus';
import { useResolvedMusic } from '@/lib/music';
import { pickLookExport } from '@/types';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Pause, Play, Redo2, Undo2, Loader2,
  Volume2, VolumeX, Repeat, Lock, Unlock, ZoomIn, ZoomOut, Maximize2,
} from 'lucide-react';
import { RemotionPreview } from '@/components/player/RemotionPreview';
import { useClipLook } from '@/lib/useClipLook';
import type { PlayerRef } from '@remotion/player';
import { Select } from '@/components/ui/Select';
import { dbGetTemplates } from '@/services/db';
import { PODCAST_TEMPLATES } from '@/data/premadeTemplates';
import { applyTemplate } from '@/lib/applyTemplate';
import { SAMPLE_FOOTAGE, sampleUrl, sampleVideoUrl, type SampleClipName } from '@/services/sampleFrame';
import { SPLIT_BOTTOM, resolveOut, type BrollTransition } from '@viral-clipper/shared/rendering/brollFx';
import type { BrollInsert } from '@viral-clipper/shared/compositions';
import { VIDEO_FILTERS } from '@viral-clipper/shared/rendering/videoGrade';
import { TRANSLATE_TARGETS } from '@/services/translationService';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { opfsGetBlobUrl } from '@/services/opfs';
import { useImageRatio } from '@/lib/useImageRatio';
import { usePreviewMedia, usePreviewSource } from '@/lib/usePreviewSource';
import { useStudioMedia } from '@/stores/studioMediaStore';
import { computeOutputDims } from '@/lib/outputDims';
import { cn } from '@/lib/cn';
import { liveSfx, smartSfx } from '@/lib/smartSfx';
import { playSfx, sfxLabel, sfxSyncSec } from '@/lib/sfxSounds';

type SfxMark = { t: number; sound: string; volume: number };
import type { ClipData, ExportSettings, LogoConfig, Template } from '@/types';
import type { StudioHistory } from './useStudioHistory';
import { PlatformOverlay } from '@/components/player/PlatformOverlay';
import { SafeAreaPicker, safePlatformOf } from '@/components/player/SafeAreaPicker';

const SHAPE_LABEL: Record<string, string> = {
  match_source: '9:16', vertical_9_16: '9:16', vertical: '9:16', tiktok: '9:16', instagram_reels: '9:16',
  portrait_4_5: '4:5', square: '1:1', horizontal: '16:9',
};
const LAYOUT_LABEL: Record<string, string> = {
  standard: 'Full frame', boxed: 'Framed', 'split-2h': 'Stacked', 'split-2v': 'Side by side',
  'split-3': '3 people', 'split-4': '4 people', gameplay: 'Gameplay', pip: 'Screen + host',
};

function fmtSrt(sec: number): string {
  const s = Math.max(0, sec);
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(Math.floor(s % 60)).padStart(2, '0');
  const ms = String(Math.round((s % 1) * 1000)).padStart(3, '0');
  return `${hh}:${mm}:${ss},${ms}`;
}

function buildSampleClip(
  id: string,
  startSec: number,
  durationSec: number,
  layout?: ClipData['edits'] extends infer E ? (E extends { layout?: infer L } ? L : never) : never,
): ClipData {
  const d = Math.max(3, durationSec);
  const t1 = startSec + d * 0.34;
  const t2 = startSec + d * 0.68;
  return {
    clip_id: id,
    index: 1,
    title: 'Your next clip starts here',
    start_time: startSec,
    end_time: startSec + d,
    duration: d,
    score: 0,
    preview_text: '',
    status: 'pending',
    output_file: null,
    edits: {
      titleColors: [0, 0, 1, 0, 0],
      ...(layout ? { layout } : {}),
    },
    entries: [
      { start: fmtSrt(startSec), end: fmtSrt(t1), text: 'Make every word worth watching' },
      { start: fmtSrt(t1), end: fmtSrt(t2), text: 'Your brand kit styles every clip' },
      { start: fmtSrt(t2), end: fmtSrt(startSec + d), text: 'Captions titles logo and layout' },
    ],
  };
}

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

export function StudioPreview({
  clips,
  clip,
  onClip,
  history,
  templatePicker,
  hideUndo = false,
  bare = false,
  summaryBar = false,
  previewLayout,
  playSignal = 0,
  onJumpSection,
  showBroll = false,
}: {
  /** Show sample B-roll pieces with the kit's B-roll settings (Brand kit's B-roll section). */
  showBroll?: boolean;
  clips: ClipData[];
  clip: ClipData | null;
  onClip: (id: string) => void;
  history?: StudioHistory;
  /** The page has its own undo/redo (Brand kit top bar). */
  hideUndo?: boolean;
  /** Just the player and its controls (a clip card on the clips page). */
  bare?: boolean;
  /** Show a template dropdown under the preview (Import tab). */
  templatePicker?: boolean;
  /** Reap-style Summary & Preview header, live pills, and zoom/lock bar (Brand kit page). */
  summaryBar?: boolean;
  /** Layout override used when no clips exist yet so Brand Kit layout changes preview live. */
  previewLayout?: NonNullable<ClipData['edits']>['layout'];
  /** Incrementing counter that restarts and plays the preview (e.g. when picking a Brand Kit). */
  playSignal?: number;
  /** Click a summary pill to jump straight to that Brand Kit category. */
  onJumpSection?: (section: 'captions' | 'layout' | 'background' | 'auto') => void;
}) {
  const project = useProjectStore((s) => s.currentProject);
  const styles = useStyleStore((s) => s.styles);
  const draftLogo = useStyleStore((s) => s.draftLogo);
  const draftMusic = useStyleStore((s) => s.draftMusic);
  const activeLogo = project ? project.logo_config : draftLogo;
  const activeMusicTracks = project ? (project.music_tracks ?? []) : draftMusic;
  const hasProjectVideo = !!project?.video_file?.path;

  // Source mode: null = auto (open project clip -> open project raw video -> bundled real sample).
  // Users can also explicitly switch to any bundled sample video (e.g. Two speakers for split layouts).
  const [forcedSample, setForcedSample] = useState<SampleClipName | null>(null);
  const effectiveLayout = clip?.edits?.layout ?? previewLayout ?? 'standard';
  const defaultSampleId: SampleClipName = effectiveLayout === 'split-2h' || effectiveLayout === 'split-2v' || effectiveLayout === 'split-3' || effectiveLayout === 'split-4'
    ? 'twoshot'
    : 'studio';
  const sampleId: SampleClipName = forcedSample ?? defaultSampleId;
  const sampleMeta = SAMPLE_FOOTAGE.find((s) => s.id === sampleId) ?? SAMPLE_FOOTAGE[0];

  const usingProjectMedia = hasProjectVideo && forcedSample === null;
  const previewSrc = usePreviewSource(usingProjectMedia ? clip : null);
  const previewMedia = usePreviewMedia(usingProjectMedia ? previewSrc : { opfsId: null, offsetSec: 0 });
  useAutoFocus(usingProjectMedia ? clip : null, usingProjectMedia ? project?.video_file?.path : undefined);

  // Build the real ClipData to render: real clip -> raw project video slice -> real bundled sample clip.
  const activeClip = useMemo<ClipData>(() => {
    if (usingProjectMedia && clip) return clip;
    if (usingProjectMedia && project?.video_file) {
      const total = project.video_file.duration || 30;
      const start = total > 12 ? Math.min(10, Math.floor(total * 0.12)) : 0;
      const dur = Math.min(8, Math.max(3, total - start));
      return buildSampleClip(`project-raw:${project.project_id}`, start, dur, effectiveLayout);
    }
    return buildSampleClip(`sample:${sampleMeta.id}`, 0, sampleMeta.duration, effectiveLayout);
  }, [usingProjectMedia, clip, project?.video_file, project?.project_id, effectiveLayout, sampleMeta.id, sampleMeta.duration]);

  const activeVideoUrl = usingProjectMedia ? previewMedia.url : sampleVideoUrl(sampleMeta.id);
  const activeVideoOffset = usingProjectMedia && clip ? previewMedia.offsetSec : 0;
  const activeSourceAspect = usingProjectMedia
    ? (project?.video_file?.width && project?.video_file?.height ? project.video_file.width / project.video_file.height : 16 / 9)
    : sampleMeta.aspect;

  const logoUrl = useMediaUrl(activeLogo?.file_id);
  const logoRatio = useImageRatio(logoUrl);
  const music = useResolvedMusic(styles.export, activeMusicTracks, undefined, clip?.clip_id);
  // The sound effects this clip gets (placed ones, or what the kit would place), on the preview's timeline.
  const sfxMarks = useMemo<SfxMark[]>(() => {
    const ex = styles.export;
    const placed = activeClip.edits?.sfxFilled ? (liveSfx(activeClip, ex) ?? [])
      : [...(activeClip.edits?.sfx ?? []), ...((ex.sfx_auto || ex.sound_effects) ? smartSfx(activeClip, ex, { title: styles.title.enabled !== false && !!activeClip.title }) : [])];
    return placed.map((p) => ({ t: p.at - activeClip.start_time, sound: p.sound, volume: p.volume ?? 1 }))
      .filter((m) => m.t >= 0 && m.t <= activeClip.duration).sort((a, b) => a.t - b.t);
  }, [activeClip, styles.export, styles.title.enabled]);
  const musicUrl = useMediaUrl(music.kind === 'track' ? music.track.path : undefined);
  const dims = computeOutputDims(styles.export, project?.video_file?.width, project?.video_file?.height);

  // Template cards play this same real clip when hovered.
  useEffect(() => {
    useStudioMedia.setState({
      clip: activeClip,
      url: activeVideoUrl,
      offsetSec: activeVideoOffset,
      width: dims.width,
      height: dims.height,
      sourceAspect: activeSourceAspect,
    });
  }, [activeClip, activeVideoUrl, activeVideoOffset, dims.width, dims.height, activeSourceAspect]);
  useEffect(() => () => useStudioMedia.setState({ clip: null, url: null }), []);

  const idx = usingProjectMedia && clip ? clips.findIndex((c) => c.clip_id === clip.clip_id) : -1;
  const [player, setPlayer] = useState<PlayerRef | null>(null);
  // "Show on preview" (Intro & Outro): pause on the card so its image can be dragged.
  useEffect(() => {
    const go = (ev: Event) => {
      const at = (ev as CustomEvent<{ at?: 'intro' | 'outro' }>).detail?.at;
      if (!player || !at) return;
      const ex = useStyleStore.getState().styles.export;
      const sec = at === 'intro' ? Math.min(0.6, (ex.intro_seconds ?? 1.6) / 2) : Math.max(0, activeClip.duration - (ex.outro_seconds ?? 2) / 2);
      player.pause();
      player.seekTo(Math.round(sec * 30));
    };
    window.addEventListener('openclip:preview-seek', go);
    return () => window.removeEventListener('openclip:preview-seek', go);
  }, [player, activeClip.duration]);
  const [playing, setPlaying] = useState(false);
  const wantPlayRef = useRef(false);
  const lastSignalRef = useRef(playSignal);
  const [loop, setLoop] = useState(true);
  const [locked, setLocked] = useState(false);
  const [zoomPct, setZoomPct] = useState(100);
  const [relTime, setRelTime] = useState(0);

  const previewBoxRef = useRef<HTMLDivElement>(null);

  const startPlayback = useCallback((p: PlayerRef | null, fromStart = false) => {
    if (!p) return;
    wantPlayRef.current = true;
    if (fromStart) {
      try { p.seekTo(0); } catch { /* ignore */ }
    }
    try { p.play(); } catch { /* ignore */ }
    setPlaying(!!p.isPlaying?.());
    // Firefox/Safari can block unmuted playback after async Brand Kit loads;
    // if the underlying <video> stayed paused while ready, retry muted so the preview still plays.
    window.setTimeout(() => {
      if (!wantPlayRef.current || !previewBoxRef.current) return;
      const vid = previewBoxRef.current.querySelector('video');
      if (vid && vid.paused && vid.readyState >= 2) {
        try {
          p.mute();
          p.play();
          setPlaying(!!p.isPlaying?.());
        } catch { /* ignore */ }
      }
    }, 180);
  }, []);

  const togglePlay = useCallback(() => {
    if (!player) return;
    if (player.isPlaying?.()) {
      wantPlayRef.current = false;
      player.pause();
      setPlaying(false);
    } else {
      startPlayback(player, false);
    }
  }, [player, startPlayback]);

  useEffect(() => {
    if (!player) {
      setPlaying(false);
      return;
    }
    const on = () => setPlaying(true);
    const off = () => {
      setPlaying(false);
      setRelTime((player.getCurrentFrame?.() ?? 0) / 30);
    };
    const onEnded = () => {
      if (!loop) {
        wantPlayRef.current = false;
        setPlaying(false);
      }
    };
    const onFrame = (e: { detail: { frame: number } }) => {
      const isNowPlaying = !!player.isPlaying?.();
      setPlaying((prev) => (prev === isNowPlaying ? prev : isNowPlaying));
      if (!isNowPlaying) setRelTime(e.detail.frame / 30);
    };
    player.addEventListener('play', on);
    player.addEventListener('pause', off);
    player.addEventListener('ended', onEnded);
    player.addEventListener('frameupdate', onFrame);
    setPlaying(!!player.isPlaying?.());
    setRelTime((player.getCurrentFrame?.() ?? 0) / 30);

    // If playback was active before a video/layout remount (e.g. clicking Two Speakers),
    // resume automatically on the new player instance instead of deadlocking paused.
    let raf = 0;
    if (wantPlayRef.current && !player.isPlaying?.()) {
      raf = requestAnimationFrame(() => {
        if (wantPlayRef.current && !player.isPlaying?.()) {
          try { player.play(); } catch { /* ignore */ }
          setPlaying(!!player.isPlaying?.());
        }
      });
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      player.removeEventListener('play', on);
      player.removeEventListener('pause', off);
      player.removeEventListener('ended', onEnded);
      player.removeEventListener('frameupdate', onFrame);
    };
  }, [player, loop]);

  // Clicking a Brand Kit in the left panel starts playing from the start so the user sees it live.
  useEffect(() => {
    if (playSignal === lastSignalRef.current) return;
    lastSignalRef.current = playSignal;
    wantPlayRef.current = true;
    if (!player) return;
    const raf = requestAnimationFrame(() => {
      startPlayback(player, true);
    });
    return () => cancelAnimationFrame(raf);
  }, [playSignal, player, startPlayback]);

  const vertical = dims.height > dims.width;

  // Source selector options: project clips (or raw project video) + real bundled samples.
  const sourceValue = forcedSample
    ? `sample:${forcedSample}`
    : (usingProjectMedia && clip ? `clip:${clip.clip_id}` : usingProjectMedia ? 'project:raw' : `sample:${sampleMeta.id}`);
  const sourceOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string; group?: string; hint?: string }> = [];
    if (hasProjectVideo && clips.length > 0) {
      clips.forEach((c, i) => opts.push({
        value: `clip:${c.clip_id}`,
        label: `${i + 1}. ${c.edits?.customTitle ?? c.title}`,
        group: 'Your project clips',
        hint: `${Math.round(c.duration)}s${c.score ? ` · score ${c.score}` : ''}`,
      }));
    } else if (hasProjectVideo && project?.video_file) {
      opts.push({
        value: 'project:raw',
        label: project.name || project.video_file.filename || 'Your video',
        group: 'Your project',
        hint: 'Live preview from your video',
      });
    }
    SAMPLE_FOOTAGE.forEach((s) => opts.push({
      value: `sample:${s.id}`,
      label: s.label,
      group: 'Sample footage',
      hint: s.hint,
    }));
    return opts;
  }, [hasProjectVideo, clips, project?.name, project?.video_file]);

  const onSourceChange = (val: string) => {
    if (val.startsWith('sample:')) {
      setForcedSample(val.slice(7) as SampleClipName);
    } else if (val.startsWith('clip:')) {
      setForcedSample(null);
      onClip(val.slice(5));
    } else {
      setForcedSample(null);
    }
  };

  // Live summary pill readouts (Brand Kit mode).
  const sub = styles.subtitle;
  const exp = styles.export;
  const ratioLabel = SHAPE_LABEL[exp.format] ?? exp.format;
  const extraCount = exp.extra_formats?.filter((f) => f !== exp.format).length ?? 0;
  const layoutText = effectiveLayout === 'boxed' && (exp.frame === 'post-light' || exp.frame === 'post-dark')
    ? 'Social post'
    : (LAYOUT_LABEL[effectiveLayout] ?? effectiveLayout);
  const activeFilter = VIDEO_FILTERS.find((f) => f.id === exp.video_filter && f.id !== 'none')?.label;
  const translateLang = exp.auto_translate ? TRANSLATE_TARGETS.find((t) => t.code === exp.auto_translate)?.name : null;

  return (
    <div className="flex h-full w-full min-w-0 min-h-0 flex-col items-center gap-2.5">
      {bare ? null : summaryBar ? (
        <div className="w-full min-w-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="shrink-0 text-sm font-semibold text-text">Summary &amp; Preview</h2>
            <div className="flex min-w-0 items-center gap-1">
              {usingProjectMedia && clips.length > 1 && (
                <>
                  <button type="button" aria-label="Previous clip" disabled={idx <= 0} onClick={() => onClip(clips[idx - 1].clip_id)}
                    className="shrink-0 rounded-lg p-1 text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
                  <button type="button" aria-label="Next clip" disabled={idx < 0 || idx >= clips.length - 1} onClick={() => onClip(clips[idx + 1].clip_id)}
                    className="shrink-0 rounded-lg p-1 text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
                </>
              )}
              <Select
                ariaLabel="Preview footage"
                size="sm"
                className="min-w-0 max-w-[190px]"
                value={sourceValue}
                onChange={onSourceChange}
                options={sourceOptions}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]" aria-label="Current kit summary">
            <button type="button" onClick={() => onJumpSection?.('captions')}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-text-muted ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-text">
              <span className="text-text-dim">Font</span>
              <span className="max-w-[110px] truncate font-medium text-text">{sub.enabled === false ? 'Off' : `${sub.font_name || 'Inter'} · ${Math.round(sub.font_size ?? 46)}`}</span>
            </button>
            {sub.enabled !== false && (
              <>
                <button type="button" onClick={() => onJumpSection?.('captions')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-text-muted ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-text">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full ring-1 ring-white/25" style={{ background: sub.primary_color }} />
                  <span>Color</span>
                </button>
                <button type="button" onClick={() => onJumpSection?.('captions')}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-text-muted ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-text">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full ring-1 ring-white/25" style={{ background: sub.highlight_color }} />
                  <span>Highlight</span>
                </button>
              </>
            )}
            <button type="button" onClick={() => onJumpSection?.('layout')}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-text-muted ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-text">
              <span className="text-text-dim">Ratio</span>
              <span className="font-medium text-text">{ratioLabel}{extraCount > 0 ? ` +${extraCount}` : ''}</span>
            </button>
            <button type="button" onClick={() => onJumpSection?.('layout')}
              className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-text-muted ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-text">
              <span className="text-text-dim">Layout</span>
              <span className="font-medium text-text">{layoutText}</span>
            </button>
            {activeFilter && (
              <button type="button" onClick={() => onJumpSection?.('background')}
                className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-text-muted ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-text">
                <span className="text-text-dim">Filter</span>
                <span className="font-medium text-text">{activeFilter}</span>
              </button>
            )}
            {translateLang && (
              <button type="button" onClick={() => onJumpSection?.('auto')}
                className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1 text-text-muted ring-1 ring-white/[0.08] transition hover:bg-white/[0.08] hover:text-text">
                <span className="text-text-dim">Translate</span>
                <span className="font-medium text-text">{translateLang}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button type="button" aria-label="Previous clip" disabled={idx <= 0} onClick={() => onClip(clips[idx - 1].clip_id)}
              className="shrink-0 rounded-lg p-1.5 text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ChevronLeft className="h-4 w-4" /></button>
            <Select ariaLabel="Clip to preview" size="sm" className="min-w-0 flex-1 max-w-[340px]" value={sourceValue} onChange={onSourceChange} options={sourceOptions} />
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
      )}

      <div ref={previewBoxRef} className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-xl bg-black/35 p-2 ring-1 ring-white/[0.05]" style={{ containerType: 'size' }}>
        <div
          className="relative overflow-hidden rounded-xl bg-black shadow-2xl ring-1 ring-white/12 transition-transform duration-150"
          style={{
            aspectRatio: `${dims.width}/${dims.height}`,
            width: `min(100cqw, calc(100cqh * ${dims.width} / ${dims.height}))`,
            height: `min(100cqh, calc(100cqw * ${dims.height} / ${dims.width}))`,
            transform: zoomPct !== 100 ? `scale(${zoomPct / 100})` : undefined,
          }}
        >
          {activeVideoUrl ? (
            <StudioPlayer
              showBroll={showBroll}
              clip={activeClip}
              videoUrl={activeVideoUrl}
              videoOffsetSec={activeVideoOffset}
              width={dims.width}
              height={dims.height}
              onPlayer={setPlayer}
              logoUrl={logoUrl}
              logoConfig={activeLogo}
              musicUrl={music.kind === 'builtin' ? music.url : music.kind === 'track' ? musicUrl ?? undefined : undefined}
              musicVolume={music.kind === 'none' ? undefined : music.volume}
              sourceAspect={activeSourceAspect}
              loop={loop}
            />
          ) : (
            <div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-text-dim" aria-label="Loading preview" /></div>
          )}
          {vertical && <PlatformOverlay platform={safePlatformOf(styles.export)} />}
          {!bare && (!player || !playing) && !locked && (
            <TextHandles
              hasTitle={!!(activeClip.edits?.customTitle ?? activeClip.title)}
              history={history}
              aspect={dims.width / dims.height}
              clip={usingProjectMedia ? clip : null}
              relTime={relTime}
              durationSec={activeClip.duration}
              logo={activeLogo && logoUrl ? { x: activeLogo.x ?? 50, y: activeLogo.y ?? 85, size: activeLogo.size ?? 15, ratio: logoRatio } : null}
            />
          )}
          {player && (
            <button type="button" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}
              className="absolute inset-0 z-10 flex items-center justify-center focus-visible:outline-none">
              {!playing && (
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 text-white ring-1 ring-white/15 backdrop-blur-sm transition hover:bg-black/75">
                  <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {player && (
        <PlayerBar
          player={player}
          playing={playing}
          onTogglePlay={togglePlay}
          durationSec={activeClip.duration}
          loop={loop}
          onLoop={() => setLoop((v) => !v)}
          stacked={summaryBar}
          sfx={sfxMarks}
        />
      )}

      {bare ? null : summaryBar ? (
        <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
          {vertical ? <SafeAreaPicker /> : <span className="text-[11px] tabular-nums text-text-dim">{dims.width}×{dims.height}</span>}
          <div className="ml-auto flex items-center gap-1 text-xs text-text-muted">
            <button type="button" aria-label="Zoom out preview" disabled={zoomPct <= 70} onClick={() => setZoomPct((z) => Math.max(70, z - 10))}
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ZoomOut className="h-3.5 w-3.5" /></button>
            <span className="w-10 text-center font-mono text-[11px] tabular-nums">{zoomPct}%</span>
            <button type="button" aria-label="Zoom in preview" disabled={zoomPct >= 130} onClick={() => setZoomPct((z) => Math.min(130, z + 10))}
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><ZoomIn className="h-3.5 w-3.5" /></button>
            <button type="button" aria-label="Fit preview" title="Reset zoom to 100%" disabled={zoomPct === 100} onClick={() => setZoomPct(100)}
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-white/[0.06] hover:text-text disabled:opacity-30"><Maximize2 className="h-3.5 w-3.5" /></button>
            <button type="button" aria-label={locked ? 'Unlock preview handles' : 'Lock preview handles'} title={locked ? 'Unlock drag handles' : 'Lock drag handles'} aria-pressed={locked}
              onClick={() => setLocked((v) => !v)}
              className={cn('flex h-7 w-7 items-center justify-center rounded-md transition', locked ? 'bg-accent/15 text-accent ring-1 ring-accent/40' : 'hover:bg-white/[0.06] hover:text-text')}>
              {locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      ) : (
        <>
          {vertical && <SafeAreaPicker />}
          {templatePicker && <TemplatePicker />}
          <p className="text-xs tabular-nums text-text-dim">{dims.width}×{dims.height}{history ? ' · saved automatically' : ''}</p>
        </>
      )}
    </div>
  );
}

const StudioPlayer = memo(function StudioPlayer({
  clip, videoUrl, videoOffsetSec, width, height, logoUrl, logoConfig, musicUrl, musicVolume, sourceAspect, loop, onPlayer, showBroll,
}: {
  showBroll?: boolean;
  clip: ClipData; videoUrl: string; videoOffsetSec?: number; width: number; height: number; onPlayer: (p: PlayerRef | null) => void;
  logoUrl?: string; logoConfig?: LogoConfig | null; musicUrl?: string; musicVolume?: number; sourceAspect?: number; loop: boolean;
}) {
  const projectExp = useStyleStore((s) => s.styles.export);
  const edits = clip.edits;
  const look = useClipLook(edits?.templateId);
  const exp = look ? { ...projectExp, ...pickLookExport(look.export) } : projectExp;
  const layout = edits?.layout;
  const split = (layout === 'pip' && !edits?.pipConfig) || layout === 'gameplay' || layout === 'split-2v'
    || layout === 'split-2h' || layout === 'split-3' || layout === 'split-4' ? layout : undefined;
  const previewClip = edits?.customTitle != null ? { ...clip, title: edits.customTitle } : clip;
  const brolls = showBroll ? sampleBrolls(exp, clip.duration) : undefined;
  return (
    <RemotionPreview
      key={`${clip.clip_id}:${videoUrl}:${showBroll ? 'broll' : ''}`}
      brolls={brolls}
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
      logoX={logoConfig?.x}
      logoY={logoConfig?.y}
      logoSize={logoConfig?.size}
      logoOpacity={logoConfig?.opacity}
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
      initialSec={showBroll ? Math.min(1.9, clip.duration / 2) : Math.min(1.4, clip.duration / 3)}
      loop={loop}
    />
  );
});

/**
 * Two or three sample B-roll pieces that follow the kit's B-roll settings:
 * where they go (full, split, mix), the in and out effects (several cycle
 * through in order, like the random pick does), and the colour.
 */
function sampleBrolls(exp: ExportSettings, duration: number): BrollInsert[] {
  const fps = 30;
  const mix = !!exp.broll_transition_mix;
  const ins: BrollTransition[] = mix && exp.broll_transitions_in?.length ? exp.broll_transitions_in : [exp.broll_transition ?? 'fade'];
  const outs: BrollTransition[] = mix && exp.broll_transitions_out?.length ? exp.broll_transitions_out : [resolveOut(exp.broll_transition, exp.broll_transition_out)];
  const times = [[1.2, 3.4], [4.6, 6.8], [8, 10.2]].filter(([, b]) => b <= duration - 0.3);
  return times.map(([a, b], i) => {
    const split = exp.broll_layout === 'split' || (exp.broll_layout === 'mix' && i % 2 === 1);
    return {
      src: sampleUrl(i % 2 ? 'twoshot' : 'studio'), kind: 'image' as const,
      startFrame: Math.round(a * fps), durationInFrames: Math.round((b - a) * fps),
      transition: ins[i % ins.length], transitionOut: outs[i % outs.length],
      placement: split ? { ...SPLIT_BOTTOM } : null,
      ...(exp.broll_grade ? { grade: exp.broll_grade } : {}),
      seed: i + 1,
    };
  });
}

/** Pick a premade or saved brand kit; the choice is applied and remembered for new projects. */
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
          return saved.length
            ? [...saved.map((t) => ({ value: `saved:${t.template_id}`, label: t.name, group: 'Your brand kits' })), ...premade]
            : [...premade, { value: '__none', label: 'No saved brand kits yet', group: 'Your brand kits', disabled: true }];
        })()} />
      {busy && <Loader2 className="h-4 w-4 animate-spin text-text-dim" aria-label="Applying" />}
    </div>
  );
}

const fmtTime = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** Play, scrub, time, sound and loop under the preview. */
function PlayerBar({
  player, playing, onTogglePlay, durationSec, loop, onLoop, stacked = false, sfx = [],
}: {
  player: PlayerRef; playing: boolean; onTogglePlay: () => void; durationSec: number; loop: boolean; onLoop: () => void; stacked?: boolean;
  /** Sound effects: marked on the seek bar and played as the preview passes them. */
  sfx?: SfxMark[];
}) {
  const fps = 30;
  const [frame, setFrame] = useState(0);
  const [muted, setMuted] = useState(() => player.isMuted());
  useEffect(() => {
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onMute = () => setMuted(player.isMuted());
    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('mutechange', onMute);
    setFrame(player.getCurrentFrame());
    setMuted(player.isMuted());
    return () => { player.removeEventListener('frameupdate', onFrame); player.removeEventListener('mutechange', onMute); };
  }, [player]);
  const total = Math.max(1, Math.round(durationSec * fps));
  // Play each sound as the playhead reaches it (started early by its sync point, like the export).
  const last = useRef(0);
  useEffect(() => {
    const prev = last.current;
    last.current = frame;
    if (!playing || player.isMuted() || frame < prev || frame - prev > 15) return;
    const a = prev / fps, b = frame / fps;
    for (const m of sfx) {
      const start = m.t - sfxSyncSec(m.sound);
      if (start > a && start <= b) void playSfx(m.sound, m.volume);
      else if (start <= 0 && prev === 0 && frame > 0 && m.t <= b) void playSfx(m.sound, m.volume, -start);
    }
  }, [frame]); // eslint-disable-line react-hooks/exhaustive-deps
  const marks = sfx.length > 0 && (
    <div aria-hidden className="pointer-events-none relative h-1.5">
      {sfx.map((m, i) => (
        <span key={i} title={sfxLabel(m.sound)} className="absolute top-0 h-1.5 w-1 -translate-x-1/2 rounded-full bg-accent/80" style={{ left: `${(m.t / Math.max(durationSec, 0.01)) * 100}%` }} />
      ))}
    </div>
  );
  const marksLabel = sfx.length > 0 ? `${sfx.length} sound effect${sfx.length === 1 ? '' : 's'}` : null;

  if (stacked) {
    return (
      <div className="w-full space-y-1.5 rounded-xl bg-black/25 px-3 py-2 ring-1 ring-white/[0.06]">
        <div className="flex items-center gap-2.5">
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-text-muted">{fmtTime(frame / fps)}</span>
          <div className="min-w-0 flex-1">
            {marks}
            <input type="range" min={0} max={total - 1} value={Math.min(frame, total - 1)} aria-label="Seek"
              onChange={(e) => player.seekTo(Number(e.target.value))}
              className="h-1 w-full cursor-pointer accent-[var(--color-accent)]" />
          </div>
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-text-dim">{fmtTime(durationSec)}</span>
        </div>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <button type="button" onClick={onTogglePlay} aria-label={playing ? 'Pause' : 'Play'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-text hover:bg-white/[0.08]">
              {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
            </button>
            <button type="button" onClick={() => (muted ? player.unmute() : player.mute())} aria-label={muted ? 'Unmute' : 'Mute'}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text">
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
          {marksLabel && <span className="ml-auto mr-2 text-[11px] text-text-dim">{marksLabel}</span>}
          <button type="button" onClick={onLoop} aria-label={loop ? 'Loop on' : 'Loop off'} aria-pressed={loop} title="Loop preview"
            className={cn('flex h-8 w-8 items-center justify-center rounded-lg transition', loop ? 'text-accent bg-accent/10' : 'text-text-dim hover:bg-white/[0.06] hover:text-text')}>
            <Repeat className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // Narrow players (a clip card) put the seek bar on its own full-width row.
  return (
    <div className="@container w-full max-w-[420px]">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <button type="button" onClick={onTogglePlay} aria-label={playing ? 'Pause' : 'Play'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-black hover:bg-accent-hover">
          {playing ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
        </button>
        <input type="range" min={0} max={total - 1} value={Math.min(frame, total - 1)} aria-label="Seek"
          onChange={(e) => player.seekTo(Number(e.target.value))}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-[var(--color-accent)] @max-[359px]:order-first @max-[359px]:basis-full @max-[359px]:py-2" />
        <span className="shrink-0 text-xs tabular-nums text-text-muted @max-[359px]:mr-auto">{fmtTime(frame / fps)} / {fmtTime(durationSec)}</span>
        <button type="button" onClick={() => (muted ? player.unmute() : player.mute())} aria-label={muted ? 'Unmute' : 'Mute'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted ring-1 ring-white/10 hover:text-text">
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
