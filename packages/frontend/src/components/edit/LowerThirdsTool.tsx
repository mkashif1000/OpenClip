import { useEffect, useRef } from 'react';
import { MapPin, UserRound } from 'lucide-react';
import { cn } from '@/lib/cn';
import { drawLowerThird, LOWER_THIRD_PRESETS, type LowerThirdItem, type LowerThirdPreset } from '@viral-clipper/shared/rendering/lowerThirds';
import type { ClipData, ClipEdits } from '@/types';

const SWATCHES = ['#FFD43B', '#FF4D4D', '#3B82F6', '#22C55E', '#A855F7', '#FFFFFF'];

/** A small still of a preset, drawn by the same code as the video. */
function PresetThumb({ preset, color, kind }: { preset: LowerThirdPreset; color: string; kind: 'name' | 'place' | 'both' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const g = ctx.createLinearGradient(0, 0, c.width, c.height);
    g.addColorStop(0, '#3a4250'); g.addColorStop(1, '#1d2129');
    ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
    // Drawn on a full 1080×1920 frame (true proportions), showing the band around the card.
    // Zoomed into the card's area (x 50–610 of 1080) so the preview is readable.
    const k = c.width / 560;
    ctx.save();
    ctx.scale(k, k);
    ctx.translate(-50, 0);
    drawLowerThird(ctx, { id: 'p', preset, color, start: 0, end: 10, y: ((c.height / k / 2) / 1920) * 100,
      name: kind === 'place' ? 'Lisbon' : 'Alex Rivera', sub: kind === 'place' ? 'Portugal' : 'Founder, Acme' }, 5, 1080, 1920);
    ctx.restore();
  }, [preset, color, kind]);
  return <canvas ref={ref} width={280} height={150} className="block w-full rounded-md" aria-hidden="true" />;
}

/** Name tags and location cards, on screen for a few seconds (stored in source time). */
export function LowerThirdsTool({ clip, getPlayhead, updateEdits }: {
  clip: ClipData; getPlayhead: () => number; updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>;
}) {
  const items = clip.edits?.lowerThirds ?? [];
  const save = (next: LowerThirdItem[]) => void updateEdits({ lowerThirds: next.length ? next : undefined });
  const rel = (t: number) => Math.max(0, t - clip.start_time);
  const add = (kind: 'name' | 'place') => {
    const start = Math.min(Math.max(getPlayhead(), clip.start_time), clip.end_time - 0.5);
    save([...items, {
      id: Math.random().toString(36).slice(2, 9),
      name: kind === 'place' ? 'Place' : 'Name',
      sub: kind === 'place' ? 'City, country' : 'What they do',
      start, end: Math.min(start + 4, clip.end_time),
      preset: kind === 'place' ? 'pin' : 'bar', color: '#FFD43B',
    }]);
  };
  const field = 'h-9 w-full rounded-lg border border-white/10 bg-white/5 px-2.5 text-sm text-text focus:border-accent focus:outline-none';
  return (
    <div className="mt-5 space-y-3 border-t border-white/8 pt-5" data-testid="lower-thirds">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-text-dim">Name tags & places</p>
        <div className="flex gap-1.5">
          <button type="button" onClick={() => add('name')} className="flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-black"><UserRound className="h-3.5 w-3.5" /> Name tag</button>
          <button type="button" onClick={() => add('place')} className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/15"><MapPin className="h-3.5 w-3.5" /> Place</button>
        </div>
      </div>
      {!items.length && <p className="text-xs text-text-dim">A lower third shows who’s talking or where you are, sliding in near the bottom for a few seconds. It starts at the playhead.</p>}
      {items.map((o) => {
        const patch = (p: Partial<LowerThirdItem>) => save(items.map((x) => (x.id === o.id ? { ...x, ...p } : x)));
        const kind = LOWER_THIRD_PRESETS.find((p) => p.id === o.preset)?.kind ?? 'name';
        return (
          <div key={o.id} className="space-y-2 rounded-lg bg-white/[0.035] p-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              <input aria-label="Main line" value={o.name} onChange={(e) => patch({ name: e.target.value })} placeholder={kind === 'place' ? 'Place' : 'Name'} className={field} />
              <input aria-label="Second line" value={o.sub ?? ''} onChange={(e) => patch({ sub: e.target.value || undefined })} placeholder="Second line (optional)" className={field} />
            </div>
            <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-1.5 text-xs text-text-muted">
              <label className="flex items-center gap-1">From
                <input aria-label="Start (seconds into clip)" type="number" step={0.1} min={0} value={rel(o.start).toFixed(1)}
                  onChange={(e) => { const v = clip.start_time + Number(e.target.value); if (Number.isFinite(v)) patch({ start: Math.min(v, o.end - 0.5) }); }}
                  className="w-full min-w-0 rounded border border-white/10 bg-white/5 px-1.5 py-1 text-text" /></label>
              <label className="flex items-center gap-1">to
                <input aria-label="End (seconds into clip)" type="number" step={0.1} min={0} value={rel(o.end).toFixed(1)}
                  onChange={(e) => { const v = clip.start_time + Number(e.target.value); if (Number.isFinite(v)) patch({ end: Math.max(v, o.start + 0.5) }); }}
                  className="w-full min-w-0 rounded border border-white/10 bg-white/5 px-1.5 py-1 text-text" /></label>
              <button type="button" aria-label="Remove" onClick={() => save(items.filter((x) => x.id !== o.id))} className="px-1.5 text-text-dim hover:text-error">×</button>
            </div>
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Style">
              {LOWER_THIRD_PRESETS.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={o.preset === p.id} aria-label={p.label} title={p.label} onClick={() => patch({ preset: p.id })}
                  className={cn('overflow-hidden rounded-md ring-1', o.preset === p.id ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/30')}>
                  <PresetThumb preset={p.id} color={o.color ?? '#FFD43B'} kind={p.kind} />
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SWATCHES.map((c) => (
                <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={(o.color ?? '#FFD43B') === c} onClick={() => patch({ color: c })}
                  className={cn('h-5 w-5 rounded-full ring-1', (o.color ?? '#FFD43B') === c ? 'ring-2 ring-white' : 'ring-white/20')} style={{ background: c }} />
              ))}
              <input type="color" aria-label="Custom colour" value={o.color ?? '#FFD43B'} onChange={(e) => patch({ color: e.target.value })} className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent p-0" />
              <span className="mx-1 h-4 w-px bg-white/10" />
              {(['left', 'center'] as const).map((a) => (
                <button key={a} type="button" aria-pressed={(o.align ?? 'left') === a} onClick={() => patch({ align: a })}
                  className={cn('rounded-md px-2 py-0.5 text-[11px]', (o.align ?? 'left') === a ? 'bg-white/15 text-text' : 'text-text-muted hover:text-text')}>{a === 'left' ? 'Left' : 'Centre'}</button>
              ))}
              {([['High', 60], ['Low', 72], ['Bottom', 82]] as const).map(([l, y]) => (
                <button key={l} type="button" aria-pressed={(o.y ?? 72) === y} onClick={() => patch({ y })}
                  className={cn('rounded-md px-2 py-0.5 text-[11px]', (o.y ?? 72) === y ? 'bg-white/15 text-text' : 'text-text-muted hover:text-text')}>{l}</button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
