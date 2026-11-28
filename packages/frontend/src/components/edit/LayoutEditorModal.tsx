/**
 * Layout Editor Modal.
 *
 * Opens when the user picks a non-Standard layout. Shows the SOURCE video at
 * its native aspect ratio so the user can frame what they actually have,
 * with one draggable+resizable box overlaid per output region.
 *
 *   ┌─ Customize "Split 2" Layout ────────────────────────────┐
 *   │                                                          │
 *   │  ┌──────────── Source video (native aspect) ─────────┐  │
 *   │  │  [Left ⬛  ][ Right ⬛ ]                          │  │
 *   │  │   (draggable boxes shaped to each output region)  │  │
 *   │  └──────────────────────────────────────────────────┘  │
 *   │                                                          │
 *   │  [Reset]                       [Cancel]  [Apply]        │
 *   └──────────────────────────────────────────────────────────┘
 *
 * Each box's aspect ratio is LOCKED to its output region — picked from the
 * layout definition (e.g. for a 9:16 export with Split-2v, each region is
 * 4.5:16 so each crop box on the source is constrained to 4.5:16 aspect).
 *
 * On Apply, the boxes are saved as `clip.edits.regionCrops` and consumed by
 * canvasRenderer + MultiSplitComposition at render / preview time.
 */

import { screenSplitFor } from '@viral-clipper/shared/rendering/geometry';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, RotateCcw, Check, Play, Pause } from 'lucide-react';
import { cn } from '@/lib/cn';

export type EditableLayout = 'fill' | 'pip' | 'screen' | 'gameplay' | 'split-2v' | 'split-2h' | 'split-3' | 'split-4';

export type Rect01 = { x: number; y: number; w: number; h: number };
type RegionDef = { label: string; out: Rect01 };

/**
 * Where each region's default box sits on the SOURCE (its center, 0..1).
 * Two speakers → left and right halves; grids → matching cells; screen +
 * face → full screen on top and the speaker near the center.
 */
function defaultCenters(layout: EditableLayout): Array<{ x: number; y: number }> {
  switch (layout) {
    case 'fill': return [{ x: 0.5, y: 0.45 }];
    case 'pip': return [{ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.45 }];
    case 'screen': return [{ x: 0.5, y: 0.5 }, { x: 0.2, y: 0.8 }];
    case 'gameplay': return [{ x: 0.85, y: 0.2 }, { x: 0.5, y: 0.5 }];
    case 'split-2v':
    case 'split-2h': return [{ x: 0.25, y: 0.45 }, { x: 0.75, y: 0.45 }];
    case 'split-3': return [{ x: 1 / 6, y: 0.45 }, { x: 0.5, y: 0.45 }, { x: 5 / 6, y: 0.45 }];
    case 'split-4': return [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 0.25, y: 0.75 }, { x: 0.75, y: 0.75 }];
  }
}

/** Output regions per layout, in normalized output coords [0,1]. */
function getRegionDefs(layout: EditableLayout, split = 0.32): RegionDef[] {
  switch (layout) {
    case 'fill':
      return [{ label: 'Person', out: { x: 0, y: 0, w: 1, h: 1 } }];
    case 'pip':
      return [
        { label: 'Top (Content)', out: { x: 0, y: 0, w: 1, h: 0.6 } },
        { label: 'Bottom (Speaker)', out: { x: 0, y: 0.6, w: 1, h: 0.4 } },
      ];
    case 'screen':
      return [
        { label: 'Screen', out: { x: 0, y: 0, w: 1, h: split } },
        { label: 'Host camera', out: { x: 0, y: split, w: 1, h: 1 - split } },
      ];
    case 'gameplay':
      return [
        { label: 'Face Cam', out: { x: 0.2, y: 0, w: 0.6, h: 0.35 } },
        { label: 'Main Content', out: { x: 0, y: 0.35, w: 1, h: 0.65 } },
      ];
    case 'split-2v':
      return [
        { label: 'Left', out: { x: 0, y: 0, w: 0.5, h: 1 } },
        { label: 'Right', out: { x: 0.5, y: 0, w: 0.5, h: 1 } },
      ];
    case 'split-2h':
      return [
        { label: 'Top (Speaker 1)', out: { x: 0, y: 0, w: 1, h: 0.5 } },
        { label: 'Bottom (Speaker 2)', out: { x: 0, y: 0.5, w: 1, h: 0.5 } },
      ];
    case 'split-3':
      return [
        { label: 'Top (Speaker 1)', out: { x: 0, y: 0, w: 1, h: 1 / 3 } },
        { label: 'Middle (Speaker 2)', out: { x: 0, y: 1 / 3, w: 1, h: 1 / 3 } },
        { label: 'Bottom (Speaker 3)', out: { x: 0, y: 2 / 3, w: 1, h: 1 / 3 } },
      ];
    case 'split-4':
      return [
        { label: 'Top-Left', out: { x: 0, y: 0, w: 0.5, h: 0.5 } },
        { label: 'Top-Right', out: { x: 0.5, y: 0, w: 0.5, h: 0.5 } },
        { label: 'Bottom-Left', out: { x: 0, y: 0.5, w: 0.5, h: 0.5 } },
        { label: 'Bottom-Right', out: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } },
      ];
  }
}

