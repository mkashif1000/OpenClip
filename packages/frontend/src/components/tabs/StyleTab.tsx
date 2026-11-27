import { useSidePanelWidth } from '@/lib/useSidePanelWidth';
/**
 * Templates tab: one studio for the whole look of every clip.
 *
 *   ┌ Preview (your clip, live) ──────────┬ Templates · Captions · Title · Layout · Brand ┐
 *   │  ‹ 2/6 Clip title ›     ⟲ ⟳          │  library first, then grouped controls          │
 *   │        [ 9:16 player ]               │                                                │
 *   │  Hold to compare · Saved              │                                                │
 *   └──────────────────────────────────────┴────────────────────────────────────────────────┘
 *
 * Every change applies to the project straight away and saves itself; undo
 * and redo (buttons or Ctrl+Z) cover styles and per-clip layouts alike, so
 * there is no separate editor screen and no "apply" step to forget.
 * On phones the preview sits on top and the panel scrolls below it.
 */

import { saveCurrentAsTemplate, appliedTemplateInfo, updateAppliedTemplate, resetAppliedTemplate } from '@/lib/applyTemplate';
import { TemplateDetailsModal, checkNeeds } from '@/components/templates/TemplateDetails';
import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useStyleStore } from '@/stores/styleStore';
import { LayoutTemplate, Captions, Type, LayoutGrid, Palette, SunMedium } from 'lucide-react';
import { ColorPanel } from '@/components/studio/ColorPanel';
import { useClipStore } from '@/stores/clipStore';
import { cn } from '@/lib/cn';
import { LogoPanel } from '@/components/logo/LogoPanel';
import { MusicPanel } from '@/components/music/MusicPanel';
import { BrandKitPanel } from '@/components/styles/BrandKitPanel';
import { FontsPanel } from '@/components/styles/FontsPanel';
import { BrandTextPanel } from '@/components/styles/BrandTextPanel';
import { StudioPreview } from '@/components/studio/StudioPreview';
import { TemplatesPanel } from '@/components/studio/TemplatesPanel';
import { CaptionsPanel } from '@/components/studio/CaptionsPanel';
import { TitlePanel } from '@/components/studio/TitlePanel';
import { LayoutPanel } from '@/components/studio/LayoutPanel';
import { useStudioHistory } from '@/components/studio/useStudioHistory';
import { Tip } from '@/components/ui/Tip';
import { onNav, takeNav } from '@/lib/navigate';

const TABS = [
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'title', label: 'Title', icon: Type },
  { id: 'layout', label: 'Layout', icon: LayoutGrid },
  { id: 'color', label: 'Colour', icon: SunMedium },
  { id: 'brand', label: 'Brand', icon: Palette },
] as const;
type TabId = typeof TABS[number]['id'];

const STUDIO_TIPS: Partial<Record<TabId, string>> = {
  templates: 'A template sets captions, title, layout, colour and sound in one go. The gear on a card opens its settings; “N to set up” lists what this project is missing for the template (face model, word timing, B-roll…) with one-click fixes.',
  captions: 'Tap the captions in the preview to move or resize them. “All settings” shows effects and backgrounds.',
  title: 'Pick a layout first, then font and colours. Put “ | ” in a title to choose where the second line starts.',
  color: 'Pick a filter, then fine-tune. Save a look you like to reuse it on other videos.',
  brand: 'Brand pieces (logo, text on the video, your music) belong to this project, not to templates.',
};

