import { useState, type CSSProperties } from 'react';
import { Img, OffthreadVideo, Sequence, Video, getRemotionEnvironment, useCurrentFrame, useVideoConfig } from 'remotion';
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
  /** Part of the picture or video to show (fractions); the whole thing when absent. */
  crop?: { x: number; y: number; w: number; h: number } | null;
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
  // Cropped: size the media so the chosen part covers the box (same maths as the export).
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const c = b.crop;
  let media: CSSProperties = { width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${kb})` };
  if (c && dims) {
    const k = Math.max(r.w / (c.w * dims.w), r.h / (c.h * dims.h));
    const mw = dims.w * k, mh = dims.h * k;
    media = {
      position: 'absolute', maxWidth: 'none', width: mw, height: mh,
      left: (r.w - c.w * mw) / 2 - c.x * mw, top: (r.h - c.h * mh) / 2 - c.y * mh,
      transform: `scale(${kb})`, transformOrigin: `${(c.x + c.w / 2) * 100}% ${(c.y + c.h / 2) * 100}%`,
    };
  }
  return (
    <div style={{
      position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h,
      borderRadius: r.radius, overflow: 'hidden', backgroundColor: full ? 'black' : undefined,
      opacity: fx.alpha,
      transform: `translateX(${fx.dx * width}px) scale(${fx.scale})`,
      clipPath: fx.reveal < 1 ? `inset(0 ${((1 - fx.reveal) * 100).toFixed(2)}% 0 0 round ${r.radius}px)` : undefined,
    }}>
      {b.kind === 'image'
        ? <Img src={b.src} style={media} onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        : getRemotionEnvironment().isRendering
          ? <OffthreadVideo src={b.src} style={media} muted />
          // Preview: a plain video that may drift a little instead of re-seeking
          // (re-seeks were the stutter); it was pre-mounted so it's already decoded.
          : <Video src={b.src} style={media} muted acceptableTimeShiftInSeconds={1.2} pauseWhenBuffering={false}
              onLoadedMetadata={(e) => setDims({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight })} />}
    </div>
  );
}

export function BrollLayer({ brolls }: { brolls?: BrollInsert[] }) {
  const { fps } = useVideoConfig();
  if (!brolls?.length) return null;
  return <>
    {brolls.map((b, i) => (
      <Sequence key={i} from={b.startFrame} premountFor={Math.round(fps * 2)}
        durationInFrames={b.durationInFrames + (b.placement || b.transition === 'cut' ? 0 : Math.round(BROLL_TRANSITION_SEC * fps))}>
        <BrollBody b={b} />
      </Sequence>
    ))}
  </>;
}
