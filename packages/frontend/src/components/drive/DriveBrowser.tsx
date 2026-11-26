import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Film, Folder, ImageIcon, Loader2, RefreshCw, Search, X, Check, HardDrive } from 'lucide-react';
import {
  clearDriveDownload, connectDrive, downloadDriveFile, driveClientId, isDriveConnected, libraryFolder, listDrive, listDriveDeep, setLibraryFolder,
  type DriveFile,
} from '@/services/googleDrive';
import { useSettingsStore } from '@/stores/settingsStore';
import { cn } from '@/lib/cn';

const fmtSize = (n?: number) => (!n ? '' : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

/**
 * Browse Google Drive and import files. 'video' picks one recording for the
 * project; 'library' picks any number of photos and videos for the B-roll
 * library, and can remember a Drive folder to sync from.
 */
export function DriveBrowser({ open, mode, onClose, onImport, existing }: {
  open: boolean;
  mode: 'video' | 'library';
  onClose: () => void;
  /** Called once per downloaded file (the temp copy is cleared afterwards). */
  onImport: (file: File, from: DriveFile) => Promise<void>;
  /** Drive ids already imported (library mode), skipped by Sync. */
  existing?: Set<string>;
}) {
  const openSettings = useSettingsStore((s) => s.openSettings);
  const [connected, setConnected] = useState(isDriveConnected());
  const [path, setPath] = useState<Array<{ id: string; name: string }>>([{ id: 'root', name: 'My Drive' }]);
  const [search, setSearch] = useState('');
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [next, setNext] = useState<string | undefined>();
  const [picked, setPicked] = useState<Map<string, DriveFile>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncFolder, setSyncFolder] = useState(libraryFolder());
  const [note, setNote] = useState<string | null>(null);
  const kinds: Array<'video' | 'image'> = mode === 'video' ? ['video'] : ['video', 'image'];
  const folder = path[path.length - 1];

  const load = useCallback(async (more?: string) => {
    setError(null);
    if (!more) { setFiles(null); setNext(undefined); }
    try {
      const r = await listDrive({ folderId: folder.id, search: search || undefined, kinds, pageToken: more });
      setFiles((prev) => (more && prev ? [...prev, ...r.files] : r.files));
      setNext(r.next);
    } catch (e) { setError((e as Error).message); setConnected(isDriveConnected()); }
  }, [folder.id, search, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (open && connected) void load(); }, [open, connected, folder.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose, busy]);
  if (!open) return null;

  const connect = async () => {
    setError(null);
    try { await connectDrive(); setConnected(true); } catch (e) { setError((e as Error).message); }
  };

  const importAll = async (list: DriveFile[]) => {
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      try {
        const file = await downloadDriveFile(f, (pct) => setBusy(`${list.length > 1 ? `${i + 1} of ${list.length}: ` : ''}Downloading ${f.name} ${pct}%`));
        setBusy(`${list.length > 1 ? `${i + 1} of ${list.length}: ` : ''}Saving ${f.name}…`);
        await onImport(file, f);
      } finally { await clearDriveDownload(f); }
    }
  };
  const run = async (list: DriveFile[], doneText: string) => {
    if (!list.length) return;
    setError(null);
    try { await importAll(list); setBusy(null); setPicked(new Map()); if (mode === 'video') onClose(); else setNote(doneText); }
    catch (e) { setBusy(null); setError((e as Error).message || 'Download failed.'); }
  };

  /** Bring in everything (new) in a folder and its subfolders. */
  const addFolder = async (f: { id: string; name: string }) => {
    setBusy('Looking through the folder…'); setNote(null); setError(null);
    try {
      const all = await listDriveDeep(f, kinds, 1000, (n) => setBusy(`Found ${n} files…`));
      const fresh = all.filter((x) => !existing?.has(x.id));
      if (!fresh.length) { setBusy(null); setNote(all.length ? `Everything in “${f.name}” is already in your library.` : `No photos or videos in “${f.name}”.`); return; }
      await run(fresh, `Added ${fresh.length} ${fresh.length === 1 ? 'file' : 'files'} from “${f.name}”.`);
    } catch (e) { setBusy(null); setError((e as Error).message); }
  };
  const sync = () => (syncFolder ? addFolder(syncFolder) : Promise.resolve());

  const toggle = (f: DriveFile) => {
    if (mode === 'video') { void run([f], 'Imported.'); return; }
    setPicked((m) => { const n = new Map(m); if (n.has(f.id)) n.delete(f.id); else n.set(f.id, f); return n; });
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Google Drive" className="flex h-[min(86dvh,720px)] w-full max-w-[880px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10">
        <header className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-4">
          <HardDrive className="h-5 w-5 text-text-muted" />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">Google Drive</h2>
            <p className="text-xs text-text-dim">{mode === 'video' ? 'Pick the recording to clip. It’s downloaded to this computer.' : 'Pick photos and videos for your B-roll library, or sync a folder.'}</p>
          </div>
          <button type="button" onClick={onClose} disabled={!!busy} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text disabled:opacity-40"><X className="h-4 w-4" /></button>
        </header>

        {!connected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            {driveClientId() ? <>
              <p className="max-w-sm text-sm text-text">Sign in with Google to see your Drive. OpenClip only reads files, and only the ones you pick are downloaded.</p>
              <button type="button" onClick={() => void connect()} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black">Connect Google Drive</button>
            </> : <>
              <p className="max-w-md text-sm text-text">Google Drive needs a free Google OAuth client ID, set up once.</p>
              <button type="button" onClick={() => { onClose(); openSettings('footage'); }} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-black">Set it up in Settings</button>
            </>}
            {error && <p role="alert" className="max-w-md text-xs text-error">{error}</p>}
          </div>
        ) : <>
          <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] px-5 py-3">
            <nav aria-label="Folder" className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 text-xs">
              {path.map((p, i) => (
                <span key={p.id} className="flex items-center gap-0.5">
                  {i > 0 && <ChevronRight className="h-3 w-3 text-text-dim" />}
                  <button type="button" disabled={i === path.length - 1 && !search} onClick={() => { setSearch(''); setPath(path.slice(0, i + 1)); }}
                    className="rounded px-1.5 py-1 text-text-muted hover:bg-white/5 hover:text-text disabled:text-text">{p.name}</button>
                </span>
              ))}
            </nav>
            <form onSubmit={(e) => { e.preventDefault(); void load(); }} className="flex min-w-[200px] items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 ring-1 ring-white/10 focus-within:ring-accent">
              <Search className="h-3.5 w-3.5 text-text-dim" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search Drive" aria-label="Search Drive" className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none" />
            </form>
          </div>
          {mode === 'library' && (
            <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] px-5 py-2.5 text-xs text-text-muted">
              {syncFolder ? <>
                <span>Library folder: <strong className="text-text">{syncFolder.name}</strong></span>
                <button type="button" disabled={!!busy} onClick={() => void sync()} className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50"><RefreshCw className="h-3 w-3" /> Sync new files</button>
                <button type="button" onClick={() => { setLibraryFolder(null); setSyncFolder(null); }} className="underline underline-offset-2 hover:text-text">Forget</button>
              </> : folder.id !== 'root' ? (
                <button type="button" onClick={() => { setLibraryFolder(folder); setSyncFolder(folder); }} className="rounded-lg px-2.5 py-1.5 text-text ring-1 ring-white/15 hover:bg-white/5">Keep my B-roll library in “{folder.name}”</button>
              ) : <span>Tip: open a folder to add all of it, or to keep your B-roll library there and sync it any time.</span>}
              {folder.id !== 'root' && (
                <button type="button" disabled={!!busy} onClick={() => void addFolder(folder)} className="ml-auto rounded-lg bg-white px-2.5 py-1.5 font-semibold text-black disabled:opacity-50">Add all of “{folder.name}”</button>
              )}
            </div>
          )}
          {(busy || error || note) && (
            <p role="status" className={cn('flex items-center gap-2 px-5 py-2 text-xs', error ? 'text-error' : 'text-text-muted')}>
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{busy ?? error ?? note}
            </p>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {files === null ? <p className="flex items-center gap-2 text-sm text-text-dim"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>
              : !files.length ? <p className="text-sm text-text-dim">{search ? `Nothing named “${search}”.` : `No ${mode === 'video' ? 'videos' : 'photos or videos'} in this folder.`}</p>
              : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2.5">
                  {files.map((f) => (
                    <button key={f.id} type="button" disabled={!!busy}
                      onClick={() => (f.isFolder ? (setSearch(''), setPath([...path, { id: f.id, name: f.name }])) : toggle(f))}
                      aria-pressed={f.isFolder ? undefined : picked.has(f.id)}
                      className={cn('relative overflow-hidden rounded-xl text-left ring-1 transition disabled:opacity-60', picked.has(f.id) ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/25')}>
                      <span className="flex aspect-video items-center justify-center bg-black/40">
                        {f.isFolder ? <Folder className="h-7 w-7 text-text-muted" />
                          : f.thumbnailLink ? <img src={f.thumbnailLink} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                          : f.mimeType.startsWith('video/') ? <Film className="h-6 w-6 text-text-dim" /> : <ImageIcon className="h-6 w-6 text-text-dim" />}
                      </span>
                      <span className="block truncate px-2 pt-1.5 text-xs font-medium text-text">{f.name}</span>
                      <span className="block truncate px-2 pb-2 text-[11px] text-text-dim">{f.isFolder ? 'Folder' : [fmtSize(f.size), f.durationSec ? `${Math.round(f.durationSec / 60)} min` : ''].filter(Boolean).join(' · ')}{existing?.has(f.id) ? ' · in library' : ''}</span>
                      {picked.has(f.id) && <span className="absolute right-1.5 top-1.5 rounded-full bg-accent p-0.5 text-black"><Check className="h-3 w-3" /></span>}
                    </button>
                  ))}
                </div>
              )}
            {next && <button type="button" onClick={() => void load(next)} className="mt-3 text-xs text-text-muted underline underline-offset-2 hover:text-text">Load more</button>}
          </div>
          {mode === 'library' && (
            <footer className="flex items-center justify-end gap-2 border-t border-white/[0.07] px-5 py-3">
              <span className="mr-auto text-xs text-text-dim">{picked.size ? `${picked.size} selected` : 'Tap files to select them'}</span>
              <button type="button" disabled={!picked.size || !!busy} onClick={() => void run([...picked.values()], `Added ${picked.size} to your library.`)}
                className="rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-black disabled:opacity-40">Add to library</button>
            </footer>
          )}
        </>}
      </div>
    </div>,
    document.body,
  );
}
