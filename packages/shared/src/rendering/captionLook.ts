import { recordDrawn } from './drawnBounds';
/**
 * Caption "looks": the animated, short-burst caption styles people know from
 * CapCut and TikTok. Selected with `preset: 'look'`; the classic presets in
 * overlays.ts are untouched so saved templates keep rendering the same.
 *
 * A look is data, not code: a handful of primitives combined per style.
 *
 *  - Pages: show N words at a time (1–5), or the whole line (0). Pages break
 *    early after punctuation so phrases stay together.
 *  - Reveal: the whole page at once, or each word as it is spoken.
 *  - Entrance: pop, bounce, rise, fade, zoom, drop, blur (per word, staggered).
 *  - Active word: colour, box, underline, karaoke fill, glow, or none, plus an
 *    optional scale.
 *  - Text: solid or gradient fill, one or two outlines, hard or soft shadow,
 *    neon glow, per-word sticker backgrounds, a page tilt.
 *
 * Everything is a pure function of time, so the preview and the export draw
 * identical frames. Pixel sizes arrive already scaled to the frame (scale.ts).
 */

import { fontStack, isSingleWeightFont } from './fonts';
import { roundRect } from './geometry';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type CaptionEntrance = 'none' | 'pop' | 'bounce' | 'rise' | 'fade' | 'zoom' | 'drop' | 'blur' | 'blurpop';
export type CaptionActive = 'none' | 'color' | 'box' | 'underline' | 'fill' | 'glow';

export interface CaptionLookStyle {
  fontName: string;
  fontSize: number;
  bold: boolean;
  italic?: boolean;
  textCase?: 'upper' | 'lower' | 'original';
  letterSpacing?: number;
  lineHeight?: number;
  positionX?: number;
  marginV: number;
  visualCenterY?: number;
  maxWidthPct?: number;
  rotation?: number;
  primaryColor: string;
  highlightColor: string;
  activeTextColor?: string;
  outlineColor: string;
  outlineWidth: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowX?: number;
  shadowY?: number;
  bgColor?: string;
  bgOpacity?: number;
  bgPadding?: number;
  bgRadius?: number;
  keywordColor?: string;
  // Look primitives.
  wordsPerPage?: number;
  reveal?: 'page' | 'word';
  entrance?: CaptionEntrance;
  activeStyle?: CaptionActive;
  activeScale?: number;
  glowColor?: string;
  glowBlur?: number;
  gradientTo?: string;
  outline2Color?: string;
  outline2Width?: number;
  upcomingOpacity?: number;
  wordBg?: boolean;
  spokenColor?: string;
  tilt?: number;
}

export interface WordSlot { start: number; end: number }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
const backOut = (p: number) => { const c = 1.7; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };
const bounceOut = (p: number) => {
  const n = 7.5625, d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
};

function rgba(hex: string, a: number): string {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16) || 0, g = parseInt(c.slice(2, 4), 16) || 0, b = parseInt(c.slice(4, 6), 16) || 0;
  return `rgba(${r},${g},${b},${a})`;
}

/** Split a line's words into pages of at most `n`, breaking early after punctuation. */
export function captionPages(words: string[], n: number): Array<[number, number]> {
  if (!n || n <= 0 || n >= words.length) return [[0, words.length]];
  const pages: Array<[number, number]> = [];
  let start = 0;
  while (start < words.length) {
    let end = start;
    while (end < words.length && end - start < n) {
      end++;
      if (/[.,!?;:…]$/.test(words[end - 1]) && end - start >= Math.ceil(n / 2)) break;
    }
    // Don't leave a single orphan word on the last page when it can join.
    if (words.length - end === 1 && end - start < n + 1 && n > 1) end++;
    pages.push([start, end]);
    start = end;
  }
  return pages;
}

/** Entrance transform for a word `t` seconds after it starts appearing. */
function entranceFx(kind: CaptionEntrance | undefined, t: number, size: number) {
  const D = kind === 'bounce' ? 0.38 : kind === 'drop' ? 0.3 : kind === 'blurpop' ? 0.13 : 0.22;
  const p = clamp01(t / D);
  const fx = { alpha: 1, scale: 1, dy: 0, rot: 0, blur: 0 };
  switch (kind ?? 'none') {
    case 'pop': fx.scale = 0.45 + 0.55 * backOut(p); fx.alpha = clamp01(p * 3); break;
    case 'bounce': fx.dy = -(1 - bounceOut(p)) * size * 0.7; fx.alpha = clamp01(p * 4); break;
    case 'rise': fx.dy = (1 - easeOut(p)) * size * 0.55; fx.alpha = easeOut(p); break;
    case 'fade': fx.alpha = easeOut(p); break;
    case 'zoom': fx.scale = 1.7 - 0.7 * easeOut(p); fx.alpha = easeOut(p); break;
    case 'drop': fx.dy = -(1 - backOut(p)) * size * 0.9; fx.rot = (1 - easeOut(p)) * -8; fx.alpha = clamp01(p * 3); break;
    case 'blur': fx.blur = (1 - easeOut(p)) * size * 0.25; fx.alpha = easeOut(p); break;
    // The whole phrase snaps in: a quick scale settle with motion blur (no stagger).
    case 'blurpop': fx.blur = (1 - easeOut(p)) * size * 0.18; fx.scale = 1.14 - 0.14 * easeOut(p); fx.alpha = clamp01(p * 2.2); break;
  }
  return fx;
}

