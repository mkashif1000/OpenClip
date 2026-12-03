import type { ClipBroll } from '@/types';

type Rect = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number; face: boolean };

const SAMPLE_W = 160;

/** One still of the piece, small: the photo itself, or a frame a little way into the video. */
async function still(file: Blob, kind: 'image' | 'video'): Promise<{ canvas: OffscreenCanvas | HTMLCanvasElement; w: number; h: number } | null> {
  let src: CanvasImageSource, w: number, h: number;
  let cleanup = () => {};
  if (kind === 'image') {
    const bmp = await createImageBitmap(file);
    src = bmp; w = bmp.width; h = bmp.height; cleanup = () => bmp.close();
  } else {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = url;
    // Never wait long: a piece that won't load is simply left centred.
    const within = <T,>(p: Promise<T>) => Promise.race([p, new Promise<T>((_, bad) => setTimeout(() => bad(new Error('timeout')), 4000))]);
    try {
      await within(new Promise<void>((ok, bad) => { v.onloadedmetadata = () => ok(); v.onerror = () => bad(new Error('video')); }));
      v.currentTime = Math.min(1.5, (v.duration || 1) * 0.3);
      await within(new Promise<void>((ok, bad) => { v.onseeked = () => ok(); v.onerror = () => bad(new Error('seek')); }));
    } catch (err) { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); throw err; }
    src = v; w = v.videoWidth; h = v.videoHeight; cleanup = () => { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); };
  }
  try {
    if (!w || !h) return null;
    const cw = Math.min(SAMPLE_W * 2, w), ch = Math.max(1, Math.round((cw * h) / w));
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(cw, ch) : Object.assign(document.createElement('canvas'), { width: cw, height: ch });
    (canvas.getContext('2d') as CanvasRenderingContext2D).drawImage(src, 0, 0, cw, ch);
    return { canvas, w, h };
  } finally { cleanup(); }
}

/** The biggest face, when the face model is already on this computer (never downloads it). */
async function facePoint(canvas: CanvasImageSource, cw: number, ch: number): Promise<Point | null> {
  try {
    const { getFaceDetector } = await import('@/services/faceTracker');
    const det = await getFaceDetector();
    const faces = det.detect(canvas).detections.filter((d) => (d.categories?.[0]?.score ?? 1) >= 0.5 && d.boundingBox);
    if (!faces.length) return null;
    const b = faces.sort((a, z) => z.boundingBox!.width * z.boundingBox!.height - a.boundingBox!.width * a.boundingBox!.height)[0].boundingBox!;
    return { x: (b.originX + b.width / 2) / cw, y: (b.originY + b.height / 2) / ch, face: true };
  } catch { return null; }
}

/**
 * Where the interesting part of a picture is, without a model: the weighted
 * centre of its detail and colour (edges and saturated areas), pulled a little
 * towards the middle so a busy corner doesn't win on its own.
 */
function detailPoint(ctx: CanvasRenderingContext2D, cw: number, ch: number): Point {
  const { data } = ctx.getImageData(0, 0, cw, ch);
  const lum = new Float32Array(cw * ch);
  for (let i = 0; i < cw * ch; i++) lum[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  let sx = 0, sy = 0, sw = 0;
  for (let y = 1; y < ch - 1; y++) {
    for (let x = 1; x < cw - 1; x++) {
      const i = y * cw + x;
      const g = Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + cw] - lum[i - cw]);
      const r = data[i * 4], gr = data[i * 4 + 1], b = data[i * 4 + 2];
      const sat = Math.max(r, gr, b) - Math.min(r, gr, b);
      const wgt = (g + sat * 0.5) ** 2;
      sx += wgt * x; sy += wgt * y; sw += wgt;
    }
  }
  if (!sw) return { x: 0.5, y: 0.5, face: false };
  const k = 0.75; // keep 75 % of the pull, 25 % stays centred
  return { x: 0.5 + ((sx / sw) / cw - 0.5) * k, y: 0.5 + ((sy / sw) / ch - 0.5) * k, face: false };
}

