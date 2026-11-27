import { TemplateDetailsModal } from '@/components/templates/TemplateDetails';
import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Upload, ClipboardPaste, RotateCcw, Check } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import { dbGetTemplates, dbSaveTemplate, dbDeleteTemplate } from '@/services/db';
import { PODCAST_TEMPLATES, type PodcastTemplate } from '@/data/premadeTemplates';
import { TemplateGalleryCard } from '@/components/styles/TemplateGalleryCard';
import { applyTemplate } from '@/lib/applyTemplate';
import type { StyleConfig, Template } from '@/types';
import { cn } from '@/lib/cn';
import type { StudioHistory } from './useStudioHistory';

const GROUPS = [
  { key: 'podcast', title: 'Podcasts and interviews', text: 'One speaker or two, with a title and clear captions.' },
  { key: 'creator', title: 'Creators and talking heads', text: 'Coaching, tips, commentary and motivation.' },
  { key: 'gaming', title: 'Gaming', text: 'Big plays, with or without your face cam.' },
  { key: 'any', title: 'Any video', text: 'Post card, blurred frame for wide videos, and storytelling.' },
] as const;

/** A saved template in the shape the gallery card and thumbnails expect. */
function asCard(t: Template): PodcastTemplate {
  return {
    id: `saved:${t.template_id}`, name: t.name, blurb: t.description || 'Your template',
    layout: (['standard', 'boxed', 'split-2h', 'split-2v'].includes(t.layout ?? '') ? t.layout : 'standard') as PodcastTemplate['layout'],
    captionPreset: t.styles.subtitle.preset ?? 'karaoke', styles: () => JSON.parse(JSON.stringify(t.styles)) as StyleConfig,
  };
}

