import { useEffect, useMemo, useRef, useState } from 'react';
import { PlaylistMembership, PlaylistsManager } from '@/components/music/Playlists';
import { SfxPacksManager } from '@/components/sfx/SoundPacks';
import { createPortal } from 'react-dom';
import { Plus, Music, AudioLines, Film, ImageIcon, Loader2, Search, Tag, Trash2, Upload, X, Bot, Check, HardDrive, FolderOpen, RefreshCw, Play, Unlink } from 'lucide-react';
import { GoogleG } from '@/components/ui/GoogleG';
import { DriveBrowser } from '@/components/drive/DriveBrowser';
import {
  addToLibrary, tagsFromPath, loadLibrary, onLibraryChange, removeFromLibrary, tagWithAI, updateItem, libraryScore, type LibraryItem,
  canLinkFolders, linkFolder, linkedFolders, syncFolder, unlinkFolder, foldersNeedingOk, folderPermission, fileIdsInUse,
} from '@/services/brollLibrary';
import { opfsGetBlobUrl, LinkedFileError } from '@/services/opfs';
import { LIB_DRAG, getLibraryAdder, onLibraryAdderChange } from '@/lib/libraryAdd';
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

const fmtDur = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s)}s`);
const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Filter by a search: best tag matches first; everything when the search is empty. */
function filtered(items: LibraryItem[], q: string): LibraryItem[] {
  if (!q.trim()) return items;
  return items.map((it) => ({ it, s: libraryScore(it, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.it);
}

function Thumb({ item, className, natural }: { item: LibraryItem; className?: string; natural?: boolean }) {
  const ratio = item.kind === 'audio' ? 2 : item.width && item.height ? item.width / item.height : 16 / 9;
  return (
    <span className={cn('relative block overflow-hidden rounded-lg bg-black/40', className)} style={natural ? { aspectRatio: String(Math.min(2.4, Math.max(0.42, ratio))) } : undefined}>
      {item.thumb ? <img src={item.thumb} alt="" className="h-full w-full object-cover" draggable={false} />
        : item.kind === 'audio' ? <span className={cn('flex h-full w-full items-center justify-center', item.role === 'music' ? 'bg-gradient-to-br from-violet-500/40 to-sky-500/20 text-violet-100' : 'bg-gradient-to-br from-amber-500/40 to-rose-500/20 text-amber-100')}>
            {item.role === 'music' ? <Music className="h-6 w-6" /> : <AudioLines className="h-6 w-6" />}</span>
        : <span className="flex h-full w-full items-center justify-center text-text-dim">{item.kind === 'video' ? <Film className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}</span>}
      {item.kind !== 'image' && <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded bg-black/70 px-1 font-mono text-[10px] text-white"><Play className="h-2.5 w-2.5 fill-current" />{fmtDur(item.duration ?? 0)}</span>}
    </span>
  );
}

/** Compact grid inside the Edit tab's B-roll tool: search and tap to add. */
export function LibraryPicker({ onPick, onManage, onGoogle }: { onPick: (item: LibraryItem) => void; onManage: () => void; onGoogle?: () => void }) {
  const all = useLibrary();
  // Pictures and videos only (sounds and music live in the Sounds tool).
  const items = useMemo(() => all?.filter((x) => x.kind !== 'audio'), [all]);
  const [q, setQ] = useState('');
  const shown = useMemo(() => filtered(items ?? [], q).slice(0, 24), [items, q]);
  return (
    <div className="rounded-xl border border-white/10 bg-white/[.03] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-text">Your library <span className="font-normal text-text-dim">{items ? items.length : ''}</span></p>
        <span className="flex items-center gap-2">
          {onGoogle && <button type="button" onClick={onGoogle} title="Search Google Images" className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-text-muted ring-1 ring-white/10 hover:text-text"><GoogleG className="h-3.5 w-3.5" /> Google</button>}
          <button type="button" onClick={onManage} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Manage</button>
        </span>
      </div>
      {!items?.length ? (
        <p className="mt-1.5 text-xs leading-5 text-text-dim">Keep your own photos and videos here for every project. They’re tagged so the right one is picked automatically. <button type="button" onClick={onManage} className="underline underline-offset-2 hover:text-text">Add some</button></p>
      ) : <>
        <label className="mt-2.5 flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 ring-1 ring-white/10 focus-within:ring-accent">
          <Search className="h-3.5 w-3.5 text-text-dim" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in your library: names, people, places…" aria-label="Find in your library by tags"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-dim" />
        </label>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {shown.map((it) => (
            <button key={it.id} type="button" onClick={() => onPick(it)} title={`${it.name}\n${it.tags.join(', ')}
