/** A followed subject's path: [absolute source second, x, y] (centre, 0–1 of the source frame). */
export type FollowPath = Array<[number, number, number]>;

/** Where the path is at `t` (absolute source seconds), interpolated. */
export function pathAt(path: FollowPath, t: number): { x: number; y: number } {
  if (!path.length) return { x: 0.5, y: 0.5 };
  if (t <= path[0][0]) return { x: path[0][1], y: path[0][2] };
  const last = path[path.length - 1];
  if (t >= last[0]) return { x: last[1], y: last[2] };
  let lo = 0, hi = path.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
  const a = path[lo], b = path[hi];
  const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
  return { x: a[1] + (b[1] - a[1]) * k, y: a[2] + (b[2] - a[2]) * k };
}
