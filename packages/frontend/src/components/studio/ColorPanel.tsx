import { sampleUrl } from '@/services/sampleFrame';
import { useState } from 'react';
import { RotateCcw, Save, X } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { NumberControl } from '@/components/styles/EditorControls';
import { VIDEO_FILTERS, videoGradeFilter, type VideoAdjust } from '@viral-clipper/shared/rendering/videoGrade';
import type { ExportSettings } from '@/types';
import { cn } from '@/lib/cn';
import type { StudioHistory } from './useStudioHistory';

/** A colourful sample (skin, sky, foliage, shadows) so each filter's effect is easy to see. */
const SAMPLE_IMG = sampleUrl('rogan');
const SAMPLE = 'linear-gradient(135deg, #f1b38a 0%, #d9825b 28%, #3f8fc7 52%, #5fa35a 74%, #1f2a33 100%)';

const ADJUST: Array<{ key: keyof VideoAdjust; label: string; min: number; max: number; hint: string }> = [
  { key: 'brightness', label: 'Brightness', min: -100, max: 100, hint: 'Lighter or darker' },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100, hint: 'Flat or punchy' },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100, hint: '-100 is black and white' },
  { key: 'warmth', label: 'Warmth', min: -100, max: 100, hint: 'Cool blue to warm orange' },
  { key: 'tint', label: 'Tint', min: -100, max: 100, hint: 'Shifts every colour' },
  { key: 'fade', label: 'Fade', min: 0, max: 100, hint: 'Soft, washed-out blacks' },
  { key: 'vignette', label: 'Vignette', min: 0, max: 100, hint: 'Darker corners' },
];

const SAVED_KEY = 'openclip_colour_looks';
interface ColourLook { name: string; video_filter?: string; video_filter_strength?: number; video_adjust?: VideoAdjust }
const readSaved = (): ColourLook[] => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch { return []; } };

/** Colour of the whole video (and its B-roll): premade filters plus adjustments. Saved with templates. */
export function ColorPanel({ history }: { history: StudioHistory }) {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const setExp = (patch: Partial<ExportSettings>, key: string) => { history.record(`exp:${key}`); setExportSettings(patch); };
  const filter = exp.video_filter ?? 'none';
  const strength = exp.video_filter_strength ?? 100;
  const adj = exp.video_adjust ?? {};
  const changed = Object.values(adj).some((v) => v);
  const [saved, setSaved] = useState<ColourLook[]>(readSaved);
  const writeSaved = (next: ColourLook[]) => { setSaved(next); try { localStorage.setItem(SAVED_KEY, JSON.stringify(next)); } catch { /* full */ } };
  const saveLook = () => {
    const name = window.prompt('Name this colour look', VIDEO_FILTERS.find((f) => f.id === filter)?.label ?? 'My colour');
    if (!name?.trim()) return;
    writeSaved([...saved.filter((x) => x.name !== name.trim()), { name: name.trim(), video_filter: exp.video_filter, video_filter_strength: exp.video_filter_strength, video_adjust: exp.video_adjust }]);
  };
  const setAdj = (key: keyof VideoAdjust, v: number) => setExp({ video_adjust: { ...adj, [key]: v || undefined } }, `adj:${key}`);

  const group = (keys: Array<keyof VideoAdjust>) => ADJUST.filter((a) => keys.includes(a.key)).map((a) => (
    <div key={a.key} title={a.hint}>
      <NumberControl label={a.label} value={adj[a.key] ?? 0} min={a.min} max={a.max} onChange={(v) => setAdj(a.key, v)} />
    </div>
  ));
  const label = VIDEO_FILTERS.find((f) => f.id === filter)?.label ?? 'Original';

  return (
    <div className="max-w-[640px] space-y-8">
      <section aria-label="Filter" className="space-y-4">
        <div>
          <h4 className="text-[13px] font-semibold text-text">Filter</h4>
          <p className="mt-0.5 text-xs leading-5 text-text-dim">One colour look for the whole video and its B-roll, in the preview and the export.</p>
        </div>
        <div role="radiogroup" aria-label="Filter" className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
          {VIDEO_FILTERS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={filter === f.id}
              onClick={() => setExp({ video_filter: f.id === 'none' ? undefined : f.id, video_filter_strength: undefined }, 'filter')}
              className={cn('group overflow-hidden rounded-lg text-left ring-1 transition focus-visible:outline-2 focus-visible:outline-accent', filter === f.id ? 'ring-2 ring-accent' : 'ring-white/[0.08] hover:ring-white/25')}>
              <span className="relative block aspect-[4/3] overflow-hidden bg-input">
                <img src={SAMPLE_IMG} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" style={{ filter: videoGradeFilter({ video_filter: f.id }) }} />
                {f.grade.vignette ? <span className="absolute inset-0" style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${f.grade.vignette / 130}) 100%)` }} /> : null}
              </span>
              <span className={cn('block truncate px-2 py-1.5 text-[11px] font-medium', filter === f.id ? 'text-text' : 'text-text-muted')}>{f.label}</span>
            </button>
          ))}
        </div>
        {filter !== 'none' && (
          <NumberControl label={`${label} strength`} value={strength} min={0} max={100} unit="%" onChange={(v) => setExp({ video_filter_strength: v === 100 ? undefined : v }, 'strength')} />
        )}
      </section>

      <section aria-label="Adjust" className="space-y-5 border-t border-white/[0.06] pt-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h4 className="text-[13px] font-semibold text-text">Adjust</h4>
            <p className="mt-0.5 text-xs leading-5 text-text-dim">Fine-tune on top of the filter.</p>
          </div>
          {changed && (
            <button type="button" onClick={() => setExp({ video_adjust: undefined }, 'adj:reset')}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text">
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          )}
        </div>
        <div className="space-y-4">
          <h5 className="text-xs font-medium text-text-muted">Light</h5>
          {group(['brightness', 'contrast', 'fade', 'vignette'])}
        </div>
        <div className="space-y-4">
          <h5 className="text-xs font-medium text-text-muted">Colour</h5>
          {group(['saturation', 'warmth', 'tint'])}
        </div>
      </section>

      <section aria-label="Your colour looks" className="space-y-3 border-t border-white/[0.06] pt-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h4 className="text-[13px] font-semibold text-text">Your colour looks</h4>
            <p className="mt-0.5 text-xs leading-5 text-text-dim">{saved.length ? 'Click one to use it again.' : 'Save the filter and adjustments above to reuse them.'}</p>
          </div>
          <button type="button" onClick={saveLook}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">
            <Save className="h-3.5 w-3.5" /> Save this colour
          </button>
        </div>
        {saved.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {saved.map((l) => (
              <span key={l.name} className="flex items-center overflow-hidden rounded-lg ring-1 ring-white/[0.1]">
                <button type="button" onClick={() => setExp({ video_filter: l.video_filter, video_filter_strength: l.video_filter_strength, video_adjust: l.video_adjust }, 'colourlook')}
                  className="flex items-center gap-2 py-1.5 pl-2 pr-2.5 text-xs font-medium text-text hover:bg-white/[0.05]">
                  <span className="h-4 w-4 rounded" style={{ background: SAMPLE, filter: videoGradeFilter(l) }} />{l.name}
                </button>
                <button type="button" aria-label={`Delete ${l.name}`} onClick={() => writeSaved(saved.filter((x) => x !== l))} className="px-2 py-1.5 text-text-dim hover:text-error"><X className="h-3.5 w-3.5" /></button>
              </span>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
