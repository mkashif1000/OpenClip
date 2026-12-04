/**
 * Layout tiles drawn with stills from real podcasts (see public/layouts/CREDITS.md).
 * The setup page and the brand kit's Layout section both use them.
 */
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

export function Tick() {
  return (
    <span aria-hidden className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[#1a1408] shadow">
      <Check className="h-3 w-3" strokeWidth={3} />
    </span>
  );
}

export const PIC = (name: string) => `/layouts/${name}.webp`;

/** A layout, drawn with stills from real podcasts (see public/layouts/CREDITS.md). */
export function LayoutTile({ id, label, hint, on, onClick, radio }: {
  id: string; label: string; hint?: string; on: boolean; onClick: () => void; radio?: boolean;
}) {
  const img = (name: string, pos = '50% 30%', contain = false) => (
    <img src={PIC(name)} alt="" loading="lazy" draggable={false} className={cn('h-full w-full', contain ? 'object-contain' : 'object-cover')} style={{ objectPosition: pos }} />
  );
  const pane = (name: string, pos?: string) => <div className="min-h-0 min-w-0 overflow-hidden">{img(name, pos)}</div>;
  let pic: ReactNode;
  switch (id) {
    case 'fill': pic = img('host-a'); break;
    case 'fit': case 'framed': pic = (
      <div className="relative h-full w-full">
        <div className="absolute inset-0 scale-125 opacity-70 blur-[3px]">{img('wide', '50% 50%')}</div>
        <div className="absolute inset-x-0 top-1/2 aspect-video -translate-y-1/2">{img('wide', '50% 50%')}</div>
      </div>
    ); break;
    case 'split-2h': pic = <div className="grid h-full grid-rows-2 gap-px bg-black">{pane('host-a')}{pane('host-b')}</div>; break;
    case 'split-3': pic = <div className="grid h-full grid-rows-2 gap-px bg-black">{pane('host-a')}<div className="grid min-h-0 grid-cols-2 gap-px">{pane('host-b')}{pane('host-c')}</div></div>; break;
    case 'split-4': pic = <div className="grid h-full grid-cols-2 grid-rows-2 gap-px bg-black">{pane('host-a')}{pane('host-b')}{pane('host-c')}{pane('host-d')}</div>; break;
    case 'screen': pic = <div className="grid h-full grid-rows-[45%_1fr] gap-px bg-black"><div className="flex min-h-0 items-center bg-[#0d0f13]">{img('screen', '50% 50%', true)}</div>{pane('host-c')}</div>; break;
    case 'gameplay': pic = <div className="grid h-full grid-rows-[38%_1fr] gap-px bg-black">{pane('host-c')}{pane('game', '50% 50%')}</div>; break;
    default: pic = img('host-a');
  }
  return (
    <button type="button" role={radio ? 'radio' : undefined} aria-checked={radio ? on : undefined} aria-pressed={radio ? undefined : on} title={hint} onClick={onClick}
      className="group flex min-w-0 flex-col items-center gap-1.5 focus-visible:outline-none">
      <span className={cn('relative block aspect-[9/16] w-full overflow-hidden rounded-lg bg-input transition',
        on ? 'ring-2 ring-accent' : 'opacity-75 ring-1 ring-white/[0.1] group-hover:opacity-100', 'group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent')}>
        {pic}
        {on && <Tick />}
      </span>
      <span className={cn('w-full truncate text-center text-[11px] font-medium', on ? 'text-text' : 'text-text-muted')}>{label}</span>
    </button>
  );
}

