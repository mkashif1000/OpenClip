/**
 * Follow anything you point at: a person, a car, a game character.
 *
 * You draw a box around the subject on one frame; this follows it through
 * the clip by matching its look frame to frame (normalised cross-correlation
 * on small grey frames, coarse-to-fine search, slowly updated template), both
 * forward and backward from where you drew it. Runs on this computer; no model
 * to download, so it works for games and cartoons where detectors fail.
 */

export interface TrackBox { x: number; y: number; w: number; h: number } // fractions of the source frame
import type { FollowPath } from '@viral-clipper/shared/rendering/followPath';
export type { FollowPath };

const GW = 192; // working width (px)

interface Gray { t: number; w: number; h: number; px: Float32Array }

function toGray(ctx: CanvasRenderingContext2D, w: number, h: number, t: number): Gray {
  const d = ctx.getImageData(0, 0, w, h).data;
  const px = new Float32Array(w * h);
  for (let i = 0, j = 0; i < px.length; i++, j += 4) px[i] = d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114;
  return { t, w, h, px };
}

/** Normalised cross-correlation of the template at (x, y) in the frame (top-left, px). */
function ncc(f: Gray, tpl: Float32Array, tw: number, th: number, tMean: number, tStd: number, x: number, y: number): number {
  let s = 0, s2 = 0, st = 0;
  const n = tw * th;
  for (let j = 0; j < th; j++) {
    const row = (y + j) * f.w + x;
    const trow = j * tw;
    for (let i = 0; i < tw; i++) {
      const v = f.px[row + i];
      s += v; s2 += v * v; st += v * tpl[trow + i];
    }
  }
  const mean = s / n;
  const std = Math.sqrt(Math.max(1e-6, s2 / n - mean * mean));
  return (st / n - mean * tMean) / (std * tStd);
}

function cut(f: Gray, x: number, y: number, tw: number, th: number): Float32Array {
  const out = new Float32Array(tw * th);
  for (let j = 0; j < th; j++) out.set(f.px.subarray((y + j) * f.w + x, (y + j) * f.w + x + tw), j * tw);
  return out;
}
const stats = (a: Float32Array) => {
  let s = 0, s2 = 0;
  for (const v of a) { s += v; s2 += v * v; }
  const m = s / a.length;
  return { mean: m, std: Math.sqrt(Math.max(1e-6, s2 / a.length - m * m)) };
};

/** Follow the template through frames[from..] in one direction; returns top-left positions (px). */
function follow(frames: Gray[], start: number, dir: 1 | -1, x0: number, y0: number, tw: number, th: number): Array<{ x: number; y: number } | null> {
  const out: Array<{ x: number; y: number } | null> = new Array(frames.length).fill(null);
  let tpl = cut(frames[start], x0, y0, tw, th);
  const orig = tpl.slice();
  let { mean, std } = stats(tpl);
  let x = x0, y = y0, lost = 0;
  out[start] = { x, y };
  for (let k = start + dir; k >= 0 && k < frames.length; k += dir) {
    const f = frames[k];
    const R = lost ? 40 : 22; // search radius (px); wider after losing it
    const xmax = f.w - tw, ymax = f.h - th;
    let best = -2, bx = x, by = y;
    // Coarse pass (every 3 px), then refine ±2 px around the best.
    for (let yy = Math.max(0, y - R); yy <= Math.min(ymax, y + R); yy += 3)
      for (let xx = Math.max(0, x - R); xx <= Math.min(xmax, x + R); xx += 3) {
        const c = ncc(f, tpl, tw, th, mean, std, xx, yy);
        if (c > best) { best = c; bx = xx; by = yy; }
      }
    const cx = bx, cy = by;
    for (let yy = Math.max(0, cy - 2); yy <= Math.min(ymax, cy + 2); yy++)
      for (let xx = Math.max(0, cx - 2); xx <= Math.min(xmax, cx + 2); xx++) {
        const c = ncc(f, tpl, tw, th, mean, std, xx, yy);
        if (c > best) { best = c; bx = xx; by = yy; }
      }
    if (best > 0.45) {
      x = bx; y = by; lost = 0;
      out[k] = { x, y };
      // Slowly learn how it looks now (turning, lighting), anchored to the original.
      if (best > 0.65) {
        const cur = cut(f, x, y, tw, th);
        for (let i = 0; i < tpl.length; i++) tpl[i] = tpl[i] * 0.8 + cur[i] * 0.12 + orig[i] * 0.08;
        ({ mean, std } = stats(tpl));
      }
    } else {
      lost++;
      out[k] = null; // hold the last good spot (filled later)
    }
  }
  return out;
}

