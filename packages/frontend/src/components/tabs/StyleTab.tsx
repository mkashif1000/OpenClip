/**
 * Brand kit page: one place to set up every clip.
 *
 *   Top bar   which kit (pick or start a new one), undo/redo, Save.
 *   Left      the settings as a list: Style, Brand, Automatic. A row with an
 *             arrow opens its options in the same panel (Back returns); a row
 *             with a switch works right there.
 *   Right     a big live preview of a clip with these settings.
 *
 * Changes apply to every clip at once and save themselves (undo covers them).
 * The kit status line says when the settings no longer match the kit.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft, ChevronRight, ChevronsUpDown, Captions, Type, AudioLines, Save, AlertTriangle, Loader2, ListChecks, Undo2, Redo2,
  Image as ImageIcon, PanelsTopLeft, Film, CaseSensitive, LayoutTemplate, Plus, LayoutGrid,
} from 'lucide-react';
import { savedTemplates } from '@/lib/applyTemplate';
import { applyBrandKit, saveBrandKit } from '@/lib/brandKit';
import { AutoEditsPanel, IntroOutroPanel, KitStatus, MusicChoice, SizesPanel } from '@/components/brandkit/KitPanels';
import { checkNeeds } from '@/components/templates/TemplateDetails';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { useProjectStore } from '@/stores/projectStore';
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
import { CAPTION_LOOKS } from '@/data/captionLooks';
import { MUSIC_BEDS } from '@/data/musicBeds';
import { TITLE_LAYOUTS } from '@viral-clipper/shared/rendering/overlays';
import { VIDEO_FILTERS } from '@viral-clipper/shared/rendering/videoGrade';
import type { ClipData, Template } from '@/types';

type View = 'list' | 'kits' | 'video' | 'sizes' | 'captions' | 'headline' | 'fonts' | 'logo' | 'intro' | 'sound';
/** Links from search and "Edit style" name older panels: map them to the views. */
const VIEW_OF: Record<string, View> = { templates: 'kits', captions: 'captions', title: 'headline', layout: 'video', color: 'video', brand: 'logo', fonts: 'fonts', sound: 'sound', sizes: 'sizes', intro: 'intro' };
const SHAPE: Record<string, string> = { match_source: '9:16', vertical_9_16: '9:16', tiktok: '9:16', instagram_reels: '9:16', portrait_4_5: '4:5', square: '1:1', horizontal: '16:9' };
const LAYOUT_NAME: Record<string, string> = { standard: 'full frame', boxed: 'framed', 'split-2h': 'stacked', gameplay: 'gameplay', pip: 'screen + face' };

const TITLES: Record<Exclude<View, 'list'>, string> = {
  kits: 'All brand kits', video: 'Layout and background', sizes: 'Sizes and layouts', captions: 'Captions', headline: 'Text on screen',
  fonts: 'Fonts', logo: 'Logo and text', intro: 'Intro and outro', sound: 'Music and sound',
};

