/**
 * Free photo search for B-roll, no keys needed:
 *  - Wikimedia Commons: real people, places and events (news-style photos).
 *  - Openverse: millions of openly licensed photos.
 * Both allow browser requests (CORS). Results carry their licence and page
 * so the user can credit them.
 *
 * Built not to get stuck:
 *  - results are cached for three days, so auto B-roll and repeat searches
 *    don't ask the sites again;
 *  - a site that fails (blocked network, rate limit) is skipped for a while
 *    instead of being hammered;
 *  - with the OpenClip helper extension installed, requests the browser
 *    blocks (CORS) go through the helper instead.
 */

import { helperAvailable, helperFetch } from './helperBridge';

const coolDown = new Map<string, number>(); // host → until (ms)
const hostOf = (u: string | URL) => new URL(String(u)).host;
const isDown = (u: string | URL) => (coolDown.get(hostOf(u)) ?? 0) > Date.now();
const markDown = (u: string | URL, ms: number) => coolDown.set(hostOf(u), Date.now() + ms);

/** JSON from a search API: direct, then through the helper; rate limits and failures cool the site down. */
async function getJson<T>(u: URL, signal?: AbortSignal): Promise<T | null> {
  if (isDown(u)) return null;
  try {
    const r = await fetch(u, { signal });
    if (r.status === 429 || r.status === 503) { markDown(u, 120_000); return null; }
    if (!r.ok) return null;
    return await r.json() as T;
  } catch (err) {
    if ((err as Error)?.name === 'AbortError' && signal?.aborted) throw err;
    if (helperAvailable()) {
      const h = await helperFetch(String(u), 'text');
      if (h.ok && h.text) { try { return JSON.parse(h.text) as T; } catch { /* not JSON */ } }
    }
    markDown(u, 10 * 60_000);
    return null;
  }
}

const CACHE_KEY = 'openclip_photo_cache_v1';
type Cache = Record<string, { at: number; r: ImageResult[] }>;
function readCache(): Cache { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Cache; } catch { return {}; } }
function writeCache(c: Cache) {
  const keys = Object.keys(c).sort((a, b) => c[b].at - c[a].at).slice(0, 150);
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(keys.map((k) => [k, c[k]])))); } catch { /* full */ }
}

export interface ImageResult {
  id: string;
  provider: 'commons' | 'openverse';
  thumb: string;
  /** Full-size (or large) image to download. */
  url: string;
  /** Smaller fallback when the full image can't be fetched. */
  fallbackUrl?: string;
  title: string;
  width?: number;
  height?: number;
  license?: string;
  creator?: string;
  page?: string;
}

const strip = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function searchCommons(q: string, signal?: AbortSignal): Promise<ImageResult[]> {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: '6', gsrlimit: '24',
    gsrsearch: `${q} filetype:bitmap`, prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '1280',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const data = await getJson<{ query?: { pages?: Record<string, { pageid: number; title: string; index?: number; imageinfo?: Array<{ url: string; thumburl?: string; width: number; height: number; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }> }> } }>(u, signal);
  if (!data) return [];
  return Object.values(data.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap((p) => {
      const ii = p.imageinfo?.[0];
      if (!ii || !/\.(jpe?g|png|webp)$/i.test(ii.url)) return [];
      const m = ii.extmetadata ?? {};
      return [{
        id: `commons:${p.pageid}`, provider: 'commons' as const,
        thumb: ii.thumburl?.replace(/\/\d+px-/, '/400px-') ?? ii.url, url: ii.thumburl ?? ii.url, fallbackUrl: ii.thumburl?.replace(/\/\d+px-/, '/640px-'),
        title: strip(m.ObjectName?.value ?? p.title.replace(/^File:/, '').replace(/\.[^.]+$/, '')),
        width: ii.width, height: ii.height,
        license: strip(m.LicenseShortName?.value ?? ''), creator: strip(m.Artist?.value ?? '').slice(0, 80), page: ii.descriptionurl,
      }];
    });
}

async function searchOpenverse(q: string, signal?: AbortSignal): Promise<ImageResult[]> {
  const u = new URL('https://api.openverse.org/v1/images/');
  u.searchParams.set('q', q);
  u.searchParams.set('page_size', '20'); // the most allowed without an account
  u.searchParams.set('mature', 'false');
  const data = await getJson<{ results?: Array<{ id: string; title?: string; url: string; thumbnail?: string; width?: number; height?: number; license?: string; license_version?: string; creator?: string; foreign_landing_url?: string }> }>(u, signal);
  if (!data) return [];
  return (data.results ?? []).map((x) => ({
    id: `openverse:${x.id}`, provider: 'openverse' as const,
    thumb: x.thumbnail ?? `https://api.openverse.org/v1/images/${x.id}/thumb/`,
    url: x.url, fallbackUrl: `https://api.openverse.org/v1/images/${x.id}/thumb/`,
    title: x.title ?? q, width: x.width, height: x.height,
    license: x.license ? `CC ${x.license.toUpperCase()} ${x.license_version ?? ''}`.trim() : undefined,
    creator: x.creator, page: x.foreign_landing_url,
  }));
}

/** Search both sources and interleave the results (Commons first: better for names and news). */
export async function searchImages(q: string, signal?: AbortSignal, providers: Array<'commons' | 'openverse'> = ['commons', 'openverse']): Promise<ImageResult[]> {
  const only = providers.length === 1 ? providers[0] : null;
  const key = `${only ? `${only}:` : ''}${q.trim().toLowerCase()}`;
  const cache = readCache();
  const hit = cache[key];
  if (hit && Date.now() - hit.at < 3 * 86_400_000 && hit.r.length) return hit.r;
  // Each source gets 8 s, so one slow or blocked site never holds up the other.
  const within = () => {
    const t = AbortSignal.timeout(8000);
    return signal && 'any' in AbortSignal ? (AbortSignal as unknown as { any: (s: AbortSignal[]) => AbortSignal }).any([signal, t]) : t;
  };
  const [a, b] = await Promise.all([
    providers.includes('commons') ? searchCommons(q, within()).catch(() => [] as ImageResult[]) : Promise.resolve([] as ImageResult[]),
    providers.includes('openverse') ? searchOpenverse(q, within()).catch(() => [] as ImageResult[]) : Promise.resolve([] as ImageResult[]),
  ]);
  signal?.throwIfAborted();
  const out: ImageResult[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) out.push(a[i]);
    if (b[i]) out.push(b[i]);
  }
  if (out.length) { cache[key] = { at: Date.now(), r: out }; writeCache(cache); }
  return out;
}

