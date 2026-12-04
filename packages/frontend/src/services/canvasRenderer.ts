import { drawVignette, videoGradeFilter, videoVignette } from '@viral-clipper/shared/rendering/videoGrade';
import { subtitleStyleFromConfig } from '@viral-clipper/shared/rendering/subtitleConfig';
import { scaleSubtitleConfig, scaleTitleConfig } from '@viral-clipper/shared/rendering/scale';
import { captionEntries, isTranslated } from '@/lib/captionEntries';
import { autoZoomAt, censorText, keywordSet } from '@viral-clipper/shared/rendering/captionExtras';
import { entrySpeakers } from '@/lib/captionEntries';
import { buildClipExtras } from '@/lib/clipExtras';
import { hookOptionsFrom } from '@/lib/hookOptions';
import { cameraFrom, zoomOn } from '@/lib/camera';
import { hookCaptionCenter, hookEndSec, hookRectAt, hookTitleMotion } from '@viral-clipper/shared/rendering/hook';
import { drawClipExtras, hasClipExtras } from '@viral-clipper/shared/rendering/cards';
import { drawPostFrame, drawPostMediaBorder, frameBackground, isPostFrame, type FrameOptions } from '@viral-clipper/shared/rendering/frames';

export function frameOptionsFrom(exp?: StyleConfig['export'] | null): FrameOptions {
  return {
    style: exp?.frame ?? 'none', name: exp?.frame_name, handle: exp?.frame_handle,
    verified: exp?.frame_verified, bg: exp?.frame_bg,
  };
}
/**
 * Canvas 2D export renderer — shares overlay drawing and crop geometry with preview.
 * Handles: TitleOverlay, SubtitleOverlay, LogoOverlay, PIP layout.
 */

import type { ClipData, StyleConfig, PIPConfig } from '@/types';
import type { AutoSplitCrop, AutoSplitFrame } from './autoSplitPolicy';

/** Pane `i` of an `n`-person split (same as autoSplitPolicy): 3 = speaker on top + 2 below, 4 = 2×2 grid. */
function autoSplitPaneRect(n: number, i: number): { x: number; y: number; w: number; h: number } {
  if (n === 4) return { x: (i % 2) * 0.5, y: Math.floor(i / 2) * 0.5, w: 0.5, h: 0.5 };
  if (n === 3) return i === 0 ? { x: 0, y: 0, w: 1, h: 0.5 } : { x: (i - 1) * 0.5, y: 0.5, w: 0.5, h: 0.5 };
  return { x: 0, y: i / n, w: 1, h: 1 / n };
}
import { drawTitleOverlay, drawSubtitleOverlay, drawLogoOverlay } from '@viral-clipper/shared/rendering/overlays';
import { titleStyleFromConfig } from '@viral-clipper/shared/rendering/titleConfig';
import { drawGlowBg, drawHud, gradeFilter, type BrollFit, type BrollGrade } from '@viral-clipper/shared/rendering/brollFx';
import { segmentPanes } from '@viral-clipper/shared/rendering/geometry';
import { layoutLookFrom } from '@/lib/layoutLook';
import { getSplitRegions, SPLIT_LAYOUTS, getBoxRect, getRegionRect, getPipRegions, roundRect, coverCrop, layoutSegmentAt, fillFocusAt, type LayoutType } from '@viral-clipper/shared/rendering/geometry';
export { getSplitRegions, SPLIT_LAYOUTS, type LayoutType } from '@viral-clipper/shared/rendering/geometry';

/** Anything the renderer can sample pixels from (element, decoded frame, bitmap). */
export type VideoSourceLike = HTMLVideoElement | VideoFrame | ImageBitmap | OffscreenCanvas;

function sourceSize(src: VideoSourceLike): { w: number; h: number } {
  const el = src as HTMLVideoElement;
  if (typeof el.videoWidth === 'number' && el.videoWidth > 0) {
    return { w: el.videoWidth, h: el.videoHeight };
  }
  const vf = src as VideoFrame;
  if (typeof vf.displayWidth === 'number' && vf.displayWidth > 0) {
    return { w: vf.displayWidth, h: vf.displayHeight };
  }
  const ib = src as ImageBitmap;
  return { w: ib.width || 0, h: ib.height || 0 };
}

