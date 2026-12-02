/**
 * Sample podcast footage bundled with the site (public/samples), used by the
 * landing page and template cards so every template is shown on real
 * podcast video.
 */

export type SampleName = 'rogan' | 'guest' | 'studio';
export type SampleClipName = 'studio' | 'rogan' | 'guest' | 'twoshot';

export interface SampleFootageItem {
  id: SampleClipName;
  label: string;
  hint: string;
  duration: number;
  aspect: number;
}

export const SAMPLE_FOOTAGE: SampleFootageItem[] = [
  { id: 'studio', label: 'Studio host', hint: 'Talking head · 8s', duration: 8, aspect: 16 / 9 },
  { id: 'rogan', label: 'Podcast host', hint: 'Studio mic · 9s', duration: 9, aspect: 16 / 9 },
  { id: 'guest', label: 'Podcast guest', hint: 'Close-up · 8s', duration: 8, aspect: 16 / 9 },
  { id: 'twoshot', label: 'Two speakers', hint: 'Split podcast · 8s', duration: 8, aspect: 16 / 9 },
];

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

const projectFrames = new Map<string, Promise<SampleFrame | null>>();

/**
 * A frame of the open project's own video (a second into its first clip),
 * so template cards show how each look sits on YOUR footage. Null on the
 * landing page or when the video can't be read.
 */
export async function getProjectFrame(): Promise<SampleFrame | null> {
  const { useProjectStore } = await import('@/stores/projectStore');
  const { useClipStore } = await import('@/stores/clipStore');
  const p = useProjectStore.getState().currentProject;
  const id = p?.video_file?.path;
  if (!p || !id) return null;
  const at = (useClipStore.getState().clips[0]?.start_time ?? Math.min(30, (p.video_file?.duration ?? 60) * 0.2)) + 1;
  const key = `proj:${id}:${Math.round(at)}`;
  let job = projectFrames.get(key);
  if (!job) {
    job = (async () => {
      const { opfsGetBlobUrl } = await import('./opfs');
      const url = await opfsGetBlobUrl(id);
      try {
        const v = document.createElement('video');
        v.muted = true; v.preload = 'auto'; v.src = url;
        await new Promise<void>((res, rej) => { v.onloadedmetadata = () => res(); v.onerror = () => rej(new Error('unreadable')); });
        v.currentTime = Math.min(at, Math.max(0, (v.duration || at) - 0.1));
        await new Promise<void>((res, rej) => { v.onseeked = () => res(); setTimeout(() => rej(new Error('seek timeout')), 8000); });
        const image = await createImageBitmap(v);
        return { key, image, width: image.width, height: image.height };
      } finally { URL.revokeObjectURL(url); }
    })().catch(() => null);
    projectFrames.set(key, job);
  }
  return job;
}

/** URL of a bundled sample photo (public/samples), used as a placeholder in previews. */
export function sampleUrl(name: SampleClipName): string {
  const base = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  return `${base}samples/${name}.jpg`;
}

/** URL of a bundled real sample MP4 video (public/samples), used for live Brand Kit previews. */
export function sampleVideoUrl(name: SampleClipName): string {
  const base = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/').replace(/\/?$/, '/');
  return `${base}samples/${name}.mp4`;
}
