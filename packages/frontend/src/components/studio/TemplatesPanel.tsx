import { AboutTemplate } from '@/components/templates/AboutTemplate';
import { getPodcastStyleConfig } from '@/data/premadeTemplates';
import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Upload, ClipboardPaste, RotateCcw, Check, Plus } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { dbGetTemplates, dbSaveTemplate, dbDeleteTemplate } from '@/services/db';
import { PODCAST_TEMPLATES, type PodcastTemplate } from '@/data/premadeTemplates';
import { TemplateGalleryCard } from '@/components/styles/TemplateGalleryCard';
import { resetAppliedTemplate, updateAppliedTemplate } from '@/lib/applyTemplate';
import { applyBrandKit } from '@/lib/brandKit';
import { loadTemplateOverride } from '@/lib/templateOverrides';
import type { StyleConfig, Template } from '@/types';
import { cn } from '@/lib/cn';
import { Pills } from '@/components/ui/choice';
import type { StudioHistory } from './useStudioHistory';


/** A saved template in the shape the gallery card and thumbnails expect. */
export function asCard(t: Template): PodcastTemplate {
  return {
    id: `saved:${t.template_id}`, name: t.name, blurb: t.description || 'Your brand kit',
    layout: (['standard', 'boxed', 'split-2h', 'split-2v'].includes(t.layout ?? '') ? t.layout : 'standard') as PodcastTemplate['layout'],
    captionPreset: t.styles.subtitle.preset ?? 'karaoke', styles: () => JSON.parse(JSON.stringify(t.styles)) as StyleConfig,
  };
}

