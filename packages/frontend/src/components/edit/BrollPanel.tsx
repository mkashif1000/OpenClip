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
  ChevronDown, Search, Loader2, Trash2, Lightbulb, Play, AlertTriangle, Check, ImagePlus, UserRound,
} from 'lucide-react';
import { BROLL_PLACEMENTS, BROLL_TRANSITIONS, resolveOut, type BrollPlacement } from '@viral-clipper/shared/rendering/brollFx';
import { GradeTiles, TransitionTiles } from './TransitionTiles';
import { GoogleG } from '@/components/ui/GoogleG';
import type { ClipBroll, ClipData, Project } from '@/types';
import { isPortraitFormat, formatAspect } from '@/types';
import type { BrollCandidate } from '@/services/brollService';
import { useSettingsStore } from '@/stores/settingsStore';
import { useStyleStore } from '@/stores/styleStore';
import { cn } from '@/lib/cn';
import { LibraryManager, LibraryPicker } from '@/components/broll/BrollLibrary';
import { brollSourcesSummary, useBrollSources } from '@/lib/brollSources';
import type { LibraryItem } from '@/services/brollLibrary';
import { SlotSearch, type BrollSlot } from '@/components/broll/SlotSearch';
import { BrollCropModal } from '@/components/broll/BrollCropModal';
import { assignTracks, placeBroll, rowBounds, fitsInTrack, MAX_BROLL_TRACKS } from '@/lib/brollTimeline';
import { Crop as CropIcon, RefreshCw } from 'lucide-react';
import { ModelNeeded } from '@/components/models/ModelControls';
import { FACE_MODEL } from '@/services/modelManager';

interface Props {
  project: Project;
  clip: ClipData;
  /** Read the playhead when needed (the panel doesn't re-render on every tick). */
  getPlayhead: () => number;
  /** Open the picture picker for this moment (from the transcript's "B-roll here"). */
  openSlot?: BrollSlot | null;
  onSlotOpened?: () => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onSeek: (sec: number) => void;
  onChange: (brolls: ClipBroll[] | undefined) => void;
  /** Start replacing this piece (from the timeline's replace button). `n` changes on each request. */
  replaceRequest?: { id: string; n: number } | null;
}

const DEFAULT_LEN = 3;

