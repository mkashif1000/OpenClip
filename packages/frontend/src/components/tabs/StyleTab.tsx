import { useSidePanelWidth } from '@/lib/useSidePanelWidth';
/**
 * Templates tab: the look of every clip, in three steps.
 *
 *   1. Pick a look   the gallery: cards that play the template, filters by purpose.
 *   2. Customize     one panel, five plain groups: Captions, Headline, Video, Sound, Brand.
 *   3. Save          "Save as my template" at the bottom.
 *
 * Changes apply to every clip at once and save themselves (undo covers them).
 * Anything that belongs to one clip (its title text, word colours) is in Edit.
 */

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, Captions, Type, Clapperboard, AudioLines, Palette, SlidersHorizontal, Save, AlertTriangle, Wand2, Loader2, Flag } from 'lucide-react';
import { AudioOptions, BrollAutoOption, CaptionExtraOptions, CardOptions, FramingOptions, HeavyOptions } from '@/components/processing/ClipOptions';
import { saveCurrentAsTemplate, appliedTemplateInfo } from '@/lib/applyTemplate';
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

type GroupId = 'captions' | 'headline' | 'video' | 'sound' | 'cards' | 'brand';
/** Older links (search, "Edit style") name the old tabs: map them to the groups. */
const GROUP_OF: Record<string, GroupId> = { captions: 'captions', title: 'headline', layout: 'video', color: 'video', brand: 'brand', sound: 'sound' };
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
            <div className="flex items-center gap-2"><h2 className="min-w-0 flex-1 text-base font-semibold text-text">Pick a look</h2><SetupPill /></div>
            <p className="text-xs text-text-dim">Hover a card to see it move, click to use it on every clip. You can customize it afterwards.</p>
          </div>
        ) : (
          <div className="relative flex items-center gap-2 border-b border-white/[0.07] px-3 py-2.5">
            <button type="button" onClick={() => setMode('gallery')} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-text-muted hover:bg-white/5 hover:text-text">
              <ArrowLeft className="h-3.5 w-3.5" /> All templates
            </button>
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{creating ? 'New template' : <AppliedName prefix="Customize: " />}</h2>
            <SetupPill />
          </div>
        )}
        {creating && mode === 'customize' && (
          <p className="border-b border-white/[0.07] bg-accent/[.06] px-4 py-2 text-xs leading-5 text-text-muted">
            You’re making a new template from a plain look. Style each group below, then <span className="font-medium text-text">Save as my template</span> at the bottom. Undo brings back your previous look.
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
                <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">Extras</p><CaptionExtraOptions /></div>
              </Group>
              <Group id="headline" icon={Type} title="Headline" summary={<HeadlineSummary />} open={open.has('headline')} onToggle={toggle}>
                <TitlePanel history={history} clip={clip} />
              </Group>
              <Group id="video" icon={Clapperboard} title="Video" summary={<VideoSummary />} open={open.has('video')} onToggle={toggle}>
                <LayoutPanel history={history} clip={clip} part="video" />
                <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">Colour</p><ColorPanel history={history} /></div>
                <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">Framing</p><FramingOptions /></div>
                <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">B-roll</p><BrollAutoOption /></div>
                <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">Heavy extras (slower exports)</p><HeavyOptions /></div>
              </Group>
              <Group id="sound" icon={AudioLines} title="Sound" summary={<SoundSummary />} open={open.has('sound')} onToggle={toggle}>
                <LayoutPanel history={history} clip={clip} part="sound" />
                <div className="mt-3 border-t border-white/[0.07] pt-2"><p className="pb-1 text-xs font-semibold text-text-muted">Voice and cleanup</p><AudioOptions /></div>
              </Group>
              <Group id="cards" icon={Flag} title="Cards" summary={<CardsSummary />} open={open.has('cards')} onToggle={toggle}>
                <CardOptions />
              </Group>
              <Group id="brand" icon={Palette} title="Brand" summary={<BrandSummary />} open={open.has('brand')} onToggle={toggle}>
                <div className="space-y-6">
                  <section aria-label="Logo"><LogoPanel /></section>
                  <div className="border-t border-white/[0.07] pt-5"><BrandTextPanel /></div>
                  <section aria-label="Background music" className="border-t border-white/[0.07] pt-5"><MusicPanel onTrackSelect={() => {}} /></section>
                  <section aria-label="Fonts" className="border-t border-white/[0.07] pt-5"><FontsPanel /></section>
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
function SoundSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const bed = MUSIC_BEDS.find((b) => b.id === e.music_bed)?.name;
  return <>{bed ? `Music: ${bed}` : 'No music bed'}{e.remove_silences ? ' · silences cut' : ''}{e.clean_audio ? ' · clean voice' : ''}{e.sfx_broll ? ' · B-roll cut sounds' : ''}{e.sfx_auto ? ' · pops and whooshes' : ''}</>;
}
function CardsSummary() {
  const e = useStyleStore((st) => st.styles.export);
  const on = [e.intro_card && 'Intro card', e.outro_card && 'End card', e.fade_transitions && 'Fades'].filter(Boolean);
  return <>{on.length ? on.join(' · ') : 'Off'}</>;
}
function BrandSummary() {
  const p = useProjectStore((st) => st.currentProject);
  const e = useStyleStore((st) => st.styles.export);
  const bits = [p?.logo_config?.file_id && 'logo', (e.text_labels?.length ?? 0) > 0 && `${e.text_labels!.length} text${e.text_labels!.length > 1 ? 's' : ''}`,
    e.caption_watermark?.text && 'watermark', p?.music_tracks?.some((t) => t.selected) && 'your music'].filter(Boolean);
  return <>{bits.length ? bits.join(' · ') : 'Logo, text on the video, your music, fonts'}</>;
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
  return <>{prefix}{name ?? 'your look'}</>;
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
              {filling?.endsWith('…') ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}{filling ?? 'Fill in automatically'}</button>
            <button type="button" onClick={() => setOpen(false)} className="ml-auto text-text-dim hover:text-text">Close</button>
          </div>
        </div>
      )}
    </>
  );
}

