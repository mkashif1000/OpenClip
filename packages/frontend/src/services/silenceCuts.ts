/**
 * Silence & filler-word removal ("fluff remover").
 *
 * From the word timeline we compute the segments of a clip worth keeping:
 *   - long speech gaps are tightened to a short breath,
 *   - filler words ("um", "uh", "you know", …) are cut,
 *   - stutters / immediate word repeats ("I I I think") keep only the last.
 *
 * The renderer maps its constant-fps output grid through this piecewise
 * timeline, and the audio is extracted per kept segment and concatenated —
 * video and audio share the exact same cut list, so they cannot drift.
 * The Edit tab preview uses the same function to skip the same ranges live.
 */

import type { WhisperWord } from './whisperService';

export interface KeepSegment {
  start: number; // absolute source seconds
  end: number;
}

/** How aggressively to tighten pauses. */
export type SilenceLevel = 'natural' | 'tight' | 'gapless';

const LEVELS: Record<SilenceLevel, { maxGap: number; pad: number }> = {
  // Keeps a natural breath between sentences; only real dead air is removed.
  natural: { maxGap: 0.6, pad: 0.15 },
  // Fast-paced "jump cut" style used by most short-form creators.
  tight: { maxGap: 0.35, pad: 0.08 },
  // No pause anywhere: words run straight into each other (podcast shorts).
  gapless: { maxGap: 0.2, pad: 0.04 },
};

/** Single-token fillers that are (almost) never meaningful speech. */
const FILLER_WORDS = new Set([
  'um', 'umm', 'ummm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'ehm', 'em',
  'hmm', 'hm', 'mhm', 'mm', 'mmm', 'ah', 'ahh',
]);

/** Multi-word verbal tics. Only cut when explicitly requested (level-independent). */
const FILLER_PHRASES: string[][] = [
  ['you', 'know'],
  ['i', 'mean'],
  ['kind', 'of', 'like'],
  ['sort', 'of', 'like'],
];

/** Legit doubled words that must never be treated as a stutter. */
const DOUBLE_OK = new Set(['that', 'had', 'is', 'do', 'very', 'so', 'no', 'bye', 'ha', 'haha', 'really', 'go', 'now', 'yes', 'yeah', 'more', 'far', 'long']);

const MIN_KEEP = 0.15; // drop slivers shorter than this

export interface KeepSegmentOptions {
  /** When false, skip the automatic silence/filler-word cuts. */
  autoCuts?: boolean;
  /** Pause tightening strength (default 'natural'). */
  level?: SilenceLevel;
  /** Also cut verbal tics like "you know" / "I mean" (default true). */
  cutPhrases?: boolean;
  /** Only tighten pauses (no filler/stutter cuts) — for estimated word timing. */
  gapsOnly?: boolean;
  /** Additional source-time ranges to cut (e.g. user-disabled transcript words). */
  extraCutRanges?: Array<{ start: number; end: number }>;
}

