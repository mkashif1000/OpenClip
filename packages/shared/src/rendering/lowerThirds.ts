/**
 * Lower thirds: a name tag or location card that slides in near the bottom.
 * Drawn the same way in the preview and the export (via drawClipExtras).
 */
import { fontStack } from './fonts';
import { roundRect } from './geometry';

export type LowerThirdPreset = 'bar' | 'box' | 'underline' | 'pill' | 'pin' | 'split' | 'minimal' | 'news';

export interface LowerThirdItem {
  id: string;
  /** Main line: a name, a place. */
  name: string;
  /** Second line: a job title, a city, a handle. */
  sub?: string;
  /** Source seconds. */
  start: number;
  end: number;
  preset: LowerThirdPreset;
  /** Accent colour. */
  color?: string;
  /** Left-aligned (default) or centred. */
  align?: 'left' | 'center';
  /** Horizontal position of the card's centre, % of frame width (optional; overrides align when dragged). */
  x?: number;
  /** Vertical position of the card's centre, % of frame height (default 72). */
  y?: number;
  /** Size multiplier (default 1, range 0.4–2.5). */
  scale?: number;
}

export const LOWER_THIRD_PRESETS: Array<{ id: LowerThirdPreset; label: string; kind: 'name' | 'place' | 'both' }> = [
  { id: 'bar', label: 'Side bar', kind: 'name' },
  { id: 'box', label: 'Box', kind: 'name' },
  { id: 'underline', label: 'Underline', kind: 'name' },
  { id: 'pill', label: 'Pills', kind: 'both' },
  { id: 'split', label: 'Two-tone', kind: 'name' },
  { id: 'news', label: 'News strip', kind: 'name' },
  { id: 'pin', label: 'Location pin', kind: 'place' },
  { id: 'minimal', label: 'Minimal', kind: 'both' },
];

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const IN = 0.45, OUT = 0.3;
const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

