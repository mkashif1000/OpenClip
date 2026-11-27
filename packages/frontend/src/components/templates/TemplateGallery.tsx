import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2 } from 'lucide-react';
import { PODCAST_TEMPLATES, type PodcastTemplate } from '@/data/premadeTemplates';
import { TemplateGalleryCard } from '@/components/styles/TemplateGalleryCard';
import { applyTemplate, applyTemplateToClip } from '@/lib/applyTemplate';
import { useClipStore } from '@/stores/clipStore';
import { TemplateDetailsModal } from '@/components/templates/TemplateDetails';
import { dbGetTemplates } from '@/services/db';
import { useStyleStore } from '@/stores/styleStore';
import type { StyleConfig, Template } from '@/types';
import { cn } from '@/lib/cn';

const GROUPS = [
  { key: 'all', label: 'All' },
  { key: 'yours', label: 'Yours' },
  { key: 'podcast', label: 'Podcasts' },
  { key: 'creator', label: 'Creators' },
  { key: 'gaming', label: 'Gaming' },
  { key: 'any', label: 'Any video' },
] as const;

function asCard(t: Template): PodcastTemplate {
  return {
    id: `saved:${t.template_id}`, name: t.name, blurb: t.description || 'Your template',
    layout: (['standard', 'boxed', 'split-2h', 'split-2v'].includes(t.layout ?? '') ? t.layout : 'standard') as PodcastTemplate['layout'],
    captionPreset: t.styles.subtitle.preset ?? 'karaoke', styles: () => JSON.parse(JSON.stringify(t.styles)) as StyleConfig,
  };
}

/**
 * Template cards (yours first), filtered by kind. Picking one applies it to
 * the whole project: captions, title and layout of every clip, exactly as the
 * Templates tab does, so every preview and the export match.
 */
export function TemplateGallery({ onPicked, cardWidth = 120, clipId }: { onPicked?: (id: string) => void; cardWidth?: number; clipId?: string }) {
  const projectTemplate = useStyleStore((s) => s.styles.export.applied_template);
  const clipTemplate = useClipStore((s) => (clipId ? s.clips.find((c) => c.clip_id === clipId)?.edits?.templateId : undefined));
  const current = clipId ? clipTemplate : projectTemplate;
  const [saved, setSaved] = useState<Template[]>([]);
  const [group, setGroup] = useState<(typeof GROUPS)[number]['key']>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  useEffect(() => {
    const load = () => { dbGetTemplates().then(setSaved).catch(() => {}); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);

  const cards: PodcastTemplate[] = [
    ...(group === 'all' || group === 'yours' ? saved.map(asCard) : []),
    ...(group === 'yours' ? [] : PODCAST_TEMPLATES.filter((t) => group === 'all' || (t.category ?? 'podcast') === group)),
  ];
  const pick = async (id: string) => {
    setBusy(id);
    try {
      if (clipId) await applyTemplateToClip(clipId, id, saved);
      else await applyTemplate(id, saved);
      onPicked?.(id);
    } finally { setBusy(null); }
  };
  const resetToProject = async () => {
    if (!clipId) return;
    setBusy('project');
    try { await applyTemplateToClip(clipId, null, saved); onPicked?.(''); } finally { setBusy(null); }
  };

  return (
    <div className="space-y-3">
      <TemplateDetailsModal open={!!settingsFor} onClose={() => setSettingsFor(null)} title={`${settingsFor} settings`} withSettings />
      {clipId && (
        <button type="button" onClick={() => void resetToProject()} disabled={!!busy} aria-pressed={!current}
          className={cn('flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm ring-1 transition-colors',
            !current ? 'bg-white/10 text-text ring-white/40' : 'text-text-muted ring-white/10 hover:text-text hover:ring-white/25')}>
          <span className="flex-1"><span className="font-medium">Same as all clips</span><span className="block text-xs text-text-dim">Use the project's template for this clip.</span></span>
          {busy === 'project' && <Loader2 className="h-4 w-4 animate-spin" />}
        </button>
      )}
      <div role="tablist" aria-label="Kind of template" className="flex flex-wrap gap-1.5">
        {GROUPS.filter((g) => g.key !== 'yours' || saved.length).map((g) => (
          <button key={g.key} type="button" role="tab" aria-selected={group === g.key} onClick={() => setGroup(g.key)}
            className={cn('rounded-full px-3 py-1 text-xs font-medium ring-1', group === g.key ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text')}>{g.label}</button>
        ))}
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cardWidth}px, 1fr))` }}>
        {cards.map((t) => (
          <div key={t.id} className="relative min-w-0">
            <TemplateGalleryCard template={t} selected={current === t.id} disabled={!!busy} onClick={() => void pick(t.id)} label={`Use ${t.name}`}
              onSettings={clipId ? undefined : () => void (async () => { if (current !== t.id) await applyTemplate(t.id, saved); setSettingsFor(t.name); })()} />
            {busy === t.id && <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/50"><Loader2 className="h-5 w-5 animate-spin text-white" /></span>}
          </div>
        ))}
      </div>
      {!cards.length && <p className="text-xs text-text-dim">No templates here yet. Save one in the Templates tab.</p>}
    </div>
  );
}

/** The same gallery in a window (Export). */
export function TemplateGalleryModal({ open, onClose, clipId, clipName }: { open: boolean; onClose: () => void; clipId?: string; clipName?: string }) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Choose a template" className="flex max-h-[90dvh] w-full max-w-[980px] flex-col overflow-hidden rounded-2xl bg-panel ring-1 ring-white/10">
        <header className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold text-text">{clipId ? `Template for ${clipName ? `"${clipName}"` : 'this clip'}` : 'Choose a template'}</h2>
            <p className="text-xs text-text-dim">{clipId
              ? 'Only this clip changes. Picking a template for all clips later resets it.'
              : 'Sets the captions, title and layout of every clip. Fine-tune it in the Templates tab.'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5"><TemplateGallery onPicked={onClose} cardWidth={140} clipId={clipId} /></div>
      </div>
    </div>,
    document.body,
  );
}

/** Name of the template in use, for buttons. */
export function useCurrentTemplateName(): string {
  const id = useStyleStore((s) => s.styles.export.applied_template);
  const [saved, setSaved] = useState<Template[]>([]);
  useEffect(() => { if (id?.startsWith('saved:')) dbGetTemplates().then(setSaved).catch(() => {}); }, [id]);
  if (!id) return 'Your own style';
  if (id.startsWith('saved:')) return saved.find((t) => `saved:${t.template_id}` === id)?.name ?? 'Your template';
  return PODCAST_TEMPLATES.find((t) => t.id === id)?.name ?? 'Your own style';
}

/** Name of the template a clip uses on its own, or null when it follows the project's. */
export function useClipTemplateName(templateId: string | undefined): string | null {
  const [saved, setSaved] = useState<Template[]>([]);
  useEffect(() => { if (templateId?.startsWith('saved:')) dbGetTemplates().then(setSaved).catch(() => {}); }, [templateId]);
  if (!templateId) return null;
  if (templateId.startsWith('saved:')) return saved.find((t) => `saved:${t.template_id}` === templateId)?.name ?? 'Your template';
  return PODCAST_TEMPLATES.find((t) => t.id === templateId)?.name ?? 'Own template';
}
