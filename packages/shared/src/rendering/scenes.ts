/**
 * Generated B-roll scenes, drawn the same way by the preview and the export:
 *  - post: a recreated social post (X style) on white; the camera zooms in and
 *    a yellow highlighter sweeps the chosen phrases at their moment.
 *  - map: a dark map with the country filled red, optional pins and labels.
 * Plus the "big word behind the subject" treatment for photos.
 *
 * Everything is a pure function of `t` (seconds since the piece started).
 */

import { fontStack } from './fonts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface SceneRect { x: number; y: number; w: number; h: number }

export interface PostScene {
  type: 'post';
  name: string;
  handle: string;
  date?: string;
  text: string;
  verified?: boolean;
  /** Phrases to highlight; `at` = seconds after the piece starts (auto-spread when absent). */
  highlights?: Array<{ phrase: string; at?: number; dur?: number }>;
}

export interface MapScene {
  type: 'map';
  /** Big label (the country name). */
  title: string;
  /** Land outlines and the highlighted country, as rings of [x, y] in 0..1 of the view. */
  land: number[][][];
  target: number[][][];
  pins?: Array<{ name: string; x: number; y: number }>;
}

export type Scene = PostScene | MapScene;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);

export function drawScene(ctx: Ctx, scene: Scene, t: number, dur: number, rect: SceneRect): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.w, rect.h);
  ctx.clip();
  if (scene.type === 'post') drawPost(ctx, scene, t, dur, rect);
  else drawMap(ctx, scene, t, dur, rect);
  ctx.restore();
}

// ─── Post ────────────────────────────────────────────────────────────────

interface Word { text: string; x: number; y: number; w: number; line: number }

function layoutPost(ctx: Ctx, s: PostScene, rect: SceneRect) {
  const W = rect.w;
  const pad = W * 0.06;
  const cardW = W - pad * 2;
  const body = Math.round(W * 0.05);
  const lh = body * 1.32;
  ctx.font = `400 ${body}px ${fontStack('Inter')}`;
  const words: Word[] = [];
  let x = 0, line = 0;
  const space = ctx.measureText(' ').width;
  for (const raw of s.text.split(/\s+/).filter(Boolean)) {
    const w = ctx.measureText(raw).width;
    if (x > 0 && x + w > cardW) { x = 0; line++; }
    words.push({ text: raw, x, y: line * lh, w, line });
    x += w + space;
  }
  const headH = W * 0.13;
  const textH = (line + 1) * lh;
  const cardH = headH + textH + W * 0.04;
  const top = rect.y + (rect.h - cardH) / 2;
  return { pad, cardW, body, lh, words, headH, top, left: rect.x + pad, cardH };
}

function phraseSpans(words: Word[], phrase: string): Word[] {
  const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
  const target = phrase.split(/\s+/).map(norm).filter(Boolean);
  if (!target.length) return [];
  for (let i = 0; i + target.length <= words.length; i++) {
    let ok = true;
    for (let k = 0; k < target.length; k++) if (norm(words[i + k].text) !== target[k]) { ok = false; break; }
    if (ok) return words.slice(i, i + target.length);
  }
  return [];
}

