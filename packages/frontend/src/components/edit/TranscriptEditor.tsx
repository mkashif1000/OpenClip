/**
 * Edit the clip by editing its words:
 *
 *  - The text is split into speaker sections ("Speaker 1", "Speaker 2").
 *    Click a speaker's name to switch that section to the other speaker or
 *    rename the speaker in every clip of the project.
 *  - Pauses show as small chips (0.805s). Click one to remove it.
 *  - Click a word for its menu: set the clip's start or end, correct it,
 *    highlight it, add an emoji, remove it from the captions or the video.
 *    Click the space between words to pick the whole sentence. Drag across
 *    words to pick several. Delete cuts the selection; Ctrl+Z undoes.
 *  - The Find menu: find, correct everywhere, highlight or add an emoji to
 *    every match, remove all gaps, show or hide speakers, and clean-ups
 *    (um/uh, filler words, stumbles, retakes).
 *  - Add section: pick any part of the full video's transcript and add it to
 *    the clip. The clip grows to include it and the part in between is cut,
 *    shown as one "skipped" divider instead of minutes of struck-out words.
 *
 * Built to stay smooth on slow laptops: the word list renders only when the
 * words, cuts or selection change. The playing word is highlighted by
 * toggling one class on the page, not by re-rendering.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Playhead } from '@/lib/playhead';
import {
  Loader2, FileQuestion, Search, Scissors, RotateCcw, X, Play, Copy, Clapperboard, ArrowRightToLine, ArrowLeftToLine, PencilLine, Undo2, Eye, EyeOff, Check, Type,
  SlidersHorizontal, Highlighter, Smile, CaptionsOff, Captions, Trash2, Users, Replace, UserRound, TextSelect, Plus,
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
  /** Used to remember speaker names for the whole project. */
  projectId?: string;
  onCutsChange: (cuts: Range[]) => void | Promise<void>;
  /** Words left out of the captions only (the video keeps them). */
  onCaptionCutsChange?: (ranges: Range[]) => void | Promise<void>;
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
  /** Colour these words in the captions (on) or stop colouring them. */
  onSetKeywords?: (words: string[], on: boolean) => void | Promise<void>;
  /** Pop an emoji above the captions on this word (null removes it). */
  onSetEmoji?: (word: string, emoji: string | null) => void | Promise<void>;
  /** Everything the export removes (automatic silence and filler cuts plus your own). Shown struck through. */
  autoCuts?: Range[];
  /** Add a part of the full video (source seconds) to this clip. */
  onAddSection?: (range: Range) => void | Promise<void>;
}

const SENTENCE_GAP = 0.7;
/** Pauses at least this long get a chip; removing one keeps a tenth of a second. */
const GAP_MIN = 0.3;
const GAP_KEEP = 0.1;
const EMOJIS = ['🔥', '😂', '💰', '🚀', '❤️', '👀', '💡', '✅', '😱', '👏', '🎯', '⚡', '🤯', '🙌', '📈', '😎'];
const SPEAKER_TEXT = ['text-accent', 'text-sky-300'];
/** A cut this long is a jump between sections: its words are hidden behind one divider. */
const SKIP_MIN = 8;

const normWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
const fmtTime = (sec: number) => { const c = Math.max(0, sec); return `${Math.floor(c / 60)}:${Math.floor(c % 60).toString().padStart(2, '0')}`; };

type Gap = { after: number; start: number; end: number; length: number };
type MenuState =
  | { kind: 'words'; x: number; y: number; sentence?: boolean }
  | { kind: 'gap'; x: number; y: number; gap: Gap }
  | { kind: 'speaker'; x: number; y: number; seg: number; rename?: boolean };