export function TemplatesPanel({ history, onNew, onCustomize }: { history: StudioHistory; onNew?: () => void;
  /** Opens the Customize panel (after the template is applied). */
  onCustomize?: () => void }) {
  const styles = useStyleStore((s) => s.styles);
  const resetToDefaults = useStyleStore((s) => s.resetToDefaults);
  const [saved, setSaved] = useState<Template[]>([]);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [about, setAbout] = useState<{ id: string; name: string; blurb?: string; styles: StyleConfig; layout?: string; apply: () => unknown } | null>(null);

  useEffect(() => {
    const load = () => { dbGetTemplates().then(setSaved).catch(() => {}); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);
  const flash = (text: string, error = false) => { setNote({ text, error }); window.setTimeout(() => setNote(null), 3500); };

  const applyPremade = (t: PodcastTemplate) => { history.record(`template:${t.id}`); void applyBrandKit(t.id, saved); };
  const applySaved = (t: Template) => { history.record(`template:saved:${t.template_id}`); void applyBrandKit(`saved:${t.template_id}`, saved); };

  const addImported = async (data: Partial<Template>) => {
    if (!data.name || !data.styles) throw new Error('missing fields');
    const t: Template = { template_id: crypto.randomUUID().slice(0, 8), name: data.name, description: data.description || '',
      styles: data.styles, layout: data.layout, pip_config: data.pip_config, region_crops: data.region_crops, layout_range: data.layout_range };
    await dbSaveTemplate(t);
    setSaved((p) => [...p, t]);
    flash(`Added “${t.name}”.`);
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try { await addImported(JSON.parse(await file.text())); } catch { flash('That file isn’t an OpenClip brand kit.', true); }
    if (fileRef.current) fileRef.current.value = '';
  };
  const pasteCode = async () => {
    const raw = window.prompt('Paste a brand kit code (it starts with OCT1.)')?.trim();
    if (!raw) return;
    try { await addImported(JSON.parse(decodeURIComponent(escape(atob(raw.startsWith('OCT1.') ? raw.slice(5) : raw))))); }
    catch { flash('That code isn’t a valid brand kit.', true); }
  };

  const current = styles.export.applied_template;
  const [filter, setFilter] = useState<'all' | 'yours' | 'podcast' | 'creator' | 'gaming' | 'any'>('all');
  const FILTERS: Array<[typeof filter, string]> = [['all', 'All'], ...(saved.length ? [['yours', 'Yours'] as [typeof filter, string]] : []), ['podcast', 'Podcast'], ['creator', 'Talking head'], ['gaming', 'Gaming'], ['any', 'Story and more']];
  const customize = async (id: string, apply: () => unknown) => { if (current !== id) await apply(); onCustomize?.(); };
  const update = async (name: string) => {
    if (!window.confirm(`Save the current look into “${name}”? Every project that uses it gets the new look.`)) return;
    flash((await updateAppliedTemplate().catch(() => null)) ? `Updated “${name}”.` : 'Couldn’t update the brand kit.', false);
  };
  const reset = async (name: string) => {
    if (!window.confirm(`Put “${name}” back the way it came? Your changes to it are lost.`)) return;
    flash((await resetAppliedTemplate()) ? `“${name}” is back to the original.` : 'Couldn’t reset.');
  };
  const showPremade = PODCAST_TEMPLATES.filter((t) => filter === 'all' || (t.category ?? 'podcast') === filter);

  return (
    <div className="space-y-4">
      {about && <AboutTemplate name={about.name} blurb={about.blurb} styles={about.styles} layout={about.layout} onClose={() => setAbout(null)}
        onCustomize={onCustomize ? () => { const a = about; setAbout(null); void customize(a.id, a.apply); } : undefined} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-[13px] font-semibold text-text">All brand kits</h4>
          <p className="mt-0.5 text-xs leading-5 text-text-dim">Click one to use it. It fills in every setting; change anything afterwards.</p>
        </div>
        <Pills<typeof filter> label="Show kits for" value={filter} onChange={(v) => setFilter(v)} options={FILTERS.map(([k, l]) => ({ value: k, label: l }))} />
      </div>
      {note && <p role={note.error ? 'alert' : 'status'} className={cn('flex items-center gap-1.5 text-xs', note.error ? 'text-error' : 'text-success')}>{!note.error && <Check className="h-3.5 w-3.5" />}{note.text}</p>}

      {saved.length > 0 && (filter === 'all' || filter === 'yours') && (
        <section aria-labelledby="tpl-yours" className="space-y-2">
          {filter === 'all' && <h3 id="tpl-yours" className="text-xs text-text-dim">Your kits</h3>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-3 gap-y-4">
            {onNew && <NewKitTile onNew={onNew} />}
            {saved.map((t) => {
              const id = `saved:${t.template_id}`;
              return (
                <div key={t.template_id} className="group/card relative min-w-0">
                  <TemplateGalleryCard template={asCard(t)} onClick={() => applySaved(t)} selected={current === id} label={`Use ${t.name}`} />
                  <CardMenu name={t.name} items={[
                    ...(onCustomize ? [['Customize', () => void customize(id, () => applySaved(t))] as MenuItem] : []),
                    ['About this kit', () => setAbout({ id, name: t.name, blurb: t.description || undefined, styles: t.styles, layout: t.layout, apply: () => applySaved(t) })],
                    ...(current === id ? [['Update with the current look', () => void update(t.name)] as MenuItem] : []),
                    ['Rename', async () => {
                      const n = window.prompt('Brand kit name', t.name)?.trim();
                      if (!n || n === t.name) return;
                      const u = { ...t, name: n }; await dbSaveTemplate(u); setSaved((p) => p.map((x) => (x.template_id === t.template_id ? u : x)));
                    }],
                    ['Duplicate', async () => { const c = { ...t, template_id: crypto.randomUUID().slice(0, 8), name: `${t.name} copy` }; await dbSaveTemplate(c); setSaved((p) => [...p, c]); }],
                    ['Copy code to share', async () => {
                      const { template_id: _id, ...rest } = t; void _id;
                      try { await navigator.clipboard.writeText('OCT1.' + btoa(unescape(encodeURIComponent(JSON.stringify(rest))))); flash('Brand kit code copied. Anyone can paste it into OpenClip.'); }
                      catch { flash('Couldn’t reach the clipboard.', true); }
                    }],
                    ['Download file', () => {
                      const { template_id: _id, ...rest } = t; void _id;
                      const url = URL.createObjectURL(new Blob([JSON.stringify(rest, null, 2)], { type: 'application/json' }));
                      const a = document.createElement('a'); a.href = url; a.download = `${t.name.replace(/[^\w-]/g, '_')}.template.json`; a.click();
                      URL.revokeObjectURL(url);
                    }],
                    ['Delete', async () => {
                      if (!window.confirm(`Delete “${t.name}”? This can’t be undone.`)) return;
                      await dbDeleteTemplate(t.template_id); setSaved((p) => p.filter((x) => x.template_id !== t.template_id));
                    }, true],
                  ]} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {filter !== 'yours' && (
        <section aria-label="Ready-made templates" className="space-y-2">
          {filter === 'all' && saved.length > 0 && <h3 className="text-xs text-text-dim">Premade kits</h3>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-3 gap-y-4">
            {onNew && !saved.length && filter === 'all' && <NewKitTile onNew={onNew} />}
            {showPremade.map((t) => (
              <div key={t.id} className="group/card relative min-w-0">
                <TemplateGalleryCard template={t} onClick={() => applyPremade(t)} selected={current === t.id} />
                <CardMenu name={t.name} items={[
                  ...(onCustomize ? [['Customize', () => void customize(t.id, () => applyPremade(t))] as MenuItem] : []),
                  ['About this kit', () => setAbout({ id: t.id, name: t.name, blurb: t.blurb, styles: getPodcastStyleConfig(t.id) ?? t.styles(), layout: t.layout, apply: () => applyPremade(t) })],
                  ...(current === t.id ? [['Update with the current look', () => void update(t.name)] as MenuItem] : []),
                  ...(current === t.id && loadTemplateOverride(t.id) ? [['Reset to the original', () => void reset(t.name)] as MenuItem] : []),
                ]} />
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-white/[0.06] pt-4 text-xs">
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void importFile(e.target.files?.[0])} />
        <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 text-text-muted hover:text-text"><Upload className="h-3.5 w-3.5" /> Import a brand kit file</button>
        <button type="button" onClick={() => void pasteCode()} className="flex items-center gap-1.5 text-text-muted hover:text-text"><ClipboardPaste className="h-3.5 w-3.5" /> Paste a code</button>
        <button type="button" onClick={() => { history.record('reset'); resetToDefaults(); }} className="flex items-center gap-1.5 text-text-muted hover:text-text"><RotateCcw className="h-3.5 w-3.5" /> Start from plain</button>
      </div>
    </div>
  );
}

type MenuItem = [string, () => unknown, boolean?];

/** The first tile: start a new kit from plain settings. */
function NewKitTile({ onNew }: { onNew: () => void }) {
  return (
    <button type="button" onClick={onNew} className="group flex min-w-0 flex-col gap-2 text-left focus-visible:outline-none">
      <span className="flex aspect-[9/16] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.16] px-3 text-center transition-colors group-hover:border-white/30 group-hover:bg-white/[0.02] group-focus-visible:ring-2 group-focus-visible:ring-accent">
        <Plus className="h-6 w-6 text-text-muted" />
        <span className="text-xs leading-5 text-text-dim">Start from plain settings and save it as your own.</span>
      </span>
      <span className="truncate text-[13px] font-medium text-text-muted group-hover:text-text">New brand kit</span>
    </button>
  );
}

/** The ⋯ on a template card: settings, update, reset, and (for yours) rename, share, delete. */
function CardMenu({ name, items }: { name: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div ref={ref} className={cn('absolute left-2 top-2 z-10 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100 [@media(hover:hover)]:focus-within:opacity-100', open && '[@media(hover:hover)]:opacity-100')}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`More for ${name}`} title="More: customize, about, update…" onClick={() => setOpen((v) => !v)}
        className="flex h-7 w-7 items-center justify-center rounded-md bg-black/70 text-white/90 hover:bg-black/90"><MoreHorizontal className="h-4 w-4" /></button>
      {open && (
        <div role="menu" className="absolute left-0 z-20 mt-1 w-56 rounded-lg border border-white/[0.1] bg-panel p-1 shadow-[0_16px_40px_rgba(0,0,0,0.5)]">
          {items.map(([label, fn, danger]) => (
            <button key={label} type="button" role="menuitem" onClick={() => { setOpen(false); void fn(); }}
              className={cn('block w-full rounded-md px-3 py-2 text-left text-xs hover:bg-white/[0.07]', danger ? 'text-error' : 'text-text')}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
