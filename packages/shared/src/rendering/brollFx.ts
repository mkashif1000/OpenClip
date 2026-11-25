/**
 * B-roll placement and transitions, shared by the preview and the export so
 * both show exactly the same motion.
 *
 *  - Placement: full frame (default) or a box at {x, y, w, h} (fractions of
 *    the output frame, top-left origin), with rounded corners.
 *  - Transitions run over BROLL_TRANSITION_SEC. `tIn` is seconds since the
 *    B-roll appeared; `tOut` is seconds left until it is gone.
 *    A box B-roll enters and leaves inside its own span. A full-frame one
 *    enters at its start and leaves over the TRANSITION after its end
 *    (the export holds its last frame there), so callers pass
 *    tOut = end + TRANSITION - t for full-frame items.
 */

export type BrollTransition = 'cut' | 'fade' | 'slide' | 'zoom' | 'wipe' | 'pop';
export interface BrollPlacement { x: number; y: number; w: number; h: number }

export const BROLL_TRANSITION_SEC = 0.35;

export const BROLL_TRANSITIONS: Array<{ id: BrollTransition; label: string }> = [
  { id: 'fade', label: 'Fade' },
  { id: 'cut', label: 'Cut' },
  { id: 'slide', label: 'Slide' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'wipe', label: 'Wipe' },
  { id: 'pop', label: 'Pop' },
];

/** One-tap positions. `null` = full frame. */
export const BROLL_PLACEMENTS: Array<{ id: string; label: string; place: BrollPlacement | null }> = [
  { id: 'full', label: 'Full screen', place: null },
  { id: 'top', label: 'Top half', place: { x: 0, y: 0, w: 1, h: 0.5 } },
  { id: 'bottom', label: 'Bottom half', place: { x: 0, y: 0.5, w: 1, h: 0.5 } },
  { id: 'card', label: 'Center card', place: { x: 0.1, y: 0.22, w: 0.8, h: 0.4 } },
  { id: 'corner', label: 'Corner', place: { x: 0.56, y: 0.08, w: 0.38, h: 0.24 } },
];

export interface BrollFx { alpha: number; dx: number; scale: number; reveal: number }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
const backOut = (p: number) => { const c = 1.6; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };

export function brollFxAt(kind: BrollTransition | undefined, tIn: number, tOut: number, T = BROLL_TRANSITION_SEC): BrollFx {
  const p = clamp01(tIn / T);
  const q = clamp01(tOut / T);
  const m = Math.min(p, q);
  const fx: BrollFx = { alpha: 1, dx: 0, scale: 1, reveal: 1 };
  switch (kind ?? 'fade') {
    case 'cut': fx.alpha = tIn >= 0 && tOut > 0 ? 1 : 0; break;
    case 'fade': fx.alpha = easeOut(m); break;
    case 'slide': fx.dx = p < 1 ? 1 - easeOut(p) : q < 1 ? -(1 - easeOut(q)) : 0; break;
    case 'zoom': fx.scale = 0.72 + 0.28 * easeOut(m); fx.alpha = easeOut(m); break;
    case 'wipe': fx.reveal = easeOut(m); break;
    case 'pop': fx.scale = 0.6 + 0.4 * backOut(m); fx.alpha = clamp01(m * 2.5); break;
  }
  return fx;
}

/** Pixel rect of a placement (full frame when null). */
export function placementRect(place: BrollPlacement | null | undefined, W: number, H: number) {
  if (!place) return { x: 0, y: 0, w: W, h: H, radius: 0 };
  const w = Math.max(8, place.w * W), h = Math.max(8, place.h * H);
  return { x: place.x * W, y: place.y * H, w, h, radius: Math.round(Math.min(W, H) * 0.03) };
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Src = CanvasImageSource & { width?: number; height?: number; displayWidth?: number; displayHeight?: number; videoWidth?: number; videoHeight?: number };

function srcSize(s: Src): { w: number; h: number } {
  const w = (s.displayWidth ?? s.videoWidth ?? (s.width as number)) || 1;
  const h = (s.displayHeight ?? s.videoHeight ?? (s.height as number)) || 1;
  return { w, h };
}

/**
 * Draw a B-roll source into its rect ("cover" fit, optional Ken Burns zoom)
 * with the transition applied. Used by the export; the preview mirrors it
 * with CSS (see BrollLayer).
 */
export function drawBroll(ctx: Ctx, src: Src, rect: { x: number; y: number; w: number; h: number; radius: number },
  fx: BrollFx, W: number, kenBurns = 1): void {
  if (fx.alpha <= 0.001 || fx.reveal <= 0.001) return;
  ctx.save();
  ctx.globalAlpha *= fx.alpha;
  const cx = rect.x + rect.w / 2 + fx.dx * W;
  const cy = rect.y + rect.h / 2;
  ctx.translate(cx, cy);
  ctx.scale(fx.scale, fx.scale);
  ctx.translate(-rect.w / 2, -rect.h / 2);
  ctx.beginPath();
  const rw = rect.w * fx.reveal;
  if (rect.radius > 0 && 'roundRect' in ctx) (ctx as CanvasRenderingContext2D).roundRect(0, 0, rw, rect.h, rect.radius);
  else ctx.rect(0, 0, rw, rect.h);
  ctx.clip();
  const { w: sw, h: sh } = srcSize(src);
  const k = Math.max(rect.w / sw, rect.h / sh) * kenBurns;
  const dw = sw * k, dh = sh * k;
  ctx.drawImage(src, (rect.w - dw) / 2, (rect.h - dh) / 2, dw, dh);
  ctx.restore();
}