function drawPost(ctx: Ctx, s: PostScene, t: number, dur: number, rect: SceneRect): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const L = layoutPost(ctx, s, rect);
  const hl = (s.highlights ?? []).filter((h) => h.phrase.trim());
  const timed = hl.map((h, i) => ({ ...h, at: h.at ?? 0.7 + (i * Math.max(0.6, dur - 1.4)) / Math.max(1, hl.length), d: h.dur ?? 0.7 }));
  // Camera: hold, then zoom in toward the phrase being highlighted.
  const zoom = 1 + 1.25 * easeInOut(clamp01((t - 0.45) / Math.max(0.8, dur * 0.55)));
  let fx = L.left + L.cardW * 0.35, fy = L.top + L.headH + L.lh;
  const active = [...timed].reverse().find((h) => t >= h.at - 0.4) ?? timed[0];
  if (active) {
    const span = phraseSpans(L.words, active.phrase);
    if (span.length) {
      const p = clamp01((t - active.at) / active.d);
      const a = span[0], b = span[span.length - 1];
      fx = L.left + a.x + (b.x + b.w - a.x) * Math.max(0.3, p);
      fy = L.top + L.headH + (a.y + b.y) / 2 + L.body * 0.6;
    }
  }
  // Keep the zoomed view inside the card horizontally.
  const halfW = rect.w / 2 / zoom;
  fx = Math.min(Math.max(fx, rect.x + halfW), rect.x + rect.w - halfW);
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const k = (zoom - 1) / 1.25;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(zoom, zoom);
  ctx.translate(-(cx + (fx - cx) * k), -(cy + (fy - cy) * k));
  ctx.globalAlpha *= easeOut(clamp01(t / 0.35)); // fades up from white

  // Header: avatar, name, badge, handle, X mark.
  const av = rect.w * 0.085;
  const hy = L.top + av * 0.6;
  ctx.fillStyle = '#5B6470';
  ctx.beginPath(); ctx.arc(L.left + av / 2, hy, av / 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(av * 0.5)}px ${fontStack('Inter')}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText((s.name.trim()[0] ?? '?').toUpperCase(), L.left + av / 2, hy + 1);
  ctx.textAlign = 'left';
  const nameSize = Math.round(rect.w * 0.038);
  ctx.font = `700 ${nameSize}px ${fontStack('Inter')}`;
  ctx.fillStyle = '#0F1419';
  const nx = L.left + av + rect.w * 0.025;
  ctx.fillText(s.name, nx, hy - nameSize * 0.55);
  let bx = nx + ctx.measureText(s.name).width + nameSize * 0.3;
  if (s.verified) {
    ctx.fillStyle = '#1D9BF0';
    ctx.beginPath(); ctx.arc(bx + nameSize * 0.45, hy - nameSize * 0.55, nameSize * 0.45, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = Math.max(1, nameSize * 0.12);
    ctx.beginPath(); ctx.moveTo(bx + nameSize * 0.25, hy - nameSize * 0.55); ctx.lineTo(bx + nameSize * 0.4, hy - nameSize * 0.4); ctx.lineTo(bx + nameSize * 0.68, hy - nameSize * 0.75); ctx.stroke();
    bx += nameSize;
  }
  ctx.font = `400 ${Math.round(nameSize * 0.92)}px ${fontStack('Inter')}`;
  ctx.fillStyle = '#536471';
  ctx.fillText(`@${s.handle.replace(/^@/, '')}${s.date ? ` · ${s.date}` : ''}`, nx, hy + nameSize * 0.6);
  ctx.font = `700 ${Math.round(nameSize * 1.2)}px ${fontStack('Inter')}`;
  ctx.fillStyle = '#0F1419';
  ctx.textAlign = 'right';
  ctx.fillText('𝕏', L.left + L.cardW, hy);
  ctx.textAlign = 'left';

  // Highlighter behind the words, sweeping left to right.
  const ty = L.top + L.headH;
  for (const h of timed) {
    const span = phraseSpans(L.words, h.phrase);
    if (!span.length) continue;
    const p = easeOut(clamp01((t - h.at) / h.d));
    if (p <= 0) continue;
    const total = span.reduce((n, w) => n + w.w, 0);
    let left = total * p;
    ctx.fillStyle = 'rgba(255,229,0,0.92)';
    for (let i = 0; i < span.length && left > 0; i++) {
      const w = span[i];
      const next = span[i + 1];
      const gapW = next && next.line === w.line ? next.x - (w.x + w.w) : 0;
      const take = Math.min(left, w.w);
      ctx.fillRect(L.left + w.x - L.body * 0.08, ty + w.y - L.body * 0.12, take + (take >= w.w ? gapW : 0) + L.body * 0.16, L.body * 1.18);
      left -= w.w;
    }
  }
  // Body text.
  ctx.font = `400 ${L.body}px ${fontStack('Inter')}`;
  ctx.fillStyle = '#0F1419';
  ctx.textBaseline = 'top';
  for (const w of L.words) ctx.fillText(w.text, L.left + w.x, ty + w.y);
  ctx.restore();
}

// ─── Map ─────────────────────────────────────────────────────────────────

