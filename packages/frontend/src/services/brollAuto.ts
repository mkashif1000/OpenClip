/**
 * Automatic B-roll — one implementation shared by the Edit tab ("Auto B-roll"
 * button) and the export queue (the "Auto B-roll" toggle).
 *
 * Where B-roll goes and what to search for, best source first:
 *   1. AI cues — search terms the chatbot wrote for this clip in the clip-finder
 *      prompt (clip.brollCues). Contextual, concrete, already timestamped.
 *   2. Keyword planner — visual nouns pulled from the transcript words.
 *
 * Results are stored as normal user B-roll items (clip.edits.brolls), so they
 * show on the timeline and can be moved, resized, swapped or removed.
 */

import type { ClipBroll, ClipData, Project } from '@/types';
import { useSettingsStore } from '@/stores/settingsStore';

export interface AutoBrollResult {
  items: ClipBroll[];
  /** Planned spans that found no footage. */
  missed: string[];
  source: 'ai' | 'transcript' | 'none';
}

export function hasBrollKey(): boolean {
  const { pexelsKey, pixabayKey } = useSettingsStore.getState();
  return !!(pexelsKey || pixabayKey);
}

/** Store a downloaded/uploaded B-roll file in OPFS and register it with the project. */
export async function saveBrollFile(projectId: string, clipId: string, file: File): Promise<string> {
  const { opfsWriteFile } = await import('./opfs');
  const { dbRegisterFile } = await import('./db');
  const fileId = `${projectId}_broll_${clipId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  await opfsWriteFile(fileId, file);
  // Registering ties the file to the project, so deleting the project frees it.
  await dbRegisterFile({
    file_id: fileId,
    filename: file.name,
    file_type: 'video',
    size_bytes: file.size,
    opfs_id: fileId,
    project_id: projectId,
  });
  return fileId;
}

export async function generateAutoBroll(opts: {
  project: Project;
  clip: ClipData;
  vertical: boolean;
  avoidRanges?: Array<{ start: number; end: number }>;
  signal?: AbortSignal;
  onStatus?: (text: string) => void;
  /** Template B-roll style. */
  density?: 'light' | 'normal' | 'dense';
  transition?: import('@viral-clipper/shared/rendering/brollFx').BrollTransition;
  grade?: import('@viral-clipper/shared/rendering/brollFx').BrollGrade;
}): Promise<AutoBrollResult> {
  const { project, clip, vertical, signal, onStatus } = opts;
  const transition = opts.transition ?? 'fade';
  const { pexelsKey, pixabayKey } = useSettingsStore.getState();
  const { loadLibrary, matchLibrary } = await import('./brollLibrary');
  const libraryCount = (await loadLibrary()).length;

  const { planBroll, planBrollFromCues, densityOptions } = await import('./brollPlanner');
  const dens = densityOptions(opts.density);
  let spans: Array<{ start: number; end: number; query: string }> = [];
  let source: AutoBrollResult['source'] = 'none';

  const { loadProjectWords } = await import('./wordTimeline');
  const timeline = await loadProjectWords(project).catch(() => null);
  // People, companies and places that are named get a photo of exactly them, placed when they're said.
  let nameSpans: typeof spans = [];
  if (timeline?.words.length) {
    const { spokenNames } = await import('@/lib/namedEntities');
    const names = spokenNames(timeline.words, clip.start_time, clip.end_time);
    nameSpans = planBrollFromCues(names.map((n) => ({ at: n.t0, query: n.name, duration: 2.5 })), clip.start_time, clip.end_time,
      { ...dens, avoidRanges: opts.avoidRanges, minGapSec: Math.min(dens.minGapSec ?? 4, 3) })
      .map((sp) => ({ ...sp, named: true }));
  }
  const around = [...(opts.avoidRanges ?? []), ...nameSpans];
  if (clip.brollCues?.length) {
    spans = planBrollFromCues(clip.brollCues, clip.start_time, clip.end_time, { ...dens, avoidRanges: around })
      // AI picks written as a name ("Elon Musk", "Tesla") are photos of that name, not stock footage.
      .map((sp) => ({ ...sp, named: sp.query.trim().split(/\s+/).every((w) => /^\p{Lu}/u.test(w)) }));
    if (spans.length) source = 'ai';
  }
  if (!spans.length && timeline?.words.length) {
    spans = planBroll(timeline.words, clip.start_time, clip.end_time, { ...dens, avoidRanges: around });
    if (spans.length) source = 'transcript';
  }
  if (nameSpans.length) {
    spans = [...nameSpans, ...spans].sort((a, b) => a.start - b.start);
    if (source === 'none') source = 'transcript';
  }
  if (!spans.length) return { items: [], missed: [], source: 'none' };

  const { fetchBrollClip } = await import('./brollService');
  const { namedPhoto, searchImages, downloadImage } = await import('./imageSearch');
  const { enabledBrollSources } = await import('@/lib/brollSources');
  // Your sources, in your order (B-roll tool → Sources). Each is tried until one has something.
  const order = enabledBrollSources();
  const usedLib = new Set<string>();
  const exclude = new Set<string>();
  const items: ClipBroll[] = [];
  const missed: string[] = [];
  const newId = (i: number) => `broll_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
  const firstPhoto = async (found: import('./imageSearch').ImageResult[]) => {
    for (const cand of found.slice(0, 4)) { try { return await downloadImage(cand); } catch { /* next */ } }
    return null;
  };
  for (let i = 0; i < spans.length; i++) {
    signal?.throwIfAborted();
    const span = spans[i];
    const named = !!(span as { named?: boolean }).named;
    const len = span.end - span.start;
    onStatus?.(`Finding “${span.query}” (${i + 1}/${spans.length})`);
    let done = false;
    for (const src of order) {
      if (done) break;
      try {
        if (src === 'library') {
          if (!libraryCount) continue;
          const lib = await matchLibrary(span.query, { exclude: usedLib });
          if (!lib) continue;
          usedLib.add(lib.id);
          const l = lib.kind === 'video' && lib.duration ? Math.min(len, lib.duration) : len;
          items.push({ id: newId(i), startSec: span.start, endSec: span.start + l, fileId: lib.fileId,
            label: lib.name.replace(/\.[^.]+$/, ''), kind: lib.kind === 'image' ? 'image' : 'video', transition, grade: opts.grade });
          done = true;
        } else if (src === 'wikipedia') {
          // Only for a named person, company or place.
          if (!named) continue;
          const hit = await namedPhoto(span.query, signal).catch(() => null);
          const file = hit ? await downloadImage(hit).catch(() => null) : null;
          if (!file) continue;
          const fileId = await saveBrollFile(project.project_id, clip.clip_id, file);
          items.push({ id: newId(i), startSec: span.start, endSec: span.end, fileId, label: span.query, kind: 'image', transition, grade: opts.grade });
          done = true;
        } else if (src === 'pexels' || src === 'pixabay') {
          // Stock video has no real people or brands: names use the photo sources.
          const key = src === 'pexels' ? pexelsKey : pixabayKey;
          if (!key || named) continue;
          const keys = { [src]: key };
          let r = await fetchBrollClip(span.query, vertical ? 'portrait' : 'landscape', len, keys, exclude, signal);
          // Two-word queries are sometimes too specific: retry with the first word.
          if (!r && span.query.includes(' ')) r = await fetchBrollClip(span.query.split(' ')[0], vertical ? 'portrait' : 'landscape', len, keys, exclude, signal);
          if (!r) continue;
          const fileId = await saveBrollFile(project.project_id, clip.clip_id, r.file);
          items.push({ id: newId(i), startSec: span.start, endSec: span.end, fileId, label: span.query, transition, grade: opts.grade });
          done = true;
        } else if (src === 'commons' || src === 'openverse') {
          let file = await firstPhoto(await searchImages(span.query, signal, [src]).catch(() => []));
          // Two words can be too specific for a photo search: try the more concrete one alone.
          if (!file && !named && span.query.includes(' ')) {
            const words = span.query.split(' ');
            file = await firstPhoto(await searchImages(words.sort((a, b) => b.length - a.length)[0], signal, [src]).catch(() => []));
          }
          if (!file) continue;
          const fileId = await saveBrollFile(project.project_id, clip.clip_id, file);
          items.push({ id: newId(i), startSec: span.start, endSec: span.end, fileId, label: span.query, kind: 'image', transition, grade: opts.grade });
          done = true;
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        /* this source failed for this moment: try the next one */
      }
    }
    if (!done) missed.push(span.query);
  }
  return { items, missed, source };
}
