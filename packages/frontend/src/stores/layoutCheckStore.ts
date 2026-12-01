import { create } from 'zustand';
import type { LayoutSegment } from '@viral-clipper/shared/rendering/geometry';
import { useClipStore } from './clipStore';
import { useProjectStore } from './projectStore';
import { useStyleStore } from './styleStore';
import { autoLayoutChoices, choicesKey, needsLayoutCheck } from '@/lib/autoLayouts';
import type { ClipData } from '@/types';

/**
 * Finding a clip's layouts (one person, 2–4 people, screen share, gameplay).
 * One runner for everything: the Edit tab (when a clip opens), its "Check
 * again" button, and the export (clips never opened in Edit). A check that's
 * already running is shared, never started twice.
 */
interface LayoutCheckState {
  progress: Record<string, number>;
  error: Record<string, string>;
}
export const useLayoutCheck = create<LayoutCheckState>(() => ({ progress: {}, error: {} }));

interface Run { ctrl: AbortController; promise: Promise<LayoutSegment[] | null>; holds: number }
const running = new Map<string, Run>();

const setStatus = (clipId: string, p: number | null, err?: string) => useLayoutCheck.setState((s) => {
  const progress = { ...s.progress }, error = { ...s.error };
  if (p === null) delete progress[clipId]; else progress[clipId] = p;
  if (err) error[clipId] = err; else delete error[clipId];
  return { progress, error };
});

/**
 * Check a clip and save the result (keeping stretches you changed by hand).
 * Resolves to the saved segments, or null when it couldn't run.
 * `hold`: the caller needs the result (export), so leaving the clip in Edit won't stop it.
 */
export function runLayoutCheck(clipId: string, opts: { hold?: boolean } = {}): Promise<LayoutSegment[] | null> {
  const existing = running.get(clipId);
  if (existing) { if (opts.hold) existing.holds++; return existing.promise; }
  const ctrl = new AbortController();
  const run: Run = { ctrl, holds: opts.hold ? 1 : 0, promise: Promise.resolve(null) };
  run.promise = (async () => {
    const clip = useClipStore.getState().clips.find((c) => c.clip_id === clipId);
    const project = useProjectStore.getState().currentProject;
    const choices = autoLayoutChoices(useStyleStore.getState().styles.export);
    const vf = project?.video_file;
    if (!clip || !vf?.path) return null;
    setStatus(clipId, 0);
    try {
      const [{ isDownloaded, FACE_MODEL }, { opfsReadFile }, { detectLayouts }, { keepEditedSegments }, { withoutUndo }] = await Promise.all([
        import('@/services/modelManager'), import('@/services/opfs'), import('@/services/layoutDetect'),
        import('@/services/layoutPlanner'), import('@/lib/undoHistory'),
      ]);
      if (choices.length && !(await isDownloaded(FACE_MODEL))) {
        setStatus(clipId, null, `Finding layouts needs face detection (${FACE_MODEL.sizeMB} MB, one-time download).`);
        return null;
      }
      const file = await opfsReadFile(vf.path);
      const trackingMode = useStyleStore.getState().styles.export.face_tracking_mode;
      const fresh = choices.length ? await detectLayouts({
        file, clipStart: clip.start_time, clipEnd: clip.end_time,
        sourceWidth: vf.width ?? 1920, sourceHeight: vf.height ?? 1080,
        choices, trackingMode, signal: ctrl.signal, onProgress: (f) => setStatus(clipId, f),
      }) : [];
      const latest = useClipStore.getState().clips.find((c) => c.clip_id === clipId);
      // A layout picked by hand while this ran wins.
      if (!latest || latest.edits?.layoutManual) { setStatus(clipId, null); return null; }
      const merged = keepEditedSegments(fresh, latest.edits?.layoutSegments);
      await withoutUndo(() => useClipStore.getState().updateClipEdits(clipId, { layoutSegments: merged, layoutCheckedFor: choicesKey(choices, trackingMode === 'rapid') }));
      setStatus(clipId, null);
      return merged;
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') { setStatus(clipId, null); return null; }
      console.warn('Finding layouts failed:', err);
      setStatus(clipId, null, 'Couldn’t check this clip’s layouts. Try again.');
      return null;
    } finally {
      running.delete(clipId);
    }
  })();
  running.set(clipId, run);
  return run.promise;
}

/** Leaving a clip in Edit: stop its check unless an export is waiting for it. */
export function stopLayoutCheck(clipId: string): void {
  const run = running.get(clipId);
  if (run && run.holds === 0) run.ctrl.abort();
}

/** For the export: this clip's layouts, checking it first when it hasn't been (or its choices changed). */
export async function layoutsForExport(clip: ClipData): Promise<LayoutSegment[] | undefined> {
  if (!needsLayoutCheck(clip, useStyleStore.getState().styles.export)) return clip.edits?.layoutSegments;
  const result = await runLayoutCheck(clip.clip_id, { hold: true });
  return result ?? clip.edits?.layoutSegments;
}
