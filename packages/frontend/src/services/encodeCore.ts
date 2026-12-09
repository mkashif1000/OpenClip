/**
 * Encode core — DOM-free WebCodecs H.264 helpers shared by the main thread
 * (renderService) and the render worker (renderWorker).
 *
 * Nothing in this module touches `document` or any other main-thread-only API,
 * so it bundles cleanly into a Web Worker. The actual per-frame overlay drawing
 * lives in canvasRenderer (also OffscreenCanvas-based), and frame decoding in
 * mp4Decoder — both worker-safe. Keeping this logic in one place guarantees the
 * worker and the main-thread fallback produce byte-for-byte identical output.
 */

import type { ClipData, StyleConfig, PIPConfig } from '@/types';
import { renderFrame, type LayoutType, type VideoSourceLike } from './canvasRenderer';
import { getPerformanceProfile } from './performanceProfile';
import type { AutoSplitFrame } from './autoSplitPolicy';
import { splitMonotonicRuns } from '@/lib/clipSegments';
import type { BrollPlacement, BrollTransition } from '@viral-clipper/shared/rendering/brollFx';

export type FaceCenter = { x: number; y: number };

/**
 * Bitrate scaled to resolution and frame rate (~0.25 bits/pixel/frame), so
 * 720x1280@30 gets ~7 Mbps and 1080x1920@30 gets ~16 Mbps — comparable to
 * platform "high quality" uploads instead of a fixed 5 Mbps for everything.
 */
export function pickBitrate(width: number, height: number, fps: number): number {
  // 4K frames get a higher ceiling (~40 Mbps) so detail isn't smeared away.
  const cap = width * height > 2_500_000 ? 40_000_000 : 16_000_000;
  return Math.min(Math.max(Math.round(width * height * fps * 0.25), 4_000_000), cap);
}

/**
 * Find a supported H.264 encoder configuration for the given dimensions and
 * apply it. Tries higher profiles/levels first and several acceleration modes,
 * validating each with isConfigSupported() so we never call encode() on an
 * encoder whose config was rejected asynchronously ("Encoder must be configured
 * first"). Returns false if nothing is supported (caller falls back to ffmpeg).
 */
/** Bitrate for the chosen quality (smaller files ↔ higher quality). */
export function bitrateFor(spec: { outputWidth: number; outputHeight: number; fps: number; styleConfig?: { export?: { video_quality?: string } } }): number {
  const k = spec.styleConfig?.export?.video_quality === 'small' ? 0.55 : spec.styleConfig?.export?.video_quality === 'high' ? 1.7 : 1;
  return Math.round(pickBitrate(spec.outputWidth, spec.outputHeight, spec.fps) * k);
}

export async function configureVideoEncoder(
  encoder: VideoEncoder,
  width: number,
  height: number,
  fps: number,
  preferSoftware = false,
  bitrate?: number,
): Promise<boolean> {
  // High@4.0, Main@4.0, Baseline@4.0, Baseline@3.1 — 4.0 comfortably covers
  // 720x1280 and 1080x1920, unlike 3.1 which is exactly at its limit here.
  // 4K (2160x3840) is ~32k macroblocks, past level 4.x: use High/Main @5.1-5.2.
  const big = Math.ceil(width / 16) * Math.ceil(height / 16) > 8192;
  const codecs = big
    ? ['avc1.640033', 'avc1.4D0033', 'avc1.640034', 'avc1.4D0034']
    : ['avc1.640028', 'avc1.4D0028', 'avc1.42E028', 'avc1.42E01F'];
  // After a GPU encoder dropped frames, use the software encoder (slower, always complete).
  const accels: HardwareAcceleration[] = preferSoftware
    ? ['prefer-software', 'no-preference']
    : ['no-preference', 'prefer-hardware', 'prefer-software'];

  for (const codec of codecs) {
    for (const hardwareAcceleration of accels) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        framerate: fps,
        bitrate: bitrate ?? pickBitrate(width, height, fps),
        hardwareAcceleration,
        avc: { format: 'annexb' },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported) {
          encoder.configure(support.config ?? config);
          return true;
        }
      } catch {
        // Unsupported combination — try the next one.
      }
    }
  }
  return false;
}

/** Number of coded pictures in an Annex B H.264 stream (slices starting a new picture). */
export function countAnnexBFrames(b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) {
      const type = b[i + 3] & 0x1f;
      // first_mb_in_slice == 0 is coded as a leading 1 bit.
      if ((type === 1 || type === 5) && (b[i + 4] & 0x80)) n++;
      i += 3;
    }
  }
  return n;
}

/**
 * Some GPU encoders (seen on Intel laptops) silently drop frames: the file
 * then holds only its keyframes. Check the stream really has every frame.
 */
