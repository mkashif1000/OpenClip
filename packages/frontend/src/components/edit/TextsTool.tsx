/**
 * Texts on this clip: as many as you like, each with its words, a look, when
 * it shows (from–to, with its length), where it sits and how big it is.
 * The old "opening hook" is just a text that starts at 0. Everything here can
 * also be dragged and resized on the preview.
 */

import { useState } from 'react';
import { ChevronDown, Plus, Trash2, Clock } from 'lucide-react';
import type { ClipData, ClipEdits } from '@/types';
import type { TextLook, TextOverlayItem } from '@viral-clipper/shared/rendering/cards';
import { HOOK_STYLES } from '@viral-clipper/shared/rendering/hookStyles';
import { FontControl } from '@/components/styles/EditorControls';
import { clipTexts, textsPatch } from '@/lib/clipExtras';
import { cn } from '@/lib/cn';

const LOOKS: Array<{ id: TextLook; label: string }> = [
  { id: 'bold', label: 'Bold' },
  { id: 'pill', label: 'Label' },
  { id: 'subtle', label: 'Light' },
  ...HOOK_STYLES.map((h) => ({ id: h.id as TextLook, label: h.label })),
];
const COLORS = ['#FFFFFF', '#FFD43B', '#4ADE80', '#38BDF8', '#F472B6', '#F87171'];

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A tiny picture of each look (so it's picked by sight, not by name). */
function LookSwatch({ id }: { id: TextLook }) {
  const base = 'flex h-full w-full items-center justify-center text-[9px] font-black uppercase leading-none';
  switch (id) {
    case 'pill': return <span className={base}><span className="rounded bg-accent px-1 py-0.5 text-black">Text</span></span>;
    case 'subtle': return <span className={cn(base, 'font-semibold normal-case text-white/90')}>Text</span>;
    case 'highlight': return <span className={base}><span className="bg-accent px-0.5 text-black">Text</span></span>;
    case 'big': return <span className={cn(base, 'bg-black/60 text-[11px] text-white')}>TEXT</span>;
    case 'bubble': return <span className={base}><span className="rounded-full bg-white px-1.5 py-0.5 text-black">Text</span></span>;
    case 'stamp': return <span className={base}><span className="-rotate-6 border border-red-400 px-1 text-red-400">Text</span></span>;
    case 'typewriter': return <span className={cn(base, 'font-mono normal-case text-white')}>Text_</span>;
    case 'kicker': return <span className={cn(base, 'flex-col gap-0.5 text-white')}><span className="text-[6px] text-accent">Watch</span>Text</span>;
    default: return <span className={cn(base, 'text-white')}>Text</span>;
  }
}

export function TextsTool({ clip, getPlayhead, updateEdits }: { clip: ClipData; getPlayhead: () => number; updateEdits: (p: Partial<ClipEdits>) => Promise<void> }) {
  const items = clipTexts(clip);
  const [openId, setOpenId] = useState<string | null>(items[items.length - 1]?.id ?? null);
  const save = (next: TextOverlayItem[]) => void updateEdits(textsPatch(next));
  const len = clip.end_time - clip.start_time;
  const rel = (t: number) => Math.max(0, t - clip.start_time);

  const add = () => {
    const at = Math.min(Math.max(getPlayhead(), clip.start_time), clip.end_time - 1);
    const id = Math.random().toString(36).slice(2, 9);
    save([...items, { id, text: 'Your text', start: at, end: Math.min(at + 3, clip.end_time), y: 30, look: 'bold' }]);
    setOpenId(id);
  };

  return (
    <div className="space-y-2">
      <button type="button" onClick={add}
        className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-accent text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
        <Plus className="h-4 w-4" /> Add text
      </button>
      {!items.length && <p className="px-1 text-xs text-text-dim">No texts yet. Add one, then drag it on the preview to place it.</p>}
      {items.map((o, i) => {
        const open = openId === o.id;
        const patch = (p: Partial<TextOverlayItem>) => save(items.map((x) => (x.id === o.id ? { ...x, ...p } : x)));
        const from = r1(rel(o.start)), to = r1(rel(o.end));
        const setFrom = (v: number) => { const s = clip.start_time + Math.max(0, Math.min(v, len - 0.3)); patch({ start: s, end: Math.max(o.end, s + 0.3) }); };
        const setTo = (v: number) => { const e = clip.start_time + Math.max(0.3, Math.min(v, len)); patch({ end: e, start: Math.min(o.start, e - 0.3) }); };
        const num = 'h-9 w-[4.5rem] rounded-lg border border-border-light bg-input px-2 text-center text-sm tabular-nums text-text focus:border-accent focus:outline-none';
        return (
          <div key={o.id} className={cn('rounded-xl ring-1', open ? 'bg-white/[.02] ring-white/15' : 'ring-white/[.07]')}>
            <button type="button" onClick={() => setOpenId(open ? null : o.id)} aria-expanded={open}
              className="flex min-h-11 w-full items-center gap-2 px-3 text-left">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-text">{o.text || `Text ${i + 1}`}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-text-dim">{from}s – {to}s</span>
              <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-dim transition-transform', open && 'rotate-180')} />
            </button>
            {open && (
              <div className="space-y-3 px-3 pb-3">
                <textarea value={o.text} rows={2} aria-label="Text" onChange={(e) => patch({ text: e.target.value })}
                  className="w-full resize-none rounded-lg border border-border-light bg-input px-2.5 py-2 text-sm text-text outline-none focus:border-accent" />
                {o.look === 'kicker' && (
                  <input value={o.kicker ?? ''} placeholder="Small line above (e.g. WATCH THIS)" aria-label="Small line above" onChange={(e) => patch({ kicker: e.target.value || undefined })}
                    className="h-9 w-full rounded-lg border border-border-light bg-input px-2.5 text-sm text-text outline-none focus:border-accent" />
                )}

                <div>
                  <p className="mb-1.5 text-xs text-text-muted">Look</p>
                  <div role="radiogroup" aria-label="Look" className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5">
                    {LOOKS.map((l) => (
                      <button key={l.id} type="button" role="radio" aria-checked={o.look === l.id} onClick={() => patch({ look: l.id })} title={l.label}
                        className={cn('overflow-hidden rounded-lg text-left ring-1', o.look === l.id ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/25')}>
                        <span className="block h-9 bg-[#2a2f3a]"><LookSwatch id={l.id} /></span>
                        <span className="block truncate px-1.5 py-1 text-[10px] text-text-muted">{l.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs text-text-muted"><Clock className="h-3.5 w-3.5" /> Time on screen <span className="ml-auto tabular-nums text-text-dim">{r1(to - from)} s</span></p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                    From <input type="number" step={0.1} min={0} max={r1(len)} value={from} aria-label="Shows from (seconds)" onChange={(e) => setFrom(Number(e.target.value) || 0)} className={num} />
                    to <input type="number" step={0.1} min={0} max={r1(len)} value={to} aria-label="Shows until (seconds)" onChange={(e) => setTo(Number(e.target.value) || 0)} className={num} /> s
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                    Duration
                    <input
                      type="number"
                      step={0.1}
                      min={0.3}
                      max={r1(Math.max(0.3, len - from))}
                      value={r1(Math.max(0.3, to - from))}
                      aria-label="Duration on screen (seconds)"
                      onChange={(e) => {
                        const d = Math.max(0.3, Number(e.target.value) || 0.3);
                        setTo(Math.min(len, from + d));
                      }}
                      className={num}
                    /> s
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[
                      ['Start here', () => { const p = rel(getPlayhead()); setFrom(p); }],
                      ['End here', () => { const p = rel(getPlayhead()); setTo(p); }],
                      ['First 3 s', () => patch({ start: clip.start_time, end: Math.min(clip.end_time, clip.start_time + 3) })],
                      ['Whole clip', () => patch({ start: clip.start_time, end: clip.end_time })],
                    ].map(([l, fn]) => (
                      <button key={l as string} type="button" onClick={fn as () => void} className="min-h-8 rounded-full px-3 text-xs text-text-muted ring-1 ring-white/15 hover:text-text">{l as string}</button>
                    ))}
                  </div>
                </div>

                <FontControl label="Font" value={o.font ?? 'Inter'} onChange={(v) => patch({ font: v })} />

                <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-2 text-xs text-text-muted">
                  <span>Left–right</span>
                  <input type="range" min={5} max={95} value={o.x ?? 50} onChange={(e) => patch({ x: Number(e.target.value) })} aria-label="Left to right" className="accent-[var(--color-accent)]" />
                  <span className="w-9 text-right tabular-nums">{Math.round(o.x ?? 50)}%</span>
                  <span>Top–bottom</span>
                  <input type="range" min={5} max={95} value={o.y} onChange={(e) => patch({ y: Number(e.target.value) })} aria-label="Top to bottom" className="accent-[var(--color-accent)]" />
                  <span className="w-9 text-right tabular-nums">{Math.round(o.y)}%</span>
                  <span>Size</span>
                  <input type="range" min={40} max={250} value={Math.round((o.scale ?? 1) * 100)} onChange={(e) => patch({ scale: Number(e.target.value) / 100 })} aria-label="Size" className="accent-[var(--color-accent)]" />
                  <span className="w-9 text-right tabular-nums">{Math.round((o.scale ?? 1) * 100)}%</span>
                </div>

                <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Colour">
                  <span className="mr-1 text-xs text-text-muted">Colour</span>
                  {COLORS.map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={(o.color ?? '') === c} aria-label={c} onClick={() => patch({ color: c })}
                      className={cn('h-7 w-7 rounded-full ring-2', (o.color ?? '') === c ? 'ring-accent' : 'ring-white/10')} style={{ background: c }} />
                  ))}
                  <input type="color" value={o.color ?? '#FFFFFF'} onChange={(e) => patch({ color: e.target.value })} aria-label="Any colour" className="h-7 w-8 bg-transparent" />
                </div>

                <button type="button" onClick={() => save(items.filter((x) => x.id !== o.id))}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-text-muted ring-1 ring-white/12 hover:text-error">
                  <Trash2 className="h-3.5 w-3.5" /> Remove this text
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
