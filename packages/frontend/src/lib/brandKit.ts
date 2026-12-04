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
  // With a playlist the kit points at it (live from the library); otherwise it keeps copies of the tracks.
  const usesPlaylist = !!styles.export.music_playlist;
  const music: MusicTrack[] = [];
  if (!usesPlaylist) for (const [i, t] of activeMusic.entries()) {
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
    kit: { logo, ...(usesPlaylist ? {} : { music }) },
  };
  await dbSaveTemplate(t);
  useStyleStore.getState().setExportSettings({ applied_template: `saved:${kitId}` });
  // Keep active project/draft media aligned with the kit's stored copies so KitStatus matches immediately.
  useStyleStore.getState().setDraftLogo(logo);
  if (!usesPlaylist) useStyleStore.getState().setDraftMusic(music);
  if (project) {
    await useProjectStore.getState().updateCurrentProject({ logo_config: logo ?? undefined, ...(usesPlaylist ? {} : { music_tracks: music }) });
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
  // The same words as the controls (Auto edits rows, Layout, Music & Sound).
  format: 'Size', extra_formats: 'Also export as', export_res: 'Resolution', video_quality: 'Encoding', frame_rate: 'Frame rate',
  clean_audio: 'Clean up the voice', clean_noise: 'Clean up the voice', clean_voice: 'Clean up the voice', normalize_audio: 'Even out loudness', loudness: 'Even out loudness',
  broll: 'Add B-roll', broll_density: 'Add B-roll', broll_autocrop: 'Frame B-roll on its subject', broll_sfx: 'Sound effects', sfx_auto: 'Sound effects', sfx_broll: 'Sound effects', sound_effects: 'Sound effects',
  fade_transitions: 'Fade to black', broll_transition: 'B-roll effects', broll_transition_out: 'B-roll effects',
  auto_zoom: 'Zoom in on moments', camera_style: 'Zoom in on moments', punch_amount: 'Zoom in on moments', push_in: 'Zoom in on moments', reaction_shots: 'Reaction shots',
  video_filter: 'Colour filter', video_filter_strength: 'Colour filter', video_adjust: 'Colour adjustments', auto_translate: 'Translate',
  auto_layouts: 'Layouts', auto_split_faces: 'Layouts', auto_split_people: 'Layouts', auto_split_screen_share: 'Layouts', auto_split_center_captions: 'Captions in the middle while split',
  gameplay_cam: 'Gameplay camera', screen_cam: 'Screen share host', cam_box: 'Floating camera box', screen_cam_share: 'Host size', layout_divider: 'Layout divider',
  intro_card: 'Intro', outro_card: 'Outro', intro_text: 'Intro text', intro_seconds: 'Intro length', outro_text: 'Outro text', outro_handle: 'Outro handle', outro_seconds: 'Outro length',
  frame: 'Video in a frame', frame_bg: 'Video in a frame', music_bed: 'Music', music_beds: 'Music', music_bed_volume: 'Music', music_off: 'Music', music_source: 'Music', music_playlist: 'Music', music_duck: 'Lower the music while someone talks', music_pick: 'Music choice',
  remove_silences: 'Speech cleanup', silence_level: 'Speech cleanup', remove_filler_phrases: 'Speech cleanup', pacing: 'No gaps at all',
  keyword_highlight: 'Highlight key words', auto_emoji: 'Emojis', censor_captions: 'Censor swear words', censor_bleep: 'Censor swear words',
  text_labels: 'Text on the video', caption_watermark: 'Watermark',
  hook_card: 'Video in a frame', hook_grow: 'Video in a frame', hook_ease: 'Video in a frame', hook_title_exit: 'Video in a frame', hook_caption_y: 'Video in a frame', hook_seconds: 'Video in a frame', hook_width: 'Video in a frame', hook_height: 'Video in a frame', hook_y: 'Video in a frame', hook_radius: 'Video in a frame', hook_bg: 'Video in a frame',
  face_tracking: 'Follow the speaker', face_tracking_mode: 'Follow the speaker', subject_tracking: 'Follow things that aren’t faces',
  auto_hook: 'Auto hook', narrative_clip: 'Join the best parts',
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
    if (!same(a, b)) out.add(NAMES[k] ?? (k.startsWith('box_') || k.startsWith('hook_') ? 'Video in a frame' : k.startsWith('card_') ? 'Intro and outro' : 'Other settings'));
  }
  if (full && media) {
    if (!same(media.currentLogo ?? null, media.kitLogo ?? null)) out.add('Logo');
    // A kit that uses a playlist keeps no tracks of its own: the playlist is compared as a setting.
    if (!current.export.music_playlist && !kit.export.music_playlist && !same(media.currentMusic ?? [], media.kitMusic ?? [])) out.add('Background music');
  }
  return [...out];
}
