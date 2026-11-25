import { useRef } from 'react';
import type { BrollPlacement } from '@viral-clipper/shared/rendering/brollFx';

/**
 * Drag-to-place for a boxed B-roll, drawn over the preview. Drag the box to
 * move it; drag the corner to resize (keeps its shape). Coordinates are
 * fractions of the frame, same as the export.
 */
export function BrollBoxHandle({ place, onChange }: { place: BrollPlacement; onChange: (p: BrollPlacement) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const start = (e: React.PointerEvent, mode: 'move' | 'size') => {
    e.preventDefault();
    e.stopPropagation();
    const frame = ref.current?.parentElement?.getBoundingClientRect();
    if (!frame) return;
    const x0 = e.clientX, y0 = e.clientY, p0 = place;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - x0) / frame.width, dy = (ev.clientY - y0) / frame.height;
      if (mode === 'move') {
        onChange({ ...p0, x: Math.min(1 - p0.w, Math.max(0, p0.x + dx)), y: Math.min(1 - p0.h, Math.max(0, p0.y + dy)) });
      } else {
        const k = Math.max(0.15 / p0.w, Math.min((1 - p0.x) / p0.w, (1 - p0.y) / p0.h, 1 + Math.max(dx / p0.w, dy / p0.h)));
        onChange({ ...p0, w: p0.w * k, h: p0.h * k });
      }
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };
  return (
    <div ref={ref} className="pointer-events-none absolute inset-0 z-10">
      <div
        role="button"
        aria-label="Move B-roll box"
        tabIndex={0}
        onPointerDown={(e) => start(e, 'move')}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.05 : 0.01;
          const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          onChange({ ...place, x: Math.min(1 - place.w, Math.max(0, place.x + d[0])), y: Math.min(1 - place.h, Math.max(0, place.y + d[1])) });
        }}
        className="pointer-events-auto absolute cursor-move touch-none rounded-md border-2 border-accent bg-accent/10 outline-none focus-visible:ring-2 focus-visible:ring-white"
        style={{ left: `${place.x * 100}%`, top: `${place.y * 100}%`, width: `${place.w * 100}%`, height: `${place.h * 100}%` }}
      >
        <span
          role="button"
          aria-label="Resize B-roll box"
          onPointerDown={(e) => start(e, 'size')}
          className="absolute -bottom-2.5 -right-2.5 h-5 w-5 cursor-nwse-resize touch-none rounded-full border-2 border-black bg-accent"
        />
      </div>
    </div>
  );
}