export class IncompleteEncodeError extends Error { override name = 'IncompleteEncodeError'; }
function checkComplete(h264: Uint8Array, expected: number, path: string): void {
  const got = countAnnexBFrames(h264);
  if (got < expected * 0.9) throw new IncompleteEncodeError(`${path}: the video encoder returned ${got} of ${expected} frames`);
}

/**
 * Convert WebCodecs encoded chunks to an H.264 Annex B byte stream.
 */
export function chunksToAnnexB(chunks: EncodedVideoChunk[]): Uint8Array {
  const buffers: Uint8Array[] = [];
  let totalSize = 0;

  for (const chunk of chunks) {
    if (!chunk.byteLength) continue; // a skipped frame: nothing to write
    const buf = new Uint8Array(chunk.byteLength);
    chunk.copyTo(buf);
    // Add an Annex B start code if the chunk has none (3-byte "00 00 01" counts too:
    // some hardware encoders emit those).
    const has4 = buf[0] === 0 && buf[1] === 0 && buf[2] === 0 && buf[3] === 1;
    const has3 = buf[0] === 0 && buf[1] === 0 && buf[2] === 1;
    if (!has4 && !has3) {
      const withStartCode = new Uint8Array(4 + buf.length);
      withStartCode[0] = 0; withStartCode[1] = 0; withStartCode[2] = 0; withStartCode[3] = 1;
      withStartCode.set(buf, 4);
      buffers.push(withStartCode);
      totalSize += withStartCode.length;
    } else {
      buffers.push(buf);
      totalSize += buf.length;
    }
  }

  const result = new Uint8Array(totalSize);
  let offset = 0;
  for (const buf of buffers) {
    result.set(buf, offset);
    offset += buf.length;
  }
  return result;
}

/** Plain, structured-cloneable description of a render job for the encode core. */
export interface ClipEncodeSpec {
  /** Use the software video encoder (after a GPU encoder lost frames). */
  preferSoftware?: boolean;
  clip: ClipData;
  styleConfig: StyleConfig;
  logoConfig?: { x: number; y: number; size: number; opacity: number } | null;
  pipConfig?: PIPConfig | null;
  layoutType: LayoutType;
  pipStartSec?: number;
  pipEndSec?: number;
  outputWidth: number;
  outputHeight: number;
  fps: number;
  totalFrames: number;
  /** Source time (seconds) for each output frame index. Length === totalFrames. */
  frameSrcTimes: Float64Array;
  /** Normalized face center per output frame, or null to disable panning. */
  faceCenters: (FaceCenter | null)[] | null;
  /** Verified split candidates at exact output indices; never interpolated. */
  autoSplitFrames?: (AutoSplitFrame | null)[] | null;
  /** Per-region source crops for split / gameplay layouts. */
  regionCrops?: Array<{ x: number; y: number; w: number; h: number }> | null;
  layoutRange?: { start: number; end: number } | null;
  /** True when overlays/captions are remapped onto output time 0..duration (Auto Hook / narrative). */
  stitched?: boolean;
}

/**
 * Draw output frame `i` from a pixel source (a decoded VideoFrame on the fast
 * path, or a seeked <video> element on the main-thread fallback) onto `canvas`,
 * wrap it in a VideoFrame, and hand it to the encoder.
 */
export function emitFrame(
  encoder: VideoEncoder,
  canvas: OffscreenCanvas | HTMLCanvasElement,
  spec: ClipEncodeSpec,
  logoImg: ImageBitmap | HTMLImageElement | null,
  i: number,
  source: VideoSourceLike,
): void {
  const srcT = spec.frameSrcTimes[i];
  renderFrame({
    video: source,
    canvas,
    currentTimeSec: srcT,
    clipStartSec: spec.clip.start_time,
    ...(spec.stitched ? { overlayTimeSec: i / spec.fps, overlayClipStartSec: 0 } : {}),
    clip: spec.clip,
    styleConfig: spec.styleConfig,
    logoImg,
    logoConfig: spec.logoConfig ?? null,
    pipConfig: spec.pipConfig ?? null,
    layoutType: spec.layoutType,
    pipStartSec: spec.pipStartSec,
    pipEndSec: spec.pipEndSec,
    width: spec.outputWidth,
    height: spec.outputHeight,
    faceCenter: spec.faceCenters?.[i] ?? null,
    autoSplitFrame: spec.autoSplitFrames?.[i] ?? null,
    regionCrops: spec.regionCrops ?? undefined,
    layoutRange: spec.layoutRange ?? undefined,
  });
  const bitmap = (canvas as OffscreenCanvas).transferToImageBitmap();
  const frame = new VideoFrame(bitmap, {
    timestamp: Math.round((i / spec.fps) * 1_000_000), // microseconds
    duration: Math.round((1 / spec.fps) * 1_000_000),
  });
  encoder.encode(frame, { keyFrame: i % Math.round(spec.fps * 2) === 0 });
  frame.close();
  bitmap.close();
}

