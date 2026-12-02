import type { ExportSettings } from '@/types';

/**
 * Decoded pictures for image intro/outro cards, keyed by their data URL.
 * Drawing is synchronous, so a picture shows once it has loaded; the export
 * (main thread and worker) preloads them first, and the preview re-renders
 * when one finishes loading.
 */
const cache = new Map<string, ImageBitmap | 'loading' | 'failed'>();
const listeners = new Set<() => void>();

async function load(src: string): Promise<ImageBitmap | null> {
  const have = cache.get(src);
  if (have && typeof have !== 'string') return have;
  cache.set(src, 'loading');
  try {
    const blob = await (await fetch(src)).blob();
    const bmp = await createImageBitmap(blob);
    cache.set(src, bmp);
    listeners.forEach((f) => f());
    return bmp;
  } catch {
    cache.set(src, 'failed');
    return null;
  }
}

/** The decoded picture, or null while it loads (loading starts on first ask). */
export function cardImage(src: string | undefined | null): ImageBitmap | null {
  if (!src) return null;
  const c = cache.get(src);
  if (c && typeof c !== 'string') return c;
  if (!c) void load(src);
  return null;
}

/** Wait for the card pictures a render will need. */
export async function preloadCardImages(exp: Partial<ExportSettings> | null | undefined): Promise<void> {
  if (!exp) return;
  const srcs = [exp.intro_kind === 'image' ? exp.intro_image?.src : null, exp.outro_kind === 'image' ? exp.outro_image?.src : null].filter((s): s is string => !!s);
  await Promise.all(srcs.map(load));
}

/** Call `fn` whenever a picture finishes loading (returns the unsubscribe). */
export function onCardImageLoaded(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** A picked file, scaled to at most 1080 px on its long side, as a data URL (PNG keeps transparency). */
export async function fileToCardImage(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1080 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const png = file.type === 'image/png' || file.type === 'image/svg+xml' || file.type === 'image/webp' || file.type === 'image/gif';
  return canvas.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9);
}
