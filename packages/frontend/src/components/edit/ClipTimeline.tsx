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
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Playhead } from '@/lib/playhead';
import { Plus, Trash2, Music as MusicIcon, Image as ImageIcon, Type, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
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
  /** Sound effects lane: select (opens Sounds) and move by dragging. */
  selectedSfxId?: string | null;
  onSelectSfx?: (id: string | null) => void;
  onSfxChange?: (sfx: NonNullable<ClipData['edits']>['sfx']) => void;
  videoDurationSec?: number;
  /** Display only. Music track filename, when one is selected on the project. */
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
  onSeek, onTrim, onBrollChange, onBrollAdd, videoDurationSec,
  musicLabel, logoLabel, titleLabel, transcriptWords,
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
  const minStart = trimmingStartRef.current ? Math.max(0, baseStart - 60) : baseStart;
  const maxStart = Math.max(minStart, (videoDurD != null ? Math.min(videoDurD, baseEnd) : baseEnd) - span);
  const center = focalSec ?? minStart + span / 2;
  const railStart = Math.min(maxStart, Math.max(minStart, center - span / 2));
  const railEnd = railStart + span;
  const railSpan = Math.max(railEnd - railStart, 0.001);

  // Clamp a pan target (a window centre) to the allowed scroll range.
  const clampCenter = useCallback((c: number, forSpan: number) => {
    const lo = (trimmingStartRef.current ? Math.max(0, baseStartRef.current - 60) : baseStartRef.current);
    const hi = Math.max(lo, baseEndRef.current - forSpan);
    return Math.min(hi, Math.max(lo, c - forSpan / 2)) + forSpan / 2;
  }, []);

  /** Zoom keeping one moment still: the left edge for the buttons, the cursor for the wheel. */
  const zoomAround = useCallback((nextZoom: number, anchorD: number, anchorFrac: number) => {
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    const ns = baseSpanRef.current / z;
    setZoom(z);
    setFocalSec(clampCenterRef.current(anchorD - anchorFrac * ns + ns / 2, ns));
  }, []);
  const zoomBy = useCallback((factor: number) => {
    zoomAround(zoomRef.current * factor, railStartRef.current, 0);
  }, [zoomAround]);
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
  // Rows in use, plus one empty row to drag into (up to MAX_BROLL_TRACKS).
  const laneCount = Math.min(MAX_BROLL_TRACKS, Math.max(1, Math.max(-1, ...brolls.map((b) => b.track ?? 0)) + 2));
  const laneCountRef = useRef(laneCount); laneCountRef.current = laneCount;
  const lanesRef = useRef<HTMLDivElement>(null);
  const [dropHint, setDropHint] = useState(false);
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
      const tNow = warpRef.current.Winv(rStart + (x / rect.width) * rSpan);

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
        const want = tNow - drag.grabOffset;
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
      if (readoutRef.current) readoutRef.current.textContent = `▶ ${Math.max(0, dt - warpRef.current.W(clipStartRef.current)).toFixed(2)}s`;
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

  const removeBroll = (id: string) => {
    onBrollChange(brolls.filter((b) => b.id !== id));
    if (selectedBrollId === id) onSelectBroll(null);
  };

  // Strip geometry (the clip range as a percentage of the rail).
  const stripLeft = secToPct(clipStart);
  const stripWidth = secToPct(clipEnd) - stripLeft;
  // Clamped variant for chips/lanes so nothing ever renders outside the rail.
  const stripClamped = clampRange(stripLeft, stripLeft + stripWidth);
  // Trim-handle positions, clamped into view. When a handle's true position is
  // off-screen it pins to the edge at reduced opacity (drag still works).
  const startHandlePct = Math.max(0, Math.min(100, stripLeft));
  const endHandlePct = Math.max(0, Math.min(100, stripLeft + stripWidth));
  const startHandleOff = stripLeft < 0 || stripLeft > 100;
  const endHandleOff = stripLeft + stripWidth < 0 || stripLeft + stripWidth > 100;

  return (
    // touch-action: pan-y keeps vertical page scrolling on phones while letting
    // horizontal finger drags (trim, scrub, move B-roll) reach our handlers.
    <div ref={containerRef} className="rounded-2xl glass p-3 hairline-top touch-pan-y select-none">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold text-text-dim">
            Timeline
          </span>
          <span className="text-xs text-text-muted font-mono" title={showCuts ? 'Length before cuts' : 'Length after cuts'}>
            {(showCuts ? clipDur : Math.max(0, W(clipEnd) - W(clipStart))).toFixed(1)}s
          </span>
        </div>
        <div className="flex items-center gap-1">
          {(cutRanges?.length ?? 0) > 0 && (
            <button type="button" onClick={() => setShowCuts((v) => !v)} aria-pressed={showCuts}
              title={showCuts ? 'Hide the removed parts (pieces join up)' : 'Show the removed parts in red'}
              className={cn('mr-1 rounded-lg border px-2 py-1 text-[11px]', showCuts ? 'border-error/40 bg-error/15 text-text' : 'border-white/8 bg-white/4 text-text-muted hover:text-text')}>
              {showCuts ? 'Showing cuts' : 'Show cuts'}
            </button>
          )}
          {/* Zoom controls (Premiere-style; mouse wheel on the rail also zooms) */}
          <div className="flex items-center mr-1 rounded-lg bg-white/4 border border-white/8 overflow-hidden">
            <button
              onClick={() => zoomBy(1 / 1.4)}
              title="Zoom out"
              className="px-1.5 py-1 text-text-muted hover:text-text hover:bg-white/8"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <button
              onClick={fitTimeline}
              title="Fit timeline"
              className="px-1.5 py-1 text-text-muted hover:text-text hover:bg-white/8 border-x border-white/8"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
            <button
              onClick={() => zoomBy(1.4)}
              title="Zoom in"
              className="px-1.5 py-1 text-text-muted hover:text-text hover:bg-white/8"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>
          <button
            onClick={onBrollAdd}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/15 text-text text-[13px] font-medium border border-white/10"
          >
            <Plus className="w-3 h-3" />
            B-roll
          </button>
        </div>
      </div>

      <div ref={railRef} className="relative select-none">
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
          {ticks.map((t) => {
            const pct = tickPct(t);
            if (pct < 0 || pct > 100) return null;
            return (
              <div key={t} className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center pointer-events-none" style={{ left: `${pct}%` }}>
                <span className="text-[8px] text-text-dim font-mono leading-none mb-0.5">{fmtTick(t)}</span>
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
        <div key={track} className="relative h-9 rounded-lg bg-white/4 border border-white/8 overflow-hidden">
          {laneCount > 1 && <span className="pointer-events-none absolute left-1 top-0.5 z-0 font-mono text-[9px] text-text-dim/70">{track + 1}</span>}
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
                <div className="absolute inset-0 flex items-center px-2 gap-1 pointer-events-none">
                  <span className="text-xs text-text font-medium truncate">{b.label || 'B-roll'}</span>
                  <span className="text-xs text-text-muted font-mono ml-auto">{(b.endSec - b.startSec).toFixed(1)}s</span>
                </div>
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
              No B-roll yet · tap "+ B-roll"
            </div>
          )}
          {!!brolls.length && !brolls.some((b) => (b.track ?? 0) === track) && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-text-dim">Drag a piece here to stack it on top</div>
          )}
        </div>
          ))}
        </div>

        {/* ─── Sound effects: drag to move, tap to edit (volume, fades) ─── */}
        {(clip.edits?.sfx?.length ?? 0) > 0 && (
          <div className="relative mb-1.5 h-7 rounded-lg border border-white/8 bg-white/[.02]" aria-label="Sound effects">
            {(clip.edits?.sfx ?? []).map((s) => {
              const sync = sfxSyncSec(s.sound), dur = sfxDurSec(s.sound);
              const left = secToPct(s.at - sync), right = secToPct(s.at - sync + dur);
              if (right < 0 || left > 100) return null;
              const w = Math.max(1.2, right - left);
              const fi = Math.min(1, (s.fadeIn ?? 0) / dur) * 100, fo = Math.min(1, (s.fadeOut ?? 0) / dur) * 100;
              const on = selectedSfxId === s.id;
              return (
                <div key={s.id} role="button" tabIndex={0} title={`${sfxLabel(s.sound)}${s.brollId ? ' · moves with its B-roll' : ''} · drag to move, tap to edit`}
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
              );
            })}
          </div>
        )}

        {/* ─── Captions: one block per line (tap to jump there) ─── */}
        {(clip.entries?.length ?? 0) > 0 && (
          <div className="relative mb-1.5 h-6 overflow-hidden rounded-lg border border-white/8 bg-white/[.02]" aria-label="Captions">
            {(clip.entries ?? []).map((en, k) => {
              const a = timeToSeconds(en.start), b2 = timeToSeconds(en.end);
              const l = secToPct(Math.max(a, clip.start_time)), rr = secToPct(Math.min(b2, clip.end_time));
              if (rr < 0 || l > 100 || rr <= l) return null;
              return <button key={k} type="button" onClick={() => onSeek(Math.max(a, clip.start_time))} title={en.text}
                className="absolute top-0.5 bottom-0.5 overflow-hidden rounded bg-violet-500/25 px-1 text-left text-[10px] leading-5 text-violet-100 ring-1 ring-violet-400/30 hover:bg-violet-500/40"
                style={{ left: `${Math.max(0, l)}%`, width: `${Math.max(0.3, rr - Math.max(0, l))}%` }}><span className="block truncate">{en.text}</span></button>;
            })}
          </div>
        )}

        {/* ─── Read-only display lanes (Title / Music / Logo) ─────── */}
        <DisplayLane
          icon={Type}
          label={titleLabel || 'Title'}
          leftPct={stripClamped?.left ?? 0}
          widthPct={stripClamped?.width ?? 0}
          tone="bg-white/8 border-white/15 text-text"
          empty={!titleLabel || !stripClamped}
        />
        {/* Music and logo lanes only appear once they're set (Templates → Brand),
            so a new user isn't greeted by empty "no music" rows. */}
        {musicLabel && <DisplayLane
          icon={MusicIcon}
          label={musicLabel}
          leftPct={stripClamped?.left ?? 0}
          widthPct={stripClamped?.width ?? 0}
          tone="bg-white/6 border-white/12 text-text-muted"
          empty={!stripClamped}
        />}
        {logoLabel && <DisplayLane
          icon={ImageIcon}
          label={logoLabel}
          leftPct={stripClamped?.left ?? 0}
          widthPct={stripClamped?.width ?? 0}
          tone="bg-white/6 border-white/12 text-text-muted"
          empty={!stripClamped}
        />}

        {/* ─── Source strip (rail-wide background + clip strip + handles) ───
            All horizontal positions are clamped into the 0–100% window, so
            nothing can slide outside the card no matter the zoom/pan. */}
        <div className="relative h-11 mt-1 rounded-lg bg-white/3 border border-white/6">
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
              <div className="absolute inset-x-2 bottom-1 top-1 flex items-center gap-px opacity-60 pointer-events-none" aria-hidden>
                {waveform.map((height, i) => <span key={i} className="flex-1 rounded-full bg-white/45" style={{ height: `${height * 80}%` }} />)}
              </div>
              <div className="absolute inset-0 flex items-center px-2 pointer-events-none">
                <span className="text-xs text-text-muted font-medium">Source</span>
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
            <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-xs font-mono text-text-muted whitespace-nowrap bg-black/60 px-1 py-px rounded">
              {clipStart.toFixed(1)}s
            </div>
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
            <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-xs font-mono text-text-muted whitespace-nowrap bg-black/60 px-1 py-px rounded">
              {clipEnd.toFixed(1)}s
            </div>
          </div>
        </div>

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
          </div>
        )}
      </div>

      {/* Footer: clip times + zoom readout + interaction hints */}
      <div className="flex items-center justify-between mt-2 text-xs text-text-dim font-mono">
        <span title="Where this clip sits in the full video">Source {clipStart.toFixed(1)}–{clipEnd.toFixed(1)} s</span>
        <span ref={readoutRef} className="text-text-muted" />
        <span className="hidden sm:inline font-sans text-xs text-text-dim">
          scroll = zoom (Ctrl+scroll when the timeline scrolls) · shift+scroll / drag background = pan
        </span>
        <span>{zoom.toFixed(1)}×</span>
      </div>
    </div>
  );
});

/** Compact display lane — a single chip spanning the clip range. */
function DisplayLane({
  icon: Icon, label, leftPct, widthPct, tone, empty,
}: {
  icon: React.ElementType;
  label: string;
  leftPct: number;
  widthPct: number;
  tone: string;
  empty?: boolean;
}) {
  return (
    <div className="relative h-6 mb-1 rounded-md bg-white/2 border border-white/6 overflow-hidden">
      {!empty && (
        <div
          className={cn('absolute top-0 bottom-0 rounded border flex items-center gap-1.5 px-2', tone)}
          style={{ left: `${leftPct}%`, width: `${Math.max(0.5, widthPct)}%` }}
        >
          <Icon className="w-2.5 h-2.5 shrink-0" strokeWidth={2} />
          <span className="text-xs font-medium truncate">{label}</span>
        </div>
      )}
      {empty && (
        <div className="absolute inset-0 flex items-center pl-2">
          <Icon className="w-2.5 h-2.5 text-text-dim mr-1.5 shrink-0" strokeWidth={1.5} />
          <span className="text-xs text-text-dim italic">{label}</span>
        </div>
      )}
    </div>
  );
}
