/**
 * Talks to the OpenClip Helper desktop app on this computer. It runs yt-dlp,
 * so a YouTube/TikTok/Instagram link can be imported in one step.
 */
const BASE = 'http://127.0.0.1:5199';

/** The Windows installer, from the latest release of the OpenClip Helper repo. */
export const HELPER_DOWNLOAD_URL = 'https://github.com/mkashif1000/OpenClip-Helper/releases/latest/download/OpenClip-Helper-Setup.exe';
/** The app's page: what it is, how it works, its code. */
export const HELPER_PAGE_URL = 'https://github.com/mkashif1000/OpenClip-Helper';

export interface HelperStatus {
  ok: boolean; ytdlp: string | null; ffmpeg: boolean;
  /** 2+: quality, subtitles, saving in a folder, speed and time left. */
  version?: number; app?: boolean; features?: string[];
  folder?: string; keepCopy?: boolean; subtitles?: boolean; subLang?: string; autoSubs?: boolean; canPickFolder?: boolean;
  setup?: { running: boolean; step: string; pct: number; error: string } | null;
}

/** True when the last check reached a helper that turned this site away (an older version that doesn't know this address). */
export let helperRefused = false;

/** null = the helper isn't running (or refused this site: see helperRefused). */
export async function helperStatus(): Promise<HelperStatus | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`${BASE}/status`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
    helperRefused = res.status === 403;
    if (!res.ok) return null;
    return (await res.json()) as HelperStatus;
  } catch { return null; }
}

/** Opens the installed app (openclip://), then waits up to 12 s for it to answer. */
export async function wakeHelper(): Promise<HelperStatus | null> {
  const a = document.createElement('a');
  a.href = 'openclip://start';
  a.click();
  for (let i = 0; i < 16; i++) {
    await new Promise((r) => setTimeout(r, 750));
    const st = await helperStatus();
    if (st || helperRefused) return st;
  }
  return null;
}

export interface LinkJob {
  status: 'downloading' | 'paused' | 'merging' | 'subtitles' | 'saving' | 'done' | 'error' | 'cancelled'; pct: number; title: string; error: string;
  speed?: string; eta?: string; size?: string; savedTo?: string; savedSubs?: string[]; warning?: string;
}

export interface SubLang { code: string; name: string; auto: boolean }
export interface LinkInfo { title: string; uploader: string; duration: number; heights: number[]; maxHeight: number; ffmpeg: boolean; subs?: SubLang[]; thumbnail?: string; /** OpenClip Helper 3+: the thumbnail served by the helper (this site blocks other sites' images). */ thumb?: string }

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The helper said no (${res.status}).`);
  return data as T;
}

/** What the video is, which qualities and which subtitle languages can be downloaded. */
export const linkInfo = (url: string, signal?: AbortSignal) =>
  post<LinkInfo>('/info', { url }, signal).then((i) => ({ ...i, thumb: i.thumb ? `${BASE}${i.thumb}` : '' }));

/** OpenClip Helper 6+: only a part of the video (seconds), and subtitles handed to OpenClip instead of transcribing. */
export interface LinkSection { start: number; end: number; exact?: boolean }
export async function startLinkDownload(url: string, height?: number, opts: { save?: boolean; subs?: { lang: string; auto: boolean; save?: boolean } | null; section?: LinkSection | null } = {}): Promise<string> {
  const body = await post<{ id: string }>('/download', { url, height, quality: height ? String(height) : undefined, forSite: true, ...opts });
  return body.id;
}

export async function linkJob(id: string): Promise<LinkJob> {
  const res = await fetch(`${BASE}/job/${id}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('The download was lost. Try again.');
  return (await res.json()) as LinkJob;
}

/** OpenClip Helper 4+: pause and resume (yt-dlp carries on from where it stopped). */
export async function pauseLinkDownload(id: string, resume = false): Promise<void> {
  const res = await fetch(`${BASE}/job/${id}/${resume ? 'resume' : 'pause'}`, { method: 'POST' });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'Couldn’t pause the download.');
}

/** The video's subtitles as timed lines (already cut to the part, if only a part was downloaded). */
export async function linkSubs(id: string): Promise<{ lang: string; automatic: boolean; cues: Array<{ start: number; end: number; text: string }> } | null> {
  const res = await fetch(`${BASE}/job/${id}/subs`, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return null;
  return res.json();
}

export async function cancelLinkDownload(id: string): Promise<void> {
  await fetch(`${BASE}/job/${id}/cancel`, { method: 'POST' }).catch(() => {});
}

/** The finished video, streamed from the helper. */
export function linkFileResponse(id: string, signal?: AbortSignal): Promise<Response> {
  return fetch(`${BASE}/job/${id}/file`, { signal });
}

/** The app opens its folder chooser; returns the folder in use. */
export const pickHelperFolder = () => post<{ folder: string; changed: boolean }>('/pick-folder', {});

/** Shows the saved file (or the folder) in Explorer / Finder. */
export const revealHelperDownload = (id?: string) => post<{ ok: boolean }>('/open-folder', { id }).catch(() => ({ ok: false }));
