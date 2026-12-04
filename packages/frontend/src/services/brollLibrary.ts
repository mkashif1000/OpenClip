/**
 * Your private B-roll library: photos and videos kept in this browser for
 * every project (OPFS), each tagged with keywords so the app can pick the
 * right one automatically.
 *
 * - Tags come from the file name at first; with an OpenRouter key, a free
 *   image-capable model looks at the picture (or three frames of a video)
 *   and writes a description and keywords, including well-known people,
 *   places and brands it recognises.
 * - Matching: when a clip needs B-roll for "trump rally", library items
 *   whose tags cover those words are used before any stock search.
 */

import { canLinkFolders, folderPermission, forgetFolder, getFolderHandle, linkFolderFile, opfsDeleteFile, opfsReadFile, opfsWriteBytes, opfsWriteFile, saveFolderHandle } from './opfs';

export interface LibraryItem {
  id: string;
  fileId: string;
  name: string;
  kind: 'image' | 'video' | 'audio';
  /** Audio only: a short sound effect or a music track. */
  role?: 'sfx' | 'music';
  size: number;
  duration?: number;
  width?: number;
  height?: number;
  tags: string[];
  description?: string;
  /** Small JPEG data URL for the grid (and for AI tagging). */
  thumb?: string;
  source: 'upload' | 'search' | 'drive';
  /** Where it came from, for credits (search results, Drive). */
  origin?: string;
  tagged: 'filename' | 'ai' | 'manual';
  addedAt: number;
  /** Used in place from a folder on this computer (not copied into the browser). */
  link?: { folderId: string; folder: string; path: string };
  /** Starred by the user (shown first in pickers). */
  favorite?: boolean;
  /** The user's own grouping, e.g. "Phonk" or "Calm". */
  category?: string;
}

const INDEX = 'broll_library_index.json';
let cache: LibraryItem[] | null = null;
const listeners = new Set<() => void>();

export function onLibraryChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
const notify = () => listeners.forEach((fn) => fn());

export async function loadLibrary(): Promise<LibraryItem[]> {
  if (cache) return cache;
  try { cache = JSON.parse(await (await opfsReadFile(INDEX)).text()) as LibraryItem[]; }
  catch { cache = []; }
  return cache;
}

async function save(items: LibraryItem[]): Promise<void> {
  cache = items;
  await opfsWriteBytes(INDEX, new TextEncoder().encode(JSON.stringify(items)));
  notify();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('openclip:sfx-changed'));
}

const STOP = new Set(['img', 'image', 'photo', 'video', 'vid', 'clip', 'final', 'copy', 'edit', 'mov', 'mp4', 'jpg', 'jpeg', 'png', 'webp', 'the', 'and', 'with', 'for', 'from', 'stock', 'broll', 'b', 'roll']);
export function tagsFromName(name: string): string[] {
  return [...new Set(name.replace(/\.[^.]+$/, '').toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)))].slice(0, 12);
}

const isAudio = (f: File) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i.test(f.name);
async function audioDuration(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    const a = document.createElement('audio');
    a.preload = 'metadata'; a.src = url;
    await new Promise<void>((res, rej) => { a.onloadedmetadata = () => res(); a.onerror = () => rej(new Error('This sound can’t be read.')); });
    return Number.isFinite(a.duration) ? a.duration : 0;
  } finally { URL.revokeObjectURL(url); }
}

async function makeThumb(file: File): Promise<{ thumb: string; width: number; height: number; duration?: number; frames: string[] }> {
  const isImage = file.type.startsWith('image/');
  const url = URL.createObjectURL(file);
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const draw = (src: CanvasImageSource, w: number, h: number, max: number) => {
      const k = Math.min(1, max / Math.max(w, h));
      canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
      ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.72);
    };
    if (isImage) {
      const img = await createImageBitmap(file);
      const out = { thumb: draw(img, img.width, img.height, 320), width: img.width, height: img.height, frames: [draw(img, img.width, img.height, 640)] };
      img.close();
      return out;
    }
    const v = document.createElement('video');
    v.muted = true; v.src = url; v.preload = 'auto';
    await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('This video can’t be read.')); });
    const frames: string[] = [];
    let thumb = '';
    for (const f of [0.15, 0.5, 0.85]) {
      v.currentTime = Math.max(0, (v.duration || 1) * f);
      await new Promise<void>((res) => { v.onseeked = () => res(); });
      frames.push(draw(v, v.videoWidth, v.videoHeight, 512));
      if (!thumb) thumb = draw(v, v.videoWidth, v.videoHeight, 320);
    }
    return { thumb, width: v.videoWidth, height: v.videoHeight, duration: v.duration, frames };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Add files to the library; tags them with AI right away when a key is set. */
