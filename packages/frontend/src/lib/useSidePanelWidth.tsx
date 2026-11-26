import { useState } from 'react';

/**
 * A side panel you widen by dragging its left edge. The width is remembered
 * on this computer; double-click the edge to reset.
 */
export function useSidePanelWidth(key: string, initial: number, min = 320) {
  const [width, setW] = useState(() => { const v = Number(localStorage.getItem(key)); return v >= min ? v : initial; });
  const set = (w: number) => {
    const max = Math.max(min + 40, Math.min(1000, window.innerWidth * 0.62));
    const v = Math.round(Math.min(max, Math.max(min, w)));
    setW(v);
    try { localStorage.setItem(key, String(v)); } catch { /* ignore */ }
  };
  const handle = (
    <div role="separator" aria-orientation="vertical" aria-label="Drag to resize the side panel" title="Drag to resize · double-click to reset"
      onDoubleClick={() => set(initial)}
      onPointerDown={(e) => {
        e.preventDefault();
        const x0 = e.clientX, w0 = width;
        let raf = 0;
        const move = (ev: PointerEvent) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => set(w0 + (x0 - ev.clientX))); };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.style.cursor = ''; document.body.style.userSelect = ''; };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
      }}
      className="absolute inset-y-0 left-0 z-30 hidden w-2 cursor-col-resize rounded-l-2xl hover:bg-accent/40 active:bg-accent/60 lg:block" />
  );
  return { width, handle };
}
