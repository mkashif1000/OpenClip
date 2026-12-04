import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Search, Star, Check } from 'lucide-react';
import { usePlaylists } from '@/services/playlists';
import { cn } from '@/lib/cn';
import type { LibraryItem } from '@/services/brollLibrary';

/**
 * Music in your library: search, listen, star favourites, and narrow it to
 * one of your playlists. "Use" picks the track.
 */
export function LibraryMusicList({ items, inUse, onUse, replacing, current }: {
  items: LibraryItem[];
  /** Replace mode: every track offers "Use instead" except the one playing now (`current` fileId). */
  replacing?: boolean;
  current?: string;
  /** fileIds already added to this project. */
  inUse: Set<string>;
  onUse: (item: LibraryItem) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('all'); // 'all' | 'fav' | playlist id
  const [playing, setPlaying] = useState<string | null>(null);
  const playlists = usePlaylists();
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);

  const stop = () => {
    audio.current?.pause();
    audio.current = null;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setPlaying(null);
  };
  useEffect(() => stop, []);

  const listen = async (item: LibraryItem) => {
    if (playing === item.id) { stop(); return; }
    stop();
    setPlaying(item.id);
    try {
      const { opfsGetBlobUrl } = await import('@/services/opfs');
      const u = await opfsGetBlobUrl(item.fileId);
      url.current = u;
      const a = new Audio(u);
      a.volume = 0.6;
      a.onended = stop;
      audio.current = a;
      await a.play();
    } catch (e) {
      console.warn('Could not play', item.name, e);
      stop();
    }
  };

  const update = async (id: string, patch: Partial<LibraryItem>) => {
    const { updateItem } = await import('@/services/brollLibrary');
    await updateItem(id, patch);
  };

  const lists = playlists.filter((p) => p.tracks.length);
  const favCount = items.filter((m) => m.favorite).length;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((m) => filter === 'all' || (filter === 'fav' ? m.favorite : !!lists.find((p) => p.id === filter)?.tracks.some((t) => t.fileId === m.fileId)))
      .filter((m) => !q || m.name.toLowerCase().includes(q) || m.tags.some((t) => t.includes(q)))
      .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));
  }, [items, query, filter, lists]);

  if (!items.length) return null;


  return (
    <div className="space-y-2" data-testid="library-music">
      <p className="text-xs text-text-muted">Your music ({items.length})</p>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-dim" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search your music"
          aria-label="Search your music"
          className="w-full rounded-lg bg-black/30 py-1.5 pl-8 pr-2 text-xs text-text ring-1 ring-white/10 placeholder:text-text-dim focus:outline-none focus:ring-white/30"
        />
      </div>
      {(favCount > 0 || lists.length > 0) && (
        <div className="flex flex-wrap gap-1">
          {[{ id: 'all', label: 'All' }, ...(favCount ? [{ id: 'fav', label: `★ Favourites (${favCount})` }] : []), ...lists.map((p) => ({ id: p.id, label: p.name }))].map((c) => (
            <button key={c.id} type="button" onClick={() => setFilter(c.id)}
              className={cn('rounded-full px-2.5 py-0.5 text-[11px] ring-1', filter === c.id ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
        {shown.map((m) => {
          const used = inUse.has(m.fileId);
          return (
            <div key={m.id} className="relative">
              <div className={cn('flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs ring-1', playing === m.id ? 'bg-white/8 ring-white/25' : 'ring-white/10 hover:bg-white/5')}>
                <button type="button" onClick={() => void listen(m)} aria-label={playing === m.id ? `Stop ${m.name}` : `Play ${m.name}`}
                  className="rounded p-1 text-text-muted hover:bg-white/10 hover:text-text">
                  {playing === m.id ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button type="button" onClick={() => void update(m.id, { favorite: !m.favorite || undefined })}
                  aria-label={m.favorite ? `Remove ${m.name} from favourites` : `Add ${m.name} to favourites`} aria-pressed={!!m.favorite}
                  className="rounded p-1 hover:bg-white/10">
                  <Star className={cn('h-3.5 w-3.5', m.favorite ? 'fill-accent text-accent' : 'text-text-dim')} />
                </button>
                <span className="min-w-0 flex-1 truncate text-text" title={m.name}>{m.name}</span>
                {replacing
                  ? m.fileId === current
                    ? <span className="px-1.5 text-[11px] text-text-dim">Playing now</span>
                    : <button type="button" onClick={() => onUse(m)} aria-label={`Use ${m.name} instead`} className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-black">Use</button>
                  : used
                  ? <span className="flex items-center gap-0.5 px-1.5 text-[11px] text-success"><Check className="h-3 w-3" />Added</span>
                  : <button type="button" onClick={() => onUse(m)} className="rounded px-1.5 py-0.5 text-[11px] font-medium text-text-muted hover:bg-white/10 hover:text-text">Use</button>}
              </div>
            </div>
          );
        })}
        {!shown.length && <p className="px-1 py-2 text-xs text-text-dim">No music matches.</p>}
      </div>
    </div>
  );
}
