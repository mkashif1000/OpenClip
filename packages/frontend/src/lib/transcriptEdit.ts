/**
 * Text-based editing helpers (the Descript way): words are cut by cutting
 * their time ranges, so every edit is reversible and the original recording
 * is never changed.
 */

export interface Word { t0: number; t1: number; text: string }
export type Range = { start: number; end: number };

const clean = (s: string) => s.toLocaleLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/** Always fillers: sounds, not words. */
const SOUNDS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'ah', 'ahh', 'hmm', 'mm', 'mhm', 'eh']);
/** Fillers only sometimes (a real word in other places): offered, never removed by default. */
const MAYBE = new Set(['like', 'basically', 'actually', 'literally', 'right', 'okay', 'so', 'well', 'anyway']);
const MAYBE_PAIRS = ['you know', 'i mean', 'sort of', 'kind of'];

export interface Finding { indexes: number[]; label: string; sure: boolean }

/** Filler sounds ("um", "uh") and optional filler words ("like", "you know"). */
export function findFillers(words: Word[]): Finding[] {
  const out: Finding[] = [];
  for (let i = 0; i < words.length; i++) {
    const a = clean(words[i].text), b = words[i + 1] ? clean(words[i + 1].text) : '';
    if (SOUNDS.has(a)) { out.push({ indexes: [i], label: a, sure: true }); continue; }
    if (b && MAYBE_PAIRS.includes(`${a} ${b}`)) { out.push({ indexes: [i, i + 1], label: `${a} ${b}`, sure: false }); i++; continue; }
    if (MAYBE.has(a)) out.push({ indexes: [i], label: a, sure: false });
  }
  return out;
}

/** The same word said twice in a row ("the the", "I I"): the first one is the stumble. */
export function findRepeats(words: Word[]): Finding[] {
  const out: Finding[] = [];
  for (let i = 0; i + 1 < words.length; i++) {
    const a = clean(words[i].text);
    if (a && a === clean(words[i + 1].text) && words[i + 1].t0 - words[i].t1 < 1.2 && !/^(that|had|is|no|very|really|so|bye|yeah|ha)$/.test(a)) {
      out.push({ indexes: [i], label: `${words[i].text.trim()} ${words[i + 1].text.trim()}`, sure: true });
    }
  }
  return out;
}

/** Pauses between words longer than `min` seconds; cutting keeps `keep` seconds of air. */
export function findGaps(words: Word[], min = 0.8, keep = 0.25): Array<{ after: number; start: number; end: number; length: number }> {
  const out: Array<{ after: number; start: number; end: number; length: number }> = [];
  for (let i = 0; i + 1 < words.length; i++) {
    const gap = words[i + 1].t0 - words[i].t1;
    if (gap >= min) out.push({ after: i, start: words[i].t1 + keep / 2, end: words[i + 1].t0 - keep / 2, length: gap });
  }
  return out;
}

/** Time range covering words i..j, with a little padding so cuts land in the gaps. */
export function wordsRange(words: Word[], i: number, j: number, clip: { start: number; end: number }, pad = 0.04): Range {
  const a = Math.min(i, j), b = Math.max(i, j);
  const before = a > 0 ? words[a - 1].t1 : clip.start;
  const after = b + 1 < words.length ? words[b + 1].t0 : clip.end;
  // Never pad into the neighbouring word.
  return {
    start: Math.max(clip.start, Math.max(before, words[a].t0 - pad)),
    end: Math.min(clip.end, Math.min(after, words[b].t1 + pad)),
  };
}

export function isCut(w: Word, cuts: Range[]): boolean {
  const mid = (w.t0 + w.t1) / 2;
  return cuts.some((r) => mid > r.start && mid < r.end);
}

/** Add ranges to the cut list (merged, sorted). */
export function addCuts(cuts: Range[], add: Range[]): Range[] {
  const merged: Range[] = [];
  for (const cur of [...cuts, ...add].filter((r) => r.end > r.start).sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && cur.start <= last.end + 0.05) last.end = Math.max(last.end, cur.end);
    else merged.push({ ...cur });
  }
  return merged;
}

/** Take ranges back out of the cut list (restore). */
export function removeCuts(cuts: Range[], restore: Range[]): Range[] {
  let out = cuts.map((r) => ({ ...r }));
  for (const range of restore) {
    const next: Range[] = [];
    for (const r of out) {
      if (!(r.start < range.end && r.end > range.start)) { next.push(r); continue; }
      if (range.start > r.start + 0.001) next.push({ start: r.start, end: range.start });
      if (range.end < r.end - 0.001) next.push({ start: range.end, end: r.end });
    }
    out = next;
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word, case-insensitive replace that keeps the text around it. */
export function replaceWords(text: string, find: string, replace: string, once = false): string {
  const f = find.trim();
  if (!f) return text;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${esc(f)}(?=$|[^\\p{L}\\p{N}])`, once ? 'iu' : 'giu');
  return text.replace(re, (_m, pre: string) => `${pre}${replace}`);
}
