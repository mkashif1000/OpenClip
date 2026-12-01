/**
 * Opening hooks: a line of text over the first seconds that makes people stay.
 * One per clip, picked from a small library of styles. Drawn the same way in
 * the preview and the export (via drawClipExtras).
 */
import { fontStack } from './fonts';
import { roundRect } from './geometry';

export type HookStyle = 'highlight' | 'big' | 'bubble' | 'stamp' | 'typewriter' | 'kicker';

export interface ClipHook {
  style: HookStyle;
  text: string;
  /** How long it stays, seconds from the clip start (default 2.5). */
  sec?: number;
  /** Accent colour. */
  color?: string;
  /** Small line above the text, for the kicker style ("WATCH THIS"). */
  kicker?: string;
  /** Font family (default Inter). */
  font?: string;
  /** Horizontal centre, fraction of frame width (0–1, default 0.5). */
  x?: number;
  /** Where its middle sits, from the top (0–1). Default: the style's own spot. */
  y?: number;
  /** Size, 1 = normal. */
  scale?: number;
}

/** Where each hook style sits by default (its middle, fraction of the frame height). */
export function hookDefaultY(style: HookStyle): number {
  return style === 'big' ? 0.42 : style === 'stamp' ? 0.33 : 0.3;
}

export const HOOK_STYLES: Array<{ id: HookStyle; label: string }> = [
  { id: 'highlight', label: 'Highlight' },
  { id: 'big', label: 'Big & dim' },
  { id: 'bubble', label: 'Speech bubble' },
  { id: 'stamp', label: 'Stamp' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'kicker', label: 'Kicker' },
];

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeBack = (t: number) => { const c = 1.7; const x = clamp01(t) - 1; return 1 + (c + 1) * x * x * x + c * x * x; };

function wrap(ctx: Ctx, text: string, maxW: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !line) line = next; else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