export async function addToLibrary(files: File[], opts: { source?: LibraryItem['source']; origin?: string; onProgress?: (done: number, total: number) => void; tagsFor?: (file: File) => string[]; skipDuplicates?: boolean; linkTo?: (file: File) => LibraryItem['link']; role?: 'sfx' | 'music' } = {}): Promise<LibraryItem[]> {
  const items = [...(await loadLibrary())];
  const added: LibraryItem[] = [];
  const frames: Record<string, string[]> = {};
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const kind = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : isAudio(file) ? 'audio' : null;
    if (!kind) { opts.onProgress?.(i + 1, files.length); continue; }
    // Adding the same folder again only brings in what's new.
    const link = opts.linkTo?.(file);
    if (link ? items.some((x) => x.link?.folderId === link.folderId && x.link.path === link.path)
      : opts.skipDuplicates && items.some((x) => x.name === file.name && x.size === file.size)) { opts.onProgress?.(i + 1, files.length); continue; }
    const id = `lib_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const meta = kind === 'audio'
      ? await audioDuration(file).then((duration) => ({ thumb: '', width: 0, height: 0, duration, frames: [] as string[] })).catch(() => null)
      : await makeThumb(file).catch(() => null);
    if (link) await linkFolderFile(id, file, link.folderId, link.path);
    else await opfsWriteFile(id, file);
    const item: LibraryItem = {
      id, fileId: id, name: file.name, kind, size: file.size, duration: meta?.duration, width: meta?.width, height: meta?.height,
      tags: [...new Set([...tagsFromName(file.name), ...(opts.tagsFor?.(file) ?? [])])].slice(0, 16), thumb: meta?.thumb, source: opts.source ?? 'upload', origin: opts.origin, tagged: 'filename', addedAt: Date.now(),
      ...(link ? { link } : {}),
      ...(kind === 'audio' ? { role: opts.role ?? ((meta?.duration ?? 0) <= 30 ? 'sfx' : 'music') } : {}),
    };
    if (meta?.frames.length) frames[id] = meta.frames;
    items.unshift(item);
    added.push(item);
    opts.onProgress?.(i + 1, files.length);
  }
  await save(items);
  const { hasOpenRouter } = await import('./openRouter');
  if (hasOpenRouter() && added.length) void tagWithAI(added.map((a) => a.id), frames).catch((e) => console.warn('AI tagging failed:', e));
  return added;
}

export async function updateItem(id: string, patch: Partial<LibraryItem>): Promise<void> {
  const items = (await loadLibrary()).map((x) => (x.id === id ? { ...x, ...patch } : x));
  await save(items);
  // A track turned into a sound effect leaves the music playlists.
  if (patch.role === 'sfx') {
    const item = items.find((x) => x.id === id);
    if (item) await (await import('./playlists')).pruneTracks([item.fileId]);
  }
  // A sound turned into music leaves your sound packs.
  if (patch.role === 'music') {
    const item = items.find((x) => x.id === id);
    if (item) (await import('@/lib/sfxPacks')).prunePackSounds([item.fileId]);
  }
}

export async function removeFromLibrary(ids: string[]): Promise<void> {
  const items = await loadLibrary();
  for (const id of ids) { try { await opfsDeleteFile(id); } catch { /* gone */ } }
  await save(items.filter((x) => !ids.includes(x.id)));
  const gone = items.filter((x) => ids.includes(x.id)).map((x) => x.fileId);
  await (await import('./playlists')).pruneTracks(gone);
  (await import('@/lib/sfxPacks')).prunePackSounds(gone);
}

/**
 * Describe and tag items with a free image-capable model (batched: many
 * pictures per request). Items without fresh frames use their thumbnail.
 */
export async function tagWithAI(ids: string[], frames: Record<string, string[]> = {}, onProgress?: (done: number, total: number) => void): Promise<number> {
  const or = await import('./openRouter');
  const vm = await or.resolveVisionModel();
  if (!vm) throw new Error('No free model that can see images is available right now.');
  const items = (await loadLibrary()).filter((x) => ids.includes(x.id) && (frames[x.id]?.length || x.thumb));
  const per = Math.max(1, Math.min(12, Math.floor(vm.maxImages / 3)));
  let done = 0;
  for (let i = 0; i < items.length; i += per) {
    const batch = items.slice(i, i + per);
    const parts: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [{
      type: 'text',
      text: `You are tagging a creator's private B-roll library. For each item below (identified by its id; videos have up to 3 frames), write a one-sentence description and 6-14 lowercase search keywords: the subject, setting, actions, objects, mood, and any clearly recognisable public figure, place, brand or event by name (e.g. "donald trump", "eiffel tower"). Reply with ONLY a JSON array: [{"id":"...","description":"...","tags":["..."]}]`,
    }];
    for (const it of batch) {
      parts.push({ type: 'text', text: `Item ${it.id} (${it.kind}, file name "${it.name}")` });
      for (const url of (frames[it.id]?.length ? frames[it.id] : [it.thumb!])) parts.push({ type: 'image_url', image_url: { url } });
    }
    const r = await or.chat([{ role: 'user', content: parts }], { model: vm.id, temperature: 0.2 });
    const m = r.text.match(/\[[\s\S]*\]/);
    if (m) {
      try {
        const rows = JSON.parse(m[0]) as Array<{ id?: string; description?: string; tags?: unknown }>;
        const all = await loadLibrary();
        for (const row of rows) {
          const it = all.find((x) => x.id === row.id);
          if (!it) continue;
          const tags = Array.isArray(row.tags) ? row.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean) : [];
          it.tags = [...new Set([...tags, ...it.tags])].slice(0, 20);
          if (row.description) it.description = String(row.description).slice(0, 240);
          it.tagged = 'ai';
        }
        await save([...all]);
      } catch { /* skip a malformed batch */ }
    }
    done += batch.length;
    onProgress?.(done, items.length);
  }
  return done;
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1);