export interface Mp4EncodeOpts extends ClipEncodeSpec {
  /** Source MP4 file (read lazily via slice — never fully buffered). */
  file: File;
  /** Already-decoded logo bitmap, or null. */
  logoImg: ImageBitmap | null;
  demuxStartSec: number;
  demuxDurationSec: number;
  signal: AbortSignal;
  /** Reports the number of frames encoded so far. */
  onProgress: (framesDone: number) => void;
}

/**
 * Fast path encode: demux + decode the clip's samples directly with WebCodecs
 * (mp4Decoder), draw overlays, and encode to an H.264 Annex B byte stream.
 *
 * Frame-accurate and not bound to realtime playback, so output is identical on
 * slow and fast machines. Throws if the source can't be demuxed/decoded (the
 * caller then falls back to a seeking <video> element on the main thread).
 *
 * Audio extraction and final muxing are intentionally left to the caller so
 * this can run inside a Web Worker without loading ffmpeg there.
 */
export async function encodeMp4ClipToH264(opts: Mp4EncodeOpts): Promise<Uint8Array> {
  if (typeof VideoEncoder === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    throw new Error('WebCodecs/OffscreenCanvas unavailable in this context');
  }

  const { file, logoImg, demuxStartSec, demuxDurationSec, fps, totalFrames, signal, onProgress } = opts;
  const { decodeClipFrames } = await import('./mp4Decoder');

  const encodedChunks: EncodedVideoChunk[] = [];
  let encoderError: Error | null = null;
  const canvas = new OffscreenCanvas(opts.outputWidth, opts.outputHeight);

  const encoder = new VideoEncoder({
    output: (chunk) => encodedChunks.push(chunk),
    error: (e) => { encoderError = e as Error; },
  });

  const configured = await configureVideoEncoder(encoder, opts.outputWidth, opts.outputHeight, fps, !!opts.preferSoftware, bitrateFor(opts));
  if (!configured) {
    try { encoder.close(); } catch { /* ignore */ }
    throw new Error('VideoEncoder: no supported H.264 configuration for this output');
  }

  try {
    const runs = splitMonotonicRuns(opts.frameSrcTimes);
    let doneOffset = 0;
    for (const run of runs) {
      signal.throwIfAborted();
      const count = run.endIdx - run.startIdx;
      const runStart = runs.length === 1 ? demuxStartSec : run.minSrc;
      const runDur = runs.length === 1 ? demuxDurationSec : Math.max(run.maxSrc - run.minSrc + 1 / fps, 1 / fps);
      await decodeClipFrames({
        file,
        startSec: runStart,
        durationSec: runDur,
        fps,
        frameTimes: { at: (j: number) => opts.frameSrcTimes[run.startIdx + j], total: count },
        signal,
        paused: () => encoder.encodeQueueSize > getPerformanceProfile().encoderQueueLimit,
        onFrame: (src, j) => {
          if (encoderError) throw encoderError;
          emitFrame(encoder, canvas, opts, logoImg, run.startIdx + j, src);
        },
        onProgress: (done) => onProgress(doneOffset + done),
      });
      doneOffset += count;
    }

    if (encoderError) throw encoderError;
    await encoder.flush();
    if (encoderError) throw encoderError;
    const h264 = chunksToAnnexB(encodedChunks);
    try {
      checkComplete(h264, totalFrames, 'encode');
    } catch (err) {
      if (opts.preferSoftware) throw err;
      console.warn(`${(err as Error).message}; rendering again with the software encoder.`);
      try { if (encoder.state !== 'closed') encoder.close(); } catch { /* ignore */ }
      return encodeMp4ClipToH264({ ...opts, preferSoftware: true });
    }
    return h264;
  } finally {
    try { if (encoder.state !== 'closed') encoder.close(); } catch { /* ignore */ }
  }
}

// ─── B-roll compositing ───────────────────────────────────────────────────────

/** One planned B-roll insert, mapped to output frame indices. */
export interface BrollSegment {
  file: File;          // the B-roll video (mp4) or photo
  startFrame: number;  // inclusive output frame index
  endFrame: number;    // exclusive
  clipDurationSec: number;
  kind?: 'video' | 'image' | 'scene';
  /** Generated scene (kind 'scene'): drawn every frame, no file. */
  scene?: import('@viral-clipper/shared/rendering/scenes').Scene;
  /** Photo: a big word behind the subject; mask = the subject cut-out (PNG), when available. */
  bigWord?: string;
  mask?: Blob | null;
  transition?: BrollTransition;
  transitionOut?: BrollTransition;
  /** Box on the frame; full screen when absent. */
  placement?: BrollPlacement | null;
  /** Part of the source to show (fractions); the whole source when absent. */
  crop?: { x: number; y: number; w: number; h: number } | null;
  /** Start this far into the B-roll video (seconds). */
  mediaOffsetSec?: number;
  grade?: import('@viral-clipper/shared/rendering/brollFx').BrollGrade;
  fit?: import('@viral-clipper/shared/rendering/brollFx').BrollFit;
  hud?: boolean;
  /** Varies the ink splash per piece. */
  seed?: number;
}