export interface FrameRenderJob {
  /** Split screen: the band (fractions of the frame) the speaker is re-framed into, face in view. */
  videoBand?: { y: number; h: number } | null;
  /** Colour of the line at the split's seam. */
  splitLineColor?: string;
  /** Line thickness in px on a 1920-tall frame. */
  splitLineWidth?: number;
  video: VideoSourceLike;
  canvas: OffscreenCanvas | HTMLCanvasElement;
  currentTimeSec: number;    // absolute time in source video
  clipStartSec: number;
  /** Output-timeline clock for stitched clips (Auto Hook / multi-section); defaults to currentTimeSec / clipStartSec. */
  overlayTimeSec?: number;
  overlayClipStartSec?: number;
  clip: ClipData;
  styleConfig: StyleConfig;
  logoImg?: ImageBitmap | HTMLImageElement | null;
  logoConfig?: { x: number; y: number; size: number; opacity: number } | null;
  pipConfig?: PIPConfig | null;
  layoutType?: LayoutType;
  pipStartSec?: number;      // for hybrid layout
  pipEndSec?: number;
  width: number;
  height: number;
  /** Normalized (0-1) face center at this frame — pans the crop to keep the speaker centered. */
  faceCenter?: { x: number; y: number } | null;
  /** Candidate verified against this exact decoded source frame, export only. */
  autoSplitFrame?: AutoSplitFrame | null;
  /** Extra zoom on the background video (Ken Burns for B-roll). 1 = none. */
  bgZoom?: number;
  /** A full-screen B-roll piece's look: colour grade, whole-picture glow fit, tracking HUD. */
  videoLook?: VideoLook | null;
  /** Drawn right after the video layer, under the logo, title and captions (B-roll boxes, transitions). */
  afterVideo?: (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) => void;
  /**
   * Per-region source crops (split / gameplay layouts). Same order as
   * getSplitRegions(layout); coords normalized [0,1] on the source. When
   * absent, defaults from getSplitRegions are used.
   */
  regionCrops?: Array<{ x: number; y: number; w: number; h: number }>;
  /**
   * Time window (seconds relative to clip start) during which a split layout
   * applies; outside it the frame is drawn standard/full-frame. Null = whole clip.
   */
  layoutRange?: { start: number; end: number } | null;
  /** Full-screen B-roll on the overlay timeline (seconds from the overlay clip start), for B-roll captions. */
  brollRanges?: Array<{ start: number; end: number }>;
}

export interface VideoLook { grade?: BrollGrade | null; fit?: BrollFit | null; hud?: boolean; t?: number }

// ─── Main render function ─────────────────────────────────────────────────────

