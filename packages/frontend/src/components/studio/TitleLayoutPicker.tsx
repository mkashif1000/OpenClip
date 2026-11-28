import { useEffect, useRef } from 'react';
import { TITLE_LAYOUTS, drawTitleOverlay, type TitleLayout } from '@viral-clipper/shared/rendering/overlays';
import { titleStyleFromConfig } from '@viral-clipper/shared/rendering/titleConfig';
import type { TitleStyle } from '@/types';
import { cn } from '@/lib/cn';

const W = 200, H = 120;
const SAMPLE = 'Nobody tells you | this about money';

/** One live tile: the real title renderer with this layout and the current colours and font. */
function Tile({ t, layout }: { t: TitleStyle; layout: TitleLayout }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr;
    const ctx = c.getContext('2d')!;
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#3a4452'); g.addColorStop(1, '#151a21');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const style = titleStyleFromConfig({ ...t, layout, font_size: 15, position_y: 50, position_x: 50, max_width: 88, padding: 6,
        text_align: layout === 'sidebar' ? 'left' : t.text_align, rotation: 0, show_seconds: undefined } as never, W, H, [0, 0, 0, 1, 0, 0, 1]);
      drawTitleOverlay(ctx, SAMPLE, style, W, H);
    };
    draw();
    void document.fonts.ready.then(draw);
  }, [t, layout]);
  return <canvas ref={ref} style={{ width: '100%', aspectRatio: `${W} / ${H}` }} className="block rounded-md" aria-hidden="true" />;
}

export function TitleLayoutPicker({ t, onPick }: { t: TitleStyle; onPick: (l: TitleLayout | undefined) => void }) {
  const cur = t.layout ?? 'block';
  return (
    <div role="radiogroup" aria-label="Title layout" className="grid grid-cols-[repeat(auto-fill,minmax(78px,1fr))] gap-1.5">
      {TITLE_LAYOUTS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={cur === l.id} title={l.hint}
          onClick={() => onPick(l.id === 'block' ? undefined : l.id)}
          className={cn('rounded-lg p-1 text-left ring-1 transition focus-visible:outline-2 focus-visible:outline-accent', cur === l.id ? 'ring-2 ring-accent' : 'ring-white/10 hover:ring-white/25')}>
          <Tile t={t} layout={l.id} />
          <span className="block px-1 pt-1 text-[11px] font-medium text-text">{l.label}</span>
          <span className="block truncate px-1 pb-0.5 text-[10px] text-text-dim">{l.hint}</span>
        </button>
      ))}
    </div>
  );
}
