/**
 * Edit the clip by editing its words, the Descript way:
 *
 *  - Click a word to jump there; drag (or shift-click) to select words.
 *  - Delete / Backspace cuts the selection from the export; again restores it.
 *    Cut words stay visible struck through (or hide them), and Ctrl+Z undoes.
 *  - Selection bar: cut or restore, play just that part, start or end the clip
 *    there, add B-roll there, fix the text, copy.
 *  - Double-click a word to correct a misheard word (the audio is untouched;
 *    captions update). Find and replace fixes a name everywhere.
 *  - One-click cleanup: filler sounds ("um", "uh"), optional filler words
 *    ("like", "you know"), stumbles ("the the"), long pauses, and retakes.
 *  - Speaker A/B per sentence; long pauses are shown between words.
 *
 * Built to stay smooth on slow laptops: the word list renders only when the
 * words, cuts or selection change. The playing word is highlighted by
 * toggling one class on the page, not by re-rendering.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Playhead } from '@/lib/playhead';
import {
  Loader2, FileQuestion, Search, Scissors, RotateCcw, X, Play, Copy, Wand2, ChevronDown, Clapperboard, ArrowRightToLine, ArrowLeftToLine, PencilLine, Undo2, Eye, EyeOff, Check, Type,
} from 'lucide-react';
import type { ClipData } from '@/types';
import type { WhisperWord } from '@/services/whisperService';
import { cn } from '@/lib/cn';
import { speakerAt } from '@viral-clipper/shared/rendering/captionExtras';
import { findRetakes } from '@/lib/retakes';
import { addCuts, findFillers, findGaps, findRepeats, isCut, removeCuts, wordsRange, type Finding, type Range } from '@/lib/transcriptEdit';

interface Props {
  clip: ClipData;
  words: WhisperWord[] | null;
  loading: boolean;
  /** Timings were derived from subtitles, not real word timestamps. */
  approximate?: boolean;
  playhead: Playhead;
  onCutsChange: (cuts: Range[]) => void | Promise<void>;
  onSeek: (sec: number) => void;
  onSpeakersChange?: (turns: Array<{ t: number; speaker: number }> | undefined) => void | Promise<void>;
  /** Play from start to end, then stop. */
  onPlayRange?: (start: number, end: number) => void;
  /** Fix transcript text: one word (t0 given) or everywhere. */
  onCorrect?: (fix: { from: string; to: string; t0?: number }) => Promise<void>;
  onAddBroll?: (at: number, query: string, length: number) => void;
  onSetBounds?: (b: { start?: number; end?: number }) => void;
  /** Put the selected words on screen as text for as long as they're said. */
  onAddText?: (text: string, start: number, end: number) => void;
  /** Everything the export removes (automatic silence and filler cuts plus your own). Shown struck through. */
  autoCuts?: Range[];
}

const SENTENCE_GAP = 0.7;
const fmt = (sec: number) => { const c = Math.max(0, sec); return `${Math.floor(c / 60)}:${Math.floor(c % 60).toString().padStart(2, '0')}`; };

