import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVideoConfig } from 'remotion';
import { ensureFontsLoaded } from '../rendering/fontLoader';

/**
 * Draws in output coordinates, but the canvas only holds as many pixels as it
 * is shown at (display size × device pixel ratio). A 1080×1920 preview shown
 * 400 px wide used to clear and composite ~8 MB per overlay per frame; now
 * it's a seventh of that, which is what keeps the editor smooth on low-end
 * laptops and phones. The export never uses this component.
 */
export function CanvasOverlay({ draw, fonts = [], label }: {
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  fonts?: Array<string | undefined>;
  label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = useVideoConfig();
  const [fontRevision, setFontRevision] = useState(0);
  const fontKey = JSON.stringify(fonts);
  useEffect(() => {
    let cancelled = false;
    void ensureFontsLoaded(JSON.parse(fontKey)).then(() => {
      if (!cancelled) setFontRevision((v) => v + 1);
    });
    return () => { cancelled = true; };
  }, [fontKey]);
  // Pixels actually needed on screen (the Player scales with a CSS transform),
  // re-measured when the page or player resizes, not on every frame.
  const [k, setK] = useState(1);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const measure = () => {
      const shown = canvas.getBoundingClientRect().width * (globalThis.devicePixelRatio || 1);
      setK(shown > 0 ? Math.min(1, Math.max(0.2, Math.ceil((shown / width) * 8) / 8)) : 1);
    };
    measure();
    const raf = requestAnimationFrame(measure);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(document.documentElement);
    let el: HTMLElement | null = canvas.parentElement;
    for (let i = 0; el && i < 12; i++, el = el.parentElement) ro?.observe(el);
    window.addEventListener('resize', measure);
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); window.removeEventListener('resize', measure); };
  }, [width]);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const bw = Math.round(width * k), bh = Math.round(height * k);
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, bw, bh);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.save();
    draw(ctx, width, height);
    ctx.restore();
    // fontRevision repaints paused previews after a font finishes loading.
  }, [draw, fontRevision, width, height, k]);
  return <canvas ref={ref} aria-label={label}
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', textRendering: 'auto', fontFeatureSettings: 'normal' }} />;
}