/** Copy the cropped part of a video frame into a reusable canvas (no crop: the frame itself). */
function cropper() {
  let cv: OffscreenCanvas | null = null;
  return (src: VideoFrame | ImageBitmap, crop: BrollSegment['crop']): VideoFrame | ImageBitmap | OffscreenCanvas => {
    if (!crop) return src;
    const fw = 'displayWidth' in src ? src.displayWidth : src.width;
    const fh = 'displayHeight' in src ? src.displayHeight : src.height;
    const w = Math.max(2, Math.round(crop.w * fw)), h = Math.max(2, Math.round(crop.h * fh));
    if (!cv || cv.width !== w || cv.height !== h) cv = new OffscreenCanvas(w, h);
    const c = cv.getContext('2d')!;
    c.drawImage(src, crop.x * fw, crop.y * fh, crop.w * fw, crop.h * fh, 0, 0, w, h);
    return cv;
  };
}

export interface BrollEncodeOpts extends ClipEncodeSpec {
  sourceFile: File;
  logoImg: ImageBitmap | null;
  brolls: BrollSegment[];
  signal: AbortSignal;
  onProgress: (framesDone: number) => void;
}

/** Budget for pre-decoded boxed B-roll frames (they're held as bitmaps). */
const BOX_FRAME_BUDGET_BYTES = 160 * 1024 * 1024;

type DecodeJob = Parameters<typeof import('./mp4Decoder').decodeClipFrames>[0];

/**
 * Frames of a file at the asked times. MP4s go through the fast decoder; files
 * it can't open (MKV, WebM, MOV and AVI screen recordings, WebM B-roll) are
 * read by seeking a <video> element to each time, so B-roll still renders.
 */
async function clipFrames(job: DecodeJob): Promise<void> {
  const { decodeClipFrames } = await import('./mp4Decoder');
  let produced = 0;
  const onFrame = job.onFrame;
  try {
    await decodeClipFrames({ ...job, onFrame: (f, k) => { produced++; onFrame(f, k); } });
    return;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' || produced > 0 || typeof document === 'undefined') throw err;
    console.warn('Reading this video by seeking (not an MP4 the fast reader opens):', (err as Error)?.message ?? err);
  }
  const total = job.frameTimes?.total ?? Math.ceil(job.durationSec * job.fps);
  const at = job.frameTimes ? (k: number) => job.frameTimes!.at(k) : (k: number) => job.startSec + k / job.fps;
  const url = URL.createObjectURL(job.file);
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error('This video can’t be read by the browser'));
      v.src = url;
    });
    const end = Math.max(0, (Number.isFinite(v.duration) ? v.duration : Infinity) - 0.001);
    for (let k = 0; k < total; k++) {
      job.signal.throwIfAborted();
      while (job.paused?.()) { await new Promise((r) => setTimeout(r, 2)); job.signal.throwIfAborted(); }
      const t = Math.max(0, Math.min(at(k), end));
      if (Math.abs(v.currentTime - t) > 1e-4 || v.readyState < 2) {
        await new Promise<void>((resolve, reject) => {
          const done = () => { v.removeEventListener('seeked', done); v.removeEventListener('error', fail); resolve(); };
          const fail = () => { v.removeEventListener('seeked', done); v.removeEventListener('error', fail); reject(new Error('Seeking the video failed')); };
          v.addEventListener('seeked', done);
          v.addEventListener('error', fail);
          v.currentTime = t;
        });
      }
      const frame = new VideoFrame(v, { timestamp: Math.round(t * 1_000_000) });
      try { onFrame(frame, k); } finally { try { frame.close(); } catch { /* already closed */ } }
    }
  } finally {
    v.removeAttribute('src');
    try { v.load(); } catch { /* ignore */ }
    URL.revokeObjectURL(url);
  }
}

/**
 * Encode a clip with B-roll, matching the preview (shared brollFx):
 *
 *  - Full-screen items: the output is split into SOURCE and B-ROLL segments,
 *    each decoded from its own file, one at a time (bounded memory). At each
 *    boundary the incoming segment animates in over a held copy of the
 *    outgoing segment's last video frame (fade, slide, zoom, wipe, pop);
 *    leaving, the B-roll's held last frame animates out over the speaker.
 *  - Boxed items: decoded up front at box size (frame rate lowered if needed
 *    to stay under a memory budget) and drawn over the speaker footage,
 *    under the logo, title and captions.
 *  - Photos: one bitmap with a slow Ken Burns zoom.
 *
 * A B-roll that fails to decode falls back to the speaker footage.
 */
