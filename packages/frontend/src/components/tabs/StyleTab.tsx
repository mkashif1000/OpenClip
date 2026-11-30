import { useSidePanelWidth } from '@/lib/useSidePanelWidth';
/**
 * Brand kit page: every setting of every clip, in three steps.
 *
 *   1. Pick a kit    the gallery: your kits and premade ones.
 *   2. Customize     plain groups in the order people think of them.
 *   3. Save          "Save as brand kit" at the bottom (or into the kit in use).
 *
 * Changes apply to every clip at once and save themselves (undo covers them).
 * Anything that belongs to one clip (its title text, word colours) is in Edit.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ChevronDown, Captions, Type, Clapperboard, AudioLines, SlidersHorizontal, Save, AlertTriangle, Loader2, ListChecks,
  Image as ImageIcon, PanelsTopLeft, Repeat, Film, CaseSensitive,
} from 'lucide-react';
import { appliedTemplateInfo } from '@/lib/applyTemplate';
import { saveBrandKit } from '@/lib/brandKit';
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
import { useStudioHistory } from '@/components/studio/useStudioHistory';
import { onNav, takeNav } from '@/lib/navigate';
import { CAPTION_LOOKS } from '@/data/captionLooks';
import { MUSIC_BEDS } from '@/data/musicBeds';
import { TITLE_LAYOUTS } from '@viral-clipper/shared/rendering/overlays';
import { VIDEO_FILTERS } from '@viral-clipper/shared/rendering/videoGrade';

type GroupId = 'captions' | 'headline' | 'intro' | 'logo' | 'video' | 'sizes' | 'auto' | 'sound' | 'fonts';
/** Older links (search, "Edit style") name the old tabs: map them to the groups. */
const GROUP_OF: Record<string, GroupId> = { captions: 'captions', title: 'headline', layout: 'video', color: 'video', brand: 'logo', sound: 'sound', sizes: 'sizes', auto: 'auto', intro: 'intro' };
const SHAPE: Record<string, string> = { match_source: '9:16', vertical_9_16: '9:16', tiktok: '9:16', instagram_reels: '9:16', portrait_4_5: '4:5', square: '1:1', horizontal: '16:9' };
const LAYOUT_NAME: Record<string, string> = { standard: 'full frame', boxed: 'framed', 'split-2h': 'stacked', gameplay: 'gameplay', pip: 'screen + face' };

