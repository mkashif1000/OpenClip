/**
 * Thumbnails in one style for every clip: design it once (layout, frame,
 * words, font, colours, picture look), and each clip's thumbnail is drawn
 * from its own frame and title. Drawn on a canvas in the browser, nothing uploaded.
 */

import type { ClipData, ExportSettings } from '@/types';

type Img = CanvasImageSource & { width: number; height: number };

export interface ThumbnailStyle {
  aspect: '9:16' | '16:9' | '1:1' | '4:5';
  /** Which frame: a fixed point in the clip (or the clip's own pick, set in Edit). */
  frame: 'hook' | 'middle' | 'end';
  text: 'title' | 'hook' | 'none';
  font_name: string;
  /** Text size as a share of the thumbnail width (0.06 – 0.16). */
  size: number;
  /** Older looks: capitals on/off. `text_case` wins when set. */
  uppercase: boolean;
  /** Letter case: CAPITALS, Title Case, or as written. */
  text_case?: 'upper' | 'title' | 'original';
  text_color: string;
  /** Colour for the stand-out words (key words, or the last line). */
  accent_color: string;
  /** Which words stand out: the clip's key words, or the whole last line. */
  accent_words?: 'keywords' | 'last_line';
  /** Stand-out words in their colour, or on a box of that colour. */
  accent_style?: 'color' | 'box';
  /** Text colour of stand-out words on a box (default: the text colour). */
  accent_text?: string;
  /** Each line sized to fill the width (a stacked headline). */
  fit_lines?: boolean;
  outline: 'none' | 'thin' | 'thick';
  /** Shadow when there is no outline: soft, hard drop, a glow in the stand-out colour, or none. */
  shadow?: 'soft' | 'drop' | 'glow' | 'none';
  box: 'none' | 'solid' | 'tilted';
  box_color: string;
  position: 'top' | 'middle' | 'lower' | 'bottom';
  overlay: 'none' | 'shade' | 'dark' | 'vignette' | 'fade';
  /** Colour of the picture. */
  grade?: 'none' | 'moody' | 'warm' | 'bw' | 'vivid';
  /** Full picture, or a headline with a picture box above the speaker (on a blurred background). */
  layout?: 'full' | 'panel';
  /** Picture box: its border colour and which moment of the clip it shows. */
  inset_color?: string;
  inset_at?: 'middle' | 'end';
  zoom: number;
  /** Framing of the picture: the point kept in view (0–1). Unset = the face (or the centre). */
  focus_x?: number;
  focus_y?: number;
  /** A small badge in a corner, e.g. "PART 2" or an emoji. */
  badge: string;
  /** The premade look this style started from (for the picker). */
  look_id?: string;
}

export const DEFAULT_THUMB_STYLE: ThumbnailStyle = {
  aspect: '9:16', frame: 'hook', text: 'title', font_name: 'Anton', size: 0.13, uppercase: true, text_case: 'upper',
  text_color: '#FFFFFF', accent_color: '#FFD43B', accent_words: 'keywords', accent_style: 'color', accent_text: undefined,
  fit_lines: false, outline: 'thick', shadow: 'soft', box: 'none', box_color: '#111111',
  position: 'middle', overlay: 'shade', grade: 'none', layout: 'full', inset_color: '#FFD400', inset_at: 'middle',
  zoom: 1.08, badge: '',
};

