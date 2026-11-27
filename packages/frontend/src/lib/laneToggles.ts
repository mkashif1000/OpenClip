import type { ClipData, ClipEdits } from '@/types';

export type LaneId = 'broll' | 'sfx' | 'captions' | 'title' | 'music';

/**
 * The clip as the preview and the export should use it, with the timeline's
 * switched-off lanes taken out (B-roll, sounds, captions, title, music).
 * The edits themselves are kept, so switching a lane back on restores them.
 */
export function withLanes(clip: ClipData): ClipData {
  const off = clip.edits?.lanesOff;
  if (!off || !Object.values(off).some(Boolean)) return clip;
  const e: ClipEdits = { ...(clip.edits ?? {}) };
  if (off.broll) e.brolls = undefined;
  if (off.sfx) e.sfx = undefined;
  if (off.title) e.customTitle = '';
  if (off.music) e.musicTrack = 'none';
  return { ...clip, edits: e, ...(off.captions ? { entries: [], word_times: undefined } : {}) };
}