export interface LookDrawInput {
  /** Words as displayed (case/censor already applied by the caller is NOT assumed; raw words). */
  words: string[];
  /** Same words for keyword matching (normalized by caller's test). */
  isKeyword?: (i: number) => boolean;
  slots: WordSlot[];
  relTime: number;
  entryEnd: number;
  style: CaptionLookStyle;
  width: number;
  height: number;
  /** Called with (centerX, topBaselineY, wordRange) so emoji can sit above the page. */
  afterDraw?: (cx: number, topY: number, range: [number, number]) => void;
}

export function drawLookCaption(ctx: Ctx, input: LookDrawInput): void {
  const { slots, relTime, style: s, width, height } = input;
  const words = input.words.map((w) => (s.textCase === 'original' ? w : s.textCase === 'lower' ? w.toLowerCase() : w.toUpperCase()));
  if (!words.length) return;

  // Which page is on screen.
  const pages = captionPages(input.words, s.wordsPerPage ?? 0);
  let pi = 0;
  for (let i = 0; i < pages.length; i++) if (relTime >= slots[pages[i][0]].start - 0.02) pi = i;
  const [a, b] = pages[pi];
  const pageStart = slots[a].start;
  let activeIdx = -1;
  for (let i = a; i < b; i++) if (relTime >= slots[i].start && relTime < slots[i].end) activeIdx = i;
  if (activeIdx < 0 && relTime >= slots[b - 1].start) activeIdx = b - 1;

  const weight = s.bold && !isSingleWeightFont(s.fontName) ? '800' : isSingleWeightFont(s.fontName) ? '400' : '500';
  const font = `${s.italic ? 'italic ' : ''}${weight} ${s.fontSize}px ${fontStack(s.fontName)}`;
  ctx.save();
  ctx.font = font;
  const lsCtx = ctx as unknown as { letterSpacing?: string };
  if (s.letterSpacing && 'letterSpacing' in ctx) lsCtx.letterSpacing = `${s.letterSpacing}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Layout this page into lines.
  const space = ctx.measureText(' ').width + (s.letterSpacing ?? 0);
  const maxW = width * ((s.maxWidthPct ?? 80) / 100);
  type Item = { i: number; text: string; w: number; x: number };
  const lines: Array<{ items: Item[]; width: number }> = [];
  let cur: Item[] = [];
  let curW = 0;
  // Outlines spill past the glyphs, so they get room too.
  const strokeRoom = Math.max(0, s.outlineWidth) + (s.outline2Color ? s.outline2Width ?? 0 : 0);
  const gap = (s.wordBg ? space + s.fontSize * 0.28 : space) + strokeRoom;
  const scaleOf = (i: number) => (i === activeIdx && (s.activeScale ?? 1) !== 1
    ? 1 + ((s.activeScale ?? 1) - 1) * easeOut(clamp01((relTime - slots[i].start) / 0.09))
    : 1);
  // Wrap on the normal word sizes (so lines don't jump as words grow), then
  // give the active word its enlarged width inside its line.
  for (let i = a; i < b; i++) {
    const w = ctx.measureText(words[i]).width;
    const add = cur.length ? gap + w : w;
    if (cur.length && curW + add > maxW) { lines.push({ items: cur, width: curW }); cur = []; curW = 0; }
    cur.push({ i, text: words[i], w, x: 0 });
    curW += cur.length > 1 ? gap + w : w;
  }
  if (cur.length) lines.push({ items: cur, width: curW });
  for (const line of lines) {
    for (const it of line.items) it.w *= scaleOf(it.i);
    line.width = line.items.reduce((sum, it, k) => sum + it.w + (k ? gap : 0), 0);
  }

  const lh = s.fontSize * (s.lineHeight ?? 1.18) + (s.wordBg ? s.fontSize * 0.25 : 0);
  const cx = width * ((s.positionX ?? 50) / 100);
  let bottom = height - s.marginV;
  if (typeof s.visualCenterY === 'number' && Number.isFinite(s.visualCenterY)) {
    bottom = s.visualCenterY + (lines.length - 1) * lh / 2 + s.fontSize * 0.35;
  }
  const blockCenterY = bottom - (lines.length - 1) * lh / 2 - s.fontSize * 0.35;
  {
    const maxW = Math.max(0, ...lines.map((l) => l.width));
    const top = bottom - (lines.length - 1) * lh - s.fontSize * 1.0;
    recordDrawn(ctx.canvas, 'captions', { x: (cx - maxW / 2) / width, y: top / height, w: maxW / width, h: (bottom + s.fontSize * 0.3 - top) / height });
  }

  // Whole-page rotation (fixed) and tilt (alternates per page).
  const tilt = (s.tilt ?? 0) * (pi % 2 ? -1 : 1) + (s.rotation ?? 0);
  if (tilt) {
    ctx.translate(cx, blockCenterY);
    ctx.rotate(tilt * Math.PI / 180);
    ctx.translate(-cx, -blockCenterY);
  }

  // Page background bars (one per line), unless words get their own stickers.
  const bgA = s.bgOpacity ?? 0;
  if (bgA > 0 && !s.wordBg) {
    const pad = s.bgPadding ?? s.fontSize * 0.3;
    const pageAlpha = s.reveal === 'word' ? 1 : entranceFx(s.entrance === 'none' ? 'none' : 'fade', relTime - pageStart, s.fontSize).alpha;
    ctx.fillStyle = rgba(s.bgColor ?? '#000000', bgA * pageAlpha);
    lines.forEach((line, li) => {
      const base = bottom - (lines.length - 1 - li) * lh;
      // In word-reveal mode the bar grows with the words shown.
      let wShown = line.width;
      if (s.reveal === 'word') {
        const shown = line.items.filter((it) => relTime >= slots[it.i].start - 0.02);
        if (!shown.length) return;
        wShown = shown.reduce((sum, it, k) => sum + it.w + (k ? gap : 0), 0);
      }
      const x0 = cx - line.width / 2;
      roundRect(ctx, x0 - pad, base - s.fontSize * 0.98 - pad * 0.5, wShown + pad * 2, s.fontSize * 1.22 + pad, s.bgRadius ?? s.fontSize * 0.22);
      ctx.fill();
    });
  }

  let topBaseline = Infinity;
  lines.forEach((line, li) => {
    const base = bottom - (lines.length - 1 - li) * lh;
    topBaseline = Math.min(topBaseline, base);
    let x = cx - line.width / 2;
    for (const it of line.items) { it.x = x; x += it.w + gap; }
    // Draw from the unscaled box centred in the laid-out slot.
    for (const it of line.items) { const k = scaleOf(it.i); if (k !== 1) { const bw = it.w / k; it.x += (it.w - bw) / 2; it.w = bw; } }

    for (const it of line.items) {
      const slot = slots[it.i];
      const isActive = it.i === activeIdx;
      const spoken = relTime >= slot.end && !isActive;
      if (s.reveal === 'word' && relTime < slot.start - 0.02) continue;

      const appearAt = s.reveal === 'word' ? slot.start : pageStart + (s.entrance === 'blurpop' ? 0 : (it.i - a) * 0.045);
      const fx = entranceFx(s.entrance, relTime - appearAt, s.fontSize);
      let alpha = fx.alpha;
      if (s.reveal !== 'word' && s.upcomingOpacity != null && relTime < slot.start) alpha *= s.upcomingOpacity;
      if (alpha <= 0.002) continue;

      const k = scaleOf(it.i);
      const wcx = it.x + it.w / 2;
      const wcy = base - s.fontSize * 0.35;
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(wcx, wcy + fx.dy);
      if (fx.rot) ctx.rotate(fx.rot * Math.PI / 180);
      ctx.scale(fx.scale * k, fx.scale * k);
      ctx.translate(-wcx, -wcy);
      if (fx.blur > 0.3 && 'filter' in ctx) ctx.filter = `blur(${fx.blur.toFixed(1)}px)`;

      const act = s.activeStyle ?? 'color';
      // Sticker per word.
      if (s.wordBg && bgA > 0) {
        const pad = s.bgPadding ?? s.fontSize * 0.22;
        ctx.fillStyle = rgba(isActive && act === 'box' ? s.highlightColor : (s.bgColor ?? '#000000'), isActive && act === 'box' ? 1 : bgA);
        roundRect(ctx, it.x - pad, base - s.fontSize * 0.95 - pad * 0.45, it.w + pad * 2, s.fontSize * 1.18 + pad * 0.9, s.bgRadius ?? s.fontSize * 0.2);
        ctx.fill();
      } else if (isActive && act === 'box') {
        const pad = s.fontSize * 0.16;
        ctx.fillStyle = s.highlightColor;
        roundRect(ctx, it.x - pad, base - s.fontSize * 0.95, it.w + pad * 2, s.fontSize * 1.2, s.fontSize * 0.18);
        ctx.fill();
      }

      // Fill colour for this word.
      let fill = s.primaryColor;
      if (spoken && s.spokenColor) fill = s.spokenColor;
      if (input.isKeyword?.(it.i) && !isActive && s.keywordColor) fill = s.keywordColor;
      if (isActive) {
        if (act === 'color' || act === 'glow') fill = s.highlightColor;
        if (act === 'box') fill = s.activeTextColor ?? '#FFFFFF';
      }

      const boxed = isActive && act === 'box';
      const hasShadow = !!s.shadowColor && ((s.shadowBlur ?? 0) > 0 || (s.shadowX ?? 0) !== 0 || (s.shadowY ?? 0) !== 0);
      const setShadow = (on: boolean) => {
        ctx.shadowColor = on ? s.shadowColor! : 'transparent';
        ctx.shadowBlur = on ? s.shadowBlur ?? 0 : 0;
        ctx.shadowOffsetX = on ? s.shadowX ?? 0 : 0;
        ctx.shadowOffsetY = on ? s.shadowY ?? 0 : 0;
      };
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      let shadowUsed = false;

      // Neon glow (all words, or just the active one).
      const glowColor = act === 'glow' && isActive ? s.highlightColor : s.glowColor;
      if (glowColor && (s.glowBlur ?? 0) > 0 && !boxed) {
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = s.glowBlur!;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = glowColor;
        ctx.fillText(it.text, it.x, base);
        ctx.fillText(it.text, it.x, base);
      }
      // Outer outline, then inner outline (shadow rides on the outermost layer).
      if (!boxed && s.outline2Color && (s.outline2Width ?? 0) > 0) {
        setShadow(hasShadow); shadowUsed = hasShadow;
        ctx.lineWidth = (Math.max(0, s.outlineWidth) + s.outline2Width!) * 2;
        ctx.strokeStyle = s.outline2Color;
        ctx.strokeText(it.text, it.x, base);
      }
      if (!boxed && s.outlineWidth > 0) {
        setShadow(hasShadow && !shadowUsed); shadowUsed = shadowUsed || hasShadow;
        ctx.lineWidth = s.outlineWidth * 2;
        ctx.strokeStyle = s.outlineColor;
        ctx.strokeText(it.text, it.x, base);
      }
      setShadow(hasShadow && !shadowUsed && !boxed);

      // Fill: gradient or solid.
      const paintFill = (color: string) => {
        if (s.gradientTo && !(isActive && act !== 'none' && act !== 'underline' && act !== 'fill')) {
          const g = ctx.createLinearGradient(0, base - s.fontSize * 0.85, 0, base);
          g.addColorStop(0, color);
          g.addColorStop(1, s.gradientTo);
          ctx.fillStyle = g;
        } else ctx.fillStyle = color;
        ctx.fillText(it.text, it.x, base);
      };
      paintFill(fill);
      setShadow(false);

      // Karaoke fill: highlight sweeps across the active word; spoken words stay filled.
      if (act === 'fill' && (isActive || spoken)) {
        const p = spoken ? 1 : clamp01((relTime - slot.start) / Math.max(0.05, slot.end - slot.start));
        ctx.save();
        ctx.beginPath();
        ctx.rect(it.x - 4, base - s.fontSize * 1.2, (it.w + 8) * p, s.fontSize * 1.6);
        ctx.clip();
        ctx.fillStyle = s.highlightColor;
        ctx.fillText(it.text, it.x, base);
        ctx.restore();
      }
      if (isActive && act === 'underline') {
        const p = easeOut(clamp01((relTime - slot.start) / 0.12));
        ctx.fillStyle = s.highlightColor;
        roundRect(ctx, it.x, base + s.fontSize * 0.1, it.w * p, Math.max(3, s.fontSize * 0.11), s.fontSize * 0.05);
        ctx.fill();
      }
      ctx.restore();
    }
  });
  if (s.letterSpacing && 'letterSpacing' in ctx) lsCtx.letterSpacing = '0px';
  ctx.restore();
  input.afterDraw?.(cx, topBaseline - s.fontSize * (lines.length > 0 ? 1.25 : 0), [a, b]);
}
