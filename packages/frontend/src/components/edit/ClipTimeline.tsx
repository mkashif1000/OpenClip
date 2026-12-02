/**
 * Per-clip timeline.
 *
 * Layout (top → bottom):
 *   ┌─ B-roll lane ─────────────────────────────────┐
 *   ├─ Title lane (read-only, spans the clip)  ────┤
 *   ├─ Music lane (read-only, spans the clip)  ────┤
 *   ├─ Logo lane (read-only, spans the clip)   ────┤
 *   └─ Source strip + draggable trim handles   ────┘
 *
 * The rail spans wider than the current clip range (clip ± pad) so the trim
 * handles can drag outward to *extend* the clip — not just shrink it. The
 * Source strip is positioned inside the rail at the actual clip range, and
 * the trim handles live at its left/right edges.
 *
 * The playhead handle is draggable for fine scrubbing; clicking anywhere on
 * the source strip seeks. B-roll chips can be moved (body drag) or resized
 * (edge drag).
 */

import { LIB_DRAG, getLibraryAdder } from '@/lib/libraryAdd';
import { sfxDurSec, sfxLabel, sfxSyncSec } from '@/lib/sfxSounds';
import { AudioLines } from 'lucide-react';
import { timeToSeconds } from '@viral-clipper/shared/utils';
import { BROLL_TRANSITION_SEC, resolveOut, transitionSec } from '@viral-clipper/shared/rendering/brollFx';
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Playhead } from '@/lib/playhead';
import { Plus, Trash2, RefreshCw, Music as MusicIcon, Image as ImageIcon, Type, Maximize2, Eye, EyeOff, Volume2, VolumeX, Film, Captions as CaptionsIcon, Clapperboard, HelpCircle } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { hookOptionsFrom } from '@/lib/hookOptions';
import { hookEndSec } from '@viral-clipper/shared/rendering/hook';
import type { LaneId } from '@/lib/laneToggles';
import type { ClipData, ClipBroll } from '@/types';
import type { WhisperWord } from '@/services/whisperService';
import { cn } from '@/lib/cn';
import { MAX_BROLL_TRACKS, nearestGap, rowBounds } from '@/lib/brollTimeline';

interface Props {
  clip: ClipData;
  /** Live playhead (absolute source seconds). Only the needle follows it, so playback never re-renders the tracks. */
  playhead: Playhead;
  cutRanges?: Array<{ start: number; end: number }>;
  selectedBrollId: string | null;
  onSelectBroll: (id: string | null) => void;
  onSeek: (sec: number) => void;
  onTrim: (start: number, end: number) => void;
  onBrollChange: (brolls: ClipBroll[]) => void;
  onBrollAdd: () => void;
  /** Switch whole lanes off/on for this clip (kept, just not shown or exported). */
  onLanesChange?: (off: NonNullable<NonNullable<ClipData['edits']>['lanesOff']>) => void;
  /** Blob URLs of B-roll files by fileId, for thumbnails on the pieces. */
  brollUrls?: Record<string, string>;
  /** Real loudness of the clip's audio (0–1 bins), when known. */
  audioPeaks?: number[] | null;
  /** Sound effects lane: select (opens Sounds) and move by dragging. */
  selectedSfxId?: string | null;
  onSelectSfx?: (id: string | null) => void;
  onSfxChange?: (sfx: NonNullable<ClipData['edits']>['sfx']) => void;
  videoDurationSec?: number;
  /** The title's on-screen range (absolute source seconds) and a setter: makes the title bar resizable. */
  titleRange?: { start: number; end: number } | null;
  onTitleRange?: (r: { start: number; end: number }) => void;
  /** The music's range (absolute source seconds), its fades, and a setter: makes the music bar resizable. */
  musicRange?: { start: number; end: number } | null;
  musicFades?: { fadeIn?: number; fadeOut?: number };
  onMusicRange?: (r: { start: number; end: number }) => void;
  /** Replace a B-roll piece, a placed sound or the music, keeping its timing and settings. */
  onReplace?: (kind: 'broll' | 'sfx' | 'music', id?: string) => void;
  /** Tapping the title bar: open the tool that edits the title. */
  onOpenTitle?: () => void;
  /** Tapping the music bar: open the music settings. */
  onOpenMusic?: () => void;
  /** Music track filename, when one is selected on the project. */
  musicLabel?: string | null;
  /** Display only. Logo filename, when one is configured on the project. */
  logoLabel?: string | null;
  /** The active title (custom override or clip.title) — for the title lane. */
  titleLabel?: string | null;
  /** Optional word timestamps used to draw a lightweight speech waveform. */
  transcriptWords?: WhisperWord[] | null;
}

type DragKind =
  | { type: 'trim-start' }
  | { type: 'trim-end' }
  | { type: 'broll-move'; id: string; grabOffset: number }
  | { type: 'broll-resize-l'; id: string }
  | { type: 'broll-resize-r'; id: string }
  | { type: 'scrub' }
  | { type: 'pan'; startClientX: number; startCenter: number; startSpan: number }
  | null;

const MIN_BROLL_LEN = 0.5;
const MIN_CLIP_LEN = 1.0;

