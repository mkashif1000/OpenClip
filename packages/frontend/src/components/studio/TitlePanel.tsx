import { useMemo, useState, type ReactNode } from 'react';
import { Bold, ChevronDown, Italic, Trash2 } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { TITLE_LOOKS, TITLE_CATEGORIES, SAVED_TITLE_KEY, readTitleLooks, type TitleLook, type TitleCategory } from '@/data/titleLooks';
import { NumberControl, FontControl } from '@/components/styles/EditorControls';
import { cn } from '@/lib/cn';
import type { ClipData, ClipEdits, TitleStyle } from '@/types';
import { ColorField } from './controls';
import { TitleLayoutPicker, TitleTile } from './TitleLayoutPicker';
import type { StudioHistory } from './useStudioHistory';
import { goTo } from '@/lib/navigate';
import { useFavorites } from '@/lib/favorites';
import { FavStar, InUseBadge } from './CaptionsPanel';
import { POST_DEFAULTS, PostCardFields, setAllClipsLayout } from './LayoutPanel';
import { Pills, Switch } from '@/components/ui/choice';

export { Pills, Switch };

/** One block of related settings: a heading, maybe a line under it, maybe a switch. */
function Group({ title, hint, control, children }: { title: string; hint?: ReactNode; control?: ReactNode; children?: ReactNode }) {
  return (
    <section className="border-t border-white/[0.06] pt-6 first:border-t-0 first:pt-0" aria-label={title}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-text">{title}</h4>
          {hint && <p className="mt-0.5 text-xs leading-5 text-text-dim">{hint}</p>}
        </div>
        {control}
      </div>
      {children && <div className="mt-3.5 space-y-4">{children}</div>}
    </section>
  );
}

/** The look in use: same font, colours and box as a ready-made one. */
const sameLook = (t: TitleStyle, s: TitleStyle) => (['font_name', 'font_color', 'highlight_color', 'accent_color', 'bg_color', 'bg_opacity', 'text_case', 'outline_width', 'outline_color', 'bold'] as const)
  .every((k) => String(t[k] ?? '') === String(s[k] ?? ''));

/** A ready-made look drawn in the current shape. The style object only changes when the look or shape does. */
function LookTile({ look, layout, index }: { look: TitleStyle; layout: TitleStyle['layout']; index: number }) {
  const t = useMemo(() => ({ ...look, layout }), [look, layout]);
  return <TitleTile t={t} layout={layout ?? 'block'} index={index} />;
}