export function TemplatesPanel({ history }: { history: StudioHistory }) {
  const styles = useStyleStore((s) => s.styles);
  const resetToDefaults = useStyleStore((s) => s.resetToDefaults);
  const clips = useClipStore((s) => s.clips);
  const [saved, setSaved] = useState<Template[]>([]);
  const [name, setName] = useState('');
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);

  useEffect(() => {
    const load = () => { dbGetTemplates().then(setSaved).catch(() => {}); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);
  const flash = (text: string, error = false) => { setNote({ text, error }); window.setTimeout(() => setNote(null), 3500); };

  const applyPremade = (t: PodcastTemplate) => { history.record(`template:${t.id}`); void applyTemplate(t.id); };
  const applySaved = (t: Template) => { history.record(`template:saved:${t.template_id}`); void applyTemplate(`saved:${t.template_id}`, saved); };

  const saveCurrent = async () => {
    if (!name.trim()) return;
    const first = clips[0]?.edits;
    const t: Template = {
      template_id: crypto.randomUUID().slice(0, 8), name: name.trim(), description: '', styles,
      layout: (first?.layout as Template['layout']) ?? 'standard', region_crops: first?.regionCrops, layout_range: first?.layoutRange ?? null,
    };
    try { await dbSaveTemplate(t); setSaved((p) => [...p, t]); setName(''); flash(`Saved “${t.name}”.`); }
    catch { flash('Couldn’t save. Browser storage may be full.', true); }
  };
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
    try { await addImported(JSON.parse(await file.text())); } catch { flash('That file isn’t an OpenClip template.', true); }
    if (fileRef.current) fileRef.current.value = '';
  };
  const pasteCode = async () => {
    const raw = window.prompt('Paste a template code (it starts with OCT1.)')?.trim();
    if (!raw) return;
    try { await addImported(JSON.parse(decodeURIComponent(escape(atob(raw.startsWith('OCT1.') ? raw.slice(5) : raw))))); }
    catch { flash('That code isn’t a valid template.', true); }
  };

  const current = styles.export.applied_template;

  return (
    <div className="space-y-6">
      <TemplateDetailsModal open={!!settingsFor} onClose={() => setSettingsFor(null)} title={`${settingsFor} settings`} withSettings />
      <p className="text-[13px] leading-5 text-text-muted">A template sets the captions, title and layout of every clip at once. Fine-tune anything afterwards in the other tabs; undo takes it back.</p>

      {saved.length > 0 && (
        <section aria-labelledby="tpl-yours" className="space-y-2.5">
          <h3 id="tpl-yours" className="text-sm font-semibold text-text">Yours</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5">
            {saved.map((t) => (
              <div key={t.template_id} className="relative min-w-0">
                <TemplateGalleryCard template={asCard(t)} onClick={() => applySaved(t)} selected={current === `saved:${t.template_id}`} label={`Use ${t.name}`}
                  onSettings={() => void (async () => { if (current !== `saved:${t.template_id}`) await applySaved(t); setSettingsFor(t.name); })()} />
                <SavedMenu
                  template={t}
                  onRename={async () => {
                    const n = window.prompt('Template name', t.name)?.trim();
                    if (!n || n === t.name) return;
                    const u = { ...t, name: n }; await dbSaveTemplate(u); setSaved((p) => p.map((x) => (x.template_id === t.template_id ? u : x)));
                  }}
                  onDuplicate={async () => { const c = { ...t, template_id: crypto.randomUUID().slice(0, 8), name: `${t.name} copy` }; await dbSaveTemplate(c); setSaved((p) => [...p, c]); }}
                  onCopyCode={async () => {
                    const { template_id: _id, ...rest } = t; void _id;
                    try { await navigator.clipboard.writeText('OCT1.' + btoa(unescape(encodeURIComponent(JSON.stringify(rest))))); flash('Template code copied. Anyone can paste it into OpenClip.'); }
                    catch { flash('Couldn’t reach the clipboard.', true); }
                  }}
                  onDownload={() => {
                    const { template_id: _id, ...rest } = t; void _id;
                    const url = URL.createObjectURL(new Blob([JSON.stringify(rest, null, 2)], { type: 'application/json' }));
                    const a = document.createElement('a'); a.href = url; a.download = `${t.name.replace(/[^\w-]/g, '_')}.template.json`; a.click();
                    URL.revokeObjectURL(url);
                  }}
                  onDelete={async () => {
                    if (!window.confirm(`Delete “${t.name}”? This can’t be undone.`)) return;
                    await dbDeleteTemplate(t.template_id); setSaved((p) => p.filter((x) => x.template_id !== t.template_id));
                  }}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {GROUPS.map((g) => (
        <section key={g.key} aria-labelledby={`tpl-${g.key}`} className="space-y-2.5">
          <div>
            <h3 id={`tpl-${g.key}`} className="text-sm font-semibold text-text">{g.title}</h3>
            <p className="text-xs text-text-dim">{g.text}</p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5">
            {PODCAST_TEMPLATES.filter((t) => (t.category ?? 'podcast') === g.key).map((t) => (
              <TemplateGalleryCard key={t.id} template={t} onClick={() => applyPremade(t)} selected={current === t.id}
                onSettings={() => void (async () => { if (current !== t.id) await applyPremade(t); setSettingsFor(t.name); })()} />
            ))}
          </div>
        </section>
      ))}

      <section aria-labelledby="tpl-save" className="space-y-3 rounded-xl bg-white/[0.03] p-4 ring-1 ring-white/[0.07]">
        <h3 id="tpl-save" className="text-sm font-semibold text-text">Keep this look</h3>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void saveCurrent(); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Template name" aria-label="Template name"
            className="min-w-0 flex-1 rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent" />
          <button disabled={!name.trim()} className="rounded-lg bg-white px-3.5 text-xs font-semibold text-black disabled:opacity-40">Save template</button>
        </form>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void importFile(e.target.files?.[0])} />
          <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 text-text-muted hover:text-text"><Upload className="h-3.5 w-3.5" /> Import a file</button>
          <button type="button" onClick={() => void pasteCode()} className="flex items-center gap-1.5 text-text-muted hover:text-text"><ClipboardPaste className="h-3.5 w-3.5" /> Paste a code</button>
          <button type="button" onClick={() => { history.record('reset'); resetToDefaults(); }} className="flex items-center gap-1.5 text-text-muted hover:text-text"><RotateCcw className="h-3.5 w-3.5" /> Start from plain</button>
        </div>
        {note && <p role={note.error ? 'alert' : 'status'} className={cn('flex items-center gap-1.5 text-xs', note.error ? 'text-error' : 'text-success')}>{!note.error && <Check className="h-3.5 w-3.5" />}{note.text}</p>}
      </section>
    </div>
  );
}

function SavedMenu({ template, onRename, onDuplicate, onCopyCode, onDownload, onDelete }: {
  template: Template; onRename: () => void; onDuplicate: () => void; onCopyCode: () => void; onDownload: () => void; onDelete: () => void;
}) {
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
  const item = (label: string, fn: () => void, danger = false) => (
    <button type="button" role="menuitem" onClick={() => { setOpen(false); fn(); }}
      className={cn('block w-full rounded-md px-3 py-2 text-left text-xs hover:bg-white/[0.07]', danger ? 'text-error' : 'text-text')}>{label}</button>
  );
  return (
    <div ref={ref} className="absolute left-1.5 top-1.5">
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={`More for ${template.name}`} onClick={() => setOpen((v) => !v)}
        className="rounded-md bg-black/60 p-1 text-white/85 backdrop-blur hover:bg-black/80"><MoreHorizontal className="h-4 w-4" /></button>
      {open && (
        <div role="menu" className="absolute left-0 z-20 mt-1 w-40 rounded-lg bg-panel p-1 shadow-xl ring-1 ring-white/10">
          {item('Rename', onRename)}{item('Duplicate', onDuplicate)}{item('Copy code to share', onCopyCode)}{item('Download file', onDownload)}{item('Delete', onDelete, true)}
        </div>
      )}
    </div>
  );
}