export const ClipTimeline = memo(function ClipTimeline({
  clip, playhead, cutRanges, selectedBrollId, onSelectBroll, selectedSfxId, onSelectSfx, onSfxChange,
  onSeek, onTrim, onBrollChange, onBrollAdd, videoDurationSec, onLanesChange, brollUrls, audioPeaks,
  musicLabel, logoLabel, titleLabel, transcriptWords, onOpenTitle, onOpenMusic,
  titleRange, onTitleRange, musicRange, musicFades, onMusicRange, onReplace,
}: Props) {
  const railRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragKind>(null);

  // Trim edits are buffered locally while dragging and committed ONCE on
  // pointer-up. Committing per pointermove wrote to the store + IndexedDB on
  // every mouse move — visibly janky — and re-derived the rail window from
  // the moving clip range, so the rail rescaled under the cursor (the
  // "behaves weirdly at the edges" feedback loop).
  const [pendingTrim, setPendingTrim] = useState<{ s: number; e: number } | null>(null);
  const pendingTrimRef = useRef<{ s: number; e: number } | null>(null);
  const setPending = (v: { s: number; e: number } | null) => {
    pendingTrimRef.current = v;
    setPendingTrim(v);
  };

  const clipStart = pendingTrim?.s ?? clip.start_time;
  const clipEnd = pendingTrim?.e ?? clip.end_time;
  const clipDur = Math.max(clipEnd - clipStart, 0.001);

  // ─── Zoomable rail window ──────────────────────────────────────────
  // The rail is defined by a `zoom` factor (1 = fit-clip-with-padding,
  // higher = zoomed in) and a `focalSec` anchor (the source second that
  // sits at the rail's horizontal center). Mouse-wheel zooms toward the
  // cursor position; the +/- buttons keep the focal stable.
  //
  // Both reset on clip change. If the clip is trimmed BEYOND the current
  // window we widen the zoom so the strip is always visible (auto-fit-out).
  const MIN_ZOOM = 0.25;
  const MAX_ZOOM = 30;
  const [zoom, setZoom] = useState(1);
  const [focalSec, setFocalSec] = useState<number | null>(null);

  // The rail's base window is FROZEN to the clip range at selection time.
  // Deriving it from the live clip range meant every trim-drag move rescaled
  // the rail under the cursor — the coordinate system the drag was mapping
  // through — producing runaway / erratic edge drags.
  const anchorRef = useRef({ start: clip.start_time, end: clip.end_time });
  // After a trim is let go, the timeline re-anchors on the clip's new start.
  if (!drag && (anchorRef.current.start !== clip.start_time || anchorRef.current.end !== clip.end_time)) anchorRef.current = { start: clip.start_time, end: clip.end_time };
  const lastClipIdRef = useRef(clip.clip_id);
  if (lastClipIdRef.current !== clip.clip_id) {
    // Re-freeze the anchor synchronously on clip change (no one-frame flicker).
    lastClipIdRef.current = clip.clip_id;
    anchorRef.current = { start: clip.start_time, end: clip.end_time };
  }
  useEffect(() => {
    // Reset view state (zoom/pan/buffered-trim) when the selected clip changes.
    setZoom(1);
    setFocalSec(null);
    setPending(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.clip_id]);

  // ─── Cuts removed from the rail (like Descript) ─────────────────────
  // Rail positions are in "display seconds": source time with every cut
  // taken out, so the kept pieces sit side by side. "Show cuts" brings the
  // removed parts back as red regions.
  const [showCuts, setShowCuts] = useState(false);
  const cutKey = JSON.stringify(cutRanges ?? []);
  const cuts = useMemo(() => {
    if (showCuts) return [] as Array<{ start: number; end: number }>;
    const list = [...(cutRanges ?? [])].filter((c) => c.end > c.start).sort((a, b) => a.start - b.start);
    const merged: Array<{ start: number; end: number }> = [];
    for (const c of list) {
      const last = merged[merged.length - 1];
      if (last && c.start <= last.end) last.end = Math.max(last.end, c.end); else merged.push({ ...c });
    }
    return merged;
  }, [cutKey, showCuts]); // eslint-disable-line react-hooks/exhaustive-deps
  const W = useCallback((t: number) => {
    let d = t;
    for (const c of cuts) { if (t <= c.start) break; d -= Math.min(t, c.end) - c.start; }
    return d;
  }, [cuts]);
  const Winv = useCallback((d: number) => {
    let t = d;
    for (const c of cuts) { if (t < c.start) break; t += c.end - c.start; }
    return t;
  }, [cuts]);
  const clipStartRef = useRef(clip.start_time);
  clipStartRef.current = clip.start_time;
  const warpRef = useRef({ W, Winv });
  warpRef.current = { W, Winv };
  const videoDurD = videoDurationSec != null ? W(videoDurationSec) : undefined;

  const trimmingStartRef = useRef(false);
  const anchorDur = Math.max(W(anchorRef.current.end) - W(anchorRef.current.start), 0.001);
  // Like CapCut: the clip fills the timeline, with a sliver either side to grab the trim handles.
  const basePad = Math.max(0.3, anchorDur * 0.015);
  const baseStart = Math.max(0, W(anchorRef.current.start) - basePad);
  const baseEnd = Math.min(
    videoDurD ?? W(anchorRef.current.end) + basePad,
    W(anchorRef.current.end) + basePad,
  );
  const baseSpan = Math.max(0.001, baseEnd - baseStart);
  const baseStartRef = useRef(baseStart); baseStartRef.current = baseStart;
  const baseEndRef = useRef(baseEnd); baseEndRef.current = videoDurD != null ? Math.min(videoDurD, baseEnd) : baseEnd;
  const baseSpanRef = useRef(baseSpan); baseSpanRef.current = baseSpan;
  const zoomRef = useRef(zoom); zoomRef.current = zoom;

  // Like a normal editor: the timeline starts at the clip's start on the
  // left and never scrolls before it (except while dragging the start handle
  // to make the clip longer). Zoomed out, the empty space is on the right.
  const span = baseSpan / zoom;
  // The sliver before/after the clip (to grab the trim handles) is a small
  // part of the VIEW, so zooming in never fills half the timeline with
  // empty space before the clip.
  const edgePad = (forSpan: number) => Math.min(basePad, forSpan * 0.03);
  const clipStartD = W(anchorRef.current.start), clipEndD = W(anchorRef.current.end);
  const edgesRef = useRef({ s: clipStartD, e: clipEndD, pad: basePad, dur: videoDurD });
  edgesRef.current = { s: clipStartD, e: clipEndD, pad: basePad, dur: videoDurD };
  const minStart = trimmingStartRef.current ? Math.max(0, baseStart - 60) : Math.max(0, clipStartD - edgePad(span));
  const endLimit = Math.min(videoDurD ?? Infinity, clipEndD + edgePad(span));
  const maxStart = Math.max(minStart, endLimit - span);
  const center = focalSec ?? minStart + span / 2;
  const railStart = Math.min(maxStart, Math.max(minStart, center - span / 2));
  const railEnd = railStart + span;
  const railSpan = Math.max(railEnd - railStart, 0.001);

  // Clamp a pan target (a window centre) to the allowed scroll range.
  const clampCenter = useCallback((c: number, forSpan: number) => {
    const ed = edgesRef.current;
    const pad = Math.min(ed.pad, forSpan * 0.03);
    const lo = (trimmingStartRef.current ? Math.max(0, baseStartRef.current - 60) : Math.max(0, ed.s - pad));
    const hi = Math.max(lo, Math.min(ed.dur ?? Infinity, ed.e + pad) - forSpan);
    return Math.min(hi, Math.max(lo, c - forSpan / 2)) + forSpan / 2;
  }, []);

  /** Zoom keeping one moment still: the left edge for the buttons, the cursor for the wheel. */
  const zoomAround = useCallback((nextZoom: number, anchorD: number, anchorFrac: number) => {
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    const ns = baseSpanRef.current / z;
    setZoom(z);
    setFocalSec(clampCenterRef.current(anchorD - anchorFrac * ns + ns / 2, ns));
  }, []);
  const fitTimeline = useCallback(() => {
    setZoom(1);
    setFocalSec(null);
  }, []);

  // Wheel-to-zoom. Bound on the OUTER timeline card so wheel over the lanes
  // / header / time labels all prevent page scroll equally.
  //
  // CRITICAL: the listener is attached ONCE on mount. railStart / railSpan
  // are read via refs from inside the callback. A previous version put them
  // in the effect deps which caused the listener to tear down + re-attach
  // on every zoom step — a wheel event landing during that gap escaped to
  // the page, exactly the symptom the user reported.
  //
  // Sensitivity scales with deltaMode so Mac trackpads (mode 0 = pixels,
  // many small deltas) and traditional mouse wheels (mode 1 = lines, few
  // large deltas) feel equally controlled. exp() gives smooth ratio-
  // preserving zoom.
  const containerRef = useRef<HTMLDivElement>(null);
  const railStartRef = useRef(railStart);
  const railSpanRef = useRef(railSpan);
  const centerRef = useRef(center);
  const clampCenterRef = useRef(clampCenter);
  railStartRef.current = railStart;
  railSpanRef.current = railSpan;
  centerRef.current = center;
  clampCenterRef.current = clampCenter;
  const zoomAroundRef = useRef(zoomAround); zoomAroundRef.current = zoomAround;
  useEffect(() => {
    const el = containerRef.current;
    const rail = railRef.current;
    if (!el || !rail) return;
    const onWheel = (e: WheelEvent) => {
      // A short timeline scrolls its lanes with the wheel; Ctrl (or ⌘) + wheel zooms.
      const sc = el.closest('[data-tl-scroll]') as HTMLElement | null;
      const vertical = Math.abs(e.deltaY) >= Math.abs(e.deltaX);
      if (sc && sc.scrollHeight > sc.clientHeight + 2 && vertical && !e.shiftKey && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = rail.getBoundingClientRect();
      // Horizontal wheel / trackpad swipe / Shift+wheel = PAN. Everything
      // else = zoom toward the cursor.
      const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (horizontal || e.shiftKey) {
        const delta = horizontal ? e.deltaX : e.deltaY;
        const px = e.deltaMode === 0 ? delta : delta * 30;
        const dSec = (px / Math.max(rect.width, 1)) * railSpanRef.current;
        setFocalSec(clampCenterRef.current(centerRef.current + dSec, railSpanRef.current));
        return;
      }
      const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
      const cursorTime = railStartRef.current + (x / Math.max(rect.width, 1)) * railSpanRef.current;
      const sensitivity = e.deltaMode === 0 ? 0.0035 : 0.18;
      const factor = Math.exp(-e.deltaY * sensitivity);
      zoomAroundRef.current(zoomRef.current * factor, cursorTime, x / Math.max(rect.width, 1));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const pxToSec = useCallback((px: number): number => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return Winv(railStart);
    return Winv(railStart + (px / rect.width) * railSpan);
  }, [railStart, railSpan, Winv]);
  const secToPct = useCallback((sec: number): number => {
    return ((W(sec) - railStart) / railSpan) * 100;
  }, [railStart, railSpan, W]);

  /** Clamp a [startPct,endPct] span into the visible 0–100 window.
   *  Returns null when fully off-screen — chips must never bleed outside. */
  const clampRange = (startPct: number, endPct: number) => {
    const left = Math.max(0, startPct);
    const right = Math.min(100, endPct);
    return right - left <= 0 ? null : { left, width: right - left };
  };

  // ─── Adaptive time ruler ────────────────────────────────────────────
  // Pick a tick step that yields ~5–10 labels for the current zoom.
  const TICK_STEPS = [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
  const tickStep = TICK_STEPS.find((s) => railSpan / s <= 10) ?? 600;
  // The ruler counts from the clip's start (0s), in time after cuts.
  const originD = W(clip.start_time);
  const ticks: number[] = [];
  for (let t = Math.ceil((railStart - originD) / tickStep) * tickStep; t <= railEnd - originD + 1e-6; t += tickStep) {
    ticks.push(Number(t.toFixed(3)));
  }
  const tickPct = (t: number) => ((originD + t - railStart) / railSpan) * 100;
  const fmtTick = (t: number): string => {
    if (t < 0) return `-${fmtTick(-t)}`;
    if (t >= 60) {
      const m = Math.floor(t / 60);
      const s = t - m * 60;
      return `${m}:${s < 10 ? '0' : ''}${Number.isInteger(s) ? s : s.toFixed(1)}`;
    }
    return Number.isInteger(t) ? `${t}s` : `${t.toFixed(2).replace(/0$/, '')}s`;
  };

  const brolls = clip.edits?.brolls ?? [];
  const waveform = useMemo(() => {
    const count = 64;
    const bins = Array.from({ length: count }, () => 0);
    for (const word of transcriptWords ?? []) {
      if (word.t1 <= clip.start_time || word.t0 >= clip.end_time) continue;
      const at = Math.max(0, Math.min(0.999, (word.t0 - clip.start_time) / clipDur));
      const end = Math.max(at, Math.min(0.999, (word.t1 - clip.start_time) / clipDur));
      const from = Math.floor(at * count);
      const to = Math.min(count - 1, Math.ceil(end * count));
      for (let i = from; i <= to; i++) bins[i] += 1;
    }
    const max = Math.max(...bins, 1);
    return bins.map((v, i) => 0.18 + (v / max) * 0.72 + ((i * 17) % 7) / 100);
  }, [transcriptWords, clip.start_time, clipDur]);

  // Live values read INSIDE the once-bound pointer handlers via refs, so the
  // drag listener never re-subscribes mid-drag (re-subscribing dropped pointer
  // events → the erratic edge behavior). The opposite trim edge / b-roll clamps
  // use the COMMITTED clip bounds, which are stable across a single drag.
  const brollsRef = useRef(brolls); brollsRef.current = brolls;
  const lanesOff = clip.edits?.lanesOff ?? {};
  const toggleLane = onLanesChange ? (id: LaneId) => onLanesChange({ ...lanesOff, [id]: !lanesOff[id] || undefined }) : undefined;
  // Markers on the ruler: where the opening card ends and when the title goes away.
  const exp = useStyleStore((st) => st.styles.export);
  const titleShow = useStyleStore((st) => st.styles.title.show_seconds);
  const hookOpts = hookOptionsFrom(exp);
  const markers: Array<{ t: number; label: string }> = [];
  if (hookOpts) markers.push({ t: clip.start_time + hookEndSec(clip.entries ?? [], clip.start_time, hookOpts), label: 'Card ends' });
  if (titleShow && !hookOpts && !clip.edits?.titleRange) markers.push({ t: clip.start_time + titleShow, label: 'Title ends' });
  const markersRef = useRef(markers); markersRef.current = markers;
  // Snapping: playhead, clip edges, other pieces, word starts and markers.
  const [snapPct, setSnapPct] = useState<number | null>(null);
  const wordsRef = useRef(transcriptWords); wordsRef.current = transcriptWords;
  const snapTargets = (exclude?: string): number[] => {
    const out = [playhead.get(), clipStartRef.current, clip.end_time, ...markersRef.current.map((m) => m.t)];
    for (const b of brollsRef.current) if (b.id !== exclude) out.push(b.startSec, b.endSec);
    for (const w of wordsRef.current ?? []) if (w.t0 >= clip.start_time && w.t0 <= clip.end_time) out.push(w.t0);
    return out;
  };
  const snapRef = useRef(snapTargets); snapRef.current = snapTargets;
  // Rows in use, plus one empty row to drag into (up to MAX_BROLL_TRACKS).
  const [dropHint, setDropHint] = useState(false);
  // An empty row on top (to stack a piece above) appears only while a piece is being dragged.
  // Only once the piece is held (a moment) or actually moved, so a plain click doesn't add a row.
  const [lifted, setLifted] = useState(false);
  useEffect(() => {
    if (drag?.type !== 'broll-move') { setLifted(false); return; }
    const t = window.setTimeout(() => setLifted(true), 300);
    let x0: number | null = null, y0 = 0;
    const onMove = (e: PointerEvent) => {
      if (x0 == null) { x0 = e.clientX; y0 = e.clientY; return; }
      if (Math.hypot(e.clientX - x0, e.clientY - y0) > 4) setLifted(true);
    };
    window.addEventListener('pointermove', onMove);
    return () => { window.clearTimeout(t); window.removeEventListener('pointermove', onMove); };
  }, [drag?.type]);
  const stacking = (drag?.type === 'broll-move' && lifted) || dropHint;
  const laneCount = Math.min(MAX_BROLL_TRACKS, Math.max(1, Math.max(-1, ...brolls.map((b) => b.track ?? 0)) + (stacking ? 2 : 1)));
  const laneCountRef = useRef(laneCount); laneCountRef.current = laneCount;
  const lanesRef = useRef<HTMLDivElement>(null);
  const committedRef = useRef({ s: clip.start_time, e: clip.end_time });
  committedRef.current = { s: clip.start_time, e: clip.end_time };
  const videoDurRef = useRef(videoDurationSec); videoDurRef.current = videoDurationSec;
  const cbRef = useRef({ onTrim, onBrollChange, onSeek });
  cbRef.current = { onTrim, onBrollChange, onSeek };

  // ─── Global pointer handlers while dragging (bound ONCE per drag) ────
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const rect = railRef.current?.getBoundingClientRect();
      if (!rect) return;
      const rStart = railStartRef.current;
      const rSpan = railSpanRef.current;
      const rawX = e.clientX - rect.left;
      const x = Math.max(0, Math.min(rect.width, rawX));
      const tNowRaw = warpRef.current.Winv(rStart + (x / rect.width) * rSpan);
      const thr = (8 / Math.max(1, rect.width)) * rSpan;
      const snap = (t: number, exclude?: string): number => {
        const { W: w } = warpRef.current;
        let best = t, bd = thr;
        for (const c of snapRef.current(exclude)) { const d = Math.abs(w(c) - w(t)); if (d < bd) { bd = d; best = c; } }
        setSnapPct(best !== t ? ((w(best) - rStart) / rSpan) * 100 : null);
        return best;
      };
      const tNow = drag.type === 'scrub' || drag.type === 'pan' || drag.type === 'broll-move' ? tNowRaw
        : drag.type === 'broll-resize-l' || drag.type === 'broll-resize-r' ? snap(tNowRaw, drag.id) : snap(tNowRaw);

      // Edge auto-pan: dragging past the rail edge scrolls the window.
      if (drag.type !== 'pan' && (rawX < 0 || rawX > rect.width)) {
        const dir = rawX < 0 ? -1 : 1;
        setFocalSec(clampCenterRef.current(centerRef.current + dir * rSpan * 0.03, rSpan));
      }

      if (drag.type === 'pan') {
        const dxPx = e.clientX - drag.startClientX;
        const dSec = -(dxPx / Math.max(rect.width, 1)) * drag.startSpan;
        setFocalSec(clampCenterRef.current(drag.startCenter + dSec, drag.startSpan));
        return;
      }
      if (drag.type === 'scrub') { cbRef.current.onSeek(tNow); return; }

      const cm = committedRef.current;
      if (drag.type === 'trim-start') {
        const maxStart = Math.max(0, cm.e - MIN_CLIP_LEN);
        setPending({ s: Math.max(0, Math.min(maxStart, tNow)), e: cm.e });
        return;
      }
      if (drag.type === 'trim-end') {
        const minEnd = cm.s + MIN_CLIP_LEN;
        const max = videoDurRef.current ?? cm.e + 3600;
        setPending({ s: cm.s, e: Math.max(minEnd, Math.min(max, tNow)) });
        return;
      }
      // B-roll variants all carry an `id`
      if (drag.type !== 'broll-move' && drag.type !== 'broll-resize-l' && drag.type !== 'broll-resize-r') return;
      const list = brollsRef.current;
      const b = list.find((x) => x.id === drag.id);
      if (!b) return;
      const len = b.endSec - b.startSec;
      // Rows: a piece never overlaps another in its own row. Moving can drop
      // it into another row (pointer height) and past other pieces there.
      let track = b.track ?? 0;
      let nextStart = b.startSec;
      let nextEnd = b.endSec;
      if (drag.type === 'broll-move') {
        const lanes = lanesRef.current;
        const n = laneCountRef.current;
        if (lanes && n > 1) {
          const r = lanes.getBoundingClientRect();
          const idx = Math.max(0, Math.min(n - 1, Math.floor(((e.clientY - r.top) / Math.max(1, r.height)) * n)));
          track = n - 1 - idx;
        }
        let want = tNow - drag.grabOffset;
        const s1 = snap(want, b.id);
        if (s1 !== want) want = s1; else want = snap(want + len, b.id) - len;
        let at = nearestGap(list, b.id, track, want, len, cm.s, cm.e);
        if (at == null) { track = b.track ?? 0; at = nearestGap(list, b.id, track, want, len, cm.s, cm.e) ?? b.startSec; }
        nextStart = at;
        nextEnd = nextStart + len;
      } else {
        const [lo, hi] = rowBounds(list, b, cm.s, cm.e);
        if (drag.type === 'broll-resize-l') nextStart = Math.max(lo, Math.min(b.endSec - MIN_BROLL_LEN, tNow));
        else nextEnd = Math.max(b.startSec + MIN_BROLL_LEN, Math.min(hi, tNow));
      }
      cbRef.current.onBrollChange(
        list.map((x) => (x.id === b.id ? { ...x, startSec: nextStart, endSec: nextEnd, track } : x)),
      );
    };
    const onUp = () => {
      // Commit a buffered trim exactly once, on release.
      const p = pendingTrimRef.current;
      if (p && (drag.type === 'trim-start' || drag.type === 'trim-end')) {
        cbRef.current.onTrim(p.s, p.e);
        setPending(null);
      }
      setDrag(null);
      setSnapPct(null);
      trimmingStartRef.current = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    document.body.style.userSelect = 'none';
    document.body.style.cursor =
      drag.type === 'scrub' || drag.type === 'pan' ? 'grabbing'
      : drag.type.startsWith('broll-resize') || drag.type.startsWith('trim') ? 'ew-resize'
      : 'grabbing';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
    // Bound once per drag — reads live geometry/callbacks from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);

  // The needle and the time readout are moved directly (no React render):
  // during playback this runs ~12 times a second, and re-rendering every
  // track each time is what made the editor stutter on slow laptops.
  const needleRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const needleTimeRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  useEffect(() => {
    const paint = () => {
      const t = playhead.get();
      const dt = warpRef.current.W(t);
      const pct = ((dt - railStartRef.current) / railSpanRef.current) * 100;
      const el = needleRef.current;
      if (el) {
        el.style.display = pct >= -0.5 && pct <= 100.5 ? '' : 'none';
        el.style.left = `${Math.max(0, Math.min(100, pct))}%`;
      }
      const rel = Math.max(0, dt - warpRef.current.W(clipStartRef.current));
      if (readoutRef.current) readoutRef.current.textContent = `▶ ${rel.toFixed(2)}s`;
      if (needleTimeRef.current) needleTimeRef.current.textContent = `${Math.floor(rel / 60)}:${(rel % 60).toFixed(1).padStart(4, '0')}`;
      // Auto-follow: when the playhead leaves the zoomed view, pan so it
      // re-enters at 25% from the edge, like every desktop editor.
      if (!dragRef.current) {
        const span = railSpanRef.current;
        if (pct > 100.5) setFocalSec(clampCenterRef.current(dt + span * 0.25, span));
        else if (pct < -0.5) setFocalSec(clampCenterRef.current(dt - span * 0.25, span));
      }
    };
    paint();
    return playhead.subscribe(paint);
  }, [playhead, railStart, railSpan, W]);

  // Click on rail to seek (when not dragging).
  const onSourceClick = (e: React.MouseEvent) => {
    if (drag) return;
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSeek(pxToSec(e.clientX - rect.left));
  };

  // Drag a title/music bar: ends change its length, the middle moves it, a tap opens its tool.
  const [liveRange, setLiveRange] = useState<{ lane: 'title' | 'music'; start: number; end: number } | null>(null);
  const startRangeDrag = (
    lane: 'title' | 'music', part: 'l' | 'r' | 'body', e: React.PointerEvent,
    r: { start: number; end: number }, commit: (r: { start: number; end: number }) => void, onTap?: () => void,
  ) => {
    e.preventDefault();
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x0 = e.clientX;
    const MIN = Math.min(0.3, clip.duration);
    let moved = false, next = r;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) <= 3) return;
      moved = true;
      const dD = ((ev.clientX - x0) / rect.width) * railSpan;
      const snapTo = (t: number) => {
        // Snap to the clip ends and the playhead when close (8px).
        const tol = (8 / rect.width) * railSpan;
        for (const c of [clip.start_time, clip.end_time, playhead.get()]) if (Math.abs(W(c) - W(t)) < tol) return c;
        return t;
      };
      if (part === 'l') next = { start: Math.min(r.end - MIN, Math.max(clip.start_time, snapTo(Winv(W(r.start) + dD)))), end: r.end };
      else if (part === 'r') next = { start: r.start, end: Math.max(r.start + MIN, Math.min(clip.end_time, snapTo(Winv(W(r.end) + dD)))) };
      else {
        const len = r.end - r.start;
        const s0 = Math.max(clip.start_time, Math.min(clip.end_time - len, Winv(W(r.start) + dD)));
        next = { start: s0, end: s0 + len };
      }
      setLiveRange({ lane, ...next });
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      setLiveRange(null);
      if (moved) commit(next); else onTap?.();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const removeBroll = (id: string) => {
    onBrollChange(brolls.filter((b) => b.id !== id));
    if (selectedBrollId === id) onSelectBroll(null);
  };

  // Strip geometry (the clip range as a percentage of the rail).
  const stripLeft = secToPct(clipStart);
  const stripWidth = secToPct(clipEnd) - stripLeft;
  // Clamped variant for chips/lanes so nothing ever renders outside the rail.
  const stripClamped = clampRange(stripLeft, stripLeft + stripWidth);
  // Title and music bars: their own ranges (live while dragging).
  const titleR = liveRange?.lane === 'title' ? liveRange : titleRange ?? null;
  const musicR = liveRange?.lane === 'music' ? liveRange : musicRange ?? null;
  const titleBar = titleR ? clampRange(secToPct(titleR.start), secToPct(titleR.end)) : stripClamped;
  const musicBar = musicR ? clampRange(secToPct(musicR.start), secToPct(musicR.end)) : stripClamped;
  // Trim-handle positions, clamped into view. When a handle's true position is
  // off-screen it pins to the edge at reduced opacity (drag still works).
  const startHandlePct = Math.max(0, Math.min(100, stripLeft));
  const endHandlePct = Math.max(0, Math.min(100, stripLeft + stripWidth));
  const startHandleOff = stripLeft < 0 || stripLeft > 100;
  const endHandleOff = stripLeft + stripWidth < 0 || stripLeft + stripWidth > 100;

  return (
    // touch-action: pan-y keeps vertical page scrolling on phones while letting
    // horizontal finger drags (trim, scrub, move B-roll) reach our handlers.
    <div ref={containerRef} className="touch-pan-y select-none px-3 pb-3 pt-2">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-3">
          <span className="text-[13px] font-semibold text-text">
            Timeline
          </span>
          <span className="text-xs tabular-nums text-text-dim" title={showCuts ? 'Length before cuts' : 'Length after cuts'}>
            {(showCuts ? clipDur : Math.max(0, W(clipEnd) - W(clipStart))).toFixed(1)} s
          </span>
        </div>
        <div className="flex items-center gap-1">
          {(cutRanges?.length ?? 0) > 0 && (
            <button type="button" onClick={() => setShowCuts((v) => !v)} aria-pressed={showCuts}
              title={showCuts ? 'Hide the removed parts (pieces join up)' : 'Show the removed parts in red'}
              className={cn('mr-1 h-8 rounded-lg px-2.5 text-xs font-medium ring-1', showCuts ? 'bg-error/10 text-text ring-error/40' : 'text-text-muted ring-white/[0.1] hover:text-text')}>
              {showCuts ? 'Showing cuts' : 'Show cuts'}
            </button>
          )}
          {/* Zoom: a slider (left edge stays put) and Fit. The mouse wheel zooms around the cursor. */}
          <div className="mr-1 flex h-8 items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 ring-1 ring-white/[0.08]">
            <input type="range" min={0} max={1} step={0.01} aria-label="Zoom"
              value={Math.log(zoom / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM)}
              onChange={(e) => zoomAround(MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, Number(e.target.value)), railStart, 0)}
              className="w-20 accent-[var(--color-accent)] sm:w-28" />
            <span className="w-8 text-right text-[11px] tabular-nums text-text-dim">{zoom.toFixed(1)}×</span>
            <button onClick={fitTimeline} title="Fit the whole clip" className="flex items-center gap-1 rounded px-1 text-xs text-text-muted hover:text-text">
              <Maximize2 className="h-3 w-3" /> Fit
            </button>
          </div>
          <button
            onClick={onBrollAdd}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add B-roll
          </button>
        </div>
      </div>

      <div ref={railRef} className="relative select-none sm:ml-[86px]"
        onPointerDownCapture={(e) => {
          // A click on empty timeline space clears the selected B-roll piece or sound.
          const t = e.target as HTMLElement;
          if (t.closest('[data-item],button,[role=button],input,[data-role=resize]')) return;
          if (selectedBrollId) onSelectBroll(null);
          if (selectedSfxId) onSelectSfx?.(null);
        }}>
        {/* ─── Time ruler (click/drag to seek) ─────────────────────── */}
           <div
          className="relative h-5 mb-1 cursor-pointer"
          onPointerDown={(e) => {
            e.preventDefault();
            const rect = railRef.current?.getBoundingClientRect();
            if (!rect) return;
            onSeek(pxToSec(e.clientX - rect.left));
            setDrag({ type: 'scrub' });
          }}
        >
          <div className="absolute inset-x-0 bottom-0 h-px bg-white/10" />
          {markers.map((m) => {
            const pct = secToPct(m.t);
            if (pct < 0 || pct > 100) return null;
            return <div key={m.label} title={m.label} className="pointer-events-none absolute inset-y-0 z-[5] flex items-start" style={{ left: `${pct}%` }}>
              <div className="h-full w-px bg-sky-400/80" /><span className="ml-0.5 rounded-sm bg-sky-500/80 px-1 text-[8px] font-semibold leading-3 text-white">{m.label}</span>
            </div>;
          })}
          {ticks.map((t) => {
            const pct = tickPct(t);
            if (pct < 0 || pct > 100) return null;
            return (
              <div key={t} className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center pointer-events-none" style={{ left: `${pct}%` }}>
                {/* Before the clip starts there's no time to read (it's outside the clip). */}
                <span className={cn('text-[8px] text-text-dim font-mono leading-none mb-0.5', t < -1e-6 && 'invisible')}>{fmtTick(t)}</span>
                <div className="w-px h-1.5 bg-white/25" />
              </div>
            );
          })}
        </div>

        {/* ─── B-roll rows (top row shows on top) ───────────────────── */}
        <div ref={lanesRef} className={cn('mb-1.5 space-y-1 rounded-lg', dropHint && 'outline-2 outline-dashed outline-accent/70')}
          onDragOver={(e) => { if (e.dataTransfer.types.includes(LIB_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropHint(true); } }}
          onDragLeave={() => setDropHint(false)}
          onDrop={(e) => {
            const id = e.dataTransfer.getData(LIB_DRAG);
            setDropHint(false);
            if (!id) return;
            e.preventDefault();
            const rect = railRef.current?.getBoundingClientRect();
            const at = rect ? pxToSec(e.clientX - rect.left) : undefined;
            void (async () => {
              const { loadLibrary } = await import('@/services/brollLibrary');
              const it = (await loadLibrary()).find((x) => x.id === id);
              const add = getLibraryAdder();
              if (it && add) await add(it, at);
            })();
          }}>
          {Array.from({ length: laneCount }, (_, i) => laneCount - 1 - i).map((track) => (
        <div key={track} className={cn('relative h-9 rounded-lg bg-white/4 border border-white/8', lanesOff.broll && 'opacity-40')}>
          <LaneLabel icon={Film} name={track === 0 ? 'B-roll' : `B-roll ${track + 1}`} off={!!lanesOff.broll} onToggle={track === 0 && toggleLane ? () => toggleLane('broll') : undefined} />
          {brolls.filter((b) => (b.track ?? 0) === track).map((b) => {
            const rawLeft = secToPct(b.startSec);
            const rawRight = secToPct(b.endSec);
            const c = clampRange(rawLeft, rawRight);
            if (!c) return null; // fully outside the visible window
            const { left, width } = c;
            const selected = b.id === selectedBrollId;
            return (
              <div
                key={b.id}
                data-item="broll"
                className={cn(
                  'absolute top-0 bottom-0 group/chip rounded-md border cursor-grab active:cursor-grabbing transition-colors',
                  selected
                    ? 'bg-accent/30 border-accent border-2 shadow-[0_0_0_2px_rgba(255,212,59,0.35)] z-10'
                    : 'bg-white/15 border-white/25 hover:bg-white/20',
                )}
                style={{ left: `${left}%`, width: `${Math.max(0.5, width)}%` }}
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).dataset.role === 'resize') return;
                  e.preventDefault();
                  onSelectBroll(b.id);
                  const rect = railRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  const x = e.clientX - rect.left;
                  setDrag({ type: 'broll-move', id: b.id, grabOffset: pxToSec(x) - b.startSec });
                }}
              >
                <div data-role="resize" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onSelectBroll(b.id); setDrag({ type: 'broll-resize-l', id: b.id }); }} className="absolute left-0 top-0 bottom-0 w-3 sm:w-1.5 cursor-ew-resize bg-white/30 hover:bg-white/60 rounded-l-md" />
                <div data-role="resize" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onSelectBroll(b.id); setDrag({ type: 'broll-resize-r', id: b.id }); }} className="absolute right-0 top-0 bottom-0 w-3 sm:w-1.5 cursor-ew-resize bg-white/30 hover:bg-white/60 rounded-r-md" />
                {/* In / out animation wedges */}
                {(b.transition ?? 'fade') !== 'cut' && <span className="pointer-events-none absolute inset-y-0 left-0 rounded-l-md bg-gradient-to-r from-sky-400/50 to-transparent"
                  style={{ width: `${Math.min(45, (transitionSec(b.transition) / Math.max(0.1, b.endSec - b.startSec)) * 100)}%` }} title={`In: ${b.transition ?? 'fade'}`} />}
                {resolveOut(b.transition, b.transitionOut) !== 'cut' && <span className="pointer-events-none absolute inset-y-0 right-0 rounded-r-md bg-gradient-to-l from-sky-400/50 to-transparent"
                  style={{ width: `${Math.min(45, (BROLL_TRANSITION_SEC / Math.max(0.1, b.endSec - b.startSec)) * 100)}%` }} />}
                {brollUrls?.[b.fileId] && b.kind !== 'scene' && (
                  b.kind === 'image'
                    ? <img src={brollUrls[b.fileId]} alt="" draggable={false} className="pointer-events-none absolute inset-y-0.5 left-1.5 aspect-square h-[calc(100%-4px)] rounded object-cover" />
                    : <video src={brollUrls[b.fileId]} muted preload="metadata" className="pointer-events-none absolute inset-y-0.5 left-1.5 aspect-square h-[calc(100%-4px)] rounded object-cover" />
                )}
                <div className={cn('absolute inset-0 flex items-center gap-1 pr-2 pointer-events-none', brollUrls?.[b.fileId] && b.kind !== 'scene' ? 'pl-10' : 'pl-2')}>
                  <span className="text-xs text-text font-medium truncate">{b.label || 'B-roll'}</span>
                  <span className="text-xs text-text-muted font-mono ml-auto">{(b.endSec - b.startSec).toFixed(1)}s</span>
                </div>
                {selected && onReplace && (
                  <button type="button" data-role="resize"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => { e.stopPropagation(); onReplace('broll', b.id); }}
                    className="absolute -top-1.5 right-4 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-white text-black shadow ring-1 ring-black/30 hover:bg-accent"
                    title="Replace (keeps timing and settings)" aria-label={`Replace ${b.label || 'B-roll'}`}
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                  </button>
                )}
                {selected && (
                  <button
                    onClick={(e) => { e.stopPropagation(); removeBroll(b.id); }}
                    className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-error/90 text-white flex items-center justify-center opacity-0 group-hover/chip:opacity-100 z-10"
                    title="Remove B-roll"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            );
          })}
          {!brolls.length && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-text-dim">
              No B-roll yet. Press Add B-roll, or drag a picture or video from your library.
            </div>
          )}
          {!!brolls.length && !brolls.some((b) => (b.track ?? 0) === track) && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg border border-dashed border-accent/50 text-[11px] text-accent">Drop here to stack it on top</div>
          )}
        </div>
          ))}
        </div>

        {/* ─── Sound effects: drag to move, tap to edit (volume, fades) ─── */}
        {(clip.edits?.sfx?.length ?? 0) > 0 && (
          <div className={cn('relative mb-1.5 h-7 rounded-lg border border-white/8 bg-white/[.02]', lanesOff.sfx && 'opacity-40')} aria-label="Sound effects">
            <LaneLabel icon={AudioLines} name="Sounds" kind="mute" off={!!lanesOff.sfx} onToggle={toggleLane ? () => toggleLane('sfx') : undefined} />
            {(clip.edits?.sfx ?? []).map((s) => {
              const sync = sfxSyncSec(s.sound), dur = sfxDurSec(s.sound);
              const left = secToPct(s.at - sync), right = secToPct(s.at - sync + dur);
              if (right < 0 || left > 100) return null;
              const w = Math.max(2.4, right - left);
              const fi = Math.min(1, (s.fadeIn ?? 0) / dur) * 100, fo = Math.min(1, (s.fadeOut ?? 0) / dur) * 100;
              const on = selectedSfxId === s.id;
              return (
                <Fragment key={s.id}>
                <div role="button" tabIndex={0} title={`${sfxLabel(s.sound)}${s.brollId ? ' · moves with its B-roll' : ''} · drag to move, tap to edit`}
                  className={cn('absolute top-0.5 bottom-0.5 cursor-grab overflow-hidden rounded-md border text-[10px] active:cursor-grabbing',
                    on ? 'border-accent bg-amber-500/35 text-white' : 'border-amber-400/40 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30')}
                  style={{ left: `${Math.max(0, left)}%`, width: `${w}%`, touchAction: 'none' }}
                  onPointerDown={(e) => {
                    e.preventDefault(); e.stopPropagation();
                    onSelectSfx?.(s.id);
                    const rect = railRef.current?.getBoundingClientRect();
                    if (!rect || !onSfxChange) return;
                    const x0 = e.clientX, at0 = s.at;
                    const el = e.currentTarget;
                    let moved = false, next = at0;
                    const move = (ev: PointerEvent) => {
                      const dD = ((ev.clientX - x0) / rect.width) * railSpan;
                      if (Math.abs(ev.clientX - x0) > 3) moved = true;
                      next = Math.min(clip.end_time, Math.max(clip.start_time, Winv(W(at0) + dD)));
                      el.style.left = `${Math.max(0, secToPct(next - sync))}%`;
                    };
                    const up = () => {
                      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
                      // Moving a template sound by hand unlinks it from its B-roll piece.
                      if (moved) onSfxChange((clip.edits?.sfx ?? []).map((x) => (x.id === s.id ? { ...x, at: next, brollId: undefined, edge: undefined } : x)));
                    };
                    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
                  }}>
                  {/* Fade ramps */}
                  {fi > 0 && <span className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-black/50 to-transparent" style={{ width: `${fi}%` }} />}
                  {fo > 0 && <span className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-black/50 to-transparent" style={{ width: `${fo}%` }} />}
                  <span className="pointer-events-none relative flex h-full items-center gap-1 truncate px-1">
                    <AudioLines className="h-3 w-3 shrink-0" />{sfxLabel(s.sound)}
                  </span>
                </div>
                {on && onReplace && (
                  <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onReplace('sfx', s.id); }}
                    className="absolute -top-1.5 z-20 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full bg-white text-black shadow ring-1 ring-black/30 hover:bg-accent"
                    style={{ left: `${Math.min(100, Math.max(0, left) + w)}%` }}
                    title="Replace (keeps timing, volume and fades)" aria-label={`Replace ${sfxLabel(s.sound)}`}>
                    <RefreshCw className="h-2.5 w-2.5" />
                  </button>
                )}
                </Fragment>
              );
            })}
          </div>
        )}

        {/* ─── Captions: one block per line (tap to jump there) ─── */}
        {(clip.entries?.length ?? 0) > 0 && (
          <div className={cn('relative mb-1.5 h-6', lanesOff.captions && 'opacity-40')}>
          <LaneLabel icon={CaptionsIcon} name="Captions" off={!!lanesOff.captions} onToggle={toggleLane ? () => toggleLane('captions') : undefined} />
          <div className="relative h-full overflow-hidden rounded-lg border border-white/8 bg-white/[.02]" aria-label="Captions">
            {(clip.entries ?? []).map((en, k) => {
              const a = timeToSeconds(en.start), b2 = timeToSeconds(en.end);
              const l = secToPct(Math.max(a, clip.start_time)), rr = secToPct(Math.min(b2, clip.end_time));
              if (rr < 0 || l > 100 || rr <= l) return null;
              return <button key={k} type="button" onClick={() => onSeek(Math.max(a, clip.start_time))} title={en.text}
                className="absolute top-0.5 bottom-0.5 overflow-hidden rounded bg-violet-500/25 px-1 text-left text-[10px] leading-5 text-violet-100 ring-1 ring-violet-400/30 hover:bg-violet-500/40"
                style={{ left: `${Math.max(0, l)}%`, width: `${Math.max(0.3, rr - Math.max(0, l))}%` }}><span className="block truncate">{en.text}</span></button>;
            })}
          </div>
          </div>
        )}

        {/* ─── Read-only display lanes (Title / Music / Logo) ─────── */}
        <DisplayLane
          icon={Type}
          label={titleLabel || 'Title'}
          leftPct={titleBar?.left ?? 0}
          widthPct={titleBar?.width ?? 0}
          tone="bg-white/8 border-white/15 text-text"
          empty={!titleLabel || !titleBar}
          sub={titleR && onTitleRange ? `${(titleR.end - titleR.start).toFixed(1)}s` : undefined}
          onPartDown={titleR && onTitleRange ? (part, e) => startRangeDrag('title', part, e, titleR, onTitleRange, onOpenTitle) : undefined}
          lane={<LaneLabel icon={Type} name="Title" off={!!lanesOff.title} onToggle={toggleLane ? () => toggleLane('title') : undefined} />}
          off={!!lanesOff.title}
          onOpen={onOpenTitle}
          openLabel="Edit the title"
        />
        {/* Music and logo lanes only appear once they're set (Templates → Brand),
            so a new user isn't greeted by empty "no music" rows. */}
        {musicLabel && <DisplayLane
          icon={MusicIcon}
          label={musicLabel}
          leftPct={musicBar?.left ?? 0}
          widthPct={musicBar?.width ?? 0}
          tone="bg-white/6 border-white/12 text-text-muted"
          empty={!musicBar}
          sub={musicR && onMusicRange ? `${(musicR.end - musicR.start).toFixed(1)}s` : undefined}
          fadeInPct={musicR && musicFades?.fadeIn ? Math.min(50, (musicFades.fadeIn / Math.max(0.1, musicR.end - musicR.start)) * 100) : undefined}
          fadeOutPct={musicR && musicFades?.fadeOut ? Math.min(50, (musicFades.fadeOut / Math.max(0.1, musicR.end - musicR.start)) * 100) : undefined}
          onPartDown={musicR && onMusicRange ? (part, e) => startRangeDrag('music', part, e, musicR, onMusicRange, onOpenMusic) : undefined}
          onReplace={onReplace ? () => onReplace('music') : undefined}
          lane={<LaneLabel icon={MusicIcon} name="Music" kind="mute" off={!!lanesOff.music} onToggle={toggleLane ? () => toggleLane('music') : undefined} />}
          off={!!lanesOff.music}
          onOpen={onOpenMusic}
          openLabel="Change the music"
        />}
        {logoLabel && <DisplayLane
          icon={ImageIcon}
          label={logoLabel}
          leftPct={stripClamped?.left ?? 0}
          widthPct={stripClamped?.width ?? 0}
          tone="bg-white/6 border-white/12 text-text-muted"
          empty={!stripClamped}
          lane={<LaneLabel icon={ImageIcon} name="Logo" />}
        />}

        {/* ─── Source strip (rail-wide background + clip strip + handles) ───
            All horizontal positions are clamped into the 0–100% window, so
            nothing can slide outside the card no matter the zoom/pan. */}
        <div className="relative h-11 mt-1 rounded-lg bg-white/3 border border-white/6">
          <LaneLabel icon={Clapperboard} name="Video" />
          {/* Out-of-clip rail — also the drag-to-pan surface */}
          <div className="absolute inset-0 rounded-lg overflow-hidden">
            <div
              className="absolute inset-0 cursor-grab active:cursor-grabbing bg-[repeating-linear-gradient(45deg,transparent_0_3px,rgba(255,255,255,0.04)_3px_6px)]"
              title="Drag to pan the timeline"
              onPointerDown={(e) => {
                e.preventDefault();
                setDrag({ type: 'pan', startClientX: e.clientX, startCenter: center, startSpan: railSpan });
              }}
            />
          </div>

          {/* The actual clip strip (clamped into view) */}
          {stripClamped && (
            <div
              className={cn(
                'absolute top-0 bottom-0 z-10 bg-white/12 border-y-2 border-white/40 cursor-pointer overflow-hidden',
                !startHandleOff && 'border-l-2 rounded-l-md',
                !endHandleOff && 'border-r-2 rounded-r-md',
              )}
              style={{ left: `${stripClamped.left}%`, width: `${Math.max(0.5, stripClamped.width)}%` }}
              onClick={onSourceClick}
            >
              <div className="absolute inset-x-0 bottom-1 top-1 opacity-60 pointer-events-none" aria-hidden>
                {/* Only the visible slice of the clip, so zooming in shows detail instead of squashing the whole clip into view. */}
                <PeaksCanvas peaks={audioPeaks?.length ? audioPeaks : waveform}
                  from={stripWidth > 0 ? (stripClamped.left - stripLeft) / stripWidth : 0}
                  to={stripWidth > 0 ? (stripClamped.left + stripClamped.width - stripLeft) / stripWidth : 1} />
              </div>
              <div className="absolute inset-0 flex items-center px-2 pointer-events-none">
                <span className="rounded bg-black/40 px-1 text-[10px] text-text-muted font-medium">Video</span>
              </div>
            </div>
          )}

          {/* Cut overlays (user-disabled words) — clamped inside the active clip strip so cursor never flips to grab */}
          {/* Cuts hidden: a thin seam where two kept pieces meet. */}
          {stripClamped && !showCuts && cuts.map((r, i) => {
            const at = secToPct(r.start);
            if (at <= stripClamped.left || at >= stripClamped.left + stripClamped.width) return null;
            return <div key={`seam${i}`} title={`${(r.end - r.start).toFixed(1)}s cut`} className="pointer-events-none absolute top-0 bottom-0 z-[15] w-[2px] -translate-x-1/2 bg-black/70" style={{ left: `${at}%` }} />;
          })}
          {stripClamped && showCuts && (cutRanges ?? []).map((r, i) => {
            const left = Math.max(stripClamped.left, secToPct(r.start));
            const right = Math.min(stripClamped.left + stripClamped.width, secToPct(r.end));
            if (right - left <= 0) return null;
            return (
              <div
                key={i}
                className="absolute top-0 bottom-0 z-[15] bg-error/25 border-l border-r border-error/40 pointer-events-none cursor-pointer"
                style={{ left: `${left}%`, width: `${right - left}%` }}
              />
            );
          })}

          {/* Trim handles — pinned to the rail edge (dimmed) when their true
              position is outside the visible window */}
          <div
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); trimmingStartRef.current = true; setDrag({ type: 'trim-start' }); }}
            title="Drag to extend or shrink the start"
            className={cn(
              'absolute top-0 bottom-0 w-3 cursor-ew-resize bg-white hover:bg-accent-hover rounded-l-md z-20 shadow-soft flex items-center justify-center',
              startHandleOff && 'opacity-40',
            )}
            style={
              startHandleOff
                ? (startHandlePct >= 100 ? { right: 0 } : { left: 0 })
                : { left: `${startHandlePct}%`, transform: 'translateX(-50%)' }
            }
          >
            <div className="w-px h-4 bg-black/30" />
            {drag?.type === 'trim-start' && <div className="absolute -top-6 left-1/2 -translate-x-1/2 text-xs font-mono text-black whitespace-nowrap bg-white px-1 py-px rounded">
              {clipStart.toFixed(1)}s
            </div>}
          </div>
          <div
            onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setDrag({ type: 'trim-end' }); }}
            title="Drag to extend or shrink the end"
            className={cn(
              'absolute top-0 bottom-0 w-3 cursor-ew-resize bg-white hover:bg-accent-hover rounded-r-md z-20 shadow-soft flex items-center justify-center',
              endHandleOff && 'opacity-40',
            )}
            style={
              endHandleOff
                ? (endHandlePct >= 100 ? { right: 0 } : { left: 0 })
                : { left: `${endHandlePct}%`, transform: 'translateX(-50%)' }
            }
          >
            <div className="w-px h-4 bg-black/30" />
            {drag?.type === 'trim-end' && <div className="absolute -top-6 left-1/2 -translate-x-1/2 text-xs font-mono text-black whitespace-nowrap bg-white px-1 py-px rounded">
              {clipEnd.toFixed(1)}s
            </div>}
          </div>
        </div>

        {snapPct != null && drag && <div className="pointer-events-none absolute top-0 bottom-0 z-40 w-px bg-accent shadow-[0_0_6px_rgba(255,212,59,0.8)]" style={{ left: `${snapPct}%` }} />}
        {/* ─── Playhead (draggable for scrubbing) ─────────────────── */}
        {(
          <div
            ref={needleRef}
            className="absolute top-0 bottom-0 w-px bg-white pointer-events-none z-30"
            style={{ boxShadow: '0 0 10px rgba(255,255,255,0.55)' }}
          >
            <div
              onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setDrag({ type: 'scrub' }); }}
              className="absolute -top-1.5 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white shadow-soft cursor-grab active:cursor-grabbing pointer-events-auto ring-2 ring-black/30"
              title="Drag to scrub"
            />
            <span ref={needleTimeRef} className="pointer-events-none absolute -top-2 left-2.5 rounded bg-white px-1 text-[10px] font-semibold tabular-nums leading-4 text-black" />
          </div>
        )}
      </div>

      {/* Footer: where the clip sits in the video, the playhead, and the shortcuts */}
      <div className="mt-2 flex items-center justify-between gap-3 text-xs text-text-dim sm:ml-[86px]">
        <span className="tabular-nums" title="Where this clip sits in the full video">From {clipStart.toFixed(1)} to {clipEnd.toFixed(1)} s of the video</span>
        <span ref={readoutRef} className="tabular-nums text-text-muted" />
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded px-1 hover:text-text [&::-webkit-details-marker]:hidden" title="Shortcuts"><HelpCircle className="h-3.5 w-3.5" /> Shortcuts</summary>
          <div className="absolute bottom-full right-0 z-40 mb-1 w-64 rounded-lg bg-panel p-3 text-[11px] leading-5 text-text-muted shadow-xl ring-1 ring-white/10">
            <p><b className="text-text">Space</b> play / pause</p>
            <p><b className="text-text">S</b> split the selected B-roll at the playhead</p>
            <p><b className="text-text">Delete</b> remove the selected B-roll or sound</p>
            <p><b className="text-text">Ctrl+C / Ctrl+V</b> copy, paste at the playhead</p>
            <p><b className="text-text">Wheel</b> zoom · <b className="text-text">Shift+wheel</b> pan · drag the background to pan</p>
            <p>Pieces snap to the playhead, words, markers and each other.</p>
          </div>
        </details>
      </div>
    </div>
  );
});

