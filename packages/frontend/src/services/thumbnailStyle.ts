/**
 * Thumbnails in one style for every clip: design it once (frame, words,
 * font, colours, overlay), and each clip's thumbnail is drawn from its own
 * frame and title. Drawn on a canvas in the browser, nothing uploaded.
 */

import type { ClipData } from '@/types';

export interface ThumbnailStyle {
  aspect: '9:16' | '16:9' | '1:1' | '4:5';
  /** Which frame: a fixed point in the clip (or the clip's own pick, set in Edit). */
  frame: 'hook' | 'middle' | 'end';
  text: 'title' | 'hook' | 'none';
  font_name: string;
  /** Text size as a share of the thumbnail width (0.06 – 0.16). */
  size: number;
  uppercase: boolean;
  text_color: string;
  /** Colour for the important words (keywords, or the last word). */
  accent_color: string;
  outline: 'none' | 'thin' | 'thick';
  box: 'none' | 'solid' | 'tilted';
  box_color: string;
  position: 'top' | 'middle' | 'bottom';
  overlay: 'none' | 'shade' | 'dark' | 'vignette';
  zoom: number;
  /** Framing of the picture: the point kept in view (0–1). Unset = the face (or the centre). */
  focus_x?: number;
  focus_y?: number;
  /** A small badge in a corner, e.g. "PART 2" or an emoji. */
  badge: string;
}

export const DEFAULT_THUMB_STYLE: ThumbnailStyle = {
  aspect: '9:16', frame: 'hook', text: 'title', font_name: 'Anton', size: 0.13, uppercase: true,
  text_color: '#FFFFFF', accent_color: '#FFD43B', outline: 'thick', box: 'none', box_color: '#111111',
  position: 'middle', overlay: 'shade', zoom: 1.08, badge: '',
};

export const THUMB_PRESETS: Array<{ id: string; label: string; style: Partial<ThumbnailStyle> }> = [
  { id: 'bold', label: 'Bold yellow', style: {} },
  { id: 'boxed', label: 'Boxed', style: { font_name: 'Montserrat', box: 'solid', box_color: '#FFFFFF', text_color: '#111111', accent_color: '#E11D48', outline: 'none', size: 0.085, position: 'bottom', overlay: 'none' } },
  { id: 'tilted', label: 'Tilted sticker', style: { font_name: 'Bangers', box: 'tilted', box_color: '#E11D48', text_color: '#FFFFFF', accent_color: '#FFD43B', outline: 'none', size: 0.1, position: 'top', overlay: 'none', uppercase: true } },
  { id: 'clean', label: 'Clean', style: { font_name: 'Inter', uppercase: false, size: 0.08, outline: 'none', overlay: 'dark', position: 'bottom', accent_color: '#60A5FA' } },
  { id: 'news', label: 'News', style: { font_name: 'Oswald', box: 'solid', box_color: '#B91C1C', text_color: '#FFFFFF', accent_color: '#FDE047', outline: 'none', size: 0.075, position: 'bottom', overlay: 'vignette', badge: 'BREAKING' } },
];

const KEY = 'openclip_thumb_style_v1';
export function savedThumbStyle(): ThumbnailStyle {
  try { return { ...DEFAULT_THUMB_STYLE, ...(JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<ThumbnailStyle>) }; }
  catch { return { ...DEFAULT_THUMB_STYLE }; }
}
export function saveThumbStyle(s: ThumbnailStyle): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ } }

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

export function thumbText(clip: ClipData, style: ThumbnailStyle): string {
  if (style.text === 'none') return '';
  const t = style.text === 'hook' ? (clip.hook_text || clip.edits?.customTitle || clip.title) : (clip.edits?.customTitle || clip.title || clip.hook_text || '');
  return (style.uppercase ? t.toUpperCase() : t).trim();
}

function wrap(ctx: CanvasRenderingContext2D, words: string[], maxW: number): string[][] {
  const lines: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    const test = [...cur, w].join(' ');
    if (cur.length && ctx.measureText(test).width > maxW) { lines.push(cur); cur = [w]; } else cur.push(w);
  }
  if (cur.length) lines.push(cur);
  return lines;
}

/**
 * Draw one thumbnail. `frame` is an image of the source at the chosen time
 * (any size); it's cover-cropped to the thumbnail shape.
 */
