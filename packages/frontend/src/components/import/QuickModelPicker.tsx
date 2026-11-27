import { useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';
import { useSettingsStore } from '@/stores/settingsStore';
import { OPENROUTER_FREE, rankedFreeModels } from '@/services/openRouter';
import type { RankedModel } from '@/lib/modelRanking';

const ctx = (n: number) => (n >= 1e6 ? `${Math.round(n / 1e6)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** Pick the free model right where clips are found (same setting as Settings → AI chat). */
export function QuickModelPicker({ disabled }: { disabled?: boolean }) {
  const model = useSettingsStore((s) => s.openrouterModel);
  const setModel = useSettingsStore((s) => s.setOpenrouterModel);
  const [models, setModels] = useState<RankedModel[] | null>(null);
  useEffect(() => {
    const c = new AbortController();
    rankedFreeModels(c.signal).then(setModels).catch(() => setModels([]));
    return () => c.abort();
  }, []);
  const known = !model || model === OPENROUTER_FREE || models?.some((m) => m.id === model);
  return (
    <label className="flex min-w-0 items-center gap-2 rounded-xl bg-black/30 py-1 pl-3 pr-1 ring-1 ring-white/10 focus-within:ring-accent">
      <Cpu className="h-3.5 w-3.5 shrink-0 text-text-dim" aria-hidden="true" />
      <span className="sr-only">AI model</span>
      <select value={model} disabled={disabled} onChange={(e) => setModel(e.target.value)} aria-label="AI model for finding clips"
        className="min-w-0 max-w-[min(62vw,320px)] truncate bg-transparent py-1.5 pr-1 text-[13px] text-text outline-none disabled:opacity-60">
        <option value="">Best free model (automatic)</option>
        <option value={OPENROUTER_FREE}>Any free model (OpenRouter picks)</option>
        {!known && <option value={model}>{model.replace(/:free$/, '')}</option>}
        {models === null && <option disabled>Loading models…</option>}
        {models?.map((m) => (
          <option key={m.id} value={m.id}>{m.name}{m.tag ? ` · ${m.tag}` : ''}{m.context ? ` · reads ${ctx(m.context)}` : ''}</option>
        ))}
      </select>
    </label>
  );
}
