import { useMemo, useState, type ReactNode } from 'react';
import { Search, Trash2, Bookmark, Bold, Italic, Pencil, ChevronLeft, Plus } from 'lucide-react';
import { useFavorites } from '@/lib/favorites';
import { useStyleStore } from '@/stores/styleStore';
import { CAPTION_LOOKS, LOOK_BASE, LOOK_CATEGORIES, type CaptionLook, type LookCategory } from '@/data/captionLooks';
import { SAVED_SUBTITLE_KEY, readSubtitleLooks } from '@/data/subtitleLooks';
import { NumberControl, FontControl, Toggle } from '@/components/styles/EditorControls';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';
import type { SubtitleStyle } from '@/types';
import type { EmphasisLookConfig } from '@viral-clipper/shared/rendering/subtitleConfig';
import { LookThumb } from './LookThumb';
import { ColorField, Section, Segmented } from './controls';
import type { StudioHistory } from './useStudioHistory';

const THUMB_BG = ['#2c3440', '#3a2f2a', '#25332c', '#332a3a'];

/** Where a caption block sits: % of the frame height above the bottom edge. */
const POSITIONS = [
  { value: 'bottom', label: 'Bottom', pct: 11 },
  { value: 'lower', label: 'Lower third', pct: 24 },
  { value: 'middle', label: 'Middle', pct: 45 },
  { value: 'top', label: 'Top', pct: 72 },
] as const;

/**
 * `presetsFirst` (the editor's side panel): a switch, then only the preset
 * tiles; "Edit" opens the detailed settings, with a Back button to the tiles.
 * `studioGrid` (Brand Kit center panel): Reap-inspired spacious 3–4 column
 * preset grid with Enable captions + Edit caption style toggle.
 */
