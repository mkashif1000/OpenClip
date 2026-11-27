import { TitleOverlay } from './TitleOverlay';
import { SubtitleOverlay } from './SubtitleOverlay';
import { LogoOverlay } from './LogoOverlay';
import type { ClipCompositionProps } from './ClipComposition';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { CanvasOverlay } from './CanvasOverlay';
import { drawClipExtras, hasClipExtras, type ClipExtras } from '../rendering/cards';

export function CompositionOverlays(p: ClipCompositionProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const titleVisible = (sec?: number) => p.titleRange
    ? frame / fps >= p.titleRange.start && frame / fps < p.titleRange.end
    : !sec || frame / fps < sec;
  return <>
    {p.logoSrc && <LogoOverlay logoSrc={p.logoSrc} logoX={p.logoX} logoY={p.logoY} logoSize={p.logoSize} logoOpacity={p.logoOpacity} />}
    <TitleOverlay title={p.title} fontSize={p.titleFontSize} fontColor={p.titleFontColor}
      bgColor={p.titleBgColor} bgOpacity={p.titleBgOpacity} padding={p.titlePadding}
      position={p.titlePosition} positionY={p.titlePositionY} borderRadius={p.titleBorderRadius}
      maxCharsPerLine={p.titleMaxChars} maxWidthPct={p.titleMaxWidthPct} fontName={p.titleFontName}
      highlightColor={p.titleHighlightColor} accentColor={p.titleAccentColor} wordColors={p.titleWordColors} {...p.titleStyle} enabled={p.titleEnabled !== false && p.titleStyle?.enabled !== false && titleVisible(p.titleShowSeconds)} />
    <SubtitleOverlay entries={p.entries} clipStartSec={p.clipStartSec}
      primaryColor={p.subtitlePrimaryColor} highlightColor={p.subtitleHighlightColor}
      outlineColor={p.subtitleOutlineColor} outlineWidth={p.subtitleOutlineWidth}
      fontSize={p.subtitleFontSize} fontName={p.subtitleFontName} bold={p.subtitleBold}
      marginV={p.subtitleMarginV} maxWidthPct={p.subtitleMaxWidthPct} preset={p.subtitlePreset} {...p.subtitleStyle} />
    {hasClipExtras(p.extras) && <ExtrasOverlay extras={p.extras} clipStartSec={p.clipStartSec} />}
  </>;
}

/** Intro/end cards, text overlays and fades: the same drawing as the export. */
function ExtrasOverlay({ extras, clipStartSec }: { extras: ClipExtras; clipStartSec: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = clipStartSec + frame / fps;
  return <CanvasOverlay label="Overlays" fonts={['Inter']} draw={(ctx, w, h) => drawClipExtras(ctx, extras, t, w, h)} />;
}
