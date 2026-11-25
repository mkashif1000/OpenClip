import { Img, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import { BROLL_TRANSITION_SEC, brollFxAt, placementRect, type BrollPlacement, type BrollTransition } from '../rendering/brollFx';

/** Single B-roll insert overlaid on the source. */
export interface BrollInsert {
  src: string;            // blob URL of the B-roll clip or image
  startFrame: number;     // output frame index
  durationInFrames: number;
  kind?: 'video' | 'image';
  transition?: BrollTransition;
  /** Box on the frame; full screen when absent. */
  placement?: BrollPlacement | null;
}

/** Ken Burns: full-frame drifts 1 → 1.10, a box 1 → 1.06 (same as the export). */
export const KEN_BURNS_FULL = 1.1;
export const KEN_BURNS_BOX = 1.06;

function BrollBody({ b }: { b: BrollInsert }) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const t = frame / fps;
  const span = b.durationInFrames / fps;
  const full = !b.placement;
  const fx = brollFxAt(b.transition, t, full ? span + BROLL_TRANSITION_SEC - t : span - t);
  const r = placementRect(b.placement, width, height);
  const kb = 1 + ((full ? KEN_BURNS_FULL : KEN_BURNS_BOX) - 1) * Math.min(1, t / Math.max(span, 0.01));
  const media = { width: '100%', height: '100%', objectFit: 'cover' as const, transform: `scale(${kb})` };
  return (
    <div style={{
      position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h,
      borderRadius: r.radius, overflow: 'hidden', backgroundColor: full ? 'black' : undefined,
      opacity: fx.alpha,
      transform: `translateX(${fx.dx * width}px) scale(${fx.scale})`,
      clipPath: fx.reveal < 1 ? `inset(0 ${((1 - fx.reveal) * 100).toFixed(2)}% 0 0 round ${r.radius}px)` : undefined,
    }}>
      {b.kind === 'image'
        ? <Img src={b.src} style={media} />
        : <OffthreadVideo src={b.src} style={media} muted />}
    </div>
  );
}

export function BrollLayer({ brolls }: { brolls?: BrollInsert[] }) {
  const { fps } = useVideoConfig();
  if (!brolls?.length) return null;
  return <>
    {brolls.map((b, i) => (
      <Sequence key={i} from={b.startFrame} layout="none"
        durationInFrames={b.durationInFrames + (b.placement || b.transition === 'cut' ? 0 : Math.round(BROLL_TRANSITION_SEC * fps))}>
        <BrollBody b={b} />
      </Sequence>
    ))}
  </>;
}
