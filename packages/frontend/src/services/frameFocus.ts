/**
 * Where to point a Full-frame crop: the main speaker's face, found by looking
 * at a handful of frames of the clip (cheap enough for slow laptops). The
 * export still follows the face frame by frame; this is the starting point
 * the preview shows, and what "Auto" in the framing control means.
 */

export interface Focus { x: number; y: number }

export async function estimateFocus(videoId: string, start: number, end: number, samples = 6): Promise<Focus | null> {
  const [{ getFaceDetector }, { getClipThumbnail }, mm] = await Promise.all([import('./faceTracker'), import('./thumbnails'), import('./modelManager')]);
  if (!(await mm.isDownloaded(mm.FACE_MODEL))) return null;
  const detector = await getFaceDetector();
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < samples; i++) {
    const t = start + ((i + 0.5) / samples) * Math.max(0.1, end - start);
    try {
      const url = await getClipThumbnail(videoId, t, 640);
      const bmp = await createImageBitmap(await (await fetch(url)).blob());
      const faces = detector.detect(bmp).detections;
      // The biggest face is the main speaker.
      const best = faces.map((d) => d.boundingBox!).filter(Boolean).sort((a, b) => b.width * b.height - a.width * a.height)[0];
      if (best) { xs.push((best.originX + best.width / 2) / bmp.width); ys.push((best.originY + best.height / 2) / bmp.height); }
      bmp.close();
    } catch { /* skip this frame */ }
  }
  if (!xs.length) return null;
  const median = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];
  return { x: median(xs), y: median(ys) };
}

/** object-position (0–1) that puts `focus` at the frame centre for a cover-fit source. */
/** Where the focus point lands on screen (fractions of the frame) after that crop: the zoom origin. */
export function focusOnScreen(focus: Focus, sourceAspect: number, frameAspect: number): { x: number; y: number } {
  const pos = objectPositionFor(focus, sourceAspect, frameAspect);
  const sw = sourceAspect > frameAspect ? sourceAspect / frameAspect : 1;
  const sh = sourceAspect < frameAspect ? frameAspect / sourceAspect : 1;
  return { x: pos.x * (1 - sw) + focus.x * sw, y: pos.y * (1 - sh) + focus.y * sh };
}

export function objectPositionFor(focus: Focus, sourceAspect: number, frameAspect: number): { x: number; y: number } {
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  let px = 0.5, py = 0.5;
  if (sourceAspect > frameAspect) {
    // Source is wider: it overflows left/right. sw = width of the scaled source in frame widths.
    const sw = sourceAspect / frameAspect;
    px = clamp01((0.5 - focus.x * sw) / (1 - sw));
  } else if (sourceAspect < frameAspect) {
    const sh = frameAspect / sourceAspect;
    py = clamp01((0.5 - focus.y * sh) / (1 - sh));
  }
  return { x: px, y: py };
}