/** Pixel aspect ratio (w/h) of an output region. */
function regionPxAspect(out: Rect01, outputAspect: number): number {
  // outputAspect = outputW / outputH; region px-w = outputW * out.w; px-h = outputH * out.h.
  return (out.w / out.h) * outputAspect;
}


interface Props {
  open: boolean;
  layout: EditableLayout;
  /** Screen share: height of the screen pane (the camera gets the rest). */
  split?: number;
  /** Boxes can take any shape (screen share: the layout follows the screen box's shape). */
  freeAspect?: boolean;
  /** Source video blob URL (must be readable / decodable). */
  videoUrl: string | null;
  /** Frame to seek to as the preview (usually clip.start_time). */
  previewSec: number;
  /** Source video pixel aspect (width / height). */
  sourceAspect: number;
  /** Output video pixel aspect (width / height). */
  outputAspect: number;
  /** Existing crops to start with, in order. Empty → defaults. */
  initialCrops?: Rect01[];
  /** Clip length in seconds — enables playback looping + the segment timeline. */
  clipDuration?: number;
  /** Existing split time-window (clip-relative seconds). Null/absent = whole clip. */
  initialRange?: { start: number; end: number } | null;
  onApply: (crops: Rect01[], range: { start: number; end: number } | null) => void;
  onClose: () => void;
}