export const THUMB_PRESETS: Array<{ id: string; label: string; style: Partial<ThumbnailStyle> }> = [
  { id: 'interview-tag', label: 'Interview tag', style: {
    font_name: 'Inter', size: 0.1, uppercase: false, text_case: 'title', text_color: '#F2F2F2', accent_color: '#E0362F',
    accent_words: 'last_line', accent_style: 'box', outline: 'none', shadow: 'soft', position: 'lower', overlay: 'fade', grade: 'moody', zoom: 1.12 } },
  { id: 'story-panel', label: 'Story panel', style: {
    font_name: 'Anton', size: 0.12, text_case: 'upper', accent_color: '#FF1E1E', accent_words: 'last_line', fit_lines: true,
    outline: 'thick', position: 'top', overlay: 'none', grade: 'warm', layout: 'panel', inset_color: '#FFD400', zoom: 1.2 } },
  { id: 'documentary', label: 'Documentary', style: {
    font_name: 'Playfair Display', size: 0.095, uppercase: false, text_case: 'title', accent_color: '#E5484D',
    outline: 'none', shadow: 'soft', position: 'lower', overlay: 'vignette', grade: 'bw', zoom: 1.1 } },
  { id: 'neon', label: 'Neon night', style: {
    font_name: 'Montserrat', size: 0.1, text_case: 'upper', accent_color: '#22D3EE', outline: 'none', shadow: 'glow',
    position: 'middle', overlay: 'dark', grade: 'moody' } },
  { id: 'tape', label: 'Yellow tape', style: {
    font_name: 'Bebas Neue', size: 0.13, text_case: 'upper', accent_color: '#FFD400', accent_style: 'box', accent_text: '#111111',
    outline: 'none', shadow: 'drop', position: 'bottom', overlay: 'fade', grade: 'vivid' } },
  { id: 'two-tone', label: 'Two-tone stack', style: {
    font_name: 'Anton', size: 0.12, text_case: 'upper', accent_color: '#FFD43B', accent_words: 'last_line', fit_lines: true,
    outline: 'thick', position: 'top', overlay: 'shade', grade: 'vivid' } },
  { id: 'bold', label: 'Bold yellow', style: {} },
  { id: 'boxed', label: 'Boxed', style: { font_name: 'Montserrat', box: 'solid', box_color: '#FFFFFF', text_color: '#111111', accent_color: '#E11D48', outline: 'none', size: 0.085, position: 'bottom', overlay: 'none' } },
  { id: 'tilted', label: 'Tilted sticker', style: { font_name: 'Bangers', box: 'tilted', box_color: '#E11D48', text_color: '#FFFFFF', accent_color: '#FFD43B', outline: 'none', size: 0.1, position: 'top', overlay: 'none', uppercase: true } },
  { id: 'clean', label: 'Clean', style: { font_name: 'Inter', uppercase: false, text_case: 'original', size: 0.08, outline: 'none', overlay: 'dark', position: 'bottom', accent_color: '#60A5FA' } },
  { id: 'news', label: 'News', style: { font_name: 'Oswald', box: 'solid', box_color: '#B91C1C', text_color: '#FFFFFF', accent_color: '#FDE047', outline: 'none', size: 0.075, position: 'bottom', overlay: 'vignette', badge: 'BREAKING' } },
];

/** A premade look on top of the defaults, keeping the shape and frame you chose. */
export function presetStyle(id: string, keep: Pick<ThumbnailStyle, 'aspect' | 'frame'>): ThumbnailStyle {
  const p = THUMB_PRESETS.find((x) => x.id === id);
  return { ...DEFAULT_THUMB_STYLE, ...keep, ...(p?.style ?? {}), look_id: id };
}

const KEY = 'openclip_thumb_style_v1';
export function savedThumbStyle(): ThumbnailStyle {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<ThumbnailStyle>;
    const s = { ...DEFAULT_THUMB_STYLE, ...raw };
    // Older saved looks only had the capitals switch.
    return raw.text_case ? s : { ...s, text_case: s.uppercase ? 'upper' : 'original' };
  } catch { return { ...DEFAULT_THUMB_STYLE }; }
}
export function saveThumbStyle(s: ThumbnailStyle): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ } }

/** The design in use: the brand kit's, else the look you used last. */
export function activeThumbStyle(exp?: Partial<ExportSettings> | null): ThumbnailStyle {
  return exp?.thumbnail ? { ...DEFAULT_THUMB_STYLE, ...exp.thumbnail } : savedThumbStyle();
}

