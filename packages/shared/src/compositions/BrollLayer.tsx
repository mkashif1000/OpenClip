import { useState, type CSSProperties } from 'react';
import { Img, OffthreadVideo, Sequence, Video, getRemotionEnvironment, useCurrentFrame, useVideoConfig } from 'remotion';
import { BROLL_TRANSITION_SEC, GLOW_BG_CSS, brollFxAt, drawHud, drawInkVeil, gradeFilter, hasOutTail, placementRect,
  type BrollFit, type BrollGrade, type BrollPlacement, type BrollTransition } from '../rendering/brollFx';
import { CanvasOverlay } from './CanvasOverlay';
import { gradeStyle, useVideoGrade } from './gradeContext';
import { drawBigWord, drawScene } from '../rendering/scenes';
import { useEffect } from 'react';

/** A decoded image for canvas drawing (big word over a photo). */
function useBitmap(src?: string): ImageBitmap | null {
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  useEffect(() => {
    if (!src) { setBmp(null); return; }
    let live = true;
    void fetch(src).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((x) => { if (live) setBmp(x); }).catch(() => {});
    return () => { live = false; };
  }, [src]);
  return bmp;
}

/** Single B-roll insert overlaid on the source. */
export interface BrollInsert {
  src: string;            // blob URL of the B-roll clip or image
  startFrame: number;     // output frame index
  durationInFrames: number;
  kind?: 'video' | 'image' | 'scene';
  scene?: import('../rendering/scenes').Scene;
  /** Photos: a big word behind the subject (mask = the subject cut-out, same size as the photo). */
  bigWord?: string;
  maskSrc?: string;
  transition?: BrollTransition;
  transitionOut?: BrollTransition;
  /** Box on the frame; full screen when absent. */
  placement?: BrollPlacement | null;
  /** Part of the picture or video to show (fractions); the whole thing when absent. */
  crop?: { x: number; y: number; w: number; h: number } | null;
  grade?: BrollGrade;
  fit?: BrollFit;
  hud?: boolean;
  /** Varies the ink splash per piece (same as the export). */
  seed?: number;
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
  const tail = full && hasOutTail(b.transition, b.transitionOut);
  const fx = brollFxAt(b.transition, t, tail ? span + BROLL_TRANSITION_SEC - t : span - t, BROLL_TRANSITION_SEC, b.transitionOut);
  const r = placementRect(b.placement, width, height);
  const photo = useBitmap(b.bigWord ? b.src : undefined);
  const mask = useBitmap(b.bigWord ? b.maskSrc : undefined);
  if (b.kind === 'scene' && b.scene) {
    const scene = b.scene;
    return <CanvasOverlay label="Scene" fonts={['Inter']} draw={(ctx) => {
      if (fx.alpha <= 0.001) return;
      ctx.save();
      ctx.globalAlpha = fx.alpha;
      drawScene(ctx, scene, t, span, r);
      ctx.restore();
      if (fx.ink != null) drawInkVeil(ctx, r, fx.ink, b.seed ?? 1);
      if (fx.flash && fx.flash > 0.001) { ctx.fillStyle = `rgba(255,255,255,${fx.flash})`; ctx.fillRect(r.x, r.y, r.w, r.h); }
    }} />;
  }
  const kb = 1 + ((full ? KEN_BURNS_FULL : KEN_BURNS_BOX) - 1) * Math.min(1, t / Math.max(span, 0.01));
  // Cropped: size the media so the chosen part covers the box (same maths as the export).
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const c = b.crop;
  const glow = b.fit === 'glow';
  const filters = [gradeFilter(b.grade), fx.blur && fx.blur > 0.002 ? `blur(${(fx.blur * width).toFixed(1)}px)` : ''].filter((f) => f && f !== 'none');
  let media: CSSProperties = { width: '100%', height: '100%', objectFit: glow ? 'contain' : 'cover', transform: `scale(${kb})`,
    filter: filters.length ? filters.join(' ') : undefined };
  if (c && dims && !glow) {
    const k = Math.max(r.w / (c.w * dims.w), r.h / (c.h * dims.h));
    const mw = dims.w * k, mh = dims.h * k;
    media = {
      position: 'absolute', maxWidth: 'none', width: mw, height: mh,
      left: (r.w - c.w * mw) / 2 - c.x * mw, top: (r.h - c.h * mh) / 2 - c.y * mh,
      transform: `scale(${kb})`, transformOrigin: `${(c.x + c.w / 2) * 100}% ${(c.y + c.h / 2) * 100}%`,
      filter: media.filter,
    };
  }
  const overlayNeeded = fx.ink != null || b.hud;
  return (<>
    <div style={{
      position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h,
      borderRadius: r.radius, overflow: 'hidden', backgroundColor: full && !glow ? 'black' : undefined,
      background: glow ? GLOW_BG_CSS : undefined,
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
      {fx.flash != null && fx.flash > 0.001 && <div style={{ position: 'absolute', inset: 0, background: '#fff', opacity: fx.flash }} />}
    </div>
    {photo && b.bigWord && <CanvasOverlay label="Big word" fonts={['Anton']} draw={(ctx) => {
      const kbNow = 1 + ((full ? KEN_BURNS_FULL : KEN_BURNS_BOX) - 1) * Math.min(1, t / Math.max(span, 0.01));
      ctx.save(); ctx.globalAlpha = fx.alpha; drawBigWord(ctx, photo, mask, r, b.bigWord!, t, kbNow); ctx.restore();
    }} />}
    {overlayNeeded && <CanvasOverlay label="B-roll effect" draw={(ctx) => {
      if (b.hud) drawHud(ctx, r, t);
      if (fx.ink != null) drawInkVeil(ctx, r, fx.ink, b.seed ?? 1);
    }} />}
  </>);
}

export function BrollLayer({ brolls }: { brolls?: BrollInsert[] }) {
  const { fps } = useVideoConfig();
  const grade = useVideoGrade();
  if (!brolls?.length) return null;
  return <div style={{ position: 'absolute', inset: 0, ...gradeStyle(grade) }}>
    {brolls.map((b, i) => (
      <Sequence key={i} from={b.startFrame} premountFor={Math.round(fps * 2)}
        durationInFrames={b.durationInFrames + (b.placement || !hasOutTail(b.transition, b.transitionOut) ? 0 : Math.round(BROLL_TRANSITION_SEC * fps))}>
        <BrollBody b={b} />
      </Sequence>
    ))}
  </div>;
}
