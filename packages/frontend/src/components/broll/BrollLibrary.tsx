import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Film, ImageIcon, Loader2, Search, Tag, Trash2, Upload, X, Bot, Check, HardDrive, FolderOpen } from 'lucide-react';
import { DriveBrowser } from '@/components/drive/DriveBrowser';
import {
  addToLibrary, tagsFromPath, loadLibrary, onLibraryChange, removeFromLibrary, tagWithAI, updateItem, libraryScore, type LibraryItem,
} from '@/services/brollLibrary';
import { hasOpenRouter } from '@/services/openRouter';
import { cn } from '@/lib/cn';

export function useLibrary(): LibraryItem[] | null {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  useEffect(() => {
    const load = () => { void loadLibrary().then((l) => setItems([...l])); };
    load();
    return onLibraryChange(load);
  }, []);
  return items;
}

const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Filter by a search: best tag matches first; everything when the search is empty. */
function filtered(items: LibraryItem[], q: string): LibraryItem[] {
  if (!q.trim()) return items;
  return items.map((it) => ({ it, s: libraryScore(it, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.it);
}

function Thumb({ item, className }: { item: LibraryItem; className?: string }) {
  return (
    <span className={cn('relative block overflow-hidden rounded-lg bg-black/40', className)}>
      {item.thumb ? <img src={item.thumb} alt="" className="h-full w-full object-cover" draggable={false} />
        : <span className="flex h-full w-full items-center justify-center text-text-dim">{item.kind === 'video' ? <Film className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}</span>}
      {item.kind === 'video' && <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[10px] text-white">{Math.round(item.duration ?? 0)}s</span>}
    </span>
  );
}

/** Compact grid inside the Edit tab's B-roll tool: search and tap to add. */
export function LibraryPicker({ onPick, onManage }: { onPick: (item: LibraryItem) => void; onManage: () => void }) {
  const items = useLibrary();
  const [q, setQ] = useState('');
  const shown = useMemo(() => filtered(items ?? [], q).slice(0, 24), [items, q]);
  return (
    <div className="rounded-xl border border-white/10 bg-white/[.03] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-text">Your library <span className="font-normal text-text-dim">{items ? items.length : ''}</span></p>
        <button type="button" onClick={onManage} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Manage</button>
      </div>
      {!items?.length ? (
        <p className="mt-1.5 text-xs leading-5 text-text-dim">Keep your own photos and videos here for every project. They’re tagged so the right one is picked automatically. <button type="button" onClick={onManage} className="underline underline-offset-2 hover:text-text">Add some</button></p>
      ) : <>
        <label className="mt-2.5 flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 ring-1 ring-white/10 focus-within:ring-accent">
          <Search className="h-3.5 w-3.5 text-text-dim" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your tags" aria-label="Search your library"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-dim" />
        </label>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {shown.map((it) => (
            <button key={it.id} type="button" onClick={() => onPick(it)} title={`${it.name}\n${it.tags.join(', ')}`}
              className="group overflow-hidden rounded-lg ring-1 ring-white/10 hover:ring-accent">
              <Thumb item={it} className="aspect-square w-full" />
            </button>
          ))}
        </div>
        {!shown.length && <p className="mt-2 text-xs text-text-dim">Nothing tagged “{q}”.</p>}
      </>}
    </div>
  );
}

/** Full library window: add, tag (by hand or with AI), search and delete. */
export function LibraryManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = useLibrary();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [driveOpen, setDriveOpen] = useState(false);
  const driveIds = useMemo(() => new Set((items ?? []).filter((x) => x.origin?.startsWith('drive:')).map((x) => x.origin!.slice(6))), [items]);
  const shown = useMemo(() => filtered(items ?? [], q), [items, q]);
  const sel = items?.find((x) => x.id === selected) ?? null;
  const ai = hasOpenRouter();

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;

  const add = async (files: File[], fromFolder = false) => {
    const media = files.filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'));
    if (!media.length) { setNote({ text: fromFolder ? 'That folder has no photos or videos.' : 'Only photos and videos can go in the library.', error: true }); return; }
    setBusy('add'); setNote(null);
    try {
      // Folders go in chunks, so a big one shows up bit by bit and a crash loses little.
      let added = 0;
      for (let i = 0; i < media.length; i += 25) {
        const chunk = media.slice(i, i + 25);
        added += (await addToLibrary(chunk, {
          skipDuplicates: fromFolder,
          tagsFor: (f) => tagsFromPath((f as File & { webkitRelativePath?: string }).webkitRelativePath || ''),
          onProgress: (d) => setBusy(`Adding ${i + d} of ${media.length}`),
        })).length;
      }
      if (fromFolder && added < media.length) setNote({ text: `Added ${added} new; ${media.length - added} were already in your library.` });
      else setNote({ text: ai ? `Added ${media.length}. Tagging with AI in the background…` : `Added ${media.length}. Tags come from the file names; add your own below, or connect a free AI model in Settings → AI chat.` });
    } catch (e) { setNote({ text: (e as Error).message || 'Couldn’t add those files. Storage may be full.', error: true }); }
    finally { setBusy(null); }
  };
  const retag = async (ids: string[]) => {
    setBusy('tag'); setNote(null);
    try { const n = await tagWithAI(ids, {}, (d, t) => setBusy(`Tagging ${d} of ${t}`)); setNote({ text: `Tagged ${n} with AI.` }); }
    catch (e) { setNote({ text: (e as Error).message || 'AI tagging failed.', error: true }); }
    finally { setBusy(null); }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="B-roll library"
        className="flex h-[min(88dvh,760px)] w-full max-w-[1000px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10"
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void add([...e.dataTransfer.files]); }}>
        <header className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">B-roll library</h2>
            <p className="text-xs text-text-dim">Your photos and videos for every project, kept in this browser. Tagged items are used automatically when a clip needs them.{ai ? ' With AI on, a small preview of each new item is sent to your OpenRouter model to tag it.' : ''}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
        </header>
        <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.07] px-5 py-3">
          <input ref={fileRef} type="file" multiple accept="image/*,video/*" hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <input ref={folderRef} type="file" multiple hidden {...{ webkitdirectory: '', directory: '' }} onChange={(e) => { void add([...(e.target.files ?? [])], true); e.target.value = ''; }} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy}
            className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-50"><Upload className="h-3.5 w-3.5" /> Add photos or videos</button>
          <button type="button" onClick={() => folderRef.current?.click()} disabled={!!busy}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50"><FolderOpen className="h-3.5 w-3.5" /> Add a folder</button>
          <button type="button" onClick={() => setDriveOpen(true)} disabled={!!busy}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50"><HardDrive className="h-3.5 w-3.5" /> From Google Drive</button>
          {ai && !!items?.length && (
            <button type="button" disabled={!!busy} onClick={() => void retag(items.filter((x) => x.tagged !== 'ai').map((x) => x.id))}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50">
              <Bot className="h-3.5 w-3.5" /> Tag untagged with AI
            </button>
          )}
          <label className="ml-auto flex min-w-[200px] items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 ring-1 ring-white/10 focus-within:ring-accent">
            <Search className="h-3.5 w-3.5 text-text-dim" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tags" aria-label="Search the library" className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none" />
          </label>
        </div>
        {(busy || note) && (
          <p role="status" className={cn('flex items-center gap-2 px-5 py-2 text-xs', note?.error ? 'text-error' : 'text-text-muted')}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{busy && busy !== 'add' && busy !== 'tag' ? busy : note?.text}
          </p>
        )}
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <div className={cn('min-h-0 flex-1 overflow-y-auto p-4', drag && 'bg-accent/5 outline-2 -outline-offset-8 outline-dashed outline-accent/60')}>
            {items === null ? <p className="text-sm text-text-dim">Loading…</p> : !items.length ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <ImageIcon className="h-8 w-8 text-text-dim" />
                <p className="text-sm text-text">Drop photos or videos here</p>
                <p className="max-w-sm text-xs text-text-dim">People, places, products, your own footage. With a free AI model connected, each one is described and tagged automatically.</p>
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-2.5">
                {shown.map((it) => (
                  <button key={it.id} type="button" onClick={() => setSelected(it.id)} aria-pressed={selected === it.id}
                    className={cn('overflow-hidden rounded-xl text-left ring-1 transition', selected === it.id ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/25')}>
                    <Thumb item={it} className="aspect-video w-full rounded-none" />
                    <span className="block truncate px-2 pt-1.5 text-xs font-medium text-text">{it.name}</span>
                    <span className="block truncate px-2 pb-2 text-[11px] text-text-dim">{it.tagged === 'ai' ? 'AI · ' : ''}{it.tags.slice(0, 4).join(', ') || 'no tags'}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {sel && <ItemPanel key={sel.id} item={sel} ai={ai} onRetag={() => void retag([sel.id])} onDelete={async () => {
            if (!window.confirm(`Delete “${sel.name}” from your library? Clips already using it will lose it.`)) return;
            await removeFromLibrary([sel.id]); setSelected(null);
          }} />}
        </div>
      </div>
      <DriveBrowser open={driveOpen} mode="library" existing={driveIds} onClose={() => setDriveOpen(false)}
        onImport={async (file, from) => { await addToLibrary([file], { source: 'drive', origin: `drive:${from.id}`, tagsFor: () => tagsFromPath([...(from.folders ?? []), from.name].join('/')) }); }} />
    </div>,
    document.body,
  );
}

function ItemPanel({ item, ai, onRetag, onDelete }: { item: LibraryItem; ai: boolean; onRetag: () => void; onDelete: () => void }) {
  const [tags, setTags] = useState(item.tags.join(', '));
  const [saved, setSaved] = useState(false);
  return (
    <aside className="w-72 shrink-0 space-y-3 overflow-y-auto border-l border-white/[0.07] p-4 max-md:max-h-[50%] max-md:w-full max-md:border-l-0 max-md:border-t">
      <Thumb item={item} className="aspect-video w-full" />
      <div>
        <p className="break-words text-sm font-medium text-text">{item.name}</p>
        <p className="text-xs text-text-dim">{item.kind === 'video' ? `Video · ${Math.round(item.duration ?? 0)} s` : 'Photo'} · {fmtSize(item.size)}{item.width ? ` · ${item.width}×${item.height}` : ''}</p>
        {item.origin && <p className="mt-1 break-all text-[11px] text-text-dim">From {item.origin.startsWith('drive:') ? 'Google Drive' : item.origin}</p>}
      </div>
      {item.description && <p className="text-xs leading-5 text-text-muted">{item.description}</p>}
      <label className="block text-xs text-text-muted">
        <span className="flex items-center gap-1"><Tag className="h-3 w-3" /> Tags (comma separated)</span>
        <textarea value={tags} onChange={(e) => { setTags(e.target.value); setSaved(false); }} rows={4}
          className="mt-1 w-full resize-y rounded-lg bg-black/25 px-2.5 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={async () => { await updateItem(item.id, { tags: tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean), tagged: 'manual' }); setSaved(true); }}
          className="flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black">{saved ? <><Check className="h-3.5 w-3.5" /> Saved</> : 'Save tags'}</button>
        {ai && <button type="button" onClick={onRetag} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5"><Bot className="h-3.5 w-3.5" /> Tag with AI</button>}
        <button type="button" onClick={onDelete} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-error ring-1 ring-white/10 hover:bg-error/10"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
      </div>
    </aside>
  );
}