export function renderFrame(job: FrameRenderJob): void {
  const {
    video, canvas, currentTimeSec, clipStartSec, clip, styleConfig,
    logoImg, logoConfig, pipConfig, layoutType = 'standard',
    pipStartSec = 0, pipEndSec = 0, width, height, faceCenter: faceCenterIn = null, bgZoom = 1,
  } = job;

  const ctx = (canvas as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D
    || (canvas as OffscreenCanvas).getContext('2d') as OffscreenCanvasRenderingContext2D;

  if (!ctx) return;

  ctx.clearRect(0, 0, width, height);

  // ─── Video layer ────────────────────────────────────────────────────────────
  const ovT = job.overlayTimeSec ?? currentTimeSec;
  const ovStart = job.overlayClipStartSec ?? clipStartSec;
  const relativeTime = ovT - ovStart;
  // Hook card (full-frame layouts only): the video in a card that grows to full frame.
  const hookOpts = hookOptionsFrom(styleConfig.export);
  const hk = hookOpts && layoutType === 'standard'
    ? hookRectAt(relativeTime, hookEndSec(clip.entries || [], ovStart, hookOpts), width, height, hookOpts) : null;
  const segment = !hk && layoutType === 'standard' && height > width && job.bgZoom === undefined
    ? layoutSegmentAt(clip.edits?.layoutSegments, currentTimeSec) : null;
  const segmentSplit = segment && segment.layout !== 'fill' ? segment : null;
  // One person: the box found for this stretch (or moved by hand) keeps the face in frame, like the preview.
  const segFocus = segment ? fillFocusAt(segment, currentTimeSec) : null;
  const faceCenter = segFocus ? { ...(faceCenterIn ?? {}), x: segFocus.x, y: segFocus.y } : faceCenterIn;
  const autoSplitSeam = !hk && !segment && layoutType === 'standard' && height > width
    ? drawAutoSplitLayout(ctx, video, job.autoSplitFrame, width, height, styleConfig.export) : null;

  if (hk) {
    ctx.fillStyle = hookOpts!.bg ?? '#000000';
    ctx.fillRect(0, 0, width, height);
    const r = hk.rect;
    const punch = zoomOn(styleConfig.export) && job.bgZoom === undefined
      ? autoZoomAt(clip.entries || [], keywordSet(clip.keywords, clip.entries || []), ovT, 1, cameraFrom(styleConfig.export, !!faceCenter), clip.edits?.zooms) : 1;
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, r.x, r.y, r.w, r.h, r.radius);
    ctx.clip();
    ctx.translate(r.x, r.y);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, r.w, r.h);
    drawVideoFrame(ctx, video, r.w, r.h, faceCenter, bgZoom, punch, job.videoLook);
    ctx.restore();
  } else if (autoSplitSeam !== null) {
    // The two verified crops have already filled the frame.
  } else if (segmentSplit) {
    // Automatic layout, this stretch: the same regions and crops as the preview.
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    // Same panes, floating boxes and divider lines as the preview (segmentPanes).
    const { w: svw, h: svh } = sourceSize(video);
    const look = layoutLookFrom(styleConfig.export);
    const sp = segmentPanes(segmentSplit, svw / svh, width, height, look);
    for (const p of sp.panes) {
      drawCroppedRegion(ctx, video, { x: p.src.x * 100, y: p.src.y * 100, width: p.src.w * 100, height: p.src.h * 100 }, p.out.x, p.out.y, p.out.w, p.out.h);
    }
    if (sp.lines.length) { ctx.fillStyle = look.divider?.color ?? '#fff'; for (const l of sp.lines) ctx.fillRect(l.x, l.y, l.w, l.h); }
  } else if ((layoutType === 'hybrid') && relativeTime >= pipStartSec && relativeTime <= pipEndSec && pipConfig) {
    drawPIPLayout(ctx, video, pipConfig, width, height, faceCenter);
  } else if (layoutType === 'pip' && pipConfig) {
    drawPIPLayout(ctx, video, pipConfig, width, height, faceCenter);
  } else if (
    layoutType === 'pip' &&
    (!job.layoutRange || (relativeTime >= job.layoutRange.start && relativeTime <= job.layoutRange.end))
  ) {
    // PIP picked in the Edit tab's box editor (regionCrops, no legacy
    // pipConfig): render as a two-region split — big content on top,
    // smaller speaker box below.
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    drawSplitLayout(ctx, video, 'pip', width, height, faceCenter, job.regionCrops, undefined, layoutLookFrom(styleConfig.export));
  } else if (
    SPLIT_LAYOUTS.has(layoutType) &&
    (!job.layoutRange || (relativeTime >= job.layoutRange.start && relativeTime <= job.layoutRange.end))
  ) {
    // Multi-source split layouts: each region is a crop of the source drawn
    // at a sub-region of the output. Per-clip source crops (set in the
    // Layout Editor modal) override the auto defaults when present. When a
    // layoutRange is set, the split only shows inside that window — outside
    // it the clip falls through to the standard full-frame draw below.
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    drawSplitLayout(ctx, video, layoutType, width, height, faceCenter, job.regionCrops, undefined, layoutLookFrom(styleConfig.export));
  } else if (layoutType === 'boxed') {
    // Boxed: video in a centered rounded inset. The frame decides what is
    // around it — black, a color, a blurred copy, or a social-post card.
    const frame = frameOptionsFrom(styleConfig.export);
    ctx.fillStyle = frameBackground(frame);
    ctx.fillRect(0, 0, width, height);
    if (frame.style === 'blur') {
      ctx.save();
      ctx.filter = `blur(${Math.round(width * 0.035)}px) brightness(0.55)`;
      drawVideoFrame(ctx, video, width, height, faceCenter, 1.15);
      ctx.restore();
    }
    const geom = {
      widthPct: styleConfig.export?.box_width,
      heightPct: styleConfig.export?.box_height,
      yPct: styleConfig.export?.box_y,
    };
    drawBoxedLayout(ctx, video, width, height, faceCenter, styleConfig.export?.box_radius, geom);
    if (isPostFrame(frame.style)) {
      const box = getBoxRect(width, height, { ...geom, radius: styleConfig.export?.box_radius });
      drawPostMediaBorder(ctx, frame, box, width);
      drawPostFrame(ctx, frame, styleConfig.export?.censor_captions ? censorText(clip.title) : clip.title, box, width, height, logoImg ?? null);
    }
  } else {
    // Standard full-frame video
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    // Auto zoom applies to the speaker footage only — B-roll frames pass
    // their own bgZoom (Ken Burns) and are left alone.
    const punch = zoomOn(styleConfig.export) && job.bgZoom === undefined
      ? autoZoomAt(clip.entries || [], keywordSet(clip.keywords, clip.entries || []), ovT, 1, cameraFrom(styleConfig.export, !!faceCenter), clip.edits?.zooms) : 1;
    if (job.videoBand) {
      // Split screen: the speaker fills its band, cropped around the face (no punch-in).
      const by = Math.round(job.videoBand.y * height), bh = Math.round(job.videoBand.h * height);
      ctx.beginPath(); ctx.rect(0, by, width, bh); ctx.clip();
      ctx.translate(0, by);
      drawVideoFrame(ctx, video, width, bh, faceCenter, bgZoom, 1, job.videoLook);
    } else drawVideoFrame(ctx, video, width, height, faceCenter, bgZoom, punch, job.videoLook);
    ctx.restore();
  }

  job.afterVideo?.(ctx);
  if (job.videoBand && job.splitLineColor) {
    const seam = (job.videoBand.y > 0.01 ? job.videoBand.y : job.videoBand.y + job.videoBand.h) * height;
    const lw = Math.max(1, Math.round(height * (job.splitLineWidth ?? 8) / 1920));
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, seam - lw / 2 - 1, width, lw + 2);
    ctx.fillStyle = job.splitLineColor; ctx.fillRect(0, seam - lw / 2, width, lw);
  }

  // ─── Colour: the template's filter and your adjustments ─────────────────
  // Only over the video (and B-roll) area, like the preview: the opening
  // card, the boxed video, or the whole frame. Post cards and frame
  // backgrounds keep their own colours.
  const grade = videoGradeFilter(styleConfig.export);
  const vig = videoVignette(styleConfig.export);
  if ((grade !== 'none' && 'filter' in ctx) || vig > 0.001) {
    const boxR = layoutType === 'boxed' ? getBoxRect(width, height, { widthPct: styleConfig.export?.box_width, heightPct: styleConfig.export?.box_height,
      yPct: styleConfig.export?.box_y, radius: styleConfig.export?.box_radius }) : null;
    const area = hk ? { x: hk.rect.x, y: hk.rect.y, w: hk.rect.w, h: hk.rect.h, r: hk.rect.radius }
      : boxR ? { x: boxR.x, y: boxR.y, w: boxR.w, h: boxR.h, r: boxR.radius } : { x: 0, y: 0, w: width, h: height, r: 0 };
    const clipTo = () => { ctx.beginPath(); roundRect(ctx, area.x, area.y, area.w, area.h, area.r); ctx.clip(); };
    if (grade !== 'none' && 'filter' in ctx) {
      ctx.save(); clipTo();
      ctx.filter = grade;
      ctx.globalCompositeOperation = 'copy';
      ctx.drawImage(ctx.canvas as CanvasImageSource, area.x, area.y, area.w, area.h, area.x, area.y, area.w, area.h);
      ctx.restore();
    }
    // The vignette sits on the card or the whole frame (the preview draws it there too).
    const v = hk ? area : { x: 0, y: 0, w: width, h: height, r: 0 };
    if (vig > 0.001) { ctx.save(); ctx.beginPath(); roundRect(ctx, v.x, v.y, v.w, v.h, v.r); ctx.clip(); ctx.translate(v.x, v.y); drawVignette(ctx, v.w, v.h, vig); ctx.restore(); }
  }

  // ─── Logo overlay ───────────────────────────────────────────────────────────
  // On post cards the logo is the avatar, not a separate overlay.
  const logoIsAvatar = layoutType === 'boxed' && isPostFrame(styleConfig.export?.frame);
  if (logoImg && logoConfig && !logoIsAvatar) {
    drawLogoOverlay(ctx, logoImg, {
      x: logoConfig.x ?? 50,
      y: logoConfig.y ?? 85,
      size: logoConfig.size ?? 15,
      opacity: logoConfig.opacity ?? 1,
    }, width, height);
  }

  // ─── Title overlay ──────────────────────────────────────────────────────────
  // This clip's title can be on even when the template has titles off.
  const titleStyle = clip.edits?.titleShow ? { ...styleConfig.title, enabled: true } : styleConfig.title;
  // On a post card the title is the post text (drawn with the frame).
  // With a hook card the title belongs to the card: it shows with it and slides away as it grows.
  const titleRange = clip.edits?.titleRange;
  const titleTimeOk = hookOpts && layoutType === 'standard' && (hk || hookOpts.titleExit !== 'stay') ? !!hk
    : titleRange ? ovT >= titleRange.start && ovT < titleRange.end
    : !titleStyle.show_seconds || relativeTime < titleStyle.show_seconds;
  if (clip.title && titleTimeOk && !(layoutType === 'boxed' && isPostFrame(styleConfig.export?.frame))) {
    const ts = titleStyleFromConfig(scaleTitleConfig(titleStyle, width, height), width, height, clip.edits?.titleColors);
    if (hk) Object.assign(ts, hookTitleMotion(hk.p, height, hookOpts));
    drawTitleOverlay(ctx, styleConfig.export?.censor_captions ? censorText(clip.title) : clip.title, ts, width, height);
  }

  // ─── Subtitle overlay ───────────────────────────────────────────────────────
  const subStyle = styleConfig.subtitle;
  const entries = captionEntries(clip, styleConfig.export?.caption_language);
  if (entries.length > 0) {
    const captionStyle = subtitleStyleFromConfig(scaleSubtitleConfig(subStyle, width, height), width, height);
    captionStyle.keywordHighlight = !!styleConfig.export?.keyword_highlight;
    captionStyle.autoEmoji = !!styleConfig.export?.auto_emoji;
    captionStyle.censor = !!styleConfig.export?.censor_captions;
    const wm = styleConfig.export?.caption_watermark;
    if (wm?.text?.trim()) Object.assign(captionStyle, { tagText: wm.text, tagColor: wm.color, tagOpacity: wm.opacity, tagScale: wm.scale, tagFont: wm.font });
    if (clip.edits?.speakerTurns?.length) captionStyle.entrySpeakers = entrySpeakers(entries, clip.edits.speakerTurns);
    if (job.brollRanges?.length) captionStyle.brollRanges = job.brollRanges;
    if (!isTranslated(styleConfig.export?.caption_language, clip)) {
      captionStyle.keywords = clip.keywords;
      captionStyle.emojis = clip.emojis;
      if (clip.word_times) captionStyle.wordTimes = clip.word_times;
    }
    const segmentSeam = !segmentSplit ? null
      : segmentPanes(segmentSplit, sourceSize(video).w / sourceSize(video).h, width, height, layoutLookFrom(styleConfig.export)).seam;
    const seamY = segmentSeam !== null ? segmentSeam * height : autoSplitSeam;
    if (seamY !== null && styleConfig.export?.auto_split_center_captions === true) {
      // An ephemeral visual-center anchor, not a persisted last-line baseline.
      // Rebuilding the style every frame restores the user's normal position.
      captionStyle.visualCenterY = seamY;
      captionStyle.positionX = 50;
      captionStyle.textAlign = 'center';
    }
    if (hk) captionStyle.visualCenterY = hookCaptionCenter(hk.rect, hk.p, height - captionStyle.marginV - captionStyle.fontSize * 0.35, hookOpts);
    drawSubtitleOverlay(ctx, entries, ovT, ovStart, captionStyle, width, height);
  }

  // ─── Extras: intro / end cards, text overlays, fades ───────────────────────
  const extras = buildClipExtras(clip, styleConfig.export);
  if (hasClipExtras(extras)) drawClipExtras(ctx, extras, ovT, width, height);
}

