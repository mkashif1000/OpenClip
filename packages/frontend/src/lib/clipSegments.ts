/**
 * Stitched clip helpers shared by preview, export, and AI clip loading:
 *  - Auto Hook: detects whether a clip already opens with a solid hook; if not,
 *    finds the strongest 2–5 s moment inside the clip to prepend as a cold open.
 *  - Multi-section narrative clips: stitches non-contiguous transcript spans
 *    (fluff removed) into one seamless playback & export timeline.
 *  - Output-time caption remapping & monotonic run splitting for WebCodecs decode.
 */

import type { ClipData, SubtitleEntry } from '@/types';
import { secondsToSrtTime, timeToSeconds } from '@viral-clipper/shared/utils';

export interface PlaybackSegment {
  start: number;
  end: number;
  role: 'hook' | 'body';
}

export interface DetectedHook {
  start: number;
  end: number;
  text: string;
}

const HOOK_OPENERS = /\b(why|how|what if|ever wonder|here['’]?s why|here['’]?s how|the secret|nobody talks|no one talks|stop doing|never do|biggest mistake|the truth|actually|imagine|wait until|listen to this|watch this|you won['’]?t believe|did you know)\b/i;
const HOOK_PUNCH = /\b(crazy|insane|shocking|secret|hack|warning|dangerous|illegal|richest|worst|best|destroyed|ruined|changed my life|lost everything|million|billion|thousand|percent|mistake|truth|lie|scam|failed|quit|fired|broke|rich)\b/i;
const HOOK_CONTRAST = /\b(but here['’]?s|turns out|the problem is|most people|everyone thinks|instead of|until one day|and then everything)\b/i;
const WEAK_OPENER = /^(so\b|so basically|um+|uh+|yeah\b|well\b|anyway|hey guys|welcome back|like i said|all right so|okay so|you know)\b/i;

/** Score how gripping a spoken line (1.5–5.5 s) is as an opening hook (0–100). */
export function scoreHookLine(text: string, durationSec: number): number {
  const clean = text.replace(/\s+/g, ' ').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length < 4 || words.length > 28) return 0;
  let score = 16;
  if (clean.includes('?')) score += 24;
  if (clean.includes('!')) score += 10;
  if (HOOK_OPENERS.test(clean)) score += 20;
  if (HOOK_PUNCH.test(clean)) score += 16;
  if (HOOK_CONTRAST.test(clean)) score += 14;
  if (/(\$\s*\d|\b\d+\s*%|\b\d{2,}\b)/.test(clean)) score += 14;
  if (durationSec >= 1.8 && durationSec <= 4.8) score += 10;
  else if (durationSec > 6) score -= 12;
  if (WEAK_OPENER.test(clean)) score -= 18;
  return Math.max(0, Math.min(100, score));
}

/**
 * Check if a clip already opens with a solid hook. If the opening is weak and
 * a clearly stronger 2–5 s line appears later in the clip, return that segment
 * so Auto Hook can prepend it at the start. Returns null when the opening is
 * already strong enough or no better hook exists.
 */
export function detectAutoHook(clip: Pick<ClipData, 'start_time' | 'end_time' | 'duration' | 'entries'>): DetectedHook | null {
  const entries = clip.entries ?? [];
  if (entries.length < 3 || clip.duration < 12) return null;

  const timed = entries
    .map((e) => ({ start: timeToSeconds(e.start), end: timeToSeconds(e.end), text: e.text.replace(/\s+/g, ' ').trim() }))
    .filter((e) => e.end > e.start + 0.15 && e.text.length > 0);
  if (timed.length < 3) return null;

  // Score the opening ~4.5 seconds.
  const firstStart = timed[0].start;
  const openingEntries = timed.filter((e) => e.start - firstStart < 4.5);
  const openingText = openingEntries.map((e) => e.text).join(' ');
  const openingDur = Math.max(0.5, (openingEntries[openingEntries.length - 1]?.end ?? firstStart + 3) - firstStart);
  const openingScore = scoreHookLine(openingText, openingDur);
  // Already has a solid hook — leave the clip alone.
  if (openingScore >= 44) return null;

  // Scan candidate windows after the first 25% of the clip (and at least 4s in).
  const minStart = Math.max(firstStart + 4, clip.start_time + clip.duration * 0.22);
  const maxEnd = clip.end_time - 1.2;
  let best: (DetectedHook & { score: number }) | null = null;

  for (let i = 0; i < timed.length; i++) {
    const a = timed[i];
    if (a.start < minStart || a.end > maxEnd) continue;

    // Single entry or 2 adjacent entries forming a crisp 1.8–5.2 s hook.
    for (let span = 1; span <= 2 && i + span <= timed.length; span++) {
      const b = timed[i + span - 1];
      if (b.end > maxEnd) break;
      const dur = b.end - a.start;
      if (dur < 1.6 || dur > 5.5) continue;
      // Don't bridge across a big silence gap.
      if (span === 2 && timed[i + 1].start - a.end > 0.8) continue;
      const text = timed.slice(i, i + span).map((x) => x.text).join(' ');
      const score = scoreHookLine(text, dur);
      if (score >= 40 && score >= openingScore + 12 && (!best || score > best.score)) {
        best = { start: a.start, end: b.end, text, score };
      }
    }
  }

  return best ? { start: best.start, end: best.end, text: best.text } : null;
}

/** Subtract cut ranges from a single [start, end] span. */
export function subtractCuts(
  start: number,
  end: number,
  cuts: Array<{ start: number; end: number }> | undefined,
): Array<{ start: number; end: number }> {
  if (!cuts?.length) return end > start + 0.05 ? [{ start, end }] : [];
  const sorted = cuts
    .filter((c) => c.end > start && c.start < end && c.end > c.start)
    .sort((a, b) => a.start - b.start);
  const out: Array<{ start: number; end: number }> = [];
  let cursor = start;
  for (const c of sorted) {
    if (c.start > cursor + 0.05) out.push({ start: cursor, end: Math.min(c.start, end) });
    cursor = Math.max(cursor, c.end);
    if (cursor >= end) break;
  }
  if (end > cursor + 0.05) out.push({ start: cursor, end });
  return out;
}

/** True when playback/export needs stitched (multi-section or cold-open hook) sequencing. */
export function isStitchedPlayback(clip: ClipData | null | undefined, autoHookEnabled: boolean): boolean {
  if (!clip) return false;
  const hasHook = autoHookEnabled && !clip.edits?.hookDisabled && !!clip.edits?.hookSegment
    && clip.edits.hookSegment.end > clip.edits.hookSegment.start + 0.3;
  const hasMulti = (clip.segments?.length ?? 0) > 1;
  return hasHook || hasMulti;
}

/**
 * Resolve the ordered source segments to play/export for a clip:
 * optional Auto Hook cold-open first, followed by body segments (either
 * pre-computed keeps, or clip.segments / [start_time, end_time] minus cuts).
 */
export function resolvePlaybackSegments(
  clip: ClipData,
  autoHookEnabled: boolean,
  bodyKeeps?: Array<{ start: number; end: number }> | null,
  cutRanges?: Array<{ start: number; end: number }>,
): PlaybackSegment[] {
  const out: PlaybackSegment[] = [];
  const hook = autoHookEnabled && !clip.edits?.hookDisabled ? clip.edits?.hookSegment : null;
  if (hook && hook.end > hook.start + 0.3) {
    out.push({ start: hook.start, end: hook.end, role: 'hook' });
  }
  const baseBody = bodyKeeps?.length
    ? bodyKeeps
    : (clip.segments?.length ? clip.segments : [{ start: clip.start_time, end: clip.end_time }]);
  for (const seg of baseBody) {
    const kept = bodyKeeps?.length ? (seg.end > seg.start + 0.05 ? [seg] : []) : subtractCuts(seg.start, seg.end, cutRanges);
    for (const k of kept) out.push({ start: k.start, end: k.end, role: 'body' });
  }
  return out;
}

/**
 * Remap subtitle entries (and optional word timings / translations) from
 * source seconds onto contiguous output seconds starting at 0 for a stitched
 * segment list. Prevents timestamp collisions when a hook repeats a later line
 * and removes gaps between narrative sections.
 */
export function remapCaptionsToSegments(
  entries: SubtitleEntry[],
  wordTimes: Array<Array<[number, number]> | null> | undefined,
  segments: Array<{ start: number; end: number }>,
  translations?: Record<string, string[]>,
): {
  entries: SubtitleEntry[];
  wordTimes?: Array<Array<[number, number]> | null>;
  translations?: Record<string, string[]>;
  totalDuration: number;
} {
  const outEntries: SubtitleEntry[] = [];
  const outWords: Array<Array<[number, number]> | null> = [];
  const sourceIndices: number[] = [];

  const parsed = entries.map((e, idx) => ({
    idx,
    start: timeToSeconds(e.start),
    end: timeToSeconds(e.end),
    text: e.text,
  }));

  let cursor = 0;
  for (const seg of segments) {
    const segDur = Math.max(0, seg.end - seg.start);
    if (segDur <= 0.01) continue;
    for (const e of parsed) {
      const ovStart = Math.max(e.start, seg.start);
      const ovEnd = Math.min(e.end, seg.end);
      const ov = ovEnd - ovStart;
      const eDur = Math.max(0.05, e.end - e.start);
      if (ov <= 0.05 || (ov < 0.25 && ov / eDur < 0.4)) continue;

      const outS = cursor + (ovStart - seg.start);
      const outE = Math.max(outS + 0.08, cursor + (ovEnd - seg.start));
      outEntries.push({
        start: secondsToSrtTime(outS),
        end: secondsToSrtTime(outE),
        text: e.text,
      });
      sourceIndices.push(e.idx);

      if (wordTimes) {
        const wt = wordTimes[e.idx];
        if (wt) {
          const shifted: Array<[number, number]> = wt.map(([ws, we]) => {
            const cwS = Math.max(seg.start, Math.min(seg.end, ws));
            const cwE = Math.max(cwS + 0.02, Math.min(seg.end, we));
            return [cursor + (cwS - seg.start), cursor + (cwE - seg.start)];
          });
          outWords.push(shifted);
        } else {
          outWords.push(null);
        }
      }
    }
    cursor += segDur;
  }

  let outTranslations: Record<string, string[]> | undefined;
  if (translations) {
    outTranslations = {};
    for (const [lang, lines] of Object.entries(translations)) {
      outTranslations[lang] = sourceIndices.map((idx) => lines[idx] ?? entries[idx]?.text ?? '');
    }
  }

  return {
    entries: outEntries,
    ...(wordTimes ? { wordTimes: outWords } : {}),
    ...(outTranslations ? { translations: outTranslations } : {}),
    totalDuration: cursor,
  };
}

/** Source-time spans (punch-ins) onto the stitched output timeline, like remapCaptionsToSegments. */
export function remapSpansToSegments<T extends { start: number; end: number }>(
  spans: T[],
  segments: Array<{ start: number; end: number }>,
): T[] {
  const out: T[] = [];
  let cursor = 0;
  for (const seg of segments) {
    const segDur = Math.max(0, seg.end - seg.start);
    if (segDur <= 0.01) continue;
    for (const sp of spans) {
      const a = Math.max(sp.start, seg.start), b = Math.min(sp.end, seg.end);
      if (b - a > 0.05) out.push({ ...sp, start: cursor + (a - seg.start), end: cursor + (b - seg.start) });
    }
    cursor += segDur;
  }
  return out;
}

export interface MonotonicRun {
  /** Inclusive output frame index. */
  startIdx: number;
  /** Exclusive output frame index. */
  endIdx: number;
  /** Lowest source timestamp in this run. */
  minSrc: number;
  /** Highest source timestamp in this run. */
  maxSrc: number;
}

/**
 * Split a per-frame source-time array into monotonic runs suitable for
 * mp4Decoder (which requires non-decreasing frameTimes). Also splits across
 * large forward jumps (> maxGapSec) so multi-section narrative clips skip
 * unused footage via direct MP4 seeks instead of decoding wasted minutes.
 */
export function splitMonotonicRuns(
  frameSrcTimes: ArrayLike<number>,
  maxGapSec = 12,
): MonotonicRun[] {
  const n = frameSrcTimes.length;
  if (n === 0) return [];
  const runs: MonotonicRun[] = [];
  let startIdx = 0;
  for (let i = 1; i < n; i++) {
    const prev = frameSrcTimes[i - 1];
    const curr = frameSrcTimes[i];
    if (curr < prev - 0.001 || curr - prev > maxGapSec) {
      runs.push({
        startIdx,
        endIdx: i,
        minSrc: frameSrcTimes[startIdx],
        maxSrc: frameSrcTimes[i - 1],
      });
      startIdx = i;
    }
  }
  runs.push({
    startIdx,
    endIdx: n,
    minSrc: frameSrcTimes[startIdx],
    maxSrc: frameSrcTimes[n - 1],
  });
  return runs;
}
