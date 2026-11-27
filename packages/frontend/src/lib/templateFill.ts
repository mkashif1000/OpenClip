import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
import { computeOutputDims } from '@/lib/outputDims';

/**
 * "Fill in what I can" for a template: turn on what the look relies on and
 * add B-roll to every clip that has none yet (from your library first, then
 * free stock when keys are set). Things only you can do (downloads, keys)
 * stay in the checklist.
 */
export async function fillTemplate(onStatus: (t: string) => void, signal?: AbortSignal): Promise<{ settings: number; brollClips: number; brollItems: number }> {
  const st = useStyleStore.getState();
  const e = st.styles.export;
  const project = useProjectStore.getState().currentProject;
  const patch: Record<string, unknown> = {};
  if ((e.camera_style === 'punch' || e.reaction_shots) && e.face_tracking === false) patch.face_tracking = true;
  if (e.broll_density && !e.broll) patch.broll = true;
  const h = Math.min(project?.video_file?.width ?? 0, project?.video_file?.height ?? 0);
  if (e.camera_style === 'punch' && h && h < 1400 && (e.punch_amount ?? 1.7) > 1.4) patch.punch_amount = 1.35;
  if (Object.keys(patch).length) st.setExportSettings(patch);

  let brollClips = 0, brollItems = 0;
  if (project && (e.broll || e.broll_density)) {
    const { generateAutoBroll } = await import('@/services/brollAuto');
    const dims = computeOutputDims(e, project.video_file?.width, project.video_file?.height);
    const clips = useClipStore.getState().clips.filter((c) => !(c.edits?.brolls?.length));
    for (let i = 0; i < clips.length; i++) {
      signal?.throwIfAborted();
      const clip = clips[i];
      onStatus(`Adding B-roll to clip ${i + 1} of ${clips.length}…`);
      try {
        const r = await generateAutoBroll({ project, clip, vertical: dims.height > dims.width, signal,
          density: e.broll_density, transition: e.broll_transition, grade: e.broll_grade });
        if (r.items.length) {
          await useClipStore.getState().updateClipEdits(clip.clip_id, { brolls: r.items });
          brollClips++; brollItems += r.items.length;
        }
      } catch (err) { if ((err as Error).name === 'AbortError') throw err; }
    }
  }
  return { settings: Object.keys(patch).length, brollClips, brollItems };
}
