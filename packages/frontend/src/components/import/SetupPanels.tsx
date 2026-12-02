/**
 * Parts of the setup that comes right after uploading a video: which part of
 * the video to clip, the brand kit (its settings fill everything in), the
 * caption and text presets, and the kit's switches.
 */

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { PODCAST_TEMPLATES } from '@/data/premadeTemplates';
import { applyBrandKit } from '@/lib/brandKit';
import { savedTemplates } from '@/lib/applyTemplate';
import { KitStatus } from '@/components/brandkit/KitPanels';
import { CaptionsPanel } from '@/components/studio/CaptionsPanel';
import { TitleLayoutPicker } from '@/components/studio/TitleLayoutPicker';
import { useStudioHistory } from '@/components/studio/useStudioHistory';
import type { Template } from '@/types';
import { cn } from '@/lib/cn';

const fmt = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
/** "1:02:03", "12:30", "90" → seconds (null when it isn't a time). */
const parse = (v: string): number | null => {
  const parts = v.trim().split(':').map((p) => Number(p));
  if (!parts.length || parts.some((p) => !Number.isFinite(p) || p < 0)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
};

export function SetupGroup({ title, hint, children, right }: { title: string; hint?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="clip-choices-group" aria-label={title}>
      <div className="clip-choices-head">
        <span className="clip-choices-label">{title}</span>
        {right ?? (hint && <span className="clip-choices-note">{hint}</span>)}
      </div>
      {children}
    </section>
  );
}

/** Whole video (default), or only a part: transcribe and find clips there. */
export function RangePicker({ disabled }: { disabled?: boolean }) {
  const project = useProjectStore((s) => s.currentProject);
  const update = useProjectStore((s) => s.updateCurrentProject);
  const dur = project?.video_file?.duration ?? 0;
  const range = project?.clip_range ?? null;
  const [draft, setDraft] = useState<{ a: string; b: string }>({ a: fmt(range?.start ?? 0), b: fmt(range?.end ?? dur) });
  useEffect(() => { setDraft({ a: fmt(range?.start ?? 0), b: fmt(range?.end ?? dur) }); }, [range?.start, range?.end, dur]);
  if (!dur) return null;

  const save = (start: number, end: number) => {
    const s = Math.max(0, Math.min(dur - 5, start));
    const e = Math.max(s + 5, Math.min(dur, end));
    void update({ clip_range: s <= 0.5 && e >= dur - 0.5 ? null : { start: s, end: e } });
  };
  const commit = () => {
    const a = parse(draft.a), b = parse(draft.b);
    if (a == null || b == null) { setDraft({ a: fmt(range?.start ?? 0), b: fmt(range?.end ?? dur) }); return; }
    save(a, b);
  };
  const start = range?.start ?? 0, end = range?.end ?? dur;
  const input = 'h-9 w-[5.5rem] rounded-lg border border-border-light bg-input px-2 text-center text-sm tabular-nums text-text focus:border-accent focus:outline-none';

  return (
    <SetupGroup title="Part of the video" hint={range ? `${fmt(end - start)} of ${fmt(dur)}` : `Whole video · ${fmt(dur)}`}>
      <div role="radiogroup" aria-label="Part of the video" className="clip-choice-row">
        <button type="button" role="radio" aria-checked={!range} disabled={disabled} onClick={() => void update({ clip_range: null })}
          className={cn('clip-choice', !range && 'clip-choice--on')}>Whole video</button>
        <button type="button" role="radio" aria-checked={!!range} disabled={disabled}
          onClick={() => { if (!range) save(0, Math.min(dur, 600)); }} className={cn('clip-choice', !!range && 'clip-choice--on')}>Only a part</button>
      </div>
      {range && (
        <div className="mt-3 space-y-2">
          <div className="relative h-8" aria-hidden>
            <div className="absolute inset-x-0 top-3.5 h-1 rounded-full bg-white/10" />
            <div className="absolute top-3.5 h-1 rounded-full bg-accent" style={{ left: `${(start / dur) * 100}%`, width: `${((end - start) / dur) * 100}%` }} />
          </div>
          <div className="relative -mt-10 h-8">
            <input type="range" aria-label="Start" min={0} max={dur} step={1} value={start} disabled={disabled}
              onChange={(e) => save(Math.min(Number(e.target.value), end - 5), end)}
              className="range-thumb-only pointer-events-none absolute inset-0 w-full appearance-none bg-transparent" />
            <input type="range" aria-label="End" min={0} max={dur} step={1} value={end} disabled={disabled}
              onChange={(e) => save(start, Math.max(Number(e.target.value), start + 5))}
              className="range-thumb-only pointer-events-none absolute inset-0 w-full appearance-none bg-transparent" />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            From <input aria-label="Start time" className={input} value={draft.a} disabled={disabled} onChange={(e) => setDraft({ ...draft, a: e.target.value })} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
            to <input aria-label="End time" className={input} value={draft.b} disabled={disabled} onChange={(e) => setDraft({ ...draft, b: e.target.value })} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
            <span className="text-text-dim">Only this part is transcribed and clipped.</span>
          </div>
        </div>
      )}
    </SetupGroup>
  );
}

/** Pick a brand kit: its settings fill in everything below. */
export function KitPicker({ disabled }: { disabled?: boolean }) {
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const [saved, setSaved] = useState<Template[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [justPicked, setJustPicked] = useState<string | null>(null);
  useEffect(() => {
    const load = () => { void savedTemplates().then(setSaved); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);
  const kits = [
    ...saved.map((t) => ({ id: `saved:${t.template_id}`, name: t.name, mine: true })),
    ...PODCAST_TEMPLATES.map((t) => ({ id: t.id, name: t.name, mine: false })),
  ];
  const pick = async (id: string) => {
    setBusy(id);
    try { await applyBrandKit(id, saved); setJustPicked(id); } finally { setBusy(null); }
  };
  return (
    <SetupGroup title="Brand kit">
      <div role="radiogroup" aria-label="Brand kit" className="clip-choice-row flex-nowrap overflow-x-auto pb-1">
        {kits.map((k) => {
          const on = applied === k.id;
          return (
            <button key={k.id} type="button" role="radio" aria-checked={on} disabled={disabled || !!busy} onClick={() => void pick(k.id)}
              className={cn('clip-choice shrink-0 whitespace-nowrap', on && 'clip-choice--on')}>
              {on && <Check className="mr-1 inline h-3.5 w-3.5" aria-hidden />}{k.name}{k.mine && <span className="ml-1 text-[10px] opacity-70">yours</span>}
            </button>
          );
        })}
      </div>
      {justPicked && justPicked === applied && (
        <p className="mt-2 text-xs text-success" role="status">The kit’s settings are filled in below. Change anything just for this video.</p>
      )}
      <KitStatus className="mt-2" />
    </SetupGroup>
  );
}

/** Caption preset and the on-screen text style, as small tiles. */
export function StylePresets() {
  const history = useStudioHistory();
  const title = useStyleStore((s) => s.styles.title);
  const setTitle = useStyleStore((s) => s.setTitleStyle);
  return (
    <>
      {/* The captions panel has its own heading and on/off switch. */}
      <CaptionsPanel history={history} presetsFirst />
      <SetupGroup title="Text on screen" right={(
        <label className="flex items-center gap-2 text-xs text-text-muted">
          Show
          <input type="checkbox" role="switch" checked={title.enabled !== false} onChange={(e) => { history.record('title:enabled'); setTitle({ enabled: e.target.checked }); }} className="h-4 w-4 accent-[var(--color-accent)]" />
        </label>
      )}>
        {title.enabled !== false
          ? <TitleLayoutPicker t={title} onPick={(layout) => { history.record('title:layout'); setTitle({ layout }); }} />
          : <p className="text-xs text-text-dim">No title on the clips.</p>}
      </SetupGroup>
    </>
  );
}
