import { sfxDurSec } from '@/lib/sfxSounds';
import { MusicPanel } from '@/components/music/MusicPanel';
import { ClipMusicSettings } from '@/components/music/ClipMusicSettings';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, ChevronDown, Play, Plus, Trash2, Upload, Loader2, Search, RefreshCw } from 'lucide-react';
import type { ClipData, ClipEdits } from '@/types';
import type { Playhead } from '@/lib/playhead';
import { QUICK_PICKS, warmSfx, addUserSfx, loadSfxCatalog, playSfx, removeUserSfx, sfxLabel, sfxSyncSec, userSfx, type SfxCatalog, type UserSfx } from '@/lib/sfxSounds';
import { cn } from '@/lib/cn';
import { useStyleStore } from '@/stores/styleStore';
import { withSmartSfx } from '@/lib/smartSfx';

type Placed = NonNullable<ClipEdits['sfx']>[number];

function useUserSfx(): UserSfx[] {
  const [list, setList] = useState(userSfx);
  useEffect(() => {
    const on = () => setList(userSfx());
    window.addEventListener('openclip:sfx-changed', on);
    return () => window.removeEventListener('openclip:sfx-changed', on);
  }, []);
  return list;
}

function useSfxCatalog(): { catalog: SfxCatalog | null; error: boolean } {
  const [catalog, setCatalog] = useState<SfxCatalog | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { let live = true; loadSfxCatalog().then((c) => { if (live) setCatalog(c); }, () => { if (live) setError(true); }); return () => { live = false; }; }, []);
  return { catalog, error };
}

const fmt = (sec: number) => `${Math.floor(Math.max(0, sec) / 60)}:${(Math.max(0, sec) % 60).toFixed(1).padStart(4, '0')}`;

/**
 * Sound effects for this clip: tap ▶ to hear one, + to drop it at the
 * playhead. Placed sounds play in the preview and are mixed into the export.
 */
