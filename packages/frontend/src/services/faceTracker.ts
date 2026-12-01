import { getPerformanceProfile, yieldToBrowser } from './performanceProfile';
import { rapidFacePath } from './layoutPlanner';

/**
 * On-device face tracking (MediaPipe BlazeFace) for auto-centering the
 * speaker. A pre-pass samples the clip, detects all visible faces, then follows
 * one face with temporal continuity. This prevents the crop from jumping to a
 * nearby guest on every frame; a significantly larger/closer face can still
 * take focus, which is a useful visual active-speaker heuristic without cloud
 * diarization or an audio upload.
 *
 * Wasm + model (~1 MB total) load from CDNs on first use and are cached by
 * the browser. If no face is found in enough samples, returns null and the
 * render falls back to the regular centered crop.
 */

export interface FaceTrack {
  /** Smoothed normalized face center (0-1) at an absolute source time, or null. */
  at(t: number): { x: number; y: number } | null;
  /** The other person in the shot (second face) near time t, for reaction cutaways. */
  listenerAt?(t: number): { x: number; y: number } | null;
}

export type FaceTrackingMode = 'smart' | 'rapid' | 'largest' | 'active' | 'subject';

// The detection engine (wasm) is downloaded on request into Cache Storage
// (COEP-safe). The model is vendored same-origin (public/models) so it works
// under COEP require-corp without depending on a CDN's CORP headers.
const MODEL_URL = '/models/blaze_face_short_range.tflite';

const DETECT_WIDTH = 384;

/** Raw IMAGE-mode detections; consumers must apply their own confidence policy. */
export interface FaceDetection {
  boundingBox?: { originX: number; originY: number; width: number; height: number };
  /** BlazeFace keypoints (normalized): eyes, nose tip, mouth centre, ears. */
  keypoints?: Array<{ x: number; y: number }>;
  categories?: Array<{ score: number; categoryName?: string }>;
}

export type FaceDetector = {
  detect(src: CanvasImageSource): {
    detections: FaceDetection[];
  };
};

let detectorPromise: Promise<FaceDetector> | null = null;

/** Drop the loaded detector (before deleting its files). */
export function releaseFaceDetector(): void {
  const p = detectorPromise;
  detectorPromise = null;
  void p?.then((d) => (d as unknown as { close?: () => void }).close?.()).catch(() => {});
}

export async function getFaceDetector(): Promise<FaceDetector> {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      // The detection engine is only ever loaded from the copy the user chose
      // to download (Settings → AI models); never fetched silently.
      const mm = await import('./modelManager');
      await mm.requireModel(mm.FACE_MODEL);
      const cache = await caches.open(mm.MODELS_CACHE);
      const [js, wasm] = await Promise.all(mm.FACE_FILES.map(async (u) => URL.createObjectURL(await (await cache.match(u))!.blob())));
      const { FaceDetector } = await import('@mediapipe/tasks-vision');
      const vision = { wasmLoaderPath: js, wasmBinaryPath: wasm };
      return FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.4,
      }) as unknown as FaceDetector;
    })();
    detectorPromise.catch(() => { detectorPromise = null; });
  }
  return detectorPromise;
}

interface Sample { t: number; x: number | null; y: number | null; area?: number; /** Speaker changed here: jump, don't pan. */ cut?: boolean }

/**
 * Build a face track for [startSec, endSec] of the source video.
 * Returns null when faces aren't reliably present (caller uses centered crop).
 */
