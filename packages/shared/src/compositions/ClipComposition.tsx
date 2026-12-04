import type React from 'react';
import type { SubtitleStyle as RenderSubtitleStyle, TitleStyle as RenderTitleStyle } from '../rendering/overlays';
import { VideoGradeContext, VignetteOverlay } from './gradeContext';
import { coverFocusPosition, speakerBand } from '../rendering/brollFx';
import { musicGainAt, type MusicPlan } from '../rendering/musicMix';
import { pathAt, type FollowPath } from '../rendering/followPath';
import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { autoZoomAt, keywordSet } from '../rendering/captionExtras';
import { VideoLayer } from './VideoLayer';
import { CompositionOverlays } from './CompositionOverlays';
import { useEffect, useState } from 'react';
import { segmentPanes, type LayoutLook } from '../rendering/geometry';
import { getBoxRect, layoutSegmentAt, fillFocusAt, type LayoutSegment } from '../rendering/geometry';
import { CroppedVideoRegion } from './CroppedVideoRegion';
import { drawPostFrame, drawPostMediaBorder, frameBackground, isPostFrame, type FrameOptions } from '../rendering/frames';
import { CanvasOverlay } from './CanvasOverlay';
import { hookCaptionCenter, hookRectAt, hookTitleMotion, type HookOptions } from '../rendering/hook';
import { resolveSubtitleStyle } from '../rendering/overlays';

import { BrollLayer, type BrollInsert } from './BrollLayer';
export type { BrollInsert };

interface SubtitleEntry {
  start: string;
  end: string;
  text: string;
}

export interface ClipCompositionProps {
  /** Full frame: which part of the source stays in frame (object-position, 0–1). */
  videoPosition?: { x: number; y: number } | null;
  titleEnabled?: boolean;
  /** Title only for the first N seconds (0/undefined = whole clip). */
  titleShowSeconds?: number;
  titleStyle?: RenderTitleStyle;
  subtitleStyle?: RenderSubtitleStyle;
  videoSrc: string;
  title: string;
  entries: SubtitleEntry[];
  clipStartSec: number;

  // Title style
  titleFontSize?: number;
  titleFontColor?: string;
  titleBgColor?: string;
  titleBgOpacity?: number;
  titlePadding?: number;
  titlePosition?: 'top' | 'center' | 'bottom';
  titlePositionY?: number;
  titleBorderRadius?: number;
  titleMaxChars?: number;
  /** Max title width as % of frame width (width-based wrapping). */
  titleMaxWidthPct?: number;
  titleFontName?: string;
  titleHighlightColor?: string;
  titleAccentColor?: string;
  titleWordColors?: number[];

  // Boxed layout: video sits in a centered rounded inset on a black bg.
  boxed?: boolean;
  /** Corner radius (composition px) of the boxed inset. */
  boxRadiusPx?: number;
  /** Boxed inset geometry as % of frame (centered horizontally). */
  boxWidthPct?: number;
  boxHeightPct?: number;
  boxYPct?: number;
  /** Decoration around the boxed video (post card, blur, color). */
  frame?: FrameOptions;

  /** Max caption width as % of frame width. */
  subtitleMaxWidthPct?: number;

  // B-roll inserts overlaid on the source for their span
  brolls?: BrollInsert[];

  // Background music
  musicSrc?: string;
  musicVolume?: number;
  /** When the music plays, its fades and lowering under speech (seconds from the clip start). */
  musicPlan?: MusicPlan;
  /** A followed subject's path (absolute source seconds): the framing glides with it. Needs sourceAspect. */
  followPath?: FollowPath;
  /** When the title shows (seconds from the clip start); overrides titleShowSeconds. */
  titleRange?: { start: number; end: number };

  // Logo
  logoSrc?: string;
  logoX?: number;
  logoY?: number;
  logoSize?: number;
  logoOpacity?: number;

