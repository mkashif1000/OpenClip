import { ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from '@/lib/cn';
import { BROLL_SOURCES, brollSourcesSummary, sourceList, useBrollSources } from '@/lib/brollSources';
import { useSettingsStore } from '@/stores/settingsStore';
import { Switch } from '@/components/ui/choice';

/**
 * Where automatic B-roll comes from: every source with its own switch, in the
 * order they are tried. Move one up to try it sooner.
 */
export function BrollSourceList() {
  const prefs = useBrollSources((s) => s.prefs);
  const set = useBrollSources((s) => s.set);
  const pexelsKey = useSettingsStore((s) => s.pexelsKey);
  const pixabayKey = useSettingsStore((s) => s.pixabayKey);
  const keys = { pexels: pexelsKey, pixabay: pixabayKey };
  const list = sourceList(prefs);
  const onCount = list.filter((x) => x.on).length;
  const save = (next: typeof list) => set({ list: next });
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const btn = 'grid h-8 w-8 place-items-center rounded-lg text-text-muted transition-colors hover:bg-white/[0.06] hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-25';
  return (
    <div>
      <ol className="overflow-hidden rounded-xl border border-white/[0.07]" aria-label="B-roll sources, first tried at the top">
        {list.map((x, i) => {
          const meta = BROLL_SOURCES.find((s) => s.id === x.id)!;
          const missingKey = meta.needsKey && !keys[meta.needsKey];
          const rank = list.slice(0, i + 1).filter((y) => y.on).length;
          return (
            <li key={x.id} className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-2.5 last:border-0">
              <span className={cn('w-5 shrink-0 text-center text-xs font-semibold tabular-nums', x.on ? 'text-accent' : 'text-text-dim')} aria-hidden>
                {x.on ? rank : '–'}
              </span>
              <span className={cn('min-w-0 flex-1', !x.on && 'opacity-55')}>
                <span className="block text-[13px] font-medium text-text">{meta.name}</span>
                <span className="block text-xs leading-5 text-text-dim">
                  {missingKey ? <>Stock videos. <span className="text-warning">Needs a free key (API keys page)</span>; skipped until then.</> : meta.what}
                </span>
              </span>
              <button type="button" className={btn} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Try ${meta.name} sooner`}><ArrowUp className="h-4 w-4" aria-hidden /></button>
              <button type="button" className={btn} onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label={`Try ${meta.name} later`}><ArrowDown className="h-4 w-4" aria-hidden /></button>
              <span className="ml-1">
                <Switch label={`Use ${meta.name}`} on={x.on} onChange={(v) => { if (!v && onCount <= 1) return; save(list.map((y) => (y.id === x.id ? { ...y, on: v } : y))); }} />
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs leading-5 text-text-dim">Tried in this order: {brollSourcesSummary({ ...prefs, list })}. Saved on this computer, for every brand kit.</p>
    </div>
  );
}

/** The same list in a card, for the Settings page. */
export function BrollSourcesEditor() {
  return (
    <div className="min-w-0 max-w-full rounded-xl border border-white/10 bg-white/[.03] p-3.5" data-testid="broll-sources">
      <p className="text-sm font-medium text-text">Where B-roll comes from</p>
      <p className="mb-3 text-[12px] leading-4 text-text-dim">Used by Autofill and by automatic B-roll when exporting.</p>
      <BrollSourceList />
    </div>
  );
}
