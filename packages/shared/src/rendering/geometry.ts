export type LayoutType =
  | 'standard'
  | 'pip'
  | 'hybrid'
  | 'gameplay'
  | 'split-2v'
  | 'split-2h'
  | 'split-3'
  | 'split-4'
  | 'screen'
  | 'boxed';

/** Round edges, not widths, so adjacent regions meet even at odd resolutions. */
export function getRegionRect(r: Rect01, width: number, height: number): Rect01 {
  const x = Math.round(r.x * width);
  const y = Math.round(r.y * height);
  return { x, y, w: Math.round((r.x + r.w) * width) - x, h: Math.round((r.y + r.h) * height) - y };
}

export function getPipRegions(width: number, height: number, ratio = 60): [Rect01, Rect01] {
  const top = Math.round(height * Math.max(0, Math.min(100, ratio)) / 100);
  return [{ x: 0, y: 0, w: width, h: top }, { x: 0, y: top, w: width, h: height - top }];
}

export function getBoxRect(width: number, height: number, options: {
  widthPct?: number; heightPct?: number; yPct?: number; radius?: number;
} = {}): Rect01 & { radius: number } {
  const w = Math.round(width * (options.widthPct ?? 84) / 100);
  const h = Math.round(height * (options.heightPct ?? 52) / 100);
  return {
    x: Math.round((width - w) / 2), y: Math.round(height * (options.yPct ?? 20) / 100), w, h,
    radius: Math.max(0, Math.min(options.radius ?? 40, Math.min(w, h) / 2)),
  };
}

/** CSS maps the same normalized source rectangle as canvas drawImage. */
export function cropVideoStyle(crop: Rect01) {
  return {
    position: 'absolute' as const,
    left: `${-crop.x / crop.w * 100}%`, top: `${-crop.y / crop.h * 100}%`,
    width: `${100 / crop.w}%`, height: `${100 / crop.h}%`,
    maxWidth: 'none', objectFit: 'fill' as const,
  };
}

/**
 * Shrink a normalized source crop around its center until its PIXEL aspect
 * matches the region it fills ("cover"). Split regions draw the crop
 * stretched into the region, so without this a default or stale crop
 * squashes faces. sourceAspect = sourceWidth / sourceHeight.
 */
export function coverCrop(src: Rect01, sourceAspect: number, regionAspect: number): Rect01 {
  if (!(sourceAspect > 0) || !(regionAspect > 0) || !(src.w > 0) || !(src.h > 0)) return src;
  const srcAspect = (src.w * sourceAspect) / src.h;
  if (Math.abs(srcAspect / regionAspect - 1) < 0.01) return src;
  if (srcAspect > regionAspect) {
    const w = (regionAspect * src.h) / sourceAspect;
    return { x: src.x + (src.w - w) / 2, y: src.y, w, h: src.h };
  }
  const h = (src.w * sourceAspect) / regionAspect;
  return { x: src.x, y: src.y + (src.h - h) / 2, w: src.w, h };
}

/** Layouts that compose multiple crops of the same source into one output. */
export const SPLIT_LAYOUTS = new Set<LayoutType>(['gameplay', 'split-2v', 'split-2h', 'split-3', 'split-4']);


export type Rect01 = { x: number; y: number; w: number; h: number };
export type LayoutRegion = { out: Rect01; src: Rect01 };

function clampRect01(r: Rect01): Rect01 {
  const x = Math.max(0, Math.min(1, r.x));
  const y = Math.max(0, Math.min(1, r.y));
  const w = Math.max(0.05, Math.min(1 - x, r.w));
  const h = Math.max(0.05, Math.min(1 - y, r.h));
  return { x, y, w, h };
}

/**
 * Default regions per split layout. Source crops are sensible defaults — the
 * user can iterate on these later via the Edit tab if we add per-region tuning.
 * `faceCenter` is used by the Gameplay layout so the small face-cam tracks the
 * speaker if face-tracking is on.
 */
