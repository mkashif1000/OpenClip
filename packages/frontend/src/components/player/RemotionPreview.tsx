import { useEffect, useState } from 'react';
import { layoutLookFrom } from '@/lib/layoutLook';
import { withVideoGrade } from '@viral-clipper/shared/compositions';
import { hasVideoGrade, videoGradeFilter, videoVignette } from '@viral-clipper/shared/rendering/videoGrade';
import { pickLookExport } from '@/types';
import { focusOnScreen, objectPositionFor } from '@/services/frameFocus';
import { subtitleStyleFromConfig } from '@viral-clipper/shared/rendering/subtitleConfig';
import { titleStyleFromConfig } from '@viral-clipper/shared/rendering/titleConfig';
import { scaleSubtitleConfig, scaleTitleConfig } from '@viral-clipper/shared/rendering/scale';
import { captionEntries, entrySpeakers, isTranslated } from '@/lib/captionEntries';
import { buildClipExtras } from '@/lib/clipExtras';
import { onCardImageLoaded } from '@/lib/cardImages';
import { isStitchedPlayback, remapCaptionsToSegments, remapSpansToSegments, resolvePlaybackSegments } from '@/lib/clipSegments';
import { hookOptionsFrom } from '@/lib/hookOptions';
import { cameraFrom, zoomOn } from '@/lib/camera';
import { hookEndSec } from '@viral-clipper/shared/rendering/hook';
import { censorText } from '@viral-clipper/shared/rendering/captionExtras';
import { musicPlanFor, titleRangeOf } from '@/lib/musicPlan';
import { Player, type PlayerRef } from '@remotion/player';
import {
  ClipComposition, PIPComposition, HybridComposition, MultiSplitComposition,
  type SplitLayout,
} from '@viral-clipper/shared/compositions';
import { useStyleStore } from '@/stores/styleStore';
import type { ClipData, SubtitleStyle, TitleStyle, PIPBox } from '@/types';

export type { PlayerRef };

interface PipPreviewOverride {
  contentBox: PIPBox;
  speakerBox: PIPBox;
  splitRatio: number;
  pipStartSec?: number;
  pipEndSec?: number;
}

interface RemotionPreviewProps {
  clip?: ClipData | null;
  videoSegmentUrl: string;
  /** Source second the video file starts at (a smooth preview copy starts a little before the clip). */
  videoOffsetSec?: number;
  musicSrc?: string;
  musicVolume?: number;
  logoSrc?: string;
  logoX?: number;
  logoY?: number;
  logoSize?: number;
  logoOpacity?: number;
  width?: number;
  height?: number;
  autoPlay?: boolean;
  /** Start the paused preview this many seconds in (so animated captions are visible). */
  initialSec?: number;
  controls?: boolean;
  loop?: boolean;
  style?: React.CSSProperties;
  // Overrides for per-clip customization (Re-PIP modal)
  overrideSubtitle?: SubtitleStyle;
  /** This clip's own template (captions, title, frame); the project's when absent. */
  overrideLook?: import('@/types').StyleConfig | null;
  overrideTitle?: TitleStyle;
  overridePip?: PipPreviewOverride;
  /** Forwarded ref to the underlying Remotion Player for external control. */
  playerRef?: React.Ref<PlayerRef>;
  /** Play faster or slower (the editor's clip speed). */
  playbackRate?: number;
  /** Per-clip B-roll inserts, in OUTPUT-frame coordinates. */
  brolls?: import('@viral-clipper/shared/compositions').BrollInsert[];
  /** Override the title font family (clip.edits.titleFont). */
  titleFontName?: string;
  /** Force a multi-source split layout (gameplay / split-2v / split-2h / split-3 / split-4). */
  splitLayout?: SplitLayout;
  /** Frame around a boxed video; defaults to the project's export settings. */
  frame?: import('@viral-clipper/shared/rendering/frames').FrameOptions;
  /** Source video width / height (split layouts fit crops with it). */
  sourceAspect?: number;
  /** Full frame: the point of the source to keep centred (from Edit, or found automatically). */
  frameFocus?: { x: number; y: number } | null;
  /** A followed subject's path (Edit → Framing → Follow something). */
  followPath?: Array<[number, number, number]> | null;
  /** Per-region source crops for split layouts (normalized [0,1], region order). */
  regionCrops?: Array<{ x: number; y: number; w: number; h: number }>;
  /** Clip-relative window (seconds) the split layout applies in. */
  splitRange?: { start: number; end: number } | null;
  /** Per-word color tiers for the title (multi-color titles). */
  titleWordColors?: number[];
  /** Render the boxed layout (centered rounded inset on black). */
  boxed?: boolean;
  /** Boxed inset corner radius in composition px. */
  boxRadiusPx?: number;
  /** Boxed inset geometry as % of frame (centered horizontally). */
  boxWidthPct?: number;
  boxHeightPct?: number;
  boxYPct?: number;
  /** Override the export switches for keyword colors / emoji (demos). */
  captionExtras?: { keywordHighlight?: boolean; autoEmoji?: boolean; autoZoom?: boolean };
  /** Real word times per caption entry (see lib/wordTimes), for on-beat word styles. */
  wordTimes?: Array<Array<[number, number]> | null>;
  /** Kept parts when cuts are previewed (smooth skipping). */
  keeps?: Array<{ start: number; end: number }> | null;
}

