import { create } from 'zustand';
import type { ClipData, ClipEdits } from '@/types';
import { dbSaveClips, dbUpdateClip, dbDeleteClip, dbAddClip } from '@/services/db';
import {
  detectClipsFromSrt, loadClipsFromJsonFile, loadClipsFromJsonData,
  createManualClip, extractEntriesForRange,
} from '@/services/clipDetector';
import { getCurrentProjectId, useProjectStore } from './projectStore';

// ─── Coalesced persistence ────────────────────────────────────────────────
// Each clip has at most one pending IndexedDB write. Rapid updates (typing a
// title, dragging a B-roll chip) replace the pending snapshot instead of
// queueing dozens of writes, which used to make the editor stutter.
const PERSIST_DELAY_MS = 180;
const pendingPersist = new Map<string, {
  timer: ReturnType<typeof setTimeout>;
  read: () => ClipData | undefined;
  projectId: string;
  waiters: Array<{ resolve: () => void; reject: (e: unknown) => void }>;
}>();

function schedulePersist(projectId: string, clipId: string, read: () => ClipData | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const prev = pendingPersist.get(clipId);
    if (prev) clearTimeout(prev.timer);
    const waiters = prev?.waiters ?? [];
    waiters.push({ resolve, reject });
    const timer = setTimeout(() => void flushClip(clipId), PERSIST_DELAY_MS);
    pendingPersist.set(clipId, { timer, read, projectId, waiters });
  });
}

async function flushClip(clipId: string): Promise<void> {
  const entry = pendingPersist.get(clipId);
  if (!entry) return;
  clearTimeout(entry.timer);
  pendingPersist.delete(clipId);
  const latest = entry.read();
  try {
    if (latest) await dbUpdateClip(entry.projectId, clipId, latest);
    entry.waiters.forEach((w) => w.resolve());
  } catch (err) {
    entry.waiters.forEach((w) => w.reject(err));
  }
}

/** Write every pending clip edit now (before rendering, switching projects…). */
export async function flushPendingClipWrites(): Promise<void> {
  await Promise.all([...pendingPersist.keys()].map((id) => flushClip(id)));
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { void flushPendingClipWrites(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushPendingClipWrites();
  });
}

interface ClipState {
  clips: ClipData[];
  selectedClipId: string | null;

  setClips: (clips: ClipData[]) => void;
  selectClip: (id: string | null) => void;
  detectClips: (srtFileId: string, params: { min_duration: number; max_duration: number; max_clips: number }) => Promise<void>;
  loadJsonClips: (jsonFileId: string, srtFileId: string) => Promise<void>;
  /** Load clips from parsed JSON (e.g. pasted from a chatbot). Returns count. */
  /** typeId: the kind of video (default: the one picked on the setup page); keep: keep only the best this many. */
  loadClipsFromParsed: (jsonData: unknown, opts?: { typeId?: string; keep?: number }) => Promise<number>;
  addClip: (data: { title: string; start_time: number; end_time: number }) => Promise<string | undefined>;
  updateClip: (clipId: string, data: Partial<ClipData>) => Promise<void>;
  /** Patch clip.edits against the latest state (undefined values delete keys). */
  updateClipEdits: (clipId: string, patch: Partial<ClipEdits>) => Promise<void>;
  removeClip: (clipId: string) => Promise<void>;
  updateClipStatus: (clipId: string, status: ClipData['status'], outputFile?: string, outputBlob?: Blob) => void;
  refreshEntriesForClip: (clipId: string, srtFileId: string) => Promise<void>;
}

/** The kind of video picked on the setup page (none for 'auto' or not picked). */
async function pickedType(): Promise<string | undefined> {
  const { useClipFindPrefs } = await import('@/lib/clipFindPrefs');
  const g = useClipFindPrefs.getState().genre;
  return g && g !== 'auto' ? g : undefined;
}

