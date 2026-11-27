import { useState } from 'react';
import { Bold, Italic, Trash2 } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { TITLE_LOOKS, TITLE_CATEGORIES, SAVED_TITLE_KEY, readTitleLooks, type TitleLook, type TitleCategory } from '@/data/titleLooks';
import { NumberControl, FontControl, Toggle } from '@/components/styles/EditorControls';
import { TitleSwatch } from '@/components/styles/TitleSwatch';
import { autoTitleColors } from '@/lib/titleColors';
import { cn } from '@/lib/cn';
import type { ClipData, TitleStyle } from '@/types';
import { ColorField, Section, Segmented } from './controls';
import { TitleLayoutPicker } from './TitleLayoutPicker';
import { TITLE_LAYOUTS } from '@viral-clipper/shared/rendering/overlays';
import type { StudioHistory } from './useStudioHistory';

export function TitlePanel({ history, clip }: { history: StudioHistory; clip: ClipData | null }) {
  const t = useStyleStore((s) => s.styles.title);
  const setTitleStyle = useStyleStore((s) => s.setTitleStyle);
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const postCard = (exp.frame === 'post-light' || exp.frame === 'post-dark') && clip?.edits?.layout === 'boxed';
  const updateClipEdits = useClipStore((s) => s.updateClipEdits);
  const [saved, setSaved] = useState(readTitleLooks);
  const [cat, setCat] = useState<TitleCategory | 'All'>('All');
  const set = (patch: Partial<TitleStyle>, key = Object.keys(patch).join()) => { history.record(`title:${key}`); setTitleStyle(patch); };
  const choose = (look: TitleLook) => {
    history.record(`title-look:${look.id}`);
    setTitleStyle({ ...look.style, position_y: t.position_y ?? look.style.position_y, max_width: t.max_width ?? look.style.max_width });
  };
  const saveCurrent = () => {
    const name = window.prompt('Name this title style')?.trim();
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

  const text = clip ? (clip.edits?.customTitle ?? clip.title) : '';
  const colors = clip ? (clip.edits?.titleColors ?? autoTitleColors(text)) : [];
  const palette = [t.font_color, t.highlight_color ?? '#FFD23F', t.accent_color ?? '#FF4D4D'];
  const setText = (v: string) => {
    if (!clip) return;
    history.record(`title-text:${clip.clip_id}`);
    void updateClipEdits(clip.clip_id, { customTitle: v, titleColors: autoTitleColors(v) });
  };
  const cycle = (i: number) => {
    if (!clip) return;
    history.record(`title-word:${clip.clip_id}:${i}`);
    const next = [...colors];
    next[i] = ((next[i] ?? 0) + 1) % 3;
    void updateClipEdits(clip.clip_id, { titleColors: next });
  };

  const overlays = clip?.edits?.textOverlays ?? [];
  const removeOverlay = (id: string) => {
    if (!clip) return;
    history.record(`overlay-remove:${id}`);
    const next = overlays.filter((o) => o.id !== id);
    void updateClipEdits(clip.clip_id, { textOverlays: next.length ? next : undefined });
  };
  const overlayList = overlays.length > 0 && clip && (
    <div className="mb-4 space-y-2 rounded-lg bg-white/[0.04] p-3">
      <p className="text-xs text-text-muted">Other text on this clip (not the title)</p>
      {overlays.map((o) => (
        <div key={o.id} className="flex items-center gap-2 text-xs">
          <span className="min-w-0 flex-1 truncate text-text" title={o.text}>{o.id === 'hook' ? 'Text hook: ' : ''}“{o.text}”</span>
          <span className="shrink-0 tabular-nums text-text-dim">{Math.max(0, o.start - clip.start_time).toFixed(1)}–{Math.max(0, o.end - clip.start_time).toFixed(1)} s</span>
          <button type="button" onClick={() => removeOverlay(o.id)} className="shrink-0 rounded-md px-2 py-1 text-text-muted ring-1 ring-white/10 hover:text-error">Remove</button>
        </div>
      ))}
      <p className="text-xs text-text-dim">Add or change these in Edit → Title → Text on screen.</p>
    </div>
  );

  return (
    <div className="space-y-1">
      {overlayList}
      {postCard ? (
        <div className="space-y-3">
          <p className="rounded-lg bg-white/[0.04] p-3 text-xs leading-5 text-text-muted">This clip is a social post: its title is the post text, shown on the card above the video.</p>
          {clip && (
            <div className="space-y-1.5">
              <label htmlFor="post-text" className="text-xs text-text-muted">Post text for this clip</label>
              <textarea id="post-text" value={text} rows={3} onChange={(e) => setText(e.target.value)}
                className="w-full resize-y rounded-lg bg-black/25 px-3 py-2 text-sm text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-text-muted">Name
              <input value={exp.frame_name ?? ''} onChange={(e) => { history.record('post-name'); setExportSettings({ frame_name: e.target.value }); }}
                className="mt-1 w-full rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" /></label>
            <label className="text-xs text-text-muted">Handle
              <input value={exp.frame_handle ?? ''} onChange={(e) => { history.record('post-handle'); setExportSettings({ frame_handle: e.target.value.replace(/^@/, '') }); }}
                className="mt-1 w-full rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" /></label>
          </div>
          <Toggle label="Verified badge" checked={!!exp.frame_verified} onChange={(v) => { history.record('post-verified'); setExportSettings({ frame_verified: v }); }} />
          <p className="text-xs text-text-dim">The avatar is your logo from the Brand tab. Switch the card between light and dark in Layout.</p>
        </div>
      ) : <>
      <Toggle label="Show a title" checked={t.enabled !== false} onChange={(v) => set({ enabled: v })} />
      {t.enabled !== false && <>
        {clip && (
          <div className="space-y-2 pt-4">
            <label htmlFor="studio-title-text" className="text-xs text-text-muted">Title of this clip</label>
            <textarea id="studio-title-text" value={text} rows={2} onChange={(e) => setText(e.target.value)}
              className="w-full resize-y rounded-lg bg-black/25 px-3 py-2 text-sm text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
            <p className="text-xs text-text-dim">Tap a word to change its colour.</p>
            <div className="flex flex-wrap gap-1">
              {text.trim().split(/\s+/).filter(Boolean).map((w, i) => (
                <button key={i} type="button" onClick={() => cycle(i)} className="rounded-md bg-black/30 px-2 py-1 text-xs font-semibold ring-1 ring-white/10"
                  style={{ color: palette[colors[i] ?? 0] }}>{w}</button>
              ))}
            </div>
          </div>
        )}

        <div className="pt-3">
          <Section title="1. Layout (the shape)" hint={TITLE_LAYOUTS.find((l) => l.id === (t.layout ?? 'block'))?.label}>
            <TitleLayoutPicker t={t} onPick={(layout) => set({ layout }, 'layout')} />
            <p className="text-[11px] leading-5 text-text-dim">Layouts use your colours: Background, Highlight and Accent. Put “ | ” in the title to choose where a new line starts.</p>
          </Section>
        </div>
        <div className="pt-1">
        <Section title="2. Style (font and colours)" hint="Ready-made looks; fine-tune in Text below" closed>
        <div className="space-y-2">
          <div className="flex items-center justify-end">
            <button type="button" onClick={saveCurrent} className="text-xs text-text-muted underline-offset-2 hover:text-text hover:underline">Save current</button>
          </div>
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" role="tablist" aria-label="Title style categories">
            {(['All', ...TITLE_CATEGORIES, ...(saved.length ? ['Saved' as const] : [])] as const).map((c) => (
              <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
                className={cn('shrink-0 rounded-full px-3 py-1.5 text-xs font-medium', cat === c ? 'bg-white text-black' : 'text-text-muted hover:bg-white/[0.06] hover:text-text')}>
                {c === 'Saved' ? 'Yours' : c}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            {[...TITLE_LOOKS, ...saved].filter((l) => cat === 'All' || l.category === cat).map((l) => (
              <div key={l.id} className="group relative min-w-0">
                <button type="button" onClick={() => choose(l)} aria-label={`Use title style ${l.name}`}
                  className="block w-full overflow-hidden rounded-xl text-left ring-1 ring-white/[0.08] hover:ring-white/25 focus-visible:outline-2 focus-visible:outline-accent">
                  <TitleSwatch style={l.style} />
                  <span className="block truncate px-2.5 py-2 text-xs font-medium text-text-muted">{l.name}</span>
                </button>
                {l.category === 'Saved' && (
                  <button type="button" onClick={() => removeSaved(l.id)} aria-label={`Delete ${l.name}`}
                    className="absolute right-1.5 top-1.5 rounded-md bg-black/60 p-1 text-white/80 opacity-0 hover:text-error group-hover:opacity-100 focus:opacity-100"><Trash2 className="h-3 w-3" /></button>
                )}
              </div>
            ))}
          </div>
        </div>
        </Section>
        </div>

        <div className="space-y-1.5 pt-4">
          <Segmented label="On screen" size="sm"
            value={!t.show_seconds ? '0' : [3, 5, 8].includes(t.show_seconds) ? String(t.show_seconds) : 'custom'}
            onChange={(v) => set({ show_seconds: v === 'custom' ? (t.show_seconds && ![3, 5, 8].includes(t.show_seconds) ? t.show_seconds : 12) : Number(v) || undefined })}
            options={[{ value: '0', label: 'Whole clip' }, { value: '3', label: '3 s' }, { value: '5', label: '5 s' }, { value: '8', label: '8 s' }, { value: 'custom', label: 'Custom' }]} />
          {t.show_seconds ? <NumberControl label="Seconds on screen" value={t.show_seconds} min={0.5} max={600} step={0.5} onChange={(v) => set({ show_seconds: v })} unit="s" /> : null}
        </div>

        <div className="pt-4">
          <Section title="3. Fine-tune: text" closed>
            <FontControl label="Font" value={t.font_name ?? 'Inter'} onChange={(v) => set({ font_name: v })} />
            <NumberControl label="Size" value={t.font_size ?? 32} min={14} max={140} unit="px" onChange={(v) => set({ font_size: v })} />
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Segmented label="Case" value={t.text_case ?? 'original'} onChange={(v) => set({ text_case: v })}
                  options={[{ value: 'upper', label: 'AA' }, { value: 'original', label: 'Aa' }, { value: 'lower', label: 'aa' }]} />
              </div>
              <button type="button" aria-pressed={t.bold !== false} aria-label="Bold" onClick={() => set({ bold: t.bold === false })}
                className={cn('flex h-[34px] w-9 items-center justify-center rounded-lg ring-1', t.bold !== false ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10')}><Bold className="h-4 w-4" /></button>
              <button type="button" aria-pressed={!!t.italic} aria-label="Italic" onClick={() => set({ italic: !t.italic })}
                className={cn('flex h-[34px] w-9 items-center justify-center rounded-lg ring-1', t.italic ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10')}><Italic className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <ColorField label="Text" value={t.font_color} onChange={(v) => set({ font_color: v })} />
              <ColorField label="Highlight" value={t.highlight_color ?? '#FFD23F'} onChange={(v) => set({ highlight_color: v })} />
              <ColorField label="Accent" value={t.accent_color ?? '#FF4D4D'} onChange={(v) => set({ accent_color: v })} />
              <ColorField label="Outline" value={t.outline_color ?? '#000000'} onChange={(v) => set({ outline_color: v })} />
            </div>
            <NumberControl label="Outline thickness" value={t.outline_width ?? 0} min={0} max={16} step={0.5} unit="px" onChange={(v) => set({ outline_width: v })} />
          </Section>
          <Section title="Two-line headline" hint={t.line2_color ? 'On' : 'Off'} closed={!t.line2_color} advanced={!t.line2_color}>
            <Toggle label="Second line in its own colour and size" checked={!!t.line2_color}
              onChange={(v) => set(v ? { line2_color: '#FF1A1A', line2_scale: 1.4 } : { line2_color: undefined, line2_scale: undefined }, 'line2')} />
            {t.line2_color && <>
              <div className="grid grid-cols-2 gap-3">
                <ColorField label="Second line" value={t.line2_color} onChange={(v) => set({ line2_color: v })} />
              </div>
              <NumberControl label="Second line size" value={Math.round((t.line2_scale ?? 1) * 100)} min={60} max={220} unit="%" onChange={(v) => set({ line2_scale: v / 100 })} />
              <p className="text-xs text-text-dim">The title splits into a setup and a payoff by itself. To choose the split, put " | " in the title: "No MASTER Plan. | Just INCENTIVES."</p>
            </>}
            <Toggle label="ALL-CAPS words heavier" checked={!!t.caps_bold} onChange={(v) => set({ caps_bold: v || undefined }, 'caps_bold')} />
          </Section>
          <Section title="Position">
            <NumberControl label="From the top" value={t.position_y ?? 20} min={0} max={90} unit="%" onChange={(v) => set({ position_y: v })} />
            <NumberControl label="Width" value={t.max_width ?? 86} min={30} max={100} unit="%" onChange={(v) => set({ max_width: v })} />
            <Segmented label="Align" value={t.text_align ?? 'center'} onChange={(v) => set({ text_align: v })} size="sm"
              options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }]} />
            <NumberControl label="Rotation" value={t.rotation ?? 0} min={-20} max={20} unit="°" onChange={(v) => set({ rotation: v })} />
          </Section>
          <Section title="Background" closed advanced>
            <ColorField label="Background colour" value={t.bg_color} onChange={(v) => set({ bg_color: v })} />
            <NumberControl label="Opacity" value={Math.round(t.bg_opacity * 100)} min={0} max={100} unit="%" onChange={(v) => set({ bg_opacity: v / 100 })} />
            <NumberControl label="Padding" value={t.padding} min={0} max={80} unit="px" onChange={(v) => set({ padding: v })} />
            <NumberControl label="Corners" value={t.border_radius ?? 6} min={0} max={80} unit="px" onChange={(v) => set({ border_radius: v })} />
          </Section>
          <Section title="Shadow" closed advanced>
            <ColorField label="Shadow colour" value={t.shadow_color ?? '#000000'} onChange={(v) => set({ shadow_color: v })} />
            <NumberControl label="Blur" value={t.shadow_blur ?? 0} min={0} max={40} unit="px" onChange={(v) => set({ shadow_blur: v })} />
            <NumberControl label="Drop" value={t.shadow_y ?? 0} min={-20} max={20} unit="px" onChange={(v) => set({ shadow_y: v })} />
            <NumberControl label="Letter spacing" value={t.letter_spacing ?? 0} min={-2} max={12} step={0.5} unit="px" onChange={(v) => set({ letter_spacing: v })} />
            <NumberControl label="Line spacing" value={t.line_height ?? 1.25} min={0.8} max={2} step={0.05} unit="×" onChange={(v) => set({ line_height: v })} />
          </Section>
        </div>
      </>}
      </>}
    </div>
  );
}
