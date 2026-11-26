/**
 * Apply a template (premade or saved) to the open project, and remember it
 * as the starting template for new projects.
 *
 * Captions, title and frame become the project style; every clip gets the
 * layout; per-clip template picks are cleared so the preview is what exports.
 */

import { useStyleStore } from '@/stores/styleStore';
import { useClipStore, flushPendingClipWrites } from '@/stores/clipStore';
import { useClipTemplateStore } from '@/stores/clipTemplateStore';
import { getPodcastStyleConfig, getPodcastTemplate } from '@/data/premadeTemplates';
import { autoTitleColors } from '@/lib/titleColors';
import { pickLookExport, type ClipEdits, type StyleConfig, type Template } from '@/types';

const DEFAULT_KEY = 'openclip_default_template';

/** The template new projects start with ('pod_title_captions' until you pick one). */
export function rememberedTemplate(): string {
  try { return localStorage.getItem(DEFAULT_KEY) || 'pod_title_captions'; } catch { return 'pod_title_captions'; }
}
export function rememberTemplate(id: string): void {
  try { localStorage.setItem(DEFAULT_KEY, id); } catch { /* storage unavailable */ }
}

/** Styles for a remembered template id; saved templates are looked up in `saved`. */
export function stylesForTemplate(id: string, saved: Template[] = []): { styles: StyleConfig; layout: Template['layout']; extra: Partial<ClipEdits> } | null {
  if (id.startsWith('saved:')) {
    const t = saved.find((x) => `saved:${x.template_id}` === id);
    if (!t) return null;
    return { styles: JSON.parse(JSON.stringify(t.styles)) as StyleConfig, layout: t.layout,
      extra: { regionCrops: t.region_crops, layoutRange: t.layout_range ?? null, ...(t.pip_config ? { pipConfig: t.pip_config } : {}) } };
  }
  const t = getPodcastTemplate(id);
  if (!t) return null;
  const styles = getPodcastStyleConfig(id) ?? t.styles();
  styles.title.enabled = !t.hideTitle;
  return { styles, layout: t.layout, extra: {} };
}

export async function applyTemplate(id: string, saved: Template[] = []): Promise<boolean> {
  const found = stylesForTemplate(id, saved);
  if (!found) return false;
  const { styles: look, layout, extra } = found;
  const store = useStyleStore.getState();
  store.setStyles({
    subtitle: { ...look.subtitle },
    title: { ...look.title },
    export: { ...store.styles.export, ...pickLookExport(look.export), applied_template: id },
  });
  const { clips, updateClip } = useClipStore.getState();
  const ct = useClipTemplateStore.getState();
  await Promise.all(clips.map((c) => {
    ct.setClipTemplate(c.clip_id, null);
    const edits: ClipEdits = { ...(c.edits ?? {}), layout: layout ?? 'standard', regionCrops: undefined, layoutRange: null, pipConfig: undefined, templateId: undefined, ...extra };
    delete edits.titleFont;
    edits.titleColors = autoTitleColors(c.edits?.customTitle ?? c.title);
    return updateClip(c.clip_id, { edits });
  }));
  await flushPendingClipWrites();
  rememberTemplate(id);
  return true;
}

/** Save the project's current look (captions, title, layout) as a template of your own. */
export async function saveCurrentAsTemplate(name: string): Promise<Template> {
  const { dbSaveTemplate } = await import('@/services/db');
  const styles = useStyleStore.getState().styles;
  const first = useClipStore.getState().clips[0]?.edits;
  const t: Template = {
    template_id: crypto.randomUUID().slice(0, 8), name: name.trim(), description: '', styles: JSON.parse(JSON.stringify(styles)) as StyleConfig,
    layout: (first?.layout as Template['layout']) ?? 'standard', region_crops: first?.regionCrops, layout_range: first?.layoutRange ?? null,
    ...(first?.pipConfig ? { pip_config: first.pipConfig } : {}),
  };
  await dbSaveTemplate(t);
  useStyleStore.getState().setExportSettings({ applied_template: `saved:${t.template_id}` });
  rememberTemplate(`saved:${t.template_id}`);
  window.dispatchEvent(new Event('openclip:templates-changed'));
  return t;
}

/**
 * A different template for one clip (null = back to the project's). The clip
 * gets that template's layout; its captions and title look come from the
 * template in every preview and in the export.
 */
export async function applyTemplateToClip(clipId: string, id: string | null, saved: Template[] = []): Promise<void> {
  const { clips, updateClip } = useClipStore.getState();
  const c = clips.find((x) => x.clip_id === clipId);
  if (!c) return;
  const projectId = useStyleStore.getState().styles.export.applied_template;
  const found = stylesForTemplate(id ?? projectId ?? '', saved);
  const edits: ClipEdits = { ...(c.edits ?? {}), templateId: id ?? undefined };
  if (found) Object.assign(edits, { layout: found.layout ?? 'standard', regionCrops: undefined, layoutRange: null, pipConfig: undefined, ...found.extra });
  delete edits.titleFont;
  edits.titleColors = autoTitleColors(c.edits?.customTitle ?? c.title);
  await updateClip(clipId, { edits });
  await flushPendingClipWrites();
}

let savedCache: Template[] | null = null;
/** Saved templates, loaded once (refreshed when templates change). */
export async function savedTemplates(): Promise<Template[]> {
  if (savedCache) return savedCache;
  const { dbGetTemplates } = await import('@/services/db');
  savedCache = await dbGetTemplates().catch(() => []);
  return savedCache;
}
if (typeof window !== 'undefined') window.addEventListener('openclip:templates-changed', () => { savedCache = null; });

/** The look (captions, title, frame) a clip renders with: its own template, or null for the project's. */
export function clipLook(templateId: string | undefined, saved: Template[]): StyleConfig | null {
  if (!templateId) return null;
  return stylesForTemplate(templateId, saved)?.styles ?? null;
}
