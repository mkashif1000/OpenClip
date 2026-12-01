/**
 * Subject tracking for shots without a usable face: a pet, a product, a
 * player, a person seen from behind. MediaPipe's EfficientDet-Lite0 object
 * detector (~4.6 MB) runs on the same engine as face detection; both are
 * downloaded only from Settings → AI models or the Export prompt.
 */

import type { FaceDetection } from './faceTracker';

type ObjectDetector = { detect(src: CanvasImageSource): { detections: FaceDetection[] }; close?: () => void };

let detectorPromise: Promise<ObjectDetector> | null = null;
let loadedModelId: string | null = null;
let detectorBlobUrls: string[] = [];

function revokeDetectorBlobUrls(): void {
  for (const url of detectorBlobUrls) URL.revokeObjectURL(url);
  detectorBlobUrls = [];
}

export async function getObjectDetector(): Promise<ObjectDetector> {
  const mm = await import('./modelManager');
  const selected = mm.getSelectedObjectModel();
  if (detectorPromise && loadedModelId !== selected.id) releaseObjectDetector();
  if (!detectorPromise) {
    loadedModelId = selected.id;
    detectorPromise = (async () => {
      await mm.requireModel(selected);
      const cache = await caches.open(mm.MODELS_CACHE);
      const urls = await Promise.all(mm.FACE_FILES.map(async (u) => URL.createObjectURL(await (await cache.match(u))!.blob())));
      const [js, wasm] = urls;
      try {
        const model = new Uint8Array(await (await cache.match(selected.url ?? mm.OBJECT_MODEL_URL))!.arrayBuffer());
        const { ObjectDetector } = await import('@mediapipe/tasks-vision');
        const detector = await ObjectDetector.createFromOptions({ wasmLoaderPath: js, wasmBinaryPath: wasm }, {
          baseOptions: { modelAssetBuffer: model },
          runningMode: 'IMAGE',
          scoreThreshold: 0.35,
          maxResults: 5,
        }) as unknown as ObjectDetector;
        revokeDetectorBlobUrls();
        detectorBlobUrls = urls;
        return detector;
      } catch (err) {
        for (const url of urls) URL.revokeObjectURL(url);
        throw err;
      }
    })();
    detectorPromise.catch(() => { detectorPromise = null; loadedModelId = null; });
  }
  return detectorPromise;
}

export function releaseObjectDetector(): void {
  const p = detectorPromise;
  detectorPromise = null;
  loadedModelId = null;
  revokeDetectorBlobUrls();
  void p?.then((d) => d.close?.()).catch(() => {});
}

/**
 * The main subject in one frame: people first (largest), otherwise the
 * largest confident object, preferring whatever is closest to the previous
 * pick so the crop doesn't jump between things.
 */
export function pickSubject(
  detections: FaceDetection[], w: number, h: number,
  previous: { x: number; y: number } | null,
): { x: number; y: number; area: number } | null {
  const items = detections
    .filter((d) => d.boundingBox)
    .map((d) => {
      const b = d.boundingBox!;
      const cat = d.categories?.[0];
      return {
        x: (b.originX + b.width / 2) / w,
        // Aim a little above center: heads and tops of objects matter more.
        y: (b.originY + b.height * 0.4) / h,
        area: (b.width * b.height) / (w * h),
        person: cat?.categoryName === 'person',
        score: cat?.score ?? 0,
      };
    })
    .filter((d) => d.area > 0.01);
  if (!items.length) return null;
  const pool = items.some((d) => d.person) ? items.filter((d) => d.person) : items;
  pool.sort((a, b) => {
    const da = previous ? Math.hypot(a.x - previous.x, a.y - previous.y) : 0;
    const db = previous ? Math.hypot(b.x - previous.x, b.y - previous.y) : 0;
    return (b.area - db * 0.5) - (a.area - da * 0.5);
  });
  return pool[0];
}
