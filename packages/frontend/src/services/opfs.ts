/**
 * OPFS (Origin Private File System) service.
 * Handles reading and writing of large media files (multi-GB videos)
 * without loading them into memory.
 */

export interface OPFSFileEntry {
  id: string;
  name: string;
  size: number;
  type: string;
  lastModified: number;
}

const OPENCLIP_DIR = 'openclip-files';

async function getRootDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPENCLIP_DIR, { create: true });
}

// ─── Linked files: big videos used in place instead of copied ──────────
//
// A 3-hour recording can be 5–10 GB. Copying it into browser storage doubles
// the disk it needs and takes minutes on a slow laptop, so when the browser
// gives us a file handle (Chrome/Edge desktop: the file picker or a drag and
// drop), videos above LINK_MIN_BYTES are read straight from where they are.
// The handle is kept in IndexedDB; after a restart the browser asks once to
// allow reading it again (LinkedFileError 'permission'). Deleting a project
// only forgets the link, never the original file.

export const LINK_MIN_BYTES = 512 * 1024 * 1024;

type Handle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
};

/** Handles that came with a File in this session (picker or drop). */
const handlesByFile = new WeakMap<File, Handle>();
export function rememberHandle(file: File, handle: FileSystemFileHandle): void { handlesByFile.set(file, handle as Handle); }

/** Files linked this session, ready without asking again. */
const linkedThisSession = new Map<string, File>();

export class LinkedFileError extends Error {
  constructor(readonly id: string, readonly reason: 'permission' | 'missing') {
    super(reason === 'permission'
      ? 'OpenClip needs your OK to read the video from your computer again.'
      : 'The original video file was moved, renamed or deleted. Choose it again with Replace.');
    this.name = 'LinkedFileError';
  }
}

function linkDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('openclip-links', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('links');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function linkOp<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await linkDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction('links', mode).objectStore('links'));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}
/** A file inside a folder the user linked (B-roll library): read through the folder's handle. */
interface DirLink { dirId: string; path: string }
type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'read' }) => Promise<PermissionState>;
};
const getLink = (id: string) => linkOp<Handle | DirLink | undefined>('readonly', (s) => s.get(id)).catch(() => undefined);
const putLink = (id: string, h: Handle | DirLink | DirHandle) => linkOp<unknown>('readwrite', (s) => s.put(h, id));
const isDirLink = (v: unknown): v is DirLink => !!v && typeof (v as DirLink).dirId === 'string';

