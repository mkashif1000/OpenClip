/**
 * The clip score, worked out the same way for every route (one click, copy
 * and paste, an uploaded list): the AI's judgement of the hook, flow, payoff
 * and shareability, weighted for the kind of video, plus checks done here on
 * the transcript that an AI often gets wrong:
 *
 *  - Edges: a clip is moved to start at the beginning of its sentence and to
 *    end where the sentence (or the quoted payoff) ends.
 *  - The opening line: filler, a question, a number or a bold claim.
 *  - Lines that need earlier context ("as I said", starting on "but").
 *  - Whether the payoff the AI quoted is really inside the clip.
 *  - Length against what works for that kind of video, and long pauses.
 *
 * Pure: no stores, no browser APIs (unit-tested).
 */

import { timeToSeconds } from '@viral-clipper/shared/utils';
import { openingStrength, type Word } from '@/lib/clipCheckup';
import type { ContentType, ScoreWeights } from '@/lib/contentTypes';

export interface Line { start: string; end: string; text: string }
interface L { s: number; e: number; text: string }

const endsSentence = (t: string) => /[.!?…]["')\]]?\s*$/.test(t.trim());
const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, ' ').replace(/\s+/g, ' ').trim();
const toL = (lines: Line[]): L[] => lines.map((l) => ({ s: timeToSeconds(l.start), e: timeToSeconds(l.end), text: l.text }))
  .filter((l) => Number.isFinite(l.s) && Number.isFinite(l.e)).sort((a, b) => a.s - b.s);

/** Does the transcript have sentence punctuation (so sentence checks mean something)? */
export function isPunctuated(lines: Line[]): boolean {
  const text = lines.map((l) => l.text).join(' ');
  const words = text.split(/\s+/).filter(Boolean).length;
  const marks = (text.match(/[.!?…]/g) ?? []).length;
  return words > 0 && marks / words > 1 / 40;
}

const GAP = 0.7;      // a pause this long also ends a sentence
const BACK = 8;       // move a start back at most this far
const ON = 10;        // and an end on at most this far

/**
 * Move a clip's edges onto whole lines and whole sentences. The transcript
 * stamps are whole seconds, so "end" names the last line's start: the clip
 * runs to that line's end.
 */
export function snapBounds(lines: Line[], start: number, end: number, opts: { punctuated: boolean; payoff?: string }): { start: number; end: number; moved: string[] } {
  const ls = toL(lines);
  const moved: string[] = [];
  if (!ls.length || !(end >= start)) return { start, end, moved };
  // First line: the one stamped at the start second, else the one playing then.
  let i = ls.findIndex((l) => l.s >= start - 0.05 && l.s < start + 1);
  if (i < 0) i = ls.findIndex((l) => l.s <= start && l.e > start);
  if (i < 0) i = ls.findIndex((l) => l.s > start && l.s < start + 2);
  // Last line: the one stamped at the end second, else the one playing then.
  let j = -1;
  for (let k = ls.length - 1; k >= 0; k--) if (ls[k].s >= end - 0.05 && ls[k].s < end + 1) { j = k; break; }
  if (j < 0) j = ls.findIndex((l) => l.s <= end && l.e > end);
  if (j < 0) for (let k = ls.length - 1; k >= 0; k--) if (ls[k].e <= end + 0.5) { j = k; break; }
  if (i < 0 || j < 0 || j < i) return { start, end, moved };

  if (opts.punctuated) {
    const i0 = i;
    while (i > 0 && !endsSentence(ls[i - 1].text) && ls[i].s - ls[i - 1].e <= GAP && ls[i0].s - ls[i - 1].s <= BACK) i--;
    if (i < i0) moved.push('Starts earlier, at the beginning of the sentence.');
    const j0 = j;
    while (j + 1 < ls.length && !endsSentence(ls[j].text) && ls[j + 1].s - ls[j].e <= GAP && ls[j + 1].e - ls[j0].e <= ON) j++;
    if (j > j0) moved.push('Ends later, where the sentence ends.');
  }
  // The payoff the AI quoted, when it falls just after the end.
  const key = norm(opts.payoff ?? '').split(' ').slice(0, 6).join(' ');
  if (key.split(' ').length >= 3) {
    const inside = norm(ls.slice(i, j + 1).map((l) => l.text).join(' ')).includes(key);
    if (!inside) {
      for (let k = j + 1; k < ls.length && ls[k].s - ls[j].e <= 15; k++) {
        if (norm(ls.slice(j + 1, k + 1).map((l) => l.text).join(' ')).includes(key)) {
          j = k;
          while (opts.punctuated && j + 1 < ls.length && !endsSentence(ls[j].text) && ls[j + 1].s - ls[j].e <= GAP) j++;
          moved.push('Ends later, so the payoff is included.');
          break;
        }
      }
    }
  }
  return { start: Math.max(0, ls[i].s - 0.05), end: ls[j].e + 0.15, moved };
}

export interface ScoreInput {
  /** The whole transcript. */
  lines: Line[];
  start: number;
  end: number;
  /** The AI's overall score (0–100), if any. */
  ai?: number;
  scores?: { hook?: number; flow?: number; value?: number; trend?: number };
  payoff?: string;
  type?: Pick<ContentType, 'label' | 'weights' | 'sweet' | 'visual'>;
  punctuated?: boolean;
}

export interface ScoreResult {
  score: number;
  scores: { hook: number; flow: number; value: number; trend: number };
  /** Plain-language notes on what helped or hurt. */
  notes: string[];
}

