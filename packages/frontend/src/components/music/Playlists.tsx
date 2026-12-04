/**
 * Playlists and built-in moods, shared by the Library (make and edit
 * playlists), the brand kit (pick one) and the editor (a clip's own track).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ListMusic, Pause, Play, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { MUSIC_BEDS, musicBedUrl } from '@/data/musicBeds';
import { useLibrary } from '@/components/broll/BrollLibrary';
import type { LibraryItem } from '@/services/brollLibrary';
import { addToPlaylist, createPlaylist, deletePlaylist, removeFromPlaylist, renamePlaylist, usePlaylists, type Playlist } from '@/services/playlists';

const AUDIO_ACCEPT = 'audio/*,.mp3,.aac,.m4a,.wav,.ogg,.flac';
const TILE = 'rounded-lg ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent';
const TILE_ON = 'bg-accent/[0.06] text-text ring-accent/70';
const TILE_OFF = 'text-text-muted ring-white/[0.08] hover:text-text hover:ring-white/20';

/** Listen to one track at a time (a library file or a built-in mood). */
export function useAudioPreview() {
  const [playing, setPlaying] = useState<string | null>(null);
  const cur = useRef<{ audio: HTMLAudioElement; blob?: string } | null>(null);
  const stop = useCallback(() => {
    cur.current?.audio.pause();
    if (cur.current?.blob) URL.revokeObjectURL(cur.current.blob);
    cur.current = null;
    setPlaying(null);
  }, []);
  useEffect(() => stop, [stop]);
  const toggle = async (key: string, src: { fileId?: string; url?: string | null }) => {
    if (playing === key) { stop(); return; }
    stop();
    setPlaying(key);
    try {
      let url = src.url ?? undefined, blob: string | undefined;
      if (!url && src.fileId) url = blob = await (await import('@/services/opfs')).opfsGetBlobUrl(src.fileId);
      if (!url) throw new Error('no audio');
      const audio = new Audio(url);
      audio.volume = 0.6;
      audio.onended = stop;
      cur.current = { audio, blob };
      await audio.play();
    } catch { stop(); }
  };
  return { playing, toggle, stop };
}

export function PlayButton({ on, name, onClick }: { on: boolean; name: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={on ? `Stop ${name}` : `Play ${name}`} title={on ? 'Stop' : 'Listen'}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.06] hover:text-text">
      {on ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
    </button>
  );
}

const plural = (n: number) => `${n} track${n === 1 ? '' : 's'}`;

/** Every playlist as a tile, plus "New playlist". */
export function PlaylistTiles({ value, onSelect, label, extra }: {
  value: string | null | undefined;
  onSelect: (id: string) => void;
  label: string;
  /** A tile before the playlists (the kit's own older tracks). */
  extra?: { id: string; name: string; count: number };
}) {
  const playlists = usePlaylists();
  const make = async () => onSelect((await createPlaylist('My playlist')).id);
  const tiles = [...(extra ? [extra] : []), ...playlists.map((p) => ({ id: p.id, name: p.name, count: p.tracks.length }))];
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
      {tiles.map((t) => {
        const on = value === t.id;
        return (
          <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => onSelect(t.id)}
            className={cn(TILE, 'flex min-w-0 items-center gap-2.5 px-3 py-2.5 text-left', on ? TILE_ON : TILE_OFF)}>
            <ListMusic className={cn('h-4 w-4 shrink-0', on ? 'text-accent' : 'text-text-dim')} aria-hidden />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium text-text">{t.name}</span>
              <span className="block text-[11px] text-text-dim">{plural(t.count)}</span>
            </span>
          </button>
        );
      })}
      <button type="button" onClick={() => void make()}
        className={cn(TILE, 'flex items-center justify-center gap-1.5 border border-dashed border-white/[0.14] px-3 py-2.5 text-[13px] font-medium text-text-muted ring-0 hover:border-white/30 hover:text-text')}>
        <Plus className="h-4 w-4" aria-hidden /> New playlist
      </button>
    </div>
  );
}

