/**
 * Clip extras drawn on top of every layout, identically in the preview and
 * the export: an intro "hook" card, an end card, free text overlays, and
 * fade transitions. All are overlays keyed to SOURCE time, so they never
 * shift the clip's timing or silence cuts.
 *
 *  - Intro card: the hook, big, over a darkened first 1.6 s of video.
 *  - End card: a call to action over the last 2 s.
 *  - Fades: from black at the start, to black at the end, and a short dip
 *    to black around each B-roll cutaway.
 */

import { fontStack, isSingleWeightFont } from './fonts';
import { roundRect } from './geometry';
import { drawLowerThird, type LowerThirdItem } from './lowerThirds';
import { drawHook, type ClipHook, type HookStyle } from './hookStyles';

/** Plain looks, plus every opening-hook style (a text can look like a hook anywhere in the clip). */
export type TextLook = 'bold' | 'pill' | 'subtle' | HookStyle;
export const PLAIN_LOOKS = ['bold', 'pill', 'subtle'] as const;

export interface TextOverlayItem {
  id: string;
  text: string;
  /** Source seconds. */
  start: number;
  end: number;
  /** Vertical center, % of frame height. */
  y: number;
  /** Horizontal center, % of frame width (default 50). */
  x?: number;
  /** Size, 1 = normal. */
  scale?: number;
  /** Text colour (plain looks) or accent colour (hook looks). */
  color?: string;
  /** Small line above, for the kicker look. */
  kicker?: string;
  /** Font family (default Inter). */
  font?: string;
  look: TextLook;
}

const isPlainLook = (l: TextLook): l is 'bold' | 'pill' | 'subtle' => (PLAIN_LOOKS as readonly string[]).includes(l);

/** A fixed line of text that is part of the template ("Episode #498", a handle). */
export interface TextLabel {
  id: string;
  text: string;
  /** Vertical centre, % of frame height. */
  y: number;
  /** Horizontal centre, % of frame width (50 = centred). */
  x?: number;
  /** Size in px on a 1080-wide frame. */
  size: number;
  color: string;
  opacity?: number;
  font?: string;
  bold?: boolean;
  /** Seconds from the clip start it appears / disappears (absent = whole clip). */
  start?: number;
  end?: number;
}

export interface ClipExtras {
  clipStart: number;
  clipEnd: number;
  intro?: { title: string; sec?: number; color?: string; dim?: number; image?: CardPicture | null } | null;
  outro?: { text: string; handle?: string; sec?: number; color?: string; accent?: string; dim?: number; image?: CardPicture | null } | null;
  overlays?: TextOverlayItem[];
  /** Name tags and location cards. */
  lowerThirds?: LowerThirdItem[];
  /** The opening hook (first seconds). */
  hook?: ClipHook | null;
  /** Template labels, shown the whole clip. */
  labels?: TextLabel[];
  fade?: boolean;
  /** B-roll spans (source seconds) for the dip-to-black transition. */
  brolls?: Array<{ start: number; end: number }>;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** An image card's picture: decoded image (null while it loads), centre % and width % of the frame. */
export interface CardPicture {
  bmp: ImageBitmap | null;
  x: number;
  y: number;
  w: number;
}

function drawPicture(ctx: Ctx, p: CardPicture, width: number, height: number, pop = 1) {
  if (!p.bmp || !p.bmp.width) return;
  const w = (width * p.w / 100) * pop;
  const h = w * (p.bmp.height / p.bmp.width);
  ctx.drawImage(p.bmp, (width * p.x) / 100 - w / 2, (height * p.y) / 100 - h / 2, w, h);
}

const INTRO_SEC = 1.6;
const OUTRO_SEC = 2.0;
const FADE_SEC = 0.3;
const DIP_SEC = 0.12;

function wrap(ctx: Ctx, text: string, maxW: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !line) line = next; else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}