export function getSplitRegions(
  layout: LayoutType,
  faceCenter?: { x: number; y: number } | null,
  /** Screen share: height of the screen pane (fraction of the frame); the camera gets the rest. */
  split?: number,
): LayoutRegion[] {
  const sp = clampSplit(split);
  switch (layout) {
    case 'pip':
      // Big content view on top + smaller speaker box below. Defaults: content
      // shows the full frame, speaker crops the center.
      return [
        { out: { x: 0, y: 0, w: 1, h: 0.6 }, src: { x: 0, y: 0, w: 1, h: 1 } },
        { out: { x: 0, y: 0.6, w: 1, h: 0.4 }, src: clampRect01({ x: 0.3, y: 0.2, w: 0.4, h: 0.6 }) },
      ];
    case 'split-2v':
      // Left/right halves; each shows the matching half of the source so a
      // 16:9 podcast with two speakers reads naturally as "speaker A | speaker B".
      return [
        { out: { x: 0, y: 0, w: 0.5, h: 1 }, src: { x: 0, y: 0, w: 0.5, h: 1 } },
        { out: { x: 0.5, y: 0, w: 0.5, h: 1 }, src: { x: 0.5, y: 0, w: 0.5, h: 1 } },
      ];
    case 'split-2h':
      // Two-speaker stack: top/bottom rows. Defaults crop each speaker from
      // the left/right half of a side-by-side 16:9 podcast frame.
      return [
        { out: { x: 0, y: 0, w: 1, h: 0.5 }, src: { x: 0, y: 0.1, w: 0.5, h: 0.8 } },
        { out: { x: 0, y: 0.5, w: 1, h: 0.5 }, src: { x: 0.5, y: 0.1, w: 0.5, h: 0.8 } },
      ];
    case 'split-3':
      // Three people: one large across the top (the main speaker; the middle
      // person by default), the other two side by side underneath.
      return [
        { out: { x: 0, y: 0, w: 1, h: 0.5 }, src: { x: 1 / 3, y: 0.1, w: 1 / 3, h: 0.6 } },
        { out: { x: 0, y: 0.5, w: 0.5, h: 0.5 }, src: { x: 0, y: 0.1, w: 1 / 3, h: 0.6 } },
        { out: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, src: { x: 2 / 3, y: 0.1, w: 1 / 3, h: 0.6 } },
      ];
    case 'split-4':
      return [
        { out: { x: 0, y: 0, w: 0.5, h: 0.5 }, src: { x: 0, y: 0, w: 0.5, h: 0.5 } },
        { out: { x: 0.5, y: 0, w: 0.5, h: 0.5 }, src: { x: 0.5, y: 0, w: 0.5, h: 0.5 } },
        { out: { x: 0, y: 0.5, w: 0.5, h: 0.5 }, src: { x: 0, y: 0.5, w: 0.5, h: 0.5 } },
        { out: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }, src: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } },
      ];
    case 'screen':
      // Screen share: the shared screen across the top at its own shape (16:9
      // fits the full width), the host's camera box large underneath.
      return [
        { out: { x: 0, y: 0, w: 1, h: sp }, src: { x: 0, y: 0, w: 1, h: 1 } },
        { out: { x: 0, y: sp, w: 1, h: 1 - sp }, src: clampRect01({ x: 0.02, y: 0.6, w: 0.35, h: 0.37 }) },
      ];
    case 'gameplay': {
      // Small face-cam on top + main content below. Same source for both, but
      // the face-cam crop is a tight box around the speaker (face-centered if
      // we have a track) and the bottom shows the full source.
      const faceCrop = faceCenter
        ? clampRect01({ x: faceCenter.x - 0.15, y: Math.max(0, faceCenter.y - 0.2), w: 0.3, h: 0.4 })
        : { x: 0.35, y: 0.05, w: 0.3, h: 0.4 };
      return [
        // Top 35% of output → small face cam
        { out: { x: 0.2, y: 0, w: 0.6, h: 0.35 }, src: faceCrop },
        // Bottom 65% of output → full source content
        { out: { x: 0, y: 0.35, w: 1, h: 0.65 }, src: { x: 0, y: 0, w: 1, h: 1 } },
      ];
    }
    default:
      return [];
  }
}