/** The title as it is now, drawn like the look tiles. */
function InUseTile({ t }: { t: TitleStyle }) {
  const key = JSON.stringify(t);
  const look = useMemo(() => t, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <TitleTile t={look} layout={look.layout ?? 'block'} index={0} />;
}

const Label = ({ children }: { children: ReactNode }) => <span className="mb-1.5 block text-xs text-text-muted">{children}</span>;

export function TitlePanel({ history, clip, narrow, layout, onLayoutPick }: {
  history: StudioHistory; clip: ClipData | null;
  /** The editor's side panel: looks scroll sideways in one row. */ narrow?: boolean;
  /** The clips' layout when no clip is open (the brand kit). */ layout?: string;
  onLayoutPick?: (layout: NonNullable<ClipEdits['layout']>) => void;
}) {
  const t = useStyleStore((s) => s.styles.title);
  const setTitleStyle = useStyleStore((s) => s.setTitleStyle);
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const postCard = (exp.frame === 'post-light' || exp.frame === 'post-dark') && (clip?.edits?.layout ?? layout) === 'boxed';
  // Social post: the title is the post text on a card (logo, name, handle), the video framed under it.
  const setPost = (v: boolean) => {
    history.record('post');
    const next = v ? 'boxed' : 'standard';
    setExportSettings(v ? POST_DEFAULTS(exp) : { frame: 'none' });
    onLayoutPick?.(next);
    void setAllClipsLayout(next);
  };
  const postGroup = (
    <Group title="Social post" hint={postCard ? 'The video is framed under the card for the whole clip.' : 'Show the title as a social post: your logo, name and handle on a card, the title as the post text, the video under it.'}
      control={<Switch label="Social post" on={postCard} onChange={setPost} />} />
  );
  const updateClipEdits = useClipStore((s) => s.updateClipEdits);
  const [saved, setSaved] = useState(readTitleLooks);
  const [cat, setCat] = useState<TitleCategory | 'All' | 'Favourites'>('All');
  const [favs, toggleFav] = useFavorites('openclip:fav-title-looks');
  const set = (patch: Partial<TitleStyle>, key = Object.keys(patch).join()) => { history.record(`title:${key}`); setTitleStyle(patch); };
  const choose = (look: TitleLook) => {
    history.record(`title-look:${look.id}`);
    setTitleStyle({ ...look.style, layout: t.layout, position_y: t.position_y ?? look.style.position_y, max_width: t.max_width ?? look.style.max_width });
  };
  const saveCurrent = () => {
    const name = window.prompt('Name this look')?.trim();
    if (!name) return;
    const next = [...saved, { id: crypto.randomUUID(), name, category: 'Saved' as const, style: { ...t } }];
    try { localStorage.setItem(SAVED_TITLE_KEY, JSON.stringify(next)); } catch { /* storage full */ }
    setSaved(next);
  };
  const removeSaved = (id: string) => {
    const next = saved.filter((l) => l.id !== id);
    try { localStorage.setItem(SAVED_TITLE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
    setSaved(next);
  };

  const overlays = clip?.edits?.textOverlays ?? [];
  const removeOverlay = (id: string) => {
    if (!clip) return;
    history.record(`overlay-remove:${id}`);
    const next = overlays.filter((o) => o.id !== id);
    void updateClipEdits(clip.clip_id, { textOverlays: next.length ? next : undefined });
  };

  if (postCard) {
    return (
      <div className="space-y-6">
        {postGroup}
        <ClipTextNote what="post text" />
        <PostCardFields exp={exp} set={(patch) => { history.record(`post:${Object.keys(patch).join()}`); setExportSettings(patch); }} />
      </div>
    );
  }

  const on = t.enabled !== false;
  const looks = [...TITLE_LOOKS, ...saved]
    .filter((l) => cat === 'All' || (cat === 'Favourites' ? favs.has(l.id) : l.category === cat))
    .map((l, i) => ({ l, i }))
    .sort((a, b) => Number(sameLook(t, b.l.style)) - Number(sameLook(t, a.l.style)) || Number(favs.has(b.l.id)) - Number(favs.has(a.l.id)) || a.i - b.i)
    .map(({ l }) => l);
  const pickedId = looks.find((l) => sameLook(t, l.style))?.id;
  const inUse = [...TITLE_LOOKS, ...saved].find((l) => sameLook(t, l.style));
  const secs = !t.show_seconds ? '0' : [3, 5, 8].includes(t.show_seconds) ? String(t.show_seconds) : 'custom';

  return (
    <div className="space-y-6">
      {overlays.length > 0 && clip && (
        <div className="space-y-2 rounded-xl border border-white/[0.07] p-3">
          <p className="text-xs text-text-muted">Timed text on this clip</p>
          {overlays.map((o) => (
            <div key={o.id} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate text-text" title={o.text}>“{o.text}”</span>
              <span className="shrink-0 tabular-nums text-text-dim">{Math.max(0, o.start - clip.start_time).toFixed(1)} to {Math.max(0, o.end - clip.start_time).toFixed(1)} s</span>
              <button type="button" onClick={() => removeOverlay(o.id)} className="shrink-0 rounded-md px-2 py-1 text-text-muted hover:bg-error/10 hover:text-error">Remove</button>
            </div>
          ))}
        </div>
      )}

      <Group title="Title" hint={on ? <>Every clip gets a title written for it. This sets how titles look; <ClipTextLink /> to change a clip’s wording.</> : 'Clips have no title.'}
        control={<Switch label="Show a title" on={on} onChange={(v) => set({ enabled: v })} />} />

      {postGroup}

      {on && <>
        <Group title="Ready-made looks" hint="Fonts and colours that work together. Your shape stays."
          control={<button type="button" onClick={saveCurrent} className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text">Save this look</button>}>
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]" role="tablist" aria-label="Look categories">
            {(['All', ...(favs.size ? ['Favourites' as const] : []), ...TITLE_CATEGORIES, ...(saved.length ? ['Saved' as const] : [])] as const).map((c) => (
              <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                className={cn('shrink-0 rounded-md px-2.5 py-1 text-xs font-medium', cat === c ? 'bg-white/[0.12] text-text' : 'text-text-muted hover:text-text')}>
                {c === 'Saved' ? 'Yours' : c === 'Favourites' ? `Favourites (${favs.size})` : c}
              </button>
            ))}
          </div>
          {/* The same tiles as Shape: each look drawn on a real shot, in your current shape. */}
          <div role="radiogroup" aria-label="Ready-made looks" className={cn('gap-2.5 p-0.5', narrow ? '-mx-0.5 flex snap-x overflow-x-auto pb-2 [&>*]:w-[96px] [&>*]:shrink-0 [&>*]:snap-start' : 'grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))]')}>
            {!inUse && cat === 'All' && (
              <div className="group relative min-w-0">
                <InUseBadge />
                <button type="button" role="radio" aria-checked aria-label="Your own look, in use" className="block w-full min-w-0 text-left focus-visible:outline-none">
                  <span className="block overflow-hidden rounded-xl ring-2 ring-accent"><InUseTile t={t} /></span>
                  <span className="mt-2 block truncate text-xs font-medium text-text">Your own look</span>
                </button>
              </div>
            )}
            {looks.map((l, i) => {
              const picked = l.id === pickedId;
              return (
                <div key={l.id} className="group relative min-w-0">
                  {picked && <InUseBadge />}
                  <button type="button" role="radio" aria-checked={picked} onClick={() => choose(l)} aria-label={`Use the look ${l.name}`}
                    className="block w-full min-w-0 text-left focus-visible:outline-none">
                    <span className={cn('block overflow-hidden rounded-xl ring-1 transition group-focus-visible:ring-2 group-focus-visible:ring-accent', picked ? 'ring-2 ring-accent' : 'ring-white/[0.08] group-hover:ring-white/30')}>
                      <LookTile look={l.style} layout={t.layout} index={i} />
                    </span>
                    <span className={cn('mt-2 block truncate text-xs font-medium', picked ? 'text-text' : 'text-text-muted')}>{l.name}</span>
                  </button>
                  <FavStar on={favs.has(l.id)} name={l.name} onToggle={() => toggleFav(l.id)} />
                  {l.category === 'Saved' && (
                    <button type="button" onClick={() => removeSaved(l.id)} aria-label={`Delete ${l.name}`}
                      className="absolute right-1.5 top-1.5 rounded-md bg-black/60 p-1 text-white/80 opacity-0 hover:text-error group-hover:opacity-100 focus:opacity-100"><Trash2 className="h-3 w-3" /></button>
                  )}
                </div>
              );
            })}
            {!looks.length && <p className="col-span-full py-4 text-center text-xs text-text-dim">Nothing here yet.</p>}
          </div>
        </Group>

        <Group title="Shape" hint="Put “ | ” in a title to choose where its second line starts.">
          <TitleLayoutPicker t={t} onPick={(layout) => set({ layout }, 'layout')} />
        </Group>

        <Group title="Font and colours">
          <FontControl label="Font" value={t.font_name ?? 'Inter'} onChange={(v) => set({ font_name: v })} />
          <NumberControl label="Size" value={t.font_size ?? 32} min={14} max={140} unit="px" onChange={(v) => set({ font_size: v })} />
          <div className="flex flex-wrap items-center gap-2">
            <Pills label="Letter case" value={t.text_case ?? 'original'} onChange={(v) => set({ text_case: v })}
              options={[{ value: 'original', label: 'As written', title: 'Keep the title as written' }, { value: 'upper', label: 'ALL CAPS' }, { value: 'lower', label: 'lowercase' }]} />
            <div className="inline-flex gap-0.5 rounded-lg bg-input p-0.5 ring-1 ring-white/[0.08]">
              <button type="button" aria-pressed={t.bold !== false} aria-label="Bold" title="Bold" onClick={() => set({ bold: t.bold === false })}
                className={cn('flex h-8 w-8 items-center justify-center rounded-md', t.bold !== false ? 'bg-white/[0.12] text-text' : 'text-text-muted hover:text-text')}><Bold className="h-4 w-4" /></button>
              <button type="button" aria-pressed={!!t.italic} aria-label="Italic" title="Italic" onClick={() => set({ italic: !t.italic })}
                className={cn('flex h-8 w-8 items-center justify-center rounded-md', t.italic ? 'bg-white/[0.12] text-text' : 'text-text-muted hover:text-text')}><Italic className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <ColorField label="Text" value={t.font_color} onChange={(v) => set({ font_color: v })} />
            <ColorField label="Highlight" value={t.highlight_color ?? '#FFD23F'} onChange={(v) => set({ highlight_color: v })} />
            <ColorField label="Accent" value={t.accent_color ?? '#FF4D4D'} onChange={(v) => set({ accent_color: v })} />
            <ColorField label="Outline" value={t.outline_color ?? '#000000'} onChange={(v) => set({ outline_color: v })} />
          </div>
          <NumberControl label="Outline thickness" value={t.outline_width ?? 0} min={0} max={16} step={0.5} unit="px" onChange={(v) => set({ outline_width: v })} />
        </Group>

        <Group title="When and where">
          <div>
            <Label>On screen</Label>
            <Pills label="How long the title shows" value={secs}
              onChange={(v) => set({ show_seconds: v === 'custom' ? (t.show_seconds && ![3, 5, 8].includes(t.show_seconds) ? t.show_seconds : 12) : Number(v) || undefined })}
              options={[{ value: '0', label: 'Whole clip' }, { value: '3', label: '3 s' }, { value: '5', label: '5 s' }, { value: '8', label: '8 s' }, { value: 'custom', label: 'Other' }]} />
          </div>
          {secs === 'custom' && t.show_seconds ? <NumberControl label="Seconds on screen" value={t.show_seconds} min={0.5} max={600} step={0.5} unit="s" onChange={(v) => set({ show_seconds: v })} /> : null}
          <NumberControl label="Height (from the top)" value={t.position_y ?? 20} min={0} max={90} unit="%" onChange={(v) => set({ position_y: v })} />
          <NumberControl label="Width" value={t.max_width ?? 86} min={30} max={100} unit="%" onChange={(v) => set({ max_width: v })} />
          <div>
            <Label>Align</Label>
            <Pills label="Align" value={t.text_align ?? 'center'} onChange={(v) => set({ text_align: v })}
              options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
          </div>
        </Group>

        <Group title="Two-line headline" hint="A setup line, then a bigger payoff line in its own colour."
          control={<Switch label="Two-line headline" on={!!t.line2_color} onChange={(v) => set(v ? { line2_color: '#FF1A1A', line2_scale: 1.4 } : { line2_color: undefined, line2_scale: undefined }, 'line2')} />}>
          {t.line2_color ? <>
            <ColorField label="Second line" value={t.line2_color} onChange={(v) => set({ line2_color: v })} />
            <NumberControl label="Second line size" value={Math.round((t.line2_scale ?? 1) * 100)} min={60} max={220} unit="%" onChange={(v) => set({ line2_scale: v / 100 })} />
            <p className="text-xs leading-5 text-text-dim">The title splits by itself. To choose where, put “ | ” in it: “No master plan | Just incentives”.</p>
          </> : null}
        </Group>

        <details className="group border-t border-white/[0.06] pt-5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-md text-[13px] font-semibold text-text [&::-webkit-details-marker]:hidden">
            More options
            <span className="flex items-center gap-1.5 text-xs font-normal text-text-dim">Box, shadow, spacing, tilt <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" /></span>
          </summary>
          <div className="mt-4 space-y-6">
            <div className="space-y-4">
              <h5 className="text-xs font-medium text-text-muted">Box behind the text</h5>
              <ColorField label="Box colour" value={t.bg_color} onChange={(v) => set({ bg_color: v })} />
              <NumberControl label="Box opacity" value={Math.round(t.bg_opacity * 100)} min={0} max={100} unit="%" onChange={(v) => set({ bg_opacity: v / 100 })} />
              <NumberControl label="Padding" value={t.padding} min={0} max={80} unit="px" onChange={(v) => set({ padding: v })} />
              <NumberControl label="Rounded corners" value={t.border_radius ?? 6} min={0} max={80} unit="px" onChange={(v) => set({ border_radius: v })} />
            </div>
            <div className="space-y-4">
              <h5 className="text-xs font-medium text-text-muted">Shadow</h5>
              <ColorField label="Shadow colour" value={t.shadow_color ?? '#000000'} onChange={(v) => set({ shadow_color: v })} />
              <NumberControl label="Blur" value={t.shadow_blur ?? 0} min={0} max={40} unit="px" onChange={(v) => set({ shadow_blur: v })} />
              <NumberControl label="Drop" value={t.shadow_y ?? 0} min={-20} max={20} unit="px" onChange={(v) => set({ shadow_y: v })} />
            </div>
            <div className="space-y-4">
              <h5 className="text-xs font-medium text-text-muted">Spacing and tilt</h5>
              <NumberControl label="Letter spacing" value={t.letter_spacing ?? 0} min={-2} max={12} step={0.5} unit="px" onChange={(v) => set({ letter_spacing: v })} />
              <NumberControl label="Line spacing" value={t.line_height ?? 1.25} min={0.8} max={2} step={0.05} unit="×" onChange={(v) => set({ line_height: v })} />
              <NumberControl label="Tilt" value={t.rotation ?? 0} min={-20} max={20} unit="°" onChange={(v) => set({ rotation: v })} />
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-text">Make ALL-CAPS words heavier</span>
                <Switch label="Make ALL-CAPS words heavier" on={!!t.caps_bold} onChange={(v) => set({ caps_bold: v || undefined }, 'caps_bold')} />
              </div>
            </div>
          </div>
        </details>
      </>}
    </div>
  );
}

function ClipTextLink() {
  return <button type="button" onClick={() => goTo({ tab: 'edit', tool: 'text' })} className="font-medium text-text-muted underline decoration-white/30 underline-offset-2 hover:text-text">open the editor</button>;
}

/** Clip-only text lives in the editor; this panel is how every clip looks. */
function ClipTextNote({ what }: { what: string }) {
  return <p className="text-xs leading-5 text-text-dim">This styles every clip. Each clip’s own {what} is in the editor’s Text tool: <ClipTextLink />.</p>;
}