/** One playlist: rename, listen, remove tracks, add from your music or upload new music. */
export function PlaylistEditor({ playlist, onDeleted }: { playlist: Playlist; onDeleted?: () => void }) {
  const library = useLibrary();
  const music = useMemo(() => (library ?? []).filter((x) => x.kind === 'audio' && x.role === 'music'), [library]);
  const [name, setName] = useState(playlist.name);
  useEffect(() => setName(playlist.name), [playlist.id, playlist.name]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const preview = useAudioPreview();
  const inList = new Set(playlist.tracks.map((t) => t.fileId));
  const others = music.filter((m) => !inList.has(m.fileId) && (!q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));

  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const { addToLibrary, loadLibrary } = await import('@/services/brollLibrary');
      const lib = await loadLibrary();
      const items: LibraryItem[] = [];
      for (const f of files) {
        const have = lib.find((x) => x.kind === 'audio' && x.name === f.name && x.size === f.size);
        if (have) items.push(have);
        else items.push(...(await addToLibrary([f], { role: 'music' })));
      }
      await addToPlaylist(playlist.id, items.map((m) => ({ fileId: m.fileId, name: m.name })));
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3" data-testid="playlist-editor">
      <div className="flex flex-wrap items-center gap-2">
        <label className="min-w-0 basis-full">
          <span className="sr-only">Playlist name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void renamePlaylist(playlist.id, name)}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            className="h-9 w-full rounded-lg bg-input px-3 text-[13px] font-medium text-text ring-1 ring-white/[0.1] focus:outline-none focus:ring-accent/70" />
        </label>
        <button type="button" onClick={() => file.current?.click()} disabled={busy}
          className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.04] disabled:opacity-50">
          <Upload className="h-3.5 w-3.5" aria-hidden /> {busy ? 'Adding…' : 'Upload music'}
        </button>
        <button type="button" onClick={() => { if (window.confirm(`Delete the playlist “${playlist.name}”? The music stays in your library.`)) void deletePlaylist(playlist.id).then(onDeleted); }}
          className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs text-text-muted ring-1 ring-white/[0.08] hover:text-error">
          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete playlist
        </button>
        <input ref={file} type="file" multiple accept={AUDIO_ACCEPT} hidden aria-label="Upload music to this playlist"
          onChange={(e) => { void upload(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </div>

      {playlist.tracks.length ? (
        <ul aria-label={`Tracks in ${playlist.name}`} className="divide-y divide-white/[0.06] rounded-lg ring-1 ring-white/[0.08]">
          {playlist.tracks.map((t) => (
            <li key={t.fileId} className="flex items-center gap-1 px-1.5 py-1">
              <PlayButton on={preview.playing === t.fileId} name={t.name} onClick={() => void preview.toggle(t.fileId, { fileId: t.fileId })} />
              <span className="min-w-0 flex-1 truncate text-[13px] text-text" title={t.name}>{t.name}</span>
              <button type="button" onClick={() => void removeFromPlaylist(playlist.id, t.fileId)} aria-label={`Remove ${t.name} from ${playlist.name}`} title="Remove from playlist"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-dim hover:bg-white/[0.06] hover:text-text">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-text-dim">No tracks yet. Add some from your music below, or upload new music.</p>}

      {music.length > playlist.tracks.length && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-text-muted">Add from your music</p>
            <label className="relative w-full max-w-[220px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-dim" aria-hidden />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your music" aria-label="Search your music"
                className="h-8 w-full rounded-lg bg-input pl-8 pr-2 text-xs text-text ring-1 ring-white/[0.08] placeholder:text-text-dim focus:outline-none focus:ring-white/25" />
            </label>
          </div>
          <ul aria-label="Your music" className="max-h-56 space-y-0.5 overflow-y-auto">
            {others.map((m) => (
              <li key={m.id} className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 hover:bg-white/[0.03]">
                <PlayButton on={preview.playing === m.fileId} name={m.name} onClick={() => void preview.toggle(m.fileId, { fileId: m.fileId })} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-text-muted" title={m.name}>{m.name}</span>
                <button type="button" onClick={() => void addToPlaylist(playlist.id, [{ fileId: m.fileId, name: m.name }])} aria-label={`Add ${m.name} to ${playlist.name}`}
                  className="flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text">
                  <Plus className="h-3.5 w-3.5" aria-hidden /> Add
                </button>
              </li>
            ))}
            {!others.length && <li className="px-2 py-1 text-xs text-text-dim">Nothing matches.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Library: all playlists, and the one you're editing. */
export function PlaylistsManager() {
  const playlists = usePlaylists();
  const [open, setOpen] = useState<string | null>(null);
  const current = playlists.find((p) => p.id === open) ?? null;
  return (
    <section aria-label="Playlists" className="space-y-3">
      <div>
        <h3 className="text-[13px] font-semibold text-text">Playlists</h3>
        <p className="text-xs text-text-dim">Group your music. Any brand kit can use a playlist, in Brand kit → Music &amp; Sound.</p>
      </div>
      <PlaylistTiles label="Playlists" value={open} onSelect={setOpen} />
      {current && <PlaylistEditor playlist={current} onDeleted={() => setOpen(null)} />}
    </section>
  );
}

/** Which playlists a library track is in (Library → a music track). */
export function PlaylistMembership({ item }: { item: LibraryItem }) {
  const playlists = usePlaylists();
  const track = { fileId: item.fileId, name: item.name };
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-text-muted">In playlists</p>
      <div className="flex flex-wrap gap-1.5">
        {playlists.map((p) => {
          const on = p.tracks.some((t) => t.fileId === item.fileId);
          return (
            <button key={p.id} type="button" aria-pressed={on} onClick={() => void (on ? removeFromPlaylist(p.id, item.fileId) : addToPlaylist(p.id, [track]))}
              className={cn('flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ring-1', on ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text')}>
              {on && <Check className="h-3 w-3" aria-hidden />}{p.name}
            </button>
          );
        })}
        <button type="button" onClick={() => void createPlaylist('My playlist', [track])}
          className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-text-muted border border-dashed border-white/20 hover:text-text">
          <Plus className="h-3 w-3" aria-hidden /> New playlist
        </button>
      </div>
    </div>
  );
}

/** The built-in moods as tiles you can listen to. */
/** Built-in moods; several can be picked (each clip then gets one of them). */
export function MoodTiles({ value, onChange }: { value: string[]; onChange: (id: string) => void }) {
  const preview = useAudioPreview();
  return (
    <div role="group" aria-label="Built-in music" className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2">
      {MUSIC_BEDS.map((b) => {
        const on = value.includes(b.id);
        return (
          <div key={b.id} className={cn(TILE, 'flex items-center gap-1 pr-1', on ? TILE_ON : TILE_OFF)}>
            <button type="button" aria-pressed={on} onClick={() => onChange(b.id)} className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent">
              <span aria-hidden className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-accent bg-accent text-[#1a1408]' : 'border-white/30')}>{on && <Check className="h-3 w-3" strokeWidth={3} />}</span>
              <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium text-text">{b.name}</span>
              <span className="block truncate text-[11px] text-text-dim">{b.mood}</span>
              </span>
            </button>
            <PlayButton on={preview.playing === b.id} name={b.name} onClick={() => void preview.toggle(b.id, { url: musicBedUrl(b.id) })} />
          </div>
        );
      })}
    </div>
  );
}