export function roundRect(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/** Height of the screen pane in the screen-share layout: a 16:9 screen fills the width of a 9:16 frame. */
export const SCREEN_PANE_H = 0.32;
/** Screen pane height limits: the host camera can take 25%–75% of the frame (e.g. ⅓ = 33%, ½ = 50%, ⅔ = 67%). */
export const SCREEN_SPLIT_MIN = 0.25, SCREEN_SPLIT_MAX = 0.75;
export function clampSplit(split: number | undefined): number {
  return split == null || !Number.isFinite(split) ? SCREEN_PANE_H : Math.min(SCREEN_SPLIT_MAX, Math.max(SCREEN_SPLIT_MIN, split));
}
/** Screen pane height that shows the whole shared area across the full width (9:16 output). */
export function screenSplitFor(area: Rect01, sourceAspect: number, outAspect = 9 / 16): number {
  const areaAspect = (area.w / area.h) * sourceAspect;
  return clampSplit(outAspect / areaAspect);
}

/** Layouts the automatic layout picker uses for a stretch of a clip. 'fill' = the normal full-frame video. */
export type AutoLayout = 'fill' | 'split-2h' | 'split-3' | 'split-4' | 'screen' | 'gameplay';

/**
 * One stretch of a clip with one layout. Times are absolute source seconds so
 * trimming the clip never shifts them. `crops` are source boxes, one per region
 * of `getSplitRegions(layout)` (none for 'fill').
 */
export interface LayoutSegment {
  start: number;
  end: number;
  layout: AutoLayout;
  crops?: Rect01[];
  /** Set when you moved or resized a box by hand: detecting again keeps it. */
  edited?: boolean;
  /** Screen share: how tall the screen pane is (the host's camera gets the rest). */
  split?: number;
  /** One person: where the face is over time [source second, x, y], smoothed like a camera operator would. */
  path?: Array<[number, number, number]>;
}

/** One person: the point to keep in frame at `t` (the face path, or the box moved by hand). */
export function fillFocusAt(segment: LayoutSegment, t: number): { x: number; y: number } | null {
  if (segment.layout !== 'fill') return null;
  if (segment.path?.length && !segment.edited) {
    const p = segment.path;
    if (t <= p[0][0]) return { x: p[0][1], y: p[0][2] };
    const last = p[p.length - 1];
    if (t >= last[0]) return { x: last[1], y: last[2] };
    let lo = 0, hi = p.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid][0] <= t) lo = mid; else hi = mid; }
    const k = (t - p[lo][0]) / Math.max(1e-6, p[hi][0] - p[lo][0]);
    const e = k * k * (3 - 2 * k); // ease between points: no sudden starts or stops
    return { x: p[lo][1] + (p[hi][1] - p[lo][1]) * e, y: p[lo][2] + (p[hi][2] - p[lo][2]) * e };
  }
  const c = segment.crops?.[0];
  return c ? { x: c.x + c.w / 2, y: c.y + c.h / 2 } : null;
}

/** The segment showing at source time `t` (end exclusive), if any. */
export function layoutSegmentAt(segments: readonly LayoutSegment[] | null | undefined, t: number): LayoutSegment | null {
  if (!segments?.length) return null;
  for (const s of segments) if (t >= s.start && t < s.end) return s;
  return null;
}

/** Where captions sit when "center captions while split" is on: the seam between panes (fraction of height). */
export function layoutSeam(layout: AutoLayout, split?: number): number | null {
  switch (layout) {
    case 'split-2h': return 0.5;
    case 'split-3': return 0.5;
    case 'split-4': return 0.5;
    case 'screen': return clampSplit(split);
    case 'gameplay': return 0.35;
    default: return null;
  }
}


/** One person, full frame: the box shown (a 9:16-shaped area of the source), centred on `focus`. */
export function fillCrop(focus: { x: number; y: number }, sourceAspect: number, outAspect = 9 / 16): Rect01 {
  const w = Math.min(1, outAspect / sourceAspect), h = Math.min(1, (w * sourceAspect) / outAspect);
  return { x: Math.min(1 - w, Math.max(0, focus.x - w / 2)), y: Math.min(1 - h, Math.max(0, focus.y - h / 2)), w, h };
}

const FULL01: Rect01 = { x: 0, y: 0, w: 1, h: 1 };
const DEFAULT_CAM: Rect01 = { x: 0.02, y: 0.6, w: 0.35, h: 0.37 };

/** Screen share: how tall the screen pane is, from the shape of the screen box (whole screen, full width). */
export function screenSplitOf(segment: LayoutSegment, sourceAspect: number, outAspect = 9 / 16): number {
  return screenSplitFor(segment.crops?.[0] ?? FULL01, sourceAspect, outAspect);
}

/**
 * Screen share, drawn the same way by the preview and the export (pixels):
 * the screen box is shown whole (never zoomed or cut), as wide as the frame;
 * the host's camera fills everything below it. Together they fill the frame.
 */