/** Sample the clip at a low resolution. */
async function sampleFrames(videoOpfsId: string, startSec: number, endSec: number, fps: number, signal: AbortSignal, onProgress?: (f: number) => void): Promise<Gray[]> {
  const frames: Gray[] = [];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const total = Math.max(1, Math.ceil((endSec - startSec) * fps));
  const push = (src: CanvasImageSource, w: number, h: number, t: number) => {
    canvas.width = GW;
    canvas.height = Math.max(2, Math.round((h / w) * GW));
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    frames.push(toGray(ctx, canvas.width, canvas.height, t));
    onProgress?.(Math.min(1, frames.length / total));
  };
  try {
    const { decodeClipFrames } = await import('./mp4Decoder');
    const { opfsReadFile } = await import('./opfs');
    const file = await opfsReadFile(videoOpfsId);
    await decodeClipFrames({
      file, startSec, durationSec: Math.max(0.5, endSec - startSec), fps, signal,
      onFrame: (frame, i) => push(frame, frame.displayWidth, frame.displayHeight, startSec + i / fps),
    });
    if (frames.length) return frames;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    console.warn('Fast frame reading failed; seeking instead:', err);
    frames.length = 0;
  }
  const { opfsGetBlobUrl } = await import('./opfs');
  const url = await opfsGetBlobUrl(videoOpfsId);
  const v = document.createElement('video');
  v.src = url; v.muted = true;
  try {
    await new Promise<void>((res, rej) => { v.onloadedmetadata = () => res(); v.onerror = () => rej(new Error('video load failed')); });
    for (let i = 0; i < total; i++) {
      signal.throwIfAborted();
      const t = startSec + i / fps;
      await new Promise<void>((res) => { v.onseeked = () => res(); v.currentTime = t; });
      push(v, v.videoWidth, v.videoHeight, t);
    }
  } finally { URL.revokeObjectURL(url); }
  return frames;
}

/**
 * Track the boxed subject over [startSec, endSec]. `at` is the source second
 * the box was drawn on. Returns a smoothed path of centres.
 */
export async function trackTarget(opts: {
  videoOpfsId: string; startSec: number; endSec: number; at: number; box: TrackBox;
  signal: AbortSignal; onProgress?: (f: number) => void;
}): Promise<{ path: FollowPath; found: number }> {
  const { videoOpfsId, startSec, endSec, at, box, signal, onProgress } = opts;
  const len = endSec - startSec;
  // Enough samples to follow fast games, capped so long clips stay quick.
  const fps = Math.max(2, Math.min(10, Math.floor(1200 / Math.max(1, len))));
  const frames = await sampleFrames(videoOpfsId, startSec, endSec, fps, signal, (f) => onProgress?.(f * 0.7));
  if (!frames.length) throw new Error('Couldn’t read the video.');
  const W = frames[0].w, H = frames[0].h;
  const tw = Math.max(8, Math.min(72, Math.round(box.w * W)));
  const th = Math.max(8, Math.min(72, Math.round(box.h * H)));
  // Centre of the drawn box → template top-left.
  const x0 = Math.max(0, Math.min(W - tw, Math.round((box.x + box.w / 2) * W - tw / 2)));
  const y0 = Math.max(0, Math.min(H - th, Math.round((box.y + box.h / 2) * H - th / 2)));
  let start = 0;
  for (let i = 0; i < frames.length; i++) if (Math.abs(frames[i].t - at) < Math.abs(frames[start].t - at)) start = i;

  const fwd = follow(frames, start, 1, x0, y0, tw, th);
  onProgress?.(0.85);
  const back = follow(frames, start, -1, x0, y0, tw, th);
  onProgress?.(0.95);
  const pos = frames.map((_, i) => (i >= start ? fwd[i] : back[i]));
  const found = pos.filter(Boolean).length;
  // Fill gaps with the last good spot (in time order from the drawn frame).
  let last = { x: x0, y: y0 };
  for (let i = start; i < pos.length; i++) { if (pos[i]) last = pos[i]!; else pos[i] = last; }
  last = { x: x0, y: y0 };
  for (let i = start; i >= 0; i--) { if (pos[i]) last = pos[i]!; else pos[i] = last; }
  // Centres in fractions, then smooth (±3 samples) so the camera glides.
  const raw = pos.map((p, i) => ({ t: frames[i].t, x: (p!.x + tw / 2) / W, y: (p!.y + th / 2) / H }));
  const S = 3;
  const path: FollowPath = raw.map((p, i) => {
    let sx = 0, sy = 0, n = 0;
    for (let j = Math.max(0, i - S); j <= Math.min(raw.length - 1, i + S); j++) { sx += raw[j].x; sy += raw[j].y; n++; }
    return [Number(p.t.toFixed(3)), Number((sx / n).toFixed(4)), Number((sy / n).toFixed(4))];
  });
  onProgress?.(1);
  return { path, found: found / frames.length };
}
