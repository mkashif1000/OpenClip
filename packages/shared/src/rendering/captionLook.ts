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
/** Which words of each page stand out: the AI's keywords and numbers, the last word, or the longest. */
export type CaptionEmphasis = 'none' | 'keyword' | 'last' | 'longest';
/** How an emphasised word looks. Unset fields fall back to the caption's own. */
export interface EmphasisLook {
  fontName?: string;
  bold?: boolean;
  italic?: boolean;
  textCase?: 'upper' | 'lower' | 'original';
  color?: string;
  /** Size × the caption size. */
  scale?: number;
}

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
  /** Emphasis: chosen words get a bigger look of their own, on their own row. */
  emphasis?: CaptionEmphasis;
  /** Default emphasis size × the caption size. */
  emphasisScale?: number;
  /** Looks for emphasised words; with several, each page uses one (the same page always the same one). */
  emphasisLooks?: EmphasisLook[];
  /** With emphasis on, the rows line up on the left, centre or right. */
  textAlign?: 'left' | 'center' | 'right';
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
  /** Keywords that may be emphasised (also when keyword colour is off). */
  isEmphasisKeyword?: (i: number) => boolean;
  slots: WordSlot[];
  relTime: number;
  entryEnd: number;
  style: CaptionLookStyle;
  width: number;
  height: number;
  /** Called with (centerX, topBaselineY, wordRange) so emoji can sit above the page. */
  afterDraw?: (cx: number, topY: number, range: [number, number]) => void;
}

/** Which words of a page get the emphasis look (indices into the line). */
export function emphasisWords(words: string[], a: number, b: number, mode: CaptionEmphasis | undefined, isKey?: (i: number) => boolean): Set<number> {
  const out = new Set<number>();
  if (!mode || mode === 'none' || b <= a) return out;
  const bare = (i: number) => words[i].replace(/[^\p{L}\p{N}]/gu, '');
  let longest = a;
  for (let i = a; i < b; i++) if (bare(i).length > bare(longest).length) longest = i;
  if (mode === 'last') { out.add(b - 1); return out; }
  if (mode === 'longest') { out.add(longest); return out; }
  // 'keyword': the AI's keywords and numbers; otherwise the longest word.
  let first = -1;
  for (let i = a; i < b; i++) if (isKey?.(i) || /\d/.test(words[i])) { first = i; break; }
  if (first < 0) { if (bare(longest).length >= 4 || b - a === 1) out.add(longest); return out; }
  out.add(first);
  // Two keywords side by side stay together ("ENTIRE MARKET").
  if (first + 1 < b && (isKey?.(first + 1) || /\d/.test(words[first + 1]))) out.add(first + 1);
  return out;
}