  // Subtitle style
  subtitlePrimaryColor?: string;
  subtitleHighlightColor?: string;
  subtitleOutlineColor?: string;
  subtitleOutlineWidth?: number;
  subtitleFontSize?: number;
  subtitleFontName?: string;
  subtitleBold?: boolean;
  subtitleMarginV?: number;
  subtitlePreset?: string;
  /** Intro/end cards, text overlays and fades. */
  extras?: import('../rendering/cards').ClipExtras | null;
  /** Punch-in zooms keyed to the (original-language) caption lines. */
  autoZoom?: boolean;
  zoomEntries?: SubtitleEntry[];
  zoomKeywords?: string[];
  camera?: import('../rendering/captionExtras').CameraStyle;
  /** The clip's own punch-ins (same time base as zoomEntries); replace the automatic plan. */
  zoomWindows?: import('../rendering/captionExtras').ZoomWindow[] | null;
  /**
   * Kept parts of the clip (absolute source seconds) when cuts are previewed:
   * each part gets its own pre-loaded video, so jumping over a cut is instant
   * instead of a stall while one video re-seeks.
   */
  keeps?: Array<{ start: number; end: number }> | null;
  /**
   * Stitched source segments played sequentially back-to-back from frame 0
   * (used for Auto Hook cold opens and multi-section narrative clips).
   * When present, overlays run in output time (clipStartSec = 0) while video
   * and layout segments map each output frame back to its source segment.
   */
  stitchedSegments?: Array<{ start: number; end: number }> | null;
  /** Point the zoom scales about (fractions of the frame): the framed face. */
  zoomOrigin?: { x: number; y: number };
  /** The speaker's face (source fractions) and the source shape: a split screen re-frames on the face. */
  faceFocus?: { x: number; y: number } | null;
  sourceAspect?: number;
  /** Colour of the line at a split screen's seam. */
  splitLineColor?: string;
  splitLineWidth?: number;
  /** Hook card: open in a card under the title, then grow to full frame. */
  hook?: HookOptions | null;
  /** When the card starts growing (seconds from clip start). */
  hookEndSec?: number;
  /** Automatic layout, stretch by stretch (absolute source seconds). */
  layoutSegments?: LayoutSegment[];
  /** How automatic layouts look: floating camera boxes, host share, divider lines (brand kit). */
  layoutLook?: LayoutLook;
  /** Captions move to the seam while a split stretch shows. */
  centerCaptionsOnSplit?: boolean;
}

function stitchedSrcAt(segs: Array<{ start: number; end: number }> | null | undefined, outSec: number): number | null {
  if (!segs?.length) return null;
  let acc = 0;
  for (const s of segs) {
    const dur = Math.max(0, s.end - s.start);
    if (outSec <= acc + dur) return s.start + Math.max(0, outSec - acc);
    acc += dur;
  }
  const last = segs[segs.length - 1];
  return last.end;
}

/** Captions can switch to small subtitles over full-screen B-roll: give them where it shows (seconds from the clip start). */
function withBrollRanges<T extends { brollCaptions?: string } | undefined>(style: T, brolls: BrollInsert[] | undefined, fps: number): T {
  if (!style || style.brollCaptions !== 'plain' || !brolls?.length) return style;
  const brollRanges = brolls.filter((b) => !b.placement).map((b) => ({ start: b.startFrame / fps, end: (b.startFrame + b.durationInFrames) / fps }));
  return { ...style, brollRanges };
}

