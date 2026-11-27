import { useEffect, useState } from 'react';
import type { ClipData } from '@/types';
import { useClipStore } from '@/stores/clipStore';

const running = new Set<string>();

/**
 * Full frame: find the speaker's face (a few frames, in the background) and
 * save it on the clip, so every preview frames them. Runs for any clip that
 * has no framing yet, in the Edit and Templates previews alike, and again as
 * soon as face detection is downloaded. Returns true while it's looking.
 */
export function useAutoFocus(clip: ClipData | null | undefined, videoOpfsId: string | undefined): boolean {
  const [finding, setFinding] = useState(false);
  const [modelsTick, setModelsTick] = useState(0);
  useEffect(() => {
    let off: (() => void) | undefined;
    void import('@/services/modelManager').then((mm) => { off = mm.onModelsChanged(() => setModelsTick((v) => v + 1)); });
    return () => off?.();
  }, []);
  useEffect(() => {
    if (!clip || !videoOpfsId || (clip.edits?.layout ?? 'standard') !== 'standard' || clip.edits?.autoFocus) return;
    const key = `${clip.clip_id}:${modelsTick}`;
    if (running.has(key)) return;
    let live = true;
    const t = window.setTimeout(async () => {
      const mm = await import('@/services/modelManager');
      if (!(await mm.isDownloaded(mm.FACE_MODEL))) return; // tried again once face detection is downloaded
      running.add(key);
      if (live) setFinding(true);
      try {
        const { estimateFocus } = await import('@/services/frameFocus');
        const f = await estimateFocus(videoOpfsId, clip.start_time, clip.end_time);
        // Only save a real result: "no face found" stays unset so it can try again later.
        if (f) await useClipStore.getState().updateClipEdits(clip.clip_id, { autoFocus: f });
      } catch { /* stays centred */ }
      finally { running.delete(key); if (live) setFinding(false); }
    }, 1200);
    return () => { live = false; clearTimeout(t); };
  }, [clip?.clip_id, clip?.edits?.layout, clip?.edits?.autoFocus, videoOpfsId, modelsTick]); // eslint-disable-line react-hooks/exhaustive-deps
  return finding;
}