export function CaptionsPanel({
  history,
  presetsFirst = false,
  studioGrid = false,
  hideSwitch = false,
}: {
  history: StudioHistory;
  presetsFirst?: boolean;
  /** The page shows its own on/off switch (setup page). */
  hideSwitch?: boolean;
  studioGrid?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const sub = useStyleStore((s) => s.styles.subtitle);
  const setSubtitleStyle = useStyleStore((s) => s.setSubtitleStyle);
  const [cat, setCat] = useState<LookCategory | 'All' | 'Reap' | 'Saved' | 'Favourites'>('All');
  const [favs, toggleFav] = useFavorites('openclip:fav-caption-looks');
  const [query, setQuery] = useState('');
  const [hover, setHover] = useState<string | null>(null);
  const [saved, setSaved] = useState(readSubtitleLooks);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');

  const set = (patch: Partial<SubtitleStyle>, key = Object.keys(patch).join()) => {
    history.record(`sub:${key}`);
    setSubtitleStyle(patch);
  };
  // Animation controls only exist for "look" captions: switching to one
  // upgrades a classic style in place (keeping its fonts and colours).
  const setLook = (patch: Partial<SubtitleStyle>) => {
    if (sub.preset === 'look') { set(patch); return; }
    const upgrade: Partial<SubtitleStyle> = {};
    for (const k of ['words_per_page', 'reveal', 'entrance', 'active_style', 'active_scale'] as const) {
      if (sub[k] === undefined) (upgrade as Record<string, unknown>)[k] = LOOK_BASE[k];
    }
    if (sub.preset === 'box') upgrade.active_style = 'box';
    else if (sub.preset === 'plain' || sub.preset === 'minimal') upgrade.active_style = 'none';
    else if (sub.preset === 'pop') upgrade.active_scale = 1.15;
    else if (sub.preset === 'word') upgrade.words_per_page = 1;
    if (sub.preset === 'minimal') { upgrade.bg_opacity = sub.bg_opacity ?? 0.55; upgrade.words_per_page = 0; }
    set({ ...upgrade, ...patch, preset: 'look' }, Object.keys(patch).join());
  };

  const looks: CaptionLook[] = useMemo(() => {
    const mine = saved.map((l) => ({ id: l.id, name: l.name, category: 'Saved' as unknown as LookCategory, style: l.style }));
    const all = [...CAPTION_LOOKS, ...mine];
    const pool = cat === 'Saved' ? mine
      : cat === 'All' ? all
      : cat === 'Reap' ? CAPTION_LOOKS.filter((l) => l.reap)
      : cat === 'Favourites' ? all.filter((l) => favs.has(l.id))
      : CAPTION_LOOKS.filter((l) => l.category === cat);
    const q = query.trim().toLowerCase();
    const hits = q ? pool.filter((l) => l.name.toLowerCase().includes(q)) : pool;
    // Starred styles first, otherwise keep the gallery order.
    return hits.map((l, i) => ({ l, i })).sort((a, b) => Number(favs.has(b.l.id)) - Number(favs.has(a.l.id)) || a.i - b.i).map((x) => x.l);
  }, [cat, query, saved, favs]);

  const choose = (look: CaptionLook) => {
    history.record(`look:${look.id}`);
    // Keep where the user put the captions; take everything else from the look.
    // A look without stand-out words clears the ones from the last look (the store merges).
    setSubtitleStyle({ emphasis: undefined, emphasis_scale: undefined, emphasis_looks: undefined, broll_captions: undefined,
      ...look.style, margin_v: sub.margin_v ?? look.style.margin_v, position_x: sub.position_x ?? 50,
      keyword_color: sub.keyword_color ?? look.style.keyword_color, speaker2_color: sub.speaker2_color ?? look.style.speaker2_color });
  };
  const saveCurrent = () => {
    if (!name.trim()) return;
    const next = [...saved, { id: crypto.randomUUID(), name: name.trim(), category: 'Saved' as const, style: { ...sub } }];
    try { localStorage.setItem(SAVED_SUBTITLE_KEY, JSON.stringify(next)); } catch { /* storage full */ }
    setSaved(next); setNaming(false); setName(''); setCat('Saved');
  };
  const removeSaved = (id: string) => {
    const next = saved.filter((l) => l.id !== id);
    try { localStorage.setItem(SAVED_SUBTITLE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    setSaved(next);
  };

  const isLook = sub.preset === 'look';
  const posPct = Math.round(((sub.margin_v ?? 120) / 1080) * 100);
  const nearest = POSITIONS.reduce((a, b) => (Math.abs(b.pct - posPct) < Math.abs(a.pct - posPct) ? b : a));
  const activeLookId = sub.look_id;
  const activeLook = activeLookId ? [...CAPTION_LOOKS, ...saved].find((l) => l.id === activeLookId) : undefined;
  // The look's own fields differ from what's on now (keeps position and colours you set aside).
  const edited = !!activeLook && Object.entries(activeLook.style).some(([k, v]) =>
    !['margin_v', 'position_x', 'keyword_color', 'speaker2_color', 'look_id'].includes(k) && JSON.stringify((sub as unknown as Record<string, unknown>)[k]) !== JSON.stringify(v));

  // The style in use is the first card: the preset itself, or a card of the captions as they are now
  // when they were changed from it or never came from one.
  const ownCard: CaptionLook | null = sub.enabled !== false && (!activeLook || edited)
    ? { id: IN_USE_ID, name: activeLook ? `${activeLook.name}, changed` : 'Your own style', category: (activeLook?.category ?? CAPTION_LOOKS[0].category) as LookCategory, style: sub }
    : null;
  const isActive = (l: CaptionLook) => l.id === IN_USE_ID || (!ownCard && !!activeLookId && activeLookId === l.id);
  const inUseFirst = (list: CaptionLook[]): CaptionLook[] => (ownCard ? [ownCard, ...list]
    : list.map((l, i) => ({ l, i })).sort((a, b) => Number(isActive(b.l)) - Number(isActive(a.l)) || a.i - b.i).map((x) => x.l));
  const pick = (l: CaptionLook) => { if (l.id === IN_USE_ID) return; choose(l); if (sub.enabled === false) set({ enabled: true }); };
  const shown = query.trim() ? looks : inUseFirst(looks);

  const adjustSections = (
    <>
      {/* Adjust */}
      <div className="pt-4">
        <Section title="Text">
          <FontControl label="Font" value={sub.font_name} onChange={(v) => set({ font_name: v })} />
          <NumberControl label="Size" value={sub.font_size ?? 62} min={20} max={160} unit="px" onChange={(v) => set({ font_size: v })} />
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Segmented label="Case" value={sub.text_case ?? 'upper'} onChange={(v) => set({ text_case: v })}
                options={[{ value: 'upper', label: 'AA', title: 'Upper case' }, { value: 'original', label: 'Aa', title: 'As spoken' }, { value: 'lower', label: 'aa', title: 'Lower case' }]} />
            </div>
            <button type="button" aria-pressed={sub.bold} aria-label="Bold" onClick={() => set({ bold: !sub.bold })}
              className={cn('flex h-[34px] w-9 items-center justify-center rounded-lg ring-1', sub.bold ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10')}><Bold className="h-4 w-4" /></button>
            <button type="button" aria-pressed={!!sub.italic} aria-label="Italic" onClick={() => set({ italic: !sub.italic })}
              className={cn('flex h-[34px] w-9 items-center justify-center rounded-lg ring-1', sub.italic ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10')}><Italic className="h-4 w-4" /></button>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
            <ColorField label="Text" value={sub.primary_color} onChange={(v) => set({ primary_color: v })} />
            <ColorField label="Highlight" value={sub.highlight_color} onChange={(v) => set({ highlight_color: v })} />
            <ColorField label="Outline" value={sub.outline_color} onChange={(v) => set({ outline_color: v })} />
            <ColorField label="Keywords" value={sub.keyword_color ?? '#4ADE80'} onChange={(v) => set({ keyword_color: v })} />
            <ColorField label="Second speaker" value={sub.speaker2_color ?? '#7DD3FC'} onChange={(v) => set({ speaker2_color: v })} />
            {(sub.active_style === 'box' || sub.preset === 'box') && <ColorField label="Text on box" value={sub.active_text_color ?? '#FFFFFF'} onChange={(v) => set({ active_text_color: v })} />}
          </div>
          <NumberControl label="Outline thickness" value={sub.outline_width} min={0} max={16} step={0.5} unit="px" onChange={(v) => set({ outline_width: v })} />
        </Section>

        <Section title="Animation" hint={isLook ? undefined : 'Classic style: changing these switches it to an animated style'}>
          <Segmented label="Words on screen" value={sub.words_per_page ?? (isLook ? 3 : 0)} onChange={(v) => setLook({ words_per_page: v })}
            options={[{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }, { value: 4, label: '4' }, { value: 5, label: '5' }, { value: 0, label: 'Line' }]} />
          <Segmented label="Show words" value={sub.reveal ?? 'page'} onChange={(v) => setLook({ reveal: v })}
            options={[{ value: 'page', label: 'All at once' }, { value: 'word', label: 'As they’re spoken' }]} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-xs text-text-muted">Entrance animation</p>
              <Select ariaLabel="Entrance" className="w-full" value={(sub.entrance ?? 'none') as string}
                onChange={(v) => setLook({ entrance: v as SubtitleStyle['entrance'] })}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'pop', label: 'Pop' },
                  { value: 'bounce', label: 'Bounce' },
                  { value: 'rise', label: 'Rise' },
                  { value: 'fade', label: 'Fade' },
                  { value: 'zoom', label: 'Zoom' },
                  { value: 'drop', label: 'Drop' },
                  { value: 'blur', label: 'Blur' },
                  { value: 'blurpop', label: 'Snap (blur pop)' },
                ]} />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-text-muted">Spoken word style</p>
              <Select ariaLabel="Spoken word" className="w-full" value={(sub.active_style ?? 'color') as string}
                onChange={(v) => setLook({ active_style: v as SubtitleStyle['active_style'] })}
                options={[
                  { value: 'none', label: 'Plain' },
                  { value: 'color', label: 'Colour highlight' },
                  { value: 'box', label: 'Highlight box' },
                  { value: 'underline', label: 'Underline' },
                  { value: 'fill', label: 'Karaoke fill' },
                  { value: 'glow', label: 'Glow' },
                ]} />
            </div>
          </div>
          <NumberControl label="Spoken word size" value={Math.round((sub.active_scale ?? 1) * 100)} min={100} max={135} unit="%" onChange={(v) => setLook({ active_scale: v / 100 })} />
          {sub.reveal !== 'word' && (
            <NumberControl label="Upcoming words" value={Math.round((sub.upcoming_opacity ?? 1) * 100)} min={15} max={100} step={5} unit="%"
              onChange={(v) => setLook({ upcoming_opacity: v >= 100 ? undefined : v / 100 })} />
          )}
        </Section>

        {(sub.preset ?? 'look') === 'look' && <Section title="Stand-out words" hint="Chosen words get a bigger look of their own, on their own row">
          <Segmented label="Which words" value={sub.emphasis ?? 'none'} onChange={(v) => setLook({ emphasis: v === 'none' ? undefined : v, ...(v !== 'none' && !sub.emphasis_looks?.length ? { emphasis_looks: [{ bold: true }] } : {}) })}
            options={[{ value: 'none', label: 'Off' }, { value: 'keyword', label: 'Keywords', title: 'The words the AI marked, and numbers; otherwise the longest word' }, { value: 'last', label: 'Last', title: 'The last word of each caption' }, { value: 'longest', label: 'Longest', title: 'The longest word of each caption' }]} />
          {sub.emphasis && sub.emphasis !== 'none' && (
            <>
              <NumberControl label="Stand-out size" value={Math.round((sub.emphasis_scale ?? 1.8) * 100)} min={110} max={260} step={5} unit="%" onChange={(v) => set({ emphasis_scale: v / 100 })} />
              <Segmented label="Rows line up" value={sub.text_align ?? 'center'} onChange={(v) => set({ text_align: v })}
                options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
              <div className="space-y-2">
                <p className="text-xs text-text-muted">Stand-out looks{(sub.emphasis_looks?.length ?? 0) > 1 ? ': each caption uses one of them in turn' : ''}</p>
                {(sub.emphasis_looks ?? []).map((l, i) => {
                  const looksNow = sub.emphasis_looks ?? [];
                  const put = (patch: Partial<EmphasisLookConfig>) => set({ emphasis_looks: looksNow.map((x, k) => (k === i ? { ...x, ...patch } : x)) }, `emphasis_looks.${i}`);
                  return (
                    <div key={i} className="space-y-2.5 border-l-2 border-white/10 pl-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-text">Look {i + 1}</span>
                        {looksNow.length > 1 && (
                          <button type="button" aria-label={`Remove look ${i + 1}`} onClick={() => set({ emphasis_looks: looksNow.filter((_, k) => k !== i) })}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-text-muted hover:bg-white/[0.06] hover:text-error"><Trash2 className="h-3.5 w-3.5" /></button>
                        )}
                      </div>
                      <FontControl label="Font" value={l.font_name || sub.font_name} onChange={(v) => put({ font_name: v })} />
                      <div className="flex items-end gap-2">
                        <div className="flex-1">
                          <Segmented label="Case" value={l.text_case ?? sub.text_case ?? 'upper'} onChange={(v) => put({ text_case: v })}
                            options={[{ value: 'upper', label: 'AA', title: 'Upper case' }, { value: 'original', label: 'Aa', title: 'As spoken' }, { value: 'lower', label: 'aa', title: 'Lower case' }]} />
                        </div>
                        <button type="button" aria-pressed={l.bold ?? true} aria-label={`Bold, look ${i + 1}`} onClick={() => put({ bold: !(l.bold ?? true) })}
                          className={cn('flex h-[34px] w-9 items-center justify-center rounded-lg ring-1', (l.bold ?? true) ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10')}><Bold className="h-4 w-4" /></button>
                        <button type="button" aria-pressed={!!l.italic} aria-label={`Italic, look ${i + 1}`} onClick={() => put({ italic: !l.italic })}
                          className={cn('flex h-[34px] w-9 items-center justify-center rounded-lg ring-1', l.italic ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10')}><Italic className="h-4 w-4" /></button>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-3">
                        <ColorField label="Colour" value={l.color ?? sub.primary_color} onChange={(v) => put({ color: v })} />
                        <NumberControl label="Size" value={Math.round((l.scale ?? sub.emphasis_scale ?? 1.8) * 100)} min={110} max={260} step={5} unit="%" onChange={(v) => put({ scale: v / 100 })} />
                      </div>
                    </div>
                  );
                })}
                {(sub.emphasis_looks?.length ?? 0) < 4 && (
                  <button type="button" onClick={() => set({ emphasis_looks: [...(sub.emphasis_looks ?? []), { bold: true }] })}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-text-muted ring-1 ring-white/10 hover:text-text">
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a look
                  </button>
                )}
              </div>
            </>
          )}
          <Segmented label="Captions over B-roll" value={sub.broll_captions ?? 'same'} onChange={(v) => setLook({ broll_captions: v === 'same' ? undefined : v })}
            options={[{ value: 'same', label: 'Same as the rest' }, { value: 'plain', label: 'Small subtitles', title: 'While full-screen B-roll shows: the whole line, small, no stand-out words' }]} />
        </Section>}

        <Section title="Position">
          <Segmented label="Place" value={nearest.value} onChange={(v) => set({ margin_v: Math.round((POSITIONS.find((p) => p.value === v)!.pct / 100) * 1080) }, 'margin_v')}
            options={POSITIONS.map((p) => ({ value: p.value, label: p.label }))} size="sm" />
          <NumberControl label="Height from bottom" value={posPct} min={2} max={90} unit="%" onChange={(v) => set({ margin_v: Math.round((v / 100) * 1080) })} />
          <NumberControl label="Width" value={sub.max_width ?? 80} min={30} max={100} unit="%" onChange={(v) => set({ max_width: v })} />
          <NumberControl label="Left / right" value={sub.position_x ?? 50} min={10} max={90} unit="%" onChange={(v) => set({ position_x: v })} />
        </Section>

        <Section title="Effects" closed advanced>
          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
            <ColorField label="Shadow" value={sub.shadow_color ?? '#000000'} onChange={(v) => set({ shadow_color: v })} />
            <ColorField label="Glow" value={sub.glow_color ?? '#FFFFFF'} onChange={(v) => setLook({ glow_color: v })} />
            <ColorField label="Second outline" value={sub.outline2_color ?? '#000000'} onChange={(v) => setLook({ outline2_color: v })} />
            <ColorField label="Gradient to" value={sub.gradient_to ?? sub.primary_color} onChange={(v) => setLook({ gradient_to: v })} />
          </div>
          <NumberControl label="Shadow blur" value={sub.shadow_blur ?? 0} min={0} max={40} unit="px" onChange={(v) => set({ shadow_blur: v })} />
          <NumberControl label="Shadow drop" value={sub.shadow_y ?? 0} min={-20} max={20} unit="px" onChange={(v) => set({ shadow_y: v, shadow_x: sub.shadow_x ?? 0 })} />
          <NumberControl label="Glow strength" value={sub.glow_blur ?? 0} min={0} max={40} unit="px" onChange={(v) => setLook({ glow_blur: v })} />
          <NumberControl label="Second outline" value={sub.outline2_width ?? 0} min={0} max={16} unit="px" onChange={(v) => setLook({ outline2_width: v })} />
          {sub.gradient_to && <button type="button" className="text-xs text-text-muted underline underline-offset-2 hover:text-text" onClick={() => setLook({ gradient_to: undefined })}>Remove gradient</button>}
          <NumberControl label="Tilt" value={sub.tilt ?? 0} min={0} max={10} unit="°" onChange={(v) => setLook({ tilt: v })} />
          <NumberControl label="Letter spacing" value={sub.letter_spacing ?? 0} min={-2} max={12} step={0.5} unit="px" onChange={(v) => set({ letter_spacing: v })} />
          <NumberControl label="Line spacing" value={sub.line_height ?? 1.15} min={0.8} max={2} step={0.05} unit="×" onChange={(v) => set({ line_height: v })} />
        </Section>

        <Section title="Background" closed advanced>
          <Segmented label="Background" value={sub.word_bg ? 'word' : (sub.bg_opacity ?? 0) > 0 ? 'bar' : 'none'}
            onChange={(v) => v === 'word' ? setLook({ word_bg: true, bg_opacity: Math.max(sub.bg_opacity ?? 0, 0.9) })
              : set({ word_bg: false, bg_opacity: v === 'bar' ? Math.max(sub.bg_opacity ?? 0, 0.6) : 0 }, 'bg')}
            options={[{ value: 'none', label: 'None' }, { value: 'bar', label: 'Bar' }, { value: 'word', label: 'Each word' }]} />
          {(sub.bg_opacity ?? 0) > 0 && <>
            <ColorField label="Background colour" value={sub.bg_color ?? '#000000'} onChange={(v) => set({ bg_color: v })} />
            <NumberControl label="Opacity" value={Math.round((sub.bg_opacity ?? 0) * 100)} min={5} max={100} unit="%" onChange={(v) => set({ bg_opacity: v / 100 })} />
            <NumberControl label="Padding" value={sub.bg_padding ?? 14} min={0} max={50} unit="px" onChange={(v) => set({ bg_padding: v })} />
            <NumberControl label="Corners" value={sub.bg_radius ?? 10} min={0} max={50} unit="px" onChange={(v) => set({ bg_radius: v })} />
          </>}
        </Section>
      </div>
    </>
  );

  if (studioGrid) {
    const on = sub.enabled !== false;
    if (editing) {
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-3">
            <div className="flex items-center gap-2.5">
              <button type="button" onClick={() => setEditing(false)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-panel-light px-2.5 text-xs font-medium text-text ring-1 ring-white/10 hover:ring-white/25">
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /> Back
              </button>
              <h3 className="text-sm font-semibold text-text">Editing caption style</h3>
            </div>
            <button type="button" onClick={() => setNaming((v) => !v)} title="Save the current captions as a style"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted ring-1 ring-white/10 hover:bg-white/[0.04] hover:text-text">
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> Save style
            </button>
          </div>
          {naming && (
            <form onSubmit={(e) => { e.preventDefault(); saveCurrent(); setEditing(false); }} className="flex gap-2">
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this style" aria-label="Style name"
                className="min-w-0 flex-1 rounded-lg bg-input px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
              <button disabled={!name.trim()} className="rounded-lg bg-accent px-3 text-xs font-semibold text-[#1a1408] disabled:opacity-40">Save</button>
            </form>
          )}
          <div className="-mt-4">{adjustSections}</div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <label className="relative flex cursor-pointer items-center gap-2.5">
            <input type="checkbox" role="switch" aria-label="Enable captions" checked={on} onChange={(e) => set({ enabled: e.target.checked })} className="peer sr-only" />
            <span aria-hidden className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent', on ? 'bg-accent' : 'bg-white/15')}>
              <span className={cn('absolute top-0.5 h-5 w-5 rounded-full shadow transition-transform', on ? 'translate-x-[22px] bg-[#16181d]' : 'translate-x-0.5 bg-white')} />
            </span>
            <span className="text-sm font-medium text-text">Enable captions</span>
          </label>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setNaming((v) => !v)} title="Save the current captions as a style"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-text-muted ring-1 ring-white/10 transition hover:bg-white/[0.05] hover:text-text">
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> Save style
            </button>
            <button type="button" onClick={() => setEditing(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-panel-light px-3 text-xs font-semibold text-text ring-1 ring-white/12 transition hover:ring-accent/60">
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit caption style
            </button>
          </div>
        </div>

        {naming && (
          <form onSubmit={(e) => { e.preventDefault(); saveCurrent(); }} className="flex gap-2 rounded-xl bg-black/20 p-2.5 ring-1 ring-white/[0.08]">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this style" aria-label="Style name"
              className="min-w-0 flex-1 rounded-lg bg-input px-3 py-1.5 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
            <button disabled={!name.trim()} className="rounded-lg bg-accent px-3.5 text-xs font-semibold text-[#1a1408] disabled:opacity-40">Save</button>
          </form>
        )}


        <fieldset disabled={!on} aria-label="Caption styles" className={cn('m-0 min-w-0 space-y-4 border-0 p-0 transition-opacity', !on && 'opacity-40')}>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-[160px] flex-1 items-center gap-2 rounded-lg bg-black/25 px-3 py-2 ring-1 ring-white/[0.08] focus-within:ring-accent">
            <Search className="h-3.5 w-3.5 text-text-dim" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search caption styles" aria-label="Search caption styles"
              className="min-w-0 flex-1 bg-transparent text-xs text-text outline-none placeholder:text-text-dim" />
          </label>
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Style categories">
            {(['All', 'Reap', ...(favs.size ? ['Favourites' as const] : []), ...LOOK_CATEGORIES, 'Saved'] as const).map((c) => (
              <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                className={cn('shrink-0 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                  cat === c ? 'bg-accent text-[#1a1408]' : 'bg-white/[0.04] text-text-muted hover:bg-white/[0.08] hover:text-text')}>
                {c === 'Saved' ? `Yours${saved.length ? ` ${saved.length}` : ''}` : c === 'Favourites' ? `Favourites ${favs.size}` : c}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {shown.map((l) => {
            const active = isActive(l);
            return (
              <div key={l.id} className="group relative min-w-0">
                {active && <InUseBadge />}
                <button type="button" onClick={() => pick(l)} aria-pressed={active} aria-label={`Use caption style ${l.name}`}
                  onMouseEnter={() => setHover(l.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(l.id)} onBlur={() => setHover(null)}
                  className={cn(
                    'flex w-full flex-col overflow-hidden rounded-xl bg-black/25 p-1.5 text-left ring-1 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    active ? 'bg-accent/[0.07] ring-2 ring-accent' : 'ring-white/[0.08] hover:bg-white/[0.04] hover:ring-white/25',
                  )}>
                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg bg-[#232732]">
                    <div className="absolute inset-x-0 top-1/2 -translate-y-1/2">
                      <LookThumb style={l.style} playing={hover === l.id} background="transparent" />
                    </div>
                  </div>
                  <span className={cn('mt-1.5 block truncate px-1 text-xs font-medium', active ? 'text-text' : 'text-text-muted')}>{l.name}</span>
                </button>
                {l.id !== IN_USE_ID && <FavStar on={favs.has(l.id)} name={l.name} onToggle={() => toggleFav(l.id)} />}
                {(l.category as string) === 'Saved' && (
                  <button type="button" onClick={() => removeSaved(l.id)} aria-label={`Delete ${l.name}`}
                    className="absolute right-2 top-2 rounded-md bg-black/70 p-1 text-white/80 opacity-0 hover:text-error group-hover:opacity-100 focus:opacity-100">
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {!looks.length && (
          <p className="py-8 text-center text-xs text-text-dim">{cat === 'Saved' ? 'Styles you save appear here. Click Edit caption style to customise, then Save style.' : cat === 'Favourites' ? 'Bookmark a style to keep it here.' : 'No style by that name.'}</p>
        )}
        </fieldset>
      </div>
    );
  }

  if (presetsFirst) {
    const on = sub.enabled !== false;
    const switchRow = (
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-text">Captions</span>
        <button type="button" role="switch" aria-checked={on} aria-label="Show captions" onClick={() => set({ enabled: !on })}
          className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
            on ? 'bg-accent' : 'bg-panel-light ring-1 ring-border-light')}>
          <span aria-hidden="true" className={cn('absolute left-0 top-0.5 h-5 w-5 rounded-full shadow transition-transform', on ? 'translate-x-[22px] bg-black' : 'translate-x-0.5 bg-text-muted')} />
        </button>
      </div>
    );
    if (editing) {
      return (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => setEditing(false)}
              className="-ml-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text">
              <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Presets
            </button>
            <button type="button" onClick={() => setNaming((v) => !v)} title="Save these settings as a preset"
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-text-muted ring-1 ring-border hover:text-text">
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> Save as preset
            </button>
          </div>
          {naming && (
            <form onSubmit={(e) => { e.preventDefault(); saveCurrent(); setEditing(false); }} className="flex gap-2">
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this preset" aria-label="Preset name"
                className="min-w-0 flex-1 rounded-lg bg-input px-3 py-2 text-[13px] text-text outline-none ring-1 ring-border focus:ring-accent" />
              <button disabled={!name.trim()} className="rounded-lg bg-accent px-3 text-xs font-semibold text-black disabled:opacity-40">Save</button>
            </form>
          )}
          {!hideSwitch && switchRow}
          <div className="-mt-4">{adjustSections}</div>
        </div>
      );
    }
    const all = [...CAPTION_LOOKS, ...saved.map((l) => ({ id: l.id, name: l.name, category: 'Saved' as unknown as LookCategory, style: l.style }))];
    // The style in use comes first (the setup page and the editor's presets).
    const ordered = inUseFirst(all);
    return (
      <div className="space-y-4">
        {!hideSwitch && switchRow}
        {!hideSwitch && <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-text-muted">Presets</span>
          <button type="button" onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-panel-light px-3 py-1.5 text-xs font-semibold text-text ring-1 ring-border hover:ring-border-light">
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit
          </button>
        </div>}
        <div className={cn('caption-preset-grid grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1.5', !on && 'opacity-50')}>
          {ordered.map((l, i) => {
            const active = isActive(l);
            return (
              <div key={l.id} className="group relative min-w-0">
                {active && <InUseBadge />}
                <button type="button" onClick={() => pick(l)} aria-pressed={active} aria-label={`Use caption preset ${l.name}`}
                  onMouseEnter={() => setHover(l.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(l.id)} onBlur={() => setHover(null)}
                  className={cn('block w-full overflow-hidden rounded-xl bg-panel text-left ring-1 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    active ? 'ring-2 ring-accent' : 'ring-border hover:ring-border-light')}>
                  <div className="relative aspect-[2/1] overflow-hidden">
                    <div className="absolute inset-x-0 top-1/2 -translate-y-1/2"><LookThumb style={l.style} playing={hover === l.id} background={THUMB_BG[i % THUMB_BG.length]} /></div>
                  </div>
                  <span className={cn('block truncate bg-black/20 px-2.5 py-2 text-xs font-medium', active ? 'text-text' : 'text-text-muted')}>{l.name}</span>
                </button>
                {(l.category as string) === 'Saved' && (
                  <button type="button" onClick={() => removeSaved(l.id)} aria-label={`Delete ${l.name}`}
                    className="absolute right-1.5 top-1.5 rounded-md bg-black/60 p-1 text-white/80 opacity-0 hover:text-error group-hover:opacity-100 focus:opacity-100">
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <Toggle label="Show captions" checked={sub.enabled !== false} onChange={(v) => set({ enabled: v })} />

      {/* Library */}
      <div className="pt-3">
      <Section title="Caption styles" hint={looks.find((l) => l.id === activeLookId)?.name ?? 'Pick a look; fine-tune below'}>
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-black/25 px-3 py-2 ring-1 ring-white/[0.08] focus-within:ring-accent">
            <Search className="h-3.5 w-3.5 text-text-dim" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search styles" aria-label="Search caption styles"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-dim" />
          </label>
          <button type="button" onClick={() => setNaming((v) => !v)} title="Save the current captions as a style"
            className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-text-muted ring-1 ring-white/10 hover:text-text">
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" /> Save style
          </button>
        </div>
        {naming && (
          <form onSubmit={(e) => { e.preventDefault(); saveCurrent(); }} className="flex gap-2">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this style" aria-label="Style name"
              className="min-w-0 flex-1 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
            <button disabled={!name.trim()} className="rounded-lg bg-white px-3 text-xs font-semibold text-black disabled:opacity-40">Save</button>
          </form>
        )}
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" role="tablist" aria-label="Style categories">
          {(['All', 'Reap', ...(favs.size ? ['Favourites' as const] : []), ...LOOK_CATEGORIES, 'Saved'] as const).map((c) => (
            <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
              className={cn('shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition-colors',
                cat === c ? 'bg-white text-black' : 'text-text-muted hover:bg-white/[0.06] hover:text-text')}>
              {c === 'Saved' ? `Yours${saved.length ? ` ${saved.length}` : ''}` : c === 'Favourites' ? `Favourites ${favs.size}` : c}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(78px,1fr))] gap-1.5">
          {shown.map((l, i) => {
            const active = isActive(l);
            return (
              <div key={l.id} className="group relative min-w-0">
                {active && <InUseBadge />}
                <button type="button" onClick={() => pick(l)} aria-pressed={active} aria-label={`Use caption style ${l.name}`}
                  onMouseEnter={() => setHover(l.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(l.id)} onBlur={() => setHover(null)}
                  className={cn('block w-full overflow-hidden rounded-lg text-left ring-1 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    active ? 'ring-2 ring-accent' : 'ring-white/[0.08] hover:ring-white/25')}>
                  <LookThumb style={l.style} playing={hover === l.id} background={THUMB_BG[i % THUMB_BG.length]} />
                  <span className={cn('block truncate px-1.5 py-1 text-[10px] font-medium', active ? 'text-text' : 'text-text-muted')}>{l.name}</span>
                </button>
                {l.id !== IN_USE_ID && <FavStar on={favs.has(l.id)} name={l.name} onToggle={() => toggleFav(l.id)} />}
                {(l.category as string) === 'Saved' && (
                  <button type="button" onClick={() => removeSaved(l.id)} aria-label={`Delete ${l.name}`}
                    className="absolute right-1.5 top-1.5 rounded-md bg-black/60 p-1 text-white/80 opacity-0 hover:text-error group-hover:opacity-100 focus:opacity-100">
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {!looks.length && (
          <p className="py-6 text-center text-xs text-text-dim">{cat === 'Saved' ? 'Styles you save appear here. Adjust the captions, then choose Save style.' : cat === 'Favourites' ? 'Bookmark a style to keep it here.' : 'No style by that name.'}</p>
        )}
      </div>
      </Section>
      </div>

      {adjustSections}
    </div>
  );
}

/** Bookmark in the corner of a style card: always shown when saved, on hover otherwise. */
export function FavStar({ on, name, onToggle }: { on: boolean; name: string; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-pressed={on} aria-label={on ? `Remove ${name} from favourites` : `Add ${name} to favourites`}
      title={on ? 'Remove from favourites' : 'Add to favourites'}
      className={cn('absolute left-1.5 top-1.5 rounded-md bg-black/60 p-1 transition-opacity focus:opacity-100',
        on ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-70')}>
      <Bookmark className={cn('h-3 w-3', on ? 'fill-accent text-accent' : 'text-white/80')} />
    </button>
  );
}

const IN_USE_ID = '__in_use';

/** Marks the first card: the style the captions use now. */
export function InUseBadge() {
  return <span className="pointer-events-none absolute right-1.5 top-1.5 z-10 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-[#1a1408] shadow">In use</span>;
}

/** The style in use, pinned above a gallery of styles. */
export function InUse({ label, name, note, children }: { label: string; name: string; note?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex items-center gap-3 rounded-xl bg-black/25 p-2 pr-3 ring-1 ring-accent/40">
      <div className="relative aspect-[16/10] w-28 shrink-0 overflow-hidden rounded-lg bg-[#232732]">
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2">{children}</div>
      </div>
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-accent">In use</p>
        <p className="truncate text-sm font-semibold text-text">{name}</p>
        {note && <p className="text-[11px] leading-4 text-text-dim">{note}</p>}
      </div>
    </section>
  );
}