export function screenLayoutPanes(segment: LayoutSegment, sourceAspect: number, outW: number, outH: number): {
  screen: { out: Rect01; src: Rect01 }; camera: { out: Rect01; src: Rect01 }; mask: Rect01 | null; seam: number;
} {
  const area = segment.crops?.[0] ?? FULL01;
  const cam = segment.crops?.[1] ?? DEFAULT_CAM;
  const paneH = Math.round(screenSplitOf(segment, sourceAspect, outW / outH) * outH);
  const areaAspect = (area.w * sourceAspect) / area.h;
  // Fit the whole screen box in the pane (width first).
  let w = outW, h = outW / areaAspect;
  if (h > paneH) { h = paneH; w = paneH * areaAspect; }
  const screenOut = { x: (outW - w) / 2, y: (paneH - h) / 2, w, h };
  const camOut = { x: 0, y: paneH, w: outW, h: outH - paneH };
  // The screen is shown exactly as recorded (a black patch over the small
  // camera box looked like a glitch); trim it out with the screen box if wanted.
  const mask: Rect01 | null = null;
  return {
    screen: { out: screenOut, src: area },
    camera: { out: camOut, src: coverCrop(cam, sourceAspect, camOut.w / Math.max(1, camOut.h)) },
    mask, seam: paneH / outH,
  };
}

/**
 * Screen share "camera size": make the screen box narrower (or wider) around
 * its centre so the screen pane changes height; the screen is never zoomed.
 */
export function screenAreaForCameraShare(area: Rect01, cameraShare: number, sourceAspect: number, outAspect = 9 / 16): Rect01 {
  const split = clampSplit(1 - cameraShare);
  const wantAspect = outAspect / split; // screen box shape (pixels) that fills the width at this height
  let h = area.h, w = (h * wantAspect) / sourceAspect;
  if (w > 1) { w = 1; h = Math.min(1, (w * sourceAspect) / wantAspect); }
  const cx = area.x + area.w / 2, cy = area.y + area.h / 2;
  return { x: Math.min(1 - w, Math.max(0, cx - w / 2)), y: Math.min(1 - h, Math.max(0, cy - h / 2)), w, h };
}

/** How the automatic layouts look (brand kit): floating camera boxes, host share and divider lines. */
export interface LayoutLook {
  /** Gameplay: face cam across the top ('top', default) or a small box floating over the game ('float'). */
  gameplayCam?: 'top' | 'float';
  /** Screen share: the host underneath ('bottom', default) or a small box floating over the screen ('float'). */
  screenCam?: 'bottom' | 'float';
  /** The floating box: centre (% of the frame) and width (% of the frame width). */
  camBox?: { x: number; y: number; w: number };
  /** Screen share with the host underneath: how much of the frame the host gets (0.25–0.72). */
  screenCamShare?: number;
  /** A line where panes meet (and around a floating box): colour and thickness (px on a 1080-wide frame). */
  divider?: { color: string; px: number } | null;
}

export const DEFAULT_CAM_BOX = { x: 76, y: 15, w: 40 };

/** One pane, in output pixels, with its source crop. `float` = drawn over the others with a border. */
export interface Pane { out: Rect01; src: Rect01; float?: boolean }

export type PaneLayout = AutoLayout | 'pip' | 'split-2v';

/**
 * Everything one layout stretch (automatic OR manual split) draws, in drawing
 * order, in pixels: the panes, the divider lines, and the seam (for captions),
 * so the preview and the export draw exactly the same picture.
 */
