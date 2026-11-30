/**
 * Line up a word-level transcript with caption lines: for each caption entry,
 * the start/end of each of its words, or null when the words don't match up
 * (edited captions, translations). Renderers then fall back to estimating.
 */
export interface TimedWord { text: string; t0: number; t1: number }

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

export function wordTimesForEntries(
  entries: Array<{ start: number; end: number; text: string }>,
  words: TimedWord[] | null | undefined,
): Array<Array<[number, number]> | null> {
  if (!words?.length) return entries.map(() => null);
  const sorted = [...words].sort((a, b) => a.t0 - b.t0);
  return entries.map((e) => {
    const parts = e.text.trim().split(/\s+/).filter(Boolean);
    const inside = sorted.filter((w) => w.t0 >= e.start - 0.15 && w.t0 < e.end + 0.05);
    if (inside.length !== parts.length) return null;
    // Same count; accept if most words match (timestamped transcripts may differ in punctuation).
    let same = 0;
    for (let i = 0; i < parts.length; i++) if (norm(parts[i]) === norm(inside[i].text)) same++;
    if (same < parts.length * 0.6) return null;
    return inside.map((w) => [w.t0, w.t1] as [number, number]);
  });
}

/**
 * Captions without the words you cut: a word whose middle falls outside every
 * kept part of the clip is dropped from its line (and a line with nothing left
 * is dropped), so captions show only what's still said. Lines without real
 * word timing are left as they are. Returns new arrays (index-aligned).
 */
export function dropCutWords<E extends { text: string }>(
  entries: E[],
  wordTimes: Array<Array<[number, number]> | null> | null | undefined,
  keeps: Array<{ start: number; end: number }> | null | undefined,
): { entries: E[]; wordTimes: Array<Array<[number, number]> | null> | undefined } {
  if (!keeps?.length || !wordTimes) return { entries, wordTimes: wordTimes ?? undefined };
  const kept = (a: number, b: number) => { const m = (a + b) / 2; return keeps.some((k) => m >= k.start && m < k.end); };
  const outE: E[] = [];
  const outW: Array<Array<[number, number]> | null> = [];
  entries.forEach((e, i) => {
    const wt = wordTimes[i];
    const parts = e.text.trim().split(/\s+/).filter(Boolean);
    if (!wt || wt.length !== parts.length) { outE.push(e); outW.push(wt ?? null); return; }
    const keep = wt.map(([a, b]) => kept(a, b));
    if (keep.every(Boolean)) { outE.push(e); outW.push(wt); return; }
    if (!keep.some(Boolean)) return;
    outE.push({ ...e, text: parts.filter((_, j) => keep[j]).join(' ') });
    outW.push(wt.filter((_, j) => keep[j]));
  });
  return { entries: outE, wordTimes: outW };
}

/**
 * Leave words out of the captions only ("Remove caption" in the transcript):
 * words whose middle falls inside a hidden range are dropped from the caption
 * text; the video is untouched. Same shape and rules as dropCutWords.
 */
export function dropHiddenCaptionWords<E extends { text: string }>(
  entries: E[],
  wordTimes: Array<Array<[number, number]> | null> | null | undefined,
  hidden: Array<{ start: number; end: number }> | null | undefined,
): { entries: E[]; wordTimes: Array<Array<[number, number]> | null> | undefined } {
  if (!hidden?.length || !wordTimes) return { entries, wordTimes: wordTimes ?? undefined };
  const outE: E[] = [];
  const outW: Array<Array<[number, number]> | null> = [];
  entries.forEach((e, i) => {
    const wt = wordTimes[i];
    const parts = e.text.trim().split(/\s+/).filter(Boolean);
    if (!wt || wt.length !== parts.length) { outE.push(e); outW.push(wt ?? null); return; }
    const keep = wt.map(([a, b]) => { const m = (a + b) / 2; return !hidden.some((h) => m >= h.start && m < h.end); });
    if (keep.every(Boolean)) { outE.push(e); outW.push(wt); return; }
    if (!keep.some(Boolean)) return;
    outE.push({ ...e, text: parts.filter((_, j) => keep[j]).join(' ') });
    outW.push(wt.filter((_, j) => keep[j]));
  });
  return { entries: outE, wordTimes: outW };
}