/** Why a search came back empty: nothing found, or the photo sites can't be reached right now. */
export function photoSitesDown(): boolean {
  return isDown('https://api.openverse.org') && isDown('https://commons.wikimedia.org');
}

/** Download a result as a File (falls back to the smaller copy when the host blocks it). */
export async function downloadImage(r: ImageResult): Promise<File> {
  for (const src of [r.url, r.fallbackUrl].filter(Boolean) as string[]) {
    try {
      const res = await fetch(src, { mode: 'cors' });
      if (!res.ok) continue;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/') || blob.size < 2000) continue;
      const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
      const name = `${r.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'photo'}.${ext}`;
      return new File([blob], name, { type: blob.type });
    } catch { /* try the next copy */ }
  }
  // Blocked by the site (CORS): the helper extension can still fetch it.
  if (helperAvailable()) {
    for (const src of [r.url, r.fallbackUrl].filter(Boolean) as string[]) {
      const h = await helperFetch(src, 'bytes');
      if (h.ok && h.b64 && h.mime) {
        const bin = atob(h.b64); const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const ext = h.mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
        return new File([bytes], `${r.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 60) || 'photo'}.${ext}`, { type: h.mime });
      }
    }
  }
  throw new Error('That image can’t be downloaded from its site. Try another one, or open it and paste it here.');
}

/** A Google Images search for the user to open in a new tab. */
export function googleImagesUrl(q: string): string {
  return `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`;
}

/**
 * A photo of a named person, company or place: the picture from its Wikipedia
 * page (the portrait or logo people expect), found by a free Wikipedia search.
 * Null when Wikipedia has no page with a picture for that name.
 */
export async function namedPhoto(name: string, signal?: AbortSignal): Promise<ImageResult | null> {
  const search = new URL('https://en.wikipedia.org/w/api.php');
  Object.entries({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: name, gsrlimit: '8',
    prop: 'pageimages', piprop: 'original|thumbnail', pithumbsize: '1200',
  }).forEach(([k, v]) => search.searchParams.set(k, v));
  const data = await getJson<{ query?: { pages?: Record<string, { pageid: number; title: string; index?: number; original?: { source: string; width: number; height: number }; thumbnail?: { source: string; width: number; height: number } }> } }>(search, signal);
  const pages = Object.values(data?.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  // The best match that has a picture. A one-word name in a video is usually the
  // company ("Tesla" → Tesla, Inc., "Apple" → Apple Inc.), not the scientist or the fruit.
  const words = name.toLowerCase().split(/\s+/);
  const n = name.toLowerCase().trim();
  const withPic = pages.filter((p) => (p.thumbnail || p.original) && words.some((w) => p.title.toLowerCase().includes(w)));
  const company = (t: string) => t.startsWith(`${n},`) || t.startsWith(`${n} inc`) || t.startsWith(`${n} (company)`) || t === `${n} corporation` || t === `${n} motors`;
  const page = (words.length === 1 ? withPic.find((p) => company(p.title.toLowerCase())) : undefined)
    ?? withPic.find((p) => p.title.toLowerCase() === n)
    ?? withPic[0];
  if (!page) return null;
  const img = page.thumbnail ?? page.original!;
  return {
    id: `wikipedia:${page.pageid}`, provider: 'commons', thumb: img.source, url: img.source,
    fallbackUrl: page.original?.source, title: page.title, width: img.width, height: img.height,
    page: `https://en.wikipedia.org/?curid=${page.pageid}`,
  };
}
