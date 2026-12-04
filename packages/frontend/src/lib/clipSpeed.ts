/**
 * Clip speed: one number for the whole clip, or a curve (speed over the
 * clip's length). The export maps every output frame to a source time through
 * makeOutMap(), and the audio is stretched the same way (pitch kept, see
 * services/timeStretch). The editor's preview changes the player's rate.
 */
import type { ClipData } from '@/types';

export interface SpeedPoint { x: number; y: number }
export interface ClipSpeed {
  /** The whole clip at this speed (1 = normal). */
  rate?: number;
  /** Speed over the clip: x 0..1 along the clip, y the speed. Wins over `rate`. */
  curve?: SpeedPoint[];
  /** The ready-made curve it started from, for the picker. */
  curveName?: string;
}

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 4;
export const clampSpeed = (v: number) => Math.min(SPEED_MAX, Math.max(SPEED_MIN, v));

/** Ready-made curves (speed over the clip). */
export const SPEED_CURVES: Array<{ id: string; label: string; hint: string; points: SpeedPoint[] }> = [
  { id: 'montage', label: 'Montage', hint: 'Fast, a slow moment, fast again', points: [{ x: 0, y: 1.6 }, { x: 0.35, y: 1.6 }, { x: 0.5, y: 0.6 }, { x: 0.65, y: 1.6 }, { x: 1, y: 1.6 }] },
  { id: 'hero', label: 'Hero', hint: 'Slows right down in the middle', points: [{ x: 0, y: 1.5 }, { x: 0.4, y: 1.2 }, { x: 0.5, y: 0.35 }, { x: 0.6, y: 1.2 }, { x: 1, y: 1.5 }] },
  { id: 'bullet', label: 'Bullet', hint: 'Normal, very slow, then fast', points: [{ x: 0, y: 1 }, { x: 0.3, y: 1 }, { x: 0.45, y: 0.3 }, { x: 0.6, y: 0.3 }, { x: 0.75, y: 2 }, { x: 1, y: 2 }] },
  { id: 'ramp-up', label: 'Speed up', hint: 'Starts normal, ends twice as fast', points: [{ x: 0, y: 1 }, { x: 1, y: 2 }] },
  { id: 'flash-in', label: 'Flash in', hint: 'Starts fast, settles to normal', points: [{ x: 0, y: 3 }, { x: 0.2, y: 1 }, { x: 1, y: 1 }] },
  { id: 'flash-out', label: 'Flash out', hint: 'Normal, then rushes to the end', points: [{ x: 0, y: 1 }, { x: 0.8, y: 1 }, { x: 1, y: 3 }] },
];

export function hasSpeed(s: ClipSpeed | undefined | null): boolean {
  if (!s) return false;
  if (s.curve?.length) return s.curve.some((p) => Math.abs(p.y - 1) > 0.01);
  return !!s.rate && Math.abs(s.rate - 1) > 0.01;
}

/** Speed at a point on the curve (x 0..1), straight lines between points on a log scale. */
export function curveAt(curve: SpeedPoint[], x: number): number {
  const pts = [...curve].sort((a, b) => a.x - b.x);
  if (!pts.length) return 1;
  if (x <= pts[0].x) return clampSpeed(pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (x <= b.x) {
      const f = b.x > a.x ? (x - a.x) / (b.x - a.x) : 1;
      return clampSpeed(Math.exp(Math.log(clampSpeed(a.y)) * (1 - f) + Math.log(clampSpeed(b.y)) * f));
    }
  }
  return clampSpeed(pts[pts.length - 1].y);
}

/** Speed at a source time for this clip, or null when it plays at normal speed. */
export function speedFn(clip: Pick<ClipData, 'start_time' | 'end_time' | 'edits'>): ((src: number) => number) | null {
  const s = clip.edits?.speed;
  if (!hasSpeed(s)) return null;
  if (s!.curve?.length) {
    const a = clip.start_time, len = Math.max(0.01, clip.end_time - clip.start_time), curve = s!.curve;
    return (t) => curveAt(curve, Math.min(1, Math.max(0, (t - a) / len)));
  }
  const r = clampSpeed(s!.rate!);
  return () => r;
}

export interface OutMap {
  duration: number;
  /** Source time for an output time. */
  srcAt(outT: number): number;
  /** Output time for a source time; null inside a cut (or outside the clip). */
  outAt(src: number): number | null;
  /** Like outAt, but a time inside a cut lands where the next kept part starts. */
  outAtClamped(src: number): number;
}

const STEP = 1 / 200;

/**
 * The exported timeline: the kept parts one after another, each played at the
 * speed at that moment. Without a speed this is the plain silence-cut list.
 */
export function makeOutMap(keeps: Array<{ start: number; end: number }>, speedAt: ((src: number) => number) | null): OutMap {
  // Per kept part: source samples and the output time at each.
  const parts = keeps.map((k) => {
    const src: number[] = [k.start], out: number[] = [0];
    if (speedAt) {
      let s = k.start, o = 0;
      while (s < k.end - 1e-9) {
        const h = Math.min(STEP, k.end - s);
        const v = speedAt(s + h / 2);
        s += h; o += h / v;
        src.push(s); out.push(o);
      }
    } else { src.push(k.end); out.push(k.end - k.start); }
    return { k, src, out, len: out[out.length - 1] };
  });
  const starts: number[] = [];
  let acc = 0;
  for (const p of parts) { starts.push(acc); acc += p.len; }
  const duration = acc;
  const interp = (xs: number[], ys: number[], x: number) => {
    let lo = 0, hi = xs.length - 1;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[hi]) return ys[hi];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
    const f = (x - xs[lo]) / Math.max(1e-12, xs[hi] - xs[lo]);
    return ys[lo] + (ys[hi] - ys[lo]) * f;
  };
  return {
    duration,
    srcAt(outT) {
      if (!parts.length) return 0;
      if (outT <= 0) return parts[0].k.start;
      for (let i = parts.length - 1; i >= 0; i--) {
        if (outT >= starts[i]) return Math.min(parts[i].k.end, interp(parts[i].out, parts[i].src, outT - starts[i]));
      }
      return parts[parts.length - 1].k.end;
    },
    outAt(t) {
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (t < p.k.start) return null;
        if (t <= p.k.end) return starts[i] + interp(p.src, p.out, t);
      }
      return null;
    },
    outAtClamped(t) {
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (t < p.k.start) return starts[i];
        if (t <= p.k.end) return starts[i] + interp(p.src, p.out, t);
      }
      return duration;
    },
  };
}

/** How long the clip plays with its speed (no cuts). */
export function spedDuration(clip: Pick<ClipData, 'start_time' | 'end_time' | 'edits'>): number {
  const f = speedFn(clip);
  const d = clip.end_time - clip.start_time;
  return f ? makeOutMap([{ start: clip.start_time, end: clip.end_time }], f).duration : d;
}

/**
 * For clips joined from parts (Auto Hook, sections): captions were laid out
 * at normal speed one part after another. This moves such a time to where it
 * plays with the speed.
 */
export function retimeJoined(keeps: Array<{ start: number; end: number }>, map: OutMap): (t: number) => number {
  return (t) => {
    let acc = 0;
    for (const k of keeps) {
      const d = k.end - k.start;
      if (t <= acc + d) return map.outAtClamped(k.start + Math.max(0, t - acc));
      acc += d;
    }
    return map.duration;
  };
}
