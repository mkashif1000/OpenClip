/**
 * Brand kits: a saved template that carries every setting (captions, text on
 * screen, intro/outro, logo, background, layouts, sizes, automatic edits,
 * music), not only the look. Premade kits are the premade templates.
 *
 * Choosing a kit sets everything at once; any change afterwards is still
 * yours, and `kitChanges` lists what no longer matches the kit.
 */

import { useStyleStore } from '@/stores/styleStore';
import { useProjectStore } from '@/stores/projectStore';
import { stylesForTemplate, applyTemplate, rememberTemplate } from '@/lib/applyTemplate';
import { KIT_EXPORT_KEYS, LOOK_EXPORT_KEYS, type ExportSettings, type LogoConfig, type MusicTrack, type StyleConfig, type Template } from '@/types';

type Rec = Record<string, unknown>;

/** The kit part of the export settings. */
export function pickKitExport(exp: Partial<ExportSettings> | null | undefined): Partial<ExportSettings> {
  const out: Rec = {};
  if (!exp) return out;
  for (const key of [...LOOK_EXPORT_KEYS, ...KIT_EXPORT_KEYS]) out[key] = (exp as Rec)[key];
  if (out.frame === undefined) out.frame = 'none';
  return out as Partial<ExportSettings>;
}

export const isKit = (t: Template | undefined | null): boolean => !!t?.kit;

/** Whether every setting is compared against the kit (kits, premade kits), or only the look (old templates). */
export function comparesEverything(id: string, saved: Template[]): boolean {
  if (!id.startsWith('saved:')) return true;
  return !!saved.find((x) => `saved:${x.template_id}` === id)?.kit;
}

/** Copy a file the project uses into the kit's own storage (so the kit survives the project). */
async function copyForKit(fileId: string, kitId: string, tag: string): Promise<string> {
  const { opfsReadFile, opfsWriteFile } = await import('@/services/opfs');
  if (fileId.startsWith(`kit_${kitId}_`)) return fileId;
  const file = await opfsReadFile(fileId);
  const id = `kit_${kitId}_${tag}`;
  await opfsWriteFile(id, file);
  return id;
}

/** Save the open project's settings as a brand kit (new, or into an existing one). */
export async function saveBrandKit(name: string, existingId?: string): Promise<Template> {
  const { dbSaveTemplate, dbGetTemplates } = await import('@/services/db');
  const styles = JSON.parse(JSON.stringify(useStyleStore.getState().styles)) as StyleConfig;
  const project = useProjectStore.getState().currentProject;
  const { useClipStore } = await import('@/stores/clipStore');
  const first = useClipStore.getState().clips[0]?.edits;
  const prev = existingId ? (await dbGetTemplates()).find((t) => t.template_id === existingId) : undefined;
  const kitId = prev?.template_id ?? crypto.randomUUID().slice(0, 8);

  let logo: LogoConfig | null = null;
  if (project?.logo_config?.file_id) {
    try { logo = { ...project.logo_config, file_id: await copyForKit(project.logo_config.file_id, kitId, 'logo') }; }
    catch { logo = prev?.kit?.logo ?? null; }
  }
  const music: MusicTrack[] = [];
  for (const [i, t] of (project?.music_tracks ?? []).entries()) {
    try { music.push({ ...t, path: await copyForKit(t.path, kitId, `music${i}`) }); } catch { /* file gone */ }
  }

  const t: Template = {
    template_id: kitId,
    name: name.trim() || prev?.name || 'My brand kit',
    description: prev?.description ?? '',
    styles: { subtitle: styles.subtitle, title: styles.title, export: { ...styles.export, ...pickKitExport(styles.export), applied_template: `saved:${kitId}` } },
    layout: (first?.layout as Template['layout']) ?? prev?.layout ?? 'standard',
    region_crops: first?.regionCrops,
    layout_range: first?.layoutRange ?? null,
    ...(first?.pipConfig ? { pip_config: first.pipConfig } : {}),
    kit: { logo, music },
  };
  await dbSaveTemplate(t);
  useStyleStore.getState().setExportSettings({ applied_template: `saved:${kitId}` });
  rememberTemplate(`saved:${kitId}`);
  window.dispatchEvent(new Event('openclip:templates-changed'));
  return t;
}