export function BrollPanel({ project, clip, getPlayhead, openSlot, onSlotOpened, selectedId, onSelect, onSeek, onChange, replaceRequest }: Props) {
  const pexelsKey = useSettingsStore((s) => s.pexelsKey);
  const pixabayKey = useSettingsStore((s) => s.pixabayKey);
  const format = useStyleStore((s) => s.styles.export.format);
  const look = useStyleStore((s) => s.styles.export);
  // The template's B-roll style for new pieces.
  const newStyle = { transition: look.broll_transition ?? 'fade', ...(look.broll_grade ? { grade: look.broll_grade } : {}) } as const;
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
  const [libOpen, setLibOpen] = useState(false);
  const canAuto = true; // library, stock (with a key) or free photos (no key)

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

  // Older edits could leave pieces on top of each other: tidy them once (later pieces win).
  useEffect(() => {
    const list = clip.edits?.brolls ?? [];
    const overlap = [...list].sort((a, b) => a.startSec - b.startSec).some((b, i, arr) => i > 0 && b.startSec < arr[i - 1].endSec - 0.01);
    const sameRowOverlap = [...list].sort((a, b) => a.startSec - b.startSec).some((b, i, arr) => arr.slice(0, i).some((p) => (p.track ?? 0) === (b.track ?? 0) && b.startSec < p.endSec - 0.01));
    if (overlap && sameRowOverlap) onChange(assignTracks(list));
  }, [clip.clip_id]); // eslint-disable-line react-hooks/exhaustive-deps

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
        density: look.broll_density, transition: look.broll_transition, grade: look.broll_grade,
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

  // Replace mode: the next picture/video you pick takes this piece's place,
  // keeping its timing, row, transition and position.
  const [replacing, setReplacing] = useState<string | null>(null);
  const replacingRef = useRef(replacing);
  replacingRef.current = replacing;
  useEffect(() => { setReplacing(null); }, [clip.clip_id]);
  useEffect(() => { if (replaceRequest) setReplacing(replaceRequest.id); }, [replaceRequest]);

  /** Put a new piece on the timeline (or swap it in when replacing). */
  const commit = async (item: ClipBroll, opts: { atMoment?: boolean } = {}) => {
    const list = await latestBrolls();
    const swapId = replacingRef.current
      // Filling a suggested moment that already has a piece starting there: swap that one.
      ?? (opts.atMoment ? list.find((b) => Math.abs(b.startSec - item.startSec) < 0.3)?.id ?? null : null);
    const old = swapId ? list.find((b) => b.id === swapId) : undefined;
    if (old) {
      onChange(list.map((b) => (b.id === old.id ? { ...old, fileId: item.fileId, kind: item.kind, label: item.label, crop: null, cropAuto: undefined, scene: item.scene, bigWord: undefined } : b)));
      onSelect(old.id);
      setReplacing(null);
      setStatus(`Replaced “${old.label || 'B-roll'}”. Timing, transition and position kept.`);
      return;
    }
    onChange(placeBroll(list, item));
    onSelect(item.id);
  };

  const placeAtPlayhead = (len: number, at = getPlayhead()): { startSec: number; endSec: number } => {
    const length = Math.min(len, Math.max(0.5, clip.duration));
    const start = Math.max(clip.start_time, Math.min(clip.end_time - length, at));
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
      await commit(item);
    } catch (err) {
      setError((err as Error)?.message || 'Could not download that clip.');
    } finally {
      setAdding(null);
    }
  };

  const uploadOwn = async (picked?: File | null, at?: number, len = DEFAULT_LEN, atMoment = false) => {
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
        ...placeAtPlayhead(len, at),
        fileId,
        label: file.name.replace(/\.[^.]+$/, ''),
        kind: isImage ? 'image' : 'video',
        ...newStyle,
      };
      await commit(item, { atMoment });
    } catch {
      setError('Could not save that file. Browser storage may be full.');
    } finally {
      setAdding(null);
    }
  };

  const addFromLibrary = async (it: LibraryItem, at?: number, want = DEFAULT_LEN, atMoment = false) => {
    const len = it.kind === 'video' && it.duration ? Math.min(want, it.duration) : want;
    const item: ClipBroll = {
      id: `broll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ...placeAtPlayhead(len, at),
      fileId: it.fileId,
      label: it.name.replace(/\.[^.]+$/, ''),
      kind: it.kind === 'image' ? 'image' : 'video',
      ...newStyle,
    };
    await commit(item, { atMoment });
  };

  const addPhoto = async (file: File, meta: { origin?: string; keep: boolean }, at?: number, len = DEFAULT_LEN, atMoment = false) => {
    if (meta.keep) {
      const { addToLibrary } = await import('@/services/brollLibrary');
      const [it] = await addToLibrary([file], { source: 'search', origin: meta.origin });
      if (it) await addFromLibrary(it, at, len, atMoment);
      return;
    }
    await uploadOwn(file, at, len, atMoment);
  };
  const sourcesSummary = useBrollSourcesSummary();
  // People, companies and places named in this clip, for a one-tap photo.
  const [names, setNames] = useState<import('@/lib/namedEntities').SpokenName[]>([]);
  const [namedBusy, setNamedBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([import('@/services/wordTimeline'), import('@/lib/namedEntities')]).then(async ([wt, ne]) => {
      const tl = await wt.loadProjectWords(project).catch(() => null);
      if (live) setNames(tl?.words.length ? ne.spokenNames(tl.words, clip.start_time, clip.end_time) : []);
    });
    return () => { live = false; };
  }, [project, clip.start_time, clip.end_time]);
  // One list: the AI's moments and the names said in the clip, each once, in time order.
  const suggestions = (() => {
    const out: Array<{ at: number; query: string; kind: 'name' | 'idea'; duration?: number }> = [];
    const seen = new Set<string>();
    const add = (sg: (typeof out)[number]) => { const k = sg.query.trim().toLowerCase(); if (!k || seen.has(k)) return; seen.add(k); out.push(sg); };
    const looksLikeName = (q: string) => q.trim().split(/\s+/).every((w) => /^\p{Lu}/u.test(w));
    for (const n of names) add({ at: n.t0, query: n.name, kind: 'name' });
    for (const c of cues) add({ at: c.at, query: c.query, kind: looksLikeName(c.query) ? 'name' : 'idea', duration: c.duration });
    return out.sort((x, y) => x.at - y.at);
  })();
  const addNamed = async (n: { name: string; t0: number }) => {
    setNamedBusy(n.name); setError(null);
    try {
      const [{ namedPhoto, searchImages, downloadImage }, { enabledBrollSources }] = await Promise.all([import('@/services/imageSearch'), import('@/lib/brollSources')]);
      let file: File | null = null;
      // Photo sources in your order (Sources); stock video has no real people.
      for (const src of enabledBrollSources()) {
        if (file) break;
        if (src === 'wikipedia') {
          const hit = await namedPhoto(n.name).catch(() => null);
          if (hit) file = await downloadImage(hit).catch(() => null);
        } else if (src === 'commons' || src === 'openverse') {
          for (const cand of (await searchImages(n.name, undefined, [src]).catch(() => [])).slice(0, 4)) { try { file = await downloadImage(cand); break; } catch { /* next */ } }
        }
      }
      if (!file) { setError(`No photo found for “${n.name}” in your sources. Try Search Google above.`); return; }
      const named = new File([file], `${n.name}.${file.name.split('.').pop() || 'jpg'}`, { type: file.type });
      await uploadOwn(named, n.t0, 2.5, true);
    } finally { setNamedBusy(null); }
  };
  const [slot, setSlot] = useState<BrollSlot | null>(null);
  const [cursorAt, setCursorAt] = useState(0);
  useEffect(() => { if (openSlot) { setCursorAt(openSlot.at); setSlot(openSlot); onSlotOpened?.(); } }, [openSlot]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A moment already has B-roll when an item covers its start. */
  const filled = (at: number) => brolls.some((b) => b.startSec <= at + 0.3 && b.endSec > at);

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

  const replacingItem = replacing ? brolls.find((b) => b.id === replacing) ?? null : null;

  return (
    <div className="@container space-y-4">
      {replacingItem ? (
        <div className="space-y-2 rounded-xl border border-accent/60 bg-accent/10 p-3.5">
          <p className="text-sm font-semibold text-text">Replacing “{replacingItem.label || 'B-roll'}”</p>
          <p className="text-xs leading-5 text-text-muted">Pick a new picture or video: it takes this one’s place, timing, transition and position.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { setCursorAt(replacingItem.startSec); setSlot({ at: replacingItem.startSec, query: replacingItem.label ?? '', length: replacingItem.endSec - replacingItem.startSec }); }}
              className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black"><Search className="h-3.5 w-3.5" /> Search Google</button>
            <button type="button" onClick={() => void uploadOwn()} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5"><ImagePlus className="h-3.5 w-3.5" /> Upload a file</button>
            <button type="button" onClick={() => setReplacing(null)} className="ml-auto px-2 text-xs text-text-muted hover:text-text">Cancel</button>
          </div>
          <LibraryPicker onPick={(it) => void addFromLibrary(it)} onManage={() => setLibOpen(true)} />
          <p className="text-[11px] text-text-dim">Or use the stock search below.</p>
        </div>
      ) : selected && (
        <BrollItemEditor
          item={selected}
          list={brolls}
          clipStart={clip.start_time}
          clipEnd={clip.end_time}
          onPatch={(patch) => patchItem(selected.id, patch)}
          onRemove={() => remove(selected.id)}
          onReplace={() => setReplacing(selected.id)}
          onDone={() => onSelect(null)}
          onSeek={onSeek}
          outAspect={formatAspect(format)}
        />
      )}
      {(selected || replacingItem) && <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-text-dim">Add more B-roll</p>}

      {/* 1. Search: Google Images (no key) and free stock videos */}
      <div className="space-y-2.5 rounded-xl border border-white/[0.08] p-3.5">
        <div className="flex flex-col gap-2.5 @sm:flex-row @sm:items-center @sm:gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <GoogleG className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-text">Search Google Images</p>
              <p className="mt-0.5 text-[12px] leading-4 text-text-muted">Find a picture for any moment; it goes in at the playhead.</p>
            </div>
          </div>
          <button type="button" onClick={() => { const at = getPlayhead(); setCursorAt(at); setSlot({ at, query: '' }); }}
            className="flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] @sm:w-auto"><Search className="h-3.5 w-3.5" /> Search Google</button>
        </div>
      {slot && (
          <SlotSearch slot={slot} clipStart={clip.start_time} cursorAt={cursorAt} filledAt={filled}
            cues={cues.map((c) => ({ at: c.at, query: c.query, length: c.duration ?? DEFAULT_LEN }))}
            onClose={() => setSlot(null)}
            onAdd={async (file, meta, t) => {
              const wasReplacing = !!replacingRef.current;
              await addPhoto(file, meta, t.at, t.length ?? DEFAULT_LEN, cues.some((c) => Math.abs(c.at - t.at) < 0.05));
              if (wasReplacing) setSlot(null);
            }} />
        )}
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs text-text-muted hover:text-text [&::-webkit-details-marker]:hidden">
            <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /> Stock videos (Pexels, Pixabay)
          </summary>
          <div className="pt-2">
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
            <p className="mb-1.5 mt-2.5 text-[13px] text-text-dim">Tap a clip to add it at the playhead.</p>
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
          </div>
        </details>
      </div>

      {/* 2. Your own */}
      {/* Your own footage first: works with no keys at all. */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); void uploadOwn(e.dataTransfer.files?.[0] ?? null); }}
        className={cn('rounded-xl border border-dashed p-3.5 transition-colors', dragOver ? 'border-accent bg-accent/10' : 'border-white/[0.14]')}
      >
        <div className="flex flex-col gap-2.5 @sm:flex-row @sm:items-center @sm:gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-text">Add your own</p>
            <p className="mt-0.5 text-[13px] leading-4 text-text-muted">A video or photo, placed at the playhead. Or drop a file here.</p>
          </div>
          <button
            type="button"
            onClick={() => void uploadOwn()}
            disabled={!!adding}
            className="flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-50 @sm:w-auto"
          >
            {adding === 'upload' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            Choose file
          </button>
        </div>
      </div>

      {/* 3. Autofill */}
      <div className="rounded-xl border border-white/[0.08] p-3.5">
        <div className="flex flex-col gap-2.5 @sm:flex-row @sm:items-center @sm:justify-between @sm:gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text">Autofill B-roll</p>
            <p className="mt-0.5 text-[13px] leading-4 text-text-muted">
              {suggestions.length
                ? `${suggestions.length} ${suggestions.length === 1 ? 'suggestion' : 'suggestions'} for this clip. Generate fills them all.`
                : 'Finds visual moments and names in what’s said'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void runAuto()}
            disabled={!canAuto || autoBusy}
            className="flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05] disabled:opacity-40 @sm:w-auto"
          >
            {autoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
            {autoBusy ? 'Working…' : brolls.length ? 'Redo' : 'Generate'}
          </button>
        </div>
        {suggestions.length > 0 && (
          <ul className="mt-3 space-y-1.5" aria-label="Suggested B-roll" data-testid="broll-suggestions">
            {suggestions.map((sg) => {
              const done = filled(sg.at);
              return (
                <li key={`${sg.kind}-${sg.query}`} className="flex items-center gap-2 rounded-lg bg-black/25 py-1.5 pl-2.5 pr-1.5 ring-1 ring-white/[.07]">
                  <button type="button" onClick={() => onSeek(sg.at)} className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    title={sg.kind === 'name' ? 'Named in the clip: jump to where it’s said' : 'Suggested moment: jump there'}>
                    {done ? <Check className="h-3.5 w-3.5 shrink-0 text-success" />
                      : sg.kind === 'name' ? <UserRound className="h-3.5 w-3.5 shrink-0 text-text-dim" /> : <Lightbulb className="h-3.5 w-3.5 shrink-0 text-text-dim" />}
                    <span className="font-mono text-xs text-text-dim">{fmt(sg.at - clip.start_time)}</span>
                    <span className="truncate text-[13px] text-text">{sg.query}</span>
                  </button>
                  {sg.kind === 'name' ? (
                    <button type="button" disabled={!!namedBusy} onClick={() => void addNamed({ name: sg.query, t0: sg.at })} title="Adds their photo at this moment"
                      className="flex shrink-0 items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-xs text-text hover:bg-white/15 disabled:opacity-50">
                      {namedBusy === sg.query ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Add photo
                    </button>
                  ) : (<>
                    <button type="button" onClick={() => { setCursorAt(getPlayhead()); onSeek(sg.at); setSlot({ at: sg.at, query: sg.query, length: sg.duration ?? DEFAULT_LEN }); }}
                      className="shrink-0 rounded-md bg-white/10 px-2 py-1 text-xs text-text hover:bg-white/15">Photo</button>
                    {hasKey && <button type="button" onClick={() => { onSeek(sg.at); void runSearch(sg.query); }}
                      className="shrink-0 rounded-md bg-white/10 px-2 py-1 text-xs text-text hover:bg-white/15">Video</button>}
                  </>)}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2.5 text-[11px] text-text-dim">
          Uses {sourcesSummary}.{' '}
          <button type="button" onClick={() => useSettingsStore.getState().openSettings('footage')} className="underline underline-offset-2 hover:text-text">Change</button>
        </p>
        {status && <p className="mt-2.5 flex items-start gap-1.5 text-[13px] leading-4 text-success"><Check className="mt-px h-3 w-3 shrink-0" />{status}</p>}
      </div>


      {/* 4. Your library */}
      {!replacingItem && <LibraryPicker onPick={(it) => void addFromLibrary(it)} onManage={() => setLibOpen(true)} onGoogle={() => { const at = getPlayhead(); setCursorAt(at); setSlot({ at, query: '' }); }} />}
      <LibraryManager open={libOpen} onClose={() => setLibOpen(false)} />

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

/**
 * Settings of the selected B-roll piece, shown at the top of the panel:
 * what it is (with Replace / Crop / Remove), when it plays, how it comes in,
 * and where it sits on screen.
 */
function BrollItemEditor({ item, list, clipStart, clipEnd, onPatch, onRemove, onReplace, onDone, onSeek, outAspect = 9 / 16 }: {
  item: ClipBroll; list: ClipBroll[]; clipStart: number; clipEnd: number; outAspect?: number;
  onPatch: (patch: Partial<ClipBroll>) => void; onRemove: () => void; onReplace: () => void; onDone: () => void; onSeek: (sec: number) => void;
}) {
  const place = item.placement ?? null;
  const [cropOpen, setCropOpen] = useState(false);
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null, live = true;
    void import('@/services/opfs').then(async ({ opfsGetBlobUrl }) => {
      try { url = await opfsGetBlobUrl(item.fileId); if (live) setThumb(url); } catch { /* missing file */ }
    });
    return () => { live = false; if (url) URL.revokeObjectURL(url); setThumb(null); };
  }, [item.fileId]);
  const presetId = BROLL_PLACEMENTS.find((p) => JSON.stringify(p.place) === JSON.stringify(place))?.id ?? 'custom';
  const setPlace = (p: BrollPlacement | null) => onPatch({ placement: p });
  const clampBox = (p: BrollPlacement): BrollPlacement => {
    const w = Math.min(1, Math.max(0.15, p.w)), h = Math.min(1, Math.max(0.1, p.h));
    return { w, h, x: Math.min(1 - w, Math.max(0, p.x)), y: Math.min(1 - h, Math.max(0, p.y)) };
  };
  const size = place ? place.w : 1;
  const len = item.endSec - item.startSec;
  // Timing never runs into the next piece in the same row.
  const [lo, hi] = rowBounds(list, item, clipStart, clipEnd);
  const setStart = (rel: number) => {
    const start = Math.max(lo, Math.min(hi - len, clipStart + rel));
    onPatch({ startSec: start, endSec: start + len });
  };
  const setLen = (v: number) => onPatch({ endSec: Math.max(item.startSec + 0.5, Math.min(hi, item.startSec + v)) });
  const row = item.track ?? 0;
  const cardRef = useRef<HTMLDivElement>(null);
  // Picked on the timeline: bring the card into view.
  useEffect(() => { cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [item.id]);

  return (
    <div ref={cardRef} className="scroll-mt-2 space-y-3 rounded-xl border border-white/20 bg-white/[.05] p-3.5" aria-label="Selected B-roll">
      <div className="flex items-start gap-3">
        <span className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-black/40 ring-1 ring-white/10">
          {thumb && (item.kind === 'image'
            ? <img src={thumb} alt="" className="h-full w-full object-cover" />
            : <video src={thumb} muted preload="metadata" className="h-full w-full object-cover" onLoadedMetadata={(e) => { e.currentTarget.currentTime = 0.1; }} />)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-text">{item.label || 'B-roll'}</p>
          <p className="text-xs text-text-dim">{item.kind === 'image' ? 'Photo' : item.kind === 'scene' ? 'Scene' : 'Video'} · row {row + 1} · {fmt(item.startSec - clipStart)}–{fmt(item.endSec - clipStart)}</p>
        </div>
        <button type="button" onClick={onDone} className="shrink-0 rounded-lg px-2.5 py-1 text-xs text-text-muted ring-1 ring-white/15 hover:text-text">Done</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={onReplace} className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black"><RefreshCw className="h-3.5 w-3.5" /> Replace</button>
        {item.kind !== 'scene' && <button type="button" onClick={() => setCropOpen(true)} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5"><CropIcon className="h-3.5 w-3.5" /> {item.cropAuto && item.cropAuto !== 'hand' ? 'Crop: automatic' : item.crop ? 'Change crop' : 'Crop'}</button>}
        <button type="button" onClick={() => onSeek(item.startSec)} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5"><Play className="h-3.5 w-3.5" /> Go to it</button>
        <button type="button" onClick={onRemove} className="ml-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-text-dim hover:bg-error/15 hover:text-error"><Trash2 className="h-3.5 w-3.5" /> Remove</button>
        {cropOpen && (
          <BrollCropModal fileId={item.fileId} kind={item.kind === 'image' ? 'image' : 'video'} crop={item.crop}
            frameAspect={item.placement ? (item.placement.w / item.placement.h) * outAspect : outAspect}
            onApply={(c) => onPatch({ crop: c, cropAuto: 'hand' })} onAuto={() => onPatch({ crop: null, cropAuto: undefined })} onClose={() => setCropOpen(false)} />
        )}
      </div>

      {item.kind === 'scene' && item.scene && <SceneEditor item={item} onPatch={onPatch} outAspect={outAspect} />}
      {item.kind === 'image' && (
        <Drop title="Big word behind the person" open={false}>

          <input aria-label="Big word behind the person" value={item.bigWord ?? ''} placeholder="e.g. ROBBED (empty = off)"
            onChange={(e) => onPatch({ bigWord: e.target.value || undefined })}
            className="w-full rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
          <p className="text-xs text-text-dim">The person is cut out so the word sits behind them. Without face detection the word sits over the photo.</p>
          <ModelNeeded model={FACE_MODEL} />
        </Drop>
      )}

      <Drop title="When" open={true}>

        <div className="grid grid-cols-2 gap-2">
          <Stepper label="Starts at" value={item.startSec - clipStart} step={0.5} min={lo - clipStart} max={hi - len - clipStart} onChange={setStart} />
          <Stepper label="Length" value={len} step={0.5} min={0.5} max={Math.max(0.5, hi - item.startSec)} onChange={setLen} />
        </div>
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <span>Row</span>
          <div role="radiogroup" aria-label="Timeline row" className="flex gap-1">
            {Array.from({ length: MAX_BROLL_TRACKS }, (_, t) => {
              const ok = t === row || fitsInTrack(list, item, t);
              return (
                <button key={t} type="button" role="radio" aria-checked={t === row} disabled={!ok} onClick={() => onPatch({ track: t })}
                  title={ok ? (t > row ? 'Higher rows show on top' : '') : 'Another piece is there at this time'}
                  className={cn('h-7 w-8 rounded-md text-xs', t === row ? 'bg-white font-semibold text-black' : 'bg-white/5 text-text-muted hover:bg-white/10 hover:text-text disabled:opacity-30')}>{t + 1}</button>
              );
            })}
          </div>
          <span className="text-text-dim">Higher rows show on top.</span>
        </div>
      </Drop>

      <Drop title="In animation" open={false}>

        <TransitionTiles dir="in" value={item.transition ?? 'fade'} options={BROLL_TRANSITIONS} onPick={(k) => onPatch({ transition: k })} />
      </Drop>

      <Drop title="Out animation" open={false}>

        <TransitionTiles dir="out" value={resolveOut(item.transition, item.transitionOut)} options={BROLL_TRANSITIONS} onPick={(k) => onPatch({ transitionOut: k })} />
      </Drop>

      <Drop title="Look" open={false}>

        <GradeTiles value={item.grade ?? 'none'} onPick={(g) => onPatch({ grade: g === 'none' ? undefined : g })} />
        <label className="flex items-center justify-between gap-2 pt-1 text-xs text-text-muted">
          <span>Show the whole picture on a soft glow <span className="text-text-dim">(wide photos)</span></span>
          <input type="checkbox" checked={item.fit === 'glow'} onChange={(e) => onPatch({ fit: e.target.checked ? 'glow' : undefined })} className="accent-[var(--color-accent)]" />
        </label>
        <label className="flex items-center justify-between gap-2 text-xs text-text-muted">
          <span>Tracking box and arrow</span>
          <input type="checkbox" checked={!!item.hud} onChange={(e) => onPatch({ hud: e.target.checked || undefined })} className="accent-[var(--color-accent)]" />
        </label>
      </Drop>

      <Drop title="Where on screen" open={false}>

        <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Position">
          {BROLL_PLACEMENTS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={presetId === p.id}
              onClick={() => setPlace(p.place)}
              className={cn('flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs', presetId === p.id ? 'bg-white text-black font-semibold' : 'bg-white/5 text-text-muted hover:bg-white/10 hover:text-text')}>
              <PlaceGlyph place={p.place} />{p.label}
            </button>
          ))}
        </div>
        {place && <>
          <p className="text-xs text-text-dim">Drag the box on the preview to move it; drag its corner to resize. Or:</p>
          <SliderRow label="Size" value={pct(size)} min={15} max={100} onChange={(v) => {
            const k = v / 100 / place.w;
            const cx = place.x + place.w / 2, cy = place.y + place.h / 2;
            const w = place.w * k, h = place.h * k;
            setPlace(clampBox({ w, h, x: cx - w / 2, y: cy - h / 2 }));
          }} />
          <SliderRow label="Left / right" value={pct(place.x + place.w / 2)} min={0} max={100} onChange={(v) => setPlace(clampBox({ ...place, x: v / 100 - place.w / 2 }))} />
          <SliderRow label="Up / down" value={pct(place.y + place.h / 2)} min={0} max={100} onChange={(v) => setPlace(clampBox({ ...place, y: v / 100 - place.h / 2 }))} />
        </>}
      </Drop>
    </div>
  );
}

/** A titled dropdown inside the B-roll settings. */
function Drop({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group border-t border-white/[0.07] pt-2">
      <summary className="flex cursor-pointer list-none items-center justify-between py-1 text-xs font-semibold text-text-muted hover:text-text [&::-webkit-details-marker]:hidden">
        {title}<ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-1.5 pb-1 pt-1.5">{children}</div>
    </details>
  );
}

/** A number with − / + buttons (seconds). */
function Stepper({ label, value, step, min, max, onChange }: { label: string; value: number; step: number; min: number; max: number; onChange: (v: number) => void }) {
  const set = (v: number) => onChange(Math.round(Math.min(max, Math.max(min, v)) * 10) / 10);
  return (
    <label className="block text-[11px] text-text-dim">{label}
      <span className="mt-1 flex items-center overflow-hidden rounded-lg bg-black/25 ring-1 ring-white/10">
        <button type="button" onClick={() => set(value - step)} aria-label={`${label} less`} className="px-2 py-1.5 text-text-muted hover:bg-white/10 hover:text-text">−</button>
        <input type="number" step={step} value={Math.round(value * 10) / 10} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set(v); }}
          aria-label={label} className="min-w-0 flex-1 bg-transparent text-center text-xs tabular-nums text-text outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
        <span className="pr-1 text-[11px] text-text-dim">s</span>
        <button type="button" onClick={() => set(value + step)} aria-label={`${label} more`} className="px-2 py-1.5 text-text-muted hover:bg-white/10 hover:text-text">+</button>
      </span>
    </label>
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

/** Edit a generated scene: the post's text and highlighted phrases, or the map's country and pins. */
function SceneEditor({ item, onPatch, outAspect }: { item: ClipBroll; onPatch: (p: Partial<ClipBroll>) => void; outAspect: number }) {
  const scene = item.scene!;
  const field = 'w-full rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent';
  const [country, setCountry] = useState(scene.type === 'map' ? scene.title : '');
  const [pins, setPins] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (scene.type === 'post') {
    const set = (p: Partial<typeof scene>) => onPatch({ scene: { ...scene, ...p } });
    const hl = scene.highlights ?? [];
    return (
      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <p className="text-xs font-semibold text-text-muted">Post</p>
        <div className="grid grid-cols-2 gap-2">
          <input aria-label="Name" value={scene.name} onChange={(e) => set({ name: e.target.value })} className={field} />
          <input aria-label="Handle" value={scene.handle} onChange={(e) => set({ handle: e.target.value.replace(/^@/, '') })} className={field} />
          <input aria-label="Date" value={scene.date ?? ''} placeholder="Date (optional)" onChange={(e) => set({ date: e.target.value })} className={field} />
          <label className="flex items-center gap-2 text-xs text-text-muted"><input type="checkbox" checked={!!scene.verified} onChange={(e) => set({ verified: e.target.checked })} /> Verified</label>
        </div>
        <textarea aria-label="Post text" value={scene.text} rows={4} onChange={(e) => set({ text: e.target.value })} className={field} />
        <p className="text-xs font-semibold text-text-muted">Highlight (in order, as they're said)</p>
        {hl.map((h, i) => (
          <div key={i} className="flex gap-2">
            <input aria-label="Phrase to highlight" value={h.phrase} placeholder="exact words from the post" onChange={(e) => set({ highlights: hl.map((x, j) => (j === i ? { ...x, phrase: e.target.value } : x)) })} className={field} />
            <button type="button" onClick={() => set({ highlights: hl.filter((_, j) => j !== i) })} className="rounded-lg px-2 text-xs text-text-dim ring-1 ring-white/10 hover:text-error">×</button>
          </div>
        ))}
        <button type="button" onClick={() => set({ highlights: [...hl, { phrase: '' }] })} className="rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5">+ Highlight a phrase</button>
      </div>
    );
  }
  const rebuild = async () => {
    setBusy(true); setErr(null);
    try {
      const parsed = pins.split('\n').map((l) => l.split(',').map((x) => x.trim())).filter((p) => p.length === 3 && p[0])
        .map(([name, lat, lon]) => ({ name, lat: Number(lat), lon: Number(lon) })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      const { buildMapScene } = await import('@/lib/mapScene');
      const next = await buildMapScene(country, parsed, outAspect);
      if (!next) { setErr('No country by that name. Try its English name, e.g. "Iran".'); return; }
      onPatch({ scene: next, label: `Map: ${next.title}` });
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 border-t border-white/[0.07] pt-3">
      <p className="text-xs font-semibold text-text-muted">Map</p>
      <input aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Country, e.g. Iran" className={field} />
      <textarea aria-label="Pins" value={pins} rows={2} onChange={(e) => setPins(e.target.value)} placeholder={'Pins, one per line: Name, latitude, longitude\nNatanz, 33.72, 51.73'} className={field} />
      <button type="button" disabled={busy} onClick={() => void rebuild()} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">{busy ? 'Drawing…' : 'Update map'}</button>
      {err && <p role="alert" className="text-xs text-error">{err}</p>}
    </div>
  );
}

/** "your library, photos of names, stock videos, then free photos". */
function useBrollSourcesSummary(): string {
  return brollSourcesSummary(useBrollSources((s) => s.prefs));
}