export function StyleTab() {
  const clips = useClipStore((s) => s.clips);
  const firstNav = useMemo(() => takeNav('studio'), []);
  const [mode, setMode] = useState<'gallery' | 'customize'>(firstNav && firstNav !== 'templates' ? 'customize' : 'gallery');
  const [open, setOpen] = useState<Set<GroupId>>(() => new Set([GROUP_OF[firstNav ?? ''] ?? 'captions']));
  useEffect(() => onNav((w) => {
    if (!w.studio) return;
    if (w.studio === 'templates') { setMode('gallery'); return; }
    setMode('customize');
    const g = GROUP_OF[w.studio];
    if (g) setOpen((o) => new Set([...o, g]));
  }), []);
  const side = useSidePanelWidth('openclip_style_side_w', 440);
  const [clipId, setClipId] = useState<string | null>(null);
  const clip = clips.find((c) => c.clip_id === clipId) ?? clips[0] ?? null;
  const history = useStudioHistory();
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (mode === 'gallery') setCreating(false); }, [mode]);
  const toggle = (g: GroupId) => setOpen((o) => { const n = new Set(o); if (n.has(g)) n.delete(g); else n.add(g); return n; });

  return (
    <div className="studio mx-auto flex max-w-[1500px] flex-col gap-4 p-3 sm:p-4 lg:h-[calc(100dvh-57px)] lg:min-h-[560px] lg:flex-row lg:gap-6 lg:p-6">
      {/* Preview: sticky on phones so every tweak is visible while scrolling. */}
      <section aria-label="Preview"
        className="sticky top-0 z-10 -mx-3 flex flex-col bg-surface/95 px-3 pb-3 pt-1 backdrop-blur sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:min-h-0 lg:flex-1 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <p className="mb-1 text-center text-[11px] text-text-dim">Changes here apply to <span className="font-medium text-text-muted">all clips</span>. Use the arrows to preview another clip.</p>
        <div className="h-[44vh] min-h-[260px] lg:h-auto lg:min-h-0 lg:flex-1">
          <StudioPreview clips={clips} clip={clip} onClip={setClipId} history={history} />
        </div>
      </section>

      <section aria-label="Template controls" className="relative flex min-w-0 flex-col rounded-2xl bg-panel/60 ring-1 ring-white/[0.07] lg:min-h-0 lg:w-[var(--side-w)] lg:shrink-0"
        style={{ '--side-w': `${side.width}px` } as React.CSSProperties}>
        {side.handle}
        {mode === 'gallery' ? (
          <div className="relative border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2"><h2 className="min-w-0 flex-1 text-base font-semibold text-text">Brand kits</h2><SetupPill /></div>
            <p className="text-xs text-text-dim">A kit sets everything at once: captions, text, intro and outro, logo, layouts, sizes, automatic edits and music. Click one to use it.</p>
            <KitStatus className="mt-2" />
          </div>
        ) : (
          <div className="relative flex items-center gap-2 border-b border-white/[0.07] px-3 py-2.5">
            <button type="button" onClick={() => setMode('gallery')} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-text-muted hover:bg-white/5 hover:text-text">
              <ArrowLeft className="h-3.5 w-3.5" /> All kits
            </button>
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{creating ? 'New brand kit' : <AppliedName prefix="" />}</h2>
            <SetupPill />
          </div>
        )}
        {mode === 'customize' && !creating && <div className="border-b border-white/[0.07] px-4 py-2"><KitStatus /></div>}
        {creating && mode === 'customize' && (
          <p className="border-b border-white/[0.07] bg-accent/[.06] px-4 py-2 text-xs leading-5 text-text-muted">
            You’re making a new brand kit from plain settings. Set each group below, then <span className="font-medium text-text">Save as brand kit</span> at the bottom. Undo brings back your previous settings.
          </p>
        )}
        <div className="min-h-0 flex-1 p-4 lg:overflow-y-auto">
          {mode === 'gallery' ? <TemplatesPanel history={history} onCustomize={() => setMode('customize')} onNew={() => {
            // A new template starts from the plain look; the current one stays saved as it was.
            history.record('new-template');
            useStyleStore.getState().resetToDefaults();
            setCreating(true);
            setOpen(new Set(['captions']));
            setMode('customize');
          }} /> : (
            <div className="space-y-2">
              <Group id="captions" icon={Captions} title="Captions" summary={<CaptionsSummary />} open={open.has('captions')} onToggle={toggle}>
                <CaptionsPanel history={history} />
              </Group>
              <Group id="headline" icon={Type} title="Text on screen" summary={<HeadlineSummary />} open={open.has('headline')} onToggle={toggle}>
                <TitlePanel history={history} clip={clip} />
              </Group>
              <Group id="intro" icon={Film} title="Intro and outro" summary={<IntroSummary />} open={open.has('intro')} onToggle={toggle}>
                <IntroOutroPanel />
              </Group>
              <Group id="logo" icon={ImageIcon} title="Logo and watermark" summary={<BrandSummary />} open={open.has('logo')} onToggle={toggle}>
                <div className="space-y-6">
                  <section aria-label="Logo"><LogoPanel /></section>
                  <div className="border-t border-white/[0.07] pt-5"><BrandTextPanel /></div>
                </div>
              </Group>
              <Group id="video" icon={Clapperboard} title="Layout and background" summary={<VideoSummary />} open={open.has('video')} onToggle={toggle}>
                <LayoutPanel history={history} clip={clip} part="video" />
                <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">Colour</p><ColorPanel history={history} /></div>
              </Group>
              <Group id="sizes" icon={PanelsTopLeft} title="Sizes and layouts" summary={<SizesSummary />} open={open.has('sizes')} onToggle={toggle}>
                <SizesPanel />
              </Group>
              <Group id="auto" icon={Repeat} title="Automatic edits" summary={<AutoSummary />} open={open.has('auto')} onToggle={toggle}>
                <AutoEditsPanel />
              </Group>
              <Group id="sound" icon={AudioLines} title="Music and sound" summary={<SoundSummary />} open={open.has('sound')} onToggle={toggle}>
                <div className="space-y-4">
                  <section aria-label="Background music">
                    <MusicPanel onTrackSelect={() => {}} />
                    <div className="mt-2"><MusicChoice /></div>
                  </section>
                  <div className="border-t border-white/[0.07] pt-2"><LayoutPanel history={history} clip={clip} part="sound" /></div>
                </div>
              </Group>
              <Group id="fonts" icon={CaseSensitive} title="Fonts" summary="Upload your own fonts for captions and text" open={open.has('fonts')} onToggle={toggle}>
                <div className="space-y-6">
                  <FontsPanel />
                  <div className="border-t border-white/[0.07] pt-5"><BrandKitPanel existing={[]} onImported={() => {}} /></div>
                </div>
              </Group>
            </div>
          )}
        </div>
        <Footer mode={mode} creating={creating} onCustomize={() => setMode('customize')} onSaved={() => setCreating(false)} />
      </section>
    </div>
  );
}