/** Compact display lane — a single chip spanning the clip range. */
function DisplayLane({
  icon: Icon, label, leftPct, widthPct, tone, empty, lane, off, onOpen, openLabel, onPartDown, fadeInPct, fadeOutPct, sub, onReplace,
}: {
  /** Drag the ends to change the length, the middle to move it (a tap still opens). */
  onPartDown?: (part: 'l' | 'r' | 'body', e: React.PointerEvent) => void;
  /** Fade ramps drawn on the bar, as % of the bar. */
  fadeInPct?: number;
  fadeOutPct?: number;
  /** Small text after the label (e.g. the length). */
  sub?: string;
  /** A small replace button on the bar. */
  onReplace?: () => void;
  /** Tapping the bar opens the tool that edits it. */
  onOpen?: () => void;
  openLabel?: string;
  lane?: React.ReactNode;
  off?: boolean;
  icon: React.ElementType;
  label: string;
  leftPct: number;
  widthPct: number;
  tone: string;
  empty?: boolean;
}) {
  return (
    <div className={cn('relative h-6 mb-1', off && 'opacity-40')}>
    {lane}
    <div className="relative h-full rounded-md bg-white/2 border border-white/6 overflow-hidden">
      {!empty && (
        <div
          role={onOpen ? 'button' : undefined}
          tabIndex={onOpen ? 0 : undefined}
          title={openLabel}
          aria-label={openLabel ? `${openLabel}: ${label}` : undefined}
          onClick={onPartDown ? undefined : onOpen}
          onPointerDown={onPartDown ? (e) => onPartDown('body', e) : undefined}
          onKeyDown={onOpen ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } } : undefined}
          className={cn('absolute top-0 bottom-0 overflow-hidden rounded border flex items-center gap-1.5 px-2', tone, onPartDown && 'px-3 cursor-grab active:cursor-grabbing', onOpen && !onPartDown && 'cursor-pointer', onOpen && 'hover:brightness-125 hover:border-white/40 focus-visible:outline focus-visible:outline-accent')}
          style={{ left: `${leftPct}%`, width: `${Math.max(0.5, widthPct)}%`, touchAction: onPartDown ? 'none' : undefined }}
        >
          {!!fadeInPct && <span className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-black/55 to-transparent" style={{ width: `${fadeInPct}%` }} />}
          {!!fadeOutPct && <span className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-black/55 to-transparent" style={{ width: `${fadeOutPct}%` }} />}
          <Icon className="relative w-2.5 h-2.5 shrink-0" strokeWidth={2} />
          <span className="relative text-xs font-medium truncate">{label}</span>
          {sub && <span className="relative ml-auto shrink-0 font-mono text-[10px] opacity-70">{sub}</span>}
          {onReplace && (
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onReplace(); }}
              className={cn('relative shrink-0 rounded p-0.5 text-text-muted hover:bg-white/15 hover:text-text', !sub && 'ml-auto')}
              title="Replace (keeps timing, fades and volume)" aria-label={`Replace ${label}`}>
              <RefreshCw className="h-3 w-3" />
            </button>
          )}
          {onPartDown && <>
            <div data-role="resize" aria-hidden onPointerDown={(e) => { e.stopPropagation(); onPartDown('l', e); }}
              className="absolute left-0 top-0 bottom-0 w-3 sm:w-1.5 cursor-ew-resize bg-white/25 hover:bg-white/60" />
            <div data-role="resize" aria-hidden onPointerDown={(e) => { e.stopPropagation(); onPartDown('r', e); }}
              className="absolute right-0 top-0 bottom-0 w-3 sm:w-1.5 cursor-ew-resize bg-white/25 hover:bg-white/60" />
          </>}
        </div>
      )}
      {empty && (
        <div
          role={onOpen ? 'button' : undefined}
          tabIndex={onOpen ? 0 : undefined}
          title={openLabel}
          onClick={onOpen}
          onKeyDown={onOpen ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } } : undefined}
          className={cn('absolute inset-0 flex items-center pl-2', onOpen && 'cursor-pointer hover:bg-white/5')}
        >
          <Icon className="w-2.5 h-2.5 text-text-dim mr-1.5 shrink-0" strokeWidth={1.5} />
          <span className="text-xs text-text-dim italic">{label}</span>
        </div>
      )}
    </div>
    </div>
  );
}

