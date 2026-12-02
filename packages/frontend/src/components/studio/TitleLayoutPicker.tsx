import { useEffect, useRef } from 'react';
import { TITLE_LAYOUTS, drawTitleOverlay, type TitleLayout } from '@viral-clipper/shared/rendering/overlays';
import { titleStyleFromConfig } from '@viral-clipper/shared/rendering/titleConfig';
import type { TitleStyle } from '@/types';
import { cn } from '@/lib/cn';
import { drawSwatchBackdrop } from '@/components/styles/swatchBackdrop';

const W = 240, H = 140;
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
      drawSwatchBackdrop(ctx, W, H);
      const style = titleStyleFromConfig({ ...t, layout, font_size: 21, position_y: 50, position_x: 50, max_width: 84, padding: 7,
        text_align: layout === 'sidebar' ? 'left' : t.text_align, rotation: 0, show_seconds: undefined } as never, W, H, [0, 0, 0, 1, 0, 0, 1]);
      drawTitleOverlay(ctx, SAMPLE, style, W, H);
    };
    draw();
    void document.fonts.ready.then(draw);
  }, [t, layout]);
  return <canvas ref={ref} style={{ width: '100%', aspectRatio: `${W} / ${H}` }} className="block" aria-hidden="true" />;
}

export function TitleLayoutPicker({ t, onPick }: { t: TitleStyle; onPick: (l: TitleLayout | undefined) => void }) {
  const cur = t.layout ?? 'block';
  return (
    <div role="radiogroup" aria-label="Title layout" className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2">
      {TITLE_LAYOUTS.map((l) => (
        <button key={l.id} type="button" role="radio" aria-checked={cur === l.id} title={l.hint}
          onClick={() => onPick(l.id === 'block' ? undefined : l.id)}
          className={cn('overflow-hidden rounded-lg text-left ring-1 transition focus-visible:outline-2 focus-visible:outline-accent', cur === l.id ? 'ring-2 ring-accent' : 'ring-white/[0.08] hover:ring-white/25')}>
          <Tile t={t} layout={l.id} />
          <span className={cn('block truncate px-2 py-1.5 text-[11px] font-medium', cur === l.id ? 'text-text' : 'text-text-muted')}>{l.label}</span>
        </button>
      ))}
    </div>
  );
}
