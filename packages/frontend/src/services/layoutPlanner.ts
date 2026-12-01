/**
 * Automatic layout, the decisions (no DOM, unit-tested):
 *  - find the host's camera box on a screen share from its straight edges,
 *  - turn per-sample layout guesses into clean time segments.
 * The browser part (decoding frames, running face detection) is layoutDetect.ts.
 */
import type { AutoLayout, LayoutSegment, Rect01 } from '@viral-clipper/shared/rendering/geometry';

export type AutoLayoutChoice = Exclude<AutoLayout, 'fill'>;

/** What one sampled frame looked like. */
export interface LayoutSample {
  /** Absolute source seconds. */
  t: number;
  layout: AutoLayout;
  /** Source boxes, one per pane (none for 'fill'). */
  crops?: Rect01[];
  /** One person: the point to keep in frame. */
  focus?: { x: number; y: number };
  /** 3-person split: which person (0–2, left to right) is currently speaking and goes on top. */
  speakerIdx?: number;
}

export interface FaceBox { x: number; y: number; w: number; h: number; confidence: number }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * A small face near a corner: the host's camera box on a screen share (or a
 * facecam over gameplay). Fractions of the frame.
 */
export function cornerFace(faces: readonly FaceBox[]): FaceBox | null {
  let best: FaceBox | null = null;
  for (const f of faces) {
    const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    if (f.confidence < 0.5 || f.w > 0.17 || f.w < 0.025) continue;
    const nearSide = cx < 0.42 || cx > 0.58;
    const nearTopOrBottom = cy < 0.42 || cy > 0.55;
    if (!nearSide || !nearTopOrBottom) continue;
    if (!best || f.confidence > best.confidence) best = f;
  }
  return best;
}

/**
 * How strongly a straight line separates two different areas: the share of
 * samples along it with a clear brightness jump. Camera boxes have long,
 * straight borders; busy screen content rarely lines up the whole way.
 */
function lineScore(gray: Uint8Array, W: number, H: number, vertical: boolean, pos: number, from: number, to: number): number {
  const limit = vertical ? W : H;
  if (pos <= 0 || pos >= limit - 1) return 0;
  const a = Math.max(0, Math.floor(from)), b = Math.min((vertical ? H : W) - 1, Math.ceil(to));
  if (b - a < 6) return 0;
  const samples = 40;
  let hits = 0;
  for (let i = 0; i < samples; i++) {
    const along = Math.round(a + ((b - a) * (i + 0.5)) / samples);
    const p0 = vertical ? along * W + (pos - 2) : (pos - 2) * W + along;
    const p1 = vertical ? along * W + (pos + 1) : (pos + 1) * W + along;
    const q0 = vertical ? along * W + (pos - 1) : (pos - 1) * W + along;
    const q1 = vertical ? along * W + pos : pos * W + along;
    // Either a one-pixel jump or a thin border line counts.
    const jump = Math.max(Math.abs(gray[q1] - gray[q0]), Math.abs(gray[p1] - gray[p0]) * 0.8);
    if (jump >= 22) hits++;
  }
  return hits / samples;
}

function bestLine(
  gray: Uint8Array, W: number, H: number, vertical: boolean, lo: number, hi: number, from: number, to: number, edge: number | null,
): { pos: number; score: number } | null {
  let best: { pos: number; score: number } | null = null;
  for (let pos = Math.max(1, Math.floor(lo)); pos <= Math.min((vertical ? W : H) - 2, Math.ceil(hi)); pos++) {
    const score = lineScore(gray, W, H, vertical, pos, from, to);
    if (!best || score > best.score) best = { pos, score };
  }
  // A box flush with the frame edge has no visible line there.
  if (edge !== null && (!best || best.score < 0.55)) return { pos: edge, score: 0.55 };
  return best && best.score >= 0.55 ? best : null;
}

/**
 * The camera box around a corner face, from its four straight edges. Returns
 * null when the edges aren't clear (then the caller may still estimate one).
 * `gray` is a W×H luma image.
 */
