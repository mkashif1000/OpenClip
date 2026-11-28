/**
 * Talks to the OpenClip link helper (tools/link-helper.mjs), a tiny program
 * run.bat starts next to the app. It runs yt-dlp on this computer so a
 * YouTube/TikTok/Instagram link can be imported in one step.
 */
const BASE = 'http://127.0.0.1:5199';

export interface HelperStatus { ok: boolean; ytdlp: string | null; ffmpeg: boolean }

/** null = the helper isn't running. */
export async function helperStatus(): Promise<HelperStatus | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`${BASE}/status`, { signal: ctrl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!res.ok) return null;
    return (await res.json()) as HelperStatus;
  } catch { return null; }
}

export interface LinkJob { status: 'downloading' | 'merging' | 'done' | 'error' | 'cancelled'; pct: number; title: string; error: string }

export interface LinkInfo { title: string; uploader: string; duration: number; heights: number[]; maxHeight: number; ffmpeg: boolean }

/** What the video is and which qualities can be downloaded. */
export async function linkInfo(url: string, signal?: AbortSignal): Promise<LinkInfo> {
  const res = await fetch(`${BASE}/info`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }), signal });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `The helper said no (${res.status}).`);
  return body as LinkInfo;
}

export async function startLinkDownload(url: string, height?: number): Promise<string> {
  const res = await fetch(`${BASE}/download`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, height }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `The helper said no (${res.status}).`);
  return body.id as string;
}

export async function linkJob(id: string): Promise<LinkJob> {
  const res = await fetch(`${BASE}/job/${id}`, { cache: 'no-store' });
  if (!res.ok) throw new Error('The download was lost. Try again.');
  return (await res.json()) as LinkJob;
}

export async function cancelLinkDownload(id: string): Promise<void> {
  await fetch(`${BASE}/job/${id}/cancel`, { method: 'POST' }).catch(() => {});
}

/** The finished video, streamed from the helper. */
export function linkFileResponse(id: string, signal?: AbortSignal): Promise<Response> {
  return fetch(`${BASE}/job/${id}/file`, { signal });
}