/** Draw one lower third at source time `t` (nothing outside its range). */
export function drawLowerThird(ctx: Ctx, lt: LowerThirdItem, t: number, width: number, height: number): void {
  if (t < lt.start || t > lt.end || !lt.name.trim()) return;
  const pin = ease((t - lt.start) / IN);
  const pout = ease((lt.end - t) / OUT);
  const p = Math.min(pin, pout); // 0 → 1 → 0
  const u = Math.min(width, height) / 1080;
  const accent = lt.color || '#FFD43B';
  const nameSize = Math.round(54 * u), subSize = Math.round(34 * u);
  const center = lt.align === 'center' || lt.x != null;
  const cy = height * ((lt.y ?? 72) / 100);
  const margin = width * 0.07;
  ctx.save();
  const k = Math.min(2.5, Math.max(0.4, lt.scale ?? 1));
  const anchorX = lt.x != null ? width * (lt.x / 100) : center ? width / 2 : margin;
  if (lt.x != null && lt.preset !== 'news') {
    const dx = anchorX - width / 2;
    ctx.translate(dx, 0);
  }
  if (k !== 1) {
    const sx = lt.x != null ? width / 2 : anchorX;
    ctx.translate(sx, cy);
    ctx.scale(k, k);
    ctx.translate(-sx, -cy);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${nameSize}px ${fontStack('Inter')}`;
  const nameW = ctx.measureText(lt.name).width;
  ctx.font = `600 ${subSize}px ${fontStack('Inter')}`;
  const subW = lt.sub ? ctx.measureText(lt.sub).width : 0;
  const padX = 28 * u, padY = 16 * u;
  const contentW = Math.min(width - margin * 2, Math.max(nameW, subW));
  const blockW = contentW + padX * 2;
  const x0 = center ? width / 2 - blockW / 2 : margin;
  const textX = (w: number) => (center ? width / 2 - w / 2 : x0 + padX);
  const line = (text: string, size: number, weight: number, color: string, x: number, y: number, maxW: number) => {
    ctx.font = `${weight} ${size}px ${fontStack('Inter')}`;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y, maxW);
  };
  const nameH = nameSize * 1.25, subH = lt.sub ? subSize * 1.3 : 0;
  const totalH = nameH + subH + padY * 2;
  const top = cy - totalH / 2;
  const shadow = () => { ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 14 * u; ctx.shadowOffsetY = 4 * u; };
  const noShadow = () => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };
  // Reveal clip: grows from the left (or the middle when centred).
  const reveal = (frac: number) => {
    ctx.beginPath();
    if (center) ctx.rect(width / 2 - (blockW / 2 + 20 * u) * frac, top - 20 * u, (blockW + 40 * u) * frac, totalH + 40 * u);
    else ctx.rect(x0 - 20 * u, top - 20 * u, (blockW + 40 * u) * frac, totalH + 40 * u);
    ctx.clip();
  };

  switch (lt.preset) {
    case 'bar': {
      ctx.globalAlpha = Math.max(0.001, p);
      const barW = 10 * u;
      ctx.fillStyle = accent;
      ctx.fillRect(x0, top + totalH * (1 - p) / 2, barW, totalH * p);
      ctx.save(); reveal(p);
      shadow();
      ctx.fillStyle = 'rgba(255,255,255,0.96)';
      ctx.fillRect(x0 + barW, top, blockW, nameH + padY * 2 - (lt.sub ? padY : 0));
      noShadow();
      line(lt.name, nameSize, 800, '#111318', x0 + barW + padX, top + padY + nameH / 2 - (lt.sub ? padY / 2 : 0), contentW);
      if (lt.sub) {
        ctx.fillStyle = 'rgba(17,19,24,0.88)';
        ctx.fillRect(x0 + barW, top + nameH + padY, blockW * 0.85, subH + padY);
        line(lt.sub, subSize, 600, '#FFFFFF', x0 + barW + padX, top + nameH + padY + (subH + padY) / 2, contentW);
      }
      ctx.restore();
      break;
    }
    case 'box': {
      ctx.globalAlpha = Math.max(0.001, p);
      const dy = (1 - p) * 30 * u;
      shadow();
      ctx.fillStyle = 'rgba(16,18,24,0.88)';
      roundRect(ctx, x0, top + dy, blockW, totalH, 18 * u); ctx.fill();
      noShadow();
      line(lt.name, nameSize, 800, '#FFFFFF', textX(nameW), top + dy + padY + nameH / 2, contentW);
      if (lt.sub) line(lt.sub, subSize, 600, accent, textX(subW), top + dy + padY + nameH + subH / 2, contentW);
      break;
    }
    case 'underline': {
      ctx.globalAlpha = Math.max(0.001, Math.min(1, p * 1.5));
      ctx.save(); shadow();
      line(lt.name, nameSize, 900, '#FFFFFF', textX(nameW), top + padY + nameH / 2, contentW);
      if (lt.sub) line(lt.sub, subSize, 600, 'rgba(255,255,255,0.9)', textX(subW), top + padY + nameH + subH / 2 + 10 * u, contentW);
      ctx.restore();
      ctx.fillStyle = accent;
      const ulW = Math.min(contentW, nameW) * p;
      ctx.fillRect(center ? width / 2 - ulW / 2 : x0 + padX, top + padY + nameH + 2 * u, ulW, 7 * u);
      break;
    }
    case 'pill': {
      ctx.globalAlpha = Math.max(0.001, p);
      const s = 0.85 + 0.15 * p;
      const h1 = nameSize * 1.5, w1 = Math.min(width - margin * 2, nameW + nameSize * 1.1);
      const x1 = center ? width / 2 - w1 * s / 2 : x0;
      shadow();
      ctx.fillStyle = accent;
      roundRect(ctx, x1, cy - h1 * s / 2 - (lt.sub ? subSize * 0.8 : 0), w1 * s, h1 * s, (h1 * s) / 2); ctx.fill();
      noShadow();
      ctx.save(); ctx.translate(x1 + (w1 * s) / 2, cy - (lt.sub ? subSize * 0.8 : 0)); ctx.scale(s, s);
      ctx.textAlign = 'center';
      line(lt.name, nameSize, 800, '#111318', 0, 0, w1 - nameSize * 0.6);
      ctx.restore();
      if (lt.sub) {
        const h2 = subSize * 1.5, w2 = Math.min(width - margin * 2, subW + subSize * 1.1);
        const x2 = center ? width / 2 - w2 / 2 : x0 + 14 * u;
        const y2 = cy + nameSize * 0.55;
        ctx.globalAlpha = Math.max(0.001, Math.min(1, Math.max(0, (p - 0.3) / 0.7)));
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        roundRect(ctx, x2, y2, w2, h2, h2 / 2); ctx.fill();
        ctx.textAlign = 'center';
        line(lt.sub, subSize, 700, '#111318', x2 + w2 / 2, y2 + h2 / 2, w2 - subSize * 0.6);
      }
      break;
    }
    case 'split': {
      ctx.save(); reveal(p);
      const h1 = nameH + padY;
      shadow();
      ctx.fillStyle = accent;
      ctx.fillRect(x0, top, Math.max(nameW, subW * 0.6) + padX * 2, h1);
      noShadow();
      line(lt.name, nameSize, 900, '#111318', x0 + padX, top + h1 / 2, contentW);
      if (lt.sub) {
        ctx.fillStyle = 'rgba(16,18,24,0.92)';
        ctx.fillRect(x0, top + h1, subW + padX * 2, subH + padY);
        line(lt.sub, subSize, 600, '#FFFFFF', x0 + padX, top + h1 + (subH + padY) / 2, contentW);
      }
      ctx.restore();
      break;
    }
    case 'news': {
      const stripH = Math.max(nameH, subH) + padY * 2;
      const sy = cy - stripH / 2;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, sy - 10 * u, width * p, stripH + 20 * u); ctx.clip();
      ctx.fillStyle = 'rgba(14,16,22,0.9)';
      ctx.fillRect(0, sy, width, stripH);
      const tagW = nameW + padX * 2;
      ctx.fillStyle = accent;
      ctx.fillRect(0, sy, tagW + margin * 0.5, stripH);
      line(lt.name, nameSize, 900, '#111318', margin * 0.5 + padX, sy + stripH / 2, width * 0.5);
      if (lt.sub) line(lt.sub, subSize, 600, '#FFFFFF', tagW + margin * 0.5 + padX, sy + stripH / 2, width - tagW - margin);
      ctx.restore();
      break;
    }
    case 'pin': {
      ctx.globalAlpha = Math.max(0.001, p);
      const r = nameSize * 0.42;
      const bounce = (1 - p) * -40 * u;
      const px = center ? width / 2 - (nameW + r * 3) / 2 + r : x0 + r;
      const py = cy - (lt.sub ? subSize * 0.6 : 0) + bounce;
      ctx.save(); shadow();
      ctx.fillStyle = accent;
      ctx.beginPath(); ctx.arc(px, py - r * 0.3, r, Math.PI, 0); ctx.lineTo(px, py + r * 1.2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111318';
      ctx.beginPath(); ctx.arc(px, py - r * 0.3, r * 0.38, 0, Math.PI * 2); ctx.fill();
      line(lt.name, nameSize, 800, '#FFFFFF', px + r * 1.8, cy - (lt.sub ? subSize * 0.6 : 0), contentW);
      if (lt.sub) line(lt.sub, subSize, 600, 'rgba(255,255,255,0.88)', px + r * 1.8, cy + nameSize * 0.6, contentW);
      ctx.restore();
      break;
    }
    case 'minimal':
    default: {
      ctx.globalAlpha = Math.max(0.001, p);
      const dy = (1 - p) * 24 * u;
      ctx.save(); shadow(); ctx.shadowColor = 'rgba(0,0,0,0.7)';
      line(lt.name, nameSize, 800, '#FFFFFF', textX(nameW), cy - (lt.sub ? subSize * 0.55 : 0) + dy, contentW);
      if (lt.sub) line(lt.sub, subSize, 500, accent, textX(subW), cy + nameSize * 0.55 + dy, contentW);
      ctx.restore();
    }
  }
  ctx.restore();
}
