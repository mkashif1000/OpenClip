import { recordDrawn } from './drawnBounds';
import { drawLookCaption, type CaptionActive, type CaptionEntrance, type CaptionEmphasis, type EmphasisLook } from './captionLook';
import type { SubtitleEntry } from '../types/index';
import { fontStack, heavyWeight, isSingleWeightFont } from './fonts';
import { roundRect } from './geometry';
import type { DuoCaptionConfig } from './duoConfig';
import { drawDuoCaption } from './duoRenderer';
import { EMOJI_FONT, censorWord, keywordSet, normWord } from './captionExtras';

/** Defaults depend on the output aspect ratio, never its pixel width. */
export function resolveTitleStyle(style: Partial<TitleStyle>, width: number, height: number): TitleStyle {
  return {
    ...style,
    fontSize: style.fontSize ?? (height >= width ? 32 : 22),
    fontName: style.fontName || 'Inter',
    fontColor: style.fontColor ?? '#FFFFFF', bgColor: style.bgColor ?? '#000000',
    bgOpacity: style.bgOpacity ?? 0.75, padding: style.padding ?? 20,
    position: style.position ?? 'top', borderRadius: style.borderRadius ?? 6,
    maxCharsPerLine: style.maxCharsPerLine ?? (height >= width ? 25 : 45),
  };
}

export function resolveSubtitleStyle(style: Partial<SubtitleStyle>, width: number, height: number): SubtitleStyle {
  return {
    ...style,
    primaryColor: style.primaryColor ?? '#FFFFFF', highlightColor: style.highlightColor ?? '#FFFF00',
    outlineColor: style.outlineColor ?? '#000000', outlineWidth: style.outlineWidth ?? 4,
    fontSize: style.fontSize ?? (height >= width ? 46 : 34), fontName: style.fontName || 'Arial',
    bold: style.bold ?? true, marginV: style.marginV ?? (height >= width ? 380 : 60),
    maxWidthPct: style.maxWidthPct ?? 90, preset: style.preset ?? 'karaoke',
  };
}

// ─── Title overlay ────────────────────────────────────────────────────────────

export interface TitleStyle {
  enabled?: boolean;
  bold?: boolean;
  italic?: boolean;
  textCase?: 'upper' | 'lower' | 'original';
  letterSpacing?: number;
  lineHeight?: number;
  positionX?: number;
  rotation?: number;
  textAlign?: 'left' | 'center' | 'right';
  outlineColor?: string;
  outlineWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowX?: number;
  shadowY?: number;
  fontSize: number;
  fontColor: string;
  bgColor: string;
  bgOpacity: number;
  padding: number;
  position: 'top' | 'center' | 'bottom';
  positionY?: number | null;
  borderRadius: number;
  maxCharsPerLine: number;
  /** Max title width as a % of frame width. When set, wrap by width. */
  maxWidthPct?: number;
  /** Font family — falls back to a safe stack if unset. */
  fontName?: string;
  /** Tier-1 / tier-2 word colors (multi-color titles). */
  highlightColor?: string;
  accentColor?: string;
  /** Per-word color tier (0/1/2), aligned to whitespace words of `title`. */
  wordColors?: number[];
  /** Colour and size (× fontSize) of the second and later explicit lines (split with a new line or " | "). */
  line2Color?: string;
  line2Scale?: number;
  /** Draw ALL-CAPS words in the font's heaviest weight (e.g. "No MASTER Plan."). */
  capsBold?: boolean;
  /** Per-frame animation (hook card): vertical offset in px and opacity. Never persisted. */
  offsetY?: number;
  alpha?: number;
  /** Skip the app safe-area clamp (the hook card places the title itself). */
  free?: boolean;
  layout?: TitleLayout;
}

/**
 * Title layouts: the shape of the title, separate from its colours and font.
 * Colours come from the title's own settings: background colour, highlight
 * and accent.
 */
export type TitleLayout = 'block' | 'lines' | 'sticker' | 'marker' | 'sidebar' | 'kicker' | 'frame' | 'stack';
export const TITLE_LAYOUTS: Array<{ id: TitleLayout; label: string; hint: string }> = [
  { id: 'block', label: 'Box', hint: 'One box behind the whole title' },
  { id: 'lines', label: 'Line boxes', hint: 'A box hugging each line, like a story caption' },
  { id: 'sticker', label: 'Stickers', hint: 'Each line on its own tilted sticker, two colours' },
  { id: 'marker', label: 'Marker', hint: 'A highlighter stroke behind each line' },
  { id: 'sidebar', label: 'Side bar', hint: 'Left-aligned with a thick accent bar' },
  { id: 'kicker', label: 'Kicker', hint: 'A small label line over a big headline' },
  { id: 'frame', label: 'Frame', hint: 'An outlined frame with corner marks' },
  { id: 'stack', label: 'Stacked', hint: 'Every line a different size, filling one width' },
];

type TitleWord = { text: string; tier: number };