/** The name of a timeline lane, left of it, with an on/off switch where it makes sense. */
function LaneLabel({ icon: Icon, name, off, kind, onToggle }: {
  icon: React.ElementType; name: string; off?: boolean; kind?: 'eye' | 'mute'; onToggle?: () => void;
}) {
  const OnIcon = kind === 'mute' ? Volume2 : Eye, OffIcon = kind === 'mute' ? VolumeX : EyeOff;
  return (
    <div className="absolute right-full top-0 mr-2 hidden h-full w-[78px] items-center gap-1 sm:flex">
      <Icon className={cn('h-3 w-3 shrink-0', off ? 'text-text-dim/50' : 'text-text-dim')} />
      <span className={cn('min-w-0 flex-1 truncate text-[10px] font-medium', off ? 'text-text-dim/50 line-through' : 'text-text-muted')}>{name}</span>
      {onToggle && (
        <button type="button" onClick={onToggle} aria-pressed={!off} title={off ? `Turn ${name} back on` : kind === 'mute' ? `Mute ${name} (preview and export)` : `Hide ${name} (preview and export)`}
          className={cn('rounded p-0.5 hover:bg-white/10', off ? 'text-warning' : 'text-text-dim hover:text-text')}>
          {off ? <OffIcon className="h-3 w-3" /> : <OnIcon className="h-3 w-3" />}
        </button>
      )}
    </div>
  );
}

