/**
 * Several videos at once: each becomes its own project, and a queue works
 * through them one at a time (one at a time keeps low-end laptops usable):
 *   1. transcribe (on this computer, or AssemblyAI with a key)
 *   2. find clips with the free AI model, when an OpenRouter key is set
 * The queue is saved, so a closed tab or a crash picks up where it stopped.
 */

import { create } from 'zustand';
import type { Project } from '@/types';
import type { TranscribeEngine } from './transcribeProject';

export interface BatchItem {
  projectId: string;
  name: string;
  status: 'waiting' | 'transcribing' | 'finding' | 'done' | 'error';
  pct?: number;
  detail?: string;
  clips?: number;
  error?: string;
}

interface BatchState {
  items: BatchItem[];
  running: boolean;
  engine: TranscribeEngine;
  language: string;
  autoFind: boolean;
  add: (items: Array<{ projectId: string; name: string }>) => void;
  set: (patch: Partial<Pick<BatchState, 'engine' | 'language' | 'autoFind'>>) => void;
  start: () => void;
  stop: () => void;
  clearFinished: () => void;
  remove: (projectId: string) => void;
  retry: (projectId: string) => void;
}

const KEY = 'openclip_batch_v1';
type Saved = Pick<BatchState, 'items' | 'engine' | 'language' | 'autoFind'>;
function loadSaved(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null') as Saved | null;
    // Anything that was mid-way when the tab closed goes back to waiting.
    if (s) return { ...s, items: s.items.map((i) => (i.status === 'transcribing' || i.status === 'finding' ? { ...i, status: 'waiting', pct: undefined, detail: 'Will resume' } : i)) };
  } catch { /* fresh */ }
  return { items: [], engine: 'local', language: 'auto', autoFind: true };
}

let abort: AbortController | null = null;

export const useBatchStore = create<BatchState>((set, get) => {
  const persist = () => {
    const { items, engine, language, autoFind } = get();
    try { localStorage.setItem(KEY, JSON.stringify({ items, engine, language, autoFind })); } catch { /* full */ }
  };
  const patch = (projectId: string, p: Partial<BatchItem>) => {
    set((s) => ({ items: s.items.map((i) => (i.projectId === projectId ? { ...i, ...p } : i)) }));
    persist();
  };

  const run = async () => {
    if (get().running) return;
    set({ running: true });
    abort = new AbortController();
    const signal = abort.signal;
    try {
      for (;;) {
        const next = get().items.find((i) => i.status === 'waiting');
        if (!next || signal.aborted) break;
        try {
          await processOne(next.projectId, signal, (p) => patch(next.projectId, p));
        } catch (err) {
          if ((err as Error)?.name === 'AbortError' || signal.aborted) { patch(next.projectId, { status: 'waiting', detail: 'Paused', pct: undefined }); break; }
          patch(next.projectId, { status: 'error', error: (err as Error)?.message || 'Something went wrong.', pct: undefined });
        }
      }
    } finally {
      set({ running: false });
      abort = null;
      persist();
    }
  };

  return {
    ...loadSaved(),
    running: false,
    add: (items) => {
      set((s) => ({ items: [...s.items.filter((i) => !items.some((n) => n.projectId === i.projectId)), ...items.map((i) => ({ ...i, status: 'waiting' as const }))] }));
      persist();
    },
    set: (p) => { set(p); persist(); },
    start: () => { void run(); },
    stop: () => { abort?.abort(); },
    clearFinished: () => { set((s) => ({ items: s.items.filter((i) => i.status !== 'done' && i.status !== 'error') })); persist(); },
    retry: (projectId) => patch(projectId, { status: 'waiting', error: undefined, detail: undefined }),
    remove: (projectId) => { set((s) => ({ items: s.items.filter((i) => i.projectId !== projectId) })); persist(); },
  };
});

/** Number of clips to ask for: about one per 7 minutes, 5 to 20. */
export function clipsForDuration(sec: number): number {
  return Math.max(5, Math.min(20, Math.round(sec / 60 / 7)));
}