/** Greedily wrap colored words into lines under maxChars (whitespace count). */
function wrapColoredWords(words: TitleWord[], maxChars: number): TitleWord[][] {
  const lines: TitleWord[][] = [];
  let cur: TitleWord[] = [];
  let len = 0;
  for (const w of words) {
    const add = (cur.length ? 1 : 0) + w.text.length;
    if (cur.length && len + add > maxChars) {
      lines.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(w);
    len += (cur.length > 1 ? 1 : 0) + w.text.length;
  }
  if (cur.length) lines.push(cur);
  return lines;
}

/**
 * Split a title into its explicit lines: a new line or a lone "|" starts the
 * next one ("No MASTER Plan. | Just INCENTIVES."). Each token keeps the index
 * it has among whitespace-separated words, so per-word colours still line up.
 */
export function titleLineGroups(title: string): Array<Array<{ text: string; index: number }>> {
  const groups: Array<Array<{ text: string; index: number }>> = [[]];
  let index = 0;
  for (const raw of title.replace(/\r/g, '').split(/(\n)|[ \t]+/)) {
    if (raw === undefined || raw === '') continue;
    if (raw === '\n') { if (groups[groups.length - 1].length) groups.push([]); continue; }
    if (raw === '|') { index++; if (groups[groups.length - 1].length) groups.push([]); continue; }
    groups[groups.length - 1].push({ text: raw, index: index++ });
  }
  return groups.filter((g) => g.length);
}

const isCapsWord = (w: string) => { const letters = w.replace(/[^\p{L}]/gu, ''); return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase(); };

export function drawTitleOverlay(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  title: string,
  style: TitleStyle,
  width: number,
  height: number,
): void {
  if (!title || style.enabled === false || (style.alpha ?? 1) <= 0.002) return;

  const cased = (t: string) => style.textCase === 'upper' ? t.toUpperCase() : style.textCase === 'lower' ? t.toLowerCase() : t;
  let groups = titleLineGroups(title);
  // A two-tone title without an explicit break: split it into a setup and a
  // payoff, preferring a sentence break near the middle.
  const layout: TitleLayout = style.layout ?? 'block';
  if (groups.length === 1 && (style.line2Color || style.line2Scale || layout === 'kicker') && groups[0].length >= 3) {
    const g = groups[0], n = g.length;
    let cut = -1;
    for (let i = Math.ceil(n * 0.3); i <= Math.floor(n * 0.75); i++) if (/[.!?:;,…]$/.test(g[i - 1].text)) cut = i;
    if (cut < 0) cut = layout === 'kicker' ? Math.min(3, Math.ceil(n * 0.35)) : Math.ceil(n * 0.5);
    groups = [g.slice(0, cut), g.slice(cut)];
  }
  const single = isSingleWeightFont(style.fontName);
  const heavy = style.capsBold && !single ? heavyWeight(style.fontName) : null;
  const baseWeight = style.bold === false || single ? '400' : '700';
  const spacing = style.letterSpacing ?? 0;
  type W = TitleWord & { size: number; weight: string; group: number };
  const fontOf = (w: { size: number; weight: string }) => `${style.italic ? 'italic ' : ''}${w.weight} ${w.size}px ${fontStack(style.fontName)}`;
  const measure = (w: { text: string; size: number; weight: string }) => {
    ctx.font = fontOf(w);
    return spacing === 0 ? ctx.measureText(w.text).width
      : [...w.text].reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + Math.max(0, [...w.text].length - 1) * spacing;
  };
  const paint = (text: string, x: number, y: number, stroke = false) => {
    const glyph = (t: string, at: number) => stroke ? ctx.strokeText(t, at, y) : ctx.fillText(t, at, y);
    if (!spacing) glyph(text, x);
    else for (const ch of text) { glyph(ch, x); x += ctx.measureText(ch).width + spacing; }
  };

  // Lay out each explicit line on its own (the second and later lines may be
  // bigger and in their own colour), wrapping inside the width limit.
  const maxLineW = typeof style.maxWidthPct === 'number' ? width * (style.maxWidthPct / 100) - style.padding * 2.4 : Infinity;
  const lines: Array<{ words: W[]; width: number; size: number }> = [];
  groups.forEach((g, gi) => {
    const size = layout === 'kicker' && gi === 0 && groups.length > 1 ? Math.round(style.fontSize * 0.58)
      : gi > 0 && style.line2Scale ? Math.round(style.fontSize * style.line2Scale) : style.fontSize;
    const words: W[] = g.map((t) => {
      const text = cased(t.text);
      return { text, tier: style.wordColors?.[t.index] ?? 0, size, group: gi, weight: heavy && isCapsWord(text) ? String(heavy) : baseWeight };
    });
    ctx.font = fontOf({ size, weight: baseWeight });
    const spaceW = ctx.measureText(' ').width + spacing;
    let wrapped: W[][];
    if (Number.isFinite(maxLineW)) {
      wrapped = [];
      let cur: W[] = []; let cw = 0;
      for (const w of words) {
        const ww = measure(w);
        const add = cur.length ? spaceW + ww : ww;
        if (cur.length && cw + add > maxLineW) { wrapped.push(cur); cur = [w]; cw = ww; } else { cur.push(w); cw += add; }
      }
      if (cur.length) wrapped.push(cur);
    } else {
      wrapped = wrapColoredWords(words, style.maxCharsPerLine) as W[][];
    }
    for (const line of wrapped) {
      const lw = line.reduce((sum, w, i) => sum + measure(w) + (i ? spaceW : 0), 0);
      lines.push({ words: line, width: lw, size });
    }
  });
  if (!lines.length) return;
  // Stacked: every line scaled to the same width (big short lines, smaller long ones).
  if (layout === 'stack' && lines.length > 1) {
    const target = Math.min(Number.isFinite(maxLineW) ? maxLineW : width * 0.86, Math.max(...lines.map((l) => l.width)));
    for (const l of lines) {
      const k = Math.max(0.6, Math.min(2.2, target / Math.max(1, l.width)));
      l.size = Math.round(l.size * k);
      for (const w of l.words) w.size = l.size;
      ctx.font = fontOf({ size: l.size, weight: baseWeight });
      const sp = ctx.measureText(' ').width + spacing;
      l.width = l.words.reduce((sum, w, i) => sum + measure(w) + (i ? sp : 0), 0);
    }
  }

  const lhOf = (size: number) => size * (style.lineHeight ?? 1.3);
  const totalTextH = lines.reduce((sum, l) => sum + lhOf(l.size), 0);
  const padX = style.padding * 1.2;
  const padY = style.padding * 0.6;
  const boxH = totalTextH + padY * 2;
  const maxW = Math.max(...lines.map((l) => l.width));
  // Side bar: room for the accent bar and a gap before the text.
  const boxW = maxW + padX * 2 + (layout === 'sidebar' ? Math.max(4, style.fontSize * 0.16) * 1.6 : 0);
  const centerX = width * (style.positionX ?? 50) / 100;
  const boxX = centerX - boxW / 2;

  // Determine Y
  let boxY: number;
  if (typeof style.positionY === 'number') {
    boxY = (style.positionY / 100) * height - boxH / 2;
  } else if (style.position === 'center') {
    boxY = (height - boxH) / 2;
  } else if (style.position === 'bottom') {
    boxY = height - boxH - style.padding;
  } else {
    boxY = style.padding;
  }
  // Vertical videos: keep the whole box clear of the apps' top bar and bottom
  // caption area (TikTok, Reels, Shorts), so a long two- or three-line title
  // never grows up under the "Following / For you" row.
  if (height > width * 1.2 && !style.free) {
    const top = height * 0.125, bottom = height * 0.80;
    if (boxY < top) boxY = top;
    if (boxY + boxH > bottom) boxY = Math.max(top, bottom - boxH);
  }
  boxY += style.offsetY ?? 0;
  recordDrawn(ctx.canvas, 'title', { x: boxX / width, y: boxY / height, w: boxW / width, h: boxH / height });

  ctx.save();
  if ((style.alpha ?? 1) < 1) ctx.globalAlpha *= Math.max(0, style.alpha!);

  ctx.translate(centerX, boxY + boxH / 2);
  ctx.rotate((style.rotation ?? 0) * Math.PI / 180);
  ctx.translate(-centerX, -boxY - boxH / 2);

  // Where each line sits (the same for backgrounds and text).
  const align = layout === 'sidebar' ? 'left' : style.textAlign;
  const barW = layout === 'sidebar' ? Math.max(4, style.fontSize * 0.16) : 0;
  const rows: Array<{ x: number; y: number; w: number; h: number; size: number }> = [];
  {
    let ry = boxY + padY;
    for (const line of lines) {
      const x = align === 'left' ? boxX + padX + (layout === 'sidebar' ? barW * 1.6 : 0)
        : align === 'right' ? boxX + boxW - padX - line.width : centerX - line.width / 2;
      rows.push({ x, y: ry, w: line.width, h: lhOf(line.size), size: line.size });
      ry += lhOf(line.size);
    }
  }
  const fillA = style.bgOpacity > 0.001 ? style.bgOpacity : 1;
  const rgba = (hex: string, a: number) => { const { r, g, b } = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
  const hlC = style.highlightColor || '#FFD23F';
  const acC = style.accentColor || '#FF4D4D';
  const lineBox = (r: typeof rows[number]) => {
    const px = r.size * 0.3, py = r.size * 0.1;
    return { x: r.x - px, y: r.y - py + r.h * 0.02, w: r.w + px * 2, h: r.size * 1.12 + py * 2 };
  };
  const tiltOf = (i: number) => (layout === 'sticker' ? (i % 2 ? 2.2 : -2.6) * Math.PI / 180 : 0);
  const withTilt = (i: number, fn: () => void) => {
    const t = tiltOf(i);
    if (!t) { fn(); return; }
    const b = lineBox(rows[i]);
    ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.rotate(t); ctx.translate(-b.x - b.w / 2, -b.y - b.h / 2); fn(); ctx.restore();
  };
  // The colour behind each line, so text never vanishes into its own sticker or marker.
  const behind = (i: number): string | null => layout === 'lines' ? style.bgColor : layout === 'sticker' ? (i % 2 ? acC : style.bgColor)
    : layout === 'marker' ? hlC : layout === 'kicker' && i === 0 && rows.length > 1 ? acC : null;
  const readable = (text: string, i: number) => {
    const bg = behind(i);
    if (!bg || !/^#[0-9a-f]{6}/i.test(bg) || !/^#[0-9a-f]{6}/i.test(text)) return text;
    const a = hexToRgb(text), b = hexToRgb(bg);
    if (Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) > 150) return text;
    return (0.299 * b.r + 0.587 * b.g + 0.114 * b.b) / 255 > 0.6 ? '#111111' : '#FFFFFF';
  };
  const filled = layout === 'lines' || layout === 'sticker' || (layout === 'block' && style.bgOpacity > 0.001);

  if (layout === 'lines' || layout === 'sticker') {
    rows.forEach((r, i) => withTilt(i, () => {
      const b = lineBox(r);
      ctx.fillStyle = layout === 'sticker' && i % 2 ? rgba(acC, fillA) : rgba(style.bgColor, fillA);
      roundRect(ctx, b.x, b.y, b.w, b.h, Math.min(style.borderRadius ?? 6, b.h / 2));
      ctx.fill();
    }));
  } else if (layout === 'marker') {
    rows.forEach((r, i) => {
      const x0 = r.x - r.size * 0.18, w = r.w + r.size * 0.36;
      const y0 = r.y + r.size * 0.42, h = r.size * 0.62;
      ctx.fillStyle = rgba(hlC, 0.9);
      ctx.beginPath();
      // A slightly uneven stroke, like a real highlighter.
      ctx.moveTo(x0, y0 + h * 0.08); ctx.lineTo(x0 + w, y0 - h * (i % 2 ? 0.04 : 0.1));
      ctx.lineTo(x0 + w - h * 0.15, y0 + h); ctx.lineTo(x0 + h * 0.1, y0 + h * 1.04); ctx.closePath();
      ctx.fill();
    });
  } else if (layout === 'sidebar') {
    if (style.bgOpacity > 0.001) { ctx.fillStyle = rgba(style.bgColor, style.bgOpacity); roundRect(ctx, boxX, boxY, boxW, boxH, style.borderRadius); ctx.fill(); }
    ctx.fillStyle = acC;
    roundRect(ctx, boxX + padX - barW * 0.2, boxY + padY, barW, rows[rows.length - 1].y + rows[rows.length - 1].h - boxY - padY, barW / 2);
    ctx.fill();
  } else if (layout === 'kicker' && rows.length > 1) {
    const b = lineBox(rows[0]);
    ctx.fillStyle = acC;
    roundRect(ctx, b.x, b.y, b.w, b.h, b.h / 2);
    ctx.fill();
    if (style.bgOpacity > 0.001) {
      ctx.fillStyle = rgba(style.bgColor, style.bgOpacity);
      const top = rows[1].y - padY * 0.5;
      roundRect(ctx, boxX, top, boxW, boxY + boxH - top, style.borderRadius);
      ctx.fill();
    }
  } else if (layout === 'frame') {
    const lw = Math.max(2, style.fontSize * 0.07);
    if (style.bgOpacity > 0.001) { ctx.fillStyle = rgba(style.bgColor, style.bgOpacity); ctx.fillRect(boxX, boxY, boxW, boxH); }
    ctx.strokeStyle = style.fontColor; ctx.lineWidth = lw;
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    const c = Math.max(lw * 3, style.fontSize * 0.32);
    ctx.fillStyle = acC;
    for (const [cx, cy] of [[boxX, boxY], [boxX + boxW, boxY], [boxX, boxY + boxH], [boxX + boxW, boxY + boxH]]) ctx.fillRect(cx - c / 2, cy - c / 2, c, c);
  }

  // Background (skip entirely when fully transparent — e.g. boxed/clean templates).
  if ((layout === 'block' || layout === 'stack') && style.bgOpacity > 0.001) {
    const { r, g, b } = hexToRgb(style.bgColor);
    ctx.fillStyle = `rgba(${r},${g},${b},${style.bgOpacity})`;
    roundRect(ctx, boxX, boxY, boxW, boxH, style.borderRadius);
    ctx.fill();
  }

  // Text — draw word by word so each word can carry its own color. Centered
  // per line by laying out from (center − lineWidth/2).
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const hl = style.highlightColor || '#FFD23F';
  const ac = style.accentColor || '#FF4D4D';
  // A subtle shadow keeps light title words legible on bright video when the
  // background box is transparent.
  ctx.shadowColor = style.shadowColor ?? 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = filled ? 0 : style.shadowBlur ?? (style.bgOpacity <= 0.001 ? Math.max(4, style.fontSize * 0.12) : 0);
  ctx.shadowOffsetX = filled ? 0 : style.shadowX ?? 0;
  ctx.shadowOffsetY = filled ? 0 : style.shadowY ?? (style.bgOpacity <= 0.001 ? 2 : 0);
  ctx.strokeStyle = style.outlineColor ?? '#000000';
  ctx.lineWidth = Math.max(0.01, (style.outlineWidth ?? 0) * 2);
  ctx.lineJoin = 'round';
  lines.forEach((line, li) => withTilt(li, () => {
    const y = rows[li].y;
    ctx.font = fontOf({ size: line.size, weight: baseWeight });
    const spaceW = ctx.measureText(' ').width + spacing;
    let x = rows[li].x;
    line.words.forEach((word, idx) => {
      if (idx > 0) x += spaceW;
      // The second line is one colour (the payoff); word tiers colour the first.
      ctx.fillStyle = readable(word.group > 0 && style.line2Color ? style.line2Color : tierColor(word.tier, style.fontColor, hl, ac), li);
      const ww = measure(word); // also sets this word's font
      if ((style.outlineWidth ?? 0) > 0) paint(word.text, x, y, true);
      paint(word.text, x, y);
      x += ww;
    });
  }));
  ctx.restore();
}

// ─── Subtitle overlay ─────────────────────────────────────────────────────────

export interface SubtitleStyle extends DuoCaptionConfig {
  enabled?: boolean;
  italic?: boolean;
  textCase?: 'upper' | 'lower' | 'original';
  letterSpacing?: number;
  lineHeight?: number;
  positionX?: number;
  rotation?: number;
  textAlign?: 'left' | 'center' | 'right';
  bgColor?: string;
  bgOpacity?: number;
  bgPadding?: number;
  bgRadius?: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowX?: number;
  shadowY?: number;
  activeTextColor?: string;
  primaryColor: string;
  highlightColor: string;
  outlineColor: string;
  outlineWidth: number;
  fontSize: number;
  fontName: string;
  bold: boolean;
  marginV: number;
  /** Internal, per-frame visual-center anchor in pixels; never persisted. */
  visualCenterY?: number;
  /** Max caption width as a % of frame width (controls wrapping). */
  maxWidthPct?: number;
  preset?: string;
  /** Color important words (AI keywords, or derived ones). */
  keywordHighlight?: boolean;
  keywordColor?: string;
  /** Pop an emoji above the captions when a matching word is spoken. */
  autoEmoji?: boolean;
  /** Per-clip data, attached at render time; never persisted in a template. */
  keywords?: string[];
  emojis?: Array<{ word: string; emoji: string }>;
  /** Mask swear words ("f***"). */
  censor?: boolean;
  /** Per-entry speaker (0/1) and the second speaker's caption color. */
  entrySpeakers?: number[];
  speaker2Color?: string;
  /** Real word times per entry (absolute source seconds), when a word-level transcript exists. */
  wordTimes?: Array<Array<[number, number]> | null>;
  // ── Animated "look" captions (preset 'look'; see captionLook.ts) ──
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
  emphasis?: CaptionEmphasis;
  emphasisScale?: number;
  emphasisLooks?: EmphasisLook[];
  /** Over full-screen B-roll: the same captions, or small plain subtitles. */
  brollCaptions?: 'same' | 'plain';
  /** Full-screen B-roll on the clip's timeline (seconds from the clip start), attached at render time. */
  brollRanges?: Array<{ start: number; end: number }>;
  /** A fixed name under the captions ("JULIAN DOREY"), shown the whole clip. */
  tagText?: string;
  tagColor?: string;
  tagOpacity?: number;
  /** Tag size as a fraction of the caption size. */
  tagScale?: number;
  tagFont?: string;
}

/** The name tag sits just under the caption line and stays put between lines. */
function drawCaptionTag(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, style: SubtitleStyle, width: number, height: number): void {
  const text = style.tagText?.trim();
  if (!text) return;
  const size = Math.max(6, Math.round(style.fontSize * (style.tagScale ?? 0.55)));
  const anchored = typeof style.visualCenterY === 'number' && Number.isFinite(style.visualCenterY);
  // Caption baseline: the look renderer puts a one-line page's baseline at
  // (visual centre + 0.35·size), or at height − marginV.
  const baseline = anchored ? style.visualCenterY! + style.fontSize * 0.35 : height - style.marginV;
  const family = style.tagFont || 'Archivo Black';
  ctx.save();
  ctx.font = `${isSingleWeightFont(family) ? '400' : '800'} ${size}px ${fontStack(family)}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha *= style.tagOpacity ?? 0.7;
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = Math.max(2, size * 0.25);
  ctx.shadowOffsetY = Math.max(1, size * 0.06);
  ctx.fillStyle = style.tagColor ?? '#D4D4D4';
  ctx.fillText(text, width * ((style.positionX ?? 50) / 100), baseline + size * 0.35 + size);
  ctx.restore();
}

/** Small plain subtitles: the whole line at once, sentence case, no emphasis or word effects. */
export function plainCaptionStyle(style: SubtitleStyle): SubtitleStyle {
  return {
    ...style,
    emphasis: 'none', wordsPerPage: 0, reveal: 'page', entrance: 'fade', activeStyle: 'none', activeScale: 1,
    textCase: 'original', fontSize: style.fontSize * 0.78, maxWidthPct: Math.min(style.maxWidthPct ?? 80, 72),
    bgOpacity: 0, wordBg: false, tilt: 0, upcomingOpacity: undefined, spokenColor: undefined,
  };
}

export function drawSubtitleOverlay(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  entries: SubtitleEntry[],
  currentTimeSec: number,
  clipStartSec: number,
  style: SubtitleStyle,
  width: number,
  _height: number,
): void {
  if (style.enabled === false) return;
  drawCaptionTag(ctx, style, width, _height);
  // Find active entry
  let activeEntry: SubtitleEntry | null = null;
  for (const entry of entries) {
    const start = timeToSec(entry.start) - clipStartSec;
    const end = timeToSec(entry.end) - clipStartSec;
    const relTime = currentTimeSec - clipStartSec;
    if (relTime >= start - 0.05 && relTime <= end + 0.05) {
      activeEntry = entry;
      break;
    }
  }
  if (!activeEntry) return;
  // Second speaker: their lines use their own base color.
  if (style.entrySpeakers?.[entries.indexOf(activeEntry)] === 1) {
    style = { ...style, primaryColor: style.speaker2Color || '#7DD3FC' };
  }

  const entryStart = Math.max(timeToSec(activeEntry.start) - clipStartSec, 0);
  const entryEnd = Math.max(timeToSec(activeEntry.end) - clipStartSec, 0);
  const dur = entryEnd - entryStart;
  if (dur <= 0) return;

  const relTime = currentTimeSec - clipStartSec;
  const text = activeEntry.text.trim();
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return;

  // Per-word timing (proportional to character length)
  const totalChars = words.reduce((s, w) => s + Math.max(w.length, 1), 0);
  let t = entryStart;
  const wordSlots = words.map((w) => {
    const wDur = Math.max(0.04, (w.length / totalChars) * dur);
    const slot = { start: t, end: t + wDur };
    t += wDur;
    return slot;
  });

  // Real word timings beat the character-length estimate when they line up.
  const real = style.wordTimes?.[entries.indexOf(activeEntry)];
  if (real && real.length === words.length) {
    real.forEach(([s0, s1], i) => { wordSlots[i] = { start: s0 - clipStartSec, end: Math.max(s1, s0 + 0.04) - clipStartSec }; });
  }

  if (style.preset === 'look') {
    // Over full-screen B-roll, a line can switch to small plain subtitles. It is
    // decided once per line (by when it starts), so a line never changes style midway.
    if (style.brollCaptions === 'plain' && style.brollRanges?.some((r) => entryStart >= r.start - 0.05 && entryStart < r.end)) {
      style = plainCaptionStyle(style);
    }
    const keysL = style.keywordHighlight ? keywordSet(style.keywords, entries) : null;
    const keysE = style.emphasis === 'keyword' ? keywordSet(style.keywords, entries) : null;
    drawLookCaption(ctx, {
      words: style.censor ? words.map(censorWord) : words,
      isKeyword: keysL ? (i) => keysL.has(normWord(words[i])) : undefined,
      isEmphasisKeyword: keysE ? (i) => keysE.has(normWord(words[i])) : undefined,
      slots: wordSlots, relTime, entryEnd, style, width, height: _height,
      afterDraw: (cx, topY) => drawCaptionEmoji(ctx, words, wordSlots, relTime, style, cx, topY),
    });
    return;
  }

  let activeIdx = wordSlots.findIndex((s) => relTime >= s.start && relTime < s.end);
  if (activeIdx === -1 && relTime >= wordSlots[wordSlots.length - 1]?.start) {
    activeIdx = wordSlots.length - 1;
  }

  if (style.accent_font_name) {
    drawDuoCaption(ctx, style.censor ? words.map(censorWord) : words, wordSlots, activeIdx, relTime, style, width, _height);
    drawCaptionEmoji(ctx, words, wordSlots, relTime, style, width / 2, _height - style.marginV - style.fontSize * 2.6);
    return;
  }

  const keys = style.keywordHighlight ? keywordSet(style.keywords, entries) : null;

  const preset = style.preset || 'karaoke';
  // One-weight display fonts (Anton, Impact…) would be fake-bolded and squashed.
  const fontWeight = style.bold && !isSingleWeightFont(style.fontName) ? 'bold' : 'normal';
  const baseFont = `${style.italic ? 'italic ' : ''}${fontWeight} ${style.fontSize}px ${fontStack(style.fontName)}`;
  const popFont = `${style.italic ? 'italic ' : ''}${fontWeight} ${Math.round(style.fontSize * 1.18)}px ${fontStack(style.fontName)}`;
  ctx.font = baseFont;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  const spacing = style.letterSpacing ?? 0;
  const measureText = (text: string) => spacing === 0 ? ctx.measureText(text).width
    : [...text].reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + Math.max(0, [...text].length - 1) * spacing;
  const paintText = (text: string, x: number, y: number, stroke = false) => {
    ctx.save();
    ctx.shadowColor = style.shadowColor ?? '#000000';
    ctx.shadowBlur = style.shadowBlur ?? 0;
    ctx.shadowOffsetX = style.shadowX ?? 0;
    ctx.shadowOffsetY = style.shadowY ?? 0;
    const paint = (t: string, at: number) => stroke ? ctx.strokeText(t, at, y) : ctx.fillText(t, at, y);
    if (spacing === 0) paint(text, x);
    else for (const ch of text) { paint(ch, x); x += ctx.measureText(ch).width + spacing; }
    ctx.restore();
  };
  // Censoring only changes what is drawn; keyword and emoji matching above use the real words.
  const shownWords = style.censor ? words.map(censorWord) : words;
  const upperWords = shownWords.map((w) => style.textCase === 'original' ? w : style.textCase === 'lower' ? w.toLowerCase() : w.toUpperCase());
  const spaceW = measureText(' ') + spacing;
  const maxLineWidth = width * ((style.maxWidthPct ?? 90) / 100);

  // Greedy word-wrap so captions never run off the frame. Each item keeps its
  // global word index (gi) so the active-word styling maps correctly. The
  // active word in 'pop' is measured at its scaled size so layout stays exact.
  type Item = { text: string; gi: number; w: number };
  const fontFor = (gi: number) => (preset === 'pop' && gi === activeIdx ? popFont : baseFont);
  const measure = (wd: string, gi: number) => {
    ctx.font = fontFor(gi);
    const w = measureText(wd);
    ctx.font = baseFont;
    return w;
  };
  const lines: { items: Item[]; width: number }[] = [];
  let cur: Item[] = [];
  let curW = 0;
  upperWords.forEach((wd, gi) => {
    if (preset === 'word' && gi !== Math.max(0, activeIdx)) return;
    const w = measure(wd, gi);
    const add = cur.length ? spaceW + w : w;
    if (cur.length && curW + add > maxLineWidth) {
      lines.push({ items: cur, width: curW });
      cur = [{ text: wd, gi, w }];
      curW = w;
    } else {
      cur.push({ text: wd, gi, w });
      curW += add;
    }
  });
  if (cur.length) lines.push({ items: cur, width: curW });

  const lineHeight = style.fontSize * (style.lineHeight ?? 1.3);
  const centerX = width * (style.positionX ?? 50) / 100;
  let bottomBaseline = _height - style.marginV; // baseline of the last line
  const anchored = typeof style.visualCenterY === 'number' && Number.isFinite(style.visualCenterY);
  if (anchored) {
    // Center the painted multi-line block, including mixed pop sizes and its
    // backgrounds. marginV alone specifies the final baseline, not its center.
    let inkTop = Infinity;
    let inkBottom = -Infinity;
    lines.forEach((line, li) => {
      const baseline = -(lines.length - 1 - li) * lineHeight;
      for (const it of line.items) {
        ctx.font = fontFor(it.gi);
        const metrics = ctx.measureText(it.text);
        const size = preset === 'pop' && it.gi === activeIdx ? Math.round(style.fontSize * 1.18) : style.fontSize;
        const ascent = Number.isFinite(metrics.actualBoundingBoxAscent) ? metrics.actualBoundingBoxAscent : size * 0.8;
        const descent = Number.isFinite(metrics.actualBoundingBoxDescent) ? metrics.actualBoundingBoxDescent : size * 0.2;
        const outline = preset !== 'minimal' && !(preset === 'box' && it.gi === activeIdx) ? Math.max(0, style.outlineWidth) : 0;
        inkTop = Math.min(inkTop, baseline - ascent - outline);
        inkBottom = Math.max(inkBottom, baseline + descent + outline);
        if (preset === 'box' && it.gi === activeIdx) {
          inkTop = Math.min(inkTop, baseline - style.fontSize);
          inkBottom = Math.max(inkBottom, baseline + style.fontSize * 0.32);
        }
      }
      if ((style.bgOpacity ?? (preset === 'minimal' ? 0.55 : 0)) > 0) {
        const pad = style.bgPadding ?? style.fontSize * 0.35;
        inkTop = Math.min(inkTop, baseline - style.fontSize - pad / 2);
        inkBottom = Math.max(inkBottom, baseline + style.fontSize * 0.15 + pad / 2);
      }
    });
    ctx.font = baseFont;
    if (Number.isFinite(inkTop) && Number.isFinite(inkBottom)) {
      bottomBaseline = style.visualCenterY! - (inkTop + inkBottom) / 2;
    }
  }

  {
    const maxW = Math.max(0, ...lines.map((l) => l.width));
    const left = style.textAlign === 'left' ? centerX - maxLineWidth / 2 : style.textAlign === 'right' ? centerX + maxLineWidth / 2 - maxW : centerX - maxW / 2;
    const top = bottomBaseline - (lines.length - 1) * lineHeight - style.fontSize * 1.0;
    recordDrawn(ctx.canvas, 'captions', { x: left / width, y: top / _height, w: maxW / width, h: (bottomBaseline + style.fontSize * 0.3 - top) / _height });
  }
  ctx.save();
  const centerY = anchored ? style.visualCenterY! : bottomBaseline - (lines.length - 1) * lineHeight / 2 - style.fontSize / 2;
  ctx.translate(centerX, centerY);
  ctx.rotate((style.rotation ?? 0) * Math.PI / 180);
  ctx.translate(-centerX, -centerY);
  ctx.lineWidth = Math.max(0.01, style.outlineWidth * 2);
  ctx.strokeStyle = style.outlineColor;
  ctx.lineJoin = 'round';

  lines.forEach((line, li) => {
    const baseline = bottomBaseline - (lines.length - 1 - li) * lineHeight;
    const startX = style.textAlign === 'left' ? centerX - maxLineWidth / 2
      : style.textAlign === 'right' ? centerX + maxLineWidth / 2 - line.width : centerX - line.width / 2;

    const bgOpacity = style.bgOpacity ?? (preset === 'minimal' ? 0.55 : 0);
    if (bgOpacity > 0) {
      const pad = style.bgPadding ?? style.fontSize * 0.35;
      const { r, g, b } = hexToRgb(style.bgColor ?? '#000000');
      ctx.fillStyle = `rgba(${r},${g},${b},${bgOpacity})`;
      roundRect(ctx, startX - pad, baseline - style.fontSize - pad / 2,
        line.width + pad * 2, style.fontSize * 1.15 + pad, style.bgRadius ?? 8);
      ctx.fill();
    }

    // 'box': pill behind the active word (drawn before text passes).
    if (preset === 'box') {
      let x = startX;
      for (const it of line.items) {
        if (it.gi === activeIdx) {
          const pad = style.fontSize * 0.18;
          ctx.fillStyle = style.highlightColor;
          roundRect(ctx, x - pad, baseline - style.fontSize * 1.0, it.w + pad * 2, style.fontSize * 1.32, 6);
          ctx.fill();
        }
        x += it.w + spaceW;
      }
    }

    // Outline pass (whole line) — skipped for the boxed active word.
    let x = startX;
    for (const it of line.items) {
      ctx.font = fontFor(it.gi);
      if (preset !== 'minimal' && style.outlineWidth > 0 && !(preset === 'box' && it.gi === activeIdx)) {
        paintText(it.text, x, baseline, true);
      }
      x += it.w + spaceW;
    }

    // Fill pass with per-preset active-word styling.
    x = startX;
    for (const it of line.items) {
      ctx.font = fontFor(it.gi);
      const isActive = it.gi === activeIdx;
      if (preset === 'box') {
        ctx.fillStyle = isActive ? (style.activeTextColor ?? '#FFFFFF') : style.primaryColor;
      } else {
        ctx.fillStyle = isActive && preset !== 'minimal' && preset !== 'plain' ? style.highlightColor : style.primaryColor;
      }
      if (keys && !(isActive && preset === 'box') && !(isActive && preset !== 'minimal' && preset !== 'plain') && keys.has(normWord(words[it.gi]))) {
        ctx.fillStyle = style.keywordColor || '#4ADE80';
      }
      paintText(it.text, x, baseline);
      x += it.w + spaceW;
    }
    ctx.font = baseFont;
  });
  ctx.restore();

  const topBaseline = bottomBaseline - (lines.length - 1) * lineHeight;
  drawCaptionEmoji(ctx, words, wordSlots, relTime, style, centerX, topBaseline - style.fontSize * 1.25);
}

/** Emoji above the caption block, popping in when its word is spoken. */
function drawCaptionEmoji(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  words: string[],
  slots: Array<{ start: number; end: number }>,
  relTime: number,
  style: SubtitleStyle,
  cx: number,
  bottomY: number,
): void {
  if (!style.autoEmoji || !style.emojis?.length) return;
  let hit: { emoji: string; start: number } | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = normWord(words[i]);
    const m = style.emojis.find((e) => e.word === w);
    if (m && slots[i] && relTime >= slots[i].start) { hit = { emoji: m.emoji, start: slots[i].start }; break; }
  }
  if (!hit) return;
  const t = Math.min(1, (relTime - hit.start) / 0.18);
  const pop = t < 1 ? 0.6 + 0.55 * t - 0.15 * Math.sin(t * Math.PI) : 1;
  const size = Math.round(style.fontSize * 1.45 * pop);
  ctx.save();
  ctx.font = `${size}px ${EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = Math.min(1, t * 1.6);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = Math.round(style.fontSize * 0.15);
  ctx.fillText(hit.emoji, cx, Math.max(size, bottomY));
  ctx.restore();
}

// ─── Logo overlay ─────────────────────────────────────────────────────────────

export function drawLogoOverlay(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  logoImg: ImageBitmap | HTMLImageElement,
  config: { x: number; y: number; size: number; opacity: number },
  width: number,
  height: number,
): void {
  // Match the Remotion LogoOverlay: width = size% of frame width, height keeps
  // the logo's natural aspect ratio, centered at (x%, y%).
  const naturalW = (logoImg as HTMLImageElement).naturalWidth || logoImg.width || 1;
  const naturalH = (logoImg as HTMLImageElement).naturalHeight || logoImg.height || 1;
  const drawW = (config.size / 100) * width;
  const drawH = drawW * (naturalH / naturalW);
  const drawX = (config.x / 100) * width - drawW / 2;
  const drawY = (config.y / 100) * height - drawH / 2;

  ctx.save();
  ctx.globalAlpha = config.opacity;
  ctx.drawImage(logoImg as CanvasImageSource, drawX, drawY, drawW, drawH);
  ctx.restore();
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeToSec(t: string): number {
  const clean = t.replace(',', '.').trim();
  const parts = clean.split(':');
  if (parts.length === 3) return +parts[0] * 3600 + +parts[1] * 60 + +parts[2];
  if (parts.length === 2) return +parts[0] * 60 + +parts[1];
  return 0;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}


function tierColor(tier: number, base: string, highlight: string, accent: string): string {
  return tier === 1 ? highlight : tier === 2 ? accent : base;
}
