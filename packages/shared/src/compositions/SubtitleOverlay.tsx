import { useCurrentFrame, useVideoConfig } from 'remotion';
import { CanvasOverlay } from './CanvasOverlay';
import { drawSubtitleOverlay, resolveSubtitleStyle, type SubtitleStyle } from '../rendering/overlays';
import type { SubtitleEntry } from '../types/index';
import { emphasisFonts } from '../rendering/subtitleConfig';

export function SubtitleOverlay({ entries, clipStartSec, ...style }: Partial<SubtitleStyle> & {
  entries: SubtitleEntry[]; clipStartSec: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return <CanvasOverlay label="Captions" fonts={[style.fontName || 'Arial', style.accent_font_name, ...emphasisFonts(style)]}
    draw={(ctx, width, height) => drawSubtitleOverlay(ctx, entries, clipStartSec + frame / fps,
      clipStartSec, resolveSubtitleStyle(style, width, height), width, height)} />;
}
