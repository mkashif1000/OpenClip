import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, ExternalLink, Loader2, Search, X } from 'lucide-react';
import { googleImagesUrl } from '@/services/imageSearch';
import { HELPER_SEEN_KEY, downloadHelper, googleFrameUrl, helperFile, helperInstalled } from '@/services/helperExtension';
import { cn } from '@/lib/cn';

export interface BrollSlot { at: number; query: string; length?: number }

const fmt = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/**
 * Google Images inside the app (through the OpenClip helper extension), to
 * fill B-roll moments with pictures.
 *
 *  - Each suggested keyword belongs to its own moment: search it, click "Add
 *    to clip" on a picture, and it goes in at that keyword's time.
 *  - Anything you type yourself goes in at the playhead.
 *  - The window stays open, so you can fill several moments in a row.
 *  - Paste (Ctrl+V) or drop a picture also works, for the current target.
 */
export function SlotSearch({ slot, cues, cursorAt, clipStart, onAdd, onClose, filledAt }: {
  /** Where the picker opened: a suggested moment, or the playhead. */
  slot: BrollSlot;
  /** The AI's suggested moments for this clip. */
  cues: BrollSlot[];
  /** The playhead, for searches you type yourself. */
  cursorAt: number;
  clipStart: number;
  onAdd: (file: File, meta: { origin?: string; keep: boolean }, target: BrollSlot) => Promise<void>;
  onClose: () => void;
  /** Does a moment already have B-roll? (for the ✓ on its keyword) */
  filledAt?: (at: number) => boolean;
}) {
  const [target, setTarget] = useState<BrollSlot>(slot);
  const [q, setQ] = useState(slot.query);
  const [googleQ, setGoogleQ] = useState(slot.query);
  const [helper, setHelper] = useState<'checking' | 'ok' | 'missing'>('checking');
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [keep, setKeep] = useState(true);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [dragOver, setDragOver] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const targetRef = useRef(target);
  targetRef.current = target;
  const keepRef = useRef(keep);
  keepRef.current = keep;

  const fill = async (file: File, origin: string) => {
    const t = targetRef.current;
    setAdding(true); setNote(null);
    try {
      await onAdd(file, { origin, keep: keepRef.current }, t);
      setDone((d) => new Set(d).add(Math.round(t.at * 10)));
      setNote({ text: `Added at ${fmt(t.at - clipStart)}${t.query ? ` (“${t.query}”)` : ''}. Pick another keyword, or close when you’re done.` });
    } catch (e) { setNote({ text: (e as Error).message || 'Couldn’t add that picture.', error: true }); }
    finally { setAdding(false); }
  };

  // Messages from the helper inside the Google frame.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const d = e.data as { source?: string; type?: string; mime?: string; b64?: string; title?: string; url?: string; error?: string };
      if (d?.source !== 'openclip-helper') return;
      if (d.type === 'ready') { setHelper('ok'); try { localStorage.setItem(HELPER_SEEN_KEY, '1'); } catch { /* ignore */ } }
      if (d.type === 'adding') setAdding(true);
      if (d.type === 'failed') { setAdding(false); setNote({ text: d.error || 'That site doesn’t allow downloading this picture. Try another one.', error: true }); }
      if (d.type === 'image' && d.mime?.startsWith('image/') && d.b64) void fill(helperFile({ mime: d.mime, b64: d.b64, title: d.title }, targetRef.current.query || 'picture'), d.url ? `Google Images · ${d.url}` : 'Google Images');
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!helperInstalled()) { setHelper('missing'); return; }
    setHelper('checking');
    const t = window.setTimeout(() => setHelper((h) => (h === 'ok' ? h : 'missing')), 12000);
    return () => clearTimeout(t);
  }, [googleQ]);

  // Paste anywhere while this window is open; Escape closes.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (!f) return;
      e.preventDefault();
      void fill(new File([f], `${targetRef.current.query || 'picture'}.${f.type.split('/')[1] || 'png'}`, { type: f.type }), 'Pasted');
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('paste', onPaste); window.removeEventListener('keydown', esc); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pickCue = (c: BrollSlot) => { setTarget(c); setQ(c.query); setGoogleQ(c.query); setNote(null); };
  const searchTyped = () => {
    const t = q.trim();
    if (!t) return;
    const cue = cues.find((c) => c.query.toLowerCase() === t.toLowerCase());
    // A suggested keyword keeps its own moment; anything else goes at the playhead.
    setTarget(cue ?? { at: cursorAt, query: t, length: 3 });
    setGoogleQ(t); setNote(null);
  };
  const nav = (dir: 'back' | 'forward') => frameRef.current?.contentWindow?.postMessage({ source: 'openclip-app', type: dir }, '*');
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (f) void fill(f, 'Dropped');
  };
  const isDone = (at: number) => done.has(Math.round(at * 10)) || !!filledAt?.(at);
  const isCustom = !cues.some((c) => Math.abs(c.at - target.at) < 0.05 && c.query === target.query);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-2 backdrop-blur-sm"
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={(e) => { if (e.target === e.currentTarget) setDragOver(false); }} onDrop={onDrop}>
      <div role="dialog" aria-modal="true" aria-label="Picture for this moment"
        className={cn('flex h-[96dvh] w-full max-w-[min(97vw,1600px)] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10', dragOver && 'ring-2 ring-accent')}>
        <header className="space-y-2.5 border-b border-white/[0.07] px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex shrink-0 gap-1">
              <button type="button" onClick={() => nav('back')} disabled={helper !== 'ok'} aria-label="Back" title="Back" className="rounded-lg p-2 text-text-muted ring-1 ring-white/10 hover:text-text disabled:opacity-30"><ArrowLeft className="h-4 w-4" /></button>
              <button type="button" onClick={() => nav('forward')} disabled={helper !== 'ok'} aria-label="Forward" title="Forward" className="rounded-lg p-2 text-text-muted ring-1 ring-white/10 hover:text-text disabled:opacity-30"><ArrowRight className="h-4 w-4" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); searchTyped(); }} className="flex min-w-0 flex-1 gap-2">
              <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-black/25 px-2.5 ring-1 ring-white/10 focus-within:ring-accent">
                <Search className="h-3.5 w-3.5 text-text-dim" aria-hidden="true" />
                <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search Google Images" placeholder="Search Google Images"
                  className="h-9 min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none" />
              </label>
              <button type="submit" disabled={!q.trim()} className="h-9 shrink-0 rounded-lg bg-white/10 px-3 text-xs font-medium text-text hover:bg-white/15 disabled:opacity-40">Search</button>
            </form>
            <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Suggested moments">
            {cues.map((c) => {
              const active = !isCustom && Math.abs(c.at - target.at) < 0.05 && c.query === target.query;
              return (
                <button key={`${c.at}-${c.query}`} type="button" onClick={() => pickCue(c)} aria-pressed={active}
                  className={cn('flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1', active ? 'bg-white text-black ring-white' : 'bg-black/30 text-text-muted ring-white/10 hover:text-text')}>
                  {isDone(c.at) && <Check className={cn('h-3 w-3', active ? 'text-black' : 'text-success')} />}
                  <span className={cn('font-mono', active ? 'text-black/60' : 'text-text-dim')}>{fmt(c.at - clipStart)}</span> {c.query}
                </button>
              );
            })}
            <span className="ml-auto text-xs text-text-dim" role="status">
              {adding ? <span className="flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Adding…</span>
                : note ? <span className={note.error ? 'text-error' : 'text-success'}>{note.text}</span>
                : <>Adds at <strong className="text-text">{fmt(target.at - clipStart)}</strong>{isCustom ? ' (the playhead)' : ` for “${target.query}”`}</>}
            </span>
          </div>
        </header>

        <div className="relative min-h-0 flex-1 bg-white">
          {helper !== 'missing' && (
            <iframe ref={frameRef} key={googleQ} title="Google Images" src={googleFrameUrl(googleQ)} referrerPolicy="no-referrer"
              className={cn('h-full w-full border-0', helper !== 'ok' && 'invisible')} />
          )}
          {helper === 'checking' && <p className="absolute inset-0 flex items-center justify-center gap-2 bg-panel text-sm text-text-dim"><Loader2 className="h-4 w-4 animate-spin" /> Opening Google Images…</p>}
          {helper === 'missing' && (
            <div className="absolute inset-0 overflow-y-auto bg-panel p-5">
              <div className="mx-auto max-w-lg space-y-3 text-sm text-text">
                <p className="font-semibold">{helperInstalled() ? 'Google Images didn’t open' : 'Show Google Images right here (one-time setup, free)'}</p>
                <p className="text-xs leading-5 text-text-muted">Google doesn’t allow other websites to show it inside them. The free OpenClip helper extension allows it only inside OpenClip, and adds an “Add to clip” button to every picture.</p>
                <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-5 text-text-muted">
                  <li><button type="button" onClick={() => void downloadHelper()} className="font-semibold text-text underline underline-offset-2">Download the helper</button> and unzip it (Windows: right-click → Extract All). You get a folder called <strong className="text-text">openclip-helper</strong> with <strong className="text-text">manifest.json</strong> inside.</li>
                  <li><strong className="text-text">Chrome / Edge:</strong> open <code className="rounded bg-white/10 px-1">chrome://extensions</code> (or <code className="rounded bg-white/10 px-1">edge://extensions</code>), turn on <strong className="text-text">Developer mode</strong>, click <strong className="text-text">Load unpacked</strong> and pick that folder.</li>
                  <li><strong className="text-text">Firefox:</strong> open <code className="rounded bg-white/10 px-1">about:debugging#/runtime/this-firefox</code>, click <strong className="text-text">Load Temporary Add-on</strong> and pick <strong className="text-text">manifest.json</strong>. A page opens: click <strong className="text-text">Allow OpenClip helper</strong>. Firefox removes temporary add-ons when it restarts.</li>
                  <li><button type="button" onClick={() => location.reload()} className="font-semibold text-text underline underline-offset-2">Reload OpenClip</button> once it’s installed, then open this window again.</li>
                </ol>
                <div className="rounded-xl bg-white/[.04] p-3 text-xs leading-5 text-text-muted ring-1 ring-white/10">
                  Not now? <a href={googleImagesUrl(q)} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-text underline underline-offset-2">Open Google Images in a new tab <ExternalLink className="h-3 w-3" /></a>, then right-click a picture → Copy image, come back and press Ctrl+V here.
                </div>
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-3 border-t border-white/[0.07] px-4 py-2 text-[11px] text-text-dim">
          <label className="flex items-center gap-2 text-xs text-text-muted">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="accent-[var(--color-accent)]" />
            Also keep it in my library
          </label>
          <span className="ml-auto">Hover a picture and click <strong className="text-text-muted">Add to clip</strong> (open it first for the full-size version). Pictures from Google may be copyrighted: check before posting.</span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
