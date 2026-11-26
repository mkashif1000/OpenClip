/**
 * B-roll on the timeline: up to MAX_BROLL_TRACKS rows. Pieces in the same
 * row never overlap; pieces in different rows may (the higher row shows on
 * top, like video tracks in any editor).
 */

export const MAX_BROLL_TRACKS = 3;

type Piece = { id: string; startSec: number; endSec: number; track?: number };
const trackOf = (b: Piece) => b.track ?? 0;
const overlaps = (a: Piece, b: { startSec: number; endSec: number }) => a.startSec < b.endSec - 0.001 && a.endSec > b.startSec + 0.001;

/**
 * Last resort when every row is busy: the new piece takes its spot and the
 * pieces it covers in its row are trimmed back to the free part, or dropped
 * when too little is left.
 */
export function insertBroll<T extends Piece>(list: T[], item: T, minLen = 0.5): T[] {
  const out: T[] = [];
  const row = trackOf(item);
  for (const b of list) {
    if (b.id === item.id) continue;
    if (trackOf(b) !== row || !overlaps(b, item)) { out.push(b); continue; }
    const before = item.startSec - b.startSec, after = b.endSec - item.endSec;
    if (before >= after && before >= minLen) out.push({ ...b, endSec: item.startSec });
    else if (after >= minLen) out.push({ ...b, startSec: item.endSec });
  }
  out.push(item);
  return out.sort((a, b) => a.startSec - b.startSec);
}

/** Does `item` fit in row `track` without touching another piece there? */
export function fitsInTrack<T extends Piece>(list: T[], item: Piece, track: number): boolean {
  return !list.some((b) => b.id !== item.id && trackOf(b) === track && overlaps(b, item));
}

/** Add a piece in the lowest row where it fits; when all rows are busy there, it takes the top row's spot. */
export function placeBroll<T extends Piece>(list: T[], item: T): T[] {
  for (let t = 0; t < MAX_BROLL_TRACKS; t++) {
    if (fitsInTrack(list, item, t)) return [...list.filter((b) => b.id !== item.id), { ...item, track: t }].sort((a, b) => a.startSec - b.startSec);
  }
  return insertBroll(list, { ...item, track: MAX_BROLL_TRACKS - 1 });
}

/** Spread pieces that overlap into rows (for edits made before rows existed). */
export function assignTracks<T extends Piece>(list: T[]): T[] {
  return [...list].sort((a, b) => a.startSec - b.startSec).reduce<T[]>((acc, b) => placeBroll(acc, { ...b, track: undefined } as T), []);
}

/** Start time nearest to `want` where a row has room for `len` seconds, within [lo, hi]; null when it has none. */
export function nearestGap<T extends Piece>(list: T[], selfId: string, track: number, want: number, len: number, lo: number, hi: number): number | null {
  const busy = list.filter((b) => b.id !== selfId && trackOf(b) === track).sort((a, b) => a.startSec - b.startSec);
  const gaps: Array<[number, number]> = [];
  let cur = lo;
  for (const b of busy) { if (b.startSec > cur) gaps.push([cur, Math.min(b.startSec, hi)]); cur = Math.max(cur, b.endSec); }
  if (cur < hi) gaps.push([cur, hi]);
  let best: number | null = null, dist = Infinity;
  for (const [a, b] of gaps) {
    if (b - a < len - 0.001) continue;
    const s = Math.min(b - len, Math.max(a, want));
    if (Math.abs(s - want) < dist) { dist = Math.abs(s - want); best = s; }
  }
  return best;
}

/** Free room around a piece in its row: [previous piece's end, next piece's start]. */
export function rowBounds<T extends Piece>(list: T[], item: Piece, lo: number, hi: number): [number, number] {
  const others = list.filter((b) => b.id !== item.id && trackOf(b) === trackOf(item));
  return [
    Math.max(lo, ...others.filter((x) => x.endSec <= item.startSec + 0.01).map((x) => x.endSec)),
    Math.min(hi, ...others.filter((x) => x.startSec >= item.endSec - 0.01).map((x) => x.startSec)),
  ];
}

/**
 * Full-screen pieces for the export, one at a time: where rows overlap, the
 * higher row wins and the lower piece is split around it (each part keeps
 * playing from the right point in its video via `mediaOffsetSec`). Boxed
 * pieces (picture in picture) are kept as they are, ordered bottom to top.
 */
export function flattenForExport<T extends Piece & { placement?: unknown; mediaOffsetSec?: number }>(list: T[]): T[] {
  const full = list.filter((b) => !b.placement);
  const boxed = list.filter((b) => !!b.placement).sort((a, b) => trackOf(a) - trackOf(b));
  const taken: Array<[number, number]> = [];
  const out: T[] = [];
  for (const b of [...full].sort((a, c) => trackOf(c) - trackOf(a))) {
    let parts: Array<[number, number]> = [[b.startSec, b.endSec]];
    for (const [a, e] of taken) {
      parts = parts.flatMap(([s, f]) => (e <= s || a >= f ? [[s, f]] : ([[s, Math.min(f, a)], [Math.max(s, e), f]] as Array<[number, number]>).filter(([x, y]) => y - x > 0.05)));
    }
    for (const [s, f] of parts) out.push({ ...b, id: `${b.id}@${s.toFixed(3)}`, startSec: s, endSec: f, mediaOffsetSec: (b.mediaOffsetSec ?? 0) + (s - b.startSec) });
    taken.push([b.startSec, b.endSec]);
  }
  return [...out.sort((a, c) => a.startSec - c.startSec), ...boxed];
}