export function segmentPanes(
  seg: { layout: PaneLayout; crops?: Rect01[]; edited?: boolean; split?: number },
  sourceAspect: number,
  W: number,
  H: number,
  look: LayoutLook = {},
  faceCenter?: { x: number; y: number } | null,
): {
  panes: Pane[]; lines: Rect01[]; seam: number | null;
} {
  const box = look.camBox ?? DEFAULT_CAM_BOX;
  const floatBox = (camSrc: Rect01): Rect01 => {
    const camAspect = Math.max(0.5, Math.min(2.4, (camSrc.w * sourceAspect) / Math.max(0.01, camSrc.h)));
    const w = (Math.max(15, Math.min(90, box.w)) / 100) * W, h = w / camAspect;
    const cx = (box.x / 100) * W, cy = (box.y / 100) * H;
    return { x: Math.min(W - w, Math.max(0, cx - w / 2)), y: Math.min(H - h, Math.max(0, cy - h / 2)), w, h };
  };
  let panes: Pane[] = [];
  let seam: number | null = null;

  if (seg.layout === 'screen' || seg.layout === 'pip') {
    const area = seg.crops?.[0] ?? FULL01;
    const cam = seg.crops?.[1] ?? (seg.layout === 'pip' ? { x: 0.3, y: 0.2, w: 0.4, h: 0.6 } : DEFAULT_CAM);
    if (look.screenCam === 'float') {
      // The whole screen, as wide as the frame and centred; the host floats over it.
      const areaAspect = (area.w * sourceAspect) / area.h;
      let w = W, h = W / areaAspect;
      if (h > H) { h = H; w = H * areaAspect; }
      const out = floatBox(cam);
      panes = [{ out: { x: (W - w) / 2, y: (H - h) / 2, w, h }, src: area }, { out, src: coverCrop(cam, sourceAspect, out.w / out.h), float: true }];
    } else if (seg.layout === 'pip') {
      const hostShare = Math.min(0.75, Math.max(0.25, look.screenCamShare ?? 0.4));
      const screenH = Math.round((1 - hostShare) * H);
      const topOut = { x: 0, y: 0, w: W, h: screenH };
      const botOut = { x: 0, y: screenH, w: W, h: H - screenH };
      panes = [
        { out: topOut, src: coverCrop(area, sourceAspect, topOut.w / Math.max(1, topOut.h)) },
        { out: botOut, src: coverCrop(cam, sourceAspect, botOut.w / Math.max(1, botOut.h)) },
      ];
      seam = screenH / H;
    } else {
      // A brand-kit host share applies unless the boxes were set by hand.
      const baseSeg: LayoutSegment = { start: 0, end: 1, layout: 'screen', crops: seg.crops, edited: seg.edited, split: seg.split };
      const sized = look.screenCamShare && !seg.edited
        ? { ...baseSeg, crops: [screenAreaForCameraShare(area, look.screenCamShare, sourceAspect, W / H), cam] } : baseSeg;
      const sc = screenLayoutPanes(sized, sourceAspect, W, H);
      panes = [sc.screen, sc.camera];
      seam = sc.seam;
    }
  } else if (seg.layout === 'gameplay' && look.gameplayCam === 'float') {
    const regions = getSplitRegions('gameplay', faceCenter);
    const cam = seg.crops?.[0] ?? regions[0].src, game = seg.crops?.[1] ?? regions[1].src;
    const out = floatBox(cam);
    panes = [{ out: { x: 0, y: 0, w: W, h: H }, src: coverCrop(game, sourceAspect, W / H) }, { out, src: coverCrop(cam, sourceAspect, out.w / out.h), float: true }];
  } else if (seg.layout !== 'fill') {
    panes = getSplitRegions(seg.layout, faceCenter, seg.split).map((r, i) => {
      const out = getRegionRect(r.out, W, H);
      return { out, src: coverCrop(seg.crops?.[i] ?? r.src, sourceAspect, out.w / out.h) };
    });
    seam = seg.layout === 'split-2v' ? null : layoutSeam(seg.layout, seg.split);
  }

  // Divider lines: on every inside edge where tiled panes meet, and all round a floating box.
  const lines: Rect01[] = [];
  const d = look.divider;
  if (d && d.px > 0 && panes.length > 1) {
    const t = Math.max(1, (d.px * W) / 1080);
    const tiledCount = panes.filter((p) => !p.float).length;
    for (const p of panes) {
      const o = p.out;
      if (p.float) {
        lines.push({ x: o.x - t, y: o.y - t, w: o.w + 2 * t, h: t }, { x: o.x - t, y: o.y + o.h, w: o.w + 2 * t, h: t },
          { x: o.x - t, y: o.y, w: t, h: o.h }, { x: o.x + o.w, y: o.y, w: t, h: o.h });
        continue;
      }
      if (tiledCount < 2) continue;
      if (o.y > 1 && o.y < H - 1) lines.push({ x: o.x, y: o.y - t / 2, w: o.w, h: t });
      if (o.x > 1 && o.x < W - 1) lines.push({ x: o.x - t / 2, y: o.y, w: t, h: o.h });
    }
  }
  return { panes, lines, seam };
}
