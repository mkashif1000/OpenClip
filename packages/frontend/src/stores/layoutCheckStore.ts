import { create } from 'zustand';
import { useClipStore } from './clipStore';
import { useProjectStore } from './projectStore';
import { useStyleStore } from './styleStore';
import { autoLayoutChoices, choicesKey } from '@/lib/autoLayouts';

/**
 * Finding a clip's layouts (one person, 2–4 people, screen share, gameplay),
 * shared by the Edit tab (runs by itself when a clip opens) and its
 * "Check again" button. Progress per clip, so the Layout tool can show it.
 */
interface LayoutCheckState {
  progress: Record<string, number>;
  error: Record<string, string>;
}
export const useLayoutCheck = create<LayoutCheckState>(() => ({ progress: {}, error: {} }));

const running = new Map<string, AbortController>();

export async function runLayoutCheck(clipId: string): Promise<void> {
  if (running.has(clipId)) return;
  const clip = useClipStore.getState().clips.find((c) => c.clip_id === clipId);
  const project = useProjectStore.getState().currentProject;
  const choices = autoLayoutChoices(useStyleStore.getState().styles.export);
  const vf = project?.video_file;
  if (!clip || !vf?.path) return;
  const ctrl = new AbortController();
  running.set(clipId, ctrl);
  const set = (p: number | null, err?: string) => useLayoutCheck.setState((s) => {
    const progress = { ...s.progress }, error = { ...s.error };
    if (p === null) delete progress[clipId]; else progress[clipId] = p;
    if (err) error[clipId] = err; else delete error[clipId];
    return { progress, error };
  });
  set(0);
  try {
    const [{ opfsReadFile }, { detectLayouts }, { keepEditedSegments }, { withoutUndo }] = await Promise.all([
      import('@/services/opfs'), import('@/services/layoutDetect'), import('@/services/layoutPlanner'), import('@/lib/undoHistory'),
    ]);
    const file = await opfsReadFile(vf.path);
    const segments = choices.length ? await detectLayouts({
      file, clipStart: clip.start_time, clipEnd: clip.end_time,
      sourceWidth: vf.width ?? 1920, sourceHeight: vf.height ?? 1080,
      choices, signal: ctrl.signal, onProgress: (f) => set(f),
    }) : [];
    const latest = useClipStore.getState().clips.find((c) => c.clip_id === clipId);
    // A layout picked by hand while this ran wins.
    if (!latest || latest.edits?.layoutManual) { set(null); return; }
    const merged = keepEditedSegments(segments, latest.edits?.layoutSegments);
    await withoutUndo(() => useClipStore.getState().updateClipEdits(clipId, { layoutSegments: merged, layoutCheckedFor: choicesKey(choices) }));
    set(null);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') { set(null); return; }
    console.warn('Finding layouts failed:', err);
    set(null, 'Couldn’t check this clip’s layouts. Try again.');
  } finally {
    running.delete(clipId);
  }
}

export function stopLayoutCheck(clipId: string): void { running.get(clipId)?.abort(); }
