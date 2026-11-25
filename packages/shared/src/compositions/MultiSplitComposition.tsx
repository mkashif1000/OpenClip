import { AbsoluteFill, Audio, useCurrentFrame, useVideoConfig } from 'remotion';
import { VideoLayer } from './VideoLayer';
import { BrollLayer } from './BrollLayer';
import { CompositionOverlays } from './CompositionOverlays';
import { CroppedVideoRegion } from './CroppedVideoRegion';
import { getSplitRegions, getRegionRect, coverCrop, type Rect01 } from '../rendering/geometry';
import type { ClipCompositionProps } from './ClipComposition';
export { getSplitRegions } from '../rendering/geometry';
export type SplitLayout = 'pip' | 'gameplay' | 'split-2v' | 'split-2h' | 'split-3' | 'split-4';

export interface MultiSplitCompositionProps extends ClipCompositionProps {
  layout: SplitLayout;
  regionCrops?: Rect01[];
  /** Source width / height, so crops are fitted exactly like the export. */
  sourceAspect?: number;
  splitStartSec?: number;
  splitEndSec?: number;
}

export function MultiSplitComposition(props: MultiSplitCompositionProps) {
  const { videoSrc, clipStartSec, musicSrc, musicVolume, brolls, layout, regionCrops, splitStartSec, splitEndSec, sourceAspect } = props;
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const splitActive = splitStartSec == null || splitEndSec == null || (t >= splitStartSec && t <= splitEndSec);
  return <AbsoluteFill style={{ backgroundColor: 'black' }}>
    {splitActive ? getSplitRegions(layout).map((region, i) => {
      const out = getRegionRect(region.out, width, height);
      return <CroppedVideoRegion key={i}
        src={videoSrc} clipStartSec={clipStartSec} muted={i > 0}
        out={out} crop={coverCrop(regionCrops?.[i] ?? region.src, sourceAspect ?? 16 / 9, out.w / out.h)} />;
    })
      : <VideoLayer videoSrc={videoSrc} clipStartSec={clipStartSec} />}
    {musicSrc && <Audio src={musicSrc} volume={musicVolume ?? 0.1} />}
    <BrollLayer brolls={brolls} />
    <CompositionOverlays {...props} />
  </AbsoluteFill>;
}