/** Reject uncertain timestamps/bounds before drawing either pane. Returns the
 * actual seam only after drawing. No DOM or VideoFrame global is needed. */
function drawAutoSplitLayout(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: VideoSourceLike,
  candidate: AutoSplitFrame | null | undefined,
  width: number,
  height: number,
  exportConfig: StyleConfig['export'],
): number | null {
  const timestamp = (video as VideoFrame).timestamp;
  if (!candidate || typeof (video as HTMLVideoElement).videoWidth === 'number'
    || typeof timestamp !== 'number' || !Number.isFinite(timestamp)
    || !Number.isFinite(candidate.sourceTimestampUs) || timestamp !== candidate.sourceTimestampUs
    || !Array.isArray(candidate.crops) || candidate.crops.length < 2 || candidate.crops.length > 4
    || (candidate.kind === 'screen-share' && candidate.crops.length !== 2)) return null;
  const { w: vw, h: vh } = sourceSize(video);
  if (![vw, vh, width, height].every((v) => Number.isFinite(v) && v > 0)) return null;
  const [a, b] = candidate.crops;
  if (!isAutoSplitCrop(a) || !isAutoSplitCrop(b)
    || (a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)) return null;

  if (candidate.kind === 'screen-share') {
    if (exportConfig?.auto_split_screen_share !== true
      || !Number.isFinite(candidate.splitRatio) || candidate.splitRatio !== 0.6) return null;
    const webcam = candidate.webcam;
    // Screen content must remain substantial, and the inset must really be a
    // bounded webcam region, never a full-frame second copy of the source.
    if (!isAutoSplitCrop(webcam) || webcam.w < 0.08 || webcam.h < 0.12
      || webcam.w > 0.5 || webcam.h > 0.65 || webcam.w * webcam.h < 0.012
      || webcam.w * webcam.h > 0.25 || a.w < 0.14 || a.h < 0.14 || a.w * a.h < 0.035
      || b.x < webcam.x || b.y < webcam.y
      || b.x + b.w > webcam.x + webcam.w || b.y + b.h > webcam.y + webcam.h
      || b.w < Math.max(0.04, webcam.w * 0.25)
      || b.h < Math.max(0.06, webcam.h * 0.25) || b.w * b.h < 0.008) return null;
    const coveredContent = Math.max(0, Math.min(a.x + a.w, webcam.x + webcam.w) - Math.max(a.x, webcam.x))
      * Math.max(0, Math.min(a.y + a.h, webcam.y + webcam.h) - Math.max(a.y, webcam.y));
    if (coveredContent > a.w * a.h * 0.35) return null;

    const seam = height * candidate.splitRatio;
    const cropW = a.w * vw, cropH = a.h * vh;
    // Contain the ENTIRE screen crop; cover-fitting here would cut off text.
    const scale = Math.min(width / cropW, seam / cropH);
    const fittedW = cropW * scale, fittedH = cropH * scale;
    const fittedX = (width - fittedW) / 2, fittedY = (seam - fittedH) / 2;
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(video as CanvasImageSource, a.x * vw, a.y * vh, cropW, cropH,
      fittedX, fittedY, fittedW, fittedH);

    // Remove the original inset only where it intersects the contained screen.
    // Clip in destination space as well, so the mask cannot bleed into bars or
    // the lower speaker pane even at fractional-pixel boundaries.
    const left = Math.max(a.x, webcam.x), top = Math.max(a.y, webcam.y);
    const right = Math.min(a.x + a.w, webcam.x + webcam.w);
    const bottom = Math.min(a.y + a.h, webcam.y + webcam.h);
    if (right > left && bottom > top) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(fittedX, fittedY, fittedW, fittedH);
      ctx.clip();
      ctx.fillRect(fittedX + (left - a.x) * vw * scale, fittedY + (top - a.y) * vh * scale,
        (right - left) * vw * scale, (bottom - top) * vh * scale);
      ctx.restore();
    }
    drawAutoSplitCover(ctx, video, b, vw, vh, 0, seam, width, height - seam);
    ctx.restore();
    return seam;
  }

  // Only the legacy missing discriminator means faces. An unknown mode or
  // screen-only metadata must not silently fall through to a face layout.
  if ((candidate.kind !== undefined && candidate.kind !== 'faces')
    || exportConfig?.auto_split_faces !== true || candidate.webcam !== undefined
    || (candidate.splitRatio !== undefined && candidate.splitRatio !== 0.5)) return null;

  const n = candidate.crops.length;
  if (n === 2) {
    const halfHeight = height / 2;
    for (let i = 0; i < 2; i++) {
      drawAutoSplitCover(ctx, video, candidate.crops[i], vw, vh, 0, i * halfHeight, width, halfHeight);
    }
    return halfHeight;
  }
  // Three people: speaker on top + two below; four: 2×2 grid. Honour configured divider if set.
  if (candidate.crops.some((c) => !isAutoSplitCrop(c))) return null;
  for (let i = 0; i < n; i++) {
    const r = autoSplitPaneRect(n, i);
    drawAutoSplitCover(ctx, video, candidate.crops[i], vw, vh, r.x * width, r.y * height, r.w * width, r.h * height);
  }
  ctx.save();
  const div = exportConfig?.layout_divider;
  ctx.fillStyle = div && div.px > 0 ? div.color : 'rgba(0,0,0,0.85)';
  const line = div && div.px > 0 ? Math.max(1, (div.px * width) / 1080) : Math.max(2, Math.round(height * 0.002));
  if (n === 4) {
    ctx.fillRect(width / 2 - line / 2, 0, line, height);
    ctx.fillRect(0, height / 2 - line / 2, width, line);
  } else if (n === 3) {
    ctx.fillRect(0, height / 2 - line / 2, width, line);
    ctx.fillRect(width / 2 - line / 2, height / 2, line, height / 2);
  } else {
    for (let i = 1; i < n; i++) ctx.fillRect(0, (i * height) / n - line / 2, width, line);
  }
  ctx.restore();
  // Captions centred on a split go at the main horizontal seam.
  return height / 2;
}

