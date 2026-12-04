/**
 * Which background music a clip gets. One answer for the brand kit preview,
 * the editor, the setup page and the export.
 *
 *  - A clip's own pick (editor → Audio) wins, even when the kit's music is off;
 *    a clip set to "No music" has none.
 *  - Kit music off: nothing.
 *  - Built-in: the chosen mood.
 *  - Playlist: the kit's playlist (live, from the library), else the project's
 *    own tracks (older projects and kits).
 *  - Kits from before music sources existed: their tracks if any are on, else
 *    the built-in mood.
 */

import type { ExportSettings, MusicTrack } from '@/types';
import { cachedPlaylists, usePlaylists, type Playlist } from '@/services/playlists';
import { MUSIC_BEDS, musicBedUrl } from '@/data/musicBeds';
import { cachedLibrary } from '@/services/brollLibrary';

export const MUSIC_VOLUME = 0.14;

export type MusicSource = 'off' | 'playlist' | 'builtin';

type Exp = Partial<ExportSettings> | null | undefined;

/** What the Music settings show as chosen. */
export function musicSourceOf(exp: Exp, projectTracks: MusicTrack[] = []): MusicSource {
  if (exp?.music_off) return 'off';
  if (exp?.music_source) return exp.music_source;
  if (exp?.music_playlist || projectTracks.some((t) => t.selected)) return 'playlist';
  return exp?.music_bed ? 'builtin' : 'playlist';
}

/** The kit's playlist, or undefined (none chosen, or it was deleted). */
export function kitPlaylist(exp: Exp, playlists: Playlist[] = cachedPlaylists()): Playlist | undefined {
  return exp?.music_playlist ? playlists.find((p) => p.id === exp.music_playlist) : undefined;
}

/** The tracks the kit's music uses: its playlist, else the project's own tracks. */
export function kitMusicTracks(exp: Exp, projectTracks: MusicTrack[] = [], playlists: Playlist[] = cachedPlaylists()): MusicTrack[] {
  if (!exp?.music_playlist) return projectTracks;
  const pl = kitPlaylist(exp, playlists);
  const volume = exp.music_bed_volume ?? MUSIC_VOLUME;
  return (pl?.tracks ?? []).map((t) => ({ path: t.fileId, filename: t.name, volume, selected: true }));
}

/** The built-in moods the kit plays (several shuffle between clips). */
export function kitBeds(exp: Exp): string[] {
  const list = exp?.music_beds?.length ? exp.music_beds : exp?.music_bed ? [exp.music_bed] : [];
  return list.filter((id) => MUSIC_BEDS.some((b) => b.id === id));
}

/** The same clip always gets the same pick, so the preview and the export agree. */
export function shufflePick<T>(list: T[], key: string | undefined): T {
  if (!key || list.length < 2) return list[0];
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return list[Math.abs(h) % list.length];
}

export type ResolvedMusic =
  | { kind: 'track'; track: MusicTrack; volume: number }
  | { kind: 'builtin'; id: string; url: string; volume: number }
  | { kind: 'none' };

export function resolveMusic(exp: Exp, projectTracks: MusicTrack[] = [], clipMusic?: string | null, opts: {
  playlists?: Playlist[];
  /** How to choose among several tracks (the export picks one per clip); default the first. */
  pick?: (tracks: MusicTrack[]) => MusicTrack;
  /** The clip's id: with several tracks or moods, each clip gets its own (shuffled). */
  key?: string;
} = {}): ResolvedMusic {
  if (clipMusic === 'none') return { kind: 'none' };
  const tracks = kitMusicTracks(exp, projectTracks, opts.playlists);
  if (clipMusic) {
    // Any track from your music can be a clip's own; it plays at the kit's volume.
    const own = tracks.find((t) => t.path === clipMusic) ?? projectTracks.find((t) => t.path === clipMusic)
      ?? { path: clipMusic, filename: cachedLibrary().find((x) => x.fileId === clipMusic)?.name ?? 'Your track', volume: exp?.music_bed_volume ?? MUSIC_VOLUME, selected: false };
    return { kind: 'track', track: own, volume: own.volume };
  }
  if (exp?.music_off) return { kind: 'none' };
  const source = exp?.music_source;
  if (source !== 'builtin') {
    const on = tracks.filter((t) => t.selected);
    if (on.length) {
      const t = opts.pick ? opts.pick(on) : exp?.music_pick === 'one' ? on[0] : shufflePick(on, opts.key);
      return { kind: 'track', track: t, volume: t.volume };
    }
    if (source === 'playlist') return { kind: 'none' };
  }
  const id = shufflePick(kitBeds(exp), opts.key);
  const url = id ? musicBedUrl(id) : null;
  return url ? { kind: 'builtin', id, url, volume: exp?.music_bed_volume ?? MUSIC_VOLUME } : { kind: 'none' };
}

/** The resolved music, kept up to date as playlists change (for the preview and the editor). */
export function useResolvedMusic(exp: Exp, projectTracks: MusicTrack[] | undefined, clipMusic?: string | null, key?: string): ResolvedMusic {
  const playlists = usePlaylists();
  return resolveMusic(exp, projectTracks ?? [], clipMusic, { playlists, key });
}

/** What the timeline's music lane says: the track's name, or the mood with "(brand kit)". */
export function musicLabel(m: ResolvedMusic): string | null {
  if (m.kind === 'track') return m.track.filename;
  if (m.kind === 'builtin') return `${MUSIC_BEDS.find((b) => b.id === m.id)?.name ?? 'Music'} (brand kit)`;
  return null;
}

/** The tracks the clip finder chooses between for each clip (none when the kit uses one track, a mood or no music). */
export function musicChoices(exp: Exp, projectTracks: MusicTrack[] = [], playlists: Playlist[] = cachedPlaylists()): MusicTrack[] {
  if (exp?.music_off || exp?.music_pick === 'one' || exp?.music_pick === 'shuffle' || musicSourceOf(exp, projectTracks) !== 'playlist') return [];
  const on = kitMusicTracks(exp, projectTracks, playlists).filter((t) => t.selected);
  return on.length > 1 ? on : [];
}

/** One line for kit summaries: "Ominous", "Playlist: Calm", or null for no music. */
export function kitMusicName(exp: Exp, projectTracks: MusicTrack[] = [], playlists: Playlist[] = cachedPlaylists()): string | null {
  const source = musicSourceOf(exp, projectTracks);
  if (source === 'off') return null;
  if (source === 'builtin') {
    const names = kitBeds(exp).map((id) => MUSIC_BEDS.find((b) => b.id === id)!.name);
    return names.length > 1 ? `${names.join(', ')} (shuffled)` : names[0] ?? null;
  }
  const pl = kitPlaylist(exp, playlists);
  if (pl) return `Playlist: ${pl.name}`;
  return projectTracks.some((t) => t.selected) ? 'Your tracks' : null;
}
