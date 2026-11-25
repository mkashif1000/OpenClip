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

import { fontStack } from './fonts';
import { roundRect } from './geometry';

export interface TextOverlayItem {
  id: string;
  text: string;
  /** Source seconds. */
  start: number;
  end: number;
  /** Vertical center, % of frame height. */
  y: number;
  look: 'bold' | 'pill' | 'subtle';
}

export interface ClipExtras {
  clipStart: number;
  clipEnd: number;
  intro?: { title: string } | null;
  outro?: { text: string; handle?: string } | null;
  overlays?: TextOverlayItem[];
  fade?: boolean;
  /** B-roll spans (source seconds) for the dip-to-black transition. */
  brolls?: Array<{ start: number; end: number }>;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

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

function centeredText(ctx: Ctx, text: string, cx: number, cy: number, size: number, maxW: number, color: string, weight = 800) {
  ctx.font = `${weight} ${size}px ${fontStack('Inter')}`;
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

  // Text overlays.
  for (const o of ex.overlays ?? []) {
    if (srcT < o.start || srcT > o.end || !o.text.trim()) continue;
    const a = Math.min(ramp(srcT, o.start, 0.15), Math.min(1, (o.end - srcT) / 0.15));
    ctx.globalAlpha = Math.max(0.0001, a);
    const size = Math.round((o.look === 'subtle' ? 44 : 62) * u);
    const cy = height * (o.y / 100);
    const maxW = width * 0.84;
    if (o.look === 'pill') {
      ctx.font = `800 ${size}px ${fontStack('Inter')}`;
      const lines = wrap(ctx, o.text, maxW - size).slice(0, 5);
      const lh = size * 1.18;
      const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.1);
      const h = lines.length * lh + size * 0.6;
      ctx.fillStyle = '#FFD43B';
      roundRect(ctx, width / 2 - w / 2, cy - h / 2, w, h, size * 0.35);
      ctx.fill();
      centeredText(ctx, o.text, width / 2, cy, size, maxW - size, '#14161B');
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = Math.round(10 * u);
      ctx.shadowOffsetY = Math.round(3 * u);
      centeredText(ctx, o.text, width / 2, cy, size, maxW, '#FFFFFF', o.look === 'subtle' ? 600 : 800);
      ctx.shadowColor = 'transparent';
    }
  }
  ctx.globalAlpha = 1;

  // Intro card: the hook over a darkened opening.
  if (ex.intro?.title && rel >= 0 && rel < INTRO_SEC) {
    const a = 1 - ramp(rel, INTRO_SEC - 0.3, 0.3);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,0,0,0.62)';
    ctx.fillRect(0, 0, width, height);
    const pop = 0.92 + 0.08 * ramp(rel, 0, 0.25);
    centeredText(ctx, ex.intro.title, width / 2, height * 0.45, Math.round(78 * u * pop), width * 0.82, '#FFFFFF', 900);
    ctx.globalAlpha = 1;
  }

  // End card: call to action over the closing seconds.
  if (ex.outro?.text && left >= 0 && left < OUTRO_SEC) {
    const a = ramp(OUTRO_SEC - left, 0, 0.3);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,0,0,0.66)';
    ctx.fillRect(0, 0, width, height);
    const h = centeredText(ctx, ex.outro.text, width / 2, height * 0.46, Math.round(70 * u), width * 0.8, '#FFFFFF', 900);
    if (ex.outro.handle) {
      centeredText(ctx, `@${ex.outro.handle.replace(/^@/, '')}`, width / 2, height * 0.46 + h / 2 + 50 * u, Math.round(46 * u), width * 0.8, '#FFD43B', 700);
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
  return !!ex && (!!ex.intro?.title || !!ex.outro?.text || !!ex.overlays?.length || !!ex.fade);
}
