import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { drawHook, hookDefaultY, HOOK_STYLES, type ClipHook, type HookStyle } from '@viral-clipper/shared/rendering/hookStyles';
import type { ClipData, ClipEdits } from '@/types';

const SWATCHES = ['#FFD43B', '#FF4D4D', '#3B82F6', '#22C55E', '#FFFFFF'];

/** A still of a hook style, drawn by the same code as the video (top part of a 9:16 frame). */
function HookThumb({ style, color }: { style: HookStyle; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, c.width, c.height);
    g.addColorStop(0, '#3a4250'); g.addColorStop(1, '#1d2129');
    ctx.fillStyle = g; ctx.fillRect(0, 0, c.width, c.height);
    const k = c.width / 1080;
    ctx.save(); ctx.scale(k, k); ctx.translate(0, -220);
    drawHook(ctx, { style, text: 'Nobody tells you this', color, sec: 3 }, style === 'typewriter' ? 2 : 1.4, 1080, 1920);
    ctx.restore();
  }, [style, color]);
  return <canvas ref={ref} width={216} height={160} className="block w-full rounded-md" aria-hidden="true" />;
}

/** The clip's opening hook: a styled line over the first seconds. */
export function HookTool({ clip, updateEdits, bare }: { clip: ClipData; updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>; /** Inside a section that already has the heading. */ bare?: boolean }) {
  const hook = clip.edits?.hook;
  const fallbackText = clip.hook_text || clip.edits?.customTitle || clip.title || '';
  const set = (patch: Partial<ClipHook> | null) => {
    if (!patch) { void updateEdits({ hook: undefined }); return; }
    void updateEdits({ hook: { style: 'highlight', text: fallbackText, sec: 2.5, color: '#FFD43B', ...hook, ...patch } });
  };
  const color = hook?.color ?? '#FFD43B';
  return (
    <div className={cn('space-y-3', !bare && 'mt-5 border-t border-white/8 pt-5')} data-testid="hook-tool">
      {!bare && <div>
        <p className="text-xs font-semibold text-text-dim">Opening hook</p>
        <p className="mt-0.5 text-[11px] text-text-dim">A line over the first seconds that makes people stay.</p>
      </div>}
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Hook style">
        <button type="button" role="radio" aria-checked={!hook} onClick={() => set(null)}
          className={cn('flex aspect-[216/160] items-center justify-center rounded-md text-[11px] ring-1', !hook ? 'ring-2 ring-accent text-text' : 'text-text-muted ring-white/10 hover:ring-white/30')}>None</button>
        {HOOK_STYLES.map((h) => (
          <button key={h.id} type="button" role="radio" aria-checked={hook?.style === h.id} aria-label={h.label} title={h.label} onClick={() => set({ style: h.id })}
            className={cn('overflow-hidden rounded-md ring-1', hook?.style === h.id ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/30')}>
            <HookThumb style={h.id} color={color} />
          </button>
        ))}
      </div>
      {hook && (
        <div className="space-y-2">
          <input aria-label="Hook text" value={hook.text} onChange={(e) => set({ text: e.target.value })} placeholder="e.g. Nobody tells you this"
            className="h-9 w-full rounded-lg border border-white/10 bg-white/5 px-2.5 text-sm text-text focus:border-accent focus:outline-none" />
          {hook.style === 'kicker' && (
            <input aria-label="Small line above" value={hook.kicker ?? ''} onChange={(e) => set({ kicker: e.target.value || undefined })} placeholder="Small line above (Watch this)"
              className="h-8 w-full rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-text focus:border-accent focus:outline-none" />
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
            {SWATCHES.map((c) => (
              <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => set({ color: c })}
                className={cn('h-5 w-5 rounded-full ring-1', color === c ? 'ring-2 ring-white' : 'ring-white/20')} style={{ background: c }} />
            ))}
            <span className="mx-1 h-4 w-px bg-white/10" />
            <label className="flex items-center gap-1">Seconds
              <input type="number" min={1} max={6} step={0.5} value={hook.sec ?? 2.5} aria-label="Seconds on screen"
                onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ sec: Math.min(6, Math.max(1, v)) }); }}
                className="w-14 rounded border border-white/10 bg-white/5 px-1.5 py-1 text-text" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-text-muted">
            <span className="w-14 shrink-0">Position</span>
            <input type="range" min={5} max={90} step={1} aria-label="Hook position from the top"
              value={Math.round((hook.y ?? hookDefaultY(hook.style)) * 100)}
              onChange={(e) => set({ y: Number(e.target.value) / 100 })} className="min-w-0 flex-1 accent-[var(--color-accent)]" />
            <span className="w-9 text-right font-mono tabular-nums">{Math.round((hook.y ?? hookDefaultY(hook.style)) * 100)}%</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-text-muted">
            <span className="w-14 shrink-0">Size</span>
            <input type="range" min={50} max={200} step={5} aria-label="Hook size"
              value={Math.round((hook.scale ?? 1) * 100)}
              onChange={(e) => set({ scale: Number(e.target.value) / 100 })} className="min-w-0 flex-1 accent-[var(--color-accent)]" />
            <span className="w-9 text-right font-mono tabular-nums">{Math.round((hook.scale ?? 1) * 100)}%</span>
          </label>
          <p className="text-[11px] text-text-dim">You can also drag it on the preview while it shows (pause in the first seconds).</p>
        </div>
      )}
    </div>
  );
}
