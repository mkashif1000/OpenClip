import type { ClipData, ExportSettings } from '@/types';
import { keywordSet, zoomPlan, type ZoomWindow } from '@viral-clipper/shared/rendering/captionExtras';
import { timeToSeconds } from '@viral-clipper/shared/utils';
import { cameraFrom } from '@/lib/camera';

export type PunchIn = NonNullable<NonNullable<ClipData['edits']>['zooms']>[number];

/** The clip's punch-ins in source seconds: the edited list, else the automatic plan. */
export function punchIns(clip: ClipData, exp: Partial<ExportSettings> | null | undefined): ZoomWindow[] {
  if (clip.edits?.zooms) return clip.edits.zooms;
  const entries = clip.entries ?? [];
  return zoomPlan(entries, keywordSet(clip.keywords, entries), cameraFrom(exp));
}

const newId = () => `zoom_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** An editable copy of the current punch-ins (the automatic ones get ids on first edit). */
export function editablePunchIns(clip: ClipData, exp: Partial<ExportSettings> | null | undefined): PunchIn[] {
  return clip.edits?.zooms ?? punchIns(clip, exp).map((w, i) => ({ id: `zoom_auto_${i}`, start: w.start, end: w.end, amount: w.amount }));
}

/** How close a new punch-in goes: the kit's close-up for punch cameras, else a gentle push. */
export function defaultPunchAmount(exp: Partial<ExportSettings> | null | undefined): number {
  return exp?.camera_style === 'punch' ? exp.punch_amount ?? 1.7 : 1.16;
}

/** A punch-in at the playhead: the caption line being said, 1–3 s long, inside the clip. */
export function punchInAt(clip: ClipData, exp: Partial<ExportSettings> | null | undefined, at: number): PunchIn {
  const line = (clip.entries ?? []).find((e) => at >= timeToSeconds(e.start) - 0.05 && at < timeToSeconds(e.end));
  let start = line ? timeToSeconds(line.start) : at;
  if (at - start > 1) start = at;
  const lineEnd = line ? timeToSeconds(line.end) : at + 1.5;
  const end = Math.min(clip.end_time, Math.max(start + 1, Math.min(start + 3, lineEnd)));
  return { id: newId(), start: Math.max(clip.start_time, start), end, amount: defaultPunchAmount(exp) };
}

/** Keeps punch-ins sorted and from overlapping (a later one starts where the earlier ends). */
export function tidyPunchIns(list: PunchIn[]): PunchIn[] {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out: PunchIn[] = [];
  for (const z of sorted) {
    const prev = out[out.length - 1];
    const start = prev && z.start < prev.end ? prev.end : z.start;
    if (z.end - start >= 0.3) out.push({ ...z, id: z.id.startsWith('zoom_auto_') ? newId() : z.id, start });
  }
  return out;
}
