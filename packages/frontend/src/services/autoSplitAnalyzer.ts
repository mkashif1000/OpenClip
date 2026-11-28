import { getFaceDetector } from './faceTracker';
import { decodeClipFrames } from './mp4Decoder';
import { analyzeScreenShareFrame, isScreenShareContinuous, type ScreenShareFrameAnalysis } from './screenSharePolicy';
import { detectScreenShareFaces } from './screenShareDetector';
import {
  AUTO_SPLIT_POLICY, buildAutoSplitCrops, isAutoSplitHardCut,
  isAutoSplitPairContinuous, isAutoSplitSourceContinuous, isAutoSplitSourceFrameFresh,
  selectAutoSplitFaces, lerpAutoSplitCrop, smoothAutoSplitCrops,
  type AutoSplitCrop, type AutoSplitFacePair, type AutoSplitFrame,
} from './autoSplitPolicy';

export interface AutoSplitAnalysisOptions {
  file: File;
  frameSrcTimes: Float64Array;
  fps: number;
  outputWidth: number;
  outputHeight: number;
  /** Full face detection every N frames (frames between reuse it unless the shot cuts). Default 1 = every frame. */
  analysisStride?: number;
  autoSplitFaces?: boolean;
  autoSplitScreenShare?: boolean;
  /** Most people a split shows: 2 (stacked), 3 (stacked thirds) or 4 (2×2 grid). */
  maxPeople?: number;
  signal: AbortSignal;
  onProgress?: (done: number) => void;
}

interface FrameAnalysis {
  timestampUs: number;
  width: number;
  height: number;
  faces: AutoSplitFacePair | null;
  screenShare: ScreenShareFrameAnalysis | null;
  kind: 'faces' | 'screen-share' | null;
  crops: AutoSplitCrop[] | null;
  signature: Uint8ClampedArray;
}

/** What one output index saw. Decisions are made afterwards, per shot. */
interface FrameRecord {
  timestampUs: number;
  /** Starts a new shot: scene cut, edit jump, stale frame or size change. */
  shotStart: boolean;
  /** False when the decoder had no fresh frame for this index. */
  usable: boolean;
  analysis: FrameAnalysis | null;
}

/**
 * Frame-accurate export pre-pass, in two phases:
 *
 * 1. Every output index is decoded at its exact edited source time (same
 *    sample selection as the renderer) and analysed independently.
 * 2. The timeline is cut into shots (scene cuts, edit jumps). Inside a shot,
 *    verified detections form runs; short dropouts (a blink, a head turn,
 *    a missed detection) are bridged when the faces before and after are
 *    clearly the same people. Runs switch EXACTLY on the cut frame — no guard
 *    frames there — and keep a small guard only where a split starts or ends
 *    mid-shot. Crops are smoothed across the run so they never jitter.
 *
 * Decode/detection failures invalidate the whole pass; never seek.
 */