export async function buildFaceTrack(opts: {
  videoOpfsId: string;
  startSec: number;
  endSec: number;
  signal?: AbortSignal;
  mode?: FaceTrackingMode;
}): Promise<FaceTrack | null> {
  const { videoOpfsId, startSec, endSec, signal, mode = 'smart' } = opts;
  const profile = getPerformanceProfile();
  // Rapid face-lock samples tightly (6–15 FPS by hardware tier) so fast turns stay centered;
  // active speaker needs ~6–8 FPS to read mouth movement.
  const sampleFps = mode === 'rapid'
    ? (profile.tier === 'low' ? 6 : profile.tier === 'balanced' ? 10 : 15)
    : mode === 'active'
      ? Math.min(8, Math.max(profile.faceSampleFps, 6))
      : profile.faceSampleFps;
  // Subject mode uses the object detector instead of faces.
  const detector = mode === 'subject' ? await (await import('./subjectTracker')).getObjectDetector() : await getFaceDetector();
  const subjectPicker = mode === 'subject' ? (await import('./subjectTracker')).pickSubject : null;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return null;

  const samples: Sample[] = [];
  // Second face per sample (the listener), for reaction cutaways.
  const listeners: Array<{ t: number; x: number; y: number }> = [];
  let previous: { x: number; y: number; area: number } | null = null;
  const speaker = mode === 'active' ? createActiveSpeakerPicker() : null;
  const pushDetection = (t: number, srcW: number, srcH: number, source: CanvasImageSource) => {
    const scale = DETECT_WIDTH / srcW;
    canvas.width = DETECT_WIDTH;
    canvas.height = Math.max(2, Math.round(srcH * scale));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const res = detector.detect(canvas);
    if (subjectPicker) {
      const pick = subjectPicker(res.detections ?? [], canvas.width, canvas.height, previous);
      if (pick) previous = pick;
      samples.push(pick ? { t, x: pick.x, y: pick.y, area: pick.area } : { t, x: null, y: null });
      return;
    }
    if (speaker) {
      const pick = speaker.push(t, res.detections ?? [], canvas);
      samples.push(pick ? { t, x: pick.x, y: pick.y, area: pick.area, cut: pick.cut } : { t, x: null, y: null });
      return;
    }
     const faces = (res.detections ?? [])
       .filter((d) => !!d.boundingBox)
       .map((d) => {
         const b = d.boundingBox!;
         const cx = (b.originX + b.width / 2) / canvas.width;
         const cy = (b.originY + b.height / 2) / canvas.height;
         // Rapid face-lock anchors tightly on the nose tip blended with face centre.
         const nose = mode === 'rapid' ? d.keypoints?.[2] : undefined;
         const x = nose && nose.x > 0 && nose.x < 1 ? nose.x * 0.65 + cx * 0.35 : cx;
         const y = nose && nose.y > 0 && nose.y < 1 ? nose.y * 0.45 + cy * 0.55 : cy;
         return { x, y, area: (b.width * b.height) / (canvas.width * canvas.height) };
       });
     let best = faces.sort((a, b) => b.area - a.area)[0];
     if ((mode === 'smart' || mode === 'rapid') && previous && faces.length > 1) {
       // Prefer the continuing face; switch only when another face is clearly
       // more prominent, avoiding guest-to-host crop oscillation.
       const scored = faces.map((face) => {
         const distance = Math.hypot(face.x - previous!.x, face.y - previous!.y);
         const prominence = face.area / Math.max(previous!.area, 0.0001);
         return { face, score: distance - Math.min(prominence * 0.12, 0.24) };
       }).sort((a, b) => a.score - b.score);
       best = scored[0]?.face ?? best;
     }
     if (best) previous = best;
     const other = best ? faces.filter((f) => f !== best && f.area > best!.area * 0.25 && Math.abs(f.x - best!.x) > 0.12)
       .sort((a, b) => b.area - a.area)[0] : undefined;
     if (other) listeners.push({ t, x: other.x, y: other.y });
     samples.push(
       best
         ? {
             t,
             x: best.x,
             y: best.y,
             area: best.area,
           }
        : { t, x: null, y: null },
    );
  };

  // Fast path: decode samples straight from the MP4.
  let decoded = false;
  try {
    const { decodeClipFrames } = await import('./mp4Decoder');
    const { opfsReadFile } = await import('./opfs');
    const file = await opfsReadFile(videoOpfsId);
    await decodeClipFrames({
      file,
      startSec,
      durationSec: Math.max(endSec - startSec, 0.5),
       fps: sampleFps,
      signal: signal ?? new AbortController().signal,
         onFrame: (frame, i) => {
           pushDetection(startSec + i / sampleFps, frame.displayWidth, frame.displayHeight, frame);
         },
    });
    decoded = true;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    console.warn('Face track decode pass failed, trying <video> seeks:', err);
  }

  // Fallback: sample via a seeking <video> element.
  if (!decoded) {
    try {
      const { opfsGetBlobUrl } = await import('./opfs');
      const url = await opfsGetBlobUrl(videoOpfsId);
      const video = document.createElement('video');
      video.src = url;
      video.muted = true;
      await new Promise<void>((res, rej) => {
        video.onloadedmetadata = () => res();
        video.onerror = () => rej(new Error('video load failed'));
      });
       const steps = Math.max(2, Math.floor((endSec - startSec) * sampleFps));
      for (let i = 0; i < steps; i++) {
        signal?.throwIfAborted();
         const t = startSec + i / sampleFps;
        await new Promise<void>((res) => {
          video.onseeked = () => res();
          video.currentTime = t;
        });
         pushDetection(t, video.videoWidth, video.videoHeight, video);
         await yieldToBrowser();
      }
      URL.revokeObjectURL(url);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      console.warn('Face track seek pass failed:', err);
      return null;
    }
  }

  // Need faces in a reasonable share of samples to trust the track.
  const hits = samples.filter((s) => s.x != null);
  if (!samples.length || hits.length / samples.length < 0.3) return null;

  // Fill gaps with the nearest detection, then smooth (moving average).
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].x == null) {
      const prev = [...samples.slice(0, i)].reverse().find((s) => s.x != null);
      const next = samples.slice(i + 1).find((s) => s.x != null);
      const pick = prev && next
        ? (i - samples.indexOf(prev) <= samples.indexOf(next) - i ? prev : next)
        : prev ?? next;
      samples[i] = { t: samples[i].t, x: pick!.x, y: pick!.y, cut: samples[i].cut };
    }
  }
  // Speaker segments: smoothing never mixes two speakers, so a switch is a
  // clean cut (like a multicam edit) instead of a slow pan across the room.
  const segOf: number[] = [];
  let seg = 0;
  samples.forEach((s, i) => { if (i > 0 && s.cut) seg++; segOf.push(seg); });
  const smooth = mode === 'rapid'
    ? rapidFacePath(samples.map((s) => ({ t: s.t, x: s.x as number, y: s.y as number }))).map(([t, x, y], i) => ({ t, x, y, seg: segOf[i] }))
    : (() => {
        const W = mode === 'active' ? 3 : 2; // ±samples — kills jitter, keeps slow pans
        return samples.map((s, i) => {
          let sx = 0, sy = 0, n = 0;
          for (let j = Math.max(0, i - W); j <= Math.min(samples.length - 1, i + W); j++) {
            if (segOf[j] !== segOf[i]) continue;
            sx += samples[j].x as number;
            sy += samples[j].y as number;
            n++;
          }
          return { t: s.t, x: sx / n, y: sy / n, seg: segOf[i] };
        });
      })();

  return {
    listenerAt(t: number) {
      // The nearest listener sighting within half a second.
      let best: { t: number; x: number; y: number } | null = null;
      for (const l of listeners) if (Math.abs(l.t - t) < 0.5 && (!best || Math.abs(l.t - t) < Math.abs(best.t - t))) best = l;
      return best ? { x: best.x, y: best.y } : null;
    },
    at(t: number) {
      if (!smooth.length) return null;
      if (t <= smooth[0].t) return { x: smooth[0].x, y: smooth[0].y };
      const lastS = smooth[smooth.length - 1];
      if (t >= lastS.t) return { x: lastS.x, y: lastS.y };
      for (let i = 0; i < smooth.length - 1; i++) {
        const a = smooth[i], b = smooth[i + 1];
        if (t >= a.t && t <= b.t) {
          // Across a speaker switch: hold, then cut at the second sample.
          if (a.seg !== b.seg) return t < b.t ? { x: a.x, y: a.y } : { x: b.x, y: b.y };
          const f = (t - a.t) / Math.max(b.t - a.t, 1e-6);
          return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        }
      }
      return { x: lastS.x, y: lastS.y };
    },
  };
}

