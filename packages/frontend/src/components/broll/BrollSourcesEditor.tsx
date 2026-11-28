import { cn } from '@/lib/cn';
import { brollSourcesSummary, useBrollSources, type BrollPrefs } from '@/lib/brollSources';
import { useSettingsStore } from '@/stores/settingsStore';

/** Where automatic B-roll comes from: a few plain switches and one preference. */
export function BrollSourcesEditor() {
  const prefs = useBrollSources((s) => s.prefs);
  const set = useBrollSources((s) => s.set);
  const pexelsKey = useSettingsStore((s) => s.pexelsKey);
  const pixabayKey = useSettingsStore((s) => s.pixabayKey);
  const hasKey = !!(pexelsKey || pixabayKey);
  const row = (key: keyof Omit<BrollPrefs, 'prefer'>, label: string, hint: React.ReactNode) => (
    <label className="flex cursor-pointer items-start justify-between gap-3 py-2">
      <span className="min-w-0">
        <span className="block text-[13px] text-text">{label}</span>
        <span className="block text-[11px] leading-4 text-text-dim">{hint}</span>
      </span>
      <input type="checkbox" className="switch mt-0.5 shrink-0" checked={prefs[key]} aria-label={label} onChange={(e) => set({ [key]: e.target.checked })} />
    </label>
  );
  return (
    <div className="min-w-0 max-w-full rounded-xl border border-white/10 bg-white/[.03] p-3.5" data-testid="broll-sources">
      <p className="text-sm font-medium text-text">Where B-roll comes from</p>
      <p className="text-[12px] leading-4 text-text-dim">Used by Autofill and by automatic B-roll when exporting.</p>
      <div className="mt-1 divide-y divide-white/[.06]">
        {row('library', 'Your library', 'Your own photos and videos, matched by their tags. Always tried first.')}
        {row('names', 'Real photos of named people and brands', 'When someone like Elon Musk, Tesla or Tokyo is mentioned (from Wikipedia).')}
        {row('videos', 'Stock videos', hasKey ? 'Pexels and Pixabay.' : <>Pexels and Pixabay. Needs a free key above, skipped until then.</>)}
        {row('photos', 'Free photos', 'Wikimedia Commons and Openverse. No key needed.')}
      </div>
      {prefs.videos && prefs.photos && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Try first">
          <span className="text-xs text-text-muted">Try first:</span>
          {(['videos', 'photos'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={prefs.prefer === k} onClick={() => set({ prefer: k })}
              className={cn('rounded-full px-2.5 py-1 text-xs font-medium ring-1', prefs.prefer === k ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
              {k === 'videos' ? 'Videos' : 'Photos'}
            </button>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] text-text-dim">Order: {brollSourcesSummary(prefs)}.</p>
    </div>
  );
}