function isAutoSplitCrop(crop: AutoSplitCrop | null | undefined): crop is AutoSplitCrop {
  return !!crop && [crop.x, crop.y, crop.w, crop.h].every(Number.isFinite)
    && crop.x >= 0 && crop.y >= 0 && crop.w > 0 && crop.h > 0
    && crop.x + crop.w <= 1 && crop.y + crop.h <= 1;
}

function drawAutoSplitCover(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: VideoSourceLike,
  crop: AutoSplitCrop,
  vw: number, vh: number,
  x: number, y: number, width: number, height: number,
): void {
  const aspect = width / height;
  const cropW = crop.w * vw, cropH = crop.h * vh;
  // Cover-fit within each independent crop, never stretch or sample outside
  // the verified bounds (including tiny aspect differences from rounding).
  const sw = Math.min(cropW, cropH * aspect);
  const sh = Math.min(cropH, cropW / aspect);
  const sx = crop.x * vw + (cropW - sw) / 2;
  const sy = crop.y * vh + (cropH - sh) / 2;
  ctx.drawImage(video as CanvasImageSource, sx, sy, sw, sh, x, y, width, height);
}

// ─── Video frame draw ─────────────────────────────────────────────────────────

function drawVideoFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  source: VideoSourceLike,
  width: number,
  height: number,
  faceCenter?: { x: number; y: number } | null,
  bgZoom = 1,
  punchZoom = 1,
  look?: VideoLook | null,
): void {
  const size = sourceSize(source);
  if (look?.fit === 'glow') {
    // The whole picture on a soft glow (wide photos), with the slow zoom.
    drawGlowBg(ctx, { x: 0, y: 0, w: width, h: height });
    const k = Math.min(width / (size.w || width), height / (size.h || height)) * (bgZoom || 1);
    const dw = (size.w || width) * k, dh = (size.h || height) * k;
    const gf = gradeFilter(look.grade);
    if (gf !== 'none' && 'filter' in ctx) ctx.filter = gf;
    ctx.drawImage(source as CanvasImageSource, (width - dw) / 2, (height - dh) / 2, dw, dh);
    if ('filter' in ctx) ctx.filter = 'none';
    if (look.hud) drawHud(ctx, { x: 0, y: 0, w: width, h: height }, look.t ?? 1);
    return;
  }
  // Cover-fit: maintain aspect ratio, crop to fill
  const vw = size.w || width;
  const vh = size.h || height;
  const scale = Math.max(width / vw, height / vh);
  let sw = vw * scale;
  let sh = vh * scale;
  let sx = (width - sw) / 2;
  let sy = (height - sh) / 2;
  // Pan the crop window toward the tracked face on whichever axis overflows
  // the frame; clamped so the crop never leaves the source.
  if (faceCenter) {
    sx = clamp(width / 2 - faceCenter.x * sw, width - sw, 0);
    sy = clamp(height / 2 - faceCenter.y * sh, height - sh, 0);
  }
  // Ken Burns: scale the drawn image about the canvas centre.
  if (bgZoom && bgZoom !== 1) {
    const cx = width / 2;
    const cy = height / 2;
    sx = cx - (cx - sx) * bgZoom;
    sy = cy - (cy - sy) * bgZoom;
    sw *= bgZoom;
    sh *= bgZoom;
  }
  // Punch-in: scale about the face (or the frame centre), then keep the
  // image covering the whole frame.
  if (punchZoom > 1.0001) {
    const px = faceCenter ? sx + faceCenter.x * sw : width / 2;
    const py = faceCenter ? sy + faceCenter.y * sh : height / 2;
    sx = px - (px - sx) * punchZoom;
    sy = py - (py - sy) * punchZoom;
    sw *= punchZoom;
    sh *= punchZoom;
    sx = clamp(sx, width - sw, 0);
    sy = clamp(sy, height - sh, 0);
  }
  const gf = gradeFilter(look?.grade);
  if (gf !== 'none' && 'filter' in ctx) ctx.filter = gf;
  ctx.drawImage(source as CanvasImageSource, sx, sy, sw, sh);
  if (gf !== 'none' && 'filter' in ctx) ctx.filter = 'none';
  if (look?.hud) drawHud(ctx, { x: 0, y: 0, w: width, h: height }, look.t ?? 1);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

// ─── PIP layout ───────────────────────────────────────────────────────────────

function drawPIPLayout(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: VideoSourceLike,
  pipConfig: PIPConfig,
  width: number,
  height: number,
  faceCenter?: { x: number; y: number } | null,
): void {
  const { contentBox, splitRatio = 60 } = pipConfig;
  let { speakerBox } = pipConfig;
  const [content, speaker] = getPipRegions(width, height, splitRatio);
  const contentHeight = content.h;
  const speakerHeight = speaker.h;

  // Re-center the speaker crop box on the tracked face (box size unchanged,
  // clamped inside the source frame).
  if (faceCenter) {
    speakerBox = {
      ...speakerBox,
      x: clamp(faceCenter.x * 100 - speakerBox.width / 2, 0, 100 - speakerBox.width),
      y: clamp(faceCenter.y * 100 - speakerBox.height / 2, 0, 100 - speakerBox.height),
    };
  }

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);

  // Draw content region (top)
  drawCroppedRegion(ctx, video, contentBox, 0, 0, width, contentHeight);

  // Draw speaker region (bottom)
  drawCroppedRegion(ctx, video, speakerBox, 0, contentHeight, width, speakerHeight);

  // Divider line
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, contentHeight - 1, width, 2);
}

