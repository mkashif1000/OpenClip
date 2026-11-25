/**
 * Edit-tab B-roll panel.
 *
 *  - Auto B-roll: one click places stock footage on the AI-suggested moments
 *    (search terms written by the chatbot in the clip-finder prompt), falling
 *    back to transcript keywords.
 *  - Search: type (or tap an AI suggestion), pick a result, it's added at the
 *    playhead.
 *  - Upload: use your own footage.
 *  - Every item can be jumped to, re-timed on the timeline, or removed.
 */

import { useEffect, useRef, useState } from 'react';
import {
  Wand2, Search, Loader2, Trash2, KeyRound, Lightbulb, Play, AlertTriangle, Check, ImagePlus,
} from 'lucide-react';
import { BROLL_PLACEMENTS, BROLL_TRANSITIONS, type BrollPlacement } from '@viral-clipper/shared/rendering/brollFx';
import type { ClipBroll, ClipData, Project } from '@/types';
import { isPortraitFormat } from '@/types';
import type { BrollCandidate } from '@/services/brollService';
import { useSettingsStore } from '@/stores/settingsStore';
import { useStyleStore } from '@/stores/styleStore';
import { cn } from '@/lib/cn';

interface Props {
  project: Project;
  clip: ClipData;
  playheadSec: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onSeek: (sec: number) => void;
  onChange: (brolls: ClipBroll[] | undefined) => void;
}

const DEFAULT_LEN = 3;