export function RemotionPreview({
  clip,
  videoSegmentUrl,
  videoOffsetSec,
  musicSrc,
  musicVolume,
  logoSrc,
  logoX,
  logoY,
  logoSize,
  logoOpacity,
  width,
  height,
  autoPlay = true,
  initialSec,
  controls = true,
  loop = true,
  style,
  overrideSubtitle,
  overrideLook,
  overrideTitle,
  overridePip,
  playerRef,
  playbackRate,
  brolls,
  titleFontName,
  splitLayout,
  regionCrops,
  sourceAspect,
  frameFocus,
  followPath,
  frame,
  splitRange,
  titleWordColors,
  boxed,
  boxRadiusPx,
  boxWidthPct,
  boxHeightPct,
  boxYPct,
  captionExtras,
  wordTimes,
  keeps,
}: RemotionPreviewProps) {
  // Image intro/outro cards: draw again once their picture has loaded.
  const [, bumpCards] = useState(0);
  useEffect(() => onCardImageLoaded(() => bumpCards((n) => n + 1)), []);
  const { styles } = useStyleStore();
  const exp = overrideLook ? { ...styles.export, ...pickLookExport(overrideLook.export) } : styles.export;
  const subtitle = overrideSubtitle ?? overrideLook?.subtitle ?? styles.subtitle;
  const title = overrideTitle ?? overrideLook?.title ?? styles.title;

  const hookOpts = hookOptionsFrom(exp);
  const sourceWidth = width ?? exp.width;
  const sourceHeight = height ?? exp.height;
  // CanvasOverlay already caps each preview canvas backing store to the actual
  // on-screen display pixels, and the <video> uses the preview proxy. Keeping
  // the composition in exact output coordinates guarantees 1:1 preview/export
  // typography and geometry parity on every device tier.
  const compWidth = Math.max(2, Math.round(sourceWidth));
  const compHeight = Math.max(2, Math.round(sourceHeight));
  const fps = 30;
  // Stitched clips (Auto Hook cold-open or multi-section narrative clips) play
  // segments back-to-back from frame 0 with output-time remapped captions.
  const stitched = isStitchedPlayback(clip, !!exp.auto_hook);
  const stitchedSegments = stitched && clip
    ? resolvePlaybackSegments(clip, !!exp.auto_hook, keeps?.length ? keeps : null, clip.edits?.cutRanges)
    : null;
  const rawEntries = captionEntries(clip, exp.caption_language);
  const remapped = stitchedSegments?.length
    ? remapCaptionsToSegments(rawEntries, wordTimes, stitchedSegments)
    : null;
  const effectiveEntries = remapped ? remapped.entries : rawEntries;
  const effectiveWordTimes = remapped ? remapped.wordTimes : wordTimes;
  const effectiveClipStart = remapped ? 0 : (clip?.start_time ?? 0);
  const duration = remapped ? Math.max(0.5, remapped.totalDuration) : (clip?.duration ?? 30);
  const durationInFrames = Math.max(Math.ceil(duration * fps), 1);


  // Determine which composition to use. Split/gameplay layouts win when set,
  // otherwise we fall back to the PIP override or the plain ClipComposition.
  const hasPartialPip = overridePip && overridePip.pipStartSec != null && overridePip.pipEndSec != null;
  const hasFullPip = overridePip && !hasPartialPip;
  const Component = splitLayout
    ? MultiSplitComposition
    : hasPartialPip ? HybridComposition : hasFullPip ? PIPComposition : ClipComposition;

  const baseProps: Record<string, any> = {
    ...(videoOffsetSec ? { videoOffsetSec } : {}),
    // Split-screen B-roll re-frames the speaker on the face; the seam line comes from the template.
    ...(frameFocus && sourceAspect && !boxed && !splitLayout ? { faceFocus: frameFocus, sourceAspect } : {}),
    ...(followPath?.length && sourceAspect && !boxed && !splitLayout ? { followPath, sourceAspect } : {}),
    ...(exp.split_line_color ? { splitLineColor: exp.split_line_color, splitLineWidth: exp.split_line_width } : {}),
    ...(hasVideoGrade(exp) ? { videoGrade: { filter: videoGradeFilter(exp), vignette: videoVignette(exp) } } : {}),
    videoSrc: videoSegmentUrl,
    title: (exp.censor_captions ? censorText : (t: string) => t)(clip?.edits?.customTitle ?? clip?.title ?? 'Sample Title That Wraps to Multiple Lines'),
    entries: effectiveEntries,
    extras: buildClipExtras(clip ? { ...clip, start_time: effectiveClipStart, end_time: effectiveClipStart + duration, duration } : clip, exp),
    ...(stitchedSegments?.length ? { stitchedSegments } : (keeps && keeps.length > 1 ? { keeps } : {})),
    ...(hookOpts && !boxed && !splitLayout && !overridePip ? { hook: hookOpts, hookEndSec: hookEndSec(effectiveEntries, effectiveClipStart, hookOpts) } : {}),
    ...((captionExtras?.autoZoom ?? zoomOn(exp)) ? { autoZoom: true, zoomEntries: effectiveEntries, zoomKeywords: clip?.keywords, camera: cameraFrom(exp, !!frameFocus),
      zoomWindows: clip?.edits?.zooms ? (stitchedSegments?.length ? remapSpansToSegments(clip.edits.zooms, stitchedSegments) : clip.edits.zooms) : null } : {}),
    clipStartSec: effectiveClipStart,
    // Title style
    titleStyle: titleStyleFromConfig(scaleTitleConfig({ ...title, ...(clip?.edits?.titleShow ? { enabled: true } : {}), font_name: titleFontName ?? clip?.edits?.titleFont ?? title.font_name }, compWidth, compHeight), compWidth, compHeight, titleWordColors ?? clip?.edits?.titleColors),
    titleEnabled: title.enabled || !!clip?.edits?.titleShow,
    titleShowSeconds: title.show_seconds,
    ...(clip?.edits?.titleRange ? { titleRange: (() => { const r = titleRangeOf(clip, title.show_seconds); return { start: r.start - clip.start_time, end: r.end - clip.start_time }; })() } : {}),
    titleFontSize: title.font_size ?? undefined,
    titleFontColor: title.font_color,
    titleBgColor: title.bg_color,
    titleBgOpacity: title.bg_opacity,
    titlePadding: title.padding,
    titlePosition: title.position as 'top' | 'center' | 'bottom',
    titlePositionY: title.position_y,
    titleBorderRadius: title.border_radius,
    titleMaxChars: title.max_chars_per_line ?? undefined,
    ...(title.max_width != null ? { titleMaxWidthPct: title.max_width } : {}),
    titleFontName: titleFontName ?? clip?.edits?.titleFont ?? title.font_name,
    titleHighlightColor: title.highlight_color ?? '#FFD23F',
    titleAccentColor: title.accent_color ?? '#FF4D4D',
    titleWordColors: titleWordColors ?? clip?.edits?.titleColors,
    // Boxed layout (centered rounded inset) — only meaningful for ClipComposition.
    ...(boxed ? { boxed: true, boxRadiusPx: boxRadiusPx ?? 40, boxWidthPct, boxHeightPct, boxYPct,
      frame: frame ?? { style: exp.frame ?? 'none', name: exp.frame_name, handle: exp.frame_handle, verified: exp.frame_verified, bg: exp.frame_bg } } : {}),
    // Pass through B-roll overlays so the live preview shows what the export
    // will actually render at each broll span.
    ...(brolls && brolls.length ? { brolls } : {}),
    ...(frameFocus && sourceAspect && !boxed && !splitLayout ? { videoPosition: objectPositionFor(frameFocus, sourceAspect, compWidth / compHeight),
      zoomOrigin: focusOnScreen(frameFocus, sourceAspect, compWidth / compHeight) } : {}),
    // Automatic layout: split stretches drawn over the normal video (vertical output only, like the export).
    ...(!boxed && !splitLayout && clip?.edits?.layoutSegments?.length && compHeight > compWidth
      ? { layoutSegments: clip.edits.layoutSegments, centerCaptionsOnSplit: !!exp.auto_split_center_captions, sourceAspect, layoutLook: layoutLookFrom(exp) } : {}),
    // MultiSplitComposition needs the layout name + brand-kit layout look (floating cam, host share, dividers).
    ...(splitLayout ? { layout: splitLayout, sourceAspect, layoutLook: layoutLookFrom(exp) } : {}),
    ...(splitLayout && regionCrops && regionCrops.length ? { regionCrops } : {}),
    ...(splitLayout && splitRange ? { splitStartSec: splitRange.start, splitEndSec: splitRange.end } : {}),
    // Subtitle style
    subtitleStyle: {
      ...subtitleStyleFromConfig(scaleSubtitleConfig(subtitle, compWidth, compHeight), compWidth, compHeight),
      // Per-clip caption data and export switches (never part of the saved style).
      keywordHighlight: captionExtras?.keywordHighlight ?? !!exp.keyword_highlight,
      autoEmoji: captionExtras?.autoEmoji ?? !!exp.auto_emoji,
      censor: !!exp.censor_captions,
      // Brand: a text watermark under the captions (not part of templates).
      ...(exp.caption_watermark?.text?.trim() ? { tagText: exp.caption_watermark.text, tagColor: exp.caption_watermark.color,
        tagOpacity: exp.caption_watermark.opacity, tagScale: exp.caption_watermark.scale, tagFont: exp.caption_watermark.font } : {}),
      ...(clip?.edits?.speakerTurns?.length && !remapped ? { entrySpeakers: entrySpeakers(effectiveEntries, clip.edits.speakerTurns) } : {}),
      ...(isTranslated(exp.caption_language, clip) ? {} : { keywords: clip?.keywords, emojis: clip?.emojis, ...(effectiveWordTimes ? { wordTimes: effectiveWordTimes } : {}) }),
    },
    subtitlePrimaryColor: subtitle.primary_color,
    subtitleHighlightColor: subtitle.highlight_color,
    subtitleOutlineColor: subtitle.outline_color,
    subtitleOutlineWidth: subtitle.outline_width,
    subtitleFontSize: subtitle.font_size ?? undefined,
    subtitleFontName: subtitle.font_name,
    subtitleBold: subtitle.bold,
    subtitleMarginV: subtitle.margin_v ?? undefined,
    ...(subtitle.max_width != null ? { subtitleMaxWidthPct: subtitle.max_width } : {}),
    subtitlePreset: subtitle.preset ?? 'karaoke',
    // Background music
    ...(musicSrc ? { musicSrc, musicVolume: musicVolume ?? 0.1, musicPlan: musicPlanFor(clip, exp) } : {}),
    // Logo overlay
    ...(logoSrc ? { logoSrc, logoX, logoY, logoSize, logoOpacity } : {}),
  };

  // Add PIP-specific props if needed
  if (overridePip) {
    baseProps.pipContentBox = overridePip.contentBox;
    baseProps.pipSpeakerBox = overridePip.speakerBox;
    baseProps.pipSplitRatio = overridePip.splitRatio;
    if (hasPartialPip) {
      baseProps.pipStartSec = overridePip.pipStartSec;
      baseProps.pipEndSec = overridePip.pipEndSec;
    }
  }

  return (
    <Player
      ref={playerRef}
      component={withVideoGrade(Component as any) as any}
      inputProps={baseProps}
      durationInFrames={durationInFrames}
      fps={fps}
      compositionWidth={compWidth}
      compositionHeight={compHeight}
      style={{ width: '100%', ...style }}
      controls={controls}
      autoPlay={autoPlay}
      initialFrame={initialSec ? Math.min(durationInFrames - 1, Math.max(0, Math.round(initialSec * fps))) : undefined}
      loop={loop}
      playbackRate={playbackRate ?? 1}
      // Demos autoplay without a click; browsers only allow that (and the
      // loop restart) for muted media.
      initiallyMuted={!controls && autoPlay}
    />
  );
}