Click to add at the playhead, or drag onto the timeline`}
              draggable onDragStart={(e) => { e.dataTransfer.setData(LIB_DRAG, it.id); e.dataTransfer.effectAllowed = 'copy'; }}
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

type Kind = 'all' | 'image' | 'video' | 'sfx' | 'music';
type Shape = 'any' | 'vertical' | 'horizontal' | 'square';
type Sort = 'new' | 'old' | 'name' | 'long' | 'short';
const shapeOf = (it: LibraryItem): Shape => { const r = it.width && it.height ? it.width / it.height : 16 / 9; return r < 0.9 ? 'vertical' : r > 1.1 ? 'horizontal' : 'square'; };

function Chips<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<[T, string]>; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={cn('rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 transition', value === v ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text')}>{l}</button>
      ))}
    </div>
  );
}

/** Full library window: add, tag (by hand or with AI), search and delete. */
export function LibraryManager({ open, onClose, inline = false }: { open: boolean; onClose: () => void;
  /** Shown as a full page (sidebar → Library) instead of a window. */
  inline?: boolean }) {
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
  const [kind, setKind] = useState<Kind>('all');
  const [shape, setShape] = useState<Shape>('any');
  const [from, setFrom] = useState('all');
  const [tagState, setTagState] = useState<'all' | 'ai' | 'untagged'>('all');
  const [sort, setSort] = useState<Sort>('new');
  const folders = useMemo(() => linkedFolders(items ?? []), [items]);
  const [needOk, setNeedOk] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => { if (open && items) void foldersNeedingOk(items).then(setNeedOk); }, [open, folders.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => {
    let list = filtered(items ?? [], q).filter((it) =>
      (kind === 'all' || (kind === 'sfx' || kind === 'music' ? it.kind === 'audio' && it.role === kind : it.kind === kind))
      && (shape === 'any' || (it.kind !== 'audio' && shapeOf(it) === shape))
      && (from === 'all' || (from === 'upload' ? !it.link && it.source === 'upload' : from === 'drive' ? it.source === 'drive' : it.link?.folderId === from))
      && (tagState === 'all' || (tagState === 'ai' ? it.tagged === 'ai' : it.tagged === 'filename')));
    if (!q.trim() || sort !== 'new') {
      const by: Record<Sort, (a: LibraryItem, b: LibraryItem) => number> = {
        new: (a, b) => b.addedAt - a.addedAt, old: (a, b) => a.addedAt - b.addedAt, name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }),
        long: (a, b) => (b.duration ?? 0) - (a.duration ?? 0), short: (a, b) => (a.duration ?? 1e9) - (b.duration ?? 1e9),
      };
      list = [...list].sort(by[sort]);
    }
    return list;
  }, [items, q, kind, shape, from, tagState, sort]);
  const filtersOn = kind !== 'all' || shape !== 'any' || from !== 'all' || tagState !== 'all';
  const sel = items?.find((x) => x.id === selected) ?? null;
  const ai = hasOpenRouter();
  const inPlace = canLinkFolders();
  const [canAdd, setCanAdd] = useState(() => !!getLibraryAdder());
  useEffect(() => onLibraryAdderChange(() => setCanAdd(!!getLibraryAdder())), []);

  useEffect(() => {
    if (!open || inline) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;

  const add = async (files: File[], fromFolder = false) => {
    const media = files.filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/') || f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i.test(f.name));
    if (!media.length) { setNote({ text: fromFolder ? 'That folder has no photos, videos or sounds.' : 'Only photos, videos, sounds and music can go in the library.', error: true }); return; }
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
  const addFolder = async () => {
    if (!inPlace) { folderRef.current?.click(); return; }
    setBusy('add'); setNote(null);
    try {
      const r = await linkFolder((d, t) => setBusy(`Reading ${d} of ${t}`));
      if (r) setNote({ text: r.total ? `Linked “${r.name}”: ${r.added} new of ${r.total}. They stay in that folder; nothing was copied.${r.swapped ? ` ${r.swapped} you had copied before now use the folder too (${fmtSize(r.freed)} freed).` : ''}${ai && r.added ? ' Tagging with AI in the background…' : ''}` : `“${r.name}” has no photos or videos.`, error: !r.total });
    } catch (e) { setNote({ text: (e as Error).message || 'Couldn’t read that folder.', error: true }); }
    finally { setBusy(null); }
  };
  const sync = async (id: string) => {
    setBusy('add'); setNote(null);
    try { const r = await syncFolder(id, (d, t) => setBusy(`Checking ${d} of ${t}`)); setNote({ text: `Up to date: ${r.added} new, ${r.removed} removed${r.swapped ? `, ${r.swapped} copies swapped for the folder (${fmtSize(r.freed)} freed)` : ''}.` }); setNeedOk((l) => l.filter((f) => f.id !== id)); }
    catch (e) { setNote({ text: (e as Error).message, error: true }); }
    finally { setBusy(null); }
  };
  const allow = async (id: string) => { if ((await folderPermission(id, true)) === 'granted') setNeedOk((l) => l.filter((f) => f.id !== id)); };
  const retag = async (ids: string[]) => {
    setBusy('tag'); setNote(null);
    try { const n = await tagWithAI(ids, {}, (d, t) => setBusy(`Tagging ${d} of ${t}`)); setNote({ text: `Tagged ${n} with AI.` }); }
    catch (e) { setNote({ text: (e as Error).message || 'AI tagging failed.', error: true }); }
    finally { setBusy(null); }
  };

  const body = (
      <div role={inline ? 'region' : 'dialog'} aria-modal={inline ? undefined : true} aria-label="Your library"
        className={inline ? 'flex h-full w-full flex-col overflow-hidden bg-surface' : 'flex h-[min(88dvh,760px)] w-full max-w-[1000px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10'}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void add([...e.dataTransfer.files]); }}>
        <header className={cn('flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-white/[0.06]', inline ? 'px-5 pb-5 pt-6 sm:px-8 sm:pt-8' : 'px-5 py-4')}>
          <div className="min-w-0 flex-1 basis-[320px]">
            <h2 className={cn('font-semibold text-text', inline ? 'font-display text-2xl tracking-[-0.02em]' : 'text-base')}>Library</h2>
            <p className="mt-1 max-w-[70ch] text-[13px] leading-5 text-text-muted">
              Photos, videos, sounds and music you can use in any project. Tagged photos and videos become B-roll automatically.
              {' '}{inPlace ? 'Linked folders stay where they are; files you add are copied into this browser.' : 'Files are copied into this browser.'}
              {ai ? ' With AI on, a small preview of each new item goes to your OpenRouter model for tagging.' : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input ref={fileRef} type="file" multiple accept="image/*,video/*,audio/*" hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
            <input ref={folderRef} type="file" multiple hidden {...{ webkitdirectory: '', directory: '' }} onChange={(e) => { void add([...(e.target.files ?? [])], true); e.target.value = ''; }} />
            <button type="button" onClick={() => setDriveOpen(true)} disabled={!!busy}
              className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text-muted hover:bg-white/[0.05] hover:text-text disabled:opacity-50"><HardDrive className="h-4 w-4" /> Google Drive</button>
            <button type="button" onClick={() => void addFolder()} disabled={!!busy} title={inPlace ? 'Use a folder where it is: nothing is copied' : 'Copies the folder’s photos and videos into this browser'}
              className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text ring-1 ring-white/[0.12] hover:bg-white/[0.05] disabled:opacity-50"><FolderOpen className="h-4 w-4" /> {inPlace ? 'Link a folder' : 'Add a folder'}</button>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-[13px] font-semibold text-[#1a1408] hover:bg-accent-hover disabled:opacity-50"><Upload className="h-4 w-4" /> Add files</button>
            {!inline && <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>}
          </div>
        </header>
        {(folders.length > 0 || needOk.length > 0) && (
          <div className={cn('flex flex-wrap items-center gap-2 border-b border-white/[0.06] py-2 text-xs', inline ? 'px-5 sm:px-8' : 'px-5')}>
            {needOk.length > 0 && <span className="text-amber-200">After a restart the browser needs your OK to read linked folders:</span>}
            {needOk.map((f) => <button key={`ok${f.id}`} type="button" onClick={() => void allow(f.id)} className="rounded-lg bg-amber-300 px-2.5 py-1 font-semibold text-black">Allow “{f.name}”</button>)}
            {folders.map((f) => (
              <span key={f.id} className="flex items-center gap-1 rounded-lg bg-white/[.04] py-0.5 pl-2 pr-0.5 text-text-muted ring-1 ring-white/10">
                <FolderOpen className="h-3 w-3" /> {f.name} <span className="text-text-dim">{f.count}</span>
                <button type="button" disabled={!!busy} onClick={() => void sync(f.id)} aria-label={`Update ${f.name}`} title="Bring in new files, drop deleted ones" className="rounded p-1 hover:bg-white/10 hover:text-text"><RefreshCw className="h-3 w-3" /></button>
                <button type="button" disabled={!!busy} onClick={() => void (async () => {
                  const used = await fileIdsInUse();
                  const n = (items ?? []).filter((x) => x.link?.folderId === f.id && used.has(x.fileId)).length;
                  if (window.confirm(`Stop using “${f.name}”? Its ${f.count} items leave the library. The files on your computer are not touched.${n ? `

${n} of them are used in this project's clips or music, which will lose them.` : ''}`)) await unlinkFolder(f.id);
                })()} aria-label={`Unlink ${f.name}`} title="Unlink (files on disk stay)" className="rounded p-1 hover:bg-white/10 hover:text-error"><Unlink className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
        )}
        {!!items?.length && (
          <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/[0.06] py-2.5', inline ? 'px-5 sm:px-8' : 'px-5')}>
            <label className="flex h-8 min-w-[180px] items-center gap-2 rounded-lg bg-input px-2.5 ring-1 ring-white/[0.08] focus-within:ring-white/25">
              <Search className="h-3.5 w-3.5 text-text-dim" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tags" aria-label="Search the library" className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none" />
            </label>
          {ai && !!items?.length && (
            <button type="button" disabled={!!busy} onClick={() => void retag(items.filter((x) => x.tagged !== 'ai').map((x) => x.id))}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50">
              <Bot className="h-3.5 w-3.5" /> Tag untagged with AI
            </button>
          )}
            <Chips<Kind> label="Type" value={kind} onChange={setKind} options={[['all', 'All'], ['image', 'Photos'], ['video', 'Videos'], ['sfx', 'Sounds'], ['music', 'Music']]} />
            <Chips<Shape> label="Shape" value={shape} onChange={setShape} options={[['any', 'Any shape'], ['vertical', 'Vertical'], ['horizontal', 'Horizontal'], ['square', 'Square']]} />
            {ai && <Chips<"all" | "ai" | "untagged"> label="Tags" value={tagState} onChange={setTagState} options={[['all', 'Any tags'], ['ai', 'AI tagged'], ['untagged', 'Name only']]} />}
            <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Where from" className="rounded-lg bg-black/25 px-2 py-1 text-[11px] text-text ring-1 ring-white/10">
              <option value="all">From anywhere</option>
              <option value="upload">Added files</option>
              {folders.map((f) => <option key={f.id} value={f.id}>Folder: {f.name}</option>)}
              {items.some((x) => x.source === 'drive') && <option value="drive">Google Drive</option>}
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort" className="rounded-lg bg-black/25 px-2 py-1 text-[11px] text-text ring-1 ring-white/10">
              <option value="new">{q.trim() ? 'Best match' : 'Newest first'}</option><option value="old">Oldest first</option><option value="name">Name</option>
              <option value="long">Longest videos</option><option value="short">Shortest videos</option>
            </select>
            <span className="ml-auto text-[11px] text-text-dim">{shown.length} of {items.length}</span>
            {filtersOn && <button type="button" onClick={() => { setKind('all'); setShape('any'); setFrom('all'); setTagState('all'); }} className="text-[11px] text-text-muted underline underline-offset-2 hover:text-text">Clear</button>}
          </div>
        )}
        {(busy || note) && (
          <p role="status" className={cn('flex items-center gap-2 py-2 text-xs', inline ? 'px-5 sm:px-8' : 'px-5', note?.error ? 'text-error' : 'text-text-muted')}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{busy && busy !== 'add' && busy !== 'tag' ? busy : note?.text}
          </p>
        )}
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          <div className={cn('min-h-0 flex-1 overflow-y-auto', inline ? 'p-5 sm:px-8 sm:py-6' : 'p-4', drag && !!items?.length && 'bg-accent/5 outline-2 -outline-offset-8 outline-dashed outline-accent/60')}>
            {items === null ? <p className="text-sm text-text-dim">Loading…</p> : !items.length ? (
              <button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy}
                className={cn('flex h-full min-h-[280px] w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 text-center transition-colors',
                  drag ? 'border-accent bg-accent/[0.04]' : 'border-white/[0.12] hover:border-white/25 hover:bg-white/[0.02]')}>
                <ImageIcon className={cn('h-7 w-7', drag ? 'text-accent' : 'text-text-dim')} strokeWidth={1.6} />
                <span className="text-[15px] font-semibold text-text">{drag ? 'Drop to add them' : 'Drop photos, videos, sounds or music here'}</span>
                <span className="max-w-[46ch] text-[13px] leading-5 text-text-muted">Or click to choose files. People, places, products, your own footage: with a free AI model connected, each one is described and tagged for you.</span>
              </button>
            ) : (
              <>
              {kind === 'music' && <div className="mb-6 border-b border-white/[0.06] pb-6"><PlaylistsManager /></div>}
              {kind === 'sfx' && <div className="mb-6 border-b border-white/[0.06] pb-6"><SfxPacksManager /></div>}
              <div className="columns-[140px] gap-2.5">
                {!shown.length && <p className="text-sm text-text-dim">Nothing matches these filters.</p>}
                {shown.map((it) => (
                  <button key={it.id} type="button" onClick={() => setSelected(it.id)} aria-pressed={selected === it.id}
                    draggable={it.kind !== 'audio' || it.role === 'sfx'} onDragStart={(e) => { e.dataTransfer.setData(LIB_DRAG, it.id); e.dataTransfer.effectAllowed = 'copy'; }}
                    className={cn('mb-2.5 block w-full break-inside-avoid overflow-hidden rounded-xl text-left ring-1 transition', selected === it.id ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/25')}>
                    <Thumb item={it} natural className="w-full rounded-none" />
                    <span className="block truncate px-2 pt-1.5 text-xs font-medium text-text">{it.name}</span>
                    <span className="block truncate px-2 pb-2 text-[11px] text-text-dim">{it.tagged === 'ai' ? 'AI · ' : ''}{it.tags.slice(0, 4).join(', ') || 'no tags'}</span>
                  </button>
                ))}
              </div>
              </>
            )}
          </div>
          {sel && <ItemPanel key={sel.id} item={sel} ai={ai} onRetag={() => void retag([sel.id])} onClose={() => setSelected(null)}
            onAdd={canAdd && (sel.kind !== 'audio' || sel.role === 'sfx') ? async () => {
              try { setNote({ text: await getLibraryAdder()!(sel) }); } catch (e) { setNote({ text: (e as Error).message, error: true }); }
            } : undefined}
            onDelete={async () => {
            const inUse = (await fileIdsInUse()).has(sel.fileId);
            if (inUse && !window.confirm(`“${sel.name}” is used in this project (as B-roll or music). Remove it anyway? Those clips will lose it.`)) return;
            if (!window.confirm(sel.link ? `Remove “${sel.name}” from your library? The file stays in “${sel.link.folder}” (updating the folder brings it back). Clips already using it will lose it.` : `Delete “${sel.name}” from your library? Clips already using it will lose it.`)) return;
            await removeFromLibrary([sel.id]); setSelected(null);
          }} />}
        </div>
      </div>
  );
  const drive = (
      <DriveBrowser open={driveOpen} mode="library" existing={driveIds} onClose={() => setDriveOpen(false)}
        onImport={async (file, from) => { await addToLibrary([file], { source: 'drive', origin: `drive:${from.id}`, tagsFor: () => tagsFromPath([...(from.folders ?? []), from.name].join('/')) }); }} />
  );
  if (inline) return <>{body}{drive}</>;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {body}
      {drive}
    </div>,
    document.body,
  );
}

/** The photo at full size, or the video with controls, in its own shape. */
function Viewer({ item }: { item: LibraryItem }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<'permission' | 'missing' | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let u: string | null = null, live = true;
    setErr(null);
    opfsGetBlobUrl(item.fileId).then((x) => { u = x; if (live) setUrl(x); else URL.revokeObjectURL(x); })
      .catch((e) => { if (live) setErr(e instanceof LinkedFileError ? e.reason : 'missing'); });
    return () => { live = false; if (u) URL.revokeObjectURL(u); setUrl(null); };
  }, [item.fileId, tick]);
  const ratio = item.width && item.height ? item.width / item.height : 16 / 9;
  const box = { aspectRatio: String(ratio), maxHeight: '46vh' } as const;
  if (err) return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg bg-black/40 p-3 text-center text-xs text-text-muted" style={box}>
      {err === 'permission' ? <>The browser needs your OK to read this folder again.
        <button type="button" onClick={() => void folderPermission(item.link?.folderId ?? '', true).then(() => setTick((t) => t + 1))} className="rounded-lg bg-white px-2.5 py-1 font-semibold text-black">Allow</button></>
        : 'The file was moved or deleted.'}
    </div>
  );
  if (!url) return <Thumb item={item} natural className="mx-auto w-full" />;
  if (item.kind === 'audio') return <div className="space-y-2"><Thumb item={item} natural className="w-full" /><audio key={url} src={url} controls autoPlay className="w-full" aria-label={`Play ${item.name}`} /></div>;
  return item.kind === 'video'
    ? <video key={url} src={url} poster={item.thumb} controls autoPlay playsInline className="mx-auto block w-auto max-w-full rounded-lg bg-black" style={box} aria-label={`Play ${item.name}`} />
    : <img src={url} alt={item.description ?? item.name} className="mx-auto block w-auto max-w-full rounded-lg bg-black/40 object-contain" style={box} />;
}

function ItemPanel({ item, ai, onRetag, onDelete, onClose, onAdd }: { item: LibraryItem; ai: boolean; onRetag: () => void; onDelete: () => void; onClose: () => void; onAdd?: () => void }) {
  const [tags, setTags] = useState(item.tags.join(', '));
  const [saved, setSaved] = useState(false);
  return (
    <aside className="w-80 shrink-0 space-y-3 overflow-y-auto border-l border-white/[0.07] p-4 max-md:max-h-[55%] max-md:w-full max-md:border-l-0 max-md:border-t">
      <div className="flex items-center justify-between gap-2">
        {onAdd ? <button type="button" onClick={onAdd} className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-black">
          <Plus className="h-3.5 w-3.5" /> {item.kind === 'audio' ? 'Add sound at playhead' : 'Add to timeline at playhead'}</button>
          : <span className="text-[11px] text-text-dim">{item.kind === 'audio' && item.role === 'music' ? 'Put it in a playlist; a brand kit plays a playlist.' : 'Open a clip in Edit to add this to its timeline.'}</span>}
        <button type="button" onClick={onClose} aria-label="Close preview" title="Close preview" className="rounded-lg p-1.5 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
      </div>
      <Viewer item={item} />
      <div>
        <p className="break-words text-sm font-medium text-text">{item.name}</p>
        <p className="text-xs text-text-dim">{item.kind === 'audio' ? `${item.role === 'music' ? 'Music' : 'Sound effect'} · ${fmtDur(item.duration ?? 0)}` : item.kind === 'video' ? `Video · ${fmtDur(item.duration ?? 0)}` : 'Photo'} · {fmtSize(item.size)}{item.width ? ` · ${item.width}×${item.height}` : ''}</p>
        {item.link && <p className="mt-1 break-all text-[11px] text-text-dim">In your folder “{item.link.folder}/{item.link.path}” (not copied)</p>}
        {item.origin && <p className="mt-1 break-all text-[11px] text-text-dim">From {item.origin.startsWith('drive:') ? 'Google Drive' : item.origin}</p>}
      </div>
      {item.description && <p className="text-xs leading-5 text-text-muted">{item.description}</p>}
      {item.kind === 'audio' && (
        <div role="radiogroup" aria-label="Use as" className="flex gap-1.5 text-xs">
          {(['sfx', 'music'] as const).map((r) => (
            <button key={r} type="button" role="radio" aria-checked={item.role === r} onClick={() => void updateItem(item.id, { role: r }).then(() => window.dispatchEvent(new Event('openclip:sfx-changed')))}
              className={cn('rounded-full px-2.5 py-1 ring-1', item.role === r ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text')}>{r === 'sfx' ? 'Sound effect' : 'Music'}</button>
          ))}
        </div>
      )}
      {item.kind === 'audio' && item.role === 'music' && <PlaylistMembership item={item} />}
      <label className="block text-xs text-text-muted">
        <span className="flex items-center gap-1"><Tag className="h-3 w-3" /> Tags (comma separated)</span>
        <textarea value={tags} onChange={(e) => { setTags(e.target.value); setSaved(false); }} rows={4}
          className="mt-1 w-full resize-y rounded-lg bg-black/25 px-2.5 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={async () => { await updateItem(item.id, { tags: tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean), tagged: 'manual' }); setSaved(true); }}
          className="flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black">{saved ? <><Check className="h-3.5 w-3.5" /> Saved</> : 'Save tags'}</button>
        {ai && <button type="button" onClick={onRetag} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-text ring-1 ring-white/15 hover:bg-white/5"><Bot className="h-3.5 w-3.5" /> Tag with AI</button>}
        <button type="button" onClick={onDelete} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs text-error ring-1 ring-white/10 hover:bg-error/10"><Trash2 className="h-3.5 w-3.5" /> {item.link ? 'Remove' : 'Delete'}</button>
      </div>
    </aside>
  );
}
