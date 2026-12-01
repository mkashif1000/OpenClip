import { AbsoluteFill, Audio, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { VideoLayer } from './VideoLayer';
import { BrollLayer } from './BrollLayer';
import { CompositionOverlays } from './CompositionOverlays';
import { CroppedVideoRegion } from './CroppedVideoRegion';
import { segmentPanes, type Rect01 } from '../rendering/geometry';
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
  const { videoSrc, clipStartSec, musicSrc, musicVolume, brolls, layout, regionCrops, splitStartSec, splitEndSec, sourceAspect, layoutLook, stitchedSegments } = props;
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const splitActive = splitStartSec == null || splitEndSec == null || (t >= splitStartSec && t <= splitEndSec);
  const sp = segmentPanes({ layout, crops: regionCrops }, sourceAspect ?? 16 / 9, width, height, layoutLook);

  const renderPanesAt = (startSec: number) => (
    <>
      {sp.panes.map((p, i) => (
        <CroppedVideoRegion key={i} src={videoSrc} clipStartSec={startSec} muted={i > 0} out={p.out} crop={p.src} />
      ))}
      {sp.lines.map((l, i) => (
        <div key={`l${i}`} style={{ position: 'absolute', left: l.x, top: l.y, width: l.w, height: l.h, background: layoutLook?.divider?.color ?? '#fff' }} />
      ))}
    </>
  );

  const body = stitchedSegments?.length ? (() => {
    let cursor = 0;
    return stitchedSegments.map((seg, idx) => {
      const durSec = Math.max(0.05, seg.end - seg.start);
      const from = Math.round(cursor * fps);
      const len = Math.max(1, Math.round(durSec * fps));
      cursor += durSec;
      return (
        <Sequence key={`ms-${idx}-${seg.start.toFixed(3)}`} from={from} durationInFrames={len} premountFor={Math.round(fps * 1.5)}>
          <AbsoluteFill style={{ backgroundColor: 'black' }}>
            {splitActive ? renderPanesAt(seg.start) : <VideoLayer videoSrc={videoSrc} clipStartSec={seg.start} />}
          </AbsoluteFill>
        </Sequence>
      );
    });
  })() : (splitActive ? renderPanesAt(clipStartSec) : <VideoLayer videoSrc={videoSrc} clipStartSec={clipStartSec} />);

  return <AbsoluteFill style={{ backgroundColor: 'black' }}>
    {body}
    {musicSrc && <Audio src={musicSrc} volume={musicVolume ?? 0.1} />}
    <BrollLayer brolls={brolls} />
    <CompositionOverlays {...props} />
  </AbsoluteFill>;
}
