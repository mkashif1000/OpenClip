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

/** Save the open project's (or draft brand kit's) settings as a brand kit (new, or into an existing one). */
export async function saveBrandKit(name: string, existingId?: string): Promise<Template> {
  const { dbSaveTemplate, dbGetTemplates } = await import('@/services/db');
  const styleState = useStyleStore.getState();
  const styles = JSON.parse(JSON.stringify(styleState.styles)) as StyleConfig;
  const project = useProjectStore.getState().currentProject;
  const { useClipStore } = await import('@/stores/clipStore');
  const first = useClipStore.getState().clips[0]?.edits;
  const prev = existingId ? (await dbGetTemplates()).find((t) => t.template_id === existingId) : undefined;
  const kitId = prev?.template_id ?? crypto.randomUUID().slice(0, 8);

  const activeLogo = project ? (project.logo_config ?? null) : styleState.draftLogo;
  const activeMusic = project ? (project.music_tracks ?? []) : styleState.draftMusic;

  let logo: LogoConfig | null = null;
  if (activeLogo?.file_id) {
    try { logo = { ...activeLogo, file_id: await copyForKit(activeLogo.file_id, kitId, 'logo') }; }
    catch { logo = prev?.kit?.logo ?? null; }
  }
  const music: MusicTrack[] = [];
  for (const [i, t] of activeMusic.entries()) {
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
  // Keep active project/draft media aligned with the kit's stored copies so KitStatus matches immediately.
  useStyleStore.getState().setDraftLogo(logo);
  useStyleStore.getState().setDraftMusic(music);
  if (project) {
    await useProjectStore.getState().updateCurrentProject({ logo_config: logo ?? undefined, music_tracks: music });
  }
  rememberTemplate(`saved:${kitId}`);
  window.dispatchEvent(new Event('openclip:templates-changed'));
  return t;
}

/** Use a kit on the open project (or brand kit workspace): its look, every setting, its logo and music. */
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
  if (t.kit.logo !== undefined) useStyleStore.getState().setDraftLogo(t.kit.logo ?? null);
  if (t.kit.music) useStyleStore.getState().setDraftMusic(t.kit.music);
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
  format: 'Aspect ratio', extra_formats: 'Extra sizes', export_res: 'Resolution', video_quality: 'Video quality',
  clean_audio: 'Enhance audio', clean_noise: 'Enhance audio', clean_voice: 'Enhance audio', normalize_audio: 'Audio level', loudness: 'Audio loudness',
  broll: 'Auto B-roll', broll_sfx: 'Sound on B-roll cuts', sfx_auto: 'Auto sound effects', sfx_broll: 'Sound on B-roll cuts', sound_effects: 'Sound effects',
  fade_transitions: 'Auto transitions', broll_transition: 'B-roll transition', broll_transition_out: 'B-roll transition',
  auto_zoom: 'Auto zoom', camera_style: 'Zoom style', punch_amount: 'Zoom style', push_in: 'Auto zoom',
  video_filter: 'Colour filter', video_filter_strength: 'Filter strength', video_adjust: 'Colour adjustments', auto_translate: 'Caption translation',
  auto_layouts: 'Layouts', auto_split_faces: 'Layouts', auto_split_people: 'Layouts', auto_split_screen_share: 'Layouts', auto_split_center_captions: 'Layouts',
  gameplay_cam: 'Gameplay camera', screen_cam: 'Screen share host', cam_box: 'Floating camera box', screen_cam_share: 'Host size', layout_divider: 'Layout divider',
  intro_card: 'Intro', outro_card: 'Outro', intro_text: 'Intro text', intro_seconds: 'Intro length', outro_text: 'Outro text', outro_handle: 'Outro handle', outro_seconds: 'Outro length',
  frame: 'Background', frame_bg: 'Background colour', music_bed: 'Music bed', music_pick: 'Music choice',
  remove_silences: 'Remove pauses', silence_level: 'Remove pauses', remove_filler_phrases: 'Remove filler words', pacing: 'Pacing',
  keyword_highlight: 'Highlighted words', auto_emoji: 'Emoji', censor_captions: 'Censor captions', censor_bleep: 'Bleep swears',
  text_labels: 'Text on the video', caption_watermark: 'Watermark',
  hook_card: 'Opening card', face_tracking: 'Camera tracking', face_tracking_mode: 'Camera tracking', subject_tracking: 'Subject tracking',
  auto_hook: 'Auto hook', narrative_clip: 'Multi-section clips',
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export interface KitMediaCompare {
  currentLogo?: LogoConfig | null;
  kitLogo?: LogoConfig | null;
  currentMusic?: MusicTrack[];
  kitMusic?: MusicTrack[];
}

/**
 * What the project's settings change from the kit, in plain words
 * ("Captions", "Auto zoom", …). Empty = exactly the kit.
 */
export function kitChanges(current: StyleConfig, kit: StyleConfig, full: boolean, media?: KitMediaCompare): string[] {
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
  if (full && media) {
    if (!same(media.currentLogo ?? null, media.kitLogo ?? null)) out.add('Logo');
    if (!same(media.currentMusic ?? [], media.kitMusic ?? [])) out.add('Background music');
  }
  return [...out];
}