async function processOne(projectId: string, signal: AbortSignal, report: (p: Partial<BatchItem>) => void): Promise<void> {
  const { dbGetProject, dbGetClips, dbSaveClips } = await import('./db');
  let project = await dbGetProject(projectId);
  if (!project) throw new Error('This project was deleted.');
  const { engine, language, autoFind } = useBatchStore.getState();

  if (!project.srt_file?.path) {
    report({ status: 'transcribing', pct: 0, detail: 'Starting', error: undefined });
    const { transcribeProject } = await import('./transcribeProject');
    const { useSettingsStore } = await import('@/stores/settingsStore');
    const updates = await transcribeProject(project, {
      engine, language, assemblyaiKey: useSettingsStore.getState().assemblyaiKey, signal,
      onProgress: (p) => report({ pct: p.pct, detail: p.detail }),
    });
    project = { ...project, ...updates } as Project;
    await refreshIfOpen(projectId);
  }
  signal.throwIfAborted();

  const { hasOpenRouter } = await import('./openRouter');
  const existing = await dbGetClips(projectId);
  if (autoFind && hasOpenRouter() && !existing.length) {
    report({ status: 'finding', pct: undefined, detail: 'Finding clips with AI' });
    const clips = await findClipsFor(project, signal, (detail) => report({ detail }));
    if (clips.length) {
      await dbSaveClips(projectId, clips);
      await refreshIfOpen(projectId);
    }
    report({ status: 'done', clips: clips.length, detail: clips.length ? undefined : 'No clips came back; open it to try again' });
    return;
  }
  report({ status: 'done', clips: existing.length || undefined, detail: existing.length ? undefined : 'Transcribed. Open it to find clips' });
}

async function findClipsFor(project: Project, signal: AbortSignal, say: (s: string) => void) {
  const srtId = project.srt_file!.path;
  const [{ buildTranscriptForPrompt, loadClipsFromJsonData }, { buildClipPrompt }, { splitTranscript, LONG_TRANSCRIPT_WORDS, tasteNote, loadTaste }, { chat }, { sanitizeAndParseClipsJson }, lib] = await Promise.all([
    import('./clipDetector'), import('@/lib/clipPrompt'), import('@/lib/clipAssist'), import('./openRouter'), import('@/lib/clipJsonParse'), import('./brollLibrary'),
  ]);
  const { text, words } = await buildTranscriptForPrompt(srtId, project.visual_notes_off ? undefined : project.visual_notes);
  const total = clipsForDuration(project.video_file?.duration ?? 0);
  const extra = [tasteNote(loadTaste()), lib.libraryHint(await lib.loadLibrary())].filter(Boolean).join(String.fromCharCode(10));
  const parts = words > LONG_TRANSCRIPT_WORDS ? splitTranscript(text) : [{ index: 0, text, start: 0, end: 0, words }];
  const replies: unknown[] = [];
  for (let i = 0; i < parts.length; i++) {
    signal.throwIfAborted();
    if (parts.length > 1) say(`Finding clips: part ${i + 1} of ${parts.length}`);
    const share = Math.max(1, Math.round((total * parts[i].words) / Math.max(words, 1)));
    const prompt = buildClipPrompt({
      transcript: parts[i].text, numClips: share, wantTitles: true, minLen: 20, maxLen: 90,
      extra: [extra, parts.length > 1 ? `This is part ${i + 1} of ${parts.length} of a long video; pick the best moments from this part only.` : ''].filter(Boolean).join(String.fromCharCode(10)),
    });
    const r = await chat([{ role: 'user', content: prompt }], { signal });
    const parsed = sanitizeAndParseClipsJson(r.text);
    if (parsed.ok && Array.isArray(parsed.data)) replies.push(...parsed.data);
  }
  return replies.length ? loadClipsFromJsonData(replies, srtId) : [];
}

async function refreshIfOpen(projectId: string): Promise<void> {
  const { useProjectStore } = await import('@/stores/projectStore');
  if (useProjectStore.getState().currentProjectId === projectId) await useProjectStore.getState().selectProject(projectId);
  void useProjectStore.getState().loadProjects();
}

/**
 * Turn picked files into projects (one per video) and queue them. The first
 * video goes into the open project when that project has no video yet.
 */
export async function importVideos(files: File[], onStatus?: (text: string) => void): Promise<string[]> {
  const { useProjectStore } = await import('@/stores/projectStore');
  const store = useProjectStore.getState;
  const ids: Array<{ projectId: string; name: string }> = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const name = f.name.replace(/\.[^/.]+$/, '').slice(0, 40) || `Video ${i + 1}`;
    onStatus?.(`Adding ${i + 1} of ${files.length}: ${f.name}`);
    const cur = store().currentProject;
    if (!(i === 0 && cur && !cur.video_file)) await store().createProject(name);
    else await store().renameProject(cur.project_id, name);
    await store().setFile('video', f);
    ids.push({ projectId: store().currentProjectId!, name });
  }
  useBatchStore.getState().add(ids);
  if (ids[0]) await store().selectProject(ids[0].projectId);
  return ids.map((x) => x.projectId);
}