export function BrollPanel({ project, clip, playheadSec, selectedId, onSelect, onSeek, onChange }: Props) {
  const pexelsKey = useSettingsStore((s) => s.pexelsKey);
  const pixabayKey = useSettingsStore((s) => s.pixabayKey);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const format = useStyleStore((s) => s.styles.export.format);
  const vertical = isPortraitFormat(format);
  const hasKey = !!(pexelsKey || pixabayKey);

  const brolls = clip.edits?.brolls ?? [];
  const cues = clip.brollCues ?? [];

  const [query, setQuery] = useState(cues[0]?.query ?? '');
  const [results, setResults] = useState<BrollCandidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // New clip → fresh panel state.
  useEffect(() => {
    abortRef.current?.abort();
    setQuery(clip.brollCues?.[0]?.query ?? '');
    setResults(null);
    setStatus(null);
    setError(null);
    setAutoBusy(false);
    setAdding(null);
  }, [clip.clip_id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => abortRef.current?.abort(), []);

  const latestBrolls = async (): Promise<ClipBroll[]> => {
    const { useClipStore } = await import('@/stores/clipStore');
    return useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id)?.edits?.brolls ?? [];
  };

  const runAuto = async () => {
    setError(null);
    setAutoBusy(true);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const { generateAutoBroll } = await import('@/services/brollAuto');
      const result = await generateAutoBroll({
        project, clip, vertical, signal: ctrl.signal, onStatus: setStatus,
      });
      if (!result.items.length) {
        setStatus(null);
        setError(result.source === 'none'
          ? 'No good B-roll moments found in this clip. Search manually below.'
          : `No footage matched (${result.missed.join(', ')}). Try a search below.`);
        return;
      }
      // Replace previous auto picks only where they overlap; keep manual ones.
      const kept = (await latestBrolls()).filter((b) => !result.items.some((n) => b.startSec < n.endSec && b.endSec > n.startSec));
      onChange([...kept, ...result.items].sort((a, b) => a.startSec - b.startSec));
      setStatus(`Added ${result.items.length} B-roll ${result.items.length === 1 ? 'clip' : 'clips'}${result.source === 'ai' ? ' from AI suggestions' : ' from transcript keywords'}.`
        + (result.missed.length ? ` No match for: ${result.missed.join(', ')}.` : ''));
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setStatus(null);
      setError((err as Error)?.message || 'Auto B-roll failed. Check your connection and API key.');
    } finally {
      setAutoBusy(false);
    }
  };

  const runSearch = async (q = query) => {
    const term = q.trim();
    if (!term) return;
    setQuery(term);
    setError(null);
    setSearching(true);
    setResults(null);
    try {
      const { searchBroll } = await import('@/services/brollService');
      const found = await searchBroll(term, vertical ? 'portrait' : 'landscape', 2, {
        pexels: pexelsKey || undefined, pixabay: pixabayKey || undefined,
      });
      setResults(found.slice(0, 12));
      if (!found.length) setError(`No results for “${term}”. Try a simpler, more visual term.`);
    } catch {
      setError('Search failed. Check your connection and API key in Settings.');
    } finally {
      setSearching(false);
    }
  };

  const placeAtPlayhead = (len: number): { startSec: number; endSec: number } => {
    const length = Math.min(len, Math.max(0.5, clip.duration));
    const start = Math.max(clip.start_time, Math.min(clip.end_time - length, playheadSec));
    return { startSec: start, endSec: start + length };
  };

  const addCandidate = async (c: BrollCandidate) => {
    const tag = `${c.provider}:${c.id}`;
    setAdding(tag);
    setError(null);
    try {
      const { downloadBrollCandidate } = await import('@/services/brollService');
      const { saveBrollFile } = await import('@/services/brollAuto');
      const file = await downloadBrollCandidate(c);
      const fileId = await saveBrollFile(project.project_id, clip.clip_id, file);
      const item: ClipBroll = {
        id: `broll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ...placeAtPlayhead(Math.min(DEFAULT_LEN, c.durationSec || DEFAULT_LEN)),
        fileId,
        label: query.trim() || `${c.provider} ${c.id}`,
      };
      const next = [...(await latestBrolls()), item].sort((a, b) => a.startSec - b.startSec);
      onChange(next);
      onSelect(item.id);
    } catch (err) {
      setError((err as Error)?.message || 'Could not download that clip.');
    } finally {
      setAdding(null);
    }
  };

  const uploadOwn = async (picked?: File | null) => {
    const file = picked ?? await pickMediaFile();
    if (!file) return;
    const isImage = file.type.startsWith('image/');
    if (!isImage && !file.type.startsWith('video/')) { setError('That isn’t a video or a photo.'); return; }
    setError(null);
    setAdding('upload');
    try {
      const { saveBrollFile } = await import('@/services/brollAuto');
      const fileId = await saveBrollFile(project.project_id, clip.clip_id, file);
      const item: ClipBroll = {
        id: `broll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ...placeAtPlayhead(DEFAULT_LEN),
        fileId,
        label: file.name.replace(/\.[^.]+$/, ''),
        kind: isImage ? 'image' : 'video',
        transition: 'fade',
      };
      onChange([...(await latestBrolls()), item].sort((a, b) => a.startSec - b.startSec));
      onSelect(item.id);
    } catch {
      setError('Could not save that file. Browser storage may be full.');
    } finally {
      setAdding(null);
    }
  };

  const patchItem = (id: string, patch: Partial<ClipBroll>) => {
    onChange(brolls.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };
  const selected = brolls.find((b) => b.id === selectedId) ?? null;
  const [dragOver, setDragOver] = useState(false);

  const remove = (id: string) => {
    const next = brolls.filter((b) => b.id !== id);
    onChange(next.length ? next : undefined);
    if (selectedId === id) onSelect(null);
  };

  return (
    <div className="space-y-4">
      {/* Your own footage first: works with no keys at all. */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); void uploadOwn(e.dataTransfer.files?.[0] ?? null); }}
        className={cn('rounded-xl border border-dashed p-3.5 transition-colors', dragOver ? 'border-accent bg-accent/10' : 'border-white/15 bg-white/[.02]')}
      >
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-text">Add your own</p>
            <p className="mt-0.5 text-[13px] leading-4 text-text-muted">A video or photo, placed at the playhead. Or drop a file here.</p>
          </div>
          <button
            type="button"
            onClick={() => void uploadOwn()}
            disabled={!!adding}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black hover:bg-accent-hover disabled:opacity-50"
          >
            {adding === 'upload' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            Choose file
          </button>
        </div>
      </div>

      {selected && (
        <BrollItemEditor
          item={selected}
          clipStart={clip.start_time}
          clipEnd={clip.end_time}
          onPatch={(patch) => patchItem(selected.id, patch)}
          onRemove={() => remove(selected.id)}
        />
      )}

      {!hasKey && (
        <div className="rounded-xl border border-white/10 bg-white/[.04] p-3.5">
          <div className="flex items-start gap-2.5">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">Connect free stock footage</p>
              <p className="mt-1 text-xs leading-5 text-text-muted">
                Auto B-roll and search use Pexels or Pixabay. Both keys are free and take a minute to create.
                You can still upload your own clips below.
              </p>
              <button type="button" onClick={openSettings} className="mt-2.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-accent-hover">
                Add a free key
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Auto */}
      <div className="rounded-xl border border-white/10 bg-white/[.03] p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text">Auto B-roll</p>
            <p className="mt-0.5 text-[13px] leading-4 text-text-muted">
              {cues.length
                ? `${cues.length} AI-suggested ${cues.length === 1 ? 'moment' : 'moments'} for this clip`
                : 'Finds visual moments from the transcript'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runAuto()}
            disabled={!hasKey || autoBusy}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black hover:bg-accent-hover disabled:opacity-40"
          >
            {autoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
            {autoBusy ? 'Working…' : brolls.length ? 'Redo' : 'Generate'}
          </button>
        </div>
        {cues.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {cues.map((c, i) => (
              <button
                key={`${c.at}-${i}`}
                type="button"
                onClick={() => { onSeek(c.at); if (hasKey) void runSearch(c.query); else setQuery(c.query); }}
                className="flex items-center gap-1 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-[13px] text-text-muted hover:bg-white/10 hover:text-text"
                title={`Jump to ${fmt(c.at - clip.start_time)} and search “${c.query}”`}
              >
                <Lightbulb className="h-3 w-3" />
                <span className="font-mono text-text-dim">{fmt(c.at - clip.start_time)}</span>
                {c.query}
              </button>
            ))}
          </div>
        )}
        {status && <p className="mt-2.5 flex items-start gap-1.5 text-[13px] leading-4 text-success"><Check className="mt-px h-3 w-3 shrink-0" />{status}</p>}
      </div>

      {/* Search */}
      <div>
        <form
          onSubmit={(e) => { e.preventDefault(); void runSearch(); }}
          className="flex gap-2"
        >
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-text-dim" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search stock footage…"
              aria-label="Search stock footage"
              disabled={!hasKey}
              className="h-9 w-full rounded-lg border border-white/10 bg-white/5 pl-8 pr-2 text-sm text-text placeholder:text-text-dim focus:border-white/30 focus:outline-none disabled:opacity-50"
            />
          </div>
          <button type="submit" disabled={!hasKey || searching || !query.trim()} className="h-9 shrink-0 rounded-lg border border-white/10 bg-white/10 px-3 text-xs font-medium text-text hover:bg-white/15 disabled:opacity-40">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
          </button>
        </form>
        {results && results.length > 0 && (
          <>
            <p className="mb-1.5 mt-2.5 text-[13px] text-text-dim">Tap a clip to add it at the playhead ({fmt(playheadSec - clip.start_time)}).</p>
            <div className="grid grid-cols-3 gap-1.5">
              {results.map((c) => {
                const tag = `${c.provider}:${c.id}`;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => void addCandidate(c)}
                    disabled={!!adding}
                    className="group relative aspect-[9/12] overflow-hidden rounded-lg border border-white/10 bg-black/40 disabled:opacity-60"
                    title={`Add ${c.provider} clip (${Math.round(c.durationSec)}s)`}
                  >
                    {c.thumb ? (
                      <img src={c.thumb} alt="" crossOrigin="anonymous" loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
                    ) : (
                      <Play className="absolute inset-0 m-auto h-5 w-5 text-text-dim" />
                    )}
                    <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-xs text-white">{Math.round(c.durationSec)}s</span>
                    {adding === tag && <span className="absolute inset-0 flex items-center justify-center bg-black/60"><Loader2 className="h-5 w-5 animate-spin text-white" /></span>}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-text-dim">Footage from Pexels / Pixabay — free to use.</p>
          </>
        )}
      </div>

      {error && <p role="alert" className="flex items-start gap-1.5 text-[13px] leading-4 text-error"><AlertTriangle className="mt-px h-3 w-3 shrink-0" />{error}</p>}

      {/* Current items */}
      <div>
        <p className="mb-1.5 text-xs font-semibold text-text-dim">In this clip ({brolls.length})</p>
        {!brolls.length ? (
          <p className="text-xs text-text-dim">No B-roll yet. Tap an item to change its look; drag it on the timeline to move or resize it.</p>
        ) : (
          <ul className="space-y-1.5">
            {brolls.map((b) => (
              <li
                key={b.id}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-2.5 py-2',
                  b.id === selectedId ? 'border-white/30 bg-white/10' : 'border-white/8 bg-white/[.03]',
                )}
              >
                <button type="button" onClick={() => { onSelect(b.id); onSeek(b.startSec); }} className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-xs font-medium text-text">{b.kind === 'image' ? 'Photo · ' : ''}{b.label || 'B-roll'}</span>
                  <span className="font-mono text-xs text-text-dim">{fmt(b.startSec - clip.start_time)} – {fmt(b.endSec - clip.start_time)}</span>
                </button>
                <button type="button" onClick={() => remove(b.id)} aria-label={`Remove ${b.label || 'B-roll'}`} className="rounded-md p-1.5 text-text-dim hover:bg-error/15 hover:text-error">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function fmt(sec: number): string {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;
}

function pickMediaFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*,image/*';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

const pct = (v: number) => Math.round(v * 100);

/** Look of one B-roll item: transition, position, size, length. */
function BrollItemEditor({ item, clipStart, clipEnd, onPatch, onRemove }: {
  item: ClipBroll; clipStart: number; clipEnd: number;
  onPatch: (patch: Partial<ClipBroll>) => void; onRemove: () => void;
}) {
  const place = item.placement ?? null;
  const presetId = BROLL_PLACEMENTS.find((p) => JSON.stringify(p.place) === JSON.stringify(place))?.id ?? 'custom';
  const setPlace = (p: BrollPlacement | null) => onPatch({ placement: p });
  const clampBox = (p: BrollPlacement): BrollPlacement => {
    const w = Math.min(1, Math.max(0.15, p.w)), h = Math.min(1, Math.max(0.1, p.h));
    return { w, h, x: Math.min(1 - w, Math.max(0, p.x)), y: Math.min(1 - h, Math.max(0, p.y)) };
  };
  const size = place ? place.w : 1;
  const len = item.endSec - item.startSec;
  return (
    <div className="space-y-3 rounded-xl border border-white/15 bg-white/[.04] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-sm font-medium text-text">{item.label || 'B-roll'}</p>
        <button type="button" onClick={onRemove} className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-text-dim hover:bg-error/15 hover:text-error">
          <Trash2 className="h-3.5 w-3.5" /> Remove
        </button>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-text-muted">Transition</p>
        <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Transition">
          {BROLL_TRANSITIONS.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={(item.transition ?? 'fade') === t.id}
              onClick={() => onPatch({ transition: t.id })}
              className={cn('rounded-lg px-2 py-1.5 text-xs', (item.transition ?? 'fade') === t.id ? 'bg-white text-black font-semibold' : 'bg-white/5 text-text-muted hover:bg-white/10 hover:text-text')}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-text-muted">Position</p>
        <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Position">
          {BROLL_PLACEMENTS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={presetId === p.id}
              onClick={() => setPlace(p.place)}
              className={cn('flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs', presetId === p.id ? 'bg-white text-black font-semibold' : 'bg-white/5 text-text-muted hover:bg-white/10 hover:text-text')}>
              <PlaceGlyph place={p.place} />{p.label}
            </button>
          ))}
        </div>
        {place && <p className="mt-1.5 text-xs text-text-dim">Drag the box on the preview to move it; drag its corner to resize.</p>}
      </div>

      {place && (
        <div className="space-y-2">
          <SliderRow label="Size" value={pct(size)} min={15} max={100} onChange={(v) => {
            const k = v / 100 / place.w;
            const cx = place.x + place.w / 2, cy = place.y + place.h / 2;
            const w = place.w * k, h = place.h * k;
            setPlace(clampBox({ w, h, x: cx - w / 2, y: cy - h / 2 }));
          }} />
          <SliderRow label="Left / right" value={pct(place.x + place.w / 2)} min={0} max={100} onChange={(v) => setPlace(clampBox({ ...place, x: v / 100 - place.w / 2 }))} />
          <SliderRow label="Up / down" value={pct(place.y + place.h / 2)} min={0} max={100} onChange={(v) => setPlace(clampBox({ ...place, y: v / 100 - place.h / 2 }))} />
        </div>
      )}

      <SliderRow label="Length" suffix="s" value={Math.round(len * 10) / 10} min={0.5} max={Math.max(0.5, Math.min(15, clipEnd - item.startSec))} step={0.1}
        onChange={(v) => onPatch({ endSec: Math.min(clipEnd, item.startSec + v) })} />
      <p className="text-xs text-text-dim">Starts at {fmt(item.startSec - clipStart)}.</p>
    </div>
  );
}

function SliderRow({ label, value, min, max, step = 1, suffix = '%', onChange }: {
  label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (v: number) => void;
}) {
  return (
    <label className="grid grid-cols-[88px_1fr_44px] items-center gap-2 text-xs text-text-muted">
      {label}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--color-accent)]" />
      <span className="text-right tabular-nums text-text">{value}{suffix}</span>
    </label>
  );
}

function PlaceGlyph({ place }: { place: BrollPlacement | null }) {
  const p = place ?? { x: 0, y: 0, w: 1, h: 1 };
  return (
    <svg viewBox="0 0 9 16" className="h-4 w-[9px] shrink-0" aria-hidden="true">
      <rect x="0.5" y="0.5" width="8" height="15" rx="1.5" fill="none" stroke="currentColor" strokeOpacity="0.5" />
      <rect x={0.5 + p.x * 8} y={0.5 + p.y * 15} width={p.w * 8} height={p.h * 15} rx="1" fill="currentColor" />
    </svg>
  );
}