function centeredText(ctx: Ctx, text: string, cx: number, cy: number, size: number, maxW: number, color: string, weight = 800, family = 'Inter') {
  ctx.font = `${isSingleWeightFont(family) ? 400 : weight} ${size}px ${fontStack(family)}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrap(ctx, text, maxW).slice(0, 5);
  const lh = size * 1.18;
  const top = cy - ((lines.length - 1) * lh) / 2;
  ctx.fillStyle = color;
  lines.forEach((l, i) => ctx.fillText(l, cx, top + i * lh));
  return lines.length * lh;
}

/** Ease 0→1 over `d` seconds starting at `t0`. */
const ramp = (t: number, t0: number, d: number) => Math.min(1, Math.max(0, (t - t0) / d));

export function drawClipExtras(ctx: Ctx, ex: ClipExtras, srcT: number, width: number, height: number): void {
  const rel = srcT - ex.clipStart;
  const left = ex.clipEnd - srcT;
  const u = Math.min(width, height) / 1080;
  ctx.save();

  // Template labels: plain text with a soft shadow, the whole clip.
  for (const l of ex.labels ?? []) {
    if (!l.text.trim()) continue;
    if ((l.start != null && rel < l.start) || (l.end != null && rel > l.end)) continue;
    const size = Math.max(6, Math.round(l.size * u));
    const family = l.font || 'Inter';
    ctx.font = `${l.bold === false ? 500 : isSingleWeightFont(family) ? 400 : 800} ${size}px ${fontStack(family)}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = Math.max(0.0001, l.opacity ?? 1);
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = Math.round(6 * u);
    ctx.shadowOffsetY = Math.round(2 * u);
    ctx.fillStyle = l.color || '#FFFFFF';
    ctx.fillText(l.text, width * ((l.x ?? 50) / 100), height * (l.y / 100));
  }
  ctx.shadowColor = 'transparent';
  ctx.globalAlpha = 1;

  // Texts on screen (each with its own time, place, size and look).
  for (const o of ex.overlays ?? []) {
    if (srcT < o.start || srcT > o.end || !o.text.trim()) continue;
    const k = Math.min(3, Math.max(0.3, o.scale ?? 1));
    const dx = (((o.x ?? 50) - 50) / 100) * width;
    const family = o.font || 'Inter';
    if (!isPlainLook(o.look)) {
      // Styled looks animate themselves over the text's own time.
      ctx.save();
      drawHook(ctx, { style: o.look, text: o.text, sec: Math.max(0.3, o.end - o.start), color: o.color, kicker: o.kicker, font: family, x: (o.x ?? 50) / 100, y: o.y / 100, scale: k }, srcT - o.start, width, height);
      ctx.restore();
      continue;
    }
    const a = Math.min(ramp(srcT, o.start, 0.15), Math.min(1, (o.end - srcT) / 0.15));
    ctx.globalAlpha = Math.max(0.0001, a);
    const size = Math.round((o.look === 'subtle' ? 44 : 62) * u);
    const cy = height * (o.y / 100);
    // Bigger text wraps sooner, so it stays inside the frame.
    const maxW = (width * 0.84) / k;
    ctx.save();
    ctx.translate(width / 2 + dx, cy); ctx.scale(k, k); ctx.translate(-width / 2, -cy);
    if (o.look === 'pill') {
      ctx.font = `${isSingleWeightFont(family) ? 400 : 800} ${size}px ${fontStack(family)}`;
      const lines = wrap(ctx, o.text, maxW - size).slice(0, 5);
      const lh = size * 1.18;
      const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.1);
      const h = lines.length * lh + size * 0.6;
      ctx.fillStyle = o.color || '#FFD43B';
      roundRect(ctx, width / 2 - w / 2, cy - h / 2, w, h, size * 0.35);
      ctx.fill();
      centeredText(ctx, o.text, width / 2, cy, size, maxW - size, '#14161B', 800, family);
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = Math.round(10 * u);
      ctx.shadowOffsetY = Math.round(3 * u);
      centeredText(ctx, o.text, width / 2, cy, size, maxW, o.color || '#FFFFFF', o.look === 'subtle' ? 600 : 800, family);
      ctx.shadowColor = 'transparent';
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // Opening hook over the first seconds.
  if (ex.hook) drawHook(ctx, ex.hook, rel, width, height);
  ctx.globalAlpha = 1;

  // Lower thirds: name tags and location cards.
  for (const lt of ex.lowerThirds ?? []) drawLowerThird(ctx, lt, srcT, width, height);
  ctx.globalAlpha = 1;

  // Intro card: the hook over a darkened opening.
  const introSec = ex.intro?.sec ?? INTRO_SEC;
  if ((ex.intro?.title || ex.intro?.image) && rel >= 0 && rel < introSec) {
    const a = 1 - ramp(rel, introSec - 0.3, 0.3);
    ctx.globalAlpha = a;
    ctx.fillStyle = `rgba(0,0,0,${ex.intro.dim ?? 0.62})`;
    ctx.fillRect(0, 0, width, height);
    const pop = 0.92 + 0.08 * ramp(rel, 0, 0.25);
    if (ex.intro.image) drawPicture(ctx, ex.intro.image, width, height, pop);
    else centeredText(ctx, ex.intro.title, width / 2, height * 0.45, Math.round(78 * u * pop), width * 0.82, ex.intro.color ?? '#FFFFFF', 900);
    ctx.globalAlpha = 1;
  }

  // End card: call to action over the closing seconds.
  const outroSec = ex.outro?.sec ?? OUTRO_SEC;
  if ((ex.outro?.text || ex.outro?.image) && left >= 0 && left < outroSec) {
    const a = ramp(outroSec - left, 0, 0.3);
    ctx.globalAlpha = a;
    ctx.fillStyle = `rgba(0,0,0,${ex.outro.dim ?? 0.66})`;
    ctx.fillRect(0, 0, width, height);
  }
  if (ex.outro?.image && left >= 0 && left < outroSec) {
    drawPicture(ctx, ex.outro.image, width, height);
    ctx.globalAlpha = 1;
  } else if (ex.outro?.text && left >= 0 && left < outroSec) {
    const h = centeredText(ctx, ex.outro.text, width / 2, height * 0.46, Math.round(70 * u), width * 0.8, ex.outro.color ?? '#FFFFFF', 900);
    if (ex.outro.handle) {
      centeredText(ctx, `@${ex.outro.handle.replace(/^@/, '')}`, width / 2, height * 0.46 + h / 2 + 50 * u, Math.round(46 * u), width * 0.8, ex.outro.accent ?? '#FFD43B', 700);
    }
    ctx.globalAlpha = 1;
  }

  // Fades and B-roll dips (drawn last: they dim everything).
  if (ex.fade) {
    let dim = 0;
    if (rel < FADE_SEC) dim = 1 - Math.max(0, rel) / FADE_SEC;
    if (left < FADE_SEC) dim = Math.max(dim, 1 - Math.max(0, left) / FADE_SEC);
    for (const b of ex.brolls ?? []) {
      for (const edge of [b.start, b.end]) {
        const d = Math.abs(srcT - edge);
        if (d < DIP_SEC) dim = Math.max(dim, (1 - d / DIP_SEC) * 0.85);
      }
    }
    if (dim > 0.001) {
      ctx.fillStyle = `rgba(0,0,0,${dim.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    }
  }
  ctx.restore();
}

/** True when there is anything to draw (lets renderers skip the pass). */
export function hasClipExtras(ex: ClipExtras | null | undefined): ex is ClipExtras {
  return !!ex && (!!ex.intro?.title || !!ex.intro?.image || !!ex.outro?.text || !!ex.outro?.image || !!ex.overlays?.length || !!ex.lowerThirds?.length || !!ex.hook?.text || !!ex.labels?.length || !!ex.fade);
}
