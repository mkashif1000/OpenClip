/**
 * Brand kit studio: one workspace to configure how every clip looks and sounds.
 *
 *   Top bar     Brand kit breadcrumb, active kit picker, setup warnings, undo/redo, Save.
 *   Far left    Brand kits rail (+ New, Your kits, Premade kits, full gallery).
 *   Mid-left    Category tabs (Captions, Text, Intro & Outro, Logo, Background,
 *               Layout, Music & Sound, Auto edits, Fonts).
 *   Center      Spacious settings / preset grid for the active category + live kit status.
 *   Right       Summary & Preview on real footage (your project video/clips or bundled samples).
 *
 * Changes apply to every clip at once and save automatically (undo/redo covers them).
 */

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Captions, Type, AudioLines, Save, AlertTriangle, Loader2, ListChecks, Undo2, Redo2,
  Image as ImageIcon, Film, CaseSensitive, LayoutTemplate, Plus, LayoutGrid, Palette,
  SlidersHorizontal, Smartphone, Square, Monitor, ChevronsUpDown, Clapperboard,
} from 'lucide-react';
import { savedTemplates } from '@/lib/applyTemplate';
import { applyBrandKit, saveBrandKit } from '@/lib/brandKit';
import { AutoEditsPanel, AutoLayoutTiles, IntroOutroPanel, KitStatus, LayoutLookPanel, MusicChoice, SizeTiles, ExportHistory } from '@/components/brandkit/KitPanels';
import { SettingGroup } from '@/components/ui/choice';
import { checkNeeds } from '@/components/templates/TemplateDetails';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { cn } from '@/lib/cn';
import { ColorPanel } from '@/components/studio/ColorPanel';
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
import { useStudioHistory, type StudioHistory } from '@/components/studio/useStudioHistory';
import { onNav, takeNav } from '@/lib/navigate';
import { PODCAST_TEMPLATES } from '@/data/premadeTemplates';
import type { ClipData, ClipEdits, Template } from '@/types';

type SectionId = 'captions' | 'text' | 'intro' | 'logo' | 'background' | 'layout' | 'broll' | 'sound' | 'auto' | 'fonts' | 'kits';

/** Links from search, Command Palette, and "Edit style" map directly to a Brand Kit section. */
const SECTION_OF: Record<string, SectionId> = {
  templates: 'kits',
  kits: 'kits',
  captions: 'captions',
  title: 'text',
  headline: 'text',
  text: 'text',
  intro: 'intro',
  logo: 'logo',
  brand: 'logo',
  color: 'background',
  background: 'background',
  layout: 'layout',
  video: 'layout',
  sizes: 'layout',
  broll: 'broll',
  'b-roll': 'broll',
  sound: 'sound',
  music: 'sound',
  auto: 'auto',
  settings: 'auto',
  fonts: 'fonts',
};

interface CategoryItem {
  id: Exclude<SectionId, 'kits'>;
  label: string;
  icon: React.ElementType;
}

const CATEGORIES: CategoryItem[] = [
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'intro', label: 'Intro & Outro', icon: Film },
  { id: 'logo', label: 'Logo', icon: ImageIcon },
  { id: 'background', label: 'Color & Filters', icon: Palette },
  { id: 'layout', label: 'Layout', icon: LayoutTemplate },
  { id: 'broll', label: 'B-roll', icon: Clapperboard },
  { id: 'sound', label: 'Music & Sound', icon: AudioLines },
  { id: 'auto', label: 'Auto edits', icon: SlidersHorizontal },
  { id: 'fonts', label: 'Fonts', icon: CaseSensitive },
];

const SHAPE_SHORT: Record<string, string> = {
  match_source: '9:16', vertical_9_16: '9:16', vertical: '9:16', tiktok: '9:16', instagram_reels: '9:16',
  portrait_4_5: '4:5', square: '1:1', horizontal: '16:9',
};