function readNames(projectId?: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(`openclip:speaker-names:${projectId ?? 'default'}`) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

export const TranscriptEditor = memo(function TranscriptEditor(props: Props) {
  const { clip, words, loading, approximate, playhead, projectId, onCutsChange, onCaptionCutsChange, onSeek, onSpeakersChange, onPlayRange, onCorrect, onAddBroll, onSetBounds, onAddText, onSetKeywords, onSetEmoji, onAddSection } = props;
  const cuts = useMemo(() => clip.edits?.cutRanges ?? [], [clip.edits?.cutRanges]);
  const skips = useMemo(() => cuts.filter((r) => r.end - r.start >= SKIP_MIN), [cuts]);
  const captionCuts = useMemo(() => clip.edits?.captionCuts ?? [], [clip.edits?.captionCuts]);
  const autoKey = JSON.stringify(props.autoCuts ?? []);
  const autoCuts = useMemo(() => props.autoCuts ?? [], [autoKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const bounds = useMemo(() => ({ start: clip.start_time, end: clip.end_time }), [clip.start_time, clip.end_time]);
  const keywords = useMemo(() => new Set((clip.keywords ?? []).flatMap((k) => k.split(/\s+/)).map(normWord).filter(Boolean)), [clip.keywords]);
  const emojiOf = useMemo(() => new Map((clip.emojis ?? []).map((e) => [normWord(e.word), e.emoji])), [clip.emojis]);

  // Words of this clip, in order.
  const allWords = useMemo(() => [...(words ?? [])].sort((a, b) => a.t0 - b.t0), [words]);
  const flat = useMemo(() => allWords.filter((w) => w.t1 > clip.start_time && w.t0 < clip.end_time && !isCut(w, skips)), [allWords, clip.start_time, clip.end_time, skips]);
  const [adding, setAdding] = useState<null | 'before' | 'after'>(null);
  const sentenceStarts = useMemo(() => {
    const out: number[] = [];
    flat.forEach((w, i) => { const prev = flat[i - 1]; if (!prev || /[.!?]$/.test(prev.text.trim()) || w.t0 - prev.t1 > SENTENCE_GAP) out.push(i); });
    return out;
  }, [flat]);
  const sentences = useMemo(() => sentenceStarts.map((s, k) => flat.slice(s, sentenceStarts[k + 1] ?? flat.length)), [flat, sentenceStarts]);

  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [showCut, setShowCut] = useState(true);
  const [panel, setPanel] = useState<null | 'fillers' | 'repeats' | 'retakes' | 'replace' | 'emoji'>(null);
  const [query, setQuery] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [findMenu, setFindMenu] = useState(false);
  const [showSpeakers, setShowSpeakers] = useState(true);
  const [names, setNames] = useState<string[]>(() => readNames(projectId));
  const lastUserScroll = useRef(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const undo = useRef<Range[][]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const speakerName = (sp: number) => names[sp]?.trim() || `Speaker ${sp + 1}`;
  const renameSpeaker = (sp: number, name: string) => {
    const next = [...names]; next[sp] = name.trim();
    setNames(next);
    try { localStorage.setItem(`openclip:speaker-names:${projectId ?? 'default'}`, JSON.stringify(next)); } catch { /* storage full */ }
  };

  const fillers = useMemo(() => findFillers(flat).filter((f) => !f.indexes.every((i) => isCut(flat[i], cuts))), [flat, cuts]);
  const repeats = useMemo(() => findRepeats(flat).filter((f) => !isCut(flat[f.indexes[0]], cuts)), [flat, cuts]);
  const gaps = useMemo(() => findGaps(flat, GAP_MIN, GAP_KEEP).filter((g) => !cuts.some((r) => r.start <= g.start + 0.01 && r.end >= g.end - 0.01)), [flat, cuts]);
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
  const selWords = selIdx ? flat.slice(selIdx[0], selIdx[1] + 1) : [];
  const selText = selWords.map((w) => w.text.trim()).join(' ');
  const selAllCut = selWords.length > 0 && selWords.every((w) => isCut(w, cuts));
  const selAllHidden = selWords.length > 0 && selWords.every((w) => isCut(w, captionCuts));

  const closeMenu = useCallback(() => { setMenu(null); setEmojiOpen(false); }, []);
  useEffect(() => {
    if (!findMenu) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setFindMenu(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [findMenu]);

  const cutSelection = useCallback(() => {
    if (!selIdx || !selRange) return;
    void save(selAllCut ? removeCuts(cuts, [selRange]) : addCuts(cuts, [selRange]), selAllCut ? 'Restored to the video.' : 'Removed from the video. Ctrl+Z to undo.');
  }, [selIdx, selRange, selAllCut, cuts, save]);

  const toggleCaption = () => {
    if (!selRange || !onCaptionCutsChange) return;
    void onCaptionCutsChange(selAllHidden ? removeCuts(captionCuts, [selRange]) : addCuts(captionCuts, [selRange]));
    setNote({ text: selAllHidden ? 'Back in the captions.' : 'Removed from the captions. The video keeps these words.' });
  };

  const removeFindings = (list: Finding[]) => {
    if (!list.length) return;
    void save(addCuts(cuts, list.map((f) => rangeOf(f.indexes[0], f.indexes[f.indexes.length - 1]))), `Removed ${list.length}. Ctrl+Z to undo.`);
  };

  const menuAt = (el: Element | null, fallback: { x: number; y: number }) => {
    const r = el?.getBoundingClientRect();
    return r ? { x: r.left, y: r.bottom + 4 } : fallback;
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
    containerRef.current?.focus({ preventScroll: true });
    if (i == null) {
      // The space between words picks the whole sentence.
      const s = (e.target as HTMLElement).closest?.('[data-s]') as HTMLElement | null;
      if (!s) { setSel(null); closeMenu(); return; }
      e.preventDefault();
      const si = Number(s.dataset.s);
      const a = sentenceStarts[si], b = (sentenceStarts[si + 1] ?? flat.length) - 1;
      setSel({ a, b });
      setEmojiOpen(false);
      setMenu({ kind: 'words', sentence: true, ...menuAt(s.querySelector(`[data-i="${b}"]`) ?? s, { x: e.clientX, y: e.clientY }) });
      return;
    }
    e.preventDefault();
    closeMenu();
    if (e.shiftKey && sel) { setSel({ a: sel.a, b: i }); setMenu({ kind: 'words', x: e.clientX, y: e.clientY + 12 }); return; }
    dragging.current = { anchor: i, moved: false };
    setSel({ a: i, b: i });
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragging.current;
      if (!d) return;
      const i = indexAt(document.elementFromPoint(e.clientX, e.clientY));
      if (i == null) return;
      if (i !== d.anchor) d.moved = true;
      setSel((cur) => (cur && cur.a === d.anchor && cur.b === i ? cur : { a: d.anchor, b: i }));
    };
    const up = (e: PointerEvent) => {
      const d = dragging.current;
      dragging.current = null;
      if (!d) return;
      if (!d.moved) onSeek(flat[d.anchor].t0);
      const el = d.moved ? document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-i]') : containerRef.current?.querySelector(`[data-i="${d.anchor}"]`);
      setMenu({ kind: 'words', ...menuAt(el ?? null, { x: e.clientX, y: e.clientY + 12 }) });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [flat, onSeek]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); undoLast(); return; }
    if (editing != null) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); e.stopPropagation(); cutSelection(); closeMenu(); return; }
    if (e.key === 'Escape') { setSel(null); closeMenu(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selIdx) { void navigator.clipboard.writeText(selText); }
  };

  // ── The playing word: one class toggled on the page, no re-render. ────
  const followRef = useRef(true);
  followRef.current = !query && !menu;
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
  const matchWords = useMemo(() => [...new Set([...(matches ?? [])].map((i) => normWord(flat[i].text)).filter(Boolean))], [matches, flat]);

  const turns = clip.edits?.speakerTurns;
  const segments = useMemo(() => {
    const out: Array<{ speaker: number; first: number; last: number }> = [];
    sentences.forEach((s, si) => {
      const sp = speakerAt(turns, s[0].t0 + 0.01);
      const prev = out[out.length - 1];
      if (prev && prev.speaker === sp) prev.last = si; else out.push({ speaker: sp, first: si, last: si });
    });
    return out;
  }, [sentences, turns]);

  const switchSegment = (seg: number) => {
    if (!onSpeakersChange) return;
    const g = segments[seg];
    const start = sentences[g.first][0].t0;
    const next = sentences[g.last + 1]?.[0].t0;
    const all = turns ?? [];
    const after = next != null ? speakerAt(all, next + 0.01) : null;
    let out = all.filter((x) => x.t < start - 0.01 || (next != null && x.t > next + 0.01));
    out.push({ t: start, speaker: g.speaker ? 0 : 1 });
    if (next != null && after != null) out.push({ t: next, speaker: after });
    out = out.sort((a, b) => a.t - b.t).filter((x, i, arr) => speakerAt(arr.slice(0, i), x.t) !== x.speaker || (i === 0 && x.speaker !== 0));
    void onSpeakersChange(out.length ? out : undefined);
  };

  const correct = async (fix: { from: string; to: string; t0?: number }) => {
    if (!onCorrect || !fix.to.trim() || fix.to.trim() === fix.from.trim()) { setEditing(null); return; }
    setBusy(true);
    try { await onCorrect(fix); setNote({ text: fix.t0 == null ? `Replaced “${fix.from}” with “${fix.to}” everywhere.` : 'Corrected. Captions use the new text; the audio is unchanged.' }); }
    catch { setNote({ text: 'Couldn’t save the correction.', error: true }); }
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

  const removedSec = cuts.filter((r) => r.end - r.start < SKIP_MIN).reduce((s, r) => s + Math.max(0, Math.min(r.end, clip.end_time) - Math.max(r.start, clip.start_time)), 0);
  const ownCuts = cuts.filter((r) => r.end - r.start < SKIP_MIN);
  const sure = fillers.filter((f) => f.sure);
  const maybe = fillers.filter((f) => !f.sure);
  const cleanCount = sure.length + maybe.length + repeats.length + retakes.length;
  const openPanel = (id: NonNullable<typeof panel>) => { setPanel(id); setFindMenu(false); };
  const singleWord = selIdx && selIdx[0] === selIdx[1] ? flat[selIdx[0]] : null;
  const singleKey = singleWord ? normWord(singleWord.text) : '';

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="relative shrink-0 space-y-2 px-3 pb-2 pt-2.5">
        <div className="relative flex items-center rounded-xl bg-input ring-1 ring-border focus-within:ring-accent/60">
          <Search className="pointer-events-none ml-3 h-3.5 w-3.5 shrink-0 text-text-dim" />
          <input ref={searchRef} type="search" aria-label="Find in transcript" placeholder="Find" value={query} onChange={(e) => setQuery(e.target.value)}
            className="min-w-0 flex-1 bg-transparent px-2 py-2 text-xs text-text outline-none placeholder:text-text-dim [&::-webkit-search-cancel-button]:hidden" />
          {query && <span className="shrink-0 px-1 text-[11px] tabular-nums text-text-dim">{matches?.size ?? 0}</span>}
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="p-1.5 text-text-muted hover:text-text"><X className="h-3.5 w-3.5" /></button>}
          <button type="button" aria-expanded={findMenu} aria-haspopup="menu" onClick={() => { setFindMenu((v) => !v); setPanel(null); }}
            className="m-1 flex shrink-0 items-center gap-1.5 rounded-lg bg-panel-light px-2.5 py-1.5 text-xs font-medium text-text hover:bg-white/10">
            Find <SlidersHorizontal className="h-3.5 w-3.5" />
            {cleanCount > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold text-black">{cleanCount}</span>}
          </button>
        </div>
        {findMenu && (
          <>
            <div className="fixed inset-0 z-30" onPointerDown={() => setFindMenu(false)} />
            <ul role="menu" className="absolute right-3 top-[50px] z-40 max-h-[70vh] w-[230px] space-y-0.5 overflow-y-auto rounded-xl bg-panel p-1.5 shadow-2xl ring-1 ring-border-light">
              <MenuItem icon={Search} label="Find" onClick={() => { setFindMenu(false); searchRef.current?.focus(); }} />
              <li className="px-2.5 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-text-dim">Find and…</li>
              {onCorrect && <MenuItem icon={Replace} label="Correct" hint="Every match, in every clip" onClick={() => openPanel('replace')} />}
              {onSetKeywords && <MenuItem icon={Highlighter} label="Highlight" hint={matchWords.length ? `${matchWords.length} matching word${matchWords.length > 1 ? 's' : ''}` : 'Type a word in Find first'} disabled={!matchWords.length}
                onClick={() => { void onSetKeywords(matchWords, true); setFindMenu(false); setNote({ text: `Highlighted “${matchWords.join('”, “')}” in the captions.` }); }} />}
              {onSetEmoji && <MenuItem icon={Smile} label="Add emoji" hint={matchWords.length ? undefined : 'Type a word in Find first'} disabled={!matchWords.length} onClick={() => openPanel('emoji')} />}
              <li className="my-1 border-t border-border" />
              <MenuItem icon={Trash2} label="Remove all gaps" hint={`${gaps.length} pause${gaps.length === 1 ? '' : 's'}, ${gaps.reduce((s, g) => s + g.length, 0).toFixed(1)} s`} disabled={!gaps.length}
                onClick={() => { void save(addCuts(cuts, gaps.map(({ start, end }) => ({ start, end }))), `Removed ${gaps.length} gaps. Ctrl+Z to undo.`); setFindMenu(false); }} />
              {onSpeakersChange && <MenuItem icon={showSpeakers ? Check : Users} label="Show speakers" onClick={() => { setShowSpeakers((v) => !v); setFindMenu(false); }} />}
              <li className="my-1 border-t border-border" />
              <li className="px-2.5 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-text-dim">Clean up</li>
              <MenuItem icon={Scissors} label="Remove “um” and “uh”" n={sure.length} onClick={() => { removeFindings(sure); setFindMenu(false); }} />
              <MenuItem icon={Scissors} label="Filler words" hint="“like”, “you know”… you pick" n={maybe.length} onClick={() => openPanel('fillers')} />
              <MenuItem icon={Scissors} label="Stumbles" hint="“the the”" n={repeats.length} onClick={() => openPanel('repeats')} />
              <MenuItem icon={Scissors} label="Retakes" hint="A sentence said again" n={retakes.length} onClick={() => openPanel('retakes')} />
            </ul>
          </>
        )}
        {panel && (
          <div className="relative">
            <button type="button" aria-label="Close" onClick={() => setPanel(null)} className="absolute right-1.5 top-1.5 z-10 rounded p-1 text-text-dim hover:text-text"><X className="h-3.5 w-3.5" /></button>
            {panel === 'fillers' && (
              <Review title="Tap a word to hear it, the scissors to cut it. These are sometimes real words, so check first."
                items={maybe} words={flat} onSeek={onSeek}
                actions={<button type="button" disabled={busy || !maybe.length} onClick={() => removeFindings(maybe)} className="rounded-md bg-accent px-2.5 py-1 text-xs font-semibold text-black disabled:opacity-40">Cut all {maybe.length}</button>}
                onRemoveOne={(f) => removeFindings([f])} />
            )}
            {panel === 'repeats' && (
              <Review title="The same word twice in a row. The first one is cut." items={repeats} words={flat} onSeek={onSeek}
                actions={<button type="button" disabled={busy} onClick={() => removeFindings(repeats)} className="rounded-md bg-accent px-2.5 py-1 text-xs font-semibold text-black">Fix all {repeats.length}</button>}
                onRemoveOne={(f) => removeFindings([f])} />
            )}
            {panel === 'retakes' && (
              <div className="space-y-1.5 rounded-lg bg-input p-2.5 pr-8 text-xs text-text-muted ring-1 ring-border">
                <p>Said again right after: usually cut the first take.</p>
                <ul className="max-h-40 space-y-1 overflow-y-auto">
                  {retakes.map((r) => (
                    <li key={r.index} className="flex items-center gap-2">
                      <button type="button" onClick={() => onSeek(sentences[r.index][0].t0)} className="min-w-0 flex-1 truncate text-left text-text hover:underline">“{sentences[r.index].map((w) => w.text.trim()).join(' ')}”</button>
                      <button type="button" disabled={busy} onClick={() => { const st = sentenceStarts[r.index]; void save(addCuts(cuts, [rangeOf(st, st + sentences[r.index].length - 1)]), 'Cut the first take.'); }} className="shrink-0 rounded-md bg-panel-light px-2 py-0.5 text-text hover:bg-white/10">Cut</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {panel === 'replace' && onCorrect && (
              <form onSubmit={(e) => { e.preventDefault(); void correct({ from: query.trim(), to: replaceWith }); }} className="space-y-1.5 rounded-lg bg-input p-2.5 pr-8 text-xs text-text-muted ring-1 ring-border">
                <p>Type the wrong word in Find above, and the right one here. Corrects the captions in every clip; the audio is unchanged.</p>
                <div className="flex gap-1.5">
                  <input value={replaceWith} onChange={(e) => setReplaceWith(e.target.value)} placeholder="Right word" aria-label="Replace with"
                    className="min-w-0 flex-1 rounded-md bg-panel px-2 py-1.5 text-xs text-text outline-none ring-1 ring-border focus:ring-accent/60" />
                  <button type="submit" disabled={busy || !query.trim() || !replaceWith.trim()} className="rounded-md bg-accent px-2.5 font-semibold text-black disabled:opacity-40">Replace{matches ? ` ${matches.size}` : ''}</button>
                </div>
              </form>
            )}
            {panel === 'emoji' && onSetEmoji && (
              <div className="space-y-1.5 rounded-lg bg-input p-2.5 pr-8 text-xs text-text-muted ring-1 ring-border">
                <p>Pops above the captions on “{matchWords.join('”, “')}”.</p>
                <EmojiGrid onPick={(em) => { matchWords.forEach((w) => void onSetEmoji(w, em)); setPanel(null); setNote({ text: `Added ${em} on every match.` }); }} />
              </div>
            )}
          </div>
        )}
        {(removedSec > 0.05 || undo.current.length > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
            {removedSec > 0.05 && <span className="tabular text-text">{removedSec.toFixed(1)} s cut</span>}
            <button type="button" onClick={undoLast} disabled={!undo.current.length || busy} className="flex items-center gap-1 hover:text-text disabled:opacity-40"><Undo2 className="h-3 w-3" /> Undo</button>
            {ownCuts.length > 0 && <button type="button" disabled={busy} onClick={() => void save(skips, 'Everything restored.')} className="flex items-center gap-1 hover:text-text disabled:opacity-40"><RotateCcw className="h-3 w-3" /> Restore all</button>}
            {(cuts.length > 0 || autoCuts.length > 0) && <button type="button" onClick={() => setShowCut((v) => !v)} className="flex items-center gap-1 hover:text-text">{showCut ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />} {showCut ? 'Hide cut words' : 'Show cut words'}</button>}
          </div>
        )}
        {note && <p role="status" className={cn('text-xs', note.error ? 'text-error' : 'text-text-muted')}>{busy ? <Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> : null}{note.text}</p>}
        {approximate && <p className="text-xs text-text-dim">Word timing is estimated from your subtitles. Make a transcript in Import for word-perfect cuts.</p>}
      </div>

      {adding && onAddSection ? (
        <SectionPicker words={allWords} clip={bounds} cuts={cuts} from={adding} onPlay={onPlayRange}
          onCancel={() => setAdding(null)}
          onAdd={async (r) => {
            setBusy(true); setNote(null);
            try { await onAddSection(r); setAdding(null); setNote({ text: `Added ${fmtTime(r.end - r.start)} to the clip. To take it out, select its words and press Remove video.` }); }
            catch { setNote({ text: 'Couldn’t add that section. Try again.', error: true }); }
            finally { setBusy(false); }
          }} />
      ) : (
      <div ref={containerRef} tabIndex={0} role="textbox" aria-multiline="true" aria-readonly="true" aria-label="Transcript. Click a word or a gap for options, drag to select, Delete to cut."
        onKeyDown={onKeyDown} onPointerDown={onPointerDown}
        onScroll={() => { if (menu) closeMenu(); }}
        onWheel={() => { lastUserScroll.current = Date.now(); }} onTouchMove={() => { lastUserScroll.current = Date.now(); }}
        className="min-h-0 flex-1 select-none overflow-y-auto overscroll-contain px-3 pb-4 pt-1 text-sm leading-7 outline-none focus-visible:ring-1 focus-visible:ring-accent/40">
        {onAddSection && <AddSectionButton label="Add section before" onClick={() => setAdding('before')} />}
        <WordsView flat={flat} sentenceStarts={sentenceStarts} segments={segments} cuts={cuts} captionCuts={captionCuts} autoCuts={autoCuts} sel={selIdx} matches={matches} showCut={showCut} gaps={gaps}
          clipStart={clip.start_time} showSpeakers={showSpeakers} names={names} keywords={keywords} emojiOf={emojiOf}
          onSpeaker={(seg, el) => { setSel(null); setMenu({ kind: 'speaker', seg, ...menuAt(el, { x: 0, y: 0 }) }); }}
          onGap={(g, el) => { setSel(null); setMenu({ kind: 'gap', gap: g, ...menuAt(el, { x: 0, y: 0 }) }); }}
          skips={skips} onPutBack={(r) => void save(removeCuts(cuts, [r]), 'Put back. Ctrl+Z to undo.')} />
        {onAddSection && <AddSectionButton label="Add section after" onClick={() => setAdding('after')} />}
        {editing != null && (
          <CorrectWord word={flat[editing]} onDone={(to) => void correct({ from: flat[editing].text.trim().replace(/[^\p{L}\p{N}' -]/gu, ''), to, t0: flat[editing].t0 })} onCancel={() => setEditing(null)} />
        )}
      </div>
      )}

      {menu && (
        <FloatingMenu x={menu.x} y={menu.y} onClose={() => { closeMenu(); if (menu.kind === 'words') setSel(null); }}>
          {menu.kind === 'gap' && (
            <MenuItem icon={Trash2} label="Remove gap" hint={`${menu.gap.length.toFixed(3)} s pause`} danger
              onClick={() => { void save(addCuts(cuts, [{ start: menu.gap.start, end: menu.gap.end }]), 'Gap removed. Ctrl+Z to undo.'); closeMenu(); }} />
          )}
          {menu.kind === 'speaker' && (() => {
            const g = segments[menu.seg];
            if (!g) return null;
            if (menu.rename) {
              return <RenameSpeaker initial={speakerName(g.speaker)} onDone={(v) => { renameSpeaker(g.speaker, v); closeMenu(); }} onCancel={closeMenu} />;
            }
            return <>
              {onSpeakersChange && <MenuItem icon={UserRound} label={`Change to ${speakerName(g.speaker ? 0 : 1)}`} hint="This section only" onClick={() => { switchSegment(menu.seg); closeMenu(); }} />}
              <MenuItem icon={PencilLine} label={`Rename ${speakerName(g.speaker)}`} hint="In every clip of this project" onClick={() => setMenu({ ...menu, rename: true })} />
            </>;
          })()}
          {menu.kind === 'words' && selIdx && selRange && (emojiOpen && singleWord && onSetEmoji ? (
            <li className="w-[196px] list-none p-1">
              <p className="mb-1.5 px-1 text-[11px] text-text-muted">Emoji on “{singleWord.text.trim()}”</p>
              <EmojiGrid onPick={(em) => { void onSetEmoji(singleKey, em); closeMenu(); setSel(null); }} />
              {emojiOf.has(singleKey) && <button type="button" onClick={() => { void onSetEmoji(singleKey, null); closeMenu(); }} className="mt-1.5 w-full rounded-md px-2 py-1 text-left text-xs text-text-muted hover:bg-white/10 hover:text-text">Remove emoji</button>}
            </li>
          ) : (
            <>
              {menu.sentence ? null : <>
                {onSetBounds && <MenuItem icon={ArrowRightToLine} label="Set as start" onClick={() => { onSetBounds({ start: selRange.start }); closeMenu(); setSel(null); }} />}
                {onSetBounds && <MenuItem icon={ArrowLeftToLine} label="Set as end" onClick={() => { onSetBounds({ end: selRange.end }); closeMenu(); setSel(null); }} />}
                {onCorrect && singleWord && <MenuItem icon={PencilLine} label="Correct word" onClick={() => { setEditing(selIdx[0]); closeMenu(); }} />}
                {onSetKeywords && (() => {
                  const ws = [...new Set(selWords.map((w) => normWord(w.text)).filter(Boolean))];
                  const allOn = ws.length > 0 && ws.every((w) => keywords.has(w));
                  return <MenuItem icon={Highlighter} label={allOn ? 'Remove highlight' : 'Highlight'} onClick={() => { void onSetKeywords(ws, !allOn); closeMenu(); setSel(null); }} />;
                })()}
                {onSetEmoji && singleWord && <MenuItem icon={Smile} label={emojiOf.has(singleKey) ? `Emoji ${emojiOf.get(singleKey)}` : 'Add emoji'} onClick={() => setEmojiOpen(true)} />}
                <li className="my-1 border-t border-border" />
              </>}
              {menu.sentence && <li className="px-2.5 pb-1 pt-0.5 text-[11px] text-text-dim"><TextSelect className="mr-1 inline h-3 w-3" />Whole sentence</li>}
              {onCaptionCutsChange && <MenuItem icon={selAllHidden ? Captions : CaptionsOff} label={selAllHidden ? 'Show caption' : 'Remove caption'} hint="The video keeps the words" onClick={() => { toggleCaption(); closeMenu(); setSel(null); }} />}
              <MenuItem icon={selAllCut ? RotateCcw : Trash2} label={selAllCut ? 'Restore video' : 'Remove video'} hint="Delete" danger={!selAllCut} onClick={() => { cutSelection(); closeMenu(); setSel(null); }} />
              <li className="my-1 border-t border-border" />
              {onPlayRange && <MenuItem icon={Play} label="Play" onClick={() => { onPlayRange(selRange.start, selRange.end); closeMenu(); }} />}
              {onAddBroll && <MenuItem icon={Clapperboard} label="B-roll here" onClick={() => { onAddBroll(selRange.start, selWords.map((w) => w.text.replace(/[^\p{L}\p{N}' ]/gu, '')).join(' ').slice(0, 40), Math.max(1.5, Math.min(6, selRange.end - selRange.start))); closeMenu(); setSel(null); }} />}
              {onAddText && <MenuItem icon={Type} label="Add as text" onClick={() => { onAddText(selText, selRange.start, selRange.end); closeMenu(); setSel(null); }} />}
              <MenuItem icon={Copy} label="Copy text" onClick={() => { void navigator.clipboard.writeText(selText); closeMenu(); }} />
            </>
          ))}
        </FloatingMenu>
      )}
      <style>{`.tw-active{color:var(--color-text);text-decoration:underline 3px var(--color-accent);text-underline-offset:5px}`}</style>
    </div>
  );
});

function MenuItem({ icon: Icon, label, hint, n, onClick, disabled, danger }: { icon: React.ElementType; label: string; hint?: string; n?: number; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <li role="none">
      <button type="button" role="menuitem" onClick={onClick} disabled={disabled || n === 0}
        className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.07] disabled:opacity-40 disabled:hover:bg-transparent', danger ? 'text-error' : 'text-text')}>
        <Icon className="h-4 w-4 shrink-0 opacity-90" />
        <span className="min-w-0 flex-1"><span className="block text-[13px]">{label}</span>{hint && <span className="block text-[11px] text-text-dim">{hint}</span>}</span>
        {n != null && <span className={cn('rounded-full px-2 text-xs tabular-nums', n ? 'bg-accent-soft text-accent' : 'text-text-dim')}>{n}</span>}
      </button>
    </li>
  );
}

/** A menu pinned next to what was clicked; closes on outside press or Escape. */
function FloatingMenu({ x, y, onClose, children }: { x: number; y: number; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState({ x, y });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = Math.max(8, Math.min(x, innerWidth - r.width - 8));
    const ny = y + r.height > innerHeight - 8 ? Math.max(8, y - r.height - 32) : y;
    setPos({ x: nx, y: ny });
  }, [x, y, children]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-40" onPointerDown={onClose} />
      <ul ref={ref} role="menu" onPointerDown={(e) => e.stopPropagation()}
        className="fixed z-50 min-w-[200px] max-w-[260px] rounded-xl bg-panel p-1.5 shadow-2xl ring-1 ring-border-light" style={{ left: pos.x, top: pos.y }}>
        {children}
      </ul>
    </>
  );
}

function EmojiGrid({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <div className="grid grid-cols-8 gap-0.5">
      {EMOJIS.map((em) => (
        <button key={em} type="button" onClick={() => onPick(em)} aria-label={`Add ${em}`} className="rounded-md p-1 text-base leading-none hover:bg-white/10">{em}</button>
      ))}
    </div>
  );
}

function RenameSpeaker({ initial, onDone, onCancel }: { initial: string; onDone: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial);
  return (
    <li className="list-none">
      <form className="flex items-center gap-1.5 p-1" onSubmit={(e) => { e.preventDefault(); onDone(v); }}>
        <input autoFocus value={v} onChange={(e) => setV(e.target.value)} aria-label="Speaker name" onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}
          className="min-w-0 flex-1 rounded-md bg-input px-2 py-1.5 text-xs text-text outline-none ring-1 ring-border focus:ring-accent/60" />
        <button type="submit" aria-label="Save name" className="rounded-md bg-accent p-1.5 text-black"><Check className="h-3.5 w-3.5" /></button>
      </form>
    </li>
  );
}

function Review({ title, items, words, onSeek, actions, onRemoveOne }: { title: string; items: Finding[]; words: WhisperWord[]; onSeek: (t: number) => void; actions: React.ReactNode; onRemoveOne: (f: Finding) => void }) {
  return (
    <div className="space-y-1.5 rounded-lg bg-input p-2.5 text-xs text-text-muted ring-1 ring-border">
      <p>{title}</p>
      <div className="flex flex-wrap gap-1.5">{actions}</div>
      <ul className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
        {items.map((f) => (
          <li key={f.indexes[0]} className={cn('flex items-center rounded-full ring-1', f.sure ? 'ring-border-light' : 'ring-border')}>
            <button type="button" onClick={() => onSeek(words[f.indexes[0]].t0)} className="px-2 py-0.5 text-text hover:underline">{f.label}</button>
            <button type="button" aria-label={`Cut ${f.label}`} onClick={() => onRemoveOne(f)} className="rounded-full px-1.5 py-0.5 text-text-dim hover:text-error"><Scissors className="h-3 w-3" /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CorrectWord({ word, onDone, onCancel }: { word: WhisperWord; onDone: (to: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(word.text.trim());
  return (
    <div className="sticky bottom-0 mt-3 flex items-center gap-1.5 rounded-lg bg-panel p-2 ring-1 ring-border-light" onPointerDown={(e) => e.stopPropagation()}>
      <span className="shrink-0 text-xs text-text-muted">Correct “{word.text.trim()}”:</span>
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} aria-label="Correct word"
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') onDone(v); if (e.key === 'Escape') onCancel(); }}
        className="min-w-0 flex-1 rounded-md bg-input px-2 py-1 text-sm text-text outline-none ring-1 ring-border focus:ring-accent/60" />
      <button type="button" onClick={() => onDone(v)} aria-label="Save correction" className="rounded-md bg-accent p-1.5 text-black"><Check className="h-3.5 w-3.5" /></button>
      <button type="button" onClick={onCancel} aria-label="Cancel correction" className="rounded-md p-1.5 text-text-muted hover:text-text"><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}

function AddSectionButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={onClick}
      className="my-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border-light py-1.5 text-xs font-medium text-text-muted hover:border-accent/60 hover:text-text">
      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {label}
    </button>
  );
}

/**
 * The full video's transcript: tap the first and last word of a part, then
 * add it. Words already in the clip are dimmed. Sentences are memoised and
 * skipped by the browser while off screen, so an hour-long transcript stays light.
 */
function SectionPicker({ words, clip, cuts, from, onPlay, onCancel, onAdd }: {
  words: WhisperWord[]; clip: { start: number; end: number }; cuts: Range[]; from: 'before' | 'after';
  onPlay?: (start: number, end: number) => void; onCancel: () => void; onAdd: (r: Range) => Promise<void>;
}) {
  const [pick, setPick] = useState<{ a: number; b: number; done: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const starts = useMemo(() => {
    const out: number[] = [];
    words.forEach((w, i) => { const p = words[i - 1]; if (!p || /[.!?]$/.test(p.text.trim()) || w.t0 - p.t1 > SENTENCE_GAP) out.push(i); });
    return out;
  }, [words]);
  const inClip = useCallback((w: WhisperWord) => w.t1 > clip.start && w.t0 < clip.end && !isCut(w, cuts), [clip.start, clip.end, cuts]);

  // Open next to the clip: just before its start, or just after its end.
  useEffect(() => {
    const t = from === 'before' ? clip.start : clip.end;
    let si = starts.findIndex((s) => words[s].t0 >= t - 0.01);
    if (si < 0) si = starts.length - 1;
    if (from === 'before') si = Math.max(0, si - 1);
    boxRef.current?.querySelector(`[data-ps="${si}"]`)?.scrollIntoView({ block: from === 'before' ? 'end' : 'start' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const lo = pick ? Math.min(pick.a, pick.b) : -1;
  const hi = pick ? Math.max(pick.a, pick.b) : -1;
  const range = pick ? wordsRange(words, lo, hi, { start: 0, end: Number.MAX_SAFE_INTEGER }) : null;
  const onClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest('[data-pi]') as HTMLElement | null;
    if (!el) return;
    const i = Number(el.dataset.pi);
    setPick((p) => (!p || p.done ? { a: i, b: i, done: false } : { a: p.a, b: i, done: true }));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-start justify-between gap-2 border-y border-border bg-panel px-3 py-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-text">Add a section</p>
          <p className="text-[11px] text-text-muted">{!pick ? 'Tap the first word of the part you want.' : !pick.done ? 'Now tap its last word.' : 'Tap another word to start over.'}</p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Close add section" className="rounded p-1 text-text-muted hover:text-text"><X className="h-4 w-4" /></button>
      </div>
      <div ref={boxRef} onClick={onClick} className="min-h-0 flex-1 select-none overflow-y-auto overscroll-contain px-3 py-2 text-sm leading-7">
        {starts.map((s, si) => {
          const e = (starts[si + 1] ?? words.length) - 1;
          const overlaps = pick && lo <= e && hi >= s;
          return <PickSentence key={s} si={si} words={words} s={s} e={e} lo={overlaps ? lo : -1} hi={overlaps ? hi : -1} inClip={inClip} />;
        })}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-2 gap-y-1.5 border-t border-border bg-panel px-3 py-2">
        <span className="min-w-0 basis-full text-[11px] tabular-nums text-text-muted">
          {range ? `${fmtTime(range.start)}–${fmtTime(range.end)} · ${(range.end - range.start).toFixed(1)} s` : 'Nothing picked yet'}
        </span>
        {onPlay && <button type="button" disabled={!range} onClick={() => range && onPlay(range.start, range.end)}
          className="flex items-center gap-1 rounded-lg bg-panel-light px-2.5 py-1.5 text-xs font-medium text-text hover:bg-white/10 disabled:opacity-40"><Play className="h-3.5 w-3.5" /> Play</button>}
        <button type="button" disabled={!range || busy} onClick={async () => { if (!range) return; setBusy(true); try { await onAdd(range); } finally { setBusy(false); } }}
          className="flex items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-40">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add to clip
        </button>
      </div>
    </div>
  );
}

const PickSentence = memo(function PickSentence({ si, words, s, e, lo, hi, inClip }: {
  si: number; words: WhisperWord[]; s: number; e: number; lo: number; hi: number; inClip: (w: WhisperWord) => boolean;
}) {
  const spans: React.ReactNode[] = [];
  for (let i = s; i <= e; i++) {
    const w = words[i];
    const picked = i >= lo && i <= hi && lo >= 0;
    spans.push(
      <span key={i} data-pi={i} className={cn('cursor-pointer rounded px-[3px] py-[2px] hover:bg-white/[0.08]',
        picked ? 'bg-accent/25 text-text ring-1 ring-accent/50' : inClip(w) ? 'text-text-dim' : 'text-text')}>{w.text.trim()}</span>, ' ',
    );
  }
  return (
    <p data-ps={si} className="mb-2 [content-visibility:auto] [contain-intrinsic-size:auto_56px]">
      <span className="mr-1.5 select-none text-[11px] tabular-nums text-text-dim">{fmtTime(words[s].t0)}</span>
      {inClip(words[s]) && inClip(words[e]) && <span className="mr-1.5 select-none rounded bg-panel-light px-1 text-[10px] text-text-dim">In clip</span>}
      {spans}
    </p>
  );
});

/** The words themselves. Re-renders only when words, cuts, selection or search change. */
const WordsView = memo(function WordsView({ flat, sentenceStarts, segments, cuts, captionCuts, autoCuts, sel, matches, showCut, gaps, clipStart, showSpeakers, names, keywords, emojiOf, onSpeaker, onGap, skips, onPutBack }: {
  flat: WhisperWord[]; sentenceStarts: number[]; segments: Array<{ speaker: number; first: number; last: number }>;
  cuts: Range[]; captionCuts: Range[]; autoCuts: Range[]; sel: readonly [number, number] | null; matches: Set<number> | null; showCut: boolean;
  gaps: Gap[]; clipStart: number; showSpeakers: boolean; names: string[]; keywords: Set<string>; emojiOf: Map<string, string>;
  onSpeaker: (seg: number, el: HTMLElement) => void; onGap: (g: Gap, el: HTMLElement) => void;
  skips: Range[]; onPutBack: (r: Range) => void;
}) {
  const gapAfter = new Map(gaps.map((g) => [g.after, g]));
  const sentence = (si: number) => {
    const s = sentenceStarts[si];
    const end = sentenceStarts[si + 1] ?? flat.length;
    const spans: React.ReactNode[] = [];
    const prev = flat[s - 1];
    const skip = prev && skips.find((r) => r.start < flat[s].t0 && r.end > prev.t1);
    if (skip) {
      spans.push(
        <span key={`skip${s}`} className="my-2 flex select-none items-center gap-2 text-[11px] text-text-dim">
          <span className="h-px flex-1 bg-border-light" />
          <span className="tabular-nums">{fmtTime(skip.end - skip.start)} skipped</span>
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => onPutBack(skip)}
            className="rounded-md px-1.5 py-0.5 text-text-muted ring-1 ring-border hover:text-text hover:ring-border-light">Put back</button>
          <span className="h-px flex-1 bg-border-light" />
        </span>,
      );
    }
    for (let i = s; i < end; i++) {
      const w = flat[i];
      const mine = isCut(w, cuts);
      const auto = !mine && isCut(w, autoCuts);
      const cut = mine || auto;
      if (cut && !showCut) continue;
      const hidden = !cut && isCut(w, captionCuts);
      const selected = !!sel && i >= sel[0] && i <= sel[1];
      const key = normWord(w.text);
      const emoji = emojiOf.get(key);
      spans.push(
        <span key={i} data-i={i}
          title={auto ? 'Removed automatically (filler or silence). Turn off “Remove silences” to keep it.' : mine ? 'Removed from the video. Click it to restore.' : hidden ? 'Not in the captions. Click it to show it again.' : undefined}
          className={cn('cursor-pointer rounded px-[3px] py-[2px] transition-colors hover:bg-white/[0.08]',
            mine ? 'text-text-dim line-through decoration-error/70' : auto ? 'bg-error/10 text-text-dim line-through decoration-error/60' : hidden ? 'text-text-dim underline decoration-dotted decoration-text-dim underline-offset-4' : keywords.has(key) ? 'font-semibold text-accent' : 'text-text',
            selected && 'bg-accent/25 text-text ring-1 ring-accent/50 hover:bg-accent/25', matches?.has(i) && !selected && 'bg-amber-400/25 text-amber-100')}>
          {w.text.trim()}{emoji && <span className="ml-0.5 text-[13px]">{emoji}</span>}
        </span>, <span key={`sp${i}`} className="px-[2px]"> </span>,
      );
      if (i + 1 >= flat.length) continue;
      if (showCut) {
        const a = w.t1, b = flat[i + 1].t0;
        if (skips.some((r) => r.start < b && r.end > a)) continue;
        const removed = b - a > 0.1 ? autoCuts.reduce((sum, r) => sum + Math.max(0, Math.min(b, r.end) - Math.max(a, r.start)), 0) : 0;
        if (removed >= 0.15) {
          spans.push(<span key={`s${i}`} title={`${removed.toFixed(1)} s of silence removed automatically`} className="mx-0.5 select-none rounded-md bg-error/15 px-1.5 py-0.5 text-[11px] tabular-nums text-error/80 line-through">{removed.toFixed(3)}s</span>, ' ');
          continue;
        }
      }
      const g = gapAfter.get(i);
      if (g) {
        spans.push(
          <button key={`g${i}`} type="button" title={`${g.length.toFixed(3)} s pause. Click for options.`} aria-label={`${g.length.toFixed(3)} second pause`}
            onPointerDown={(e) => e.stopPropagation()} onClick={(e) => onGap(g, e.currentTarget)}
            className="mx-0.5 select-none rounded-md bg-panel-light px-1.5 py-0.5 align-baseline text-[11px] tabular-nums text-text-muted ring-1 ring-border hover:text-text hover:ring-border-light">
            {g.length.toFixed(3)}s
          </button>, ' ',
        );
      }
    }
    return <span key={s} data-s={si} className="cursor-pointer rounded">{spans}</span>;
  };

  return (
    <>
      {segments.map((g, k) => {
        const sentencesHere: React.ReactNode[] = [];
        for (let si = g.first; si <= g.last; si++) sentencesHere.push(sentence(si));
        const label = names[g.speaker]?.trim() || `Speaker ${g.speaker + 1}`;
        return (
          <div key={sentenceStarts[g.first]} className="mb-3">
            <div className="flex items-center gap-2">
              {showSpeakers && (
                <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => onSpeaker(k, e.currentTarget)}
                  title="Change or rename this speaker"
                  className={cn('-ml-1 rounded-md px-1 text-xs font-semibold hover:bg-white/[0.07]', SPEAKER_TEXT[g.speaker] ?? 'text-text-muted')}>{label}</button>
              )}
              <span className="select-none text-[11px] tabular-nums text-text-dim">{fmtTime(flat[sentenceStarts[g.first]].t0 - clipStart)}</span>
            </div>
            <p className="mt-0.5">{sentencesHere}</p>
          </div>
        );
      })}
    </>
  );
});
