import { sampleUrl } from '@/services/sampleFrame';
import { useState } from 'react';
import { RotateCcw, Save, X } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { NumberControl } from '@/components/styles/EditorControls';
import { VIDEO_FILTERS, videoGradeFilter, type VideoAdjust } from '@viral-clipper/shared/rendering/videoGrade';
import type { ExportSettings } from '@/types';
import { cn } from '@/lib/cn';
import { Section } from './controls';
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

  return (
    <div className="space-y-1">
      <Section title="Filters" hint={VIDEO_FILTERS.find((f) => f.id === filter)?.label ?? 'Original'}>
        <div role="radiogroup" aria-label="Filter" className="grid grid-cols-[repeat(auto-fill,minmax(58px,1fr))] gap-1.5">
          {VIDEO_FILTERS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={filter === f.id}
              onClick={() => setExp({ video_filter: f.id === 'none' ? undefined : f.id, video_filter_strength: undefined }, 'filter')}
              className="group text-center focus-visible:outline-2 focus-visible:outline-accent">
              <span className={cn('relative block aspect-square overflow-hidden rounded-lg ring-1 transition', filter === f.id ? 'ring-2 ring-accent' : 'ring-white/10 group-hover:ring-white/30')}>
                <img src={SAMPLE_IMG} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" style={{ filter: videoGradeFilter({ video_filter: f.id }) }} />
                {f.grade.vignette ? <span className="absolute inset-0" style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${f.grade.vignette / 130}) 100%)` }} /> : null}
              </span>
              <span className={cn('mt-0.5 block truncate text-[10px]', filter === f.id ? 'text-text' : 'text-text-muted')}>{f.label}</span>
            </button>
          ))}
        </div>
        {filter !== 'none' && (
          <div className="mt-3">
            <NumberControl label="Strength" value={strength} min={0} max={100} unit="%" onChange={(v) => setExp({ video_filter_strength: v === 100 ? undefined : v }, 'strength')} />
          </div>
        )}
      </Section>
      <Section title="Your colour looks" hint={saved.length ? `${saved.length} saved` : 'Save this look to reuse it'} closed advanced={!saved.length}>
        <div className="flex flex-wrap gap-1.5">
          {saved.map((l) => (
            <span key={l.name} className="flex items-center overflow-hidden rounded-full ring-1 ring-white/10">
              <button type="button" onClick={() => setExp({ video_filter: l.video_filter, video_filter_strength: l.video_filter_strength, video_adjust: l.video_adjust }, 'colourlook')}
                className="flex items-center gap-1.5 py-1 pl-1.5 pr-2 text-xs text-text hover:bg-white/5">
                <span className="h-4 w-4 rounded-full" style={{ background: SAMPLE, filter: videoGradeFilter(l) }} />{l.name}
              </button>
              <button type="button" aria-label={`Delete ${l.name}`} onClick={() => writeSaved(saved.filter((x) => x !== l))} className="px-1.5 py-1 text-text-dim hover:text-error"><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
        <button type="button" onClick={saveLook} className="mt-2 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5"><Save className="h-3.5 w-3.5" /> Save current colour</button>
      </Section>
      <Section title="Adjust" hint={changed ? 'Changed' : 'Brightness, contrast, warmth…'}
        right={changed ? <button type="button" onClick={() => setExp({ video_adjust: undefined }, 'adj:reset')} className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-text-muted hover:bg-white/5 hover:text-text"><RotateCcw className="h-3 w-3" /> Reset</button> : undefined}>
        <div className="space-y-3">
          {ADJUST.map((a) => (
            <div key={a.key} title={a.hint}>
              <NumberControl label={a.label} value={adj[a.key] ?? 0} min={a.min} max={a.max} onChange={(v) => setAdj(a.key, v)} />
            </div>
          ))}
        </div>
      </Section>
      <p className="pt-2 text-[11px] leading-5 text-text-dim">Colour applies to the whole video and its B-roll, in the preview and the export. Save a template to reuse it.</p>
    </div>
  );
}