const bare = (w: WhisperWord) => w.text.toLowerCase().replace(/[^a-z']/g, '').replace(/'/g, '');

/** Ranges (absolute seconds) the automatic remover would cut, before merging. */
export function computeAutoCuts(
  words: WhisperWord[],
  clipStart: number,
  clipEnd: number,
  options: Pick<KeepSegmentOptions, 'level' | 'cutPhrases' | 'gapsOnly'> = {},
): Array<{ start: number; end: number }> {
  const { maxGap, pad } = LEVELS[options.level ?? 'natural'];
  const gapsOnly = options.gapsOnly === true;
  const cutPhrases = options.cutPhrases !== false && !gapsOnly;
  const inRange = words
    .filter((w) => w.t1 > clipStart && w.t0 < clipEnd)
    .sort((a, b) => a.t0 - b.t0);
  const cuts: Array<{ start: number; end: number }> = [];
  if (!inRange.length) return cuts;

  // Leading / trailing dead air.
  if (inRange[0].t0 - clipStart > maxGap) cuts.push({ start: clipStart, end: inRange[0].t0 - pad });
  const last = inRange[inRange.length - 1];
  if (clipEnd - last.t1 > maxGap) cuts.push({ start: last.t1 + pad, end: clipEnd });

  const cutWord = (from: number, to: number) => {
    const a = inRange[from];
    const b = inRange[to];
    cuts.push({ start: Math.max(a.t0 - 0.03, clipStart), end: Math.min(b.t1 + 0.03, clipEnd) });
  };

  for (let i = 0; i < inRange.length; i++) {
    const cur = inRange[i];
    const t = bare(cur);

    if (!gapsOnly && FILLER_WORDS.has(t)) cutWord(i, i);

    // Stutter: same word said twice back-to-back with only a tiny gap.
    const next = inRange[i + 1];
    if (!gapsOnly && next && t.length > 0 && !DOUBLE_OK.has(t) && bare(next) === t && next.t0 - cur.t1 < 0.35 && t.length <= 6) {
      cutWord(i, i);
    }

    if (cutPhrases) {
      for (const phrase of FILLER_PHRASES) {
        if (i + phrase.length > inRange.length) continue;
        let ok = true;
        for (let k = 0; k < phrase.length; k++) {
          if (bare(inRange[i + k]) !== phrase[k]) { ok = false; break; }
        }
        // Only treat it as a tic when it is set apart by pauses on BOTH
        // sides — "do you know where" must survive, "…and, you know, …" not.
        if (ok) {
          const before = inRange[i - 1];
          const after = inRange[i + phrase.length];
          const gapBefore = before ? cur.t0 - before.t1 : 1;
          const gapAfter = after ? after.t0 - inRange[i + phrase.length - 1].t1 : 1;
          const punctBefore = before ? /[,.;!?]$/.test(before.text.trim()) : true;
          const punctAfter = /[,.;!?]$/.test(inRange[i + phrase.length - 1].text.trim());
          if ((gapBefore > 0.12 || punctBefore) && (gapAfter > 0.12 || punctAfter)) {
            cutWord(i, i + phrase.length - 1);
          }
        }
      }
    }

    if (next && next.t0 - cur.t1 > maxGap) {
      cuts.push({ start: cur.t1 + pad, end: next.t0 - pad });
    }
  }
  return cuts;
}

export function computeKeepSegments(
  words: WhisperWord[],
  clipStart: number,
  clipEnd: number,
  options: KeepSegmentOptions = { autoCuts: true },
): KeepSegment[] {
  const autoCuts = options.autoCuts !== false;
  const extras = options.extraCutRanges ?? [];
  const full: KeepSegment[] = [{ start: clipStart, end: clipEnd }];

  const cuts: Array<{ s: number; e: number }> = [];
  if (autoCuts && words.length) {
    for (const c of computeAutoCuts(words, clipStart, clipEnd, options)) cuts.push({ s: c.start, e: c.end });
  }
  // User-disabled ranges (transcript editor toggles).
  for (const r of extras) {
    const s = Math.max(r.start, clipStart);
    const e = Math.min(r.end, clipEnd);
    if (e - s > 0.01) cuts.push({ s, e });
  }

  if (!cuts.length) return full;

  // Merge overlapping cuts.
  cuts.sort((a, b) => a.s - b.s);
  const merged: Array<{ s: number; e: number }> = [];
  for (const c of cuts) {
    const s = Math.max(c.s, clipStart);
    const e = Math.min(c.e, clipEnd);
    if (e - s <= 0.01) continue;
    const prev = merged[merged.length - 1];
    if (prev && s <= prev.e + 0.01) prev.e = Math.max(prev.e, e);
    else merged.push({ s, e });
  }

  // Complement → keep segments.
  const keeps: KeepSegment[] = [];
  let cursor = clipStart;
  for (const c of merged) {
    if (c.s - cursor >= MIN_KEEP) keeps.push({ start: cursor, end: c.s });
    cursor = Math.max(cursor, c.e);
  }
  if (clipEnd - cursor >= MIN_KEEP) keeps.push({ start: cursor, end: clipEnd });

  const total = keeps.reduce((s, k) => s + (k.end - k.start), 0);
  // Safety: if cutting would leave almost nothing, keep the original clip.
  if (!keeps.length || total < 1) return full;
  return keeps;
}

/** Complement of keep segments inside the clip — handy for UI + preview skipping. */
export function cutsFromKeeps(keeps: KeepSegment[], clipStart: number, clipEnd: number): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  let cursor = clipStart;
  for (const k of keeps) {
    if (k.start - cursor > 0.01) out.push({ start: cursor, end: k.start });
    cursor = k.end;
  }
  if (clipEnd - cursor > 0.01) out.push({ start: cursor, end: clipEnd });
  return out;
}

export interface TimeMap {
  /** Total output duration after cuts. */
  duration: number;
  /** Source time for a given output time. */
  srcAt(outT: number): number;
}

export function makeTimeMap(keeps: KeepSegment[]): TimeMap {
  const starts: number[] = [];
  let acc = 0;
  for (const k of keeps) {
    starts.push(acc);
    acc += k.end - k.start;
  }
  const duration = acc;
  return {
    duration,
    srcAt(outT: number): number {
      if (outT <= 0) return keeps[0].start;
      for (let i = keeps.length - 1; i >= 0; i--) {
        if (outT >= starts[i]) {
          return Math.min(keeps[i].start + (outT - starts[i]), keeps[i].end);
        }
      }
      return keeps[keeps.length - 1].end;
    },
  };
}