/** The largest crop of the piece with the slot's shape, around its subject. Null when it already fits. */
export function cropAround(p: Point, mediaAspect: number, slotAspect: number): Rect | null {
  if (Math.abs(mediaAspect / slotAspect - 1) < 0.04) return null;
  // Crop size in fractions of the media.
  let w = 1, h = 1;
  if (mediaAspect > slotAspect) w = slotAspect / mediaAspect; else h = mediaAspect / slotAspect;
  // Faces sit a little above the middle of the frame (room under the chin).
  const cy = p.face && h < 1 ? p.y + h * 0.08 : p.y;
  const x = Math.min(1 - w, Math.max(0, p.x - w / 2));
  const y = Math.min(1 - h, Math.max(0, cy - h / 2));
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return { x: r(x), y: r(y), w: r(w), h: r(h) };
}

/** Where the subject is, once per file (a box changing shape only re-crops). */
const subjects = new Map<string, Promise<{ p: Point; aspect: number } | null>>();
function subjectOf(key: string, file: () => Promise<Blob>, kind: 'image' | 'video') {
  let hit = subjects.get(key);
  if (!hit) {
    hit = (async () => {
      const s = await still(await file(), kind);
      if (!s) return null;
      const { canvas, w, h } = s;
      const cw = canvas.width, ch = canvas.height;
      const p = (await facePoint(canvas as CanvasImageSource, cw, ch)) ?? detailPoint(canvas.getContext('2d') as CanvasRenderingContext2D, cw, ch);
      return { p, aspect: w / h };
    })();
    hit.catch(() => subjects.delete(key));
    subjects.set(key, hit);
  }
  return hit;
}

/** The automatic crop for one piece in a slot of this shape (width / height). */
export async function smartCrop(key: string, file: () => Promise<Blob>, kind: 'image' | 'video', slotAspect: number): Promise<Rect | null> {
  const s = await subjectOf(key, file, kind);
  return s ? cropAround(s.p, s.aspect, slotAspect) : null;
}

/** Shape (width / height) of where a piece shows: its box, or the whole frame. */
export function slotAspect(b: Pick<ClipBroll, 'placement'>, outAspect: number): number {
  return b.placement ? (b.placement.w / b.placement.h) * outAspect : outAspect;
}

/** The key the automatic crop was made for; a different one means the slot changed shape. */
export const cropKey = (aspect: number) => aspect.toFixed(3);

/** Pieces whose automatic crop is missing or was made for another slot shape (hand crops are left alone). */
export function needsSmartCrop(b: ClipBroll, outAspect: number): boolean {
  if (b.kind === 'scene' || b.fit === 'glow' || b.bigWord) return false;
  if (b.cropAuto === 'hand' || (b.crop && !b.cropAuto)) return false;
  return b.cropAuto !== cropKey(slotAspect(b, outAspect));
}

/** Fills in the automatic crops for a list of pieces. Returns null when nothing changed. */
export async function withSmartCrops(list: ClipBroll[], outAspect: number, read: (fileId: string) => Promise<Blob>): Promise<ClipBroll[] | null> {
  let changed = false;
  const out: ClipBroll[] = [];
  for (const b of list) {
    if (!needsSmartCrop(b, outAspect)) { out.push(b); continue; }
    const aspect = slotAspect(b, outAspect);
    let crop: Rect | null = null;
    try { crop = await smartCrop(b.fileId, () => read(b.fileId), b.kind === 'image' ? 'image' : 'video', aspect); } catch { /* keep it centred */ }
    out.push({ ...b, crop, cropAuto: cropKey(aspect) });
    changed = true;
  }
  return changed ? out : null;
}

/** Automatic crops taken off (the switch is off); hand crops stay. Null when nothing changes. */
export function withoutAutoCrops<T extends { crop?: unknown; cropAuto?: string }>(list: T[]): T[] | null {
  if (!list.some((b) => b.cropAuto && b.cropAuto !== 'hand')) return null;
  return list.map((b) => (b.cropAuto && b.cropAuto !== 'hand' ? { ...b, crop: null, cropAuto: undefined } : b));
}
