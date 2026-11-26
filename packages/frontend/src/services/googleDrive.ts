/**
 * Google Drive, without any Google scripts (the app is cross-origin isolated
 * for ffmpeg, which blocks Google's Picker): OAuth in a popup that lands on
 * /google-auth.html, then plain Drive API calls with the access token.
 *
 * Free, but someone has to create a Google Cloud OAuth client ID (Settings →
 * Stock footage → Google Drive, or VITE_GOOGLE_CLIENT_ID at build time).
 * The token lives in memory only and is sent only to Google.
 */

import { useSettingsStore } from '@/stores/settingsStore';

export const builtInClientId: string = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_CLIENT_ID ?? '';
export const driveClientId = () => useSettingsStore.getState().googleClientId || builtInClientId;

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3';
let token: { value: string; until: number } | null = null;

export const isDriveConnected = () => !!token && token.until > Date.now() + 30_000;
export function disconnectDrive(): void { token = null; }

/** Sign in with Google in a popup. Call it straight from a click. */
export function connectDrive(): Promise<void> {
  const clientId = driveClientId();
  if (!clientId) return Promise.reject(new Error('Add a Google OAuth client ID in Settings → Stock footage → Google Drive first.'));
  const state = crypto.randomUUID();
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', `${location.origin}/google-auth.html`);
  u.searchParams.set('response_type', 'token');
  u.searchParams.set('scope', SCOPE);
  u.searchParams.set('include_granted_scopes', 'true');
  u.searchParams.set('prompt', 'select_account');
  u.searchParams.set('state', state);
  const popup = window.open(u, 'openclip-google', 'width=520,height=640');
  if (!popup) return Promise.reject(new Error('The sign-in window was blocked. Allow pop-ups for this site and try again.'));
  return new Promise((resolve, reject) => {
    const ch = new BroadcastChannel('openclip-google-auth');
    const done = (err?: Error) => { ch.close(); clearTimeout(timer); if (err) reject(err); else resolve(); };
    const timer = setTimeout(() => done(new Error('Google sign-in took too long. Try again.')), 5 * 60_000);
    ch.onmessage = (e: MessageEvent<{ state: string; token: string | null; expires: number; error: string | null }>) => {
      if (e.data.state !== state) return;
      if (e.data.error || !e.data.token) { done(new Error(e.data.error === 'access_denied' ? 'Google sign-in was cancelled.' : `Google sign-in failed (${e.data.error}).`)); return; }
      token = { value: e.data.token, until: Date.now() + (e.data.expires || 3600) * 1000 };
      done();
    };
  });
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  if (!isDriveConnected()) throw new Error('Connect Google Drive first.');
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token!.value}` } });
  if (res.status === 401) { token = null; throw new Error('Google Drive sign-in expired. Connect again.'); }
  if (!res.ok) throw new Error(`Google Drive request failed (${res.status}).`);
  return res;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: number;
  thumbnailLink?: string;
  modifiedTime?: string;
  durationSec?: number;
  isFolder: boolean;
  /** Folder names above it, when found by walking a folder (used as tags). */
  folders?: string[];
}

const FOLDER = 'application/vnd.google-apps.folder';
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Folders, videos and photos in a folder (or matching a search anywhere). */
export async function listDrive(opts: { folderId?: string; search?: string; kinds?: Array<'video' | 'image'>; pageToken?: string }): Promise<{ files: DriveFile[]; next?: string }> {
  const kinds = opts.kinds ?? ['video', 'image'];
  const media = kinds.map((k) => `mimeType contains '${k}/'`).join(' or ');
  const where = opts.search?.trim()
    ? `name contains '${esc(opts.search.trim())}' and (${media})`
    : `'${esc(opts.folderId || 'root')}' in parents and (mimeType = '${FOLDER}' or ${media})`;
  const q = new URLSearchParams({
    q: `${where} and trashed = false`,
    fields: 'nextPageToken,files(id,name,mimeType,size,thumbnailLink,modifiedTime,videoMediaMetadata(durationMillis))',
    pageSize: '60', orderBy: 'folder,modifiedTime desc', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
  });
  if (opts.pageToken) q.set('pageToken', opts.pageToken);
  const data = await (await api(`/files?${q}`)).json() as { nextPageToken?: string; files: Array<{ id: string; name: string; mimeType: string; size?: string; thumbnailLink?: string; modifiedTime?: string; videoMediaMetadata?: { durationMillis?: string } }> };
  return {
    next: data.nextPageToken,
    files: data.files.map((f) => ({
      id: f.id, name: f.name, mimeType: f.mimeType, size: f.size ? Number(f.size) : undefined, thumbnailLink: f.thumbnailLink,
      modifiedTime: f.modifiedTime, durationSec: f.videoMediaMetadata?.durationMillis ? Number(f.videoMediaMetadata.durationMillis) / 1000 : undefined,
      isFolder: f.mimeType === FOLDER,
    })),
  };
}

/**
 * Download a Drive file. Streams into browser storage (not memory), so even a
 * multi-GB recording works on an 8 GB laptop; returns a disk-backed File.
 */
export async function downloadDriveFile(f: DriveFile, onProgress?: (pct: number) => void, signal?: AbortSignal): Promise<File> {
  const res = await api(`/files/${encodeURIComponent(f.id)}?alt=media&supportsAllDrives=true`, { signal });
  const total = f.size ?? Number(res.headers.get('content-length')) ?? 0;
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('openclip-tmp', { create: true });
  const handle = await dir.getFileHandle(`drive_${f.id}`, { create: true });
  const writable = await handle.createWritable();
  let got = 0;
  const reader = res.body!.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      await writable.write(value);
      got += value.byteLength;
      if (total) onProgress?.(Math.min(99, Math.round((got / total) * 100)));
    }
    await writable.close();
  } catch (err) {
    await writable.abort().catch(() => {});
    await dir.removeEntry(`drive_${f.id}`).catch(() => {});
    throw err;
  }
  onProgress?.(100);
  const blob = await handle.getFile();
  return new File([blob], f.name, { type: f.mimeType || blob.type });
}

/** Remove the download copy once it's been imported. */
export async function clearDriveDownload(f: DriveFile): Promise<void> {
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('openclip-tmp');
    await dir.removeEntry(`drive_${f.id}`);
  } catch { /* gone */ }
}

const SYNC_KEY = 'openclip_drive_library_folder';
export function libraryFolder(): { id: string; name: string } | null {
  try { return JSON.parse(localStorage.getItem(SYNC_KEY) || 'null'); } catch { return null; }
}
export function setLibraryFolder(f: { id: string; name: string } | null): void {
  try { if (f) localStorage.setItem(SYNC_KEY, JSON.stringify(f)); else localStorage.removeItem(SYNC_KEY); } catch { /* ignore */ }
}

/** Every photo/video in a folder and its subfolders (up to `max`), with folder names for tags. */
export async function listDriveDeep(folder: { id: string; name: string }, kinds: Array<'video' | 'image'>, max = 1000, onFound?: (n: number) => void): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  const queue: Array<{ id: string; path: string[] }> = [{ id: folder.id, path: [folder.name] }];
  while (queue.length && out.length < max) {
    const cur = queue.shift()!;
    let token: string | undefined;
    do {
      const r = await listDrive({ folderId: cur.id, kinds, pageToken: token });
      for (const f of r.files) {
        if (f.isFolder) queue.push({ id: f.id, path: [...cur.path, f.name] });
        else out.push({ ...f, folders: cur.path });
      }
      onFound?.(out.length);
      token = r.next;
    } while (token && out.length < max);
  }
  return out.slice(0, max);
}
