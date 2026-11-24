/**
 * Sample podcast footage bundled with the site (public/samples), used by the
 * landing page and template cards so every template is shown on real
 * podcast video.
 */

export type SampleName = 'rogan' | 'guest' | 'studio';

export interface SampleFrame {
  key: string;
  image: ImageBitmap;
  width: number;
  height: number;
}

export const SAMPLE_VIDEO: Record<SampleName, string> = {
  rogan: '/samples/rogan.mp4',
  guest: '/samples/guest.mp4',
  studio: '/samples/studio.mp4',
};

/** Example copy shown on samples (not quotes of the people on screen). */
export const SAMPLE_TITLE = 'Why most people quit right before it works';
export const SAMPLE_CAPTION = 'This changes everything';

const cache = new Map<SampleName, Promise<SampleFrame | null>>();

export function getSampleFrame(name: SampleName): Promise<SampleFrame | null> {
  let p = cache.get(name);
  if (!p) {
    p = fetch(`/samples/${name}.jpg`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing sample'))))
      .then((b) => createImageBitmap(b))
      .then((image) => ({ key: name, image, width: image.width, height: image.height }))
      .catch(() => null);
    cache.set(name, p);
  }
  return p;
}
