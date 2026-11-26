/**
 * What OpenClip keeps on this device, and how to free it.
 *
 * Files live in the browser's private file system (OPFS), named
 * `<projectId>_<kind>_…`. This groups them by project and kind, marks the
 * ones nothing uses any more (B-roll you removed, voice-overs you deleted,
 * leftovers of deleted projects), and sizes the AI model caches. Everything
 * stays local; nothing here talks to a server.
 */

import type { Project } from '@/types';

export type StorageKind = 'video' | 'transcript' | 'broll' | 'export' | 'voice' | 'music' | 'logo' | 'font' | 'library' | 'other';

export const KIND_LABEL: Record<StorageKind, string> = {
  video: 'Source videos',
  transcript: 'Transcripts',
  broll: 'B-roll',
  export: 'Exported clips',
  voice: 'Voice-overs',
  music: 'Music',
  logo: 'Logos',
  font: 'Your fonts',
  library: 'B-roll library',
  other: 'Other files',
};

export interface StorageItem {
  id: string;
  size: number;
  kind: StorageKind;
  projectId: string | null;
  /** True when no project or setting refers to it (safe to delete). */
  unused: boolean;
  lastModified: number;
}

export interface StorageReport {
  usage: number;
  quota: number;
  persisted: boolean;
  items: StorageItem[];
  projects: Array<{ id: string; name: string; size: number; items: StorageItem[] }>;
  modelsBytes: number;
}

function kindOf(id: string): StorageKind {
  if (id.startsWith('lib_') || id === 'broll_library_index.json') return 'library';
  const k = id.split('_')[1] ?? '';
  if (k === 'video') return 'video';
  if (k === 'srt' || k === 'words' || k === 'json') return 'transcript';
  if (k === 'broll') return 'broll';
  if (k === 'out') return 'export';
  if (k === 'vo') return 'voice';
  if (k === 'music') return 'music';
  if (k === 'logo') return 'logo';
  if (id.startsWith('font_') || id.includes('_font_')) return 'font';
  return 'other';
}

/** Every file id a project still uses. */
function referencedIds(p: Project): Set<string> {
  const ids = new Set<string>();
  const add = (v: string | null | undefined) => { if (v) ids.add(v); };
  add(p.video_file?.path); add(p.video_file?.file_id);
  add(p.srt_file?.path); add(p.json_file?.path);
  add(p.whisper_words ?? undefined);
  add(p.logo_config?.file_id);
  for (const t of p.music_tracks ?? []) add(t.path);
  for (const c of p.clips ?? []) {
    for (const b of c.edits?.brolls ?? []) add(b.fileId);
    for (const v of c.edits?.voiceovers ?? []) add(v.fileId);
    add(`${p.project_id}_out_${c.clip_id}`);
  }
  return ids;
}

async function cacheBytes(name: string): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    if (!(await caches.has(name))) return 0;
    const cache = await caches.open(name);
    let total = 0;
    for (const req of await cache.keys()) {
      const res = await cache.match(req);
      const len = Number(res?.headers.get('content-length'));
      total += Number.isFinite(len) && len > 0 ? len : (await res?.blob())?.size ?? 0;
    }
    return total;
  } catch { return 0; }
}

export async function scanStorage(): Promise<StorageReport> {
  const [{ opfsListFiles, opfsGetStorageUsage }, { dbListProjects }, { listCustomFonts }] = await Promise.all([
    import('./opfs'), import('./db'), import('./customFonts'),
  ]);
  const [files, usage, projects] = await Promise.all([opfsListFiles(), opfsGetStorageUsage(), dbListProjects()]);
  const byId = new Map(projects.map((p) => [p.project_id, p]));
  const refs = new Map(projects.map((p) => [p.project_id, referencedIds(p)]));
  const fontIds = new Set(listCustomFonts().map((f) => f.fileId));

  const items: StorageItem[] = files.map((f) => {
    const pid = f.id.split('_')[0];
    const project = byId.get(pid) ?? null;
    const kind = fontIds.has(f.id) ? 'font' : kindOf(f.id);
    // Only kinds we can account for are ever called unused; anything else is left alone.
    const knowable = kind === 'broll' || kind === 'voice' || kind === 'export' || kind === 'video' || kind === 'transcript';
    const unused = kind === 'font' ? false
      : project ? (knowable && !refs.get(pid)!.has(f.id))
      : /^[0-9a-f-]{36}_/.test(f.id); // belongs to a project that no longer exists
    return { id: f.id, size: f.size, kind, projectId: project ? pid : null, unused, lastModified: f.lastModified };
  });

  const modelsBytes = (await Promise.all(['transformers-cache', 'openclip-models'].map(cacheBytes))).reduce((a, b) => a + b, 0);
  let persisted = false;
  try { persisted = (await navigator.storage?.persisted?.()) ?? false; } catch { /* unsupported */ }

  return {
    usage: usage.used, quota: usage.quota, persisted, items, modelsBytes,
    projects: projects.map((p) => {
      const mine = items.filter((i) => i.projectId === p.project_id);
      return { id: p.project_id, name: p.name, size: mine.reduce((s, i) => s + i.size, 0), items: mine };
    }).sort((a, b) => b.size - a.size),
  };
}

export async function deleteStorageItems(ids: string[]): Promise<void> {
  const { opfsDeleteFiles } = await import('./opfs');
  await opfsDeleteFiles(ids);
}

/** Ask the browser not to clear OpenClip's files when space runs low. */
export async function keepFilesSafe(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}

/**
 * Free RAM: unload every AI model and drop finished exports from memory
 * (they stay saved on disk and reload when you open the gallery).
 */
export async function freeMemory(): Promise<void> {
  const tasks: Array<Promise<unknown>> = [
    import('./whisperService').then((m) => m.releaseWhisper()),
    import('./translationService').then((m) => m.releaseTranslator()),
    import('./visionService').then((m) => m.releaseVision()),
    import('./faceTracker').then((m) => m.releaseFaceDetector()),
    import('./subjectTracker').then((m) => m.releaseObjectDetector()),
    import('@/stores/processingStore').then((m) => {
      const s = m.useProcessingStore.getState();
      if (!s.isProcessing) m.useProcessingStore.setState({ outputBlobs: {} });
    }),
  ];
  await Promise.allSettled(tasks);
}

/** Page memory in bytes where the browser reports it (Chrome, Edge). */
export function pageMemoryBytes(): number | null {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? m.usedJSHeapSize : null;
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