function AspectGlyph({ format }: { format?: string }) {
  const s = SHAPE_SHORT[format ?? 'match_source'] ?? '9:16';
  if (s === '16:9') return <Monitor className="h-3.5 w-3.5" aria-hidden />;
  if (s === '1:1') return <Square className="h-3.5 w-3.5" aria-hidden />;
  return <Smartphone className="h-3.5 w-3.5" aria-hidden />;
}

function KitGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-2 first:mt-0">
      <p className="px-2 pb-1 pt-2 text-xs text-text-dim">{label}</p>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

/** One kit: its shape, its name, and whether it captions. */
function KitRow({ name, format, captions, active, onPick }: { name: string; format?: string; captions: boolean; active: boolean; onPick: () => void }) {
  const shape = SHAPE_SHORT[format ?? 'match_source'] ?? '9:16';
  return (
    <button type="button" onClick={onPick} aria-pressed={active} title={`${name}: ${shape}${captions ? ', captions on' : ''}`}
      className={cn('flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] focus-visible:outline-2 focus-visible:outline-accent',
        active ? 'bg-white/[0.08] font-semibold text-text' : 'font-medium text-text-muted hover:bg-white/[0.04] hover:text-text')}>
      <span className={cn('shrink-0', active ? 'text-accent' : 'text-text-dim')}><AspectGlyph format={format} /></span>
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-[11px] tabular-nums text-text-dim">{shape}</span>
    </button>
  );
}