export function ClipComposition(props: ClipCompositionProps) {
  const { videoSrc, clipStartSec, musicSrc, musicVolume, brolls, stitchedSegments } = props;
  const { width, height } = useVideoConfig();
  const box = getBoxRect(width, height, { widthPct: props.boxWidthPct, heightPct: props.boxHeightPct,
    yPct: props.boxYPct, radius: props.boxRadiusPx });
  const frame = props.boxed ? props.frame : undefined;
  const post = !!frame && isPostFrame(frame.style);
  const avatar = useImage(post ? props.logoSrc : undefined);
  const frameNo = useCurrentFrame();
  const { fps } = useVideoConfig();
  const outSec = frameNo / fps;
  const srcSec = stitchedSrcAt(stitchedSegments, outSec) ?? (clipStartSec + outSec);
  const zoomSrc = props.zoomEntries ?? props.entries;
  const zoom = props.autoZoom && !props.boxed
    ? autoZoomAt(zoomSrc, keywordSet(props.zoomKeywords, zoomSrc), clipStartSec + outSec, 1, props.camera, props.zoomWindows) : 1;
  // Zoom about the framed subject (like the export zooms about the face), not the frame centre.
  const zoomOrigin = props.zoomOrigin ? `${props.zoomOrigin.x * 100}% ${props.zoomOrigin.y * 100}%` : 'center';
  const hk = props.hook && !props.boxed ? hookRectAt(outSec, props.hookEndSec ?? 4, width, height, props.hook) : null;
  // Split screen: a full-width B-roll piece on one half; the speaker moves into the other half, face in view.
  const split = !props.boxed && !hk
    ? (brolls ?? []).map((b) => (frameNo >= b.startFrame && frameNo < b.startFrame + b.durationInFrames ? speakerBand(b.placement) : null)).find(Boolean) ?? null
    : null;
  // The opening card and the normal layout share ONE tree, so the video
  // element is never re-created when the card grows (that reload froze the preview).
  const r = hk?.rect;
  const p = hk?.p ?? 1;
  const sub = hk ? resolveSubtitleStyle(props.subtitleStyle ?? {}, width, height) : null;
  const segNow = !props.boxed && !hk ? layoutSegmentAt(props.layoutSegments, srcSec) : null;
  const seam = segNow && props.centerCaptionsOnSplit
    ? segmentPanes(segNow, props.sourceAspect ?? 16 / 9, width, height, props.layoutLook).seam : null;
  // One person: the box found for this stretch (or moved by hand) keeps the face in frame.
  const segFocus = segNow ? fillFocusAt(segNow, srcSec) : null;
  const segPosition = segFocus && props.sourceAspect ? coverFocusPosition(segFocus, props.sourceAspect, width / height) : null;
  const hookSubtitle = hk && sub ? { ...props.subtitleStyle, visualCenterY: hookCaptionCenter(r!, p, height - sub.marginV - sub.fontSize * 0.35, props.hook) } as RenderSubtitleStyle
    : seam != null ? { ...props.subtitleStyle, visualCenterY: seam * height } as RenderSubtitleStyle : props.subtitleStyle;
  const hookTitle = hk ? { ...props.titleStyle, ...hookTitleMotion(p, height, props.hook) } as RenderTitleStyle : props.titleStyle;
  // "Stay": the headline keeps its normal timing after the card fills the frame.
  const titleStays = props.hook?.titleExit === 'stay';
  const videoBox: React.CSSProperties = r
    ? { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: r.radius, overflow: 'hidden', backgroundColor: '#000' }
    : split ? { position: 'absolute', left: 0, top: split.y * height, width, height: split.h * height, overflow: 'hidden', backgroundColor: '#000' }
    : { position: 'absolute', left: 0, top: 0, width, height, overflow: 'hidden' };
  // Following a picked subject: where it is right now (else the fixed face/hand focus).
  const followAt = props.followPath?.length && props.sourceAspect && !props.boxed
    ? pathAt(props.followPath, srcSec) : null;
  const focusNow = followAt ?? props.faceFocus;
  const splitPosition = split && focusNow && props.sourceAspect
    ? coverFocusPosition(focusNow, props.sourceAspect, width / Math.max(1, split.h * height)) : null;
  const followPosition = followAt && !split ? coverFocusPosition(followAt, props.sourceAspect!, width / height) : null;
  const seamY = split ? (split.y > 0.01 ? split.y : split.y + split.h) * height : 0;
  const seamW = Math.max(1, Math.round(height * (props.splitLineWidth ?? 8) / 1920));
  return <AbsoluteFill style={{ backgroundColor: hk ? props.hook?.bg ?? '#000' : frameBackground(frame) }}>
    {props.boxed && frame?.style === 'blur' && <AbsoluteFill style={{ overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, transform: 'scale(1.15)',
        filter: `blur(${Math.round(width * 0.035)}px) brightness(0.55)` }}>
        {/* The blurred backdrop keeps its own colour (the export grades only the video box). */}
        <VideoGradeContext.Provider value={null}><CutVideo videoSrc={videoSrc} clipStartSec={clipStartSec} keeps={props.keeps} stitchedSegments={stitchedSegments} muted /></VideoGradeContext.Provider>
      </div>
    </AbsoluteFill>}
    {props.boxed ? <div style={{ position: 'absolute', left: box.x, top: box.y, width: box.w,
      height: box.h, borderRadius: box.radius, overflow: 'hidden', backgroundColor: '#000' }}>
      <CutVideo videoSrc={videoSrc} clipStartSec={clipStartSec} keeps={props.keeps} stitchedSegments={stitchedSegments} />
    </div> : <div style={videoBox}>
      <div style={{ position: 'absolute', inset: 0, transform: zoom !== 1 && !split ? `scale(${zoom})` : undefined, transformOrigin: zoomOrigin }}>
        <CutVideo videoSrc={videoSrc} clipStartSec={clipStartSec} position={splitPosition ?? followPosition ?? segPosition ?? props.videoPosition} keeps={props.keeps} stitchedSegments={stitchedSegments} />
      </div>
    </div>}
    {!props.boxed && !hk && props.layoutSegments?.length ? <LayoutSegmentsLayer segments={props.layoutSegments} videoSrc={videoSrc} clipStartSec={clipStartSec} sourceAspect={props.sourceAspect} keeps={props.keeps} stitchedSegments={stitchedSegments} look={props.layoutLook} /> : null}
    {post && <CanvasOverlay label="Post frame" fonts={['Inter']} draw={(ctx, w, h) => {
      drawPostMediaBorder(ctx, frame!, box, w);
      drawPostFrame(ctx, frame!, props.title, box, w, h, avatar);
    }} />}
    {musicSrc && <MusicTrack src={musicSrc} volume={musicVolume ?? 0.1} plan={props.musicPlan} />}
    {/* During the card, full-frame B-roll is fitted into it the way the export draws it (cover-fit, centred). */}
    <div style={r ? { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: r.radius, overflow: 'hidden' }
      : { position: 'absolute', left: 0, top: 0, width, height }}>
      <div style={r ? { position: 'absolute', left: (r.w - width) / 2, top: (r.h - height) / 2, width, height,
        transform: `scale(${Math.max(r.w / width, r.h / height)})`, transformOrigin: '50% 50%' } : { position: 'absolute', inset: 0 }}>
        <BrollLayer brolls={brolls} />
      </div>
      <VignetteOverlay />
    </div>
    {split && props.splitLineColor && <div style={{ position: 'absolute', left: 0, width, top: seamY - seamW / 2, height: seamW, background: props.splitLineColor, boxShadow: '0 0 0 1px rgba(0,0,0,0.35)' }} />}
    {/* On a post card the title is the post text, so the title overlay stays off. */}
    <CompositionOverlays {...props} subtitleStyle={withBrollRanges(hookSubtitle, brolls, fps)} titleStyle={hookTitle} logoSrc={post ? undefined : props.logoSrc}
      titleShowSeconds={hk ? undefined : props.titleShowSeconds}
      titleRange={hk ? undefined : props.titleRange}
      titleEnabled={post ? false : props.hook && !titleStays ? !!hk && props.titleEnabled !== false : props.titleEnabled} />
  </AbsoluteFill>;
}