export const TranscriptEditor = memo(function TranscriptEditor(props: Props) {
  const { clip, words, loading, approximate, playhead, onCutsChange, onSeek, onSpeakersChange, onPlayRange, onCorrect, onAddBroll, onSetBounds, onAddText } = props;
  const cuts = useMemo(() => clip.edits?.cutRanges ?? [], [clip.edits?.cutRanges]);
  const autoKey = JSON.stringify(props.autoCuts ?? []);
  const autoCuts = useMemo(() => props.autoCuts ?? [], [autoKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const bounds = useMemo(() => ({ start: clip.start_time, end: clip.end_time }), [clip.start_time, clip.end_time]);

  // Words of this clip, in order.
  const flat = useMemo(() => (words ?? []).filter((w) => w.t1 > clip.start_time && w.t0 < clip.end_time).sort((a, b) => a.t0 - b.t0), [words, clip.start_time, clip.end_time]);
  const sentenceStarts = useMemo(() => {
    const out: number[] = [];
    flat.forEach((w, i) => { const prev = flat[i - 1]; if (!prev || /[.!?]$/.test(prev.text.trim()) || w.t0 - prev.t1 > SENTENCE_GAP) out.push(i); });
    return out;
  }, [flat]);
  const sentences = useMemo(() => sentenceStarts.map((s, k) => flat.slice(s, sentenceStarts[k + 1] ?? flat.length)), [flat, sentenceStarts]);

  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const [showCut, setShowCut] = useState(true);
  const [panel, setPanel] = useState<null | 'fillers' | 'repeats' | 'pauses' | 'retakes' | 'replace'>(null);
  const [query, setQuery] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [showSpeakers, setShowSpeakers] = useState(() => !!clip.edits?.speakerTurns?.length);
  const lastUserScroll = useRef(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const undo = useRef<Range[][]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const fillers = useMemo(() => findFillers(flat).filter((f) => !f.indexes.every((i) => isCut(flat[i], cuts))), [flat, cuts]);
  const repeats = useMemo(() => findRepeats(flat).filter((f) => !isCut(flat[f.indexes[0]], cuts)), [flat, cuts]);
  const gaps = useMemo(() => findGaps(flat).filter((g) => !cuts.some((r) => r.start <= g.start + 0.01 && r.end >= g.end - 0.01)), [flat, cuts]);
  const retakes = useMemo(() => findRetakes(sentences).filter((r) => !sentences[r.index].every((w) => isCut(w, cuts))), [sentences, cuts]);

  const save = useCallback(async (next: Range[], label?: string) => {
    undo.current.push(cuts);
    if (undo.current.length > 50) undo.current.shift();
    setBusy(true); setNote(null);
    try { await onCutsChange(next); if (label) setNote({ text: label }); }
    catch { setNote({ text: 'Couldn’t save that edit. Try again.', error: true }); }
    finally { setBusy(false); }
  }, [cuts, onCutsChange]);

  const undoLast = useCallback(() => {
    const prev = undo.current.pop();
    if (!prev) return;
    void onCutsChange(prev);
    setNote({ text: 'Undone.' });
  }, [onCutsChange]);

  const rangeOf = useCallback((a: number, b: number) => wordsRange(flat, a, b, bounds), [flat, bounds]);
  const selRange = sel ? rangeOf(sel.a, sel.b) : null;
  const selIdx = sel ? [Math.min(sel.a, sel.b), Math.max(sel.a, sel.b)] as const : null;
  const selAllCut = !!selIdx && flat.slice(selIdx[0], selIdx[1] + 1).every((w) => isCut(w, cuts));

  const cutSelection = useCallback(() => {
    if (!selIdx || !selRange) return;
    void save(selAllCut ? removeCuts(cuts, [selRange]) : addCuts(cuts, [selRange]), selAllCut ? 'Restored.' : 'Cut. Ctrl+Z to undo.');
  }, [selIdx, selRange, selAllCut, cuts, save]);

  const removeFindings = (list: Finding[]) => {
    if (!list.length) return;
    void save(addCuts(cuts, list.map((f) => rangeOf(f.indexes[0], f.indexes[f.indexes.length - 1]))), `Removed ${list.length}. Ctrl+Z to undo.`);
  };

  // ── Selection by pointer: press on a word, drag across, release. ──────
  const dragging = useRef<{ anchor: number; moved: boolean } | null>(null);
  const indexAt = (el: EventTarget | null): number | null => {
    const span = (el as HTMLElement | null)?.closest?.('[data-i]') as HTMLElement | null;
    return span ? Number(span.dataset.i) : null;
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const i = indexAt(e.target);
    if (i == null) return;
    e.preventDefault();
    containerRef.current?.focus({ preventScroll: true });
    if (e.shiftKey && sel) { setSel({ a: sel.a, b: i }); return; }
    dragging.current = { anchor: i, moved: false };
    setSel({ a: i, b: i });
  };
  useEffect(() => {
    // Track the word under the pointer from the page (works with touch and
    // when the pointer leaves the text, unlike hover events).
    const move = (e: PointerEvent) => {
      const d = dragging.current;
      if (!d) return;
      const i = indexAt(document.elementFromPoint(e.clientX, e.clientY));
      if (i == null) return;
      if (i !== d.anchor) d.moved = true;
      setSel((cur) => (cur && cur.a === d.anchor && cur.b === i ? cur : { a: d.anchor, b: i }));
    };
    const up = () => {
      const d = dragging.current;
      dragging.current = null;
      if (d && !d.moved) onSeek(flat[d.anchor].t0);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [flat, onSeek]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); undoLast(); return; }
    if (editing != null) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); e.stopPropagation(); cutSelection(); return; }
    if (e.key === 'Escape') { setSel(null); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selIdx) { void navigator.clipboard.writeText(flat.slice(selIdx[0], selIdx[1] + 1).map((w) => w.text.trim()).join(' ')); }
  };

  // ── The playing word: one class toggled on the page, no re-render. ────
  const followRef = useRef(true);
  followRef.current = !query;
  useEffect(() => {
    let lastEl: HTMLElement | null = null;
    const starts = flat.map((w) => w.t0);
    const paint = () => {
      const t = playhead.get();
      let lo = 0, hi = starts.length - 1, at = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (starts[m] <= t) { at = m; lo = m + 1; } else hi = m - 1; }
      if (at >= 0 && t > flat[at].t1 + 0.3) at = -1;
      const el = at >= 0 ? containerRef.current?.querySelector<HTMLElement>(`[data-i="${at}"]`) ?? null : null;
      if (el === lastEl) return;
      lastEl?.classList.remove('tw-active');
      el?.classList.add('tw-active');
      lastEl = el;
      const box = containerRef.current;
      if (el && box && followRef.current && !dragging.current && Date.now() - lastUserScroll.current > 4000) {
        const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
        if (r.top < b.top + 12 || r.bottom > b.bottom - 12) box.scrollTo({ top: box.scrollTop + r.top - b.top - b.height / 3, behavior: 'smooth' });
      }
    };
    paint();
    return playhead.subscribe(paint);
  }, [playhead, flat]);

  const search = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!search) return null;
    const terms = search.split(/\s+/);
    const set = new Set<number>();
    for (let i = 0; i < flat.length; i++) {
      if (terms.every((term, k) => flat[i + k]?.text.toLocaleLowerCase().includes(term))) terms.forEach((_, k) => set.add(i + k));
    }
    return set;
  }, [flat, search]);

  const toggleSpeaker = (si: number) => {
    if (!onSpeakersChange) return;
    const turns = clip.edits?.speakerTurns ?? [];
    const start = sentences[si][0].t0;
    const next = sentences[si + 1]?.[0].t0;
    const current = speakerAt(turns, start + 0.01);
    const after = next != null ? speakerAt(turns, next + 0.01) : null;
    let out = turns.filter((x) => Math.abs(x.t - start) > 0.01 && (next == null || Math.abs(x.t - next) > 0.01));
    out.push({ t: start, speaker: current ? 0 : 1 });
    if (next != null && after != null) out.push({ t: next, speaker: after });
    out = out.sort((a, b) => a.t - b.t).filter((x, i, arr) => speakerAt(arr.slice(0, i), x.t) !== x.speaker || (i === 0 && x.speaker !== 0));
    void onSpeakersChange(out.length ? out : undefined);
  };

  const correct = async (fix: { from: string; to: string; t0?: number }) => {
    if (!onCorrect || !fix.to.trim() || fix.to.trim() === fix.from.trim()) { setEditing(null); return; }
    setBusy(true);
    try { await onCorrect(fix); setNote({ text: fix.t0 == null ? `Replaced “${fix.from}” with “${fix.to}” everywhere.` : 'Fixed. Captions use the new text; the audio is unchanged.' }); }
    catch { setNote({ text: 'Couldn’t save the fix.', error: true }); }
    finally { setBusy(false); setEditing(null); }
  };

  if (loading) {
    return <div className="flex h-full min-h-48 items-center justify-center gap-2 text-text-muted"><Loader2 className="h-4 w-4 animate-spin" /><span className="text-xs">Loading transcript…</span></div>;
  }
  if (!flat.length) {
    return (
      <div className="flex h-full min-h-48 flex-col items-center justify-center px-6 text-center text-text-muted">
        <FileQuestion className="mb-3 h-8 w-8 text-text-dim" strokeWidth={1.5} />
        <p className="text-sm text-text">{words?.length ? 'No words in this clip’s time range' : 'No transcript yet'}</p>
        <p className="mt-1 text-xs text-text-dim">Make a transcript in Import to edit this clip by its words.</p>
      </div>
    );
  }

  const removedSec = cuts.reduce((s, r) => s + Math.max(0, Math.min(r.end, clip.end_time) - Math.max(r.start, clip.start_time)), 0);
  const sure = fillers.filter((f) => f.sure);
  const maybe = fillers.filter((f) => !f.sure);
  const found = sure.length + maybe.length + repeats.length + gaps.length + retakes.length;
  const open = (id: NonNullable<typeof panel>) => { setPanel(id); setMenu(false); };
  const Row = ({ label, help, n, onClick }: { label: string; help: string; n?: number; onClick: () => void }) => (
    <li>
      <button type="button" onClick={onClick} disabled={n === 0}
        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-white/5 disabled:opacity-40">
        <span className="min-w-0 flex-1"><span className="block text-[13px] text-text">{label}</span><span className="block text-[11px] text-text-dim">{help}</span></span>
        {n != null && <span className={cn('rounded-full px-2 text-xs tabular-nums', n ? 'bg-accent/20 text-accent' : 'text-text-dim')}>{n}</span>}
      </button>
    </li>
  );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="relative shrink-0 space-y-2 border-b border-white/8 px-3 py-2.5">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-text-dim" />
            <input type="search" aria-label="Find in transcript" placeholder="Find words…" value={query} onChange={(e) => setQuery(e.target.value)}
              className="w-full min-w-0 rounded-lg border border-white/10 bg-white/5 py-2 pl-8 pr-8 text-xs text-text focus:border-white/30 focus:outline-none [&::-webkit-search-cancel-button]:hidden" />
            {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1 top-1 p-1.5 text-text-muted hover:text-text"><X className="h-3.5 w-3.5" /></button>}
          </div>
          <button type="button" aria-expanded={menu} onClick={() => { setMenu((v) => !v); setPanel(null); }}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-medium text-text hover:bg-white/15">
            <Wand2 className="h-3.5 w-3.5" /> Clean up {found > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold text-black">{found}</span>}
          </button>
        </div>
        {menu && (
          <ul className="absolute inset-x-3 top-[52px] z-20 space-y-0.5 rounded-xl bg-panel p-1.5 shadow-2xl ring-1 ring-white/15" aria-label="Clean up">
            <Row label="Remove “um” and “uh”" help="Cuts every filler sound at once" n={sure.length} onClick={() => { removeFindings(sure); setMenu(false); }} />
            <Row label="Filler words" help="“like”, “you know”… you pick which" n={maybe.length} onClick={() => open('fillers')} />
            <Row label="Stumbles" help="Words said twice in a row (“the the”)" n={repeats.length} onClick={() => open('repeats')} />
            <Row label="Long pauses" help="Silences over 0.8 s, shortened to a beat" n={gaps.length} onClick={() => open('pauses')} />
            <Row label="Retakes" help="A sentence said again right after" n={retakes.length} onClick={() => open('retakes')} />
            {onCorrect && <Row label="Fix a word everywhere" help="When the transcript misheard a name" onClick={() => open('replace')} />}
            {onSpeakersChange && <Row label={showSpeakers ? 'Hide speakers' : 'Mark who is talking'} help="A / B per sentence, for two-colour captions" onClick={() => { setShowSpeakers((v) => !v); setMenu(false); }} />}
          </ul>
        )}
        {panel && (
          <div className="relative">
            <button type="button" aria-label="Close" onClick={() => setPanel(null)} className="absolute right-1.5 top-1.5 z-10 rounded p-1 text-text-dim hover:text-text"><X className="h-3.5 w-3.5" /></button>
            {panel === 'fillers' && (
              <Review title="Tap a word to hear it, the scissors to cut it. These are sometimes real words, so check first."
                items={maybe} words={flat} onSeek={onSeek}
                actions={<button type="button" disabled={busy || !maybe.length} onClick={() => removeFindings(maybe)} className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-black disabled:opacity-40">Cut all {maybe.length}</button>}
                onRemoveOne={(f) => removeFindings([f])} />
            )}
            {panel === 'repeats' && (
              <Review title="The same word twice in a row. The first one is cut." items={repeats} words={flat} onSeek={onSeek}
                actions={<button type="button" disabled={busy} onClick={() => removeFindings(repeats)} className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-black">Fix all {repeats.length}</button>}
                onRemoveOne={(f) => removeFindings([f])} />
            )}
            {panel === 'pauses' && (
              <div className="space-y-1.5 rounded-lg bg-black/25 p-2.5 pr-8 text-xs text-text-muted ring-1 ring-white/10">
                <p>{gaps.length} pauses, {gaps.reduce((s, g) => s + g.length, 0).toFixed(1)} s in total. Each keeps a quarter second so speech still breathes. You can also click a ⋯ mark in the text.</p>
                <button type="button" disabled={busy} onClick={() => void save(addCuts(cuts, gaps), `Shortened ${gaps.length} pauses.`)} className="rounded-md bg-white px-2.5 py-1 font-semibold text-black">Shorten all</button>
              </div>
            )}
            {panel === 'retakes' && (
              <div className="space-y-1.5 rounded-lg bg-black/25 p-2.5 pr-8 text-xs text-text-muted ring-1 ring-white/10">
                <p>Said again right after: usually cut the first take.</p>
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {retakes.map((r) => (
                    <li key={r.index} className="flex items-center gap-2">
                      <button type="button" onClick={() => onSeek(sentences[r.index][0].t0)} className="min-w-0 flex-1 truncate text-left text-text hover:underline">“{sentences[r.index].map((w) => w.text.trim()).join(' ')}”</button>
                      <button type="button" disabled={busy} onClick={() => { const st = sentenceStarts[r.index]; void save(addCuts(cuts, [rangeOf(st, st + sentences[r.index].length - 1)]), 'Cut the first take.'); }} className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-text hover:bg-white/15">Cut</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {panel === 'replace' && onCorrect && (
              <form onSubmit={(e) => { e.preventDefault(); void correct({ from: query.trim(), to: replaceWith }); }} className="space-y-1.5 rounded-lg bg-black/25 p-2.5 pr-8 text-xs text-text-muted ring-1 ring-white/10">
                <p>Type the wrong word in Find above, and the right one here. Fixes captions in every clip; the audio is unchanged.</p>
                <div className="flex gap-1.5">
                  <input value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} placeholder="Right word" aria-label="Replace with"
                    className="min-w-0 flex-1 rounded-md bg-white/5 px-2 py-1.5 text-xs text-text outline-none ring-1 ring-white/10 focus:ring-white/30" />
                  <button type="submit" disabled={busy || !query.trim() || !replaceWith.trim()} className="rounded-md bg-white px-2.5 font-semibold text-black disabled:opacity-40">Replace{matches ? ` ${matches.size}` : ''}</button>
                </div>
              </form>
            )}
          </div>
        )}
        {(removedSec > 0.05 || undo.current.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
            {removedSec > 0.05 && <span className="tabular text-text">{removedSec.toFixed(1)} s cut</span>}
            <button type="button" onClick={undoLast} disabled={!undo.current.length || busy} className="flex items-center gap-1 hover:text-text disabled:opacity-40"><Undo2 className="h-3 w-3" /> Undo</button>
            {cuts.length > 0 && <button type="button" disabled={busy} onClick={() => void save([], 'Everything restored.')} className="flex items-center gap-1 hover:text-text disabled:opacity-40"><RotateCcw className="h-3 w-3" /> Restore all</button>}
            {(cuts.length > 0 || autoCuts.length > 0) && <button type="button" onClick={() => setShowCut((v) => !v)} className="flex items-center gap-1 hover:text-text">{showCut ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />} {showCut ? 'Hide cut words' : 'Show cut words'}</button>}
          </div>
        )}
        {note && <p role="status" className={cn('text-xs', note.error ? 'text-error' : 'text-text-muted')}>{busy ? <Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> : null}{note.text}</p>}
        {approximate && <p className="text-xs text-text-dim">Word timing is estimated from your subtitles. Make a transcript in Import for word-perfect cuts.</p>}
      </div>

      {/* Always here (never pushes the words while you drag); tips when nothing is selected. */}
      {!(sel && selIdx && selRange) ? (
        <p className="flex h-[38px] shrink-0 items-center overflow-hidden border-b border-white/8 px-3 text-[11px] leading-4 text-text-dim">Click a word to play from there · drag across words, then press Delete to cut them</p>
      ) : (
        <div role="toolbar" aria-label="Selected words" className="flex h-[38px] shrink-0 items-center gap-1 overflow-x-auto whitespace-nowrap border-b border-white/8 bg-white/[.04] px-2 [scrollbar-width:thin]">
          <span className="px-1 font-mono text-[11px] text-text-dim">{selIdx[1] - selIdx[0] + 1} word{selIdx[1] > selIdx[0] ? 's' : ''} · {(selRange.start - clip.start_time).toFixed(1)}–{(selRange.end - clip.start_time).toFixed(1)} s</span>
          <Bar onClick={cutSelection} icon={selAllCut ? RotateCcw : Scissors} label={selAllCut ? 'Restore' : 'Cut'} hint="Delete" primary />
          {onPlayRange && <Bar onClick={() => onPlayRange(selRange.start, selRange.end)} icon={Play} label="Play" />}
          {onAddBroll && <Bar onClick={() => onAddBroll(selRange.start, flat.slice(selIdx[0], selIdx[1] + 1).map((w) => w.text.replace(/[^\p{L}\p{N}' ]/gu, '')).join(' ').slice(0, 40), Math.max(1.5, Math.min(6, selRange.end - selRange.start)))} icon={Clapperboard} label="B-roll here" />}
          {onAddText && <Bar onClick={() => { onAddText(flat.slice(selIdx[0], selIdx[1] + 1).map((w) => w.text.trim()).join(' '), selRange.start, selRange.end); setSel(null); }} icon={Type} label="Add as text" />}
          <MoreMenu items={[
            ...(onSetBounds ? [
              { label: 'Clip starts here', icon: ArrowRightToLine, run: () => { onSetBounds({ start: selRange.start }); setSel(null); } },
              { label: 'Clip ends here', icon: ArrowLeftToLine, run: () => { onSetBounds({ end: selRange.end }); setSel(null); } },
            ] : []),
            ...(onCorrect && selIdx[0] === selIdx[1] ? [{ label: 'Fix this word', icon: PencilLine, run: () => setEditing(selIdx[0]) }] : []),
            { label: 'Copy text', icon: Copy, run: () => void navigator.clipboard.writeText(flat.slice(selIdx[0], selIdx[1] + 1).map((w) => w.text.trim()).join(' ')) },
          ]} />
          <button type="button" aria-label="Clear selection" onClick={() => setSel(null)} className="ml-auto rounded p-1 text-text-dim hover:text-text"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      <div ref={containerRef} tabIndex={0} role="textbox" aria-multiline="true" aria-readonly="true" aria-label="Transcript. Click a word to jump, drag to select, Delete to cut."
        onKeyDown={onKeyDown} onPointerDown={onPointerDown}
        onWheel={() => { lastUserScroll.current = Date.now(); }} onTouchMove={() => { lastUserScroll.current = Date.now(); }}
        onDoubleClick={(e) => { const i = indexAt(e.target); if (i != null && onCorrect) setEditing(i); }}
        className="min-h-0 flex-1 select-none overflow-y-auto overscroll-contain px-3 py-3 text-sm leading-7 outline-none focus-visible:ring-1 focus-visible:ring-white/20">
        <WordsView flat={flat} sentenceStarts={sentenceStarts} cuts={cuts} autoCuts={autoCuts} sel={selIdx} matches={matches} showCut={showCut} gaps={gaps}
          clipStart={clip.start_time} turns={onSpeakersChange && showSpeakers ? (clip.edits?.speakerTurns ?? []) : null} onToggleSpeaker={toggleSpeaker}
          onCutGap={(g) => void save(addCuts(cuts, [g]), 'Pause shortened. Ctrl+Z to undo.')} />
        {editing != null && (
          <FixWord word={flat[editing]} onDone={(to) => void correct({ from: flat[editing].text.trim().replace(/[^\p{L}\p{N}' -]/gu, ''), to, t0: flat[editing].t0 })} onCancel={() => setEditing(null)} />
        )}
      </div>
      <style>{`.tw-active{color:#fff;text-decoration:underline 3px #FFD43B;text-underline-offset:5px}`}</style>
    </div>
  );
});

function MoreMenu({ items }: { items: Array<{ label: string; icon: React.ElementType; run: () => void }> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  return (
    <>
      <button ref={ref} type="button" aria-expanded={open} onClick={() => { const r = ref.current!.getBoundingClientRect(); setPos({ x: Math.min(r.left, innerWidth - 190), y: r.bottom + 4 }); setOpen((v) => !v); }}
        className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-text hover:bg-white/10">More <ChevronDown className="h-3 w-3" /></button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onPointerDown={() => setOpen(false)} />
          <ul className="fixed z-50 w-[180px] rounded-lg bg-panel p-1 shadow-2xl ring-1 ring-white/15" style={{ left: pos.x, top: pos.y }}>
            {items.map(({ label, icon: Icon, run }) => (
              <li key={label}><button type="button" onClick={() => { setOpen(false); run(); }} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-text hover:bg-white/10"><Icon className="h-3.5 w-3.5" /> {label}</button></li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Bar({ onClick, icon: Icon, label, hint, primary }: { onClick: () => void; icon: React.ElementType; label: string; hint?: string; primary?: boolean }) {
  return (
    <button type="button" onClick={onClick} title={hint ? `${label} (${hint})` : label}
      className={cn('flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs', primary ? 'bg-white font-semibold text-black' : 'text-text hover:bg-white/10')}>
      <Icon className="h-3.5 w-3.5" /> {label}
    </button>
  );
}

function Review({ title, items, words, onSeek, actions, onRemoveOne }: { title: string; items: Finding[]; words: WhisperWord[]; onSeek: (t: number) => void; actions: React.ReactNode; onRemoveOne: (f: Finding) => void }) {
  return (
    <div className="space-y-1.5 rounded-lg bg-black/25 p-2.5 text-xs text-text-muted ring-1 ring-white/10">
      <p>{title}</p>
      <div className="flex flex-wrap gap-1.5">{actions}</div>
      <ul className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
        {items.map((f) => (
          <li key={f.indexes[0]} className={cn('flex items-center rounded-full ring-1', f.sure ? 'ring-white/15' : 'ring-white/[.07]')}>
            <button type="button" onClick={() => onSeek(words[f.indexes[0]].t0)} className="px-2 py-0.5 text-text hover:underline">{f.label}</button>
            <button type="button" aria-label={`Cut ${f.label}`} onClick={() => onRemoveOne(f)} className="rounded-full px-1.5 py-0.5 text-text-dim hover:text-error"><Scissors className="h-3 w-3" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FixWord({ word, onDone, onCancel }: { word: WhisperWord; onDone: (to: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(word.text.trim());
  return (
    <div className="sticky bottom-0 mt-3 flex items-center gap-1.5 rounded-lg bg-panel p-2 ring-1 ring-white/20" onPointerDown={(e) => e.stopPropagation()}>
      <span className="shrink-0 text-xs text-text-muted">Fix “{word.text.trim()}”:</span>
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} aria-label="Correct word"
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') onDone(v); if (e.key === 'Escape') onCancel(); }}
        className="min-w-0 flex-1 rounded-md bg-white/5 px-2 py-1 text-sm text-text outline-none ring-1 ring-white/10 focus:ring-white/30" />
      <button type="button" onClick={() => onDone(v)} aria-label="Save fix" className="rounded-md bg-white p-1.5 text-black"><Check className="h-3.5 w-3.5" /></button>
      <button type="button" onClick={onCancel} aria-label="Cancel fix" className="rounded-md p-1.5 text-text-muted hover:text-text"><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}

/** The words themselves. Re-renders only when words, cuts, selection or search change. */
const WordsView = memo(function WordsView({ flat, sentenceStarts, cuts, autoCuts, sel, matches, showCut, gaps, clipStart, turns, onToggleSpeaker, onCutGap }: {
  flat: WhisperWord[]; sentenceStarts: number[]; cuts: Range[]; autoCuts: Range[]; sel: readonly [number, number] | null; matches: Set<number> | null; showCut: boolean;
  gaps: Array<{ after: number; start: number; end: number; length: number }>; clipStart: number;
  turns: Array<{ t: number; speaker: number }> | null; onToggleSpeaker: (si: number) => void; onCutGap: (g: Range) => void;
}) {
  const gapAfter = new Map(gaps.map((g) => [g.after, g]));
  const out: React.ReactNode[] = [];
  sentenceStarts.forEach((s, si) => {
    const end = sentenceStarts[si + 1] ?? flat.length;
    const spans: React.ReactNode[] = [];
    for (let i = s; i < end; i++) {
      const w = flat[i];
      const mine = isCut(w, cuts);
      const auto = !mine && isCut(w, autoCuts);
      const cut = mine || auto;
      if (cut && !showCut) continue;
      const selected = !!sel && i >= sel[0] && i <= sel[1];
      spans.push(
        <span key={i} data-i={i} title={auto ? 'Removed automatically (filler or silence). Turn off “Remove silences” to keep it.' : mine ? 'Cut. Select it and press Restore to bring it back.' : undefined}
          className={cn('cursor-text rounded px-[2px] py-[1px]',
          mine ? 'text-text-dim line-through decoration-error/70' : auto ? 'bg-error/10 text-text-dim line-through decoration-error/60' : 'text-text',
          selected && 'bg-sky-400/30', matches?.has(i) && 'bg-amber-400/25 text-amber-100')}>{w.text.trim()}</span>, ' ',
      );
      // Silence the export removes between this word and the next.
      if (i + 1 < flat.length && showCut) {
        const a = w.t1, b = flat[i + 1].t0;
        const removed = b - a > 0.1 ? autoCuts.reduce((sum, r) => sum + Math.max(0, Math.min(b, r.end) - Math.max(a, r.start)), 0) : 0;
        if (removed >= 0.15) {
          spans.push(<span key={`s${i}`} title={`${removed.toFixed(1)} s of silence removed`} className="mx-0.5 select-none rounded bg-error/15 px-1 font-mono text-[10px] text-error/80 line-through">⏸{removed.toFixed(1)}s</span>, ' ');
          continue;
        }
      }
      const g = gapAfter.get(i);
      if (g && i + 1 < end) spans.push(<button key={`g${i}`} type="button" title={`${g.length.toFixed(1)} s pause: click to shorten`} onPointerDown={(e) => e.stopPropagation()} onClick={() => onCutGap(g)} className="mx-0.5 rounded bg-white/5 px-1 font-mono text-[10px] text-text-dim hover:bg-white/10 hover:text-text">⋯{g.length.toFixed(1)}s</button>, ' ');
    }
    const sp = turns ? speakerAt(turns, flat[s].t0 + 0.01) : 0;
    out.push(
      <p key={s} className="mb-3">
        <span className="mr-1.5 select-none font-mono text-[11px] text-text-dim">{fmt(flat[s].t0 - clipStart)}</span>
        {turns && (
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onToggleSpeaker(si)} aria-label={`Speaker ${sp ? 'B' : 'A'}, switch`}
            title="Who is talking. Speaker B’s captions use the second-speaker colour."
            className={cn('mr-1.5 rounded px-1.5 text-[11px] font-semibold ring-1', sp ? 'bg-sky-400/15 text-sky-300 ring-sky-400/40' : 'text-text-muted ring-white/10')}>{sp ? 'B' : 'A'}</button>
        )}
        {spans}
      </p>,
    );
  });
  return <>{out}</>;
});