export function StyleTab() {
  const clips = useClipStore((s) => s.clips);
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const firstNav = useMemo(() => takeNav('studio'), []);
  const [section, setSection] = useState<SectionId>(SECTION_OF[firstNav ?? ''] ?? 'captions');
  useEffect(() => onNav((w) => { if (w.studio) setSection(SECTION_OF[w.studio] ?? 'captions'); }), []);

  const [clipId, setClipId] = useState<string | null>(null);
  const clip = clips.find((c) => c.clip_id === clipId) ?? clips[0] ?? null;
  const history = useStudioHistory();
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState<Template[]>([]);
  const [previewLayout, setPreviewLayout] = useState<NonNullable<ClipEdits['layout']>>('standard');
  const [playSignal, setPlaySignal] = useState(0);
  const [previewWidth, setPreviewWidth] = useState(390);
  const dragging = useRef<{ startX: number; startW: number } | null>(null);

  useEffect(() => {
    const load = () => { void savedTemplates().then(setSaved); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);

  // Keep previewLayout synced when switching clips or applying a brand kit with no clips open.
  useEffect(() => {
    if (clip?.edits?.layout) { setPreviewLayout(clip.edits.layout); return; }
    if (!applied) return;
    if (applied.startsWith('saved:')) {
      const t = saved.find((x) => `saved:${x.template_id}` === applied);
      if (t?.layout) setPreviewLayout(t.layout as NonNullable<ClipEdits['layout']>);
    } else {
      const p = PODCAST_TEMPLATES.find((x) => x.id === applied);
      if (p?.layout) setPreviewLayout(p.layout);
    }
  }, [clip?.edits?.layout, applied, saved]);

  const startNew = () => {
    history.record('new-kit');
    useStyleStore.getState().resetToDefaults();
    setPreviewLayout('standard');
    setCreating(true);
    setSection('captions');
  };

  const pickKit = async (id: string) => {
    if (id === '__new') { startNew(); return; }
    if (id === '__all') { setSection('kits'); return; }
    history.record(`kit:${id}`);
    setPlaySignal((n) => n + 1);
    await applyBrandKit(id, saved);
    setCreating(false);
  };

  // Drag the vertical splitter between the center configuration card and Summary & Preview.
  const onSplitterDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragging.current = { startX: e.clientX, startW: previewWidth };
    const onMove = (ev: PointerEvent) => {
      if (!dragging.current) return;
      const dx = dragging.current.startX - ev.clientX;
      setPreviewWidth(Math.max(330, Math.min(520, Math.round(dragging.current.startW + dx))));
    };
    const onUp = () => {
      dragging.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const activeName = creating
    ? 'New brand kit'
    : applied?.startsWith('saved:')
      ? saved.find((t) => `saved:${t.template_id}` === applied)?.name ?? 'Saved kit'
      : PODCAST_TEMPLATES.find((t) => t.id === applied)?.name ?? 'Custom settings';

  return (
    <div className="flex flex-col lg:h-full lg:min-h-0">
      <TopBar
        history={history}
        creating={creating}
        saved={saved}
        activeName={activeName}
        onPick={pickKit}
        onNew={startNew}
        onSaved={() => setCreating(false)}
        onBrowse={() => setSection('kits')}
        browsingKits={section === 'kits'}
      />

      <div className="flex flex-col gap-3 p-3 sm:p-4 lg:min-h-0 lg:flex-1 lg:flex-row lg:gap-0 lg:p-0">
        {/* Brand kits rail (desktop xl+): a plain list. */}
        <aside aria-label="Brand kits" className="hidden xl:flex xl:w-[200px] xl:shrink-0 xl:flex-col xl:border-r xl:border-white/[0.06]">
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
            <span className="text-[13px] font-semibold text-text">Brand kits</span>
            <button type="button" onClick={startNew} title="New brand kit"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text">
              <Plus className="h-3.5 w-3.5" strokeWidth={2.2} /> New
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {saved.length > 0 && (
              <KitGroup label="Your kits">
                {saved.map((t) => {
                  const id = `saved:${t.template_id}`;
                  return <KitRow key={id} name={t.name} format={t.styles?.export?.format} captions={t.styles?.subtitle?.enabled !== false}
                    active={!creating && applied === id} onPick={() => void pickKit(id)} />;
                })}
              </KitGroup>
            )}
            <KitGroup label="Premade">
              {PODCAST_TEMPLATES.map((t) => {
                const st = t.styles();
                return <KitRow key={t.id} name={t.name} format={st.export?.format} captions={st.subtitle?.enabled !== false}
                  active={!creating && applied === t.id} onPick={() => void pickKit(t.id)} />;
              })}
            </KitGroup>
          </div>
          <div className="border-t border-white/[0.06] p-2">
            <button type="button" onClick={() => setSection('kits')} aria-pressed={section === 'kits'}
              className={cn(
                'flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium',
                section === 'kits' ? 'bg-white/[0.08] text-text' : 'text-text-muted hover:bg-white/[0.05] hover:text-text',
              )}>
              <LayoutGrid className="h-3.5 w-3.5" /> All kits with previews
            </button>
          </div>
        </aside>

        {/* Main Configuration Workspace (Category Rail + Center Editor) */}
        <section
          aria-label="Settings"
          className="order-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-white/[0.07] lg:order-1 lg:min-h-0 lg:flex-row lg:rounded-none lg:border-0"
        >
          {/* Category Navigation Rail */}
          <nav
            aria-label="Brand kit sections"
            className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-white/[0.06] p-2 [scrollbar-width:none] lg:w-[184px] lg:flex-col lg:overflow-x-visible lg:overflow-y-auto lg:border-b-0 lg:border-r lg:px-2 lg:py-3"
          >
            {CATEGORIES.map((c) => {
              const Icon = c.icon;
              const active = section === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSection(c.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-9 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-accent lg:w-full',
                    active
                      ? 'bg-white/[0.08] text-text'
                      : 'text-text-muted hover:bg-white/[0.04] hover:text-text',
                  )}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-text-dim')} strokeWidth={1.9} aria-hidden />
                  <span className="truncate">{c.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Center Panel: status strip + active section controls */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <div className="shrink-0 border-b border-white/[0.06] px-4 py-2.5 sm:px-6">
              {creating ? (
                <p className="text-xs leading-5 text-text-muted">
                  Starting a new brand kit from clean defaults. Configure what you want, then click <span className="font-semibold text-text">Save as kit</span>.
                </p>
              ) : (
                <KitStatus />
              )}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:px-6 sm:py-5">
              <ExportHistory.Provider value={history.record}>
              <SectionBody
                section={section}
                history={history}
                clip={clip}
                saved={saved}
                previewLayout={previewLayout}
                onLayoutPick={setPreviewLayout}
                onPicked={() => { setCreating(false); setSection('captions'); }}
                onNew={startNew}
              />
              </ExportHistory.Provider>
            </div>
          </div>
        </section>

        {/* Draggable splitter (desktop lg+) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize preview panel"
          onPointerDown={onSplitterDown}
          title="Drag to resize preview"
          className="group hidden shrink-0 cursor-col-resize select-none items-stretch justify-center px-[3px] lg:order-2 lg:flex"
        >
          <span aria-hidden className="h-full w-px bg-white/[0.06] transition-colors group-hover:bg-accent/70" />
        </div>

        {/* Right Summary & Preview Panel */}
        <section
          aria-label="Preview"
          className="order-1 flex min-w-0 shrink-0 flex-col overflow-hidden rounded-xl bg-input p-3.5 sm:p-4 lg:order-3 lg:min-h-0 lg:rounded-none lg:p-5"
          style={{ width: undefined }}
        >
          <div
            className="h-[52vh] min-h-[340px] max-h-[540px] w-full min-w-0 lg:h-full lg:max-h-none lg:min-h-0"
            style={{ ['--preview-w' as string]: `${previewWidth}px` }}
          >
            <div className="h-full w-full lg:w-[var(--preview-w)]">
              <StudioPreview
                clips={clips}
                clip={clip}
                onClip={setClipId}
                history={history}
                hideUndo
                summaryBar
                previewLayout={previewLayout}
                playSignal={playSignal}
                onJumpSection={(s) => setSection(s)}
                showBroll={section === 'broll'}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function SectionBody({
  section,
  history,
  clip,
  saved,
  previewLayout,
  onLayoutPick,
  onPicked,
  onNew,
}: {
  section: SectionId;
  history: StudioHistory;
  clip: ClipData | null;
  saved: Template[];
  previewLayout: NonNullable<ClipEdits['layout']>;
  onLayoutPick: (layout: NonNullable<ClipEdits['layout']>) => void;
  onPicked: () => void;
  onNew: () => void;
}) {
  switch (section) {
    case 'kits':
      return (
        <div className="space-y-8">
          <TemplatesPanel history={history} onCustomize={onPicked} onNew={onNew} />
          <div className="max-w-[640px] border-t border-white/[0.06] pt-6">
            <BrandKitPanel existing={saved} onImported={() => window.dispatchEvent(new Event('openclip:templates-changed'))} />
          </div>
        </div>
      );
    case 'captions':
      return <CaptionsPanel history={history} studioGrid />;
    case 'text':
      return (
        <div className="max-w-[640px] space-y-10">
          <TitlePanel history={history} clip={clip} />
          <div className="border-t border-white/[0.1] pt-8">
            <BrandTextPanel />
          </div>
        </div>
      );
    case 'intro':
      return (
        <IntroOutroPanel />
      );
    case 'logo':
      return (
        <LogoPanel />
      );
    case 'background':
      return (
        <ColorPanel history={history} />
      );
    case 'layout':
      return (
        <div className="max-w-[640px] space-y-8">
          <SettingGroup title="Size" hint="The shape of every clip. The preview shows it.">
            <SizeTiles />
          </SettingGroup>
          <LayoutPanel history={history} clip={clip} part="video" fallbackLayout={previewLayout} onLayoutPick={onLayoutPick}
            autoLayouts={(
              <SettingGroup title="When more people or a screen appear" hint="Turn on the ones your videos have. Each clip switches to them by itself, even mid-clip.">
                <AutoLayoutTiles />
                <LayoutLookPanel />
              </SettingGroup>
            )} />
        </div>
      );
    case 'broll':
      return (
        <div className="max-w-[640px]">
          <LayoutPanel history={history} clip={clip} part="broll" />
        </div>
      );
    case 'sound':
      return (
        <div className="max-w-[640px] space-y-8">
          <SettingGroup title="Your music" hint="Turn on the tracks to use. With more than one, choose below how they’re shared out.">
            <MusicPanel bare onTrackSelect={() => {}} />
            <MusicChoice />
          </SettingGroup>
          <LayoutPanel history={history} clip={clip} part="sound" />
        </div>
      );
    case 'auto':
      return (
        <AutoEditsPanel />
      );
    case 'fonts':
      return (
        <FontsPanel />
      );
    default:
      return null;
  }
}

/** Top breadcrumb bar: active kit selector, setup warnings, undo/redo, and Save CTA. */
function TopBar({
  history,
  creating,
  saved,
  activeName,
  onPick,
  onNew,
  onSaved,
  onBrowse,
  browsingKits,
}: {
  history: StudioHistory;
  creating: boolean;
  saved: Template[];
  activeName: string;
  onPick: (id: string) => Promise<void>;
  onNew: () => void;
  onSaved: () => void;
  onBrowse: () => void;
  browsingKits: boolean;
}) {
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const mine = applied?.startsWith('saved:') ? saved.find((t) => `saved:${t.template_id}` === applied) : undefined;
  const value = creating ? '__new' : applied ?? '';
  const flash = (t: string) => { setNote(t); window.setTimeout(() => setNote(null), 3500); };

  const save = async (asNew: boolean) => {
    if (!asNew && mine && !creating) { await saveBrandKit(mine.name, mine.template_id); flash(`Saved “${mine.name}”.`); return; }
    if (!name.trim()) { setNaming(true); return; }
    const t = await saveBrandKit(name);
    setNaming(false); setName(''); onSaved(); flash(`Saved “${t.name}”.`);
  };

  return (
    <header className="relative flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 sm:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="text-base font-bold leading-tight text-text">Brand kit</h1>
        <span aria-hidden className="text-text-dim">/</span>
        <span className="max-w-[180px] truncate text-sm font-medium text-text-muted sm:max-w-[240px]">{activeName}</span>
        {mine && !creating && <span className="hidden rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent sm:inline">Saved</span>}
      </div>

      {/* Accessible kit switcher dropdown: visible on mobile/tablet where the left Brand kits rail is collapsed */}
      <div className="relative w-full sm:w-[220px] xl:sr-only">
        <label htmlFor="kit-select" className="sr-only">Brand kit</label>
        <select
          id="kit-select"
          value={value}
          onChange={(e) => void onPick(e.target.value)}
          className="h-9 w-full appearance-none rounded-lg bg-panel-light pl-3 pr-8 text-xs font-medium text-text ring-1 ring-white/10 transition hover:ring-white/20 focus:outline-none focus:ring-accent"
        >
          {!applied && !creating && <option value="">Choose a brand kit</option>}
          {creating && <option value="__new">New brand kit</option>}
          {saved.length > 0 && <optgroup label="Your kits">{saved.map((t) => <option key={t.template_id} value={`saved:${t.template_id}`}>{t.name}</option>)}</optgroup>}
          <optgroup label="Premade">{PODCAST_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
          <optgroup label="More">
            {!creating && <option value="__new">+ New brand kit</option>}
            <option value="__all">See all kits with previews</option>
          </optgroup>
        </select>
        <ChevronsUpDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <SetupPill />
        <button type="button" onClick={onBrowse} title="All kits with previews" aria-label="All kits with previews" aria-pressed={browsingKits}
          className={cn('flex h-9 w-9 items-center justify-center rounded-lg transition', browsingKits ? 'bg-accent/15 text-accent ring-1 ring-accent/40' : 'text-text-muted hover:bg-white/5 hover:text-text')}>
          <LayoutGrid className="h-4 w-4" />
        </button>
        <button type="button" onClick={onNew} title="New brand kit" aria-label="New brand kit"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text xl:hidden">
          <Plus className="h-4 w-4" />
        </button>
        <button type="button" onClick={history.undo} disabled={!history.canUndo} aria-label="Undo" title="Undo"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text disabled:opacity-30">
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" onClick={history.redo} disabled={!history.canRedo} aria-label="Redo" title="Redo"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text disabled:opacity-30">
          <Redo2 className="h-4 w-4" />
        </button>
        {naming ? (
          <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void save(true); }}>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Kit name" aria-label="Brand kit name"
              className="h-9 w-36 rounded-lg bg-input px-3 text-[13px] text-text outline-none ring-1 ring-white/12 focus:ring-accent sm:w-44" />
            <button disabled={!name.trim()} className="h-9 rounded-lg bg-accent px-3 text-xs font-semibold text-[#1a1408] disabled:opacity-40">Save</button>
            <button type="button" onClick={() => setNaming(false)} className="h-9 px-1.5 text-xs text-text-muted hover:text-text">Cancel</button>
          </form>
        ) : (
          <>
            {mine && !creating && (
              <button type="button" onClick={() => setNaming(true)}
                className="hidden h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-text-muted ring-1 ring-white/12 hover:bg-white/[0.04] hover:text-text sm:flex">
                <Plus className="h-3.5 w-3.5" /> Save as new
              </button>
            )}
            <button type="button" onClick={() => void save(false)}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-[#1a1408] transition hover:bg-accent-hover sm:text-sm">
              <Save className="h-4 w-4" /> {mine && !creating ? 'Save kit' : 'Save as kit'}
            </button>
          </>
        )}
      </div>
      {note && <p role="status" className="w-full text-right text-xs text-success">{note}</p>}
    </header>
  );
}

/** What the chosen look needs that this project doesn't have yet, as a compact pill. */
function SetupPill() {
  const styles = useStyleStore((s) => s.styles);
  const [need, setNeed] = useState<Awaited<ReturnType<typeof checkNeeds>> | null>(null);
  const [open, setOpen] = useState(false);
  const [filling, setFilling] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => { void checkNeeds(styles).then((n) => { if (live) setNeed(n.filter((x) => x.status === 'missing' || x.status === 'warn')); }).catch(() => {}); }, 700);
    return () => { live = false; window.clearTimeout(t); };
  }, [styles, tick]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  const fill = async () => {
    setFilling('Filling in…');
    try {
      const { fillTemplate } = await import('@/lib/templateFill');
      const r = await fillTemplate(setFilling);
      setFilling(r.settings || r.brollItems ? 'Done.' : 'Nothing more can be done automatically.');
      setTick((t) => t + 1);
      window.setTimeout(() => setFilling(null), 2500);
    } catch { setFilling(null); }
  };
  if (!need?.length) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        title="Things this look uses that this project doesn’t have yet"
        className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-warning hover:bg-warning/10">
        <AlertTriangle className="h-3 w-3" /> {need.length} to set up
      </button>
      {open && (
        <div className="absolute right-4 top-full z-30 mt-1 w-[min(420px,calc(100vw-2rem))] rounded-xl bg-panel p-3.5 shadow-2xl ring-1 ring-white/12">
          <p className="mb-2 text-xs text-text-muted">This look works best with these. Everything still exports without them.</p>
          <ul className="space-y-2">
            {need.map((n) => (
              <li key={n.id} className="flex items-start gap-2 text-xs">
                <span className={cn('mt-1 h-1.5 w-1.5 shrink-0 rounded-full', n.status === 'missing' ? 'bg-error' : 'bg-warning')} />
                <span className="min-w-0 flex-1"><span className="block font-medium text-text">{n.label}</span><span className="block leading-4 text-text-dim">{n.why}</span></span>
                {n.fix && <button type="button" onClick={() => { n.fix!.run(); setTick((t) => t + 1); }} className="shrink-0 rounded-md bg-white/10 px-2 py-1 font-medium text-text hover:bg-white/15">{n.fix.label}</button>}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-white/[0.07] pt-2.5 text-xs">
            <button type="button" onClick={() => void fill()} disabled={!!filling} className="flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 font-semibold text-black disabled:opacity-60">
              {filling?.endsWith('…') ? <Loader2 className="h-3 w-3 animate-spin" /> : <ListChecks className="h-3 w-3" />}{filling ?? 'Fill in automatically'}</button>
            <button type="button" onClick={() => setOpen(false)} className="ml-auto text-text-dim hover:text-text">Close</button>
          </div>
        </div>
      )}
    </>
  );
}