/** Use a kit on the open project: its look, every setting, its logo and music. */
export async function applyBrandKit(id: string, saved: Template[]): Promise<boolean> {
  const ok = await applyTemplate(id, saved);
  if (!ok) return false;
  const t = id.startsWith('saved:') ? saved.find((x) => `saved:${x.template_id}` === id) : undefined;
  // A premade kit sets every switch too (its own defaults), so choosing it is a clean start.
  if (!t) {
    const s = stylesForTemplate(id, saved)?.styles;
    if (s) useStyleStore.getState().setExportSettings({ ...pickKitExport(s.export), applied_template: id });
    return true;
  }
  if (!t.kit) return true;
  useStyleStore.getState().setExportSettings({ ...pickKitExport(t.styles.export), applied_template: id });
  const update = useProjectStore.getState().updateCurrentProject;
  const patch: Rec = {};
  if (t.kit.logo !== undefined) patch.logo_config = t.kit.logo ?? undefined;
  if (t.kit.music) patch.music_tracks = t.kit.music;
  if (Object.keys(patch).length) await update(patch);
  return true;
}

/** The settings a kit stands for (what "no changes" compares against). */
export function kitStyles(id: string | undefined, saved: Template[]): StyleConfig | null {
  if (!id) return null;
  const t = id.startsWith('saved:') ? saved.find((x) => `saved:${x.template_id}` === id) : undefined;
  if (t?.kit) return t.styles;
  return stylesForTemplate(id, saved)?.styles ?? null;
}

/** Friendly names for the settings people notice. Anything else is grouped. */
const NAMES: Record<string, string> = {
  format: 'Aspect ratio', extra_formats: 'Extra sizes', clean_audio: 'Enhance audio', broll: 'Auto B-roll', sfx_auto: 'Auto sound effects',
  sfx_broll: 'Sound on B-roll cuts', fade_transitions: 'Auto transitions', broll_transition: 'B-roll transition', auto_zoom: 'Auto zoom', camera_style: 'Zoom style',
  video_filter: 'Colour filter', video_filter_strength: 'Filter strength', video_adjust: 'Colour adjustments', auto_translate: 'Caption translation',
  auto_layouts: 'Layouts', intro_card: 'Intro', outro_card: 'Outro', intro_text: 'Intro text', outro_text: 'Outro text', outro_handle: 'Outro handle',
  frame: 'Background', frame_bg: 'Background colour', music_bed: 'Music bed', music_pick: 'Music choice', remove_silences: 'Remove pauses',
  keyword_highlight: 'Highlighted words', auto_emoji: 'Emoji', text_labels: 'Text on the video', caption_watermark: 'Watermark',
  hook_card: 'Opening card', face_tracking: 'Face tracking',
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * What the project's settings change from the kit, in plain words
 * ("Captions", "Auto zoom", …). Empty = exactly the kit.
 */
export function kitChanges(current: StyleConfig, kit: StyleConfig, full: boolean): string[] {
  const out = new Set<string>();
  const sub = current.subtitle as unknown as Rec, ksub = kit.subtitle as unknown as Rec;
  for (const k of new Set([...Object.keys(sub), ...Object.keys(ksub)])) {
    if (k.startsWith('tag_')) continue;
    if (!same(sub[k], ksub[k])) { out.add('Captions'); break; }
  }
  const tit = current.title as unknown as Rec, ktit = kit.title as unknown as Rec;
  for (const k of new Set([...Object.keys(tit), ...Object.keys(ktit)])) {
    if (!same(tit[k], ktit[k])) { out.add('Text on screen'); break; }
  }
  const keys: readonly string[] = full ? [...LOOK_EXPORT_KEYS, ...KIT_EXPORT_KEYS] : LOOK_EXPORT_KEYS;
  const exp = current.export as unknown as Rec, kexp = kit.export as unknown as Rec;
  for (const k of keys) {
    if (k === 'width' || k === 'height') continue;
    const a = k === 'frame' ? exp[k] ?? 'none' : exp[k];
    const b = k === 'frame' ? kexp[k] ?? 'none' : kexp[k];
    if (!same(a, b)) out.add(NAMES[k] ?? (k.startsWith('box_') || k.startsWith('hook_') ? 'Video frame' : k.startsWith('card_') ? 'Intro and outro' : 'Other settings'));
  }
  return [...out];
}