export function StyleTab() {
  const clips = useClipStore((s) => s.clips);
  const [tab, setTab] = useState<TabId>(() => (takeNav('studio') as TabId | null) ?? 'templates');
  useEffect(() => onNav((w) => { if (w.studio) setTab(w.studio as TabId); }), []);
  const side = useSidePanelWidth('openclip_style_side_w', 440);
  const [clipId, setClipId] = useState<string | null>(null);
  const clip = clips.find((c) => c.clip_id === clipId) ?? clips[0] ?? null;
  const history = useStudioHistory();

  return (
    <div className="studio mx-auto flex max-w-[1500px] flex-col gap-4 p-3 sm:p-4 lg:h-[calc(100dvh-57px)] lg:min-h-[560px] lg:flex-row lg:gap-6 lg:p-6">
      {/* Preview: sticky on phones so every tweak is visible while scrolling. */}
      <section aria-label="Preview"
        className="sticky top-0 z-10 -mx-3 bg-surface/95 px-3 pb-3 pt-1 backdrop-blur sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:flex lg:min-h-0 lg:flex-1 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <div className="h-[44vh] min-h-[260px] lg:h-full lg:w-full">
          <StudioPreview clips={clips} clip={clip} onClip={setClipId} history={history} />
        </div>
      </section>

      <section aria-label="Style controls" className="relative flex min-w-0 flex-col rounded-2xl bg-panel/60 ring-1 ring-white/[0.07] lg:min-h-0 lg:w-[var(--side-w)] lg:shrink-0"
        style={{ '--side-w': `${side.width}px` } as React.CSSProperties}>
        {side.handle}
        <div role="tablist" aria-label="Style sections" className="grid grid-cols-6 gap-0.5 border-b border-white/[0.07] p-1.5">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" role="tab" id={`studio-tab-${id}`} aria-selected={tab === id} aria-controls="studio-panel"
              onClick={() => setTab(id)}
              className={cn('flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent',
                tab === id ? 'bg-white text-black' : 'text-text-muted hover:bg-white/[0.06] hover:text-text')}>
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="max-w-full truncate">{label}</span>
            </button>
          ))}
        </div>
        <SaveTemplateBar />
        <div id="studio-panel" role="tabpanel" aria-labelledby={`studio-tab-${tab}`} className="min-h-0 flex-1 p-4 lg:overflow-y-auto">
          {STUDIO_TIPS[tab] && <Tip id={`studio-${tab}`}>{STUDIO_TIPS[tab]}</Tip>}
          {tab === 'templates' && <TemplatesPanel history={history} />}
          {tab === 'captions' && <CaptionsPanel history={history} />}
          {tab === 'title' && <TitlePanel history={history} clip={clip} />}
          {tab === 'layout' && <LayoutPanel history={history} clip={clip} />}
          {tab === 'color' && <ColorPanel history={history} />}
          {tab === 'brand' && (
            <div className="space-y-6">
              <section aria-label="Logo"><LogoPanel /></section>
              <div className="border-t border-white/[0.07] pt-5"><BrandTextPanel /></div>
              <section aria-label="Background music" className="border-t border-white/[0.07] pt-5"><MusicPanel onTrackSelect={() => {}} /></section>
              <section aria-label="Fonts" className="border-t border-white/[0.07] pt-5"><FontsPanel /></section>
              <div className="border-t border-white/[0.07] pt-5"><BrandKitPanel existing={[]} onImported={() => {}} /></div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/** Always visible above the settings: keep the current look as your own template. */
function SaveTemplateBar() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof appliedTemplateInfo>>>(null);
  useEffect(() => {
    const load = () => { void appliedTemplateInfo().then(setInfo); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, [applied]);
  const styles = useStyleStore((s) => s.styles);
  const [todo, setTodo] = useState(0);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => { void checkNeeds(styles).then((n) => { if (live) setTodo(n.filter((x) => x.status === 'missing' || x.status === 'warn').length); }).catch(() => {}); }, 800);
    return () => { live = false; window.clearTimeout(t); };
  }, [styles]);
  const flash = (t: string) => { setNote(t); window.setTimeout(() => setNote(null), 4000); };
  const update = async () => {
    if (!info || !window.confirm(`Save this look into “${info.name}”? Every project that uses it gets the new look.`)) return;
    const n = await updateAppliedTemplate().catch(() => null);
    flash(n ? `Updated “${n}”.` : 'Couldn’t update the template.');
  };
  const reset = async () => {
    if (!info || !window.confirm(`Put “${info.name}” back the way it came? Your changes to it are lost.`)) return;
    flash((await resetAppliedTemplate()) ? `“${info.name}” is back to the original.` : 'Couldn’t reset.');
  };
  const save = async () => {
    if (!name.trim()) return;
    try { const t = await saveCurrentAsTemplate(name); setNote(`Saved “${t.name}”. It’s under Yours in every template list.`); setName(''); setOpen(false); }
    catch { setNote('Couldn’t save. Browser storage may be full.'); }
    window.setTimeout(() => setNote(null), 4000);
  };
  return (
    <div className="border-b border-white/[0.07] px-4 py-2.5">
      <TemplateDetailsModal open={details} withSettings onClose={() => setDetails(false)} />
      {open ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name your template" aria-label="Template name"
            className="min-w-0 flex-1 rounded-lg bg-black/25 px-3 py-1.5 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
          <button disabled={!name.trim()} className="rounded-lg bg-white px-3 text-xs font-semibold text-black disabled:opacity-40">Save template</button>
          <button type="button" onClick={() => setOpen(false)} className="px-1 text-xs text-text-muted hover:text-text">Cancel</button>
        </form>
      ) : (
        <div className="flex items-center gap-3">
          <p role={note ? 'status' : undefined} className="min-w-0 flex-1 truncate text-xs text-text-dim">{note ?? 'Happy with this look? Keep it for later videos.'}</p>
          <button type="button" onClick={() => setDetails(true)} title={todo ? `This template uses things this project doesn’t have yet (${todo}): e.g. the face model, word timing, B-roll. Opens a checklist with one-click fixes, and “Fill in what I can” does the automatic ones.` : 'Everything this template uses, and its main settings'}
            className={cn('shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ring-1', todo ? 'bg-warning/15 text-warning ring-warning/40 hover:bg-warning/25' : 'text-text ring-white/15 hover:bg-white/5')}>{todo ? `${todo} to set up` : 'Template details'}</button>
          {info && (
            <details className="relative shrink-0">
              <summary className="cursor-pointer list-none rounded-lg px-2.5 py-1.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5" title={`This look came from “${info.name}”`}>Template ▾</summary>
              <div className="absolute right-0 z-20 mt-1 w-60 rounded-xl bg-panel p-1.5 shadow-xl ring-1 ring-white/10">
                <p className="px-2 py-1 text-[11px] text-text-dim">From “{info.name}”{info.customised ? ' (customised)' : ''}</p>
                <button type="button" onClick={() => void update()} className="block w-full rounded-lg px-2 py-1.5 text-left text-xs text-text hover:bg-white/5">Update “{info.name}” with this look</button>
                {info.kind === 'premade' && info.customised && <button type="button" onClick={() => void reset()} className="block w-full rounded-lg px-2 py-1.5 text-left text-xs text-text hover:bg-white/5">Reset “{info.name}” to the original</button>}
              </div>
            </details>
          )}
          <button type="button" onClick={() => setOpen(true)} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black"><Save className="h-3.5 w-3.5" /> Save as template</button>
        </div>
      )}
    </div>
  );
}