export async function drawThumbnail(canvas: HTMLCanvasElement, frame: CanvasImageSource & { width: number; height: number }, clip: ClipData, style: ThumbnailStyle, long = 1280): Promise<void> {
  const { w, h } = thumbSize(style.aspect, long);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const { ensureFontsLoaded } = await import('@viral-clipper/shared/rendering/fontLoader');
  const { fontStack, isSingleWeightFont } = await import('@viral-clipper/shared/rendering/fonts');
  await ensureFontsLoaded([style.font_name]).catch(() => {});

  // Frame: cover-crop, centred, with a little zoom.
  // Frame: cover-crop around the chosen point (the face by default), zoomed.
  const k = Math.max(w / frame.width, h / frame.height) * Math.max(1, style.zoom);
  const dw = frame.width * k, dh = frame.height * k;
  const fx = style.focus_x ?? clip.edits?.autoFocus?.x ?? 0.5, fy = style.focus_y ?? clip.edits?.autoFocus?.y ?? 0.5;
  const dx = Math.min(0, Math.max(w - dw, w / 2 - fx * dw)), dy = Math.min(0, Math.max(h - dh, h / 2 - fy * dh));
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(frame, dx, dy, dw, dh);

  if (style.overlay === 'dark') { ctx.fillStyle = 'rgba(0,0,0,0.38)'; ctx.fillRect(0, 0, w, h); }
  if (style.overlay === 'shade' || style.overlay === 'vignette') {
    const g = style.overlay === 'shade'
      ? (() => { const y0 = style.position === 'top' ? 0 : h, y1 = style.position === 'top' ? h * 0.6 : h * 0.35; const gr = ctx.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, 'rgba(0,0,0,0.72)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); return gr; })()
      : (() => { const gr = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.7)'); return gr; })();
    if (style.overlay === 'shade' && style.position === 'middle') {
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 0, w, h);
    } else { ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); }
  }

  const text = thumbText(clip, style);
  if (text) {
    const fs = Math.round(w * style.size);
    // Single-weight display fonts (Anton, Bangers…) are never faux-bolded.
    const bold = isSingleWeightFont(style.font_name) ? '' : '800 ';
    ctx.font = `${bold}${fs}px ${fontStack(style.font_name)}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const words = text.split(/\s+/).filter(Boolean);
    const lines = wrap(ctx, words, w * 0.86).slice(0, 4);
    const keys = new Set((clip.keywords ?? []).map((x) => x.toLowerCase()));
    const accentIdx = new Set<number>();
    words.forEach((wd, i) => { if (keys.has(wd.toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''))) accentIdx.add(i); });
    if (!accentIdx.size && words.length > 1) accentIdx.add(words.length - 1);
    const lh = fs * 1.08;
    const blockH = lines.length * lh;
    const cy = style.position === 'top' ? h * 0.12 + blockH / 2 : style.position === 'bottom' ? h * 0.86 - blockH / 2 : h / 2;
    let wi = 0;
    lines.forEach((line, li) => {
      const s = line.join(' ');
      const lw = ctx.measureText(s).width;
      const x0 = (w - lw) / 2;
      const y = cy - blockH / 2 + lh * (li + 0.5);
      if (style.box !== 'none') {
        ctx.save();
        const pad = fs * 0.22;
        if (style.box === 'tilted') { ctx.translate(w / 2, y); ctx.rotate((li % 2 ? 1.5 : -2) * Math.PI / 180); ctx.translate(-w / 2, -y); }
        ctx.fillStyle = style.box_color;
        const r = fs * 0.12, bx = x0 - pad, by = y - lh / 2 + fs * 0.02, bw = lw + pad * 2, bh = lh * 0.98;
        ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, r); ctx.fill();
        ctx.restore();
      }
      let x = x0;
      for (const word of line) {
        const isAccent = accentIdx.has(wi);
        const ww = ctx.measureText(word).width;
        if (style.outline !== 'none') {
          ctx.lineJoin = 'round';
          ctx.lineWidth = fs * (style.outline === 'thick' ? 0.16 : 0.07);
          ctx.strokeStyle = '#000';
          ctx.strokeText(word, x, y);
        } else if (style.box === 'none') {
          ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = fs * 0.15;
        }
        ctx.fillStyle = isAccent ? style.accent_color : style.text_color;
        ctx.fillText(word, x, y);
        ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
        x += ww + ctx.measureText(' ').width;
        wi++;
      }
    });
  }

  if (style.badge.trim()) {
    const bs = Math.round(w * 0.045);
    ctx.font = `800 ${bs}px ${fontStack('Inter')}`;
    const t = style.badge.trim().toUpperCase();
    const bw = ctx.measureText(t).width + bs * 1.2;
    // Top-left, unless the words sit at the top: then bottom-left, clear of them.
    const bx = w * 0.05, by = style.position === 'top' && text ? h * 0.96 - bs * 1.7 : h * 0.04;
    ctx.fillStyle = style.box !== 'none' ? style.box_color : style.accent_color;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bs * 1.7, bs * 0.35); ctx.fill();
    ctx.fillStyle = style.box !== 'none' ? style.text_color : '#111';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, bx + bs * 0.6, by + bs * 0.86);
  }
}

/** A frame of the source as an image (full width up to 1280 px). */
export async function frameImage(videoId: string, sec: number): Promise<ImageBitmap> {
  const { getClipThumbnail } = await import('./thumbnails');
  const url = await getClipThumbnail(videoId, sec, 1280);
  return createImageBitmap(await (await fetch(url)).blob());
}

/** The finished thumbnail as a JPEG. */
export async function renderThumbnail(videoId: string, clip: ClipData, style: ThumbnailStyle, long = 1280): Promise<Blob> {
  const img = await frameImage(videoId, thumbTime(clip, style));
  const canvas = document.createElement('canvas');
  try { await drawThumbnail(canvas, img, clip, style, long); } finally { img.close(); }
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t make the image.'))), 'image/jpeg', 0.9));
}
