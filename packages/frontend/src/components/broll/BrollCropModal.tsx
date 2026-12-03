import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/cn';

type Rect = { x: number; y: number; w: number; h: number };
const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Pick the part of a B-roll picture or video to show. Drag the box to move
 * it, drag a corner to resize. "Fit the frame" keeps the shape the B-roll is
 * shown in, so nothing gets cut off a second time.
 */
export function BrollCropModal({ fileId, kind, crop, frameAspect, onApply, onClose, onAuto }: {
  /** Hand the crop back to the automatic one (centred on the subject). */
  onAuto?: () => void;
  fileId: string;
  kind: 'video' | 'image';
  crop: Rect | null | undefined;
  /** Width/height of where the B-roll is shown (full frame or its box). */
  frameAspect: number;
  onApply: (crop: Rect | null) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [rect, setRect] = useState<Rect>(crop ?? FULL);
  const [lock, setLock] = useState(true);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let u: string | null = null;
    void import('@/services/opfs').then(async ({ opfsGetBlobUrl }) => { u = await opfsGetBlobUrl(fileId); setUrl(u); });
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', esc); if (u) URL.revokeObjectURL(u); };
  }, [fileId, onClose]);

  // Fraction-space aspect that matches the frame shape for this source.
  const lockedAspect = dims ? frameAspect / (dims.w / dims.h) : 1; // w/h in fractions
  const fitToFrame = (r: Rect): Rect => {
    if (!dims) return r;
    let w = r.w, h = w / lockedAspect;
    if (h > 1) { h = 1; w = h * lockedAspect; }
    if (w > 1) { w = 1; h = w / lockedAspect; }
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    return { w, h, x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h) };
  };
  useEffect(() => { if (dims && lock && !crop) setRect(fitToFrame({ x: 0, y: 0, w: 1, h: 1 })); }, [dims]); // eslint-disable-line react-hooks/exhaustive-deps

  const drag = (mode: 'move' | 'nw' | 'ne' | 'sw' | 'se') => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    const box = boxRef.current!.getBoundingClientRect();
    const x0 = e.clientX, y0 = e.clientY, r0 = rect;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / box.width, dy = (ev.clientY - y0) / box.height;
      let r: Rect;
      if (mode === 'move') r = { ...r0, x: clamp(r0.x + dx, 0, 1 - r0.w), y: clamp(r0.y + dy, 0, 1 - r0.h) };
      else {
        const left = mode === 'nw' || mode === 'sw', top = mode === 'nw' || mode === 'ne';
        let x1 = r0.x, y1 = r0.y, x2 = r0.x + r0.w, y2 = r0.y + r0.h;
        if (left) x1 = clamp(x1 + dx, 0, x2 - 0.05); else x2 = clamp(x2 + dx, x1 + 0.05, 1);
        if (top) y1 = clamp(y1 + dy, 0, y2 - 0.05); else y2 = clamp(y2 + dy, y1 + 0.05, 1);
        r = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
        if (lock && dims) {
          // Keep the frame's shape: height follows width.
          const h = clamp(r.w / lockedAspect, 0.05, 1);
          const w = h * lockedAspect;
          r = { w, h, x: left ? x2 - w : x1, y: top ? y2 - h : y1 };
          r.x = clamp(r.x, 0, 1 - r.w); r.y = clamp(r.y, 0, 1 - r.h);
        }
      }
      setRect(r);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const pct = (v: number) => `${v * 100}%`;
  const whole = rect.x < 0.001 && rect.y < 0.001 && rect.w > 0.999 && rect.h > 0.999;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Crop B-roll" className="flex max-h-[94dvh] w-full max-w-[1100px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10">
        <header className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">Crop</h2>
            <p className="text-xs text-text-dim">Drag the box to choose what’s shown; drag a corner to resize.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
        </header>
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black/40 p-4">
          {url && (
            <div ref={boxRef} className="relative max-h-full select-none" style={{ aspectRatio: dims ? `${dims.w} / ${dims.h}` : undefined, maxWidth: '100%', height: dims ? 'min(70dvh, 100%)' : undefined }}>
              {kind === 'image'
                ? <img src={url} alt="" draggable={false} onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="block h-full w-full object-fill" />
                : <video src={url} muted playsInline controls={false} onLoadedMetadata={(e) => { setDims({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight }); e.currentTarget.currentTime = Math.min(0.5, e.currentTarget.duration / 2); }} className="block h-full w-full object-fill" />}
              {dims && <>
                <div className="pointer-events-none absolute inset-0 bg-black/55" style={{ clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${pct(rect.x)} ${pct(rect.y)},${pct(rect.x)} ${pct(rect.y + rect.h)},${pct(rect.x + rect.w)} ${pct(rect.y + rect.h)},${pct(rect.x + rect.w)} ${pct(rect.y)},${pct(rect.x)} ${pct(rect.y)})` }} />
                <div onPointerDown={drag('move')} className="absolute cursor-move ring-2 ring-accent" style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) }}>
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">{Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/20" />)}</div>
                  {(['nw', 'ne', 'sw', 'se'] as const).map((h) => (
                    <span key={h} onPointerDown={drag(h)} aria-label={`Resize ${h}`}
                      className={cn('absolute h-4 w-4 rounded-sm bg-accent', h === 'nw' && '-left-2 -top-2 cursor-nwse-resize', h === 'ne' && '-right-2 -top-2 cursor-nesw-resize', h === 'sw' && '-bottom-2 -left-2 cursor-nesw-resize', h === 'se' && '-bottom-2 -right-2 cursor-nwse-resize')} />
                  ))}
                </div>
              </>}
            </div>
          )}
        </div>
        <footer className="flex flex-wrap items-center gap-3 border-t border-white/[0.07] px-5 py-3">
          <label className="flex items-center gap-2 text-xs text-text-muted">
            <input type="checkbox" checked={lock} onChange={(e) => { setLock(e.target.checked); if (e.target.checked) setRect((r) => fitToFrame(r)); }} className="accent-[var(--color-accent)]" />
            Fit the frame’s shape
          </label>
          <button type="button" onClick={() => setRect(lock ? fitToFrame(FULL) : FULL)} className="flex items-center gap-1 text-xs text-text-muted hover:text-text"><RotateCcw className="h-3 w-3" /> Reset</button>
          {onAuto && <button type="button" onClick={() => { onAuto(); onClose(); }} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Use the automatic crop</button>}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-xs text-text-muted hover:text-text">Cancel</button>
            <button type="button" onClick={() => { onApply(whole ? null : rect); onClose(); }} className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-black">Apply crop</button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