export async function buildAutoSplitFrames(opts: AutoSplitAnalysisOptions): Promise<(AutoSplitFrame | null)[]> {
  const { file, frameSrcTimes, fps, outputWidth, outputHeight, signal, onProgress,
    autoSplitFaces = true, autoSplitScreenShare = false } = opts;
  const maxPeople = Math.max(2, Math.min(4, Math.round(opts.maxPeople ?? 2)));
  signal.throwIfAborted();
  const frames: (AutoSplitFrame | null)[] = new Array(frameSrcTimes.length).fill(null);
  if ((!autoSplitFaces && !autoSplitScreenShare) || frames.length === 0 || !Number.isFinite(fps) || fps <= 0
    || !Number.isFinite(outputWidth) || !Number.isFinite(outputHeight)
    || outputWidth <= 0 || outputWidth >= outputHeight) return frames;
  for (let i = 0; i < frameSrcTimes.length; i++) {
    if (!Number.isFinite(frameSrcTimes[i]) || frameSrcTimes[i] < 0
      || (i > 0 && frameSrcTimes[i] < frameSrcTimes[i - 1])) return frames;
  }

  const records: FrameRecord[] = new Array(frameSrcTimes.length);

  try {
    const detector = await getFaceDetector();
    signal.throwIfAborted();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: autoSplitScreenShare });
    // Zoomed quadrant passes (small faces in wide shots / webcam insets).
    const zoomCanvas = document.createElement('canvas');
    const signatureCanvas = document.createElement('canvas');
    signatureCanvas.width = AUTO_SPLIT_POLICY.signatureWidth;
    signatureCanvas.height = AUTO_SPLIT_POLICY.signatureHeight;
    const signatureContext = signatureCanvas.getContext('2d', { willReadFrequently: true });
    if (!context || !signatureContext) return frames;

    let cached: FrameAnalysis | null = null;
    let cachedSource: WeakRef<VideoFrame> | null = null;
    let previous: { requestedSec: number; analysis: FrameAnalysis } | null = null;
    let processed = 0;
    // Cheap per-frame fingerprint (tiny thumbnail) for spotting hard cuts.
    const signatureOf = (frame: VideoFrame) => {
      signatureContext.drawImage(frame, 0, 0, signatureCanvas.width, signatureCanvas.height);
      return signatureContext.getImageData(0, 0, signatureCanvas.width, signatureCanvas.height).data;
    };
    const analyze = (frame: VideoFrame, signature: Uint8ClampedArray): FrameAnalysis => {
      const width = Math.min(AUTO_SPLIT_POLICY.detectionWidth, frame.displayWidth);
      const height = Math.max(2, Math.round(frame.displayHeight * width / frame.displayWidth));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(frame, 0, 0, width, height);
      const detections = detector.detect(canvas).detections;
      let zoomed: ReturnType<typeof detectScreenShareFaces> | null = null;
      const zoomedDetections = () => (zoomed ??= detectScreenShareFaces(detector, canvas, width, height, zoomCanvas, detections));
      let detectedFaces = autoSplitFaces ? selectAutoSplitFaces(detections, width, height, maxPeople) : null;
      // Wide two-shots often have faces too small for the full-frame pass;
      // retry with the zoomed passes before giving up on this frame.
      if (autoSplitFaces && !detectedFaces && detections.length < 2) {
        detectedFaces = selectAutoSplitFaces(zoomedDetections(), width, height, maxPeople);
      }
      const screenShare = autoSplitScreenShare ? analyzeScreenShareFrame({
        detections: zoomedDetections(),
        pixels: context.getImageData(0, 0, width, height).data, width, height,
        sourceWidth: frame.displayWidth, sourceHeight: frame.displayHeight, outputWidth, outputHeight,
      }) : null;
      const faces = screenShare ? null : detectedFaces;
      const crops = screenShare?.crops ?? (faces
        ? buildAutoSplitCrops(faces, frame.displayWidth, frame.displayHeight, outputWidth, outputHeight) : null);
      return {
        timestampUs: frame.timestamp, width: frame.displayWidth, height: frame.displayHeight, faces,
        screenShare, kind: screenShare ? 'screen-share' : crops ? 'faces' : null, crops, signature,
      };
    };
    // Full detection on about 5 frames a second (3 on slow computers), and
    // on every frame where the shot changes; frames in between reuse the last
    // result. Same decisions, a fraction of the work, and the app stays usable.
    const stride = Math.max(1, Math.round(opts.analysisStride ?? 1));
    let lastFull = -Infinity;

    const decoded = await decodeClipFrames({
      file,
      startSec: frameSrcTimes[0],
      durationSec: frameSrcTimes[frameSrcTimes.length - 1] - frameSrcTimes[0] + 1 / fps,
      fps,
      signal,
      frameTimes: { at: (index) => frameSrcTimes[index], total: frameSrcTimes.length },
      onFrame: (frame, index) => {
        signal.throwIfAborted();
        if (index !== processed || index >= frames.length || !Number.isSafeInteger(frame.timestamp)
          || frame.displayWidth <= 0 || frame.displayHeight <= 0) {
          throw new Error('Auto split received an invalid decoded frame');
        }
        const requestedSec = frameSrcTimes[index];
        if (!isAutoSplitSourceFrameFresh(requestedSec, frame.timestamp)) {
          records[index] = { timestampUs: frame.timestamp, shotStart: true, usable: false, analysis: null };
          previous = null;
          cached = null;
          cachedSource = null;
          processed++;
          onProgress?.(processed);
          return;
        }
        const sourceContinuous = previous !== null && isAutoSplitSourceContinuous(
          previous.requestedSec, requestedSec, previous.analysis.timestampUs, frame.timestamp, fps,
        );
        const signature = signatureOf(frame);
        const sameFrame = sourceContinuous && cachedSource?.deref() === frame && cached?.timestampUs === frame.timestamp
          && cached.width === frame.displayWidth && cached.height === frame.displayHeight;
        const cut = !previous || previous.analysis.width !== frame.displayWidth || previous.analysis.height !== frame.displayHeight
          || isAutoSplitHardCut(previous.analysis.signature, signature);
        const reuse = !cut && sourceContinuous && cached && index - lastFull < stride;
        const analysis: FrameAnalysis = sameFrame ? cached!
          : reuse ? { ...cached!, timestampUs: frame.timestamp, signature }
          : analyze(frame, signature);
        if (!sameFrame && !reuse) lastFull = index;
        const shotStart = !previous || !sourceContinuous
          || previous.analysis.width !== analysis.width || previous.analysis.height !== analysis.height
          || isAutoSplitHardCut(previous.analysis.signature, analysis.signature);
        records[index] = { timestampUs: frame.timestamp, shotStart, usable: true, analysis };
        cached = analysis;
        cachedSource = typeof WeakRef === 'function' ? new WeakRef(frame) : null;
        previous = { requestedSec, analysis };
        processed++;
        onProgress?.(processed);
      },
    });
    signal.throwIfAborted();
    if (processed !== frames.length || decoded !== frames.length) throw new Error('Incomplete auto split analysis');
    decideRuns(records, frames, fps);
    return frames;
  } catch (error) {
    // Some decoder errors are wrapped, so the signal is authoritative even
    // when its custom abort reason is not an Error named AbortError.
    signal.throwIfAborted();
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error;
    console.warn('Auto split analysis failed; using the regular layout:', error);
    return frames.fill(null);
  }
}