/** How well an item fits a search (0 = not at all). Multi-word tags like "donald trump" count as phrases. */
export function libraryScore(item: Pick<LibraryItem, 'tags' | 'description' | 'name'>, query: string): number {
  const q = norm(query);
  if (!q.length) return 0;
  const tagWords = new Set(item.tags.flatMap(norm));
  const text = ` ${[...item.tags, item.description ?? '', item.name].join(' ').toLowerCase()} `;
  let score = 0;
  for (const w of q) if (tagWords.has(w)) score += 2; else if (text.includes(` ${w}`)) score += 1;
  if (text.includes(` ${q.join(' ')} `)) score += 2; // the whole phrase
  return score / (q.length * 2);
}

/** Everyday words that say nothing about WHO or WHERE (a match on only these is too loose). */
const GENERIC = new Set(['man', 'woman', 'men', 'women', 'person', 'people', 'guy', 'girl', 'boy', 'crowd', 'suit', 'tie', 'shirt',
  'office', 'room', 'city', 'street', 'building', 'outdoor', 'outdoors', 'indoor', 'indoors', 'day', 'night', 'sky', 'light', 'background',
  'smiling', 'smile', 'talking', 'speaking', 'standing', 'sitting', 'walking', 'hand', 'hands', 'face', 'portrait', 'close', 'up',
  'red', 'blue', 'green', 'white', 'black', 'yellow', 'dark', 'bright', 'happy', 'serious', 'young', 'old', 'group', 'table', 'desk']);

/**
 * Does this item really fit the search? Every search word must appear in its
 * tags or description, or at least half of them including a specific word
 * (a name, a place, a brand). So "trump speech" finds a tagged Trump photo,
 * but "man in suit office" never does.
 */
export function libraryFits(item: Pick<LibraryItem, 'tags' | 'description' | 'name'>, query: string): boolean {
  const q = norm(query).filter((w) => !['in', 'on', 'at', 'of', 'the', 'and', 'with', 'a'].includes(w));
  if (!q.length) return false;
  const words = new Set([...item.tags, item.description ?? ''].flatMap(norm));
  const hit = q.filter((w) => words.has(w));
  if (hit.length === q.length) return true;
  return hit.length * 2 >= q.length && hit.some((w) => !GENERIC.has(w));
}