/** Draw the clip's hook at `rel` seconds into the clip. */
export function drawHook(ctx: Ctx, hook: ClipHook, rel: number, width: number, height: number): void {
  const sec = hook.sec ?? 2.5;
  const text = hook.text.trim();
  if (!text || rel < 0 || rel > sec) return;
  const u = Math.min(width, height) / 1080;
  const accent = hook.color || '#FFD43B';
  const pin = clamp01(rel / 0.35), pout = clamp01((sec - rel) / 0.3);
  const vis = Math.min(easeOut(pin), easeOut(pout));
  const cx = width / 2;
  const maxW = width * 0.82;
  ctx.save();
  // Full-frame dim for 'big' must be drawn before moving/scaling the text so
  // dragging or resizing the text never leaves un-dimmed bars on the frame.
  if (hook.style === 'big') {
    ctx.save();
    ctx.globalAlpha = vis;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
  // Your position and size, applied around the style's own spot (same in preview and export).
  const baseY = hookDefaultY(hook.style) * height;
  const k = Math.min(2.5, Math.max(0.4, hook.scale ?? 1));
  const dx = ((hook.x ?? 0.5) - 0.5) * width;
  const dy = ((hook.y ?? hookDefaultY(hook.style)) * height) - baseY;
  if (dx || dy || k !== 1) { ctx.translate(cx + dx, baseY + dy); ctx.scale(k, k); ctx.translate(-cx, -baseY); }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const family = hook.font || 'Inter';
  const font = (size: number, weight = 900) => { ctx.font = `${weight} ${size}px ${fontStack(family)}`; };
  const shadow = (b = 12) => { ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = b * u; ctx.shadowOffsetY = 4 * u; };
  const noShadow = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };

  switch (hook.style) {
    case 'big': {
      ctx.globalAlpha = vis;
      const size = Math.round(96 * u * (0.9 + 0.1 * easeOut(pin)));
      font(size);
      const lines = wrap(ctx, text.toUpperCase(), maxW);
      const lh = size * 1.08;
      const top = height * 0.42 - ((lines.length - 1) * lh) / 2;
      lines.forEach((l, i) => {
        ctx.fillStyle = i === lines.length - 1 ? accent : '#FFFFFF';
        ctx.fillText(l, cx, top + i * lh);
      });
      break;
    }
    case 'bubble': {
      const s = easeBack(pin) * easeOut(pout);
      if (s <= 0.01) break;
      const size = Math.round(58 * u);
      font(size, 800);
      const lines = wrap(ctx, text, maxW - size);
      const lh = size * 1.2;
      const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.4);
      const h = lines.length * lh + size * 0.9;
      const cy = height * 0.3;
      ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
      shadow();
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, cx - w / 2, cy - h / 2, w, h, size * 0.6); ctx.fill();
      ctx.beginPath(); // tail
      ctx.moveTo(cx - w * 0.18, cy + h / 2 - 2 * u); ctx.lineTo(cx - w * 0.3, cy + h / 2 + size * 0.7); ctx.lineTo(cx - w * 0.04, cy + h / 2 - 2 * u); ctx.closePath(); ctx.fill();
      noShadow();
      ctx.fillStyle = '#111318';
      lines.forEach((l, i) => ctx.fillText(l, cx, cy - ((lines.length - 1) * lh) / 2 + i * lh));
      break;
    }
    case 'stamp': {
      const s = 1.6 - 0.6 * easeOut(pin);
      ctx.globalAlpha = Math.min(1, pin * 2) * easeOut(pout);
      const size = Math.round(84 * u);
      font(size);
      const lines = wrap(ctx, text.toUpperCase(), maxW * 0.85);
      const lh = size * 1.05;
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + size;
      const h = lines.length * lh + size * 0.5;
      const cy = height * 0.33;
      ctx.translate(cx, cy); ctx.rotate(-0.09); ctx.scale(s, s);
      ctx.lineWidth = 9 * u;
      ctx.strokeStyle = accent;
      roundRect(ctx, -w / 2, -h / 2, w, h, 14 * u); ctx.stroke();
      ctx.fillStyle = accent;
      lines.forEach((l, i) => ctx.fillText(l, 0, -((lines.length - 1) * lh) / 2 + i * lh));
      break;
    }
    case 'typewriter': {
      ctx.globalAlpha = easeOut(pout);
      const size = Math.round(56 * u);
      font(size, 800);
      const typed = text.slice(0, Math.ceil(text.length * clamp01(rel / Math.min(1.4, sec * 0.6))));
      const lines = wrap(ctx, text, maxW - size); // layout from the full text, so lines don't jump
      const lh = size * 1.22;
      const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.2);
      const h = lines.length * lh + size * 0.7;
      const cy = height * 0.3;
      ctx.fillStyle = 'rgba(12,13,16,0.9)';
      roundRect(ctx, cx - w / 2, cy - h / 2, w, h, 12 * u); ctx.fill();
      ctx.textAlign = 'left';
      let left = typed.length;
      lines.forEach((l, i) => {
        const shown = l.slice(0, Math.max(0, left));
        left -= l.length + 1;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(shown, cx - w / 2 + size * 0.6, cy - ((lines.length - 1) * lh) / 2 + i * lh);
        if (left < 0 && left > -l.length - 2 && Math.floor(rel * 3) % 2 === 0) {
          ctx.fillStyle = accent;
          ctx.fillRect(cx - w / 2 + size * 0.6 + ctx.measureText(shown).width + 4 * u, cy - ((lines.length - 1) * lh) / 2 + i * lh - size * 0.45, 5 * u, size * 0.9);
        }
      });
      break;
    }
    case 'kicker': {
      ctx.globalAlpha = vis;
      const k = (hook.kicker || 'Watch this').toUpperCase();
      const ks = Math.round(34 * u), size = Math.round(78 * u);
      font(ks, 800);
      const kw = ctx.measureText(k).width + ks * 1.2;
      const cy = height * 0.3;
      const dy = (1 - easeOut(pin)) * 30 * u;
      ctx.fillStyle = accent;
      roundRect(ctx, cx - kw / 2, cy - size * 1.15 - ks * 0.75 + dy, kw, ks * 1.5, ks * 0.3); ctx.fill();
      ctx.fillStyle = '#111318';
      ctx.fillText(k, cx, cy - size * 1.15 + dy);
      shadow(16);
      font(size);
      const lines = wrap(ctx, text, maxW);
      const lh = size * 1.1;
      ctx.fillStyle = '#FFFFFF';
      lines.forEach((l, i) => ctx.fillText(l, cx, cy + i * lh - dy));
      break;
    }
    case 'highlight':
    default: {
      const s = 0.9 + 0.1 * easeBack(pin);
      ctx.globalAlpha = vis;
      const size = Math.round(64 * u);
      font(size, 800);
      const lines = wrap(ctx, text, maxW - size);
      const lh = size * 1.18;
      const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width)) + size * 1.1);
      const h = lines.length * lh + size * 0.6;
      const cy = height * 0.3;
      ctx.translate(cx, cy); ctx.scale(s, s); ctx.translate(-cx, -cy);
      ctx.fillStyle = accent;
      roundRect(ctx, cx - w / 2, cy - h / 2, w, h, size * 0.35); ctx.fill();
      ctx.fillStyle = '#14161B';
      lines.forEach((l, i) => ctx.fillText(l, cx, cy - ((lines.length - 1) * lh) / 2 + i * lh));
    }
  }
  ctx.restore();
}