const FILLER = /^(so|um+|uh+|erm|like|okay|ok|well|yeah|basically|anyway|right|you know|i mean)\b[\s,]*/i;
const NEEDS_CONTEXT = /\b(as i (said|mentioned)|like i (said|mentioned)|we (talked|were talking) about|i (just )?mentioned|going back to|that's why i said)\b/i;
const DANGLING = /^(and|but|because|which|whereas|also)\b/i;
const DEFAULT_W: ScoreWeights = { hook: 0.3, flow: 0.25, value: 0.3, trend: 0.15 };
const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

function clipLines(ls: L[], start: number, end: number): L[] {
  return ls.filter((l) => l.e > start + 0.05 && l.s < end - 0.05);
}

function firstSentence(cl: L[]): string {
  const text = cl.map((l) => l.text).join(' ').trim();
  const m = text.match(/^.*?[.!?…](\s|$)/);
  return (m ? m[0] : text.split(/\s+/).slice(0, 18).join(' ')).trim();
}

export function scoreClip(inp: ScoreInput): ScoreResult {
  const ls = toL(inp.lines);
  const cl = clipLines(ls, inp.start, inp.end);
  const punct = inp.punctuated ?? isPunctuated(inp.lines);
  const w = inp.type?.weights ?? DEFAULT_W;
  const notes: string[] = [];
  const ai = Number.isFinite(inp.ai) && (inp.ai ?? 0) > 0 ? clamp(inp.ai!) : undefined;
  const base = ai ?? 60;
  const s = { hook: inp.scores?.hook ?? base, flow: inp.scores?.flow ?? base, value: inp.scores?.value ?? base, trend: inp.scores?.trend ?? base };
  const duration = inp.end - inp.start;
  // Defects that hurt any clip come off the final score too, not only one part of it.
  let penalty = 0;

  if (cl.length) {
    // Opening line, checked here.
    const first = firstSentence(cl);
    const words: Word[] = first.split(/\s+/).filter(Boolean).map((t) => ({ text: t, t0: 0, t1: 0 }));
    const local = openingStrength(words);
    s.hook = Math.round(0.75 * s.hook + 0.25 * local);
    if (FILLER.test(first)) { s.hook -= 8; penalty += 3; notes.push('Opens with filler words.'); }
    else if (local >= 80) notes.push('Strong first line.');

    // Edges.
    const prev = ls.filter((l) => l.e <= cl[0].s + 0.05).pop();
    if (punct && prev && !endsSentence(prev.text) && cl[0].s - prev.e <= GAP) { s.flow -= 18; penalty += 7; notes.push('Starts in the middle of a sentence.'); }
    const last = cl[cl.length - 1];
    const next = ls.find((l) => l.s >= last.e - 0.05);
    if (punct && !endsSentence(last.text) && next && next.s - last.e <= GAP) { s.flow -= 15; penalty += 7; notes.push('Ends before the thought finishes.'); }

    // Context.
    const opening = cl.slice(0, 3).map((l) => l.text).join(' ');
    if (NEEDS_CONTEXT.test(opening)) { s.flow -= 12; penalty += 6; notes.push('Refers to something said earlier.'); }
    else if (DANGLING.test(first)) { s.flow -= 6; notes.push('Opens on a word that leans on the line before.'); }

    // Payoff the AI quoted.
    const key = norm(inp.payoff ?? '').split(' ').slice(0, 6).join(' ');
    if (key.split(' ').length >= 3) {
      if (norm(cl.map((l) => l.text).join(' ')).includes(key)) notes.push('The payoff is inside the clip.');
      else { s.value -= 12; penalty += 7; notes.push('The payoff the AI named isn’t inside the clip.'); }
    }

    // Pace: long silences make people swipe (not for visual content, where the picture carries it).
    const words2 = cl.map((l) => l.text).join(' ').split(/\s+/).filter(Boolean).length;
    if (!inp.type?.visual && duration > 8 && words2 / duration < 1.3) { s.flow -= 6; notes.push('Slow: long pauses between lines.'); }
  }

  for (const k of ['hook', 'flow', 'value', 'trend'] as const) s[k] = Math.round(clamp(s[k]));
  let score = w.hook * s.hook + w.flow * s.flow + w.value * s.value + w.trend * s.trend;
  const sum = w.hook + w.flow + w.value + w.trend;
  score /= sum || 1;
  if (ai != null) score = 0.8 * score + 0.2 * ai;
  score -= penalty;

  // Length against what works for this kind of video.
  const [lo, hi] = inp.type?.sweet ?? [20, 75];
  if (duration < lo) { score -= Math.min(8, ((lo - duration) / lo) * 12); if (duration < lo * 0.75) notes.push(`Short for ${inp.type?.label ?? 'this kind of'} clips (${lo}–${hi} s works best).`); }
  else if (duration > hi) { score -= Math.min(8, ((duration - hi) / hi) * 12); if (duration > hi * 1.25) notes.push(`Long for ${inp.type?.label ?? 'this kind of'} clips (${lo}–${hi} s works best).`); }

  return { score: Math.round(clamp(score, 1, 99)), scores: s, notes };
}

/** Keep the best `keep` clips: best score first, skipping ones that mostly overlap a better one. */
export function keepBest<T extends { start_time: number; end_time: number; score: number }>(clips: T[], keep: number): T[] {
  const out: T[] = [];
  for (const c of [...clips].sort((a, b) => b.score - a.score)) {
    const dup = out.some((o) => {
      const ov = Math.min(o.end_time, c.end_time) - Math.max(o.start_time, c.start_time);
      return ov > 0.5 * Math.min(o.end_time - o.start_time, c.end_time - c.start_time);
    });
    if (!dup) out.push(c);
    if (out.length >= keep) break;
  }
  return out.sort((a, b) => a.start_time - b.start_time);
}
