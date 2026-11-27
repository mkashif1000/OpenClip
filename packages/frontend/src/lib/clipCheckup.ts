/**
 * Clip checkup, computed locally from word timings (no AI needed):
 *
 *  - Hook check: does the first ~2.5 s grab attention? Flags a filler
 *    opening ("so", "um"), dead air, a slow start, or a first line with no
 *    question, number or bold claim, and finds a stronger line to start on.
 *  - Takes: two or three alternative cuts of the same moment (tighter start,
 *    longer payoff, start on the strongest line) to compare and pick.
 */

export interface Word { text: string; t0: number; t1: number }

const FILLER = new Set(['so', 'um', 'uh', 'erm', 'like', 'and', 'okay', 'ok', 'well', 'yeah', 'basically', 'anyway', 'right', 'but', 'actually', 'look', 'now']);
const FILLER_PAIRS = ['you know', 'i mean', 'kind of', 'sort of'];
const STRONG = /\b(you|your|never|always|nobody|everyone|secret|mistake|why|how|stop|best|worst|truth|money|million|billion|biggest|first|only|wrong|crazy|insane|hate|love|dead|died|fired|broke|rich|free|warning|proof|lie|lied)\b/i;

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
const endsSentence = (w: string) => /[.!?…]["')\]]?$/.test(w);

/** Split words into sentences (punctuation, or a pause over 0.7 s). */
export function sentences(words: Word[]): Word[][] {
  const out: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev && (endsSentence(prev.text) || w.t0 - prev.t1 > 0.7)) { out.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out;
}

function leadingFiller(ws: Word[]): number {
  let i = 0;
  while (i < ws.length) {
    const a = norm(ws[i].text), b = i + 1 < ws.length ? `${a} ${norm(ws[i + 1].text)}` : '';
    if (FILLER_PAIRS.includes(b)) { i += 2; continue; }
    if (FILLER.has(a)) { i++; continue; }
    break;
  }
  return i;
}

/** 0–100 strength of a sentence as an opening line. */
export function openingStrength(s: Word[]): number {
  if (!s.length) return 0;
  const text = s.map((w) => w.text).join(' ');
  let score = 55;
  if (leadingFiller(s) > 0) score -= 20;
  if (/\?/.test(text)) score += 18;
  if (/\d/.test(text)) score += 12;
  if (STRONG.test(text)) score += 15;
  if (s.length > 22) score -= 10;
  if (s.length < 3) score -= 15;
  return Math.max(0, Math.min(100, score));
}

export interface HookReport {
  score: number;
  issues: string[];
  /** A stronger sentence to start on, when one exists early in the clip. */
  betterStart: { t: number; text: string } | null;
}

export function checkHook(words: Word[], start: number, end: number): HookReport {
  const inClip = words.filter((w) => w.t1 > start && w.t0 < end).sort((a, b) => a.t0 - b.t0);
  if (!inClip.length) return { score: 0, issues: ['No speech found in this clip.'], betterStart: null };
  const issues: string[] = [];
  let score = 100;
  const head = inClip.filter((w) => w.t0 < start + 2.5);
  const lead = inClip[0].t0 - start;
  if (lead > 0.6) { score -= 15; issues.push(`${lead.toFixed(1)} s of silence before the first word.`); }
  const filler = leadingFiller(inClip);
  if (filler > 0) { score -= 20; issues.push(`Opens with “${inClip.slice(0, filler).map((w) => norm(w.text)).join(' ')}”.`); }
  if (head.length < 4) { score -= 15; issues.push('Slow start: few words in the first seconds.'); }
  const cut = sentenceStartBefore(words, start);
  if (cut != null) { score -= 25; issues.push('Starts in the middle of a sentence.'); }
  const sents = sentences(inClip);
  const first = sents[0];
  const firstStrength = openingStrength(first);
  if (firstStrength < 60) { score -= 15; issues.push('The first line has no question, number or bold claim.'); }
  if (first.length > 22) { score -= 10; issues.push('The first sentence is long; the point comes late.'); }

  // A stronger line in the first third, leaving at least 60 % of the clip.
  let betterStart: HookReport['betterStart'] = null;
  const limit = start + (end - start) * 0.35;
  let best = firstStrength + 10;
  for (const s of sents.slice(1)) {
    if (s[0].t0 > limit) break;
    const k = openingStrength(s);
    if (k > best) { best = k; betterStart = { t: Math.max(start, s[0].t0 - 0.12), text: s.map((w) => w.text).join(' ').slice(0, 90) }; }
  }
  return { score: Math.max(0, score), issues, betterStart };
}

/** If `start` falls inside a sentence, the time that sentence began (within 8 s); else null. */
export function sentenceStartBefore(words: Word[], start: number): number | null {
  const sorted = [...words].sort((a, b) => a.t0 - b.t0);
  const before = sorted.filter((w) => w.t0 < start - 0.05);
  const prev = before[before.length - 1];
  if (!prev || start - prev.t1 > 0.5 || endsSentence(prev.text)) return null;
  let i = before.length - 1;
  while (i > 0 && !endsSentence(before[i - 1].text) && before[i].t0 - before[i - 1].t1 <= 0.7) i--;
  // Only a filler or a joining word ("And", "So", "um") was left out before
  // the clip: that's the "skip the filler" fix, not a cut mid-sentence.
  const skipped = before.slice(i);
  if (leadingFiller(skipped) >= skipped.length) return null;
  const t = before[i].t0 - 0.1;
  return start - t <= 8 ? Math.max(0, t) : null;
}

export interface Take { id: string; label: string; start: number; end: number; note: string }

/** Alternative cuts of one clip. Always includes the current cut first. */
export function takesFor(words: Word[], start: number, end: number, videoEnd: number): Take[] {
  const takes: Take[] = [{ id: 'current', label: 'Current', start, end, note: `${Math.round(end - start)} s` }];
  const all = [...words].sort((a, b) => a.t0 - b.t0);
  const inClip = all.filter((w) => w.t1 > start && w.t0 < end);
  if (!inClip.length) return takes;
  const add = (t: Take) => {
    if (t.end - t.start < 5) return;
    if (takes.some((x) => Math.abs(x.start - t.start) < 0.4 && Math.abs(x.end - t.end) < 0.4)) return;
    takes.push(t);
  };

  // Tighter: drop filler and dead air at the start, end right after the last word.
  const lead = leadingFiller(inClip);
  const firstReal = inClip[Math.min(lead, inClip.length - 1)];
  const lastWord = inClip[inClip.length - 1];
  add({ id: 'tight', label: 'Tighter', start: Math.max(start, firstReal.t0 - 0.1), end: Math.min(end, lastWord.t1 + 0.25),
    note: 'No filler or dead air at the edges' });

  // Whole sentence: back up to where the sentence actually began.
  const sentStart = sentenceStartBefore(all, start);
  if (sentStart != null) add({ id: 'sentence', label: 'Whole sentence', start: sentStart, end, note: `Starts ${Math.round(start - sentStart)} s earlier, at the start of the sentence` });

  // Hook first: start on the strongest early line.
  const hook = checkHook(words, start, end).betterStart;
  if (hook) add({ id: 'hook', label: 'Hook first', start: hook.t, end, note: `Starts on “${hook.text.slice(0, 40)}…”` });

  // Longer payoff: run on to the end of the next sentence (up to 10 s more).
  const after = all.filter((w) => w.t0 >= end - 0.05);
  if (after.length) {
    const next = sentences(after)[0];
    const newEnd = Math.min(videoEnd || Infinity, next[next.length - 1].t1 + 0.25, end + 10);
    if (newEnd - end > 1) add({ id: 'longer', label: 'Longer payoff', start, end: newEnd, note: `+${Math.round(newEnd - end)} s to finish the thought` });
  }
  return takes;
}
