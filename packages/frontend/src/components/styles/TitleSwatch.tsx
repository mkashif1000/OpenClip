import { useEffect, useRef } from 'react';
import { drawTitleOverlay } from '@viral-clipper/shared/rendering/overlays';
import { titleStyleFromConfig } from '@viral-clipper/shared/rendering/titleConfig';
import { ensureFontsLoaded } from '@/services/fontLoader';
import type { TitleStyle } from '@/types';

export function TitleSwatch({ style }: { style: TitleStyle }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    const draw = () => {
      const ctx = ref.current?.getContext('2d');
      if (!ctx || cancelled) return;
      ctx.clearRect(0, 0, 280, 150);
      // Same proportions as on a clip: everything scaled by one factor.
      const k = 0.52;
      drawTitleOverlay(ctx, 'Why most people quit', titleStyleFromConfig({ ...style, enabled: true,
        font_size: Math.round((style.font_size ?? 48) * k), position_y: 50, position_x: 50, max_width: 92, padding: Math.round(style.padding * k),
        outline_width: (style.outline_width ?? 0) * k, border_radius: Math.round((style.border_radius ?? 6) * k),
        letter_spacing: (style.letter_spacing ?? 0) * k, shadow_x: (style.shadow_x ?? 0) * k, shadow_y: (style.shadow_y ?? 0) * k,
        shadow_blur: (style.shadow_blur ?? 0) * k }, 280, 150, [0, 0, 1, 0]), 280, 150);
    };
    draw(); void ensureFontsLoaded([style.font_name]).then(draw);
    return () => { cancelled = true; };
  }, [style]);
  return <canvas ref={ref} width={280} height={150} className="w-full h-auto" style={{ background: 'linear-gradient(180deg,#4a5563,#2a2622)' }} aria-hidden />;
}
