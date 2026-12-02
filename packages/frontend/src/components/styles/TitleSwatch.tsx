import { useEffect, useRef } from 'react';
import { drawTitleOverlay } from '@viral-clipper/shared/rendering/overlays';
import { titleStyleFromConfig } from '@viral-clipper/shared/rendering/titleConfig';
import { ensureFontsLoaded } from '@/services/fontLoader';
import { drawSwatchBackdrop } from './swatchBackdrop';
import type { TitleStyle } from '@/types';

const W = 240, H = 140;

/** A ready-made title look on a neutral frame, drawn sharp on any screen. */
export function TitleSwatch({ style }: { style: TitleStyle }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    const draw = () => {
      const c = ref.current;
      const ctx = c?.getContext('2d');
      if (!c || !ctx || cancelled) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSwatchBackdrop(ctx, W, H);
      // Same proportions as on a clip: everything scaled by one factor.
      const k = 0.6;
      drawTitleOverlay(ctx, 'Why most people quit', titleStyleFromConfig({ ...style, enabled: true,
        font_size: Math.round((style.font_size ?? 48) * k), position_y: 50, position_x: 50, max_width: 86, padding: Math.round(style.padding * k),
        outline_width: (style.outline_width ?? 0) * k, border_radius: Math.round((style.border_radius ?? 6) * k),
        letter_spacing: (style.letter_spacing ?? 0) * k, shadow_x: (style.shadow_x ?? 0) * k, shadow_y: (style.shadow_y ?? 0) * k,
        shadow_blur: (style.shadow_blur ?? 0) * k, rotation: 0 }, W, H, [0, 0, 1, 0]), W, H);
    };
    draw(); void ensureFontsLoaded([style.font_name]).then(draw);
    return () => { cancelled = true; };
  }, [style]);
  return <canvas ref={ref} style={{ width: '100%', aspectRatio: `${W} / ${H}` }} className="block" aria-hidden />;
}