/** One group of the Customize panel: title, a one-line summary, and its settings. */
function Group({ id, icon: Icon, title, summary, open, onToggle, children }: {
  id: GroupId; icon: React.ElementType; title: string; summary: React.ReactNode; open: boolean; onToggle: (g: GroupId) => void; children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className={cn('rounded-xl ring-1', open ? 'bg-white/[.02] ring-white/[.1]' : 'ring-white/[.07]')}>
      <button type="button" aria-expanded={open} onClick={() => onToggle(id)} className="flex w-full items-center gap-3 px-3 py-3 text-left">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[.06] text-text-muted"><Icon className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-text">{title}</span>
          <span className="block truncate text-xs text-text-dim">{summary}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-dim transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="px-3 pb-3">{children}</div>}
    </section>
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
function AutoSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const on = [e.clean_audio && 'enhance audio', e.broll && 'B-roll', e.sfx_auto && 'sound effects', e.fade_transitions && 'transitions', e.auto_zoom && 'zoom',
    e.remove_silences && 'no pauses', e.video_filter && e.video_filter !== 'none' && 'filter', e.auto_translate && 'translation'].filter(Boolean);
  return <>{on.length ? on.join(' · ') : 'None on'}</>;
}
function SoundSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const bed = MUSIC_BEDS.find((b) => b.id === e.music_bed)?.name;
  return <>{bed ? `Music: ${bed}` : 'No music bed'}{e.sfx_broll ? ' · B-roll cut sounds' : ''}{e.sfx_auto ? ' · pops and whooshes' : ''}</>;
}
function BrandSummary() {
  const p = useProjectStore((st) => st.currentProject);
  const e = useStyleStore((st) => st.styles.export);
  const bits = [p?.logo_config?.file_id && 'logo', (e.text_labels?.length ?? 0) > 0 && `${e.text_labels!.length} text${e.text_labels!.length > 1 ? 's' : ''}`,
    e.caption_watermark?.text && 'watermark'].filter(Boolean);
  return <>{bits.length ? bits.join(' · ') : 'Your logo, a watermark, text on every clip'}</>;
}

function AppliedName({ prefix }: { prefix: string }) {
  const applied = useStyleStore((s) => s.styles.export.applied_template);
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const load = () => { void appliedTemplateInfo().then((i) => setName(i?.name ?? null)); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, [applied]);
  return <>{prefix}{name ?? 'Your settings'}</>;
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

/** Bottom of the panel: Customize (in the gallery) and Save as brand kit. */
function Footer({ mode, creating, onCustomize, onSaved }: { mode: 'gallery' | 'customize'; creating?: boolean; onCustomize: () => void; onSaved?: () => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim()) return;
    try { const t = await saveBrandKit(name); setNote(`Saved “${t.name}”. It’s first in your kits.`); setName(''); setNaming(false); onSaved?.(); }
    catch { setNote('Couldn’t save. Browser storage may be full.'); }
    window.setTimeout(() => setNote(null), 4000);
  };
  return (
    <div className="border-t border-white/[0.07] px-4 py-3">
      {note && <p role="status" className="mb-2 text-xs text-success">{note}</p>}
      {naming ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name your brand kit" aria-label="Brand kit name"
            className="min-w-0 flex-1 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
          <button disabled={!name.trim()} className="rounded-lg bg-accent px-3.5 text-xs font-semibold text-black disabled:opacity-40">Save kit</button>
          <button type="button" onClick={() => setNaming(false)} className="px-1 text-xs text-text-muted hover:text-text">Cancel</button>
        </form>
      ) : (
        <div className="flex gap-2">
          {mode === 'gallery' && (
            <button type="button" onClick={onCustomize} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-black hover:brightness-105">
              <SlidersHorizontal className="h-4 w-4" /> Customize this kit
            </button>
          )}
          <button type="button" onClick={() => setNaming(true)}
            className={cn('flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium', mode === 'gallery' ? 'text-text ring-1 ring-white/15 hover:bg-white/5' : 'flex-1 bg-accent font-semibold text-black hover:brightness-105')}>
            <Save className="h-4 w-4" /> {creating ? 'Save new kit' : 'Save as brand kit'}
          </button>
        </div>
      )}
    </div>
  );
}