// ─── Multi-source split layouts ──────────────────────────────────────────────
//
// Each split layout is defined as a list of regions; every region is a crop of
// the source video drawn into a sub-rect of the output. Coordinates are
// normalized (0..1) — the helper scales them to the actual output size and to
// the source's percent-based crop convention used by drawCroppedRegion (0..100).

function drawSplitLayout(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: VideoSourceLike,
  layout: LayoutType,
  width: number,
  height: number,
  faceCenter?: { x: number; y: number } | null,
  regionCrops?: Array<{ x: number; y: number; w: number; h: number }>,
  split?: number,
  look?: import('@viral-clipper/shared/rendering/geometry').LayoutLook,
): void {
  const { w: vw, h: vh } = sourceSize(video);
  if (layout === 'pip' || layout === 'gameplay' || layout === 'split-2v' || layout === 'split-2h' || layout === 'split-3' || layout === 'split-4' || layout === 'screen') {
    const sp = segmentPanes({ layout, crops: regionCrops, split }, vw / Math.max(1, vh), width, height, look ?? {}, faceCenter);
    if (sp.panes.length) {
      for (const p of sp.panes) {
        drawCroppedRegion(ctx, video, { x: p.src.x * 100, y: p.src.y * 100, width: p.src.w * 100, height: p.src.h * 100 }, p.out.x, p.out.y, p.out.w, p.out.h);
      }
      if (sp.lines.length) {
        ctx.fillStyle = look?.divider?.color ?? '#fff';
        for (const l of sp.lines) ctx.fillRect(l.x, l.y, l.w, l.h);
      }
      return;
    }
  }
  const regions = getSplitRegions(layout, faceCenter, split);
  for (let i = 0; i < regions.length; i++) {
    const region = regions[i];
    const out = getRegionRect(region.out, width, height);
    const src = coverCrop(regionCrops?.[i] ?? region.src, vw / vh, out.w / out.h);
    const cropBox = {
      x: src.x * 100,
      y: src.y * 100,
      width: src.w * 100,
      height: src.h * 100,
    };
    drawCroppedRegion(ctx, video, cropBox, out.x, out.y, out.w, out.h);
  }
}