export const useClipStore = create<ClipState>((set, get) => ({
  clips: [],
  selectedClipId: null,

  setClips: (clips) => {
    set({ clips });
    const projectId = getCurrentProjectId();
    if (projectId) dbSaveClips(projectId, clips).catch(console.error);
  },

  selectClip: (id) => set({ selectedClipId: id }),

  detectClips: async (srtFileId, params) => {
    const projectId = getCurrentProjectId();
    if (!projectId) return;

    const { withAutoHook } = await import('@/lib/kitAfterClips');
    const clips = await withAutoHook(await detectClipsFromSrt(srtFileId, params));
    if (!clips.length) throw new Error('No clips matched. Try a shorter minimum length or the AI finder. Existing clips were kept.');
    await dbSaveClips(projectId, clips);
    if (getCurrentProjectId() === projectId) set({ clips });
  },

  loadJsonClips: async (jsonFileId, srtFileId) => {
    const projectId = getCurrentProjectId();
    if (!projectId) return;

    const { withKitMusic, withAutoHook, withStartLayout, translateForKit } = await import('@/lib/kitAfterClips');
    const clips = await withStartLayout(await withAutoHook(await withKitMusic(await loadClipsFromJsonFile(jsonFileId, srtFileId, { typeId: await pickedType() }))));
    if (!clips.length) throw new Error('No usable clips found in this JSON. Existing clips were kept.');
    await dbSaveClips(projectId, clips);
    if (getCurrentProjectId() === projectId) { set({ clips }); translateForKit(); }
  },

  loadClipsFromParsed: async (jsonData, opts = {}) => {
    const projectId = getCurrentProjectId();
    if (!projectId) return 0;
    const proj = useProjectStore.getState().currentProject;
    const srtId = proj?.srt_file?.path;
    if (!srtId) throw new Error('Generate or upload subtitles first, then load clips.');

    const { withKitMusic, withAutoHook, withStartLayout, translateForKit } = await import('@/lib/kitAfterClips');
    const clips = await withStartLayout(await withAutoHook(await withKitMusic(await loadClipsFromJsonData(jsonData, srtId, { ...opts, typeId: opts.typeId ?? (await pickedType()) }))));
    if (!clips.length) return 0;
    await dbSaveClips(projectId, clips);
    if (getCurrentProjectId() === projectId) { set({ clips }); translateForKit(); }
    return clips.length;
  },

  addClip: async (data) => {
    const projectId = getCurrentProjectId();
    if (!projectId) return;

    const { clips } = get();
    const clip = createManualClip(data.title, data.start_time, data.end_time, clips.length);
    // Captions for the range come from the project's transcript.
    const srt = useProjectStore.getState().currentProject?.srt_file?.path;
    if (srt) {
      try {
        clip.entries = await extractEntriesForRange(srt, data.start_time, data.end_time);
        clip.preview_text = clip.entries.slice(0, 3).map((e) => e.text).join(' ').slice(0, 160);
      } catch (e) { console.warn('Could not read captions for the new clip:', e); }
    }
    await dbAddClip(projectId, clip);
    set((s) => ({ clips: [...s.clips, clip] }));
    return clip.clip_id;
  },

  updateClip: async (clipId, data) => {
    const projectId = getCurrentProjectId();
    if (!projectId) return;

    // Recalculate duration if times changed
    const existing = get().clips.find((c) => c.clip_id === clipId);
    if (!existing) return;
    const updates = { ...data };
    if (data.start_time !== undefined || data.end_time !== undefined) {
      const st = data.start_time ?? existing.start_time;
      const et = data.end_time ?? existing.end_time;
      updates.duration = et - st;
    }

    // Optimistic: the UI updates instantly (typing, dragging, toggles never
    // wait on IndexedDB). Persistence is coalesced per clip so a drag that
    // fires 60 updates/sec costs one write.
    set((s) => ({
      clips: s.clips.map((c) => (c.clip_id === clipId ? { ...c, ...updates } : c)),
    }));
    // Resolve right away (UI never waits on the debounce); a failed write is
    // logged and retried by the next edit or the flush before rendering.
    schedulePersist(projectId, clipId, () => get().clips.find((c) => c.clip_id === clipId))
      .catch((err) => console.error('Saving clip edit failed:', err));
  },

  updateClipEdits: async (clipId, patch) => {
    // Merge against the LATEST store state, never a stale render closure, so
    // two quick edits (e.g. title + font) can't overwrite each other.
    const current = get().clips.find((c) => c.clip_id === clipId);
    if (!current) return;
    let merged: ClipEdits = { ...(current.edits ?? {}), ...patch };
    // New B-roll gets the template's out animation and cut sounds; linked sounds follow their piece.
    if ('brolls' in patch) {
      const [{ withLinkedSfx }, { useStyleStore }] = await Promise.all([import('@/lib/brollSfx'), import('./styleStore')]);
      const latest = get().clips.find((c) => c.clip_id === clipId)?.edits ?? current.edits;
      merged = withLinkedSfx(latest, { ...(latest ?? {}), ...patch }, useStyleStore.getState().styles.export);
    }
    for (const key of Object.keys(merged) as Array<keyof ClipEdits>) {
      if (merged[key] === undefined) delete merged[key];
    }
    await get().updateClip(clipId, { edits: merged });
  },

  removeClip: async (clipId) => {
    const pending = pendingPersist.get(clipId);
    if (pending) {
      clearTimeout(pending.timer);
      pendingPersist.delete(clipId);
      pending.waiters.forEach((w) => w.resolve());
    }
    const gone = get().clips.find((c) => c.clip_id === clipId);
    if (gone) {
      const videoDur = useProjectStore.getState().currentProject?.video_file?.duration ?? 0;
      void import('@/lib/clipAssist').then(({ recordTaste }) => recordTaste((t) => {
        t.deleted++; t.deletedSec += gone.duration;
        if (videoDur && gone.start_time < videoDur * 0.1) t.deletedEarly++;
      }));
    }
    await dbDeleteClip(clipId);
    set((s) => ({
      clips: s.clips.filter((c) => c.clip_id !== clipId),
      selectedClipId: s.selectedClipId === clipId ? null : s.selectedClipId,
    }));
  },

  updateClipStatus: (clipId, status, outputFile, _outputBlob) => {
    const projectId = getCurrentProjectId();
    set((s) => ({
      clips: s.clips.map((c) =>
        c.clip_id === clipId
          ? { ...c, status, output_file: outputFile ?? c.output_file }
          : c,
      ),
    }));
    if (projectId) {
      dbUpdateClip(projectId, clipId, {
        status,
        output_file: outputFile,
      }).catch(console.error);
    }
  },

  refreshEntriesForClip: async (clipId, srtFileId) => {
    const clip = get().clips.find((c) => c.clip_id === clipId);
    if (!clip) return;
    const entries = await extractEntriesForRange(srtFileId, clip.start_time, clip.end_time);
    // Translations are aligned to the old lines; drop them rather than show the wrong text.
    await get().updateClip(clipId, { entries, translations: undefined });
  },
}));
