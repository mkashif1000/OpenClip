import type { ClipData, SubtitleEntry } from '@/types';
import { speakerAt } from '@viral-clipper/shared/rendering/captionExtras';
import { timeToSeconds } from '@viral-clipper/shared/utils';

/**
 * The caption lines to draw for a clip: the original transcript, or a stored
 * translation with the same timings. Translations never replace `entries`
 * (text cuts and silence removal depend on the original words).
 */
export function captionEntries(clip: ClipData | null | undefined, language?: string | null): SubtitleEntry[] {
  const entries = clip?.entries ?? [];
  if (!language || language === 'original') return entries;
  const lines = clip?.translations?.[language];
  if (!lines || lines.length !== entries.length) return entries;
  return entries.map((e, i) => ({ ...e, text: lines[i] || e.text }));
}

/** True when captions are shown in a translation (AI keywords/emoji are in the source language). */
export function isTranslated(language: string | null | undefined, clip: ClipData | null | undefined): boolean {
  return !!language && language !== 'original' && !!clip?.translations?.[language];
}

/** Speaker (0/1) for each caption line, from the speaker marks made in Edit. */
export function entrySpeakers(entries: SubtitleEntry[], turns: Array<{ t: number; speaker: number }>): number[] {
  return entries.map((e) => speakerAt(turns, timeToSeconds(e.start) + 0.05));
}
