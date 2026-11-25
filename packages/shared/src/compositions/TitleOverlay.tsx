import { useMemo } from 'react';
import { CanvasOverlay } from './CanvasOverlay';
import { drawTitleOverlay, resolveTitleStyle, type TitleStyle } from '../rendering/overlays';

/** The title doesn't change per frame, so it's only redrawn when its style does. */
export function TitleOverlay({ title, ...style }: Partial<TitleStyle> & { title: string }) {
  const key = JSON.stringify(style);
  const draw = useMemo(() => {
    const s = JSON.parse(key) as Partial<TitleStyle>;
    return (ctx: CanvasRenderingContext2D, width: number, height: number) =>
      drawTitleOverlay(ctx, title, resolveTitleStyle(s, width, height), width, height);
  }, [title, key]);
  return <CanvasOverlay label={title} fonts={[style.fontName || 'Inter']} draw={draw} />;
}