/**
 * Boxed layout. The source video is drawn centered inside a rounded inset
 * (~78% width, ~52% height for a vertical output). Black bars above and
 * below leave room for a multi-line title and the captions. Used by the
 * "Boxed Video" podcast template.
 */
function drawBoxedLayout(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: VideoSourceLike,
  width: number,
  height: number,
  faceCenter?: { x: number; y: number } | null,
  boxRadius?: number,
  geom?: { widthPct?: number; heightPct?: number; yPct?: number },
): void {
  const { x: boxX, y: boxY, w: boxW, h: boxH, radius } = getBoxRect(width, height, {
    widthPct: geom?.widthPct, heightPct: geom?.heightPct, yPct: geom?.yPct, radius: boxRadius,
  });

  // Cover-fit the source into the box, optionally pan toward the face.
  const size = sourceSize(video);
  const vw = size.w || boxW;
  const vh = size.h || boxH;
  const scale = Math.max(boxW / vw, boxH / vh);
  let sw = vw * scale;
  let sh = vh * scale;
  let sx = (boxW - sw) / 2;
  let sy = (boxH - sh) / 2;
  if (faceCenter) {
    sx = clamp(boxW / 2 - faceCenter.x * sw, boxW - sw, 0);
    sy = clamp(boxH / 2 - faceCenter.y * sh, boxH - sh, 0);
  }

  ctx.save();
  ctx.beginPath();
  roundRect(ctx, boxX, boxY, boxW, boxH, radius);
  ctx.clip();
  ctx.drawImage(video as CanvasImageSource, boxX + sx, boxY + sy, sw, sh);
  ctx.restore();
}

function drawCroppedRegion(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  video: VideoSourceLike,
  cropBox: { x: number; y: number; width: number; height: number },
  dstX: number, dstY: number, dstW: number, dstH: number,
): void {
  const { w: vw, h: vh } = sourceSize(video);
  // cropBox is in percentage units (0-100)
  const srcX = (cropBox.x / 100) * vw;
  const srcY = (cropBox.y / 100) * vh;
  const srcW = (cropBox.width / 100) * vw;
  const srcH = (cropBox.height / 100) * vh;

  ctx.save();
  ctx.beginPath();
  ctx.rect(dstX, dstY, dstW, dstH);
  ctx.clip();
  ctx.drawImage(video as CanvasImageSource, srcX, srcY, srcW, srcH, dstX, dstY, dstW, dstH);
  ctx.restore();
}
