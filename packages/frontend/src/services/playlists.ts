/**
 * Music playlists: your own lists of tracks, kept in this browser beside the
 * library (OPFS) and shared by every project and brand kit. A track can be in
 * any number of playlists. A brand kit points at a playlist by its id, so
 * changing the playlist changes the music of every kit that uses it.
 *
 * Tracks are stored by file id and name, so music that isn't a library item
 * (older brand kit copies) can still be in a playlist.
 */

import { useEffect, useState } from 'react';
import { opfsReadFile, opfsWriteBytes } from './opfs';

export interface PlaylistTrack { fileId: string; name: string }
export interface Playlist { id: string; name: string; tracks: PlaylistTrack[]; createdAt: number }

const FILE = 'music_playlists.json';
let cache: Playlist[] | null = null;
let loading: Promise<Playlist[]> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export function onPlaylistsChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

/** Playlists already loaded (sync; empty until first read). */
export function cachedPlaylists(): Playlist[] { return cache ?? []; }

export async function loadPlaylists(): Promise<Playlist[]> {
  if (cache) return cache;
  loading ??= (async () => {
    try {
      cache = JSON.parse(await (await opfsReadFile(FILE)).text()) as Playlist[];
    } catch {
      // First run: the library's old music categories become playlists (the categories stay on the tracks).
      cache = [];
      try {
        const { libraryAudio } = await import('./brollLibrary');
        const byCat = new Map<string, PlaylistTrack[]>();
        for (const m of await libraryAudio('music')) {
          if (!m.category) continue;
          byCat.set(m.category, [...(byCat.get(m.category) ?? []), { fileId: m.fileId, name: m.name }]);
        }
        cache = [...byCat].map(([name, tracks], i) => ({ id: newId(), name, tracks, createdAt: Date.now() + i }));
        if (cache.length) await write(cache);
      } catch { /* no library yet */ }
    }
    notify();
    return cache!;
  })();
  return loading;
}

const newId = () => `pl_${crypto.randomUUID().slice(0, 8)}`;

async function write(list: Playlist[]): Promise<void> {
  await opfsWriteBytes(FILE, new TextEncoder().encode(JSON.stringify(list)));
}

async function save(list: Playlist[]): Promise<void> {
  cache = list;
  notify();
  await write(list);
}

export async function createPlaylist(name: string, tracks: PlaylistTrack[] = []): Promise<Playlist> {
  const list = await loadPlaylists();
  const base = name.trim() || 'My playlist';
  let unique = base;
  for (let n = 2; list.some((p) => p.name.toLowerCase() === unique.toLowerCase()); n++) unique = `${base} ${n}`;
  const p: Playlist = { id: newId(), name: unique, tracks: dedupe(tracks), createdAt: Date.now() };
  await save([...list, p]);
  return p;
}

export async function renamePlaylist(id: string, name: string): Promise<void> {
  if (!name.trim()) return;
  await save((await loadPlaylists()).map((p) => (p.id === id ? { ...p, name: name.trim() } : p)));
}

export async function deletePlaylist(id: string): Promise<void> {
  await save((await loadPlaylists()).filter((p) => p.id !== id));
}

export async function addToPlaylist(id: string, tracks: PlaylistTrack[]): Promise<void> {
  await save((await loadPlaylists()).map((p) => (p.id === id ? { ...p, tracks: dedupe([...p.tracks, ...tracks]) } : p)));
}

export async function removeFromPlaylist(id: string, fileId: string): Promise<void> {
  await save((await loadPlaylists()).map((p) => (p.id === id ? { ...p, tracks: p.tracks.filter((t) => t.fileId !== fileId) } : p)));
}

/** Tracks that left the library (deleted, or now a sound effect) leave every playlist. */
export async function pruneTracks(fileIds: Iterable<string>): Promise<void> {
  const gone = new Set(fileIds);
  if (!gone.size) return;
  const list = await loadPlaylists();
  if (!list.some((p) => p.tracks.some((t) => gone.has(t.fileId)))) return;
  await save(list.map((p) => ({ ...p, tracks: p.tracks.filter((t) => !gone.has(t.fileId)) })));
}

function dedupe(tracks: PlaylistTrack[]): PlaylistTrack[] {
  const seen = new Set<string>();
  return tracks.filter((t) => (seen.has(t.fileId) ? false : (seen.add(t.fileId), true)));
}

/** All playlists, kept up to date. */
export function usePlaylists(): Playlist[] {
  const [list, setList] = useState<Playlist[]>(cachedPlaylists());
  useEffect(() => {
    const load = () => setList([...cachedPlaylists()]);
    const off = onPlaylistsChange(load);
    void loadPlaylists().then(load);
    return () => { off(); };
  }, []);
  return list;
}
