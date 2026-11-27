import type { MusicPlan, MusicDuckLevel } from '@viral-clipper/shared/rendering/musicMix';
import { timeToSeconds } from '@viral-clipper/shared/utils';
import type { ClipData, ExportSettings } from '@/types';

/** The clip's music duck level: its own setting, else the template's on/off. */
export function musicDuckOf(clip: ClipData | null | undefined, exp: Partial<ExportSettings> | undefined): MusicDuckLevel {
  return clip?.edits?.music?.duck ?? templateDuck(exp);
}

/** The template / export setting as a level. */
export function templateDuck(exp: Partial<ExportSettings> | undefined): MusicDuckLevel {
  const d = exp?.music_duck;
  return d === true ? 'medium' : d === 'light' || d === 'medium' || d === 'strong' ? d : 'off';
}

/** Where the music sits in the clip (absolute source seconds), clamped to the clip. */
export function musicRangeOf(clip: ClipData): { start: number; end: number } {
  const m = clip.edits?.music;
  const start = Math.max(clip.start_time, Math.min(clip.end_time, m?.start ?? clip.start_time));
  const end = Math.max(start, Math.min(clip.end_time, m?.end ?? clip.end_time));
  return { start, end };
}

/** Where the title sits (absolute source seconds): the clip's own range, else the template's timing. */
export function titleRangeOf(clip: ClipData, showSeconds?: number): { start: number; end: number } {
  const r = clip.edits?.titleRange;
  if (r) {
    const start = Math.max(clip.start_time, Math.min(clip.end_time, r.start));
    return { start, end: Math.max(start, Math.min(clip.end_time, r.end)) };
  }
  return { start: clip.start_time, end: showSeconds ? Math.min(clip.end_time, clip.start_time + showSeconds) : clip.end_time };
}

/** Speech spans (seconds from the clip start) from the captions, small gaps joined. */
export function speechSpans(clip: ClipData): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const e of clip.entries ?? []) {
    const s = timeToSeconds(e.start) - clip.start_time, t = timeToSeconds(e.end) - clip.start_time;
    if (t <= 0 || s >= clip.duration) continue;
    const last = spans[spans.length - 1];
    if (last && s - last[1] < 0.25) last[1] = Math.max(last[1], t);
    else spans.push([Math.max(0, s), t]);
  }
  return spans;
}

/** Music plan for the preview, in seconds from the clip start. */
export function musicPlanFor(clip: ClipData | null | undefined, exp: Partial<ExportSettings> | undefined): MusicPlan | undefined {
  if (!clip) return undefined;
  const m = clip.edits?.music;
  const duck = musicDuckOf(clip, exp);
  const r = musicRangeOf(clip);
  return {
    startSec: r.start - clip.start_time,
    endSec: r.end - clip.start_time,
    fadeIn: m?.fadeIn ?? 0,
    fadeOut: m?.fadeOut ?? 0,
    duck,
    ...(duck !== 'off' ? { speech: speechSpans(clip) } : {}),
  };
}
