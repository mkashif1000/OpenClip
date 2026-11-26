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

import { saveCurrentAsTemplate } from '@/lib/applyTemplate';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { LayoutTemplate, Captions, Type, LayoutGrid, Palette } from 'lucide-react';
import { useClipStore } from '@/stores/clipStore';
import { cn } from '@/lib/cn';
import { LogoPanel } from '@/components/logo/LogoPanel';
import { MusicPanel } from '@/components/music/MusicPanel';
import { BrandKitPanel } from '@/components/styles/BrandKitPanel';
import { FontsPanel } from '@/components/styles/FontsPanel';
import { StudioPreview } from '@/components/studio/StudioPreview';
import { TemplatesPanel } from '@/components/studio/TemplatesPanel';
import { CaptionsPanel } from '@/components/studio/CaptionsPanel';
import { TitlePanel } from '@/components/studio/TitlePanel';
import { LayoutPanel } from '@/components/studio/LayoutPanel';
import { useStudioHistory } from '@/components/studio/useStudioHistory';

const TABS = [
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'title', label: 'Title', icon: Type },
  { id: 'layout', label: 'Layout', icon: LayoutGrid },
  { id: 'brand', label: 'Brand', icon: Palette },
] as const;
type TabId = typeof TABS[number]['id'];

export function StyleTab() {
  const clips = useClipStore((s) => s.clips);
  const [tab, setTab] = useState<TabId>('templates');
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
        <div role="tablist" aria-label="Style sections" className="grid grid-cols-5 gap-0.5 border-b border-white/[0.07] p-1.5">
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
          {tab === 'templates' && <TemplatesPanel history={history} />}
          {tab === 'captions' && <CaptionsPanel history={history} />}
          {tab === 'title' && <TitlePanel history={history} clip={clip} />}
          {tab === 'layout' && <LayoutPanel history={history} clip={clip} />}
          {tab === 'brand' && (
            <div className="space-y-6">
              <section aria-label="Logo"><LogoPanel /></section>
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
  const save = async () => {
    if (!name.trim()) return;
    try { const t = await saveCurrentAsTemplate(name); setNote(`Saved “${t.name}”. It’s under Yours in every template list.`); setName(''); setOpen(false); }
    catch { setNote('Couldn’t save. Browser storage may be full.'); }
    window.setTimeout(() => setNote(null), 4000);
  };
  return (
    <div className="border-b border-white/[0.07] px-4 py-2.5">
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
          <button type="button" onClick={() => setOpen(true)} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-black"><Save className="h-3.5 w-3.5" /> Save as template</button>
        </div>
      )}
    </div>
  );
}
