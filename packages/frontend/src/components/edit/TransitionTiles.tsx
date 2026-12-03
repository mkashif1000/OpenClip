import { sampleUrl } from '@/services/sampleFrame';
import { useEffect, useRef, useState } from 'react';
import { BROLL_TRANSITION_SEC, BROLL_GRADES, brollFxAt, drawBroll, gradeFilter, transitionSec, type BrollGrade, type BrollTransition } from '@viral-clipper/shared/rendering/brollFx';
import { cn } from '@/lib/cn';
import { Check } from 'lucide-react';

const W = 54, H = 72;

/** A small "B-roll" picture (sky, sun, hills) and a "speaker" backdrop, drawn once. */
let sample: HTMLCanvasElement | null = null;
function samplePic(): HTMLCanvasElement {
  if (sample) return sample;
  const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, '#5aa9ff'); g.addColorStop(1, '#ffd29a');
  x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#ffdf5a'; x.beginPath(); x.arc(c.width * 0.68, c.height * 0.32, c.width * 0.13, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#2f8f5b'; x.beginPath(); x.moveTo(0, c.height * 0.75); x.quadraticCurveTo(c.width * 0.4, c.height * 0.5, c.width, c.height * 0.72); x.lineTo(c.width, c.height); x.lineTo(0, c.height); x.fill();
  sample = c;
  return c;
}
/** Real photos for the previews (a studio shot as the B-roll, a speaker underneath). */
const photos: Record<string, HTMLImageElement> = {};
const waiting = new Set<() => void>();
function photo(name: 'studio' | 'rogan'): HTMLImageElement | null {
  let img = photos[name];
  if (!img) {
    img = photos[name] = new Image();
    img.src = sampleUrl(name);
    img.onload = () => waiting.forEach((f) => f());
  }
  return img.complete && img.naturalWidth ? img : null;
}
function cover(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }) {
  const k = Math.max(W / img.width, H / img.height), w = img.width * k, h = img.height * k;
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}
function speaker(ctx: CanvasRenderingContext2D) {
  const sp = photo('rogan');
  if (sp) { cover(ctx, sp); return; }
  ctx.fillStyle = '#2a2f38'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#7c8594'; ctx.beginPath(); ctx.arc(W / 2, H * 0.42, W * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.92, W * 0.32, H * 0.25, 0, Math.PI, 0); ctx.fill();
}

/** One transition, animated in a loop while hovered or selected (a still frame otherwise). */
function Tile({ kind, dir, on, label, onPick, multi }: { kind: BrollTransition; dir: 'in' | 'out'; on: boolean; label: string; onPick: () => void; multi?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(false);
  const animate = hover || on;
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = W * dpr; c.height = H * dpr;
    const ctx = c.getContext('2d')!;
    const T = dir === 'in' ? transitionSec(kind) : BROLL_TRANSITION_SEC;
    const cycle = Math.max(1.1, T + 0.8);
    const draw = (sec: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      speaker(ctx);
      const fx = dir === 'in'
        ? brollFxAt(kind, sec, 999)
        : brollFxAt('cut', 999, Math.max(0.0001, T - sec), BROLL_TRANSITION_SEC, kind === 'cut' ? 'cut' : kind);
      if (dir === 'out' && kind === 'cut' && sec >= T * 0.5) return; // cut: gone at once
      drawBroll(ctx, photo('studio') ?? samplePic(), { x: 0, y: 0, w: W, h: H, radius: 0 }, fx, W, 1, { seed: 7 });
    };
    const still = () => draw(dir === 'in' ? T * 0.55 : T * 0.45);
    if (!animate) { still(); waiting.add(still); return () => { waiting.delete(still); }; }
    let raf = 0; const t0 = performance.now();
    const loop = () => { const s = ((performance.now() - t0) / 1000) % cycle; draw(Math.min(s, T + 0.6) - 0.2); raf = requestAnimationFrame(loop); };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [kind, dir, animate]);
  return (
    <button type="button" role={multi ? 'checkbox' : 'radio'} aria-checked={on} onClick={onPick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)} onBlur={() => setHover(false)} className="group min-w-0 text-center focus-visible:outline-2 focus-visible:outline-accent">
      <span className="relative block">
        <canvas ref={ref} style={{ width: '100%', aspectRatio: `${W} / ${H}` }} className={cn('block rounded-lg ring-1 transition', on ? 'ring-2 ring-accent' : 'ring-white/10 group-hover:ring-white/30')} aria-hidden="true" />
        {multi && <span aria-hidden className={cn('absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full ring-1', on ? 'bg-accent text-black ring-accent' : 'bg-black/50 text-transparent ring-white/50')}><Check className="h-2.5 w-2.5" strokeWidth={3.5} /></span>}
      </span>
      <span className={cn('mt-0.5 block truncate text-[10px]', on ? 'font-semibold text-text' : 'text-text-muted')}>{label}</span>
    </button>
  );
}

const IN_LABELS: Record<string, string> = { cut: 'None' };
export function TransitionTiles({ dir, value, options, onPick, picked }: {
  dir: 'in' | 'out'; value: BrollTransition; options: Array<{ id: BrollTransition; label: string }>; onPick: (k: BrollTransition) => void;
  /** Pick several: these are ticked, and a click adds or removes one. */
  picked?: BrollTransition[];
}) {
  return (
    <div role={picked ? 'group' : 'radiogroup'} aria-label={dir === 'in' ? 'How it comes in' : 'How it goes out'} className="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5">
      {options.map((o) => <Tile key={o.id} kind={o.id} dir={dir} on={picked ? picked.includes(o.id) : value === o.id} multi={!!picked} label={IN_LABELS[o.id] ?? o.label} onPick={() => onPick(o.id)} />)}
    </div>
  );
}

/** Colour looks as small pictures instead of word buttons. */
export function GradeTiles({ value, onPick }: { value: BrollGrade; onPick: (g: BrollGrade) => void }) {
  const url = sampleUrl('studio');
  return (
    <div role="radiogroup" aria-label="Colour" className="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5">
      {BROLL_GRADES.map((g) => (
        <button key={g.id} type="button" role="radio" aria-checked={value === g.id} onClick={() => onPick(g.id)} className="group min-w-0 text-center">
          <img src={url} alt="" draggable={false} style={{ filter: gradeFilter(g.id), aspectRatio: `${W} / ${H}` }}
            className={cn('block w-full rounded-lg object-cover ring-1', value === g.id ? 'ring-2 ring-accent' : 'ring-white/10 group-hover:ring-white/30')} />
          <span className={cn('mt-1 block truncate text-[11px]', value === g.id ? 'font-semibold text-text' : 'text-text-muted')}>{g.label}</span>
        </button>
      ))}
    </div>
  );
}