/** Can this browser use a folder in place (Chrome/Edge desktop)? */
export function canLinkFolders(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}
/** Keep a linked folder's handle so its files can be read after a restart. */
export async function saveFolderHandle(dirId: string, h: FileSystemDirectoryHandle): Promise<void> { await putLink(`dir:${dirId}`, h as DirHandle); }
export async function getFolderHandle(dirId: string): Promise<FileSystemDirectoryHandle | null> {
  return ((await linkOp<DirHandle | undefined>('readonly', (s) => s.get(`dir:${dirId}`)).catch(() => undefined)) ?? null);
}
export async function forgetFolder(dirId: string): Promise<void> { await delLink(`dir:${dirId}`); }
/** Read permission for a linked folder; with ask (from a click) the browser asks once. */
export async function folderPermission(dirId: string, ask = false): Promise<'granted' | 'prompt' | 'denied' | 'missing'> {
  const h = (await getFolderHandle(dirId)) as DirHandle | null;
  if (!h) return 'missing';
  let p = (await h.queryPermission?.({ mode: 'read' })) ?? 'granted';
  if (p !== 'granted' && ask) { try { p = (await h.requestPermission?.({ mode: 'read' })) ?? p; } catch { /* needs a click */ } }
  return p;
}
/** Use a file from a linked folder in place: nothing is copied. */
export async function linkFolderFile(id: string, file: File, dirId: string, path: string): Promise<void> {
  await putLink(id, { dirId, path });
  linkedThisSession.set(id, file);
}
async function fileInFolder(id: string, l: DirLink, ask: boolean): Promise<File> {
  const perm = await folderPermission(l.dirId, ask);
  if (perm === 'missing') throw new LinkedFileError(id, 'missing');
  if (perm !== 'granted') throw new LinkedFileError(id, 'permission');
  let dir = (await getFolderHandle(l.dirId))!;
  const parts = l.path.split('/').filter(Boolean);
  try {
    for (const d of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(d);
    return await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
  } catch { throw new LinkedFileError(id, 'missing'); }
}
const delLink = (id: string) => linkOp<unknown>('readwrite', (s) => s.delete(id)).catch(() => undefined);

/** Is this id a linked original, and can we read it right now? */
export async function linkStatus(id: string): Promise<'none' | 'ready' | 'permission' | 'missing'> {
  if (linkedThisSession.has(id)) return 'ready';
  const h = await getLink(id);
  if (!h) return 'none';
  if (isDirLink(h)) {
    try { linkedThisSession.set(id, await fileInFolder(id, h, false)); return 'ready'; }
    catch (e) { return (e as LinkedFileError).reason ?? 'missing'; }
  }
  const perm = (await h.queryPermission?.({ mode: 'read' })) ?? 'granted';
  if (perm !== 'granted') return 'permission';
  try { await h.getFile(); return 'ready'; } catch { return 'missing'; }
}

/** Ask to read a linked file again. Must run from a click. */
export async function reconnectLinked(id: string): Promise<boolean> {
  const h = await getLink(id);
  if (!h) return false;
  if (isDirLink(h)) return (await folderPermission(h.dirId, true)) === 'granted';
  const perm = (await h.requestPermission?.({ mode: 'read' })) ?? 'granted';
  return perm === 'granted';
}

async function readLinked(id: string): Promise<File | null> {
  const mem = linkedThisSession.get(id);
  if (mem) return mem;
  const h = await getLink(id);
  if (!h) return null;
  if (isDirLink(h)) { const f = await fileInFolder(id, h, true); linkedThisSession.set(id, f); return f; }
  let perm = (await h.queryPermission?.({ mode: 'read' })) ?? 'granted';
  if (perm !== 'granted') {
    // Works when this read started from a click (export, find clips…).
    try { perm = (await h.requestPermission?.({ mode: 'read' })) ?? perm; } catch { /* no user gesture */ }
  }
  if (perm !== 'granted') throw new LinkedFileError(id, 'permission');
  try {
    const f = await h.getFile();
    linkedThisSession.set(id, f);
    return f;
  } catch {
    throw new LinkedFileError(id, 'missing');
  }
}

/**
 * Browser-imposed OPFS quota was hit. Caller can show a clean UI banner
 * instead of digging through a raw DOMException.
 */
export class OpfsQuotaError extends Error {
  /** Size of the file we tried to write, in bytes. */
  readonly tryingToWrite: number;
  /** Bytes currently used by the origin (best-effort). */
  readonly used: number;
  /** Bytes quota for the origin (best-effort, may be 0 if unknown). */
  readonly quota: number;
  constructor(tryingToWrite: number, used: number, quota: number) {
    super('OPFS storage quota exceeded');
    this.name = 'OpfsQuotaError';
    this.tryingToWrite = tryingToWrite;
    this.used = used;
    this.quota = quota;
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  // Different browsers throw different shapes; cover them all.
  if (e.name === 'QuotaExceededError') return true;
  if (e.code === 22) return true; // legacy DOMException QUOTA_EXCEEDED_ERR
  return !!e.message && /quota/i.test(e.message);
}

/**
 * Ask the browser to mark this origin as persistent so its OPFS data isn't
 * evicted when disk gets tight. Safe to call multiple times; idempotent.
 * Returns true if persistent storage is now granted.
 */
export async function opfsRequestPersistent(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/**
 * Write a File or Blob to OPFS under a given ID.
 * Uses chunked writes so progress can be reported for large files. Quota
 * failures are surfaced as OpfsQuotaError so callers can show actionable UI.
 */
export async function opfsWriteFile(
  id: string,
  file: File | Blob,
  onProgress?: (pct: number) => void,
): Promise<void> {
  const handle = file instanceof File ? handlesByFile.get(file) : undefined;
  if (handle && file.size >= LINK_MIN_BYTES) {
    try {
      await putLink(id, handle);
      linkedThisSession.set(id, file as File);
      onProgress?.(100);
      return;
    } catch (err) {
      console.warn('Could not link the file; copying it instead:', err);
    }
  }
  const dir = await getRootDir();
  const fileHandle = await dir.getFileHandle(id, { create: true });
  const writable = await fileHandle.createWritable();

  const CHUNK = 64 * 1024 * 1024; // 64 MB chunks
  let offset = 0;
  const total = file.size;

  try {
    while (offset < total) {
      const end = Math.min(offset + CHUNK, total);
      // Pass the Blob slice itself: the browser streams it from disk without
      // copying 64 MB into the JS heap (matters on 8 GB laptops with 3 h files).
      await writable.write({ type: 'write', position: offset, data: file.slice(offset, end) });
      offset = end;
      if (onProgress) onProgress(Math.round((offset / total) * 100));
    }
    await writable.close();
  } catch (err) {
    // Clean up the partial file so it doesn't sit there eating space.
    try { await writable.abort(); } catch { /* already closed */ }
    try { await dir.removeEntry(id); } catch { /* ignore */ }

    if (isQuotaError(err)) {
      let used = 0, quota = 0;
      try {
        const est = await navigator.storage?.estimate?.();
        used = est?.usage ?? 0;
        quota = est?.quota ?? 0;
      } catch { /* best-effort */ }
      throw new OpfsQuotaError(total, used, quota);
    }
    throw err;
  }
}

/**
 * Read a file from OPFS by ID. Returns a File object.
 */
export async function opfsReadFile(id: string): Promise<File> {
  const dir = await getRootDir();
  try {
    const fileHandle = await dir.getFileHandle(id);
    return await fileHandle.getFile();
  } catch (err) {
    const linked = await readLinked(id);
    if (linked) return linked;
    throw err;
  }
}

/**
 * Check if a file exists in OPFS.
 */
export async function opfsFileExists(id: string): Promise<boolean> {
  try {
    const dir = await getRootDir();
    await dir.getFileHandle(id);
    return true;
  } catch {
    return linkedThisSession.has(id) || !!(await getLink(id));
  }
}

/**
 * Get file size in OPFS.
 */
export async function opfsGetFileSize(id: string): Promise<number> {
  try {
    const file = await opfsReadFile(id);
    return file.size;
  } catch {
    return 0;
  }
}

/**
 * Create a revocable blob: URL from an OPFS file.
 * The caller is responsible for calling URL.revokeObjectURL() when done.
 */
export async function opfsGetBlobUrl(id: string): Promise<string> {
  const file = await opfsReadFile(id);
  return URL.createObjectURL(file);
}

/**
 * Write raw bytes (Uint8Array or ArrayBuffer) to OPFS.
 */
export async function opfsWriteBytes(id: string, data: Uint8Array | ArrayBuffer): Promise<void> {
  const dir = await getRootDir();
  const fileHandle = await dir.getFileHandle(id, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
}

/**
 * Read raw bytes from OPFS.
 */
export async function opfsReadBytes(id: string): Promise<Uint8Array> {
  const file = await opfsReadFile(id);
  const buf = await file.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Delete a file from OPFS.
 */
export async function opfsDeleteFile(id: string): Promise<void> {
  // A linked original is only forgotten, never deleted.
  linkedThisSession.delete(id);
  await delLink(id);
  try {
    const dir = await getRootDir();
    await dir.removeEntry(id);
  } catch {
    // File didn't exist — ignore
  }
}

/**
 * Delete multiple files from OPFS.
 */
export async function opfsDeleteFiles(ids: string[]): Promise<void> {
  await Promise.all(ids.map(opfsDeleteFile));
}

/**
 * List all files stored in OPFS for OpenClip.
 */
export async function opfsListFiles(): Promise<OPFSFileEntry[]> {
  const dir = await getRootDir();
  const entries: OPFSFileEntry[] = [];
  for await (const [name, handle] of (dir as any).entries()) {
    if (handle.kind === 'file') {
      try {
        const file = await handle.getFile();
        entries.push({
          id: name,
          name: file.name,
          size: file.size,
          type: file.type,
          lastModified: file.lastModified,
        });
      } catch {
        // Skip inaccessible entries
      }
    }
  }
  return entries;
}

/**
 * Get approximate OPFS storage usage in bytes.
 */
export async function opfsGetStorageUsage(): Promise<{ used: number; quota: number }> {
  if ('storage' in navigator && 'estimate' in navigator.storage) {
    const estimate = await navigator.storage.estimate();
    return {
      used: estimate.usage ?? 0,
      quota: estimate.quota ?? 0,
    };
  }
  return { used: 0, quota: 0 };
}

/**
 * Check if OPFS is supported in this browser.
 */
export function isOPFSSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    'getDirectory' in navigator.storage
  );
}