/** Bottom of the panel: Customize (in the gallery) and Save as my template. */
function Footer({ mode, creating, onCustomize, onSaved }: { mode: 'gallery' | 'customize'; creating?: boolean; onCustomize: () => void; onSaved?: () => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const save = async () => {
    if (!name.trim()) return;
    try { const t = await saveCurrentAsTemplate(name); setNote(`Saved “${t.name}”. It’s first in the gallery.`); setName(''); setNaming(false); onSaved?.(); }
    catch { setNote('Couldn’t save. Browser storage may be full.'); }
    window.setTimeout(() => setNote(null), 4000);
  };
  return (
    <div className="border-t border-white/[0.07] px-4 py-3">
      {note && <p role="status" className="mb-2 text-xs text-success">{note}</p>}
      {naming ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name your template" aria-label="Template name"
            className="min-w-0 flex-1 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
          <button disabled={!name.trim()} className="rounded-lg bg-accent px-3.5 text-xs font-semibold text-black disabled:opacity-40">Save template</button>
          <button type="button" onClick={() => setNaming(false)} className="px-1 text-xs text-text-muted hover:text-text">Cancel</button>
        </form>
      ) : (
        <div className="flex gap-2">
          {mode === 'gallery' && (
            <button type="button" onClick={onCustomize} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-black hover:brightness-105">
              <SlidersHorizontal className="h-4 w-4" /> Customize this look
            </button>
          )}
          <button type="button" onClick={() => setNaming(true)}
            className={cn('flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium', mode === 'gallery' ? 'text-text ring-1 ring-white/15 hover:bg-white/5' : 'flex-1 bg-accent font-semibold text-black hover:brightness-105')}>
            <Save className="h-4 w-4" /> {creating ? 'Save new template' : 'Save as my template'}
          </button>
        </div>
      )}
    </div>
  );
}