/** The audio's loudness bars for the part of the clip in view (`from`–`to`, 0–1 of the clip). */
function PeaksCanvas({ peaks, from, to }: { peaks: number[]; from: number; to: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const c = ref.current; if (!c || !w || !peaks.length) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const h = c.clientHeight || 30;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    const a = Math.max(0, Math.min(1, from)) * peaks.length, b = Math.max(0, Math.min(1, to)) * peaks.length;
    const span = Math.max(1e-6, b - a);
    // About one bar every 4 px; each bar takes the loudest bin it covers.
    const bars = Math.max(1, Math.floor(w / 4));
    const bw = w / bars;
    for (let i = 0; i < bars; i++) {
      const s0 = a + (i / bars) * span, s1 = a + ((i + 1) / bars) * span;
      let v = 0;
      for (let k = Math.floor(s0); k <= Math.min(peaks.length - 1, Math.ceil(s1) - 1); k++) v = Math.max(v, peaks[k] ?? 0);
      if (s1 - s0 < 1) v = peaks[Math.min(peaks.length - 1, Math.floor(s0))] ?? 0;
      const bh = Math.max(2, v * 0.9 * h);
      const x = i * bw + bw * 0.15;
      const r = Math.min(1.5, (bw * 0.7) / 2);
      ctx.beginPath();
      ctx.roundRect(x, (h - bh) / 2, Math.max(1, bw * 0.7), bh, r);
      ctx.fill();
    }
  }, [peaks, from, to, w]);
  return <canvas ref={ref} className="block h-full w-full" />;
}