// ─── Active speaker ─────────────────────────────────────────────────────────

const MOUTH_W = 12;
const MOUTH_H = 6;

interface SpeakerTrack {
  x: number; y: number; area: number;
  patch: Float32Array | null;
  activity: number;
  lastSeen: number;
}

/**
 * Picks the face whose mouth is moving. Each face is followed between samples
 * by position; a small grayscale patch around the BlazeFace mouth keypoint is
 * compared with the previous one, and the (brightness-normalised) difference
 * is averaged over ~1 s. Switches need a clear lead and a minimum hold, so a
 * cough or a nod doesn't cut away from the person talking.
 */
export function createActiveSpeakerPicker() {
  const tracks: SpeakerTrack[] = [];
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = MOUTH_W;
  patchCanvas.height = MOUTH_H;
  const pctx = patchCanvas.getContext('2d', { willReadFrequently: true });
  let current: SpeakerTrack | null = null;
  let lastSwitch = -Infinity;
  const MIN_HOLD = 1.4;   // seconds on a speaker before switching again
  const LEAD = 1.5;       // new speaker must be this much more active

  const readPatch = (src: HTMLCanvasElement, cx: number, cy: number, w: number, h: number): Float32Array | null => {
    if (!pctx) return null;
    pctx.drawImage(src, cx - w / 2, cy - h / 2, w, h, 0, 0, MOUTH_W, MOUTH_H);
    const data = pctx.getImageData(0, 0, MOUTH_W, MOUTH_H).data;
    const out = new Float32Array(MOUTH_W * MOUTH_H);
    let mean = 0;
    for (let i = 0; i < out.length; i++) {
      out[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
      mean += out[i];
    }
    mean /= out.length;
    for (let i = 0; i < out.length; i++) out[i] -= mean; // ignore lighting changes
    return out;
  };

  return {
    push(t: number, detections: FaceDetection[], frame: HTMLCanvasElement) {
      const W = frame.width, H = frame.height;
      const faces = detections
        .filter((d) => d.boundingBox && (d.categories?.[0]?.score ?? 1) >= 0.5)
        .map((d) => {
          const b = d.boundingBox!;
          const mouth = d.keypoints?.[3];
          return {
            x: (b.originX + b.width / 2) / W,
            y: (b.originY + b.height / 2) / H,
            area: (b.width * b.height) / (W * H),
            bw: b.width,
            mx: mouth ? mouth.x * W : b.originX + b.width / 2,
            my: mouth ? mouth.y * H : b.originY + b.height * 0.75,
          };
        })
        .filter((f) => f.bw >= 14);

      for (const f of faces) {
        let tr = tracks.find((k) => Math.hypot(k.x - f.x, k.y - f.y) < 0.12 && t - k.lastSeen < 2);
        if (!tr) { tr = { x: f.x, y: f.y, area: f.area, patch: null, activity: 0, lastSeen: t }; tracks.push(tr); }
        const patch = readPatch(frame, f.mx, f.my, f.bw * 0.55, f.bw * 0.32);
        if (patch && tr.patch) {
          let diff = 0;
          for (let i = 0; i < patch.length; i++) diff += Math.abs(patch[i] - tr.patch[i]);
          diff /= patch.length;
          tr.activity = tr.activity * 0.7 + diff * 0.3;
        }
        tr.patch = patch;
        tr.x = f.x; tr.y = f.y; tr.area = f.area; tr.lastSeen = t;
      }
      // Forget faces that left the shot.
      for (let i = tracks.length - 1; i >= 0; i--) if (t - tracks[i].lastSeen > 2) tracks.splice(i, 1);

      const visible = tracks.filter((k) => k.lastSeen === t);
      // The current speaker missed a detection (turned away, motion blur):
      // stay on them for a moment instead of cutting to whoever is left.
      const currentRecent = !!current && tracks.includes(current) && t - current.lastSeen < 0.8;
      if (!visible.length) return currentRecent && current ? { x: current.x, y: current.y, area: current.area, cut: false } : null;
      if (visible.length === 1) {
        const only = visible[0];
        if (current && current !== only && currentRecent) {
          return { x: current.x, y: current.y, area: current.area, cut: false };
        }
        const cut = !!current && current !== only;
        if (cut) lastSwitch = t;
        current = only;
        return { x: only.x, y: only.y, area: only.area, cut };
      }
      const best = visible.reduce((a, b) => (b.activity > a.activity ? b : a));
      let cut = false;
      if (!current || !visible.includes(current)) {
        cut = !!current;
        current = best;
        lastSwitch = t;
      } else if (best !== current && t - lastSwitch >= MIN_HOLD && best.activity > current.activity * LEAD + 0.5) {
        current = best;
        lastSwitch = t;
        cut = true;
      }
      return { x: current.x, y: current.y, area: current.area, cut };
    },
  };
}
