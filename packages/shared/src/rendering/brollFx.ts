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

export type BrollTransition = 'cut' | 'fade' | 'slide' | 'zoom' | 'wipe' | 'pop' | 'ink' | 'whip' | 'flash';
/** Colour treatments for a piece (CSS filter syntax, used by CSS and canvas alike). */
export type BrollGrade = 'none' | 'bw' | 'highkey' | 'gold' | 'night' | 'warm' | 'cold';
/** 'glow': show the whole picture (no crop) on a soft white glow, for wide photos. */
export type BrollFit = 'cover' | 'glow';

export const BROLL_GRADES: Array<{ id: BrollGrade; label: string; filter: string }> = [
  { id: 'none', label: 'Original', filter: 'none' },
  { id: 'bw', label: 'Black & white', filter: 'grayscale(1) contrast(1.15)' },
  { id: 'highkey', label: 'Washed out', filter: 'grayscale(0.55) brightness(1.4) contrast(0.78)' },
  { id: 'gold', label: 'Gold', filter: 'sepia(0.85) saturate(1.7) hue-rotate(-12deg) brightness(1.03)' },
  { id: 'night', label: 'Night vision', filter: 'grayscale(1) sepia(1) hue-rotate(58deg) saturate(2.4) brightness(0.85) contrast(1.25)' },
  { id: 'warm', label: 'Warm', filter: 'sepia(0.3) saturate(1.25) brightness(1.02)' },
  { id: 'cold', label: 'Cold', filter: 'saturate(0.75) hue-rotate(12deg) brightness(0.97) contrast(1.05)' },
];
export function gradeFilter(grade?: BrollGrade | null): string {
  return BROLL_GRADES.find((g) => g.id === grade)?.filter ?? 'none';
}

/** Stable per-piece seed from its id (so preview and export draw the same ink splash). */
export function seedFrom(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100000 + 1;
}

/**
 * How a piece leaves. Older pieces have no out animation of their own: the
 * symmetric ones (fade, slide, zoom, wipe, pop) leave the way they came in,
 * the others on a cut.
 */
export function resolveOut(kind?: BrollTransition, out?: BrollTransition | null): BrollTransition {
  if (out) return out;
  return kind === 'cut' || kind === 'ink' || kind === 'whip' || kind === 'flash' ? 'cut' : (kind ?? 'fade');
}
/** Does the piece animate out (full-screen pieces then run a short tail over the speaker)? */
export function hasOutTail(kind?: BrollTransition, out?: BrollTransition | null): boolean {
  return resolveOut(kind, out) !== 'cut';
}
export interface BrollPlacement { x: number; y: number; w: number; h: number }

/** B-roll in the bottom half, the speaker in the top half (split screen). */
export const SPLIT_BOTTOM: BrollPlacement = { x: 0, y: 0.5, w: 1, h: 0.5 };

/**
 * When a full-width piece covers the top or the bottom of the frame, the band
 * left for the speaker (fractions of the frame), so the speaker can be
 * re-framed into it with the face in view. Null for any other placement.
 */
export function speakerBand(p?: BrollPlacement | null): { y: number; h: number } | null {
  if (!p || p.x > 0.02 || p.w < 0.98) return null;
  if (p.y <= 0.02 && p.h < 0.9) return { y: p.y + p.h, h: 1 - (p.y + p.h) };
  if (p.y + p.h >= 0.98 && p.y > 0.1) return { y: 0, h: p.y };
  return null;
}

/** object-position (0–1) that keeps `focus` (source fractions) centred in a cover-fit box. */
export function coverFocusPosition(focus: { x: number; y: number }, sourceAspect: number, boxAspect: number): { x: number; y: number } {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  if (sourceAspect > boxAspect) { const sw = sourceAspect / boxAspect; return { x: c((0.5 - focus.x * sw) / (1 - sw)), y: 0.5 }; }
  if (sourceAspect < boxAspect) { const sh = boxAspect / sourceAspect; return { x: 0.5, y: c((0.5 - focus.y * sh) / (1 - sh)) }; }
  return { x: 0.5, y: 0.5 };
}