/** Your own looks, saved by name (on this device). */
export interface SavedThumbLook { id: string; label: string; style: ThumbnailStyle }
const LOOKS_KEY = 'openclip_thumb_looks_v1';
export function savedThumbLooks(): SavedThumbLook[] {
  try { const v = JSON.parse(localStorage.getItem(LOOKS_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function saveThumbLook(label: string, style: ThumbnailStyle): SavedThumbLook[] {
  const id = `mine-${Date.now().toString(36)}`;
  const next = [...savedThumbLooks(), { id, label, style: { ...style, look_id: id } }];
  try { localStorage.setItem(LOOKS_KEY, JSON.stringify(next)); } catch { /* full */ }
  return next;
}
export function removeThumbLook(id: string): SavedThumbLook[] {
  const next = savedThumbLooks().filter((l) => l.id !== id);
  try { localStorage.setItem(LOOKS_KEY, JSON.stringify(next)); } catch { /* full */ }
  return next;
}

/** A stand-in picture for previews without a video (the brand kit): a lit backdrop and a speaker's silhouette. */
let sample: HTMLCanvasElement | null = null;
export function sampleFrame(): HTMLCanvasElement {
  if (sample) return sample;
  const c = document.createElement('canvas');
  c.width = 1280; c.height = 720;
  const x = c.getContext('2d')!;
  const bg = x.createRadialGradient(900, 220, 40, 640, 360, 900);
  bg.addColorStop(0, '#8a5a2b'); bg.addColorStop(0.45, '#3a2a1e'); bg.addColorStop(1, '#0d0b0a');
  x.fillStyle = bg; x.fillRect(0, 0, 1280, 720);
  x.fillStyle = '#c69a74';
  x.beginPath(); x.ellipse(640, 300, 105, 132, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#2d3442';
  x.beginPath(); x.moveTo(400, 720); x.quadraticCurveTo(420, 470, 640, 450); x.quadraticCurveTo(860, 470, 880, 720); x.fill();
  sample = c;
  return c;
}
export const SAMPLE_CLIP: ClipData = {
  clip_id: 'thumb-sample', index: 1, title: 'Your Clip Title Goes Right Here', start_time: 0, end_time: 30, duration: 30,
  keywords: ['title'], score: 0, status: 'pending', edits: { autoFocus: { x: 0.5, y: 0.4 } },
} as unknown as ClipData;

/**
 * Download sizes per shape, as each platform asks for them:
 * 9:16 = TikTok, Reels and Shorts covers (1080×1920), 16:9 = YouTube (1280×720),
 * 1:1 = square posts (1080×1080), 4:5 = feed posts (1080×1350). The number is the long side.
 */
export const EXPORT_LONG: Record<ThumbnailStyle['aspect'], number> = { '9:16': 1920, '16:9': 1280, '1:1': 1080, '4:5': 1350 };
export const SHAPE_USE: Record<ThumbnailStyle['aspect'], string> = {
  '9:16': 'TikTok, Reels and Shorts covers', '16:9': 'YouTube videos', '1:1': 'Square posts', '4:5': 'Instagram and Facebook feed posts',
};

export function thumbSize(aspect: ThumbnailStyle['aspect'], long = 1280): { w: number; h: number } {
  const [a, b] = aspect.split(':').map(Number);
  return a >= b ? { w: long, h: Math.round((long * b) / a) } : { w: Math.round((long * a) / b), h: long };
}

/** Source second for a clip's thumbnail frame. */
export function thumbTime(clip: ClipData, style: ThumbnailStyle): number {
  const own = clip.edits?.thumbAt;
  if (own != null && own >= clip.start_time && own <= clip.end_time) return own;
  const d = clip.end_time - clip.start_time;
  return clip.start_time + (style.frame === 'middle' ? d / 2 : style.frame === 'end' ? Math.max(0, d - 1.5) : Math.min(2, d * 0.25));
}

/** Source second for the picture box (panel layout). */
export function insetTime(clip: ClipData, style: ThumbnailStyle): number {
  const own = clip.edits?.thumbInsetAt;
  if (own != null && own >= clip.start_time && own <= clip.end_time) return own;
  const d = clip.end_time - clip.start_time;
  return clip.start_time + d * (style.inset_at === 'end' ? 0.82 : 0.55);
}

const caseOf = (s: ThumbnailStyle) => s.text_case ?? (s.uppercase ? 'upper' : 'original');
const titleCase = (t: string) => t.replace(/(^|[\s\-–—/"“(])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

export function thumbText(clip: ClipData, style: ThumbnailStyle): string {
  if (style.text === 'none') return '';
  const own = clip.edits?.thumbText?.trim();
  const t = own ? own : style.text === 'hook' ? (clip.hook_text || clip.edits?.customTitle || clip.title) : (clip.edits?.customTitle || clip.title || clip.hook_text || '');
  const c = caseOf(style);
  return (c === 'upper' ? t.toUpperCase() : c === 'title' ? titleCase(t) : t).trim();
}

type Ctx = CanvasRenderingContext2D;

function greedy(ctx: Ctx, words: string[], maxW: number): string[][] {
  const lines: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    const test = [...cur, w].join(' ');
    if (cur.length && ctx.measureText(test).width > maxW) { lines.push(cur); cur = [w]; } else cur.push(w);
  }
  if (cur.length) lines.push(cur);
  return lines;
}
/** The narrowest wrap that fits in `n` lines (a stacked headline: 2 lines, 3 for long titles). */
function wrapInto(ctx: Ctx, words: string[], n: number): string[][] {
  let lo = 1, hi = ctx.measureText(words.join(' ')).width + 1, best = [words];
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const l = greedy(ctx, words, mid);
    if (l.length <= n) { best = l; hi = mid; } else lo = mid;
  }
  return best;
}
/** Same number of lines as a plain wrap, but with lines of even length (no lonely last word). */
function wrap(ctx: Ctx, words: string[], maxW: number): string[][] {
  const base = greedy(ctx, words, maxW);
  if (base.length < 2) return base;
  let lo = maxW * 0.4, hi = maxW, best = base;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const l = greedy(ctx, words, mid);
    if (l.length <= base.length) { best = l; hi = mid; } else lo = mid;
  }
  return best;
}

const GRADES: Record<string, string> = {
  moody: 'saturate(0.72) contrast(1.12) brightness(0.8)',
  warm: 'sepia(0.32) saturate(1.3) contrast(1.05) brightness(0.95)',
  bw: 'grayscale(1) contrast(1.22) brightness(0.88)',
  vivid: 'saturate(1.35) contrast(1.1)',
};
const canFilter = (ctx: Ctx) => 'filter' in ctx;

/** Cover-crop `img` into the rect, keeping the point (fx, fy) at (ax, ay) of the rect when it can. */
function drawCover(ctx: Ctx, img: Img, x: number, y: number, w: number, h: number, zoom: number, fx: number, fy: number, ax = 0.5, ay = 0.5) {
  const k = Math.max(w / img.width, h / img.height) * Math.max(1, zoom);
  const dw = img.width * k, dh = img.height * k;
  const dx = Math.min(0, Math.max(w - dw, w * ax - fx * dw)), dy = Math.min(0, Math.max(h - dh, h * ay - fy * dh));
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.drawImage(img, x + dx, y + dy, dw, dh);
  ctx.restore();
}

/**
 * Draw one thumbnail. `frame` is an image of the source at the chosen time
 * (any size); it's cover-cropped to the thumbnail shape. `inset` is the
 * picture-box frame for the panel layout (the main frame is used when absent).
 */
export async function drawThumbnail(canvas: HTMLCanvasElement, frame: Img, clip: ClipData, style: ThumbnailStyle, long = 1280, inset?: Img | null): Promise<void> {
  const { w, h } = thumbSize(style.aspect, long);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const { ensureFontsLoaded } = await import('@viral-clipper/shared/rendering/fontLoader');
  const { fontStack, isSingleWeightFont } = await import('@viral-clipper/shared/rendering/fonts');
  await ensureFontsLoaded([style.font_name, 'Inter']).catch(() => {});

  const fx = style.focus_x ?? clip.edits?.autoFocus?.x ?? 0.5, fy = style.focus_y ?? clip.edits?.autoFocus?.y ?? 0.5;
  const grade = style.grade && style.grade !== 'none' && canFilter(ctx) ? GRADES[style.grade] : '';
  const panel = style.layout === 'panel';
  const wide = w > h;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);

  if (!panel) {
    ctx.filter = grade || 'none';
    drawCover(ctx, frame, 0, 0, w, h, style.zoom, fx, fy);
    ctx.filter = 'none';
  } else {
    // Blurred, darkened copy as the background…
    ctx.filter = `${grade} blur(${Math.round(w * 0.03)}px) brightness(0.75)`.trim();
    drawCover(ctx, frame, -w * 0.05, -h * 0.05, w * 1.1, h * 1.1, 1, fx, fy);
    ctx.filter = 'none';
    // …and the speaker, pushed down (or to the side) so the headline and the picture box fit above.
    const sub = document.createElement('canvas');
    sub.width = w; sub.height = h;
    const sc = sub.getContext('2d')!;
    sc.filter = grade || 'none';
    const k = Math.max(wide ? h / frame.height : w / frame.width, (h * 0.62) / frame.height) * Math.max(1, style.zoom);
    const dw = frame.width * k, dh = frame.height * k;
    const ax = wide ? 0.27 : 0.5, ay = wide ? 0.55 : 0.7;
    let dx = w * ax - fx * dw, dy = h * ay - fy * dh;
    dx = wide ? Math.min(0, dx) : Math.min(0, Math.max(w - dw, dx));
    if (dy + dh < h) dy = h - dh;
    sc.drawImage(frame, dx, dy, dw, dh);
    // Soft edge where the picture starts, blending into the background.
    sc.filter = 'none';
    sc.globalCompositeOperation = 'destination-in';
    const g = wide ? sc.createLinearGradient(dx + dw - w * 0.12, 0, dx + dw, 0) : sc.createLinearGradient(0, Math.max(0, dy), 0, Math.max(0, dy) + h * 0.14);
    if (wide) { g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); } else { g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); }
    sc.fillStyle = g; sc.fillRect(0, 0, w, h);
    ctx.drawImage(sub, 0, 0);
  }

  if (style.overlay === 'dark') { ctx.fillStyle = 'rgba(0,0,0,0.38)'; ctx.fillRect(0, 0, w, h); }
  if (style.overlay === 'fade') {
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, 0, w, h);
    const gr = ctx.createLinearGradient(0, h * 0.32, 0, h);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0.9)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
  }
  if (style.overlay === 'shade' || style.overlay === 'vignette') {
    const top = style.position === 'top';
    const g = style.overlay === 'shade'
      ? (() => { const y0 = top ? 0 : h, y1 = top ? h * 0.6 : h * 0.35; const gr = ctx.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, 'rgba(0,0,0,0.72)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); return gr; })()
      : (() => { const gr = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.7)'); return gr; })();
    if (style.overlay === 'shade' && style.position === 'middle') {
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 0, w, h);
    } else { ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
  }

  // ── Words ──
  const text = thumbText(clip, style);
  const textW = panel && wide ? w * 0.44 : w * 0.86;
  let textBottom = panel ? h * 0.04 : 0;
  if (text) {
    const fs = Math.round(w * style.size * (panel && wide ? 0.5 : 1));
    // Single-weight display fonts (Anton, Bangers…) are never faux-bolded.
    const bold = isSingleWeightFont(style.font_name) ? '' : '800 ';
    const fontAt = (px: number) => `${bold}${px}px ${fontStack(style.font_name)}`;
    ctx.font = fontAt(fs);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const paras = text.split(/\n+/).map((p) => p.split(/\s+/).filter(Boolean)).filter((p) => p.length);
    const words = paras.flat();
    const lines = (paras.length > 1
      ? paras.flatMap((p) => (style.fit_lines ? [p] : wrap(ctx, p, textW)))
      : style.fit_lines ? wrapInto(ctx, words, words.length <= 7 ? Math.min(2, words.length) : 3) : wrap(ctx, words, textW)).slice(0, 5);
    const shown = lines.reduce((n, l) => n + l.length, 0);
    // Stand-out words: the last line, or the clip's key words (else the last word).
    const accentIdx = new Set<number>();
    if (style.accent_words === 'last_line' && lines.length > 1) {
      for (let i = shown - lines[lines.length - 1].length; i < shown; i++) accentIdx.add(i);
    } else {
      const keys = new Set((clip.keywords ?? []).map((x) => x.toLowerCase()));
      words.forEach((wd, i) => { if (i < shown && keys.has(wd.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''))) accentIdx.add(i); });
      if (!accentIdx.size && shown > 1) accentIdx.add(shown - 1);
    }
    // Per-line size: fit each line to the width, or all the same.
    const sizes = lines.map((line) => {
      if (!style.fit_lines) return fs;
      ctx.font = fontAt(fs);
      const lw = ctx.measureText(line.join(' ')).width;
      return Math.max(fs * 0.5, Math.min(fs * 2.2, fs * (textW / Math.max(1, lw))));
    });
    const lhOf = (s: number) => s * (style.fit_lines ? 0.98 : 1.1);
    // A stacked headline stays a headline: at most about a fifth of the picture in the panel layout.
    const maxBlock = h * (panel ? (wide ? 0.4 : h >= w * 1.5 ? 0.2 : 0.27) : 0.34);
    const raw = sizes.reduce((a, s) => a + lhOf(s), 0);
    if (raw > maxBlock) for (let i = 0; i < sizes.length; i++) sizes[i] *= maxBlock / raw;
    for (let i = 0; i < sizes.length; i++) sizes[i] = Math.round(sizes[i]);
    const blockH = sizes.reduce((a, s) => a + lhOf(s), 0);
    const cy = panel ? h * 0.035 + blockH / 2
      : style.position === 'top' ? h * 0.1 + blockH / 2
      : style.position === 'bottom' ? h * 0.88 - blockH / 2
      : style.position === 'lower' ? h * 0.62
      : h / 2;
    const left = panel && wide ? w * 0.05 : (w - textW) / 2;
    const align = panel && wide ? 'left' : 'center';
    const boxAccent = style.accent_style === 'box';
    let y = cy - blockH / 2;
    let wi = 0;
    lines.forEach((line, li) => {
      const s = sizes[li];
      const lh = lhOf(s);
      ctx.font = fontAt(s);
      const space = ctx.measureText(' ').width;
      const widths = line.map((wd) => ctx.measureText(wd).width);
      const lw = widths.reduce((a, b) => a + b, 0) + space * (line.length - 1);
      const x0 = align === 'left' ? left : (w - lw) / 2;
      const yc = y + lh / 2;
      // A box behind the whole line (Boxed, Tilted sticker, News).
      if (style.box !== 'none') {
        ctx.save();
        const pad = s * 0.22;
        if (style.box === 'tilted') { ctx.translate(w / 2, yc); ctx.rotate((li % 2 ? 1.5 : -2) * Math.PI / 180); ctx.translate(-w / 2, -yc); }
        ctx.fillStyle = style.box_color;
        ctx.beginPath(); ctx.roundRect(x0 - pad, yc - lh / 2 + s * 0.02, lw + pad * 2, lh * 0.98, s * 0.12); ctx.fill();
        ctx.restore();
      }
      // A box of the stand-out colour behind each run of stand-out words.
      if (boxAccent) {
        let x = x0, runStart = -1, runEnd = 0;
        const flush = () => {
          if (runStart < 0) return;
          const padX = s * 0.14, top = yc - s * 0.56, bh = s * 1.1;
          ctx.fillStyle = style.accent_color;
          ctx.fillRect(runStart - padX, top, runEnd - runStart + padX * 2, bh);
          runStart = -1;
        };
        line.forEach((_, k) => {
          if (accentIdx.has(wi + k)) { if (runStart < 0) runStart = x; runEnd = x + widths[k]; } else flush();
          x += widths[k] + space;
        });
        flush();
      }
      let x = x0;
      line.forEach((word, k) => {
        const isAccent = accentIdx.has(wi);
        const onBox = boxAccent && isAccent;
        const fill = onBox ? (style.accent_text || style.text_color) : isAccent ? style.accent_color : style.text_color;
        ctx.save();
        if (style.outline !== 'none' && !onBox) {
          ctx.lineJoin = 'round';
          ctx.lineWidth = s * (style.outline === 'thick' ? 0.16 : 0.07);
          ctx.strokeStyle = '#000';
          ctx.strokeText(word, x, yc);
        } else if (style.box === 'none' && !onBox) {
          const sh = style.shadow ?? 'soft';
          if (sh === 'soft') { ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = s * 0.18; }
          if (sh === 'drop') { ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowOffsetX = s * 0.05; ctx.shadowOffsetY = s * 0.06; }
          if (sh === 'glow') {
            ctx.shadowColor = style.accent_color; ctx.shadowBlur = s * 0.45;
            ctx.fillStyle = fill; ctx.fillText(word, x, yc);
          }
        }
        ctx.fillStyle = fill;
        ctx.fillText(word, x, yc);
        ctx.restore();
        x += widths[k] + space;
        wi++;
      });
      y += lh;
    });
    textBottom = cy + blockH / 2;
  }

  // ── Picture box (panel layout) ──
  if (panel) {
    const src = inset ?? frame;
    const gap = h * 0.018;
    const bw = wide ? w * 0.42 : w * 0.86;
    const bx = wide ? w * 0.53 : (w - bw) / 2;
    const by = textBottom + gap;
    const bh = wide ? Math.max(h * 0.25, h * 0.93 - by) : Math.max(h * 0.16, Math.min(h * 0.27, h * 0.5 - by));
    const line = Math.max(2, Math.round(w * (wide ? 0.005 : 0.008)));
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = w * 0.02;
    ctx.fillStyle = style.inset_color || '#FFD400';
    ctx.fillRect(bx - line, by - line, bw + line * 2, bh + line * 2);
    ctx.restore();
    ctx.filter = grade || 'none';
    drawCover(ctx, src, bx, by, bw, bh, 1, 0.5, 0.45);
    ctx.filter = 'none';
  }

  if (style.badge.trim()) {
    const bs = Math.round(w * 0.045);
    ctx.font = `800 ${bs}px ${fontStack('Inter')}`;
    const t = style.badge.trim().toUpperCase();
    const bw = ctx.measureText(t).width + bs * 1.2;
    // Top-left, unless the words sit at the top: then bottom-left, clear of them.
    const bx = w * 0.05, by = (style.position === 'top' || panel) && text ? h * 0.96 - bs * 1.7 : h * 0.04;
    ctx.fillStyle = style.box !== 'none' ? style.box_color : style.accent_color;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bs * 1.7, bs * 0.35); ctx.fill();
    ctx.fillStyle = style.box !== 'none' ? style.text_color : '#111';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(t, bx + bs * 0.6, by + bs * 0.86);
  }
}

/** A frame of the source as an image: up to 1280 px wide for previews, full quality from the original for downloads. */
export async function frameImage(videoId: string, sec: number, full = false): Promise<ImageBitmap> {
  const { getClipThumbnail } = await import('./thumbnails');
  const url = full ? await getClipThumbnail(videoId, sec, 3840, { quality: 0.95, original: true }) : await getClipThumbnail(videoId, sec, 1280);
  return createImageBitmap(await (await fetch(url)).blob());
}

/** Your own picture for the picture box, when the clip has one. */
export async function insetImage(clip: ClipData): Promise<ImageBitmap | null> {
  const src = clip.edits?.thumbInsetImage;
  if (!src) return null;
  try { return await createImageBitmap(await (await fetch(src)).blob()); } catch { return null; }
}

/** A picked file as a small JPEG data URL (long side 1280), to keep with the clip. */
export async function pictureToDataUrl(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  try {
    const k = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally { img.close(); }
}

/** The finished thumbnail as a JPEG. */
export async function renderThumbnail(videoId: string, clip: ClipData, style: ThumbnailStyle, long = EXPORT_LONG[style.aspect]): Promise<Blob> {
  const img = await frameImage(videoId, thumbTime(clip, style), true);
  const inset = style.layout === 'panel'
    ? (await insetImage(clip)) ?? await frameImage(videoId, insetTime(clip, style), true).catch(() => null) : null;
  const canvas = document.createElement('canvas');
  try { await drawThumbnail(canvas, img, clip, style, long, inset); } finally { img.close(); inset?.close(); }
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t make the image.'))), 'image/jpeg', 0.92));
}