/** The same page always gets the same look, in the preview and the export. */
function pageSeed(words: string[], a: number, b: number): number {
  let h = 2166136261;
  for (const ch of words.slice(a, b).join(' ').toLowerCase()) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function drawLookCaption(ctx: Ctx, input: LookDrawInput): void {
  const { slots, relTime, style: s, width, height } = input;
  if (!input.words.length) return;
  const caseOf = (w: string, c: CaptionLookStyle['textCase']) => (c === 'original' ? w : c === 'lower' ? w.toLowerCase() : w.toUpperCase());

  // Which page is on screen.
  const pages = captionPages(input.words, s.wordsPerPage ?? 0);
  let pi = 0;
  for (let i = 0; i < pages.length; i++) if (relTime >= slots[pages[i][0]].start - 0.02) pi = i;
  const [a, b] = pages[pi];
  const pageStart = slots[a].start;
  let activeIdx = -1;
  for (let i = a; i < b; i++) if (relTime >= slots[i].start && relTime < slots[i].end) activeIdx = i;
  if (activeIdx < 0 && relTime >= slots[b - 1].start) activeIdx = b - 1;

  // Emphasis: chosen words get their own look (font, size, colour), on their own row when stacked.
  const emph = emphasisWords(input.words, a, b, s.emphasis, input.isEmphasisKeyword ?? input.isKeyword);
  const stacked = emph.size > 0;
  const looks = s.emphasisLooks?.length ? s.emphasisLooks : [{}];
  const look: EmphasisLook = looks[pageSeed(input.words, a, b) % looks.length] ?? {};
  const weightOf = (name: string, bold: boolean) => bold && !isSingleWeightFont(name) ? '800' : isSingleWeightFont(name) ? '400' : '500';
  const fontOf = (name: string, bold: boolean, italic: boolean, size: number) => `${italic ? 'italic ' : ''}${weightOf(name, bold)} ${size}px ${fontStack(name)}`;
  const baseFont = fontOf(s.fontName, s.bold, !!s.italic, s.fontSize);
  const em = (i: number) => emph.has(i);
  const sizeOf = (i: number) => (em(i) ? s.fontSize * (look.scale ?? s.emphasisScale ?? 1.8) : s.fontSize);
  const fontFor = (i: number) => (em(i)
    ? fontOf(look.fontName || s.fontName, look.bold ?? true, look.italic ?? false, sizeOf(i))
    : baseFont);
  const words = input.words.map((w, i) => caseOf(w, em(i) ? look.textCase ?? s.textCase : s.textCase));

  ctx.save();
  ctx.font = baseFont;
  const lsCtx = ctx as unknown as { letterSpacing?: string };
  if (s.letterSpacing && 'letterSpacing' in ctx) lsCtx.letterSpacing = `${s.letterSpacing}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // Layout this page into lines.
  const space = ctx.measureText(' ').width + (s.letterSpacing ?? 0);
  const maxW = width * ((s.maxWidthPct ?? 80) / 100);
  type Item = { i: number; text: string; w: number; x: number; size: number; font: string };
  type Line = { items: Item[]; width: number; size: number };
  const lines: Line[] = [];
  let cur: Item[] = [];
  let curW = 0;
  // Outlines spill past the glyphs, so they get room too.
  const strokeRoom = Math.max(0, s.outlineWidth) + (s.outline2Color ? s.outline2Width ?? 0 : 0);
  const gap = (s.wordBg ? space + s.fontSize * 0.28 : space) + strokeRoom;
  // The space between two words grows with the bigger of them.
  const gapAfter = (prev: Item, next: Item) => gap * Math.max(prev.size, next.size) / s.fontSize;
  const scaleOf = (i: number) => (i === activeIdx && (s.activeScale ?? 1) !== 1
    ? 1 + ((s.activeScale ?? 1) - 1) * easeOut(clamp01((relTime - slots[i].start) / 0.09))
    : 1);
  const flush = () => { if (cur.length) lines.push({ items: cur, width: curW, size: Math.max(...cur.map((it) => it.size)) }); cur = []; curW = 0; };
  // Wrap on the normal word sizes (so lines don't jump as words grow), then
  // give the active word its enlarged width inside its line.
  for (let i = a; i < b; i++) {
    const font = fontFor(i);
    ctx.font = font;
    const it: Item = { i, text: words[i], w: ctx.measureText(words[i]).width, x: 0, size: sizeOf(i), font };
    const last = cur[cur.length - 1];
    // Stacked: an emphasised run sits on its own row.
    if (last && stacked && em(i) !== em(last.i)) flush();
    const prev = cur[cur.length - 1];
    const add = prev ? gapAfter(prev, it) + it.w : it.w;
    if (prev && curW + add > maxW) flush();
    curW += cur.length ? gapAfter(cur[cur.length - 1], it) + it.w : it.w;
    cur.push(it);
  }
  flush();
  ctx.font = baseFont;
  for (const line of lines) {
    for (const it of line.items) it.w *= scaleOf(it.i);
    line.width = line.items.reduce((sum, it, k) => sum + it.w + (k ? gapAfter(line.items[k - 1], it) : 0), 0);
  }

  const lineH = (line: Line) => line.size * (s.lineHeight ?? 1.18) + (s.wordBg ? line.size * 0.25 : 0);
  // Baselines from the bottom line up: each line sits one of its own heights above the next.
  const steps = lines.map((line, li) => (li === 0 ? 0 : lineH(line)));
  const span = steps.reduce((n, v) => n + v, 0);
  const firstSize = lines[0]?.size ?? s.fontSize;
  const lastSize = lines[lines.length - 1]?.size ?? s.fontSize;
  const cx = width * ((s.positionX ?? 50) / 100);
  let bottom = height - s.marginV;
  if (typeof s.visualCenterY === 'number' && Number.isFinite(s.visualCenterY)) {
    bottom = s.visualCenterY + span / 2 + lastSize * 0.35;
  }
  const baseOf = (li: number) => bottom - steps.slice(li + 1).reduce((n, v) => n + v, 0);
  const blockCenterY = bottom - span / 2 - lastSize * 0.35;
  const blockW = Math.max(0, ...lines.map((l) => l.width));
  // A stacked block can lean left or right; plain lines stay centred.
  const lineX = (line: Line) => (stacked && s.textAlign === 'left' ? cx - blockW / 2
    : stacked && s.textAlign === 'right' ? cx + blockW / 2 - line.width
    : cx - line.width / 2);
  {
    const top = bottom - span - firstSize * 1.0;
    recordDrawn(ctx.canvas, 'captions', { x: (cx - blockW / 2) / width, y: top / height, w: blockW / width, h: (bottom + lastSize * 0.3 - top) / height });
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
    const pageAlpha = s.reveal === 'word' ? 1 : entranceFx(s.entrance === 'none' ? 'none' : 'fade', relTime - pageStart, s.fontSize).alpha;
    ctx.fillStyle = rgba(s.bgColor ?? '#000000', bgA * pageAlpha);
    lines.forEach((line, li) => {
      const fs = line.size;
      const pad = s.bgPadding ?? fs * 0.3;
      const base = baseOf(li);
      // In word-reveal mode the bar grows with the words shown.
      let wShown = line.width;
      if (s.reveal === 'word') {
        const shown = line.items.filter((it) => relTime >= slots[it.i].start - 0.02);
        if (!shown.length) return;
        wShown = shown.reduce((sum, it, k) => sum + it.w + (k ? gapAfter(shown[k - 1], it) : 0), 0);
      }
      const x0 = lineX(line);
      roundRect(ctx, x0 - pad, base - fs * 0.98 - pad * 0.5, wShown + pad * 2, fs * 1.22 + pad, s.bgRadius ?? fs * 0.22);
      ctx.fill();
    });
  }

  let topBaseline = Infinity;
  lines.forEach((line, li) => {
    const base = baseOf(li);
    topBaseline = Math.min(topBaseline, base);
    let x = lineX(line);
    line.items.forEach((it, k) => { it.x = x; x += it.w + (k + 1 < line.items.length ? gapAfter(it, line.items[k + 1]) : 0); });
    // Draw from the unscaled box centred in the laid-out slot.
    for (const it of line.items) { const k = scaleOf(it.i); if (k !== 1) { const bw = it.w / k; it.x += (it.w - bw) / 2; it.w = bw; } }

    for (const it of line.items) {
      const fs = it.size;
      const slot = slots[it.i];
      const isActive = it.i === activeIdx;
      const spoken = relTime >= slot.end && !isActive;
      if (s.reveal === 'word' && relTime < slot.start - 0.02) continue;

      const appearAt = s.reveal === 'word' ? slot.start : pageStart + (s.entrance === 'blurpop' ? 0 : (it.i - a) * 0.045);
      const fx = entranceFx(s.entrance, relTime - appearAt, fs);
      let alpha = fx.alpha;
      if (s.reveal !== 'word' && s.upcomingOpacity != null && relTime < slot.start) alpha *= s.upcomingOpacity;
      if (alpha <= 0.002) continue;

      const k = scaleOf(it.i);
      const wcx = it.x + it.w / 2;
      const wcy = base - fs * 0.35;
      ctx.save();
      ctx.font = it.font;
      ctx.globalAlpha *= alpha;
      ctx.translate(wcx, wcy + fx.dy);
      if (fx.rot) ctx.rotate(fx.rot * Math.PI / 180);
      ctx.scale(fx.scale * k, fx.scale * k);
      ctx.translate(-wcx, -wcy);
      if (fx.blur > 0.3 && 'filter' in ctx) ctx.filter = `blur(${fx.blur.toFixed(1)}px)`;

      const act = s.activeStyle ?? 'color';
      // Sticker per word.
      if (s.wordBg && bgA > 0) {
        const pad = s.bgPadding ?? fs * 0.22;
        ctx.fillStyle = rgba(isActive && act === 'box' ? s.highlightColor : (s.bgColor ?? '#000000'), isActive && act === 'box' ? 1 : bgA);
        roundRect(ctx, it.x - pad, base - fs * 0.95 - pad * 0.45, it.w + pad * 2, fs * 1.18 + pad * 0.9, s.bgRadius ?? fs * 0.2);
        ctx.fill();
      } else if (isActive && act === 'box') {
        const pad = fs * 0.16;
        ctx.fillStyle = s.highlightColor;
        roundRect(ctx, it.x - pad, base - fs * 0.95, it.w + pad * 2, fs * 1.2, fs * 0.18);
        ctx.fill();
      }

      // Fill colour for this word.
      let fill = s.primaryColor;
      if (spoken && s.spokenColor) fill = s.spokenColor;
      if (input.isKeyword?.(it.i) && !isActive && s.keywordColor) fill = s.keywordColor;
      if (em(it.i) && look.color) fill = look.color;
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
          const g = ctx.createLinearGradient(0, base - fs * 0.85, 0, base);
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
        ctx.rect(it.x - 4, base - fs * 1.2, (it.w + 8) * p, fs * 1.6);
        ctx.clip();
        ctx.fillStyle = s.highlightColor;
        ctx.fillText(it.text, it.x, base);
        ctx.restore();
      }
      if (isActive && act === 'underline') {
        const p = easeOut(clamp01((relTime - slot.start) / 0.12));
        ctx.fillStyle = s.highlightColor;
        roundRect(ctx, it.x, base + fs * 0.1, it.w * p, Math.max(3, fs * 0.11), fs * 0.05);
        ctx.fill();
      }
      ctx.restore();
    }
  });
  if (s.letterSpacing && 'letterSpacing' in ctx) lsCtx.letterSpacing = '0px';
  ctx.restore();
  input.afterDraw?.(cx, topBaseline - firstSize * (lines.length > 0 ? 1.25 : 0), [a, b]);
}
