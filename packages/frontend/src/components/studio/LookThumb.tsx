import { useEffect, useRef } from 'react';
import { drawSubtitleOverlay } from '@viral-clipper/shared/rendering/overlays';
import { subtitleStyleFromConfig } from '@viral-clipper/shared/rendering/subtitleConfig';
import { scaleSubtitleConfig } from '@viral-clipper/shared/rendering/scale';
import { ensureFontsLoaded } from '@/services/fontLoader';
import type { SubtitleStyle } from '@/types';

const W = 240, H = 200;
// A 9:16 frame is 427 px tall at this width; the thumb shows the caption band of it.
const FRAME_H = Math.round((W * 16) / 9);
const ENTRIES = [{ start: '00:00:00,000', end: '00:00:02,400', text: 'Make every word count' }];

/**
 * Caption style thumbnail drawn by the real renderer. Still by default (the
 * active-word moment); plays its animation only while hovered or focused, so
 * a grid of 40 costs nothing at rest.
 */
export function LookThumb({ style, playing, background }: { style: SubtitleStyle; playing: boolean; background: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    let cancelled = false;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d')!;
    const cfg = { ...style, enabled: true, position_x: 50 };
    const st = subtitleStyleFromConfig(scaleSubtitleConfig(cfg, W, FRAME_H), W, FRAME_H);
    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      // Center the 1-2 caption lines mathematically in the card viewport.
      ctx.save();
      ctx.translate(0, (H - FRAME_H) / 2);
      drawSubtitleOverlay(ctx, ENTRIES, t, 0, { ...st, visualCenterY: FRAME_H / 2 }, W, FRAME_H);
      ctx.restore();
    };
    // Paint immediately so cards never flash blank while Google Fonts load or animation starts.
    draw(0.62);
    void ensureFontsLoaded([style.font_name]).then(() => {
      if (cancelled) return;
      if (!playing) { draw(0.62); return; }
      const start = performance.now();
      let lastPaint = 0;
      const loop = (now: number) => {
        if (cancelled) return;
        if (now - lastPaint > 1000 / 30) { draw(((now - start) / 1000) % 2.6); lastPaint = now; }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    });
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }, [style, playing]);
  return <canvas ref={ref} aria-hidden="true" className="block h-auto w-full" style={{ aspectRatio: `${W}/${H}`, background, textRendering: 'auto', fontFeatureSettings: 'normal' }} />;
}