function ringsPath(ctx: Ctx, rings: number[][][], rect: SceneRect, z: number) {
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  ctx.beginPath();
  for (const ring of rings) {
    ring.forEach(([x, y], i) => {
      const px = cx + (rect.x + x * rect.w - cx) * z, py = cy + (rect.y + y * rect.h - cy) * z;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
  }
}

function drawMap(ctx: Ctx, s: MapScene, t: number, dur: number, rect: SceneRect): void {
  ctx.fillStyle = '#232326';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const z = 1 + 0.08 * clamp01(t / Math.max(1, dur));
  ringsPath(ctx, s.land, rect, z);
  ctx.fillStyle = '#3A3A3E';
  ctx.fill('evenodd');
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = Math.max(1, rect.w * 0.002);
  ctx.stroke();
  const a = easeOut(clamp01(t / 0.45));
  ringsPath(ctx, s.target, rect, z);
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.shadowColor = 'rgba(220,30,30,0.65)';
  ctx.shadowBlur = rect.w * 0.04;
  ctx.fillStyle = '#8E1B1E';
  ctx.fill('evenodd');
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#E04848';
  ctx.lineWidth = Math.max(1.5, rect.w * 0.004);
  ctx.stroke();
  ctx.restore();
  // Centroid of the target for the label.
  let sx = 0, sy = 0, n = 0;
  for (const ring of s.target) for (const [x, y] of ring) { sx += x; sy += y; n++; }
  const cxN = n ? sx / n : 0.5, cyN = n ? sy / n : 0.5;
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const at = (x: number, y: number) => [cx + (rect.x + x * rect.w - cx) * z, cy + (rect.y + y * rect.h - cy) * z];
  // Pins, one after another.
  (s.pins ?? []).forEach((p, i) => {
    const pa = easeOut(clamp01((t - 0.5 - i * 0.25) / 0.3));
    if (pa <= 0) return;
    const [px, py] = at(p.x, p.y);
    const r = rect.w * 0.012;
    const pulse = (t * 1.4 + i * 0.3) % 1;
    ctx.save();
    ctx.globalAlpha *= pa;
    ctx.strokeStyle = `rgba(255,90,90,${(1 - pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, r * 0.4);
    ctx.beginPath(); ctx.arc(px, py, r * (1 + pulse * 2.6), 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    ctx.font = `600 ${Math.round(rect.w * 0.045)}px ${fontStack('Inter')}`;
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = rect.w * 0.01;
    ctx.fillText(p.name.toUpperCase(), px + r * 2.2, py);
    ctx.restore();
  });
  // Country name.
  if (s.title.trim()) {
    const [lx, ly] = at(cxN, cyN);
    ctx.save();
    ctx.globalAlpha *= easeOut(clamp01((t - 0.25) / 0.35));
    ctx.font = `800 ${Math.round(rect.w * 0.11)}px ${fontStack('Inter')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = rect.w * 0.02;
    ctx.fillText(s.title.toUpperCase(), lx, ly + rect.w * 0.08);
    ctx.restore();
  }
}

// ─── Big word behind the subject ─────────────────────────────────────────

type Img = CanvasImageSource & { width: number; height: number };

/**
 * A photo with a huge word set behind the person/object: the photo, then the
 * word, then the photo's foreground (cut out with `mask`) on top. Without a
 * mask the word simply sits over the picture.
 */
export function drawBigWord(ctx: Ctx, img: Img, mask: Img | null, rect: SceneRect, word: string, t: number, kenBurns = 1): void {
  const k = Math.max(rect.w / img.width, rect.h / img.height) * kenBurns;
  const dw = img.width * k, dh = img.height * k;
  const dx = rect.x + (rect.w - dw) / 2, dy = rect.y + (rect.h - dh) / 2;
  ctx.save();
  ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
  ctx.drawImage(img, dx, dy, dw, dh);
  const text = word.trim().toUpperCase();
  if (text) {
    const p = easeOut(clamp01(t / 0.5));
    let size = rect.h * 0.3;
    ctx.font = `400 ${size}px ${fontStack('Anton')}`;
    const tw = ctx.measureText(text).width;
    if (tw > rect.w * 1.05) size *= (rect.w * 1.05) / tw;
    ctx.font = `400 ${size}px ${fontStack('Anton')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha *= 0.92 * p;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(text, rect.x + rect.w / 2, rect.y + rect.h * (0.42 + 0.04 * (1 - p)));
    ctx.globalAlpha = 1;
  }
  if (mask && text) {
    const fg = new OffscreenCanvas(Math.max(1, Math.round(rect.w)), Math.max(1, Math.round(rect.h)));
    const f = fg.getContext('2d')!;
    f.drawImage(img, dx - rect.x, dy - rect.y, dw, dh);
    f.globalCompositeOperation = 'destination-in';
    f.drawImage(mask, dx - rect.x, dy - rect.y, dw, dh);
    ctx.drawImage(fg as unknown as CanvasImageSource, rect.x, rect.y);
  }
  ctx.restore();
}