export function StyleTab() {
  const clips = useClipStore((s) => s.clips);
  const firstNav = useMemo(() => takeNav('studio'), []);
  const [view, setView] = useState<View>(VIEW_OF[firstNav ?? ''] ?? 'list');
  useEffect(() => onNav((w) => { if (w.studio) setView(VIEW_OF[w.studio] ?? 'list'); }), []);
  const [clipId, setClipId] = useState<string | null>(null);
  const clip = clips.find((c) => c.clip_id === clipId) ?? clips[0] ?? null;
  const history = useStudioHistory();
  const [creating, setCreating] = useState(false);

  const startNew = () => {
    // A new kit starts from plain settings; the current one stays saved as it was.
    history.record('new-kit');
    useStyleStore.getState().resetToDefaults();
    setCreating(true);
    setView('list');
  };

  return (
    <div className="flex flex-col lg:h-full lg:min-h-0">
      <TopBar history={history} creating={creating} onNew={startNew} onSaved={() => setCreating(false)} onBrowse={() => setView('kits')} />
      <div className="flex flex-col gap-4 p-3 sm:p-4 lg:min-h-0 lg:flex-1 lg:flex-row lg:gap-6 lg:p-6">
        <section aria-label="Settings" className="order-2 flex flex-col overflow-hidden rounded-2xl lg:min-h-0 bg-panel ring-1 ring-white/[0.07] lg:order-1 lg:w-[400px] lg:shrink-0">
          {view === 'list' ? (
            <>
              <div className="border-b border-white/[0.07] px-5 py-4">
                <h2 className="text-base font-semibold text-text">Settings</h2>
                {creating
                  ? <p className="mt-1 text-xs leading-5 text-text-muted">A new kit from plain settings. Set what you want, then press <span className="font-medium text-text">Save kit</span>.</p>
                  : <KitStatus className="mt-1.5" />}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 lg:overflow-y-auto">
                <ListSection title="Style">
                  <NavRow icon={LayoutTemplate} label="Layout and background" value={<VideoSummary />} onClick={() => setView('video')} />
                  <NavRow icon={PanelsTopLeft} label="Sizes and layouts" value={<SizesSummary />} onClick={() => setView('sizes')} />
                  <NavRow icon={Captions} label="Captions" value={<CaptionsSummary />} onClick={() => setView('captions')} />
                  <NavRow icon={Type} label="Text on screen" value={<HeadlineSummary />} onClick={() => setView('headline')} />
                  <NavRow icon={CaseSensitive} label="Fonts" onClick={() => setView('fonts')} />
                </ListSection>
                <ListSection title="Brand">
                  <NavRow icon={ImageIcon} label="Logo and text" value={<BrandSummary />} onClick={() => setView('logo')} />
                  <NavRow icon={Film} label="Intro and outro" value={<IntroSummary />} onClick={() => setView('intro')} />
                  <NavRow icon={AudioLines} label="Music and sound" value={<SoundSummary />} onClick={() => setView('sound')} />
                </ListSection>
                <ListSection title="Automatic">
                  <div className="px-2"><AutoEditsPanel /></div>
                </ListSection>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-white/[0.07] px-3 py-3">
                <button type="button" onClick={() => setView('list')} aria-label="Back to settings"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text">
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-text">{TITLES[view]}</h2>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-4">
                <ViewBody view={view} history={history} clip={clip} onPicked={() => { setCreating(false); setView('list'); }} onNew={startNew} />
              </div>
            </>
          )}
        </section>

        <section aria-label="Preview" className="order-1 flex flex-col lg:order-2 lg:min-h-0 lg:flex-1">
          <div className="h-[46vh] min-h-[280px] lg:h-auto lg:min-h-0 lg:flex-1">
            <StudioPreview clips={clips} clip={clip} onClip={setClipId} history={history} hideUndo />
          </div>
          <p className="mt-2 text-center text-[11px] text-text-dim">Changes apply to <span className="font-medium text-text-muted">every clip</span>. Use the arrows to preview another clip.</p>
        </section>
      </div>
    </div>
  );
}

function ViewBody({ view, history, clip, onPicked, onNew }: { view: View; history: StudioHistory; clip: ClipData | null; onPicked: () => void; onNew: () => void }) {
  const [saved, setSaved] = useState<Template[]>([]);
  useEffect(() => {
    if (view !== 'fonts') return;
    const load = () => { void savedTemplates().then(setSaved); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, [view]);
  switch (view) {
    case 'kits': return <TemplatesPanel history={history} onCustomize={onPicked} onNew={onNew} />;
    case 'video': return (
      <>
        <LayoutPanel history={history} clip={clip} part="video" />
        <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">Colour</p><ColorPanel history={history} /></div>
      </>
    );
    case 'sizes': return <SizesPanel />;
    case 'captions': return <CaptionsPanel history={history} />;
    case 'headline': return <TitlePanel history={history} clip={clip} />;
    case 'fonts': return (
      <div className="space-y-6">
        <FontsPanel />
        <div className="border-t border-white/[0.07] pt-5">
          <BrandKitPanel existing={saved} onImported={() => window.dispatchEvent(new Event('openclip:templates-changed'))} />
        </div>
      </div>
    );
    case 'logo': return <div className="space-y-6"><section aria-label="Logo"><LogoPanel /></section><div className="border-t border-white/[0.07] pt-5"><BrandTextPanel /></div></div>;
    case 'intro': return <IntroOutroPanel />;
    case 'sound': return (
      <div className="space-y-4">
        <section aria-label="Background music"><MusicPanel onTrackSelect={() => {}} /><div className="mt-2"><MusicChoice /></div></section>
        <div className="border-t border-white/[0.07] pt-2"><LayoutPanel history={history} clip={clip} part="sound" /></div>
      </div>
    );
    default: return null;
  }
}

function ListSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="pt-4">
      <h3 className="px-2 pb-1 text-xs font-medium text-text-dim">{title}</h3>
      {children}
    </section>
  );
}

