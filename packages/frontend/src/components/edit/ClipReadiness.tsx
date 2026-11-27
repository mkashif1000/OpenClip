import { Check, Circle } from 'lucide-react';
import { goTo, type Where } from '@/lib/navigate';
import type { ClipData } from '@/types';
import { cn } from '@/lib/cn';

/**
 * What's done on this clip and what's left, at a glance. Each item jumps to
 * where you'd fix it. Nothing here blocks an export.
 */
export function ClipReadiness({ clip, wordsExact, cutSec, hasMusic }: { clip: ClipData; wordsExact: boolean; cutSec: number; hasMusic: boolean }) {
  const e = clip.edits;
  const items: Array<{ label: string; done: boolean; go: Where; hint: string }> = [
    { label: 'Title', done: !!(e?.customTitle ?? clip.title)?.trim(), go: { tool: 'text' }, hint: 'A short headline people read first' },
    { label: 'Word timing', done: wordsExact, go: { tab: 'import' }, hint: 'Exact word times make captions and cuts land perfectly' },
    { label: cutSec > 0.05 ? `Cut ${cutSec.toFixed(1)} s` : 'Tighten', done: cutSec > 0.05, go: { tool: 'cleanup' }, hint: 'Remove pauses and filler words' },
    { label: e?.brolls?.length ? `B-roll ${e.brolls.length}` : 'B-roll', done: !!e?.brolls?.length, go: { tool: 'broll' }, hint: 'Cutaways keep people watching' },
    { label: 'Sound', done: hasMusic || !!e?.sfx?.length, go: { tool: 'sounds' }, hint: 'Music or sound effects' },
  ];
  const left = items.filter((x) => !x.done).length;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Clip checklist">
      <span className="mr-0.5 text-[11px] text-text-dim">{left ? `${left} left:` : 'All set:'}</span>
      {items.map((x) => (
        <button key={x.label} type="button" title={x.hint} onClick={() => goTo(x.go)}
          className={cn('flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ring-1', x.done ? 'text-success ring-success/30' : 'text-text-muted ring-white/10 hover:text-text')}>
          {x.done ? <Check className="h-3 w-3" /> : <Circle className="h-3 w-3" />}{x.label}
        </button>
      ))}
    </div>
  );
}
