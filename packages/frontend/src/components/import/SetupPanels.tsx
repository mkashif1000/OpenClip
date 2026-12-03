/**
 * Parts of the setup that comes right after uploading a video: which part of
 * the video to clip, the brand kit (its settings fill everything in), the
 * caption and text presets, and the kit's switches.
 */

import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useStyleStore } from '@/stores/styleStore';
import { PODCAST_TEMPLATES } from '@/data/premadeTemplates';
import { applyBrandKit } from '@/lib/brandKit';
import { savedTemplates } from '@/lib/applyTemplate';
import { Select } from '@/components/ui/Select';
import { Switch } from '@/components/ui/choice';
import { CaptionsPanel } from '@/components/studio/CaptionsPanel';
import { TitleLayoutPicker } from '@/components/studio/TitleLayoutPicker';
import { useStudioHistory } from '@/components/studio/useStudioHistory';
import { formatAspect, type Template } from '@/types';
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

/** Pick a brand kit: its settings fill in everything on the page. */
export function KitPicker({ disabled }: { disabled?: boolean }) {
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const [saved, setSaved] = useState<Template[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const load = () => { void savedTemplates().then(setSaved); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);
  const options = [
    ...saved.map((t) => ({ value: `saved:${t.template_id}`, label: t.name, group: 'Your brand kits' })),
    ...PODCAST_TEMPLATES.map((t) => ({ value: t.id, label: t.name, group: 'Ready-made' })),
  ];
  const pick = async (id: string) => {
    setBusy(true);
    try { await applyBrandKit(id, saved); } finally { setBusy(false); }
  };
  return (
    <Select ariaLabel="Brand kit" value={options.some((o) => o.value === applied) ? applied : ''} placeholder="No brand kit"
      onChange={(id) => void pick(id)} disabled={disabled || busy} options={options} className="w-full sm:w-[240px]" />
  );
}

/**
 * A row of style tiles that scrolls sideways, with back/next buttons at the
 * ends (they show only when there is more to see that way).
 */
export function Strip({ children, label }: { children: React.ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ back: false, next: false });
  const [mid, setMid] = useState<number | null>(null);
  const [pinW, setPinW] = useState(0);
  const track = () => box.current?.querySelector<HTMLElement>('.caption-preset-grid, [role="radiogroup"]') ?? null;
  useEffect(() => {
    const el = track();
    if (!el) return;
    const check = () => {
      const back = el.scrollLeft > 4, next = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setEdge((e) => (e.back === back && e.next === next ? e : { back, next }));
      // Centre the buttons on the tile pictures, not on the names under them.
      const a = (el.querySelector('[data-strip-anchor]') ?? el.firstElementChild) as HTMLElement | null;
      if (a && box.current) {
        const r = a.getBoundingClientRect(), b = box.current.getBoundingClientRect();
        const m = Math.round(r.top - b.top + r.height / 2);
        setMid((x) => (x === m ? x : m));
      }
      // The chosen style is pinned first; the back button sits just after it.
      const first = el.firstElementChild as HTMLElement | null;
      const w = first ? Math.round(first.getBoundingClientRect().width) : 0;
      setPinW((x) => (x === w ? x : w));
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => { el.removeEventListener('scroll', check); ro.disconnect(); };
  });
  const go = (dir: 1 | -1) => { const el = track(); el?.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.8), behavior: 'smooth' }); };
  const btn = 'absolute z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-[#23262d] text-text shadow-[0_4px_14px_rgba(0,0,0,0.45)] ring-1 ring-white/15 transition hover:bg-[#2c3038] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  return (
    <div ref={box} className="setup-strip relative" role="group" aria-label={label}
      onClickCapture={(e) => {
        // The chosen style moves to the front, so go back to the start to show it.
        if ((e.target as HTMLElement).closest('[aria-pressed], [role="radio"]')) requestAnimationFrame(() => track()?.scrollTo({ left: 0, behavior: 'smooth' }));
      }}>
      {children}
      {edge.back && <button type="button" onClick={() => go(-1)} aria-label={`Back: earlier ${label.toLowerCase()}`} className={btn} style={{ top: mid ?? '50%', left: pinW ? pinW + 2 : -12 }}><ChevronLeft className="h-4 w-4" aria-hidden /></button>}
      {edge.next && <button type="button" onClick={() => go(1)} aria-label={`Next: more ${label.toLowerCase()}`} className={cn(btn, '-right-3')} style={{ top: mid ?? '50%' }}><ChevronRight className="h-4 w-4" aria-hidden /></button>}
    </div>
  );
}

/** Caption presets for this video. The section heading holds the on/off switch. */
export function CaptionStyles() {
  const history = useStudioHistory();
  return <Strip label="Caption styles"><CaptionsPanel history={history} presetsFirst hideSwitch /></Strip>;
}

export function CaptionSwitch() {
  const history = useStudioHistory();
  const on = useStyleStore((s) => s.styles.subtitle.enabled !== false);
  const set = useStyleStore((s) => s.setSubtitleStyle);
  return <Switch label="Show captions" on={on} onChange={(v) => { history.record('sub:enabled'); set({ enabled: v }); }} />;
}

/** The on-screen text style (the hook at the start, and any other texts). */
export function TextStyles() {
  const history = useStudioHistory();
  const title = useStyleStore((s) => s.styles.title);
  const setTitle = useStyleStore((s) => s.setTitleStyle);
  const aspect = formatAspect(useStyleStore((s) => s.styles.export.format));
  if (title.enabled === false) return <p className="text-[13px] text-text-dim">No text on the clips. Turn it on to pick a style.</p>;
  return (
    <Strip label="Text styles">
      <TitleLayoutPicker t={title} aspect={aspect} pinFirst onPick={(layout) => { history.record('title:layout'); setTitle({ layout }); }} />
    </Strip>
  );
}

export function TextSwitch() {
  const history = useStudioHistory();
  const on = useStyleStore((s) => s.styles.title.enabled !== false);
  const setTitle = useStyleStore((s) => s.setTitleStyle);
  return <Switch label="Show text on screen" on={on} onChange={(v) => { history.record('title:enabled'); setTitle({ enabled: v }); }} />;
}