/** A setting that opens its options: icon, name, what it's set to now, arrow. */
function NavRow({ icon: Icon, label, value, onClick }: { icon: React.ElementType; label: string; value?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="group flex min-h-12 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-accent">
      <Icon aria-hidden className="h-[18px] w-[18px] shrink-0 text-text-muted group-hover:text-text" strokeWidth={1.8} />
      <span className="shrink-0 text-sm font-medium text-text">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-xs text-text-dim">{value}</span>
      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-text-dim group-hover:text-text" />
    </button>
  );
}

/** Which kit, undo/redo, and Save (into this kit, or as a new one). */
function TopBar({ history, creating, onNew, onSaved, onBrowse }: { history: StudioHistory; creating: boolean; onNew: () => void; onSaved: () => void; onBrowse: () => void }) {
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const [saved, setSaved] = useState<Template[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    const load = () => { void savedTemplates().then(setSaved); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);
  const mine = applied?.startsWith('saved:') ? saved.find((t) => `saved:${t.template_id}` === applied) : undefined;
  const value = creating ? '__new' : applied ?? '';
  const flash = (t: string) => { setNote(t); window.setTimeout(() => setNote(null), 3500); };

  const pick = async (id: string) => {
    if (id === '__new') { onNew(); return; }
    if (id === '__all') { onBrowse(); return; }
    history.record(`kit:${id}`);
    await applyBrandKit(id, saved);
    onSaved();
  };
  const save = async (asNew: boolean) => {
    if (!asNew && mine && !creating) { await saveBrandKit(mine.name, mine.template_id); flash(`Saved “${mine.name}”.`); return; }
    if (!name.trim()) { setNaming(true); return; }
    const t = await saveBrandKit(name);
    setNaming(false); setName(''); onSaved(); flash(`Saved “${t.name}”.`);
  };

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3 sm:px-6 xl:flex-nowrap">
      <div className="min-w-0">
        <h1 className="text-lg font-bold leading-tight text-text">Brand kit</h1>
        <p className="text-xs text-text-dim">Set up every clip once</p>
      </div>
      <div className="relative order-last w-full xl:order-none xl:mx-auto xl:w-[300px]">
        <label htmlFor="kit-select" className="sr-only">Brand kit</label>
        <select id="kit-select" value={value} onChange={(e) => void pick(e.target.value)}
          className="h-10 w-full min-w-[240px] appearance-none rounded-full bg-panel-light pl-4 pr-10 text-sm font-medium text-text ring-1 ring-white/10 hover:ring-white/20 focus:outline-none focus:ring-accent">
          {!applied && !creating && <option value="">Choose a brand kit</option>}
          {creating && <option value="__new">New brand kit</option>}
          {saved.length > 0 && <optgroup label="Your kits">{saved.map((t) => <option key={t.template_id} value={`saved:${t.template_id}`}>{t.name}</option>)}</optgroup>}
          <optgroup label="Premade">{PODCAST_TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
          <optgroup label="More">
            {!creating && <option value="__new">+ New brand kit</option>}
            <option value="__all">See all kits with previews</option>
          </optgroup>
        </select>
        <ChevronsUpDown aria-hidden className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        <SetupPill />
        <button type="button" onClick={onBrowse} title="All kits with previews" aria-label="All kits with previews" className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text"><LayoutGrid className="h-4 w-4" /></button>
        <button type="button" onClick={history.undo} disabled={!history.canUndo} aria-label="Undo" className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text disabled:opacity-30"><Undo2 className="h-4 w-4" /></button>
        <button type="button" onClick={history.redo} disabled={!history.canRedo} aria-label="Redo" className="flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text disabled:opacity-30"><Redo2 className="h-4 w-4" /></button>
        {naming ? (
          <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void save(true); }}>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Kit name" aria-label="Brand kit name"
              className="h-9 w-40 rounded-lg bg-black/25 px-3 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
            <button disabled={!name.trim()} className="h-9 rounded-lg bg-accent px-3 text-sm font-semibold text-[#1a1408] disabled:opacity-40">Save</button>
            <button type="button" onClick={() => setNaming(false)} className="h-9 px-1 text-xs text-text-muted hover:text-text">Cancel</button>
          </form>
        ) : (
          <>
            {mine && !creating && (
              <button type="button" onClick={() => setNaming(true)} className="hidden h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-text-muted ring-1 ring-white/12 hover:text-text sm:flex"><Plus className="h-4 w-4" /> Save as new</button>
            )}
            <button type="button" onClick={() => void save(false)} className="flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
              <Save className="h-4 w-4" /> {mine && !creating ? 'Save kit' : 'Save as kit'}
            </button>
          </>
        )}
      </div>
      {note && <p role="status" className="w-full text-right text-xs text-success">{note}</p>}
    </header>
  );
}

