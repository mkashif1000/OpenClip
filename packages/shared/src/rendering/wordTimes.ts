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