/**
 * Automatic layout: during each split stretch (two people, screen share…) the
 * panes cover the normal video, which keeps playing underneath for the sound.
 * Same regions and crops as the export (getSplitRegions + coverCrop).
 */
function LayoutSegmentsLayer({ segments, videoSrc, clipStartSec, sourceAspect, keeps, stitchedSegments, look }: {
  segments: LayoutSegment[]; videoSrc: string; clipStartSec: number; sourceAspect?: number;
  keeps?: Array<{ start: number; end: number }> | null; stitchedSegments?: Array<{ start: number; end: number }> | null; look?: LayoutLook;
}) {
  const { fps, width, height } = useVideoConfig();
  const aspect = sourceAspect ?? 16 / 9;

  if (stitchedSegments?.length) {
    const pieces: Array<{ key: string; sg: LayoutSegment; fromFrame: number; lenFrames: number; srcStart: number }> = [];
    let outCursor = 0;
    stitchedSegments.forEach((st, stIdx) => {
      const stDur = Math.max(0, st.end - st.start);
      for (const sg of segments) {
        if (sg.layout === 'fill') continue;
        const s0 = Math.max(sg.start, st.start), s1 = Math.min(sg.end, st.end);
        if (s1 - s0 <= 0.5 / fps) continue;
        const fromFrame = Math.round((outCursor + (s0 - st.start)) * fps);
        const lenFrames = Math.max(1, Math.round((s1 - s0) * fps));
        pieces.push({ key: `${stIdx}-${sg.layout}-${s0.toFixed(3)}`, sg, fromFrame, lenFrames, srcStart: s0 });
      }
      outCursor += stDur;
    });
    return <>
      {pieces.map(({ key, sg, fromFrame, lenFrames, srcStart }) => {
        const sp = segmentPanes(sg, aspect, width, height, look);
        return (
          <Sequence key={key} from={fromFrame} durationInFrames={lenFrames} premountFor={Math.round(fps * 1.5)}>
            <AbsoluteFill style={{ backgroundColor: '#000' }}>
              {sp.panes.map((p, i) => <CroppedVideoRegion key={i} src={videoSrc} clipStartSec={srcStart} muted out={p.out} crop={p.src} />)}
              {sp.lines.map((l, i) => <div key={`l${i}`} style={{ position: 'absolute', left: l.x, top: l.y, width: l.w, height: l.h, background: look?.divider?.color ?? '#fff' }} />)}
            </AbsoluteFill>
          </Sequence>
        );
      })}
    </>;
  }

  // Each split stretch, cut into the kept parts it covers. Every piece has its
  // own pre-loaded pane videos, like the main video, so nothing has to seek.
  const parts = keeps && keeps.length >= 2 ? keeps : [{ start: clipStartSec, end: Infinity }];
  const pieces: Array<{ sg: LayoutSegment; start: number; end: number; showFrom: number }> = [];
  for (const sg of segments) {
    if (sg.layout === 'fill') continue;
    parts.forEach((k, i) => {
      const start = Math.max(sg.start, k.start, clipStartSec), end = Math.min(sg.end, k.end);
      if (end - start <= 0.5 / fps) return;
      // Like the main video: a piece that opens a kept part also covers the cut before it.
      const gapStart = i > 0 && start === k.start ? Math.max(sg.start, parts[i - 1].end) : start;
      pieces.push({ sg, start, end, showFrom: Math.min(start, gapStart) });
    });
  }
  return <>
    {pieces.map(({ sg, start, end, showFrom }) => {
      const from = Math.round((showFrom - clipStartSec) * fps);
      const len = Math.max(1, Math.round((end - showFrom) * fps));
      // Same panes, floating boxes and divider lines as the export (segmentPanes).
      const sp = segmentPanes(sg, aspect, width, height, look);
      return (
        <Sequence key={`${sg.layout}-${start.toFixed(3)}`} from={from} durationInFrames={len} premountFor={Math.round(fps * 1.5)}>
          <AbsoluteFill style={{ backgroundColor: '#000' }}>
            {sp.panes.map((p, i) => <CroppedVideoRegion key={i} src={videoSrc} clipStartSec={showFrom} muted out={p.out} crop={p.src} />)}
            {sp.lines.map((l, i) => <div key={`l${i}`} style={{ position: 'absolute', left: l.x, top: l.y, width: l.w, height: l.h, background: look?.divider?.color ?? '#fff' }} />)}
          </AbsoluteFill>
        </Sequence>
      );
    })}
  </>;
}