/** Best library item for a B-roll search, or null when nothing fits well. */
export async function matchLibrary(query: string, opts: { exclude?: Set<string> } = {}): Promise<LibraryItem | null> {
  const items = await loadLibrary();
  let best: LibraryItem | null = null, bestScore = 0;
  for (const it of items) {
    if (it.kind === 'audio' || opts.exclude?.has(it.id) || !libraryFits(it, query)) continue;
    const s = libraryScore(it, query);
    if (s > bestScore) { best = it; bestScore = s; }
  }
  return best;
}

/** A short catalogue for the clip-finding prompt (so the AI can pick library items). */
export async function libraryCatalogue(limit = 120): Promise<string> {
  const items = (await loadLibrary()).filter((x) => x.kind !== 'audio').slice(0, limit);
  if (!items.length) return '';
  return items.map((x) => `lib:${x.id} (${x.kind}) ${x.tags.slice(0, 10).join(', ')}`).join('\n');
}

/**
 * One line for the clip-finding prompt: what the creator's own library
 * shows, so the AI writes B-roll cues that match it (names allowed here).
 */
export function libraryHint(items: LibraryItem[], limit = 60): string {
  const subjects = [...new Set(items.filter((x) => x.kind !== 'audio').slice(0, limit).map((x) => x.tags.slice(0, 3).join(' ')).filter(Boolean))];
  if (!subjects.length) return '';
  return `The creator has their own B-roll photos and videos of: ${subjects.join('; ')}. When a clip talks about one of these, add a "broll" cue whose "query" uses those exact words (real names are fine for these).`;
}

/** Tags from the folders a file sits in ("Trips/Paris 2024/img1.jpg" → trips, paris). */
export function tagsFromPath(relativePath: string): string[] {
  const dirs = relativePath.split(/[\/]/).slice(0, -1);
  return [...new Set(dirs.flatMap((d) => tagsFromName(d)))];
}


// ─── Linked folders: use a folder on this computer in place ────────────
//
// Chrome and Edge (desktop) let a page keep a handle to a folder, so its
// photos and videos are read straight from disk: nothing is copied and no
// browser storage is used. Only a small thumbnail per file is kept. After a
// browser restart it asks once to read the folder again. Other browsers
// (Firefox, phones) can't do this, so there a folder is copied in.

export { canLinkFolders };