export function findCameraBox(gray: Uint8Array, W: number, H: number, face: FaceBox): Rect01 | null {
  const fx = face.x * W, fy = face.y * H, fw = face.w * W, fh = face.h * H;
  const left = bestLine(gray, W, H, true, fx - fw * 3, fx - fw * 0.15, fy, fy + fh, fx - fw * 3 <= 2 ? 0 : null);
  const right = bestLine(gray, W, H, true, fx + fw * 1.15, fx + fw * 4, fy, fy + fh, fx + fw * 4 >= W - 2 ? W : null);
  if (!left || !right) return null;
  const top = bestLine(gray, W, H, false, fy - fh * 2.5, fy - fh * 0.1, left.pos + 2, right.pos - 2, fy - fh * 2.5 <= 2 ? 0 : null);
  const bottom = bestLine(gray, W, H, false, fy + fh * 1.3, fy + fh * 4.5, left.pos + 2, right.pos - 2, fy + fh * 4.5 >= H - 2 ? H : null);
  if (!top || !bottom) return null;
  // The sides must hold for the whole height of the box, not just near the face.
  if ((left.pos > 0 && lineScore(gray, W, H, true, left.pos, top.pos + 2, bottom.pos - 2) < 0.5)
    || (right.pos < W && lineScore(gray, W, H, true, right.pos, top.pos + 2, bottom.pos - 2) < 0.5)) return null;
  const w = right.pos - left.pos, h = bottom.pos - top.pos;
  const aspect = w / h;
  if (aspect < 0.75 || aspect > 2.6 || w < fw * 1.6 || h < fh * 1.6 || w > W * 0.6 || h > H * 0.7) return null;
  return { x: left.pos / W, y: top.pos / H, w: w / W, h: h / H };
}

/** A camera box when the edges can't be read: a 4:3 area around the face, kept inside the frame. */
export function estimateCameraBox(face: FaceBox, sourceAspect: number): Rect01 {
  const w = clamp(face.w * 3.2, 0.12, 0.45);
  const h = clamp((w * sourceAspect) / (4 / 3), 0.12, 0.6);
  const cx = face.x + face.w / 2, cy = face.y + face.h * 0.65;
  let x = clamp(cx - w / 2, 0, 1 - w), y = clamp(cy - h / 2, 0, 1 - h);
  // Snap to the frame edge it's close to (corner boxes usually touch it).
  if (x < 0.04) x = 0; if (x + w > 0.96) x = 1 - w;
  if (y < 0.04) y = 0; if (y + h > 0.96) y = 1 - h;
  return { x, y, w, h };
}

const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
function medianCrops(list: Rect01[][]): Rect01[] | undefined {
  if (!list.length) return undefined;
  const n = list[0].length;
  const same = list.filter((c) => c.length === n);
  return Array.from({ length: n }, (_, i) => ({
    x: median(same.map((c) => c[i].x)), y: median(same.map((c) => c[i].y)),
    w: median(same.map((c) => c[i].w)), h: median(same.map((c) => c[i].h)),
  }));
}

/**
 * Per-sample guesses → segments. A guess that disagrees with both neighbours
 * is a blip and is ignored; stretches shorter than `minSec` join the stretch
 * before them. Each segment's boxes are the middle value of its samples.
 * Segments cover [clipStart, clipEnd) exactly; boundaries sit halfway between
 * samples (refined to the real cut later by the caller).
 */
export function buildLayoutSegments(samples: readonly LayoutSample[], clipStart: number, clipEnd: number, minSec = 1.5): LayoutSegment[] {
  if (!samples.length || clipEnd <= clipStart) return [];
  // For 3-person splits, track which speaker sits on top as part of the run key
  // so speaker changes swap who gets the big top pane (subject to minSec hold).
  const keyOf = (s: LayoutSample) => (s.layout === 'split-3' && s.speakerIdx != null ? `split-3:${s.speakerIdx}` : s.layout);
  const layoutOf = (k: string): AutoLayout => (k.startsWith('split-3:') ? 'split-3' : k as AutoLayout);
  const labels = samples.map(keyOf);
  for (let i = 1; i < labels.length - 1; i++) {
    if (labels[i - 1] === labels[i + 1] && labels[i] !== labels[i - 1]) labels[i] = labels[i - 1];
  }
  type Run = { key: string; layout: AutoLayout; a: number; b: number };
  let runs: Run[] = [];
  for (let i = 0; i < labels.length; i++) {
    const last = runs[runs.length - 1];
    if (last && last.key === labels[i]) last.b = i; else runs.push({ key: labels[i], layout: layoutOf(labels[i]), a: i, b: i });
  }
  const startOf = (r: Run) => (r.a === 0 ? clipStart : (samples[r.a - 1].t + samples[r.a].t) / 2);
  const endOf = (r: Run) => (r.b === samples.length - 1 ? clipEnd : (samples[r.b].t + samples[r.b + 1].t) / 2);
  // Merge short stretches into a neighbour until none are left.
  let changed = true;
  while (changed && runs.length > 1) {
    changed = false;
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (endOf(r) - startOf(r) >= minSec) continue;
      const into = i > 0 ? i - 1 : i + 1;
      const t = runs[into];
      t.a = Math.min(t.a, r.a); t.b = Math.max(t.b, r.b);
      runs.splice(i, 1);
      // Two neighbours with the same layout+speaker become one.
      runs = runs.reduce<Run[]>((acc, x) => {
        const p = acc[acc.length - 1];
        if (p && p.key === x.key) { p.b = x.b; return acc; }
        acc.push({ ...x }); return acc;
      }, []);
      changed = true;
      break;
    }
  }
  return runs.map((r) => {
    const exact = samples.slice(r.a, r.b + 1).filter((s) => keyOf(s) === r.key && s.crops?.length);
    const own = exact.length ? exact : samples.slice(r.a, r.b + 1).filter((s) => s.layout === r.layout && s.crops?.length);
    const crops = medianCrops(own.map((s) => s.crops!));
    return { start: startOf(r), end: endOf(r), layout: r.layout, ...(crops ? { crops } : {}) };
  });
}