export const BROLL_TRANSITION_SEC = 0.35;

export const BROLL_TRANSITIONS: Array<{ id: BrollTransition; label: string }> = [
  { id: 'fade', label: 'Fade' },
  { id: 'cut', label: 'Cut' },
  { id: 'slide', label: 'Slide' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'wipe', label: 'Wipe' },
  { id: 'pop', label: 'Pop' },
  { id: 'ink', label: 'Ink' },
  { id: 'whip', label: 'Whip' },
  { id: 'flash', label: 'Flash' },
];

/** One-tap positions. `null` = full frame. */
export const BROLL_PLACEMENTS: Array<{ id: string; label: string; place: BrollPlacement | null }> = [
  { id: 'full', label: 'Full screen', place: null },
  { id: 'top', label: 'Top half', place: { x: 0, y: 0, w: 1, h: 0.5 } },
  { id: 'bottom', label: 'Bottom half', place: { x: 0, y: 0.5, w: 1, h: 0.5 } },
  { id: 'card', label: 'Center card', place: { x: 0.1, y: 0.22, w: 0.8, h: 0.4 } },
  { id: 'corner', label: 'Corner', place: { x: 0.56, y: 0.08, w: 0.38, h: 0.24 } },
];

export interface BrollFx {
  alpha: number; dx: number; scale: number; reveal: number;
  /** Ink reveal progress (0 = all washed out, 1 = clear); undefined when not inking. */
  ink?: number;
  /** Horizontal motion blur, fraction of the frame width. */
  blur?: number;
  /** White flash over the piece (0–1). */
  flash?: number;
}

export const INK_SEC = 0.45;
export const WHIP_SEC = 0.2;