export async function encodeWithBrollToH264(opts: BrollEncodeOpts): Promise<Uint8Array> {
  if (typeof VideoEncoder === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    throw new Error('WebCodecs/OffscreenCanvas unavailable in this context');
  }
  const { sourceFile, logoImg, brolls, fps, totalFrames, signal, onProgress } = opts;
  const W = opts.outputWidth, H = opts.outputHeight;
  const { renderFrame } = await import('./canvasRenderer');
  const fxLib = await import('@viral-clipper/shared/rendering/brollFx');
  const T = fxLib.BROLL_TRANSITION_SEC;

  const encodedChunks: EncodedVideoChunk[] = [];
  let encoderError: Error | null = null;
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | null;
  if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable');
  const encoder = new VideoEncoder({
    output: (chunk) => encodedChunks.push(chunk),
    error: (e) => { encoderError = e as Error; },
  });
  const configured = await configureVideoEncoder(encoder, W, H, fps, !!opts.preferSoftware, bitrateFor(opts));
  if (!configured) {
    try { encoder.close(); } catch { /* ignore */ }
    throw new Error('VideoEncoder: no supported H.264 configuration for this output');
  }

  const clampSeg = (s: BrollSegment) => ({
    ...s,
    startFrame: Math.max(0, Math.min(s.startFrame, totalFrames)),
    endFrame: Math.max(0, Math.min(s.endFrame, totalFrames)),
  });
  const all = brolls.map(clampSeg).filter((s) => s.endFrame > s.startFrame).sort((x, y) => x.startFrame - y.startFrame);
  const fullItems = all.filter((s) => !s.placement);
  const boxItems = all.filter((s) => !!s.placement);
  /** Split screen at output frame gi: the band left for the speaker, when a full-width piece covers half the frame. */
  const bandAt = (gi: number) => {
    for (const s of boxItems) if (gi >= s.startFrame && gi < s.endFrame) { const b = fxLib.speakerBand(s.placement); if (b) return b; }
    return null;
  };

  // A held split tail must never leak into an unverified or B-roll frame.
  const splitOn = opts.styleConfig.export?.auto_split_faces === true || opts.styleConfig.export?.auto_split_screen_share === true;
  const T_FRAMES = Math.max(1, Math.round(fps * T));

  // ── Photos: decode once.
  const images = new Map<BrollSegment, ImageBitmap>();
  const masks = new Map<BrollSegment, ImageBitmap>();
  const scenes = await import('@viral-clipper/shared/rendering/scenes');
  for (const s of all) {
    if (s.kind === 'image' && s.bigWord && s.mask) {
      try { masks.set(s, await createImageBitmap(s.mask)); } catch { /* no cut-out: the word sits over the photo */ }
    }
    if (s.kind !== 'image') continue;
    try {
      const full = await createImageBitmap(s.file);
      if (s.crop) {
        const c = s.crop;
        images.set(s, await createImageBitmap(full, Math.round(c.x * full.width), Math.round(c.y * full.height), Math.max(2, Math.round(c.w * full.width)), Math.max(2, Math.round(c.h * full.height))));
        full.close();
      } else images.set(s, full);
    } catch (err) { console.warn('B-roll photo unreadable; skipped:', err); }
  }

  // ── Boxed videos: pre-decode at box size.
  type BoxFrames = { frames: ImageBitmap[]; fpsB: number };
  const boxFrames = new Map<BrollSegment, BoxFrames>();
  {
    let used = 0;
    for (const s of boxItems) {
      if (s.kind === 'image' || s.kind === 'scene') continue;
      const r = fxLib.placementRect(s.placement, W, H);
      const spanSec = (s.endFrame - s.startFrame) / fps;
      const left = Math.max(BOX_FRAME_BUDGET_BYTES - used, 16 * 1024 * 1024);
      // Keep full frame rate if possible: store smaller frames first (down
      // to half size, scaled back up when drawn), only then drop frames.
      const res = Math.max(0.5, Math.min(1, Math.sqrt(left / (r.w * r.h * 4 * fps * Math.max(spanSec, 0.1)))));
      const bw = Math.max(16, Math.round(r.w * res)), bh = Math.max(16, Math.round(r.h * res));
      const fpsB = Math.max(4, Math.min(fps, Math.floor(left / (bw * bh * 4 * Math.max(spanSec, 0.1)))));
      const count = Math.max(1, Math.ceil(spanSec * fpsB));
      const dur = Math.max(s.clipDurationSec, 0.2);
      const tmp = new OffscreenCanvas(bw, bh);
      const tctx = tmp.getContext('2d')!;
      const frames: ImageBitmap[] = [];
      try {
        await clipFrames({
          file: s.file, startSec: Math.min(s.mediaOffsetSec ?? 0, Math.max(0, dur - 1 / fpsB)), durationSec: Math.min(spanSec + 1 / fpsB, Math.max(dur - (s.mediaOffsetSec ?? 0), 1 / fpsB)), fps: fpsB, signal,
          frameTimes: { at: (j: number) => Math.min((s.mediaOffsetSec ?? 0) + j / fpsB, Math.max(dur - 1 / fpsB, 0)), total: count },
          onFrame: (frame) => {
            const c = s.crop ?? { x: 0, y: 0, w: 1, h: 1 };
            const fw = frame.displayWidth * c.w, fh = frame.displayHeight * c.h;
            const k = Math.max(bw / fw, bh / fh);
            tctx.drawImage(frame, c.x * frame.displayWidth, c.y * frame.displayHeight, fw, fh, (bw - fw * k) / 2, (bh - fh * k) / 2, fw * k, fh * k);
            frames.push(tmp.transferToImageBitmap());
          },
        });
        if (frames.length) { boxFrames.set(s, { frames, fpsB }); used += frames.length * bw * bh * 4; }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        frames.forEach((f) => f.close());
        console.warn('Boxed B-roll failed to decode; skipped:', err);
      }
    }
  }

  /** Boxed B-roll (and photos in boxes) over the speaker at output frame gi. */
  const drawBoxes = (c: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, gi: number) => {
    for (const s of boxItems) {
      if (gi < s.startFrame || gi >= s.endFrame) continue;
      const t = (gi - s.startFrame) / fps;
      const span = (s.endFrame - s.startFrame) / fps;
      const fx = fxLib.brollFxAt(s.transition, t, span - t, undefined, s.transitionOut);
      const rect = fxLib.placementRect(s.placement, W, H);
      const kb = 1 + 0.06 * Math.min(1, t / Math.max(span, 0.01));
      const img = images.get(s);
      const look = { grade: s.grade, fit: s.fit, hud: s.hud, seed: s.seed, t };
      if (s.kind === 'scene' && s.scene) {
        c.save(); c.globalAlpha *= fx.alpha; scenes.drawScene(c, s.scene, t, span, rect); c.restore();
        continue;
      }
      if (img && s.bigWord) {
        c.save(); c.globalAlpha *= fx.alpha; scenes.drawBigWord(c, img, masks.get(s) ?? null, rect, s.bigWord, t, kb); c.restore();
        continue;
      }
      if (img) { fxLib.drawBroll(c, img, rect, fx, W, kb, look); continue; }
      const bf = boxFrames.get(s);
      if (!bf) continue;
      const f = bf.frames[Math.min(bf.frames.length - 1, Math.floor(t * bf.fpsB))];
      fxLib.drawBroll(c, f, rect, fx, W, kb, look);
    }
  };

  // ── Full-screen timeline.
  type Seg = { kind: 'source' | 'broll'; a: number; b: number; broll?: BrollSegment };
  const segs: Seg[] = [];
  let cursor = 0;
  for (const s of fullItems) {
    if (s.startFrame < cursor) continue; // skip overlaps defensively
    if (s.startFrame > cursor) segs.push({ kind: 'source', a: cursor, b: s.startFrame });
    segs.push({ kind: 'broll', a: s.startFrame, b: s.endFrame, broll: s });
    cursor = s.endFrame;
  }
  if (cursor < totalFrames) segs.push({ kind: 'source', a: cursor, b: totalFrames });
  // Where full-screen B-roll shows, on the same clock the captions use.
  const ovSec = (gi: number) => (opts.stitched ? gi / fps : opts.frameSrcTimes[Math.min(gi, opts.frameSrcTimes.length - 1)] - opts.clip.start_time);
  const brollRanges = opts.styleConfig.subtitle?.broll_captions === 'plain'
    ? segs.filter((s) => s.kind === 'broll' && s.b > s.a).map((s) => ({ start: ovSec(s.a), end: ovSec(s.b - 1) + 1 / fps }))
    : undefined;

  // Held copy of the last VIDEO layer of the previous segment (no captions).
  const held = new OffscreenCanvas(W, H);
  const heldCtx = held.getContext('2d')!;
  const incoming = new OffscreenCanvas(W, H);
  const inCtx = incoming.getContext('2d')!;
  const full = { x: 0, y: 0, w: W, h: H, radius: 0 };
  let framesDone = 0;

  /**
   * Builds the afterVideo hook for one frame: boxes, the transition across a
   * segment boundary, and keeping a copy of the video layer on the last frame.
   */
  const videoHook = (seg: Seg, prev: Seg | undefined, j: number, gi: number, keepTail: boolean) =>
    (c: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D) => {
      const t = j / fps;
      const inFrames = seg.kind === 'broll' ? Math.max(1, Math.round(fps * fxLib.transitionSec(seg.broll!.transition))) : T_FRAMES;
      if (!splitOn && prev && prev.kind !== seg.kind && j < inFrames) {
        if (seg.kind === 'broll' && seg.broll!.transition !== 'cut') {
          // B-roll coming in over the held speaker frame.
          inCtx.clearRect(0, 0, W, H);
          inCtx.drawImage(canvas, 0, 0);
          c.clearRect(0, 0, W, H);
          c.drawImage(held, 0, 0);
          // (The incoming frame is already graded/fitted; only the transition is added here.)
          fxLib.drawBroll(c, incoming, full, fxLib.brollFxAt(seg.broll!.transition, t, 999), W, 1, { seed: seg.broll!.seed });
        } else if (seg.kind === 'source' && fxLib.hasOutTail(prev.broll!.transition, prev.broll!.transitionOut)) {
          // B-roll (held last frame) going out over the speaker.
          fxLib.drawBroll(c, held, full, fxLib.brollFxAt(prev.broll!.transition, 999, T - t, undefined, prev.broll!.transitionOut), W);
        }
      }
      if (seg.kind === 'source') drawBoxes(c, gi);
      if (keepTail) { heldCtx.clearRect(0, 0, W, H); heldCtx.drawImage(canvas, 0, 0); }
    };

  const encodeCanvas = (gi: number) => {
    const bitmap = canvas.transferToImageBitmap();
    const vf = new VideoFrame(bitmap, {
      timestamp: Math.round((gi / fps) * 1_000_000),
      duration: Math.round((1 / fps) * 1_000_000),
    });
    encoder.encode(vf, { keyFrame: gi % Math.round(fps * 2) === 0 });
    vf.close();
    bitmap.close();
    framesDone++;
    onProgress(framesDone);
  };

  const emitSourceRange = async (seg: Seg, prev: Seg | undefined, wantTail: boolean) => {
    const { a, b } = seg;
    const count = b - a;
    if (count <= 0) return;
    const runs = splitMonotonicRuns(opts.frameSrcTimes.subarray(a, b));
    for (const run of runs) {
      signal.throwIfAborted();
      const runA = a + run.startIdx;
      const runCount = run.endIdx - run.startIdx;
      await clipFrames({
        file: sourceFile,
        startSec: run.minSrc,
        durationSec: Math.max(run.maxSrc - run.minSrc + 1 / fps, 1 / fps),
        fps,
        frameTimes: { at: (k: number) => opts.frameSrcTimes[runA + k], total: runCount },
        signal,
        paused: () => encoder.encodeQueueSize > 24,
        onFrame: (frame, k) => {
          if (encoderError) throw encoderError;
          const j = run.startIdx + k;
          const gi = a + j;
          renderFrame({
            video: frame, canvas,
            currentTimeSec: opts.frameSrcTimes[gi],
            clipStartSec: opts.clip.start_time,
            ...(opts.stitched ? { overlayTimeSec: gi / fps, overlayClipStartSec: 0 } : {}),
            clip: opts.clip, styleConfig: opts.styleConfig, brollRanges,
            logoImg, logoConfig: opts.logoConfig ?? null,
            pipConfig: opts.pipConfig ?? null, layoutType: opts.layoutType,
            pipStartSec: opts.pipStartSec, pipEndSec: opts.pipEndSec,
            width: W, height: H,
            faceCenter: opts.faceCenters?.[gi] ?? null,
            autoSplitFrame: opts.autoSplitFrames?.[gi] ?? null,
            regionCrops: opts.regionCrops ?? undefined,
            layoutRange: opts.layoutRange ?? undefined,
            videoBand: bandAt(gi),
            splitLineColor: opts.styleConfig.export?.split_line_color,
            splitLineWidth: opts.styleConfig.export?.split_line_width,
            afterVideo: videoHook(seg, prev, j, gi, wantTail && j === count - 1),
          });
          encodeCanvas(gi);
        },
      });
    }
  };

  const cropFrame = cropper();
  const renderBrollFrame = (seg: Seg, prev: Seg | undefined, src: VideoFrame | ImageBitmap | OffscreenCanvas, j: number, wantTail: boolean, noKenBurns = false) => {
    const count = seg.b - seg.a;
    const gi = seg.a + j;
    const z = noKenBurns ? 1 : 1 + (1.1 - 1) * (count > 1 ? j / (count - 1) : 0);
    renderFrame({
      video: src, canvas,
      currentTimeSec: opts.frameSrcTimes[gi],
      clipStartSec: opts.clip.start_time,
      ...(opts.stitched ? { overlayTimeSec: gi / fps, overlayClipStartSec: 0 } : {}),
      clip: opts.clip, styleConfig: opts.styleConfig, brollRanges,
      logoImg, logoConfig: opts.logoConfig ?? null,
      pipConfig: null, layoutType: 'standard',
      width: W, height: H,
      faceCenter: null, bgZoom: z,
      videoLook: { grade: seg.broll!.grade, fit: seg.broll!.fit, hud: seg.broll!.hud, t: j / fps },
      autoSplitFrame: null, // B-roll is not the verified source frame.
      afterVideo: videoHook(seg, prev, j, gi, wantTail && j === count - 1),
    });
    encodeCanvas(gi);
  };

  try {
    for (let si = 0; si < segs.length; si++) {
      const seg = segs[si];
      const prev = segs[si - 1];
      const next = segs[si + 1];
      const wantTail = !!next && next.kind !== seg.kind;

      signal.throwIfAborted();
      if (encoderError) throw encoderError;
      if (seg.b - seg.a <= 0) continue;

      if (seg.kind === 'source') {
        await emitSourceRange(seg, prev, wantTail);
        continue;
      }

      const broll = seg.broll!;
      const count = seg.b - seg.a;
      const img = images.get(broll);
      // Scenes and big-word photos are painted per frame, then go through the normal frame path.
      if ((broll.kind === 'scene' && broll.scene) || (img && broll.bigWord)) {
        const paint = new OffscreenCanvas(W, H);
        const pc = paint.getContext('2d')!;
        const full = { x: 0, y: 0, w: W, h: H };
        for (let j = 0; j < count; j++) {
          signal.throwIfAborted();
          while (encoder.encodeQueueSize > 24) await new Promise((r) => setTimeout(r, 2));
          pc.clearRect(0, 0, W, H);
          if (broll.scene) scenes.drawScene(pc, broll.scene, j / fps, count / fps, full);
          else scenes.drawBigWord(pc, img!, masks.get(broll) ?? null, full, broll.bigWord!, j / fps, 1 + 0.1 * (count > 1 ? j / (count - 1) : 0));
          renderBrollFrame(seg, prev, paint, j, wantTail, true);
        }
        continue;
      }
      if (broll.kind === 'image') {
        if (!img) { await emitSourceRange(seg, prev, wantTail); continue; }
        for (let j = 0; j < count; j++) {
          signal.throwIfAborted();
          while (encoder.encodeQueueSize > 24) await new Promise((r) => setTimeout(r, 2));
          renderBrollFrame(seg, prev, img, j, wantTail);
        }
        continue;
      }
      const dur = Math.max(broll.clipDurationSec, 0.2);
      const before = framesDone;
      try {
        await clipFrames({
          file: broll.file,
          startSec: Math.min(broll.mediaOffsetSec ?? 0, Math.max(0, dur - 1 / fps)),
          durationSec: Math.min(count / fps + 1 / fps, Math.max(dur - (broll.mediaOffsetSec ?? 0), 1 / fps)),
          fps,
          // No looping: clamp to the clip's last frame if the span outlasts it.
          frameTimes: { at: (j: number) => Math.min((broll.mediaOffsetSec ?? 0) + j / fps, Math.max(dur - 1 / fps, 0)), total: count },
          signal,
          paused: () => encoder.encodeQueueSize > 24,
          onFrame: (frame, j) => {
            if (encoderError) throw encoderError;
            renderBrollFrame(seg, prev, cropFrame(frame, broll.crop) as VideoFrame, j, wantTail);
          },
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        if (encoderError) throw encoderError;
        if (framesDone !== before) throw err; // partly written: can't safely redo
        // B-roll wouldn't decode — keep the speaker on screen for this span.
        console.warn('B-roll segment failed to decode; using source footage instead:', err);
        await emitSourceRange({ kind: 'source', a: seg.a, b: seg.b }, prev, wantTail);
      }
    }
  } finally {
    images.forEach((b) => b.close());
    boxFrames.forEach((bf) => bf.frames.forEach((f) => f.close()));
  }

  if (encoderError) throw encoderError;
  await encoder.flush();
  if (encoderError) throw encoderError;
  try { if (encoder.state !== 'closed') encoder.close(); } catch { /* ignore */ }
  const h264 = chunksToAnnexB(encodedChunks);
  try {
    checkComplete(h264, opts.totalFrames, 'B-roll encode');
  } catch (err) {
    if (opts.preferSoftware) throw err;
    console.warn(`${(err as Error).message}; rendering again with the software encoder.`);
    return encodeWithBrollToH264({ ...opts, preferSoftware: true });
  }
  return h264;
}