/** Mean difference of two small RGBA thumbnails (0..1): a hard cut is a big jump. */
export function thumbDifference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length || !a.length) return 1;
  let d = 0;
  for (let i = 0; i < a.length; i += 4) d += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 765;
  return d / (a.length / 4);
}

/**
 * Keep what you changed by hand when the clip is checked again: a stretch you
 * edited (another layout, or boxes moved) stays exactly as you left it, and
 * the fresh result only fills the time around it.
 */
export function keepEditedSegments(fresh: LayoutSegment[], old: readonly LayoutSegment[] | undefined): LayoutSegment[] {
  const edited = (old ?? []).filter((s) => s.edited).sort((a, b) => a.start - b.start);
  if (!edited.length) return fresh;
  const out: LayoutSegment[] = [];
  for (const f of fresh) {
    // The parts of this fresh stretch not covered by an edited one.
    let pieces: Array<[number, number]> = [[f.start, f.end]];
    for (const e of edited) {
      pieces = pieces.flatMap(([a, b]) => {
        if (e.end <= a || e.start >= b) return [[a, b] as [number, number]];
        const keep: Array<[number, number]> = [];
        if (e.start > a) keep.push([a, e.start]);
        if (e.end < b) keep.push([e.end, b]);
        return keep;
      });
    }
    for (const [a, b] of pieces) if (b - a > 0.04) out.push({ ...f, start: a, end: b });
  }
  out.push(...edited.map((e) => ({ ...e })));
  return out.sort((a, b) => a.start - b.start);
}

/**
 * How clearly a known camera box shows in this frame (0..1): the mean
 * edge score of its sides, leaving out sides that touch the frame edge.
 * Used to keep the screen-share layout while the host's face is hidden
 * (hands over the face, looking away), when face detection alone misses it.
 */
export function boxEdgeScore(gray: Uint8Array, W: number, H: number, box: Rect01): number {
  const x0 = Math.round(box.x * W), x1 = Math.round((box.x + box.w) * W);
  const y0 = Math.round(box.y * H), y1 = Math.round((box.y + box.h) * H);
  const scores: number[] = [];
  const near = (p: number, q: number) => Math.abs(p - q) <= 2;
  const best = (vertical: boolean, pos: number, from: number, to: number) => {
    let s = 0;
    for (let d = -2; d <= 2; d++) s = Math.max(s, lineScore(gray, W, H, vertical, pos + d, from, to));
    return s;
  };
  if (!near(x0, 0)) scores.push(best(true, x0, y0 + 2, y1 - 2));
  if (!near(x1, W)) scores.push(best(true, x1, y0 + 2, y1 - 2));
  if (!near(y0, 0)) scores.push(best(false, y0, x0 + 2, x1 - 2));
  if (!near(y1, H)) scores.push(best(false, y1, x0 + 2, x1 - 2));
  return scores.length >= 2 ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
}

/**
 * The shared part of a screen: the area that isn't plain dark border (black
 * bars, an empty desktop edge). The host's camera box is ignored while
 * looking, so it never widens the area. Fractions of the frame.
 */
