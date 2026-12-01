/**
 * Automatic layout, the browser part: look at a clip about twice a second,
 * guess the layout of each moment (one person, 2–4 people, screen share,
 * gameplay), then turn the guesses into segments whose switches land on the
 * real cut frame. Runs on this computer with the face-detection model.
 */
import { fillCrop, type LayoutSegment, type Rect01 } from '@viral-clipper/shared/rendering/geometry';
import { createActiveSpeakerPicker, getFaceDetector } from './faceTracker';
import { decodeClipFrames } from './mp4Decoder';
import { detectScreenShareFaces } from './screenShareDetector';
import { buildAutoSplitCrops, selectAutoSplitFaces } from './autoSplitPolicy';
import {
  boxEdgeScore, buildLayoutSegments, cornerFace, rapidFacePath, smoothFacePath, estimateCameraBox, findCameraBox, screenContentArea, thumbDifference,
  type AutoLayoutChoice, type FaceBox, type LayoutSample,
} from './layoutPlanner';

export interface DetectLayoutsOptions {
  file: File;
  /** Clip range, absolute source seconds. */
  clipStart: number;
  clipEnd: number;
  sourceWidth: number;
  sourceHeight: number;
  /** The layouts this video has (picked once). One person full screen is always possible. */
  choices: readonly AutoLayoutChoice[];
  /** Face-tracking style for single-person stretches ('rapid' = tight face-lock). */
  trackingMode?: 'smart' | 'rapid' | 'active' | 'largest';
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

const THUMB_W = 32, THUMB_H = 18;

/** Share of 8×8 blocks (away from the face) with almost no texture: screens have lots, camera shots few. */
function flatShare(gray: Uint8Array, W: number, H: number, face: FaceBox): number {
  let flat = 0, total = 0;
  for (let by = 0; by + 8 <= H; by += 12) for (let bx = 0; bx + 8 <= W; bx += 12) {
    const cx = (bx + 4) / W, cy = (by + 4) / H;
    if (cx > face.x - face.w && cx < face.x + face.w * 2 && cy > face.y - face.h && cy < face.y + face.h * 3) continue;
    let lo = 255, hi = 0;
    for (let y = by; y < by + 8; y += 2) for (let x = bx; x < bx + 8; x += 2) { const v = gray[y * W + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
    total++;
    if (hi - lo <= 6) flat++;
  }
  return total ? flat / total : 0;
}

export async function detectLayouts(opts: DetectLayoutsOptions): Promise<LayoutSegment[]> {
  const { file, clipStart, clipEnd, sourceWidth, sourceHeight, choices, trackingMode, signal = new AbortController().signal, onProgress } = opts;
  if (!choices.length || !(clipEnd > clipStart) || !(sourceWidth > 0) || !(sourceHeight > 0)) return [];
  const span = clipEnd - clipStart;
  const rapid = trackingMode === 'rapid';
  const step = rapid ? Math.max(0.25, span / 360) : Math.max(0.5, span / 240);
  const times: number[] = [];
  for (let t = clipStart + step / 2; t < clipEnd; t += step) times.push(t);
  if (!times.length) return [];

  const detector = await getFaceDetector();
  signal.throwIfAborted();
  const W = Math.min(768, Math.round(sourceWidth));
  const H = Math.max(2, Math.round((W * sourceHeight) / sourceWidth));
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const zoom = document.createElement('canvas');
  const thumb = document.createElement('canvas'); thumb.width = THUMB_W; thumb.height = THUMB_H;
  const tctx = thumb.getContext('2d', { willReadFrequently: true })!;
  const wantsInset = choices.includes('screen') || choices.includes('gameplay');
  const insetLayout = choices.includes('screen') ? 'screen' : 'gameplay';
  const speakerPicker = choices.includes('split-3') ? createActiveSpeakerPicker() : null;

  const samples: LayoutSample[] = [];
  const thumbs: Uint8ClampedArray[] = [];
  const grayOf = () => {
    const px = ctx.getImageData(0, 0, W, H).data;
    const g = new Uint8Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
    return g;
  };

  await decodeClipFrames({
    file, startSec: times[0], durationSec: times[times.length - 1] - times[0] + step, fps: 30, signal,
    frameTimes: { at: (i) => times[i], total: times.length },
    onFrame: (frame, i) => {
      ctx.drawImage(frame, 0, 0, W, H);
      tctx.drawImage(frame, 0, 0, THUMB_W, THUMB_H);
      thumbs[i] = tctx.getImageData(0, 0, THUMB_W, THUMB_H).data;
      const full = detector.detect(canvas).detections;
      const all = detectScreenShareFaces(detector, canvas, W, H, zoom, full);
      const faces: FaceBox[] = all.map((d) => ({
        x: d.boundingBox!.originX / W, y: d.boundingBox!.originY / H, w: d.boundingBox!.width / W, h: d.boundingBox!.height / H,
        confidence: Math.max(...(d.categories ?? []).map((c) => c.score), 0),
      }));
      let sample: LayoutSample = { t: times[i], layout: 'fill' };
      if (wantsInset) {
        const cf = cornerFace(faces);
        if (cf) {
          const gray = grayOf();
          const box = findCameraBox(gray, W, H, cf);
          const clear = faces.filter((f) => f.confidence >= 0.6);
          const bigFace = clear.some((f) => f.w > 0.17);
          const looksLikeScreen = box !== null
            || (!bigFace && clear.length === 1 && cf.w < 0.13 && flatShare(gray, W, H, cf) > 0.3);
          if (looksLikeScreen) {
            const cam = box ?? estimateCameraBox(cf, sourceWidth / sourceHeight);
            // The shared part of the screen (black bars and the camera box left out).
            const area = screenContentArea(gray, W, H, cam);
            sample = { t: times[i], layout: insetLayout, crops: insetLayout === 'screen' ? [area, cam] : [cam, area] };
          }
        }
      }
      if (sample.layout === 'fill') {
        const people = selectAutoSplitFaces(full, W, H, 4) ?? selectAutoSplitFaces(all, W, H, 4);
        const n = people?.length ?? 0;
        const want = n === 2 ? 'split-2h' : n === 3 ? 'split-3' : n === 4 ? 'split-4' : null;
        if (people && want && choices.includes(want)) {
          // For 3-person shots, detect who is speaking so they get the top pane.
          let speakerIdx: number | undefined;
          if (want === 'split-3' && speakerPicker) {
            const active = speakerPicker.push(times[i], full.length >= 3 ? full : all, canvas);
            if (active) {
              let bestIdx = 1, bestDist = Infinity;
              for (let k = 0; k < people.length; k++) {
                const cx = people[k].x + people[k].w / 2, cy = people[k].y + people[k].h / 2;
                const d = Math.hypot(cx - active.x, cy - active.y);
                if (d < bestDist) { bestDist = d; bestIdx = k; }
              }
              speakerIdx = bestDist < 0.2 ? bestIdx : 1;
            } else {
              speakerIdx = 1;
            }
          }
          const crops = buildAutoSplitCrops(people, sourceWidth, sourceHeight, 1080, 1920, speakerIdx);
          if (crops) sample = { t: times[i], layout: want, crops, ...(speakerIdx != null ? { speakerIdx } : {}) };
        }
      }
      if (sample.layout === 'fill') {
        // One person: frame the face itself (the biggest clear face), with a
        // little room on the side they're looking at; a profile's head box
        // alone would put the face at the edge.
        const best = full
          .map((d) => ({ d, conf: Math.max(...(d.categories ?? []).map((c) => c.score), 0), b: d.boundingBox! }))
          .filter((x) => x.b && x.conf >= 0.6)
          .sort((a, b) => b.b.width * b.b.height - a.b.width * a.b.height)[0];
        if (best) {
          const cx = (best.b.originX + best.b.width / 2) / W, cy = (best.b.originY + best.b.height / 2) / H;
          const nose = best.d.keypoints?.[2];
          const fx = nose && nose.x > 0 && nose.x < 1 ? nose.x * 0.7 + cx * 0.3 + 0.25 * (nose.x - cx) : cx;
          sample = { t: times[i], layout: 'fill', crops: [fillCrop({ x: fx, y: cy }, sourceWidth / sourceHeight)], focus: { x: fx, y: cy } };
        }
      }
      samples[i] = sample;
      onProgress?.(((i + 1) / times.length) * 0.9);
    },
  });
  signal.throwIfAborted();

  // Second look: a camera box found anywhere in the clip is checked again
  // where no face was seen (hands over the face, looking down). Its edges
  // alone are enough to keep the screen-share layout there.
  const insetIdx = insetLayout === 'screen' ? 1 : 0;
  const boxes = samples.filter((s) => s?.layout === insetLayout).map((s) => s.crops![insetIdx]);
  const unsure = samples.map((s, i) => (s?.layout === 'fill' ? i : -1)).filter((i) => i >= 0);
  if (boxes.length >= 2 && unsure.length) {
    const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
    const cam: Rect01 = { x: med(boxes.map((b) => b.x)), y: med(boxes.map((b) => b.y)), w: med(boxes.map((b) => b.w)), h: med(boxes.map((b) => b.h)) };
    const recheck = unsure.map((i) => times[i]);
    try {
      await decodeClipFrames({
        file, startSec: recheck[0], durationSec: recheck[recheck.length - 1] - recheck[0] + step, fps: 30, signal,
        frameTimes: { at: (j) => recheck[j], total: recheck.length },
        onFrame: (frame, j) => {
          ctx.drawImage(frame, 0, 0, W, H);
          if (boxEdgeScore(grayOf(), W, H, cam) >= 0.6) {
            const i = unsure[j];
            const area = screenContentArea(grayOf(), W, H, cam);
            samples[i] = { t: times[i], layout: insetLayout, crops: insetLayout === 'screen' ? [area, cam] : [cam, area] };
          }
          onProgress?.(0.9 + ((j + 1) / recheck.length) * 0.05);
        },
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
    }
  }

  const segments = buildLayoutSegments(samples.filter(Boolean), clipStart, clipEnd);
  if (segments.every((s) => s.layout === 'fill')) { onProgress?.(1); return []; }

  // Land each switch on the actual cut: between the two samples around it,
  // find the frame where the picture changes most.
  for (let k = 1; k < segments.length && k <= 12; k++) {
    signal.throwIfAborted();
    const b = segments[k].start;
    // Look from a little before the guessed switch (the first moments of a
    // new shot are sometimes missed) to the next sample after it.
    // Longer clips are sampled further apart, so the window grows with the step.
    const t0 = Math.max(segments[k - 1].start, b - Math.max(1.25, step * 2.5)), t1 = Math.min(segments[k].end, b + Math.max(0.5, step));
    if (!(t1 - t0 > 0.1)) continue;
    const n = Math.max(2, Math.round((t1 - t0) * 30));
    const frameTimes = Array.from({ length: n + 1 }, (_, j) => t0 + ((t1 - t0) * j) / n);
    const sigs: Uint8ClampedArray[] = [];
    const stamps: number[] = [];
    // Into a screen share: the host's camera box often fades in after the
    // cut. Switch when the box is really there, not on an empty corner.
    const into = segments[k].layout === insetLayout ? segments[k].crops?.[insetIdx] : undefined;
    const outOf = !into && segments[k - 1].layout === insetLayout ? segments[k - 1].crops?.[insetIdx] : undefined;
    const watch = into ?? outOf;
    const camScores: number[] = [];
    try {
      await decodeClipFrames({
        file, startSec: t0, durationSec: t1 - t0 + 1 / 30, fps: 30, signal,
        frameTimes: { at: (j) => frameTimes[j], total: frameTimes.length },
        onFrame: (frame, j) => {
          tctx.drawImage(frame, 0, 0, THUMB_W, THUMB_H); sigs[j] = tctx.getImageData(0, 0, THUMB_W, THUMB_H).data; stamps[j] = frame.timestamp / 1e6;
          if (watch) { ctx.drawImage(frame, 0, 0, W, H); camScores[j] = boxEdgeScore(grayOf(), W, H, watch); }
        },
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      continue;
    }
    let best = -1, bestD = 0;
    const diffs: number[] = [];
    for (let j = 1; j < sigs.length; j++) {
      if (!sigs[j] || !sigs[j - 1]) continue;
      const d = thumbDifference(sigs[j - 1], sigs[j]);
      diffs.push(d);
      if (d > bestD) { bestD = d; best = j; }
    }
    // The cut is the change that clearly stands out from the rest of this half-second.
    const typical = [...diffs].sort((a, b) => a - b)[Math.floor(diffs.length / 2)] ?? 0;
    let pick = best > 0 && bestD >= 0.02 && bestD >= typical * 4 ? best : -1;
    if (into) {
      // First frame (from the cut on) where the box shows for three frames running.
      for (let j = Math.max(1, pick); j + 2 < camScores.length; j++) {
        if (camScores[j] >= 0.6 && camScores[j + 1] >= 0.6 && camScores[j + 2] >= 0.6) { pick = j; break; }
      }
    } else if (outOf) {
      // First frame where the box is gone for three frames running (it may fade out before the cut).
      for (let j = 1; j + 2 < camScores.length; j++) {
        if (camScores[j] < 0.6 && camScores[j + 1] < 0.6 && camScores[j + 2] < 0.6) { if (pick < 0 || j < pick) pick = j; break; }
      }
    }
    if (pick > 0) {
      // Switch on that frame (its real timestamp).
      const cut = Number.isFinite(stamps[pick]) ? stamps[pick] : frameTimes[pick];
      if (cut > segments[k - 1].start && cut < segments[k].end) { segments[k - 1].end = cut; segments[k].start = cut; }
    }
  }
  // One person: a smooth or rapid face-lock path along the face for each stretch.
  for (const sg of segments) {
    if (sg.layout !== 'fill') continue;
    const pts = samples.filter((p) => p?.layout === 'fill' && p.focus && p.t >= sg.start && p.t < sg.end).map((p) => ({ t: p.t, ...p.focus! }));
    if (pts.length >= 2) sg.path = rapid ? rapidFacePath(pts) : smoothFacePath(pts);
  }
  onProgress?.(1);
  return segments;
}