/** How long a transition runs on the way in. */
export function transitionSec(kind?: BrollTransition): number {
  return kind === 'ink' ? INK_SEC : kind === 'whip' ? WHIP_SEC : kind === 'flash' ? 0.3 : BROLL_TRANSITION_SEC;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
const backOut = (p: number) => { const c = 1.6; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };

export function brollFxAt(kind: BrollTransition | undefined, tIn: number, tOut: number, T = BROLL_TRANSITION_SEC, out?: BrollTransition | null): BrollFx {
  const fx: BrollFx = { alpha: 1, dx: 0, scale: 1, reveal: 1 };
  if (!(tIn >= 0 && tOut > 0)) { fx.alpha = 0; return fx; }
  // In
  const p = clamp01(tIn / T), e = easeOut(p);
  switch (kind ?? 'fade') {
    case 'fade': fx.alpha *= e; break;
    case 'slide': if (p < 1) fx.dx += 1 - e; break;
    case 'zoom': fx.scale *= 0.72 + 0.28 * e; fx.alpha *= e; break;
    case 'wipe': fx.reveal = Math.min(fx.reveal, e); break;
    case 'pop': fx.scale *= 0.6 + 0.4 * backOut(p); fx.alpha *= clamp01(p * 2.5); break;
    case 'ink': if (tIn < INK_SEC) fx.ink = easeOut(clamp01(tIn / INK_SEC)); break;
    case 'whip': { const w = clamp01(tIn / WHIP_SEC); if (w < 1) { fx.dx += (1 - easeOut(w)) * 0.22; fx.blur = (1 - w) * 0.05; } break; }
    case 'flash': if (tIn < 0.3) fx.flash = 1 - easeOut(clamp01(tIn / 0.3)); break;
    default: break;
  }
  // Out (mirrors the in animations)
  const q = clamp01(tOut / T), f = easeOut(q);
  switch (resolveOut(kind, out)) {
    case 'fade': fx.alpha *= f; break;
    case 'slide': if (q < 1) fx.dx -= 1 - f; break;
    case 'zoom': fx.scale *= 0.72 + 0.28 * f; fx.alpha *= f; break;
    case 'wipe': fx.reveal = Math.min(fx.reveal, f); break;
    case 'pop': fx.scale *= 0.6 + 0.4 * f; fx.alpha *= clamp01(q * 2.5); break;
    case 'ink': if (q < 1) fx.ink = Math.min(fx.ink ?? 1, f); break;
    case 'whip': if (q < 1) { fx.dx -= (1 - f) * 0.9; fx.blur = Math.max(fx.blur ?? 0, (1 - q) * 0.05); } break;
    case 'flash': if (q < 1) { fx.flash = Math.max(fx.flash ?? 0, 1 - f); fx.alpha *= q < 0.2 ? q / 0.2 : 1; } break;
    default: break;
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
/** Deterministic noise for organic shapes (same in preview and export). */
function rand(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; };
}

/**
 * Ink reveal: a washed-out veil over the piece that an organic ink splash eats
 * away from one side. Drawn over the finished piece (both renderers), so the
 * edges are feathered and identical everywhere.
 */
export function drawInkVeil(ctx: Ctx, rect: { x: number; y: number; w: number; h: number; radius?: number }, p: number, seed = 1): void {
  if (p >= 0.999) return;
  const { x, y, w, h } = rect;
  const make = typeof OffscreenCanvas !== 'undefined'
    ? () => new OffscreenCanvas(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)))
    : null;
  if (!make) return;
  const veil = make();
  const v = veil.getContext('2d') as OffscreenCanvasRenderingContext2D;
  const vw = veil.width, vh = veil.height;
  v.fillStyle = 'rgba(248,248,246,0.86)';
  v.fillRect(0, 0, vw, vh);
  // The splash: overlapping noisy blobs growing from one edge.
  const r = rand(seed);
  const fromLeft = r() < 0.5;
  v.globalCompositeOperation = 'destination-out';
  if ('filter' in v) v.filter = `blur(${Math.max(1, Math.round(vw * 0.012))}px)`;
  v.fillStyle = '#000';
  const grow = Math.pow(p, 0.85) * 1.35;
  for (let i = 0; i < 9; i++) {
    const by = (0.05 + r() * 0.9) * vh;
    const bx = (fromLeft ? -0.15 + r() * 0.35 : 0.8 + r() * 0.35) * vw;
    const base = (0.25 + r() * 0.35) * Math.max(vw, vh) * grow;
    if (base <= 0.5) continue;
    v.beginPath();
    const n = 18;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = base * (0.72 + 0.28 * Math.sin(a * 3 + i) + 0.22 * (r() - 0.5));
      const px = bx + Math.cos(a) * rr * (fromLeft ? 1.25 : 1.25), py = by + Math.sin(a) * rr * 0.9;
      if (k === 0) v.moveTo(px, py); else v.lineTo(px, py);
    }
    v.closePath();
    v.fill();
  }
  // Splatter droplets ahead of the edge.
  for (let i = 0; i < 26; i++) {
    const front = (fromLeft ? p * 1.15 : 1 - p * 1.15) * vw;
    const dx = front + (r() - 0.5) * vw * 0.25, dy = r() * vh;
    const rad = (0.004 + r() * 0.018) * vw * Math.min(1, p * 3);
    if (rad > 0.3) { v.beginPath(); v.arc(dx, dy, rad, 0, Math.PI * 2); v.fill(); }
  }
  ctx.save();
  if (rect.radius) { ctx.beginPath(); (ctx as CanvasRenderingContext2D).roundRect(x, y, w, h, rect.radius); ctx.clip(); }
  ctx.drawImage(veil as unknown as CanvasImageSource, x, y, w, h);
  ctx.restore();
}

