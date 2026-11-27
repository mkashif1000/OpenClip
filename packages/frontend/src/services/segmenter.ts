/**
 * Subject cut-out for "big word behind the person": MediaPipe's selfie
 * segmenter (bundled in public/models, Apache-2.0) run once per photo. Uses the
 * same vision engine as face detection (Settings → AI models); without it the
 * caller simply draws the word over the photo.
 */

type Segmenter = {
  segment(img: CanvasImageSource): { confidenceMasks?: Array<{ getAsFloat32Array(): Float32Array; width: number; height: number; close(): void }>; close(): void };
};

let segPromise: Promise<Segmenter> | null = null;

async function getSegmenter(): Promise<Segmenter> {
  if (!segPromise) {
    segPromise = (async () => {
      const mm = await import('./modelManager');
      await mm.requireModel(mm.FACE_MODEL);
      const cache = await caches.open(mm.MODELS_CACHE);
      const [js, wasm] = await Promise.all(mm.FACE_FILES.map(async (u) => URL.createObjectURL(await (await cache.match(u))!.blob())));
      const { ImageSegmenter } = await import('@mediapipe/tasks-vision');
      return ImageSegmenter.createFromOptions({ wasmLoaderPath: js, wasmBinaryPath: wasm }, {
        baseOptions: { modelAssetPath: '/models/selfie_segmenter.tflite' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      }) as unknown as Segmenter;
    })();
    segPromise.catch(() => { segPromise = null; });
  }
  return segPromise;
}

const cache = new Map<string, Promise<Blob | null>>();

/** PNG the size of the photo whose alpha is the subject (1) vs background (0); null if unavailable. */
export function subjectMask(fileId: string): Promise<Blob | null> {
  let p = cache.get(fileId);
  if (!p) {
    p = (async () => {
      const { opfsReadFile } = await import('./opfs');
      const bmp = await createImageBitmap(await opfsReadFile(fileId));
      const seg = await getSegmenter();
      const res = seg.segment(bmp);
      const m = res.confidenceMasks?.[0];
      if (!m) { res.close(); return null; }
      const conf = m.getAsFloat32Array();
      const small = new OffscreenCanvas(m.width, m.height);
      const sc = small.getContext('2d')!;
      const data = sc.createImageData(m.width, m.height);
      for (let i = 0; i < conf.length; i++) {
        // Soften the edge a little: 0.35–0.65 confidence ramps to full.
        const a = Math.min(1, Math.max(0, (conf[i] - 0.35) / 0.3));
        data.data[i * 4] = 255; data.data[i * 4 + 1] = 255; data.data[i * 4 + 2] = 255; data.data[i * 4 + 3] = Math.round(a * 255);
      }
      sc.putImageData(data, 0, 0);
      res.close();
      const full = new OffscreenCanvas(bmp.width, bmp.height);
      const fc = full.getContext('2d')!;
      fc.imageSmoothingQuality = 'high';
      fc.drawImage(small, 0, 0, bmp.width, bmp.height);
      bmp.close();
      return full.convertToBlob({ type: 'image/png' });
    })().catch((err) => { console.warn('Subject cut-out unavailable:', err); cache.delete(fileId); return null; });
    cache.set(fileId, p);
  }
  return p;
}

const urls = new Map<string, string>();
/** Object URL of the mask for the preview (cached). */
export async function subjectMaskUrl(fileId: string): Promise<string | null> {
  if (urls.has(fileId)) return urls.get(fileId)!;
  const blob = await subjectMask(fileId);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  urls.set(fileId, u);
  return u;
}