const isHit = (r: FrameRecord | undefined) => !!r?.usable && !!r.analysis?.kind && !!r.analysis.crops;

/** Same people / same inset between two verified frames of one shot. */
function sameSubject(a: FrameAnalysis, b: FrameAnalysis): boolean {
  if (a.kind !== b.kind) return false;
  if (a.faces && b.faces) return isAutoSplitPairContinuous(a.faces, b.faces);
  if (a.screenShare && b.screenShare) return isScreenShareContinuous(a.screenShare, b.screenShare);
  return false;
}

function decideRuns(records: FrameRecord[], frames: (AutoSplitFrame | null)[], fps: number): void {
  const maxGap = Math.max(1, Math.round(AUTO_SPLIT_POLICY.maxBridgeSeconds * fps));
  const minRun = Math.max(3, Math.ceil(AUTO_SPLIT_POLICY.minRunSeconds * fps));
  const guard = Math.max(1, Math.ceil(AUTO_SPLIT_POLICY.boundaryGuardSeconds * fps));
  const radius = Math.max(1, Math.round(AUTO_SPLIT_POLICY.cropSmoothingSeconds * fps));

  // Shots: [start, end) ranges of usable frames between hard boundaries.
  let i = 0;
  while (i < records.length) {
    if (!records[i].usable) { i++; continue; }
    const shotStart = i;
    let shotEnd = i + 1;
    while (shotEnd < records.length && records[shotEnd].usable && !records[shotEnd].shotStart) shotEnd++;
    buildShot(records, frames, shotStart, shotEnd, { maxGap, minRun, guard, radius });
    i = shotEnd;
  }
}

function buildShot(
  records: FrameRecord[], frames: (AutoSplitFrame | null)[], shotStart: number, shotEnd: number,
  p: { maxGap: number; minRun: number; guard: number; radius: number },
): void {
  let k = shotStart;
  while (k < shotEnd) {
    if (!isHit(records[k])) { k++; continue; }
    // Grow a run from this hit, bridging short gaps to the same subject.
    const hits = [k];
    let last = k;
    let j = k + 1;
    while (j < shotEnd) {
      if (isHit(records[j])) {
        if (!sameSubject(records[last].analysis!, records[j].analysis!)) break;
        if (j - last - 1 > p.maxGap) break;
        hits.push(j);
        last = j;
      } else if (j - last > p.maxGap) {
        break;
      }
      j++;
    }
    let runStart = hits[0];
    let runEnd = last + 1; // exclusive
    // Guard frames only where the split starts/ends mid-shot. At a real cut
    // the split must switch on that exact frame.
    if (runStart !== shotStart) runStart += p.guard;
    if (runEnd !== shotEnd) runEnd -= p.guard;
    if (runEnd - runStart >= p.minRun) fillRun(records, frames, hits, runStart, runEnd, p.radius);
    k = last + 1;
  }
}

function fillRun(
  records: FrameRecord[], frames: (AutoSplitFrame | null)[], hits: number[],
  runStart: number, runEnd: number, radius: number,
): void {
  // Per-index crops: verified frames use their own; bridged frames are
  // interpolated between the verified neighbours. One list per pane (a run
  // always has the same number of people: sameSubject checks it).
  const paneCount = records[hits[0]].analysis!.crops!.length;
  const panes: AutoSplitCrop[][] = Array.from({ length: paneCount }, () => []);
  const owner: FrameAnalysis[] = [];
  let h = 0;
  for (let idx = hits[0]; idx <= hits[hits.length - 1]; idx++) {
    while (h < hits.length - 1 && hits[h + 1] <= idx) h++;
    const a = records[hits[h]].analysis!;
    const nextIdx = hits[Math.min(h + 1, hits.length - 1)];
    const b = records[nextIdx].analysis!;
    const t = nextIdx === hits[h] ? 0 : (idx - hits[h]) / (nextIdx - hits[h]);
    for (let k = 0; k < paneCount; k++) panes[k].push(lerpAutoSplitCrop(a.crops![k], (b.crops![k] ?? a.crops![k]), t));
    owner.push(a);
  }
  const faces = owner[0].kind === 'faces';
  const smooth = panes.map((list) => (faces ? smoothAutoSplitCrops(list, radius) : list));
  const s0 = smooth[0];
  for (let idx = runStart; idx < runEnd; idx++) {
    const off = idx - hits[0];
    const record = records[idx];
    if (!record.usable || off < 0 || off >= s0.length) continue;
    const a = owner[off];
    // The renderer matches this against the actual decoded frame timestamp.
    frames[idx] = a.screenShare
      ? { sourceTimestampUs: record.timestampUs, crops: [smooth[0][off], smooth[1][off]], kind: 'screen-share',
        splitRatio: a.screenShare.splitRatio, webcam: a.screenShare.webcam }
      : { sourceTimestampUs: record.timestampUs, crops: smooth.map((list) => list[off]) };
  }
}
