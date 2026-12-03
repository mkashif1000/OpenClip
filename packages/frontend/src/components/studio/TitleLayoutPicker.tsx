import { useEffect, useRef } from 'react';
import { TITLE_LAYOUTS, drawTitleOverlay, type TitleLayout } from '@viral-clipper/shared/rendering/overlays';
import { titleStyleFromConfig } from '@viral-clipper/shared/rendering/titleConfig';
import type { TitleStyle } from '@/types';
import { cn } from '@/lib/cn';
import { drawSwatchBackdrop } from '@/components/styles/swatchBackdrop';

/** Tile size for a frame shape (width / height): about 200px tall, or 300px wide when landscape. */
function tileSize(aspect = 3 / 4): [number, number] {
  return aspect > 1 ? [300, Math.round(300 / aspect)] : [Math.round(260 * aspect), 260];
}
const SAMPLE = 'Nobody tells you | this about money';
/** Real podcast stills behind the tiles, so each style is judged on a real shot. */
const STILLS = ['host-a', 'host-b', 'host-c', 'host-d'];
const cache = new Map<string, Promise<HTMLImageElement | null>>();
const still = (name: string) => {
  if (!cache.has(name)) cache.set(name, new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img); img.onerror = () => res(null);
    img.src = `/layouts/${name}.webp`;
  }));
  return cache.get(name)!;
};

/** One live tile: the real title renderer with this layout and the current colours and font, over a podcast shot. */
export function TitleTile({ t, layout, index, aspect }: { t: TitleStyle; layout: TitleLayout; index: number; aspect?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [W, H] = tileSize(aspect);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let live = true;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr;
    const ctx = c.getContext('2d')!;
    const draw = (img: HTMLImageElement | null) => {
      if (!live) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (img) {
        const s = Math.max(W / img.width, H / img.height);
        ctx.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
        const g = ctx.createLinearGradient(0, H * 0.35, 0, H);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      } else drawSwatchBackdrop(ctx, W, H);
      const style = titleStyleFromConfig({ ...t, layout, font_size: Math.max(12, Math.min(17, Math.round(W * 0.075))), max_chars_per_line: 18, position_y: 80, position_x: 50, max_width: 94, padding: 4,
        text_align: layout === 'sidebar' ? 'left' : t.text_align, rotation: 0, show_seconds: undefined } as never, W, H, [0, 0, 0, 1, 0, 0, 1]);
      drawTitleOverlay(ctx, SAMPLE, style, W, H);
    };
    const name = STILLS[index % STILLS.length];
    // Draw only once the tile is on screen: long lists stay light on slow laptops.
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      void Promise.all([still(name), document.fonts.ready]).then(([img]) => draw(img));
    }, { rootMargin: '200px' });
    io.observe(c);
    return () => { live = false; io.disconnect(); };
  }, [t, layout, index, W, H]);
  return <canvas ref={ref} style={{ width: '100%', aspectRatio: `${W} / ${H}` }} className="block bg-black" aria-hidden="true" />;
}

export function TitleLayoutPicker({ t, onPick, aspect, pinFirst }: {
  t: TitleStyle; onPick: (l: TitleLayout | undefined) => void;
  /** Frame shape of the clips (width / height): the tiles take the same shape. */
  aspect?: number;
  /** Show the chosen style first. */
  pinFirst?: boolean;
}) {
  const cur = t.layout ?? 'block';
  const list = TITLE_LAYOUTS.map((l, i) => ({ l, i }));
  if (pinFirst) list.sort((a, b) => Number(b.l.id === cur) - Number(a.l.id === cur));
  const [w] = tileSize(aspect);
  return (
    <div role="radiogroup" aria-label="Text style" className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2.5"
      style={aspect ? { ['--strip-col' as string]: `${Math.round(w * (aspect > 1 ? 0.62 : 0.72))}px` } : undefined}>
      {list.map(({ l, i }) => (
        <button key={l.id} type="button" role="radio" aria-checked={cur === l.id} title={l.hint}
          onClick={() => onPick(l.id === 'block' ? undefined : l.id)}
          className="group min-w-0 text-left focus-visible:outline-none">
          <span data-strip-anchor className={cn('block overflow-hidden rounded-xl ring-1 transition group-focus-visible:ring-2 group-focus-visible:ring-accent', cur === l.id ? 'ring-2 ring-accent' : 'ring-white/[0.08] group-hover:ring-white/30')}>
            <TitleTile t={t} layout={l.id} index={i} aspect={aspect} />
          </span>
          <span className={cn('mt-2 block truncate text-xs font-medium', cur === l.id ? 'text-text' : 'text-text-muted')}>{l.label}</span>
        </button>
      ))}
    </div>
  );
}