export function screenContentArea(gray: Uint8Array, W: number, H: number, cam?: Rect01 | null): Rect01 {
  const inCam = (x: number, y: number) => !!cam && x >= cam.x * W && x <= (cam.x + cam.w) * W && y >= cam.y * H && y <= (cam.y + cam.h) * H;
  // Mostly near-black (small overlays like a logo or a player bar are allowed).
  const isBorder = (vals: number[]) => {
    if (vals.length < 4) return true;
    let dark = 0;
    for (const v of vals) if (v < 36) dark++;
    return dark / vals.length >= 0.85;
  };
  const col = (x: number) => { const v: number[] = []; for (let y = 0; y < H; y += 3) if (!inCam(x, y)) v.push(gray[y * W + x]); return isBorder(v); };
  const row = (y: number) => { const v: number[] = []; for (let x = 0; x < W; x += 3) if (!inCam(x, y)) v.push(gray[y * W + x]); return isBorder(v); };
  let x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1;
  while (x0 < x1 && col(x0)) x0++;
  while (x1 > x0 && col(x1)) x1--;
  while (y0 < y1 && row(y0)) y0++;
  while (y1 > y0 && row(y1)) y1--;
  const area = { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H };
  // Too small to be the shared screen: keep the whole frame.
  return area.w * area.h < 0.2 || area.w < 0.3 || area.h < 0.3 ? { x: 0, y: 0, w: 1, h: 1 } : area;
}

/**
 * One person: a calm camera path along the face. It stays put while the face
 * moves a little, pans when it moves more, and never jumps (smoothed).
 */
export function smoothFacePath(points: ReadonlyArray<{ t: number; x: number; y: number }>, deadZone = 0.05): Array<[number, number, number]> {
  if (!points.length) return [];
  let cx = points[0].x, cy = points[0].y;
  const held: Array<[number, number, number]> = [];
  for (const p of points) {
    const dx = p.x - cx, dy = p.y - cy;
    if (Math.abs(dx) > deadZone) cx += dx - Math.sign(dx) * deadZone;
    if (Math.abs(dy) > deadZone * 1.5) cy += dy - Math.sign(dy) * deadZone * 1.5;
    held.push([p.t, cx, cy]);
  }
  // Moving average (about 1.5 s) so pans start and stop gently.
  const r = 2;
  return held.map(([t], i) => {
    let sx = 0, sy = 0, n = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(held.length - 1, i + r); j++) { sx += held[j][1]; sy += held[j][2]; n++; }
    return [t, +(sx / n).toFixed(4), +(sy / n).toFixed(4)] as [number, number, number];
  });
}

/**
 * Rapid face-lock camera path using a One-Euro adaptive low-pass filter:
 * kills micro-jitter while the speaker is still, then raises cutoff frequency
 * proportionally to face velocity so the camera snaps and stays tightly locked
 * onto rapid head/body movements with near-zero lag.
 */
export function rapidFacePath(
  points: ReadonlyArray<{ t: number; x: number; y: number }>,
  minCutoff = 1.8,
  beta = 5.0,
  dCutoff = 1.0,
): Array<[number, number, number]> {
  if (!points.length) return [];
  const alpha = (cutoff: number, dt: number) => {
    const tau = 1 / (2 * Math.PI * Math.max(cutoff, 0.01));
    return 1 / (1 + tau / Math.max(dt, 1e-3));
  };
  let xPrev = points[0].x, yPrev = points[0].y;
  let dxPrev = 0, dyPrev = 0;
  let tPrev = points[0].t;
  const out: Array<[number, number, number]> = [[tPrev, +xPrev.toFixed(4), +yPrev.toFixed(4)]];

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const dt = Math.max(1 / 60, p.t - tPrev);
    const ad = alpha(dCutoff, dt);
    const dx = (p.x - xPrev) / dt;
    const dy = (p.y - yPrev) / dt;
    const edx = ad * dx + (1 - ad) * dxPrev;
    const edy = ad * dy + (1 - ad) * dyPrev;
    const speed = Math.hypot(edx, edy);
    const cutoff = minCutoff + beta * speed;
    const a = alpha(cutoff, dt);
    const xf = clamp(a * p.x + (1 - a) * xPrev, 0, 1);
    const yf = clamp(a * p.y + (1 - a) * yPrev, 0, 1);
    out.push([p.t, +xf.toFixed(4), +yf.toFixed(4)]);
    xPrev = xf; yPrev = yf; dxPrev = edx; dyPrev = edy; tPrev = p.t;
  }
  return out;
}