const MEDIA = /\.(jpe?g|png|webp|gif|avif|bmp|mp4|mov|m4v|webm|mkv|mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i;
async function walk(dir: FileSystemDirectoryHandle, prefix = '', out: Array<{ file: File; path: string }> = []): Promise<Array<{ file: File; path: string }>> {
  for await (const h of (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
    if (h.name.startsWith('.')) continue;
    const path = prefix ? `${prefix}/${h.name}` : h.name;
    if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, path, out);
    else if (MEDIA.test(h.name)) { try { out.push({ file: await (h as FileSystemFileHandle).getFile(), path }); } catch { /* unreadable */ } }
  }
  return out;
}

/** Folders linked so far (from the items that use them). */
export function linkedFolders(items: LibraryItem[]): Array<{ id: string; name: string; count: number }> {
  const m = new Map<string, { id: string; name: string; count: number }>();
  for (const x of items) if (x.link) { const f = m.get(x.link.folderId) ?? { id: x.link.folderId, name: x.link.folder, count: 0 }; f.count++; m.set(f.id, f); }
  return [...m.values()];
}

/** Pick a folder and link it (must run from a click). Returns how many were new. */
export async function linkFolder(onProgress?: (done: number, total: number) => void): Promise<{ added: number; total: number; name: string; swapped: number; freed: number } | null> {
  let dir: FileSystemDirectoryHandle;
  try { dir = await (window as unknown as { showDirectoryPicker(o?: object): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: 'read', id: 'openclip-broll' }); }
  catch { return null; } // cancelled
  // The same folder linked again reuses its id, so only new files come in.
  const items = await loadLibrary();
  let folderId = '';
  for (const f of linkedFolders(items)) {
    const h = await getFolderHandle(f.id);
    if (h && await (h as unknown as { isSameEntry(o: FileSystemHandle): Promise<boolean> }).isSameEntry(dir).catch(() => false)) { folderId = f.id; break; }
  }
  folderId ||= `fold_${Date.now().toString(36)}`;
  await saveFolderHandle(folderId, dir);
  return { ...(await syncWith(folderId, dir, onProgress)), name: dir.name };
}

async function syncWith(folderId: string, dir: FileSystemDirectoryHandle, onProgress?: (done: number, total: number) => void): Promise<{ added: number; removed: number; total: number; swapped: number; freed: number }> {
  let found = await walk(dir);
  // Files that were copied in before (same name and size) now use the folder
  // instead: the copy is deleted, tags, AI descriptions and clips keep working.
  let swapped = 0, freed = 0;
  {
    const items = [...(await loadLibrary())];
    const copies = new Map(items.filter((x) => !x.link && x.source === 'upload').map((x) => [`${x.name}|${x.size}`, x]));
    const rest: typeof found = [];
    const swappedPaths: string[] = [];
    for (const f of found) {
      const it = copies.get(`${f.file.name}|${f.file.size}`);
      if (!it) { rest.push(f); continue; }
      copies.delete(`${f.file.name}|${f.file.size}`);
      await opfsDeleteFile(it.fileId);
      await linkFolderFile(it.fileId, f.file, folderId, f.path);
      it.link = { folderId, folder: dir.name, path: f.path };
      swapped++; freed += it.size; swappedPaths.push(f.path);
    }
    if (swapped) await save(items);
    found = rest;
    // Keep the swapped ones counted as present (so they aren't removed below).
    for (const path of swappedPaths) found.push({ file: null as unknown as File, path });
  }
  const paths = new Set(found.map((f) => f.path));
  const byFile = new Map(found.filter((f) => f.file).map((f) => [f.file, f.path]));
  // Files deleted from the folder leave the library too.
  const gone = (await loadLibrary()).filter((x) => x.link?.folderId === folderId && !paths.has(x.link.path)).map((x) => x.id);
  if (gone.length) await removeFromLibrary(gone);
  let added = 0;
  const fresh = found.filter((f) => f.file);
  for (let i = 0; i < fresh.length; i += 25) {
    const chunk = fresh.slice(i, i + 25);
    added += (await addToLibrary(chunk.map((c) => c.file), {
      linkTo: (f) => ({ folderId, folder: dir.name, path: byFile.get(f)! }),
      tagsFor: (f) => tagsFromPath(`${dir.name}/${byFile.get(f)}`),
      onProgress: (d) => onProgress?.(i + d, fresh.length),
    })).length;
  }
  return { added, removed: gone.length, total: found.length, swapped, freed };
}

/** Bring a linked folder up to date: new files in, deleted files out (from a click). */
export async function syncFolder(folderId: string, onProgress?: (done: number, total: number) => void): Promise<{ added: number; removed: number; total: number; swapped: number; freed: number }> {
  const dir = await getFolderHandle(folderId);
  if (!dir || (await folderPermission(folderId, true)) !== 'granted') throw new Error('OpenClip needs your OK to read that folder. Try again and choose Allow.');
  return syncWith(folderId, dir, onProgress);
}

/** Stop using a folder: its items leave the library; the files on disk are untouched. */
export async function unlinkFolder(folderId: string): Promise<void> {
  await removeFromLibrary((await loadLibrary()).filter((x) => x.link?.folderId === folderId).map((x) => x.id));
  await forgetFolder(folderId);
}

/** Library file ids the open project still uses (B-roll pieces and music). */
export async function fileIdsInUse(): Promise<Set<string>> {
  const [{ useClipStore }, { useProjectStore }] = await Promise.all([import('@/stores/clipStore'), import('@/stores/projectStore')]);
  const ids = new Set<string>();
  for (const c of useClipStore.getState().clips) for (const b of c.edits?.brolls ?? []) ids.add(b.fileId);
  for (const t of useProjectStore.getState().currentProject?.music_tracks ?? []) ids.add(t.path);
  for (const c of useClipStore.getState().clips) if (c.edits?.musicTrack) ids.add(c.edits.musicTrack);
  return ids;
}

/** Linked folders the browser needs an OK to read again (after a restart). */
export async function foldersNeedingOk(items: LibraryItem[]): Promise<Array<{ id: string; name: string }>> {
  const out: Array<{ id: string; name: string }> = [];
  for (const f of linkedFolders(items)) if ((await folderPermission(f.id)) === 'prompt') out.push({ id: f.id, name: f.name });
  return out;
}
export { folderPermission };

/** Library items already loaded (sync; empty until the library is first read). */
export function cachedLibrary(): LibraryItem[] { return cache ?? []; }
/** Sound effects and music in the library. */
export async function libraryAudio(role?: 'sfx' | 'music'): Promise<LibraryItem[]> {
  return (await loadLibrary()).filter((x) => x.kind === 'audio' && (!role || x.role === role));
}