export function LayoutEditorModal({
  open, layout, split, freeAspect, videoUrl, previewSec, sourceAspect, outputAspect,
  initialCrops, clipDuration, initialRange, onApply, onClose,
}: Props) {
  const regions = getRegionDefs(layout, split);
  const targetPxAspects = regions.map((r) => regionPxAspect(r.out, outputAspect));

  // Default box per region: shaped for its region, placed over the matching
  // part of the source, and small enough not to cover its neighbours.
  const centers = defaultCenters(layout);
  const cellSize = layout === 'split-4' ? 0.5 : layout === 'split-3' ? 0.34
    : layout === 'split-2h' || layout === 'split-2v' ? 0.5 : 1;
  const defaultCrop = (i: number): Rect01 => {
    const R = targetPxAspects[i] / sourceAspect; // normalized w / h
    const maxW = cellSize, maxH = layout === 'split-4' ? 0.5 : 1;
    let h = maxH, w = h * R;
    if (w > maxW) { w = maxW; h = w / R; }
    const c = centers[i];
    return { x: Math.max(0, Math.min(1 - w, c.x - w / 2)), y: Math.max(0, Math.min(1 - h, c.y - h / 2)), w, h };
  };

  // Source-normalized w_n / h_n ratios for each region (locks aspect on resize).
  const ratiosWnHn = targetPxAspects.map((a) => a / sourceAspect);

  const [crops, setCrops] = useState<Rect01[]>(() => regions.map((_, i) =>
    initialCrops?.[i] ?? defaultCrop(i),
  ));
  // Screen share: start on the host's camera box (the screen box covers everything).
  const [selected, setSelected] = useState<number>(layout === 'screen' ? 1 : 0);

  // Reseed when the layout or initialCrops list reference changes (modal reopen).
  useEffect(() => {
    if (!open) return;
    setCrops(regions.map((_, i) =>
      initialCrops?.[i] ?? defaultCrop(i),
    ));
    setSelected(layout === 'screen' ? 1 : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, layout]);

  // Video preview: starts paused at previewSec; Play loops the CLIP segment
  // (previewSec → previewSec + clipDuration) so framing can be judged in motion.
  const videoRef = useRef<HTMLVideoElement>(null);
  const dur = Math.max(0.5, clipDuration ?? 0);
  const hasDur = (clipDuration ?? 0) > 0.5;
  const [playing, setPlaying] = useState(false);
  const [curT, setCurT] = useState(0); // clip-relative seconds (for the playhead)
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onMeta = () => { v.currentTime = previewSec; v.pause(); };
    if (v.readyState >= 1) onMeta();
    else v.addEventListener('loadedmetadata', onMeta, { once: true });
    return () => v.removeEventListener('loadedmetadata', onMeta);
  }, [previewSec, videoUrl, open]);
  useEffect(() => { if (!open) setPlaying(false); }, [open]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (playing) v.play().catch(() => setPlaying(false));
    else v.pause();
  }, [playing]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      const rel = v.currentTime - previewSec;
      setCurT(Math.max(0, Math.min(dur, rel)));
      // Loop within the clip's own window.
      if (hasDur && rel > dur) v.currentTime = previewSec;
    };
    v.addEventListener('timeupdate', onTime);
    return () => v.removeEventListener('timeupdate', onTime);
  }, [previewSec, dur, hasDur]);

  // Optional split time-window (clip-relative). Toggled by the user.
  const [rangeOn, setRangeOn] = useState(!!initialRange);
  const [range, setRange] = useState<{ start: number; end: number }>(
    initialRange ?? { start: 0, end: dur },
  );
  useEffect(() => {
    if (!open) return;
    setRangeOn(!!initialRange);
    setRange(initialRange ?? { start: 0, end: dur });
    setCurT(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, layout]);

  // Drag state for the segment handles.
  const barRef = useRef<HTMLDivElement>(null);
  const [rangeDrag, setRangeDrag] = useState<null | 'start' | 'end'>(null);
  useEffect(() => {
    if (!rangeDrag) return;
    const onMove = (e: PointerEvent) => {
      const rect = barRef.current?.getBoundingClientRect();
      if (!rect) return;
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const t = frac * dur;
      setRange((r) => rangeDrag === 'start'
        ? { start: Math.min(t, r.end - 0.5), end: r.end }
        : { start: r.start, end: Math.max(t, r.start + 0.5) });
    };
    const onUp = () => setRangeDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = '';
    };
  }, [rangeDrag, dur]);

  // Drag state per box.
  const sourceRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<null | {
    idx: number;
    mode: 'move' | 'resize';
    corner?: 'tl' | 'tr' | 'bl' | 'br';
    startX: number; startY: number;
    original: Rect01;
  }>(null);

  useEffect(() => {
    if (!drag) return;
    const rect = sourceRef.current?.getBoundingClientRect();
    if (!rect) return;
    const onMove = (e: PointerEvent) => {
      const dx_n = (e.clientX - drag.startX) / rect.width;
      const dy_n = (e.clientY - drag.startY) / rect.height;
      const o = drag.original;
      const idx = drag.idx;
      const R = ratiosWnHn[idx];
      let next: Rect01 = { ...o };
      if (drag.mode === 'move') {
        next.x = Math.max(0, Math.min(1 - o.w, o.x + dx_n));
        next.y = Math.max(0, Math.min(1 - o.h, o.y + dy_n));
      } else if (freeAspect) {
        // Free resize: each edge follows the pointer (the corner opposite stays put).
        const corner = drag.corner!;
        let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        if (corner === 'tl' || corner === 'bl') x0 = Math.max(0, Math.min(x1 - 0.05, o.x + dx_n));
        else x1 = Math.min(1, Math.max(x0 + 0.05, o.x + o.w + dx_n));
        if (corner === 'tl' || corner === 'tr') y0 = Math.max(0, Math.min(y1 - 0.05, o.y + dy_n));
        else y1 = Math.min(1, Math.max(y0 + 0.05, o.y + o.h + dy_n));
        next = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      } else {
        // Aspect-locked resize. The grow direction is determined by the
        // corner. We pick whichever delta moved the box's diagonal further,
        // then derive the other dimension via the locked ratio.
        const corner = drag.corner!;
        const signX = corner === 'tr' || corner === 'br' ? +1 : -1;
        const signY = corner === 'bl' || corner === 'br' ? +1 : -1;
        const candW = Math.max(0.05, Math.min(1, o.w + signX * dx_n));
        const candHfromW = candW / R;
        const candH = Math.max(0.05, Math.min(1, o.h + signY * dy_n));
        const candWfromH = candH * R;
        // Use whichever produced the bigger box change (so dragging feels
        // responsive on either axis); then snap the other dimension.
        let newW: number, newH: number;
        if (Math.abs(candW - o.w) >= Math.abs(candWfromH - o.w)) {
          newW = candW; newH = candHfromW;
        } else {
          newH = candH; newW = candWfromH;
        }
        // Clamp inside the source.
        newW = Math.min(newW, 1);
        newH = Math.min(newH, 1);
        // Reanchor x/y by which corner is fixed.
        let newX = o.x;
        let newY = o.y;
        if (corner === 'tl' || corner === 'bl') newX = o.x + o.w - newW;
        if (corner === 'tl' || corner === 'tr') newY = o.y + o.h - newH;
        // Clamp final position inside source.
        newX = Math.max(0, Math.min(1 - newW, newX));
        newY = Math.max(0, Math.min(1 - newH, newY));
        next = { x: newX, y: newY, w: newW, h: newH };
      }
      setCrops((cs) => cs.map((c, i) => (i === idx ? next : c)));
    };
    const onUp = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = drag.mode === 'move' ? 'grabbing' :
      drag.corner === 'tl' || drag.corner === 'br' ? 'nwse-resize' : 'nesw-resize';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [drag, ratiosWnHn, freeAspect]);

  const reset = () => {
    setCrops(regions.map((_, i) => defaultCrop(i)));
  };

  if (!open) return null;

  // Portal to <body> so the app header can never cover the dialog.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto py-4 animate-fade-in sm:items-center"
      style={{ background: 'rgba(8, 8, 10, 0.85)', backdropFilter: 'blur(14px)' }}
      onClick={onClose}
    >
      <div
        className="relative my-auto w-full max-w-4xl mx-3 rounded-2xl glass-strong border border-white/15 shadow-pop overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-white/8">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-text">
              Frame the {layout === 'fill' ? 'one-person' : layout === 'pip' ? 'screen + face' : layout === 'screen' ? 'screen-share'
                : layout === 'gameplay' ? 'gameplay'
                : layout === 'split-2v' ? 'side-by-side'
                : layout === 'split-2h' ? 'two-speaker'
                : layout === 'split-3' ? 'three-speaker'
                : 'four-speaker'} layout
            </h3>
            <p className="text-[13px] text-text-muted">
              {freeAspect && layout === 'screen'
                ? <>Drag a corner to choose exactly what to show; any shape works. The screen is shown whole, the camera fills the rest: <strong className="text-text">screen {Math.round(screenSplitFor(crops[0] ?? { x: 0, y: 0, w: 1, h: 1 }, sourceAspect, outputAspect) * 100)}% · camera {100 - Math.round(screenSplitFor(crops[0] ?? { x: 0, y: 0, w: 1, h: 1 }, sourceAspect, outputAspect) * 100)}%</strong>.</>
                : 'Drag each box over what that part of the video should show. Drag a corner to zoom.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-text-muted hover:text-text hover:bg-white/8"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source preview with overlay boxes */}
        <div className="p-5 flex justify-center bg-black/30">
          <div
            ref={sourceRef}
            className="relative max-w-full"
            style={{
              aspectRatio: String(sourceAspect),
              maxHeight: '60vh',
              width: '100%',
            }}
          >
            {videoUrl ? (
              <video
                ref={videoRef}
                src={videoUrl}
                muted
                playsInline
                className="absolute inset-0 w-full h-full object-cover rounded-md bg-black"
                preload="metadata"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-md text-text-muted text-sm">
                Loading source…
              </div>
            )}

            {/* Boxes */}
            {crops.map((c, i) => {
              const isSel = i === selected;
              return (
                <div
                  key={i}
                  onPointerDown={(e) => {
                    // Boxes overlap (the screen box covers the whole frame): a press
                    // goes to the smallest box under the pointer, so small ones stay grabbable.
                    const area = e.currentTarget.parentElement!.getBoundingClientRect();
                    const px = (e.clientX - area.left) / area.width, py = (e.clientY - area.top) / area.height;
                    let k = i;
                    crops.forEach((o, j) => {
                      if (px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h && o.w * o.h < crops[k].w * crops[k].h) k = j;
                    });
                    setSelected(k);
                    e.preventDefault();
                    e.stopPropagation();
                    setDrag({ idx: k, mode: 'move', startX: e.clientX, startY: e.clientY, original: { ...crops[k] } });
                  }}
                  className={cn(
                    'absolute border-2 rounded-md cursor-grab active:cursor-grabbing touch-none',
                    isSel ? 'border-white ring-2 ring-white/30 bg-white/8 z-10' : 'border-white/60 bg-white/4 hover:bg-white/8',
                  )}
                  style={{
                    left: `${c.x * 100}%`,
                    top: `${c.y * 100}%`,
                    width: `${c.w * 100}%`,
                    height: `${c.h * 100}%`,
                  }}
                >
                  <div className="absolute -top-6 left-0 text-xs font-mono px-1.5 py-0.5 rounded-md bg-white text-black font-semibold">
                    {regions[i].label}
                  </div>
                  {/* Corner handles */}
                  {(['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
                    <div
                      key={corner}
                      onPointerDown={(e) => {
                        setSelected(i);
                        e.preventDefault();
                        e.stopPropagation();
                        setDrag({
                          idx: i, mode: 'resize', corner,
                          startX: e.clientX, startY: e.clientY, original: { ...c },
                        });
                      }}
                      className={cn(
                        'absolute w-5 h-5 sm:w-3 sm:h-3 bg-white border border-black/40 rounded-sm shadow-soft touch-none',
                        corner === 'tl' && '-top-2.5 -left-2.5 sm:-top-1.5 sm:-left-1.5 cursor-nwse-resize',
                        corner === 'tr' && '-top-2.5 -right-2.5 sm:-top-1.5 sm:-right-1.5 cursor-nesw-resize',
                        corner === 'bl' && '-bottom-2.5 -left-2.5 sm:-bottom-1.5 sm:-left-1.5 cursor-nesw-resize',
                        corner === 'br' && '-bottom-2.5 -right-2.5 sm:-bottom-1.5 sm:-right-1.5 cursor-nwse-resize',
                      )}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        {/* Playback + region quick-select */}
        <div className="px-5 pb-1 flex items-center gap-2 flex-wrap">
          <button
            onClick={() => setPlaying((p) => !p)}
            disabled={!videoUrl}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-black hover:bg-accent-hover text-[13px] font-semibold disabled:opacity-50 shadow-soft"
          >
            {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {playing ? 'Pause' : 'Play Clip'}
          </button>
          {hasDur && (
            <span className="text-xs font-mono text-text-dim">
              {curT.toFixed(1)}s / {dur.toFixed(1)}s
            </span>
          )}
          <div className="flex-1" />
          {regions.map((r, i) => (
            <button
              key={i}
              onClick={() => setSelected(i)}
              className={cn(
                'px-2.5 py-1 rounded-lg text-[13px] font-medium border',
                i === selected ? 'bg-white text-black border-white' : 'glass-subtle text-text border-white/10 hover:bg-white/8',
              )}
            >
              {r.label}
            </button>
          ))}
        </div>

        {/* Optional split time-window */}
        {hasDur && (
          <div className="px-5 pb-3 pt-2 space-y-2">
            <label className="flex items-center gap-2 cursor-pointer select-none w-fit">
              <input type="checkbox" className="switch" checked={rangeOn} onChange={(e) => setRangeOn(e.target.checked)} />
              <span className="text-[13px] text-text">Apply split to part of the clip only</span>
              {rangeOn && (
                <span className="text-xs font-mono text-text-muted">
                  {range.start.toFixed(1)}s – {range.end.toFixed(1)}s
                </span>
              )}
            </label>
            {rangeOn && (
              <div ref={barRef} className="relative h-7 rounded-lg bg-white/6 border border-white/10 select-none">
                {/* Selected window */}
                <div
                  className="absolute top-0 bottom-0 bg-white/20 border-x-2 border-white rounded-sm"
                  style={{ left: `${(range.start / dur) * 100}%`, width: `${((range.end - range.start) / dur) * 100}%` }}
                />
                {/* Playhead */}
                <div
                  className="absolute top-0 bottom-0 w-px bg-white pointer-events-none"
                  style={{ left: `${(curT / dur) * 100}%` }}
                />
                {/* Handles */}
                <div
                  onPointerDown={(e) => { e.preventDefault(); setRangeDrag('start'); }}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 sm:w-3.5 sm:h-3.5 rounded-full bg-white shadow-soft cursor-ew-resize z-10 touch-none"
                  style={{ left: `${(range.start / dur) * 100}%` }}
                />
                <div
                  onPointerDown={(e) => { e.preventDefault(); setRangeDrag('end'); }}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 sm:w-3.5 sm:h-3.5 rounded-full bg-white shadow-soft cursor-ew-resize z-10 touch-none"
                  style={{ left: `${(range.end / dur) * 100}%` }}
                />
              </div>
            )}
            {rangeOn && (
              <p className="text-xs text-text-dim leading-snug">
                The split layout shows only inside this window — the rest of the clip plays full-frame.
              </p>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between p-4 border-t border-white/8">
          <button
            onClick={reset}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-text-muted hover:text-text hover:bg-white/8 text-xs"
          >
            <RotateCcw className="w-3 h-3" />
            Reset defaults
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg glass-subtle border border-white/10 text-text text-sm font-medium hover:bg-white/8"
            >
              Cancel
            </button>
            <button
              onClick={() => onApply(
                crops,
                rangeOn && hasDur
                  ? { start: Math.max(0, range.start), end: Math.min(dur, range.end) }
                  : null,
              )}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-black hover:bg-accent-hover text-sm font-medium shadow-soft"
            >
              <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
              Apply
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