function CaptionsSummary() {
  const s = useStyleStore((st) => st.styles.subtitle);
  if (s.enabled === false) return <>Off</>;
  const look = CAPTION_LOOKS.find((l) => l.id === s.look_id)?.name;
  return <>{look ?? s.font_name ?? 'Captions'} · {s.font_size ?? 46}px · {s.words_per_page ? `${s.words_per_page} words at a time` : 'line by line'}</>;
}
function HeadlineSummary() {
  const t = useStyleStore((st) => st.styles.title);
  if (t.enabled === false) return <>Off</>;
  return <>{TITLE_LAYOUTS.find((l) => l.id === (t.layout ?? 'block'))?.label ?? 'Box'} · {t.font_name ?? 'Inter'} · {t.show_seconds ? `first ${t.show_seconds}s` : 'whole clip'}</>;
}
function VideoSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const layout = useClipStore((st) => st.clips[0]?.edits?.layout ?? 'standard');
  const filter = VIDEO_FILTERS.find((f) => f.id === e.video_filter)?.label;
  return <>{SHAPE[e.format] ?? e.format} · {LAYOUT_NAME[layout] ?? layout}{e.hook_card ? ' · opening card' : ''}{e.camera_style === 'punch' ? ' · punch-ins' : ''}{filter ? ` · ${filter}` : ''}</>;
}
function IntroSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const on = [e.intro_card && 'intro', e.outro_card && 'outro'].filter(Boolean);
  return <>{on.length ? `On: ${on.join(' and ')}` : 'Off'}</>;
}
function SizesSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const n = 1 + (e.extra_formats?.filter((f) => f !== e.format).length ?? 0);
  return <>{SHAPE[e.format] ?? e.format}{n > 1 ? ` + ${n - 1} more` : ''} · {1 + (e.auto_layouts?.length ?? 0)} layouts</>;
}
function SoundSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const p = useProjectStore((st) => st.currentProject);
  const draftMusic = useStyleStore((st) => st.draftMusic);
  const tracks = p ? (p.music_tracks ?? []) : draftMusic;
  const bed = MUSIC_BEDS.find((b) => b.id === e.music_bed)?.name;
  const musicLabel = tracks.length > 0
    ? `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}${tracks.length > 1 && e.music_pick !== 'one' ? ' (AI picks)' : ''}`
    : bed ? `Music: ${bed}` : 'No music';
  return <>{musicLabel}{e.sfx_broll ? ' · B-roll cut sounds' : ''}{e.sfx_auto ? ' · pops and whooshes' : ''}</>;
}
function BrandSummary() {
  const p = useProjectStore((st) => st.currentProject);
  const draftLogo = useStyleStore((st) => st.draftLogo);
  const e = useStyleStore((st) => st.styles.export);
  const logo = p ? p.logo_config : draftLogo;
  const bits = [logo?.file_id && 'logo', (e.text_labels?.length ?? 0) > 0 && `${e.text_labels!.length} text${e.text_labels!.length > 1 ? 's' : ''}`].filter(Boolean);
  return <>{bits.length ? bits.join(' · ') : 'Your logo, text on every clip'}</>;
}


/**
 * What the chosen look needs that this project doesn't have yet, as a small
 * pill ("2 to set up"). Clicking it lists each item in plain words with its
 * fix. Nothing shows when everything is set.
 */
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
        className="flex shrink-0 items-center gap-1.5 rounded-full bg-warning/12 px-2.5 py-1 text-[11px] font-medium text-warning ring-1 ring-warning/30 hover:bg-warning/20">
        <AlertTriangle className="h-3 w-3" /> {need.length} to set up
      </button>
      {open && (
        <div className="absolute inset-x-3 top-full z-30 mt-1 rounded-xl bg-panel p-3 shadow-2xl ring-1 ring-white/10">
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
