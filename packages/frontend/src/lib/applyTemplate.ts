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
/**
 * Templates carry a look only. Brand pieces (text on the video, the caption
 * watermark) belong to the project, and an old "Episode #1" label that early
 * versions put in the Podcast Shorts template is removed wherever it is.
 */
export function withoutBrandPieces(styles: StyleConfig): StyleConfig {
  const exp = { ...styles.export } as StyleConfig['export'] & Record<string, unknown>;
  delete exp.text_labels; delete exp.caption_watermark;
  const sub = { ...styles.subtitle } as StyleConfig['subtitle'] & Record<string, unknown>;
  for (const k of Object.keys(sub)) if (k.startsWith('tag_')) delete sub[k];
  return { ...styles, export: exp, subtitle: sub };
}

/** Drop the leftover template "Episode #1" label from a project's own styles. */
export function withoutEpisodeLabel(styles: StyleConfig): StyleConfig {
  const labels = styles.export?.text_labels;
  const sub = styles.subtitle as StyleConfig['subtitle'] & Record<string, unknown>;
  const hasTag = Object.keys(sub ?? {}).some((k) => k.startsWith('tag_'));
  if (!labels?.some(isEpisodeLabel) && !hasTag) return styles;
  const out = withoutBrandPieces(styles);
  const kept = (labels ?? []).filter((l) => !isEpisodeLabel(l));
  return { ...out, export: { ...out.export, ...(kept.length ? { text_labels: kept } : {}), ...(styles.export.caption_watermark ? { caption_watermark: styles.export.caption_watermark } : {}) } };
}
const isEpisodeLabel = (l: { id?: string; text?: string }) => l.id === 'episode' || /^\s*episode\s*#?\s*\d+\s*$/i.test(l.text ?? '');

export function stylesForTemplate(id: string, saved: Template[] = []): { styles: StyleConfig; layout: Template['layout']; extra: Partial<ClipEdits> } | null {
  if (id.startsWith('saved:')) {
    const t = saved.find((x) => `saved:${x.template_id}` === id);
    if (!t) return null;
    const cloned = JSON.parse(JSON.stringify(t.styles)) as StyleConfig;
    return { styles: t.kit ? withoutEpisodeLabel(cloned) : withoutBrandPieces(cloned), layout: t.layout,
      extra: { regionCrops: t.region_crops, layoutRange: t.layout_range ?? null, ...(t.pip_config ? { pipConfig: t.pip_config } : {}) } };
  }
  const t = getPodcastTemplate(id);
  if (!t) return null;
  const styles = withoutBrandPieces(getPodcastStyleConfig(id) ?? t.styles());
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
    export: { ...store.styles.export, ...pickLookExport(look.export), applied_template: id, start_layout: layout && layout !== 'standard' ? layout : undefined },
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

/** The template the project's look came from, and whether it has been customised. */
export async function appliedTemplateInfo(): Promise<{ id: string; name: string; kind: 'saved' | 'premade'; customised: boolean } | null> {
  const id = useStyleStore.getState().styles.export.applied_template;
  if (!id) return null;
  if (id.startsWith('saved:')) {
    const { dbGetTemplates } = await import('@/services/db');
    const t = (await dbGetTemplates().catch(() => [])).find((x) => `saved:${x.template_id}` === id);
    return t ? { id, name: t.name, kind: 'saved', customised: false } : null;
  }
  const t = getPodcastTemplate(id);
  if (!t) return null;
  const { loadTemplateOverride } = await import('./templateOverrides');
  return { id, name: t.name, kind: 'premade', customised: !!loadTemplateOverride(id) };
}

/** Save the current look into the template it came from (the next videos get it too). */
export async function updateAppliedTemplate(): Promise<string | null> {
  const info = await appliedTemplateInfo();
  if (!info) return null;
  const styles = withoutBrandPieces(JSON.parse(JSON.stringify(useStyleStore.getState().styles)) as StyleConfig);
  const first = useClipStore.getState().clips[0]?.edits;
  if (info.kind === 'saved') {
    const { dbGetTemplates, dbSaveTemplate } = await import('@/services/db');
    const t = (await dbGetTemplates()).find((x) => `saved:${x.template_id}` === info.id);
    if (!t) return null;
    if (t.kit) {
      const { saveBrandKit } = await import('@/lib/brandKit');
      await saveBrandKit(t.name, t.template_id);
      return info.name;
    }
    await dbSaveTemplate({ ...t, styles, layout: (first?.layout as Template['layout']) ?? t.layout, region_crops: first?.regionCrops, layout_range: first?.layoutRange ?? null });
  } else {
    const { saveTemplateOverride } = await import('./templateOverrides');
    const e = styles.export;
    const layout = first?.layout;
    saveTemplateOverride(info.id, {
      ...(layout === 'standard' || layout === 'boxed' || layout === 'split-2h' || layout === 'split-2v' ? { layout } : {}),
      subtitle: styles.subtitle, title: styles.title, preset: styles.subtitle.preset,
      box: { radius: e.box_radius ?? 40, width: e.box_width ?? 84, height: e.box_height ?? 52, y: e.box_y ?? 20 },
      frame: { frame: e.frame, frame_name: e.frame_name, frame_handle: e.frame_handle, frame_verified: e.frame_verified, frame_bg: e.frame_bg },
      export: pickLookExport(e),
    });
  }
  window.dispatchEvent(new Event('openclip:templates-changed'));
  return info.name;
}

/** Put a premade template back the way it shipped, and apply it. */
export async function resetAppliedTemplate(): Promise<boolean> {
  const info = await appliedTemplateInfo();
  if (!info || info.kind !== 'premade') return false;
  const { clearTemplateOverride } = await import('./templateOverrides');
  clearTemplateOverride(info.id);
  window.dispatchEvent(new Event('openclip:templates-changed'));
  return applyTemplate(info.id);
}