/** A tracking HUD on a piece: dashed target box that locks on, plus an arrow. */
export function drawHud(ctx: Ctx, rect: { x: number; y: number; w: number; h: number }, t: number): void {
  const k = easeOut(clamp01(t / 0.5));
  const bw = rect.w * (0.62 - 0.22 * k), bh = bw * 0.85;
  const cx = rect.x + rect.w * 0.5, cy = rect.y + rect.h * 0.5;
  ctx.save();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(2, rect.w * 0.006);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = Math.max(2, rect.w * 0.01);
  ctx.setLineDash([rect.w * 0.025, rect.w * 0.018]);
  ctx.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
  ctx.setLineDash([]);
  const c = bw * 0.12;
  ctx.lineWidth *= 1.8;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const px = cx + (sx * bw) / 2, py = cy + (sy * bh) / 2;
    ctx.beginPath(); ctx.moveTo(px - sx * c, py); ctx.lineTo(px, py); ctx.lineTo(px, py - sy * c); ctx.stroke();
  }
  // Arrow pointing at the box from the upper right.
  const ax = cx + bw / 2 + rect.w * 0.05, ay = cy - bh / 2 - rect.w * 0.02;
  const len = rect.w * 0.16 * k;
  if (len > 1) {
    ctx.beginPath(); ctx.moveTo(ax + len, ay - len * 0.55); ctx.lineTo(ax, ay); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ax + c * 0.7, ay - c * 0.1); ctx.lineTo(ax, ay); ctx.lineTo(ax + c * 0.25, ay - c * 0.7); ctx.stroke();
  }
  ctx.restore();
}

/** The soft white glow behind a wide picture shown whole ('glow' fit). */
export function drawGlowBg(ctx: Ctx, rect: { x: number; y: number; w: number; h: number }): void {
  const g = ctx.createRadialGradient(rect.x + rect.w / 2, rect.y + rect.h / 2, 0, rect.x + rect.w / 2, rect.y + rect.h / 2, Math.max(rect.w, rect.h) * 0.62);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.55, '#E9E9E9');
  g.addColorStop(1, '#7A7A7A');
  ctx.fillStyle = g;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
}
export const GLOW_BG_CSS = 'radial-gradient(circle at 50% 50%, #FFFFFF 0%, #E9E9E9 34%, #7A7A7A 62%)';

export function drawBroll(ctx: Ctx, src: Src, rect: { x: number; y: number; w: number; h: number; radius: number },
  fx: BrollFx, W: number, kenBurns = 1, look?: { grade?: BrollGrade | null; fit?: BrollFit | null; seed?: number; hud?: boolean; t?: number }): void {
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
  const glow = look?.fit === 'glow';
  if (glow) drawGlowBg(ctx, { x: 0, y: 0, w: rect.w, h: rect.h });
  const k = (glow ? Math.min(rect.w / sw, rect.h / sh) : Math.max(rect.w / sw, rect.h / sh)) * kenBurns;
  const dw = sw * k, dh = sh * k;
  const filters: string[] = [];
  const gf = gradeFilter(look?.grade);
  if (gf !== 'none') filters.push(gf);
  if (fx.blur && fx.blur > 0.002) filters.push(`blur(${(fx.blur * W).toFixed(1)}px)`);
  if (filters.length && 'filter' in ctx) ctx.filter = filters.join(' ');
  ctx.drawImage(src, (rect.w - dw) / 2, (rect.h - dh) / 2, dw, dh);
  if ('filter' in ctx) ctx.filter = 'none';
  const local = { x: 0, y: 0, w: rect.w, h: rect.h, radius: rect.radius };
  if (look?.hud) drawHud(ctx, local, look.t ?? 1);
  if (fx.ink != null) drawInkVeil(ctx, local, fx.ink, look?.seed ?? 1);
  if (fx.flash && fx.flash > 0.001) { ctx.fillStyle = `rgba(255,255,255,${fx.flash.toFixed(3)})`; ctx.fillRect(0, 0, rect.w, rect.h); }
  ctx.restore();
}