export function SfxPanel({ clip, getPlayhead, onSeek, updateEdits, selectedId, onSelect, extra, replaceRequest }: {
  extra?: React.ReactNode;
  /** From the timeline's replace button: swap this sound, or the music. `n` changes on each request. */
  replaceRequest?: { kind: 'sfx' | 'music' | 'music-open'; id?: string; n: number } | null;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  clip: ClipData;
  getPlayhead: () => number;
  onSeek: (sec: number) => void;
  updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>;
}) {
  const own = useUserSfx();
  const { catalog, error: libError } = useSfxCatalog();
  const [cat, setCat] = useState<string>('popular');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    if (q) {
      const words = q.split(/\s+/);
      return catalog.sounds.filter((e) => {
        const hay = `${e.name} ${e.desc} ${e.tags.join(' ')} ${e.use.join(' ')} ${e.cat}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      }).slice(0, 60);
    }
    if (cat === 'popular') return QUICK_PICKS.map((id) => catalog.sounds.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => !!e);
    return catalog.sounds.filter((e) => e.cat === cat);
  }, [catalog, cat, query]);
  const placed = [...(clip.edits?.sfx ?? [])].sort((a, b) => a.at - b.at);
  const exp = useStyleStore((s) => s.styles.export);
  const autoCount = placed.filter((p) => p.auto).length;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Replace mode: the next sound picked takes this one's place (timing, volume, fades kept).
  const [replacing, setReplacing] = useState<string | null>(null);
  const [replacingMusic, setReplacingMusic] = useState(false);
  useEffect(() => { setReplacing(null); setReplacingMusic(false); }, [clip.clip_id]);
  useEffect(() => {
    if (!replaceRequest) return;
    if (replaceRequest.kind === 'sfx' && replaceRequest.id) { setReplacing(replaceRequest.id); setReplacingMusic(false); }
    if (replaceRequest.kind === 'music' || replaceRequest.kind === 'music-open') {
      if (replaceRequest.kind === 'music') { setReplacingMusic(true); setReplacing(null); }
      // Fold the sound library away so the music is in view, then scroll once the panel has drawn.
      const show = () => {
        const lib = document.querySelector<HTMLDetailsElement>('details[data-drop="sfx-library"]');
        if (lib) lib.open = false;
        const el = document.querySelector<HTMLDetailsElement>('details[data-drop="music"]');
        if (el) { el.open = true; el.scrollIntoView({ block: 'start' }); }
      };
      const t1 = window.setTimeout(show, 60), t2 = window.setTimeout(show, 400);
      return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
    }
  }, [replaceRequest]);
  const replacingItem = replacing ? (clip.edits?.sfx ?? []).find((x) => x.id === replacing) ?? null : null;
  useEffect(() => {
    if (!replacingItem) return;
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLDetailsElement>('details[data-drop="sfx-library"]');
      if (el) { el.open = true; document.querySelector('[data-testid="sfx-replacing"]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    });
  }, [replacingItem?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (sound: string) => {
    if (replacingItem) {
      patch(replacingItem.id, { sound });
      onSelect?.(replacingItem.id);
      setReplacing(null);
      void playSfx(sound, replacingItem.volume ?? 1);
      return;
    }
    const at = Math.min(clip.end_time - 0.05, Math.max(clip.start_time, getPlayhead()));
    const item: Placed = { id: `sfx_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, sound, at, volume: 1 };
    void updateEdits({ sfx: [...(clip.edits?.sfx ?? []), item] });
    void playSfx(sound, 1);
  };
  const patch = (id: string, p: Partial<Placed>) => void updateEdits({ sfx: (clip.edits?.sfx ?? []).map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const remove = (id: string) => {
    const next = (clip.edits?.sfx ?? []).filter((x) => x.id !== id);
    void updateEdits({ sfx: next.length ? next : undefined });
  };
  const upload = async (files: File[]) => {
    setBusy(true); setError(null);
    try { for (const f of files) await addUserSfx(f); }
    catch (e) { setError((e as Error).message || 'That file isn’t a sound we can read.'); }
    finally { setBusy(false); }
  };

  const Row = ({ sound, label, extra, hint, dur }: { sound: string; label: string; extra?: React.ReactNode; hint?: string; dur?: number }) => (
    <li className="flex items-center gap-1 rounded-lg bg-white/[.03] py-1 pl-1 pr-1.5 ring-1 ring-white/[.07]" title={hint}>
      <button type="button" onClick={() => void playSfx(sound)} aria-label={`Hear ${label}`} className="rounded-md p-1.5 text-text-muted hover:bg-white/10 hover:text-text"><Play className="h-3.5 w-3.5" /></button>
      <span className="min-w-0 flex-1 truncate text-[13px] text-text">{label}</span>
      {dur != null && <span className="shrink-0 font-mono text-[11px] text-text-dim">{Math.max(0.1, dur).toFixed(1)}s</span>}
      {extra}
      {replacingItem
        ? <button type="button" onClick={() => add(sound)} aria-label={`Use ${label} instead`} className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 text-xs font-semibold text-black"><RefreshCw className="h-3 w-3" /> Use</button>
        : <button type="button" onClick={() => add(sound)} aria-label={`Add ${label} at the playhead`} className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-xs font-medium text-text hover:bg-white/15"><Plus className="h-3 w-3" /> Add</button>}
    </li>
  );

  return (
    <div className="space-y-2">
      {replacingItem && (
        <div data-testid="sfx-replacing" className="flex items-center justify-between gap-2 rounded-xl bg-accent/10 px-3 py-2 ring-1 ring-accent/50">
          <p className="text-xs text-text">Replacing <b>{sfxLabel(replacingItem.sound)}</b>. Pick a sound below; its timing, volume and fades stay.</p>
          <button type="button" onClick={() => setReplacing(null)} className="shrink-0 text-xs text-text-muted hover:text-text">Cancel</button>
        </div>
      )}
      <SoundDrop title={`In this clip (${placed.length})`} open>
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-white/[.03] px-2.5 py-2 text-xs ring-1 ring-white/[.07]">
          <span className="min-w-0 text-text-muted">
            {clip.edits?.sfxFilled ? `${autoCount} picked to fit what’s said` : 'Sounds that fit what’s said: money, a win, a mistake, a big number, zooms.'}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {autoCount > 0 && (
              <button type="button" onClick={() => { const own = (clip.edits?.sfx ?? []).filter((x) => !x.auto); void updateEdits({ sfx: own.length ? own : undefined, sfxFilled: true }); }}
                className="rounded-md px-2 py-1 text-[11px] text-text-muted hover:bg-white/10 hover:text-text">Remove them</button>
            )}
            <button type="button" onClick={() => void updateEdits(withSmartSfx(clip, exp))}
              className="flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-text hover:bg-white/15">
              <AudioLines className="h-3 w-3" aria-hidden="true" /> {clip.edits?.sfxFilled ? 'Pick again' : 'Add automatically'}
            </button>
          </div>
        </div>
        {!placed.length ? (
          <p className="text-xs leading-5 text-text-dim">Move the playhead to the moment a sound should hit, then tap Add: its hit lands right there. Sounds play in the preview and go into the export, set a little under the voice. The original audio is untouched.</p>
        ) : (
          <ul className="space-y-1.5">
            {placed.map((p) => {
              const on = selectedId === p.id;
              const num = 'w-14 rounded-md bg-black/30 px-1.5 py-1 text-right font-mono text-[11px] text-text outline-none ring-1 ring-white/10 focus:ring-accent';
              return (
              <li key={p.id} ref={on ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                className={cn('rounded-lg px-2.5 py-2 ring-1', on ? 'bg-amber-500/10 ring-accent/60' : 'bg-white/[.04] ring-white/[.08]')}>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { onSelect?.(on ? null : p.id); onSeek(p.at); }} className="min-w-0 flex-1 text-left" title="Select and jump here">
                    <span className="block truncate text-xs font-medium text-text">{sfxLabel(p.sound)}{p.brollId && <span className="ml-1.5 rounded bg-white/10 px-1 text-[10px] font-normal text-text-muted">B-roll {p.edge === 'out' ? 'out' : 'in'}</span>}{p.auto && <span className="ml-1.5 rounded bg-white/10 px-1 text-[10px] font-normal text-text-muted">Automatic</span>}</span>
                    <span className="font-mono text-xs text-text-dim">{fmt(p.at - clip.start_time)}</span>
                  </button>
                  <button type="button" onClick={() => void playSfx(p.sound, p.volume ?? 1, 0, p.fadeIn ?? 0, p.fadeOut ?? 0)} aria-label={`Hear ${sfxLabel(p.sound)}`} className="rounded-md p-1.5 text-text-muted hover:bg-white/10 hover:text-text"><Play className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => { setReplacing(p.id); onSelect?.(p.id); }} aria-label={`Replace ${sfxLabel(p.sound)}`} title="Replace (keeps timing, volume and fades)" className="rounded-md p-1.5 text-text-muted hover:bg-white/10 hover:text-text"><RefreshCw className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => remove(p.id)} aria-label={`Remove ${sfxLabel(p.sound)}`} className="rounded-md p-1.5 text-text-dim hover:bg-error/15 hover:text-error"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
                <div className="mt-1.5 grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5 text-[11px] text-text-muted">
                  <span>Volume</span>
                  <input type="range" min={0} max={2} step={0.05} value={p.volume ?? 1} onChange={(e) => patch(p.id, { volume: Number(e.target.value) })} aria-label={`${sfxLabel(p.sound)} volume`} className="accent-[var(--color-accent)]" />
                  <span className="w-10 text-right font-mono text-text">{Math.round((p.volume ?? 1) * 100)}%</span>
                  {on && <>
                    <span>Fade in</span>
                    <input type="range" min={0} max={Math.max(0.1, sfxDurSec(p.sound))} step={0.05} value={p.fadeIn ?? 0} onChange={(e) => patch(p.id, { fadeIn: Number(e.target.value) || undefined })} aria-label="Fade in" className="accent-[var(--color-accent)]" />
                    <input type="number" min={0} step={0.05} value={p.fadeIn ?? 0} onChange={(e) => patch(p.id, { fadeIn: Math.max(0, Number(e.target.value)) || undefined })} aria-label="Fade in seconds" className={num} />
                    <span>Fade out</span>
                    <input type="range" min={0} max={Math.max(0.1, sfxDurSec(p.sound))} step={0.05} value={p.fadeOut ?? 0} onChange={(e) => patch(p.id, { fadeOut: Number(e.target.value) || undefined })} aria-label="Fade out" className="accent-[var(--color-accent)]" />
                    <input type="number" min={0} step={0.05} value={p.fadeOut ?? 0} onChange={(e) => patch(p.id, { fadeOut: Math.max(0, Number(e.target.value)) || undefined })} aria-label="Fade out seconds" className={num} />
                    <span>Hits at</span>
                    <button type="button" onClick={() => patch(p.id, { at: Math.min(clip.end_time - 0.05, Math.max(clip.start_time, getPlayhead())), brollId: undefined, edge: undefined })} className="justify-self-start rounded-md px-1.5 py-1 text-[11px] text-text ring-1 ring-white/10 hover:bg-white/10" title="Move it to the playhead">Move to playhead</button>
                    <span />
                  </>}
                </div>
              </li>
            ); })}
          </ul>
        )}
      </SoundDrop>

      <SoundDrop title="Sound effects" open={!placed.length || !!replacingItem} id="sfx-library">
        <label className="flex h-9 items-center gap-2 rounded-lg bg-input px-2.5 ring-1 ring-white/[0.08] focus-within:ring-white/30">
          <Search className="h-3.5 w-3.5 shrink-0 text-text-dim" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${catalog?.sounds.length ?? 320} sounds: whoosh, pop, money, typing…`}
            aria-label="Search sounds" className="min-w-0 flex-1 bg-transparent text-xs text-text outline-none placeholder:text-text-dim" />
        </label>
        {!query && (
          <div role="tablist" aria-label="Sound categories" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
            {[{ id: 'popular', label: 'Popular' }, ...(catalog?.categories ?? [])].map((c) => (
              <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} onClick={() => setCat(c.id)}
                className={cn('shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium', cat === c.id ? 'bg-white/[0.12] text-text' : 'text-text-muted hover:text-text')}>{c.label}</button>
            ))}
          </div>
        )}
        {libError ? <p className="text-xs text-error">The sound library didn’t load. Check your connection and reopen this tab.</p>
          : !catalog ? <p className="flex items-center gap-1.5 text-xs text-text-dim"><Loader2 className="h-3 w-3 animate-spin" /> Loading sounds…</p>
          : !shown.length ? <p className="text-xs text-text-dim">No sounds match “{query}”.</p>
          : (
            <ul className="space-y-1">
              {shown.map((e) => <Row key={e.id} sound={e.id} label={e.name} dur={e.dur} hint={`${e.desc}${e.use.length ? `\nFor: ${e.use.join(', ')}` : ''}`} />)}
            </ul>
          )}
        <p className="text-[11px] text-text-dim">Sounds: SFX Kit by Wyzowl (CC0, free for any use).</p>
      </SoundDrop>

      <SoundDrop title={`Your sounds (${own.length})`}>
        <div className="mb-1.5 flex items-center justify-end">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="flex items-center gap-1 text-xs text-text-muted hover:text-text disabled:opacity-50">
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Upload
          </button>
          <input ref={fileRef} type="file" accept="audio/*" multiple hidden onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
        {!own.length ? <p className="text-xs text-text-dim">WAV or MP3, up to 30 seconds. Kept in this browser for every project.</p> : (
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {own.map((u) => <Row key={u.id} sound={`file:${u.fileId}`} label={u.label}
              extra={<button type="button" onClick={() => { if (window.confirm(`Delete “${u.label}”? Clips using it will lose it.`)) void removeUserSfx(u.id); }} aria-label={`Delete ${u.label}`} className="rounded-md p-1 text-text-dim hover:text-error"><Trash2 className="h-3 w-3" /></button>} />)}
          </ul>
        )}
        {error && <p role="alert" className="mt-1.5 text-xs text-error">{error}</p>}
      </SoundDrop>

      <SoundDrop title="Music" id="music">
        {replacingMusic && (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-accent/10 px-3 py-2 ring-1 ring-accent/50">
            <p className="text-xs text-text">Replacing this clip's music. Pick a track; its timing, fades and volume stay.</p>
            <button type="button" onClick={() => setReplacingMusic(false)} className="shrink-0 text-xs text-text-muted hover:text-text">Cancel</button>
          </div>
        )}
        <MusicPanel onTrackSelect={() => {}} replaceFor={replacingMusic ? {
          clipTrack: clip.edits?.musicTrack,
          onPick: (path) => { void updateEdits({ musicTrack: path }); setReplacingMusic(false); },
        } : undefined} />
        <ClipMusicSettings clip={clip} updateEdits={updateEdits} />
        <p className="text-[11px] text-text-dim">Built-in music beds are in Templates → Layout → Sound.</p>
      </SoundDrop>

      {extra}
    </div>
  );
}

/** A titled dropdown in the Sounds panel. */
export function SoundDrop({ title, open, children, id }: { title: string; open?: boolean; children: React.ReactNode; id?: string }) {
  return (
    <details open={open} data-drop={id} className="group rounded-xl border border-white/[0.08]">
      <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-[13px] font-semibold text-text hover:bg-white/[0.03] [&::-webkit-details-marker]:hidden">
        {title}<ChevronDown className="h-3.5 w-3.5 text-text-dim transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2 px-3 pb-3">{children}</div>
    </details>
  );
}

/**
 * Plays placed sounds while the preview plays: when the playhead moves
 * forward a little (playback, not a jump), any sound it passed fires.
 */
export function SfxPreviewPlayer({ sfx, playhead }: { sfx: Placed[] | undefined; playhead: Playhead }) {
  const list = useRef(sfx ?? []);
  list.current = sfx ?? [];
  const soundsKey = (sfx ?? []).map((s) => s.sound).join('|');
  useEffect(() => { warmSfx(soundsKey ? soundsKey.split('|') : []); }, [soundsKey]);
  useEffect(() => {
    void loadSfxCatalog().catch(() => {}); // sync points are needed before playback reaches a sound
    let prev = playhead.get();
    return playhead.subscribe(() => {
      const now = playhead.get();
      const d = now - prev;
      // Start each sound early by its sync point, so its hit lands on the moment.
      if (d > 0 && d < 0.6) for (const s of list.current) {
        const start = s.at - sfxSyncSec(s.sound);
        if (start > prev && start <= now) void playSfx(s.sound, s.volume ?? 1, now - start, s.fadeIn ?? 0, s.fadeOut ?? 0);
      }
      prev = now;
    });
  }, [playhead]);
  return null;
}