/** The source video, stitched segments, or one pre-loaded video per kept part when cuts are previewed. */
function CutVideo({ videoSrc, clipStartSec, position, keeps, stitchedSegments, muted }: {
  videoSrc: string; clipStartSec: number; position?: { x: number; y: number } | null;
  keeps?: Array<{ start: number; end: number }> | null; stitchedSegments?: Array<{ start: number; end: number }> | null; muted?: boolean;
}) {
  const { fps } = useVideoConfig();
  if (stitchedSegments?.length) {
    let outCursor = 0;
    return <>
      {stitchedSegments.map((seg, i) => {
        const durSec = Math.max(0.05, seg.end - seg.start);
        const from = Math.round(outCursor * fps);
        const len = Math.max(1, Math.round(durSec * fps));
        outCursor += durSec;
        return (
          <Sequence key={`st-${i}-${seg.start.toFixed(3)}`} from={from} durationInFrames={len} premountFor={Math.round(fps * 1.5)}>
            <VideoLayer videoSrc={videoSrc} clipStartSec={seg.start} position={position} muted={muted} />
          </Sequence>
        );
      })}
    </>;
  }
  if (!keeps || keeps.length < 2) return <VideoLayer videoSrc={videoSrc} clipStartSec={clipStartSec} position={position} muted={muted} />;
  return <>
    {keeps.map((k, i) => {
      // Each part also covers the cut before it (playing from the start of that
      // cut, so it's in step after the jump): the player can land on a frame
      // inside a cut just before it jumps over it, and that frame must never
      // be empty (it was a black flash).
      const showFrom = i > 0 ? Math.min(k.start, keeps[i - 1].end) : k.start;
      const from = Math.max(0, Math.round((showFrom - clipStartSec) * fps));
      const len = Math.max(1, Math.round((k.end - showFrom) * fps));
      return (
        <Sequence key={`${k.start.toFixed(3)}`} from={from} durationInFrames={len} premountFor={Math.round(fps * 1.5)}>
          <VideoLayer videoSrc={videoSrc} clipStartSec={showFrom} position={position} muted={muted} />
        </Sequence>
      );
    })}
  </>;
}

/** Decoded image for canvas drawing (post-card avatar). */
function useImage(src?: string): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!src) { setImg(null); return; }
    let cancelled = false;
    const el = new Image();
    el.onload = () => { if (!cancelled) setImg(el); };
    el.onerror = () => { if (!cancelled) setImg(null); };
    el.src = src;
    return () => { cancelled = true; };
  }, [src]);
  return img;
}

/** Background music: plays in its range, looping, with fades and lowered under speech. */
function MusicTrack({ src, volume, plan }: { src: string; volume: number; plan?: MusicPlan }) {
  const { fps, durationInFrames } = useVideoConfig();
  if (!plan) return <Audio src={src} volume={volume} loop />;
  const from = Math.max(0, Math.round(plan.startSec * fps));
  const to = Math.min(durationInFrames, Math.round(plan.endSec * fps));
  if (to <= from) return null;
  return <Sequence from={from} durationInFrames={to - from} layout="none">
    <Audio src={src} loop volume={(f) => volume * musicGainAt(plan.startSec + f / fps, plan)} />
  </Sequence>;
}
