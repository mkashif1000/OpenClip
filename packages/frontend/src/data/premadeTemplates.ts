/**
 * Premade brand kits. These are read-only presets shipped with the
 * app — the user clicks a tile to apply the bundled styles + layout to all
 * clips in the current project.
 *
 * A template here is just a partial StyleConfig + layout hint + sensible
 * defaults for the customizer drawer. Applying it overwrites the global
 * project styles via styleStore.setStyles().
 */

import type { StyleConfig, CaptionPreset, SubtitleStyle, TitleStyle } from '@/types';
import { findLook } from '@/data/captionLooks';
import { TITLE_LOOKS } from '@/data/titleLooks';
import {
  DEFAULT_SUBTITLE_STYLE, DEFAULT_TITLE_STYLE, DEFAULT_EXPORT,
} from '@/types';
import { loadTemplateOverride } from '@/lib/templateOverrides';
import { presetStyle } from '@/services/thumbnailStyle';
import { autoLayoutPatch } from '@/lib/autoLayouts';

export interface PodcastTemplate {
  id: string;
  name: string;
  blurb: string;
  /** Which gallery section the tile renders in (default: 'podcast'). */
  category?: 'podcast' | 'creator' | 'gaming' | 'any';
  /** "Hides" the title overlay (kept enabled to support the customizer's preview). */
  hideTitle?: boolean;
  /** Layout for clips that adopt this template. */
  layout: 'standard' | 'boxed' | 'split-2h' | 'split-2v' | 'gameplay';
  /** Default caption preset; the customizer can change it. */
  captionPreset: CaptionPreset;
  /** Pre-baked style overrides applied on top of the project defaults. */
  styles: () => StyleConfig;
}


/** Use a caption style from the library, keeping the template's placement. */
function captions(id: string, patch: Partial<SubtitleStyle> = {}): SubtitleStyle {
  const look = findLook(id);
  return { ...(look ? look.style : DEFAULT_SUBTITLE_STYLE), ...patch };
}
function titleLook(id: string, patch: Partial<TitleStyle> = {}): TitleStyle {
  const look = TITLE_LOOKS.find((l) => l.id === id);
  return { ...(look ? look.style : DEFAULT_TITLE_STYLE), enabled: true, ...patch };
}
const NO_TITLE: TitleStyle = { ...DEFAULT_TITLE_STYLE, enabled: false, bg_opacity: 0 };

function template(t: Omit<PodcastTemplate, 'styles' | 'captionPreset'> & {
  subtitle: SubtitleStyle; title: TitleStyle | null; exportPatch?: Partial<StyleConfig['export']>;
}): PodcastTemplate {
  const { subtitle, title, exportPatch, ...rest } = t;
  return {
    ...rest,
    hideTitle: !title,
    captionPreset: subtitle.preset ?? 'look',
    styles: () => ({
      subtitle: { ...subtitle },
      title: { ...(title ?? NO_TITLE) },
      export: { ...DEFAULT_EXPORT, frame: 'none', ...exportPatch },
    }),
  };
}

/** Automatic sound effects from one of the built-in packs. */
const sfx = (pack: string, amount: 'light' | 'normal' | 'dense' = 'normal'): Partial<StyleConfig['export']> =>
  ({ sfx_auto: true, sfx_pack: pack, ...(amount === 'normal' ? {} : { sfx_amount: amount }) });
/** Built-in music under the voice; more than one mood shuffles per clip. */
const music = (beds: string[], volume = 0.1): Partial<StyleConfig['export']> => ({
  music_source: 'builtin', music_bed: beds[0], ...(beds.length > 1 ? { music_beds: beds } : {}),
  music_bed_volume: volume, music_duck: true,
});
/** The headline frame that opens the clip and grows to full screen (as in Podcast Shorts). */
const OPENING_FRAME: Partial<StyleConfig['export']> = {
  hook_card: true, hook_seconds: 0, hook_width: 94, hook_height: 52, hook_y: 24, hook_radius: 10, hook_bg: '#000000',
};
/** A two-line opening headline: white first line, coloured larger second line. */
function hookTitle(font: string, accent: string, patch: Partial<TitleStyle> = {}): TitleStyle {
  return {
    ...DEFAULT_TITLE_STYLE, enabled: true, font_name: font, bold: true, caps_bold: true,
    font_size: 32, font_color: '#FFFFFF', line2_color: accent, line2_scale: 1.45,
    highlight_color: '#FFFFFF', accent_color: accent,
    bg_opacity: 0, padding: 0, position: 'top', position_y: 18, max_width: 94, line_height: 1.04,
    text_case: 'original', shadow_color: 'rgba(0,0,0,0)', shadow_blur: 0, shadow_y: 0, ...patch,
  };
}

/**
 * Complete brand kits, one per kind of video people clip. Each sets the
 * captions, the text on screen, the layout and the automatic edits (zooms,
 * B-roll, sound effects, music, colour); everything stays editable.
 */
export const PODCAST_TEMPLATES: PodcastTemplate[] = [
  // ── Podcasts and interviews ──
  template({
    id: 'pod_title_captions', name: 'Podcast Classic', category: 'podcast', layout: 'standard',
    blurb: 'Speaker full screen with a clean title card, easy captions with key words in green, gentle zooms and soft sounds. Splits the screen when two people talk.',
    subtitle: captions('podcast', { keyword_color: '#4ADE80' }), title: titleLook('black-box'),
    exportPatch: {
      ...autoLayoutPatch(['split-2h']), auto_zoom: true, keyword_highlight: true,
      ...sfx('podcast', 'light'),
    },
  }),
  template({
    id: 'pod_two_speakers', name: 'Two Speakers', category: 'podcast', layout: 'split-2h',
    blurb: 'Host and guest stacked, with dark caption boxes on the seam that read well over both faces. Three or four people get their own layouts.',
    subtitle: captions('reap-pro-box', { margin_v: 560, words_per_page: 3 }), title: null,
    exportPatch: {
      ...autoLayoutPatch(['split-2h', 'split-3', 'split-4']), auto_split_center_captions: true,
      split_line_color: '#FFFFFF', split_line_width: 4,
      ...sfx('podcast', 'light'),
    },
  }),
  template({
    id: 'pod_shorts_hook', name: 'Podcast Shorts', category: 'podcast', layout: 'standard',
    blurb: 'Opens on a two-line headline over a frame that grows to full screen, punchy karaoke captions, fast B-roll, punch-ins and dark music.',
    subtitle: {
      ...DEFAULT_SUBTITLE_STYLE, preset: 'look', font_name: 'Anton', font_size: 40, bold: false,
      primary_color: '#FFFFFF', highlight_color: '#FF1F1F', outline_color: '#000000', outline_width: 0,
      shadow_color: '#000000', shadow_blur: 7, shadow_x: 0, shadow_y: 2,
      text_case: 'original', words_per_page: 3, reveal: 'page', entrance: 'blurpop', active_style: 'fill',
      margin_v: 478, max_width: 86, position_x: 50, letter_spacing: 0, line_height: 1.1,
    },
    title: hookTitle('Roboto Condensed', '#FF1A1A'),
    exportPatch: {
      thumbnail: presetStyle('story-panel', { aspect: '9:16', frame: 'middle' }),
      ...OPENING_FRAME,
      camera_style: 'punch', punch_amount: 1.7, push_in: true, reaction_shots: true,
      broll: true, broll_transition: 'ink', broll_transition_out: 'fade', broll_density: 'dense',
      pacing: 'gapless', loudness: 'shorts',
      ...music(['ominous']), ...sfx('punchy'), sfx_broll: 'whoosh-fast-soft',
      frame_rate: 24, video_filter: 'punchy', video_filter_strength: 60,
    },
  }),
  template({
    id: 'pod_split_broll', name: 'Split B-roll', category: 'podcast', layout: 'standard',
    blurb: 'Bold condensed captions in the middle. B-roll either splits the screen (speaker on top, red seam) or takes the whole frame, cut fast.',
    subtitle: {
      ...DEFAULT_SUBTITLE_STYLE, preset: 'look', font_name: 'Oswald', font_size: 40, bold: true,
      primary_color: '#FFFFFF', highlight_color: '#FFD400', outline_color: '#000000', outline_width: 0,
      shadow_color: '#000000', shadow_blur: 8, shadow_x: 0, shadow_y: 2,
      text_case: 'upper', words_per_page: 3, reveal: 'page', entrance: 'none', active_style: 'color',
      margin_v: 560, max_width: 80, position_x: 50, letter_spacing: 0, line_height: 1.05,
    },
    title: null,
    exportPatch: {
      broll: true, broll_layout: 'mix', split_line_color: '#E0201B',
      broll_transition: 'cut', broll_transition_out: 'cut', broll_density: 'dense',
      camera_style: 'punch', punch_amount: 1.4, loudness: 'shorts',
      ...sfx('punchy'), sfx_broll: 'whoosh-fast-soft',
    },
  }),
  template({
    id: 'pod_interview', name: 'Interview', category: 'podcast', layout: 'standard',
    blurb: 'Quiet and premium: soft white captions, small tracked-caps title, muted colour. Two, three or four people get split automatically.',
    subtitle: captions('reap-zen', { margin_v: 300 }), title: titleLook('caps-tracked', { highlight_color: '#E7D3A8' }),
    exportPatch: {
      ...autoLayoutPatch(['split-2h', 'split-3', 'split-4']),
      auto_zoom: true, ...sfx('clean', 'light'), ...music(['airy'], 0.07),
      video_filter: 'matte', video_filter_strength: 55,
    },
  }),
  template({
    id: 'pod_late_night', name: 'Late Night', category: 'podcast', layout: 'standard',
    blurb: 'Warm, moody grade with glowing italic captions and a serif title. For deep conversations and stories told after dark.',
    subtitle: captions('reap-lumina'), title: titleLook('serif-italic', { highlight_color: '#FDE68A' }),
    exportPatch: {
      ...autoLayoutPatch(['split-2h']), auto_zoom: true, push_in: true,
      ...music(['sirens', 'sector'], 0.08), ...sfx('clean', 'light'),
      video_filter: 'moody', video_filter_strength: 55,
    },
  }),
  template({
    id: 'pod_stacked_story', name: 'Stacked Story', category: 'podcast', layout: 'standard',
    blurb: 'Cinematic interview clips: a boxed headline for the first seconds, small captions with one big stand-out word that changes look every line, small subtitles over B-roll and a soft music bed. Mark the host in Edit and their lines turn yellow.',
    subtitle: {
      ...DEFAULT_SUBTITLE_STYLE, preset: 'look', font_name: 'Inter', font_size: 32, bold: false,
      primary_color: '#FFFFFF', highlight_color: '#FFFFFF', outline_color: '#000000', outline_width: 0,
      shadow_color: '#000000B3', shadow_blur: 10, shadow_x: 0, shadow_y: 2,
      text_case: 'lower', words_per_page: 4, reveal: 'word', entrance: 'blur', active_style: 'none',
      margin_v: 345, max_width: 78, position_x: 50, text_align: 'left', letter_spacing: 0, line_height: 1.05,
      emphasis: 'keyword', emphasis_scale: 1.8,
      emphasis_looks: [
        { font_name: 'Inter', bold: true, text_case: 'upper', color: '#FFFFFF' },
        { font_name: 'Playfair Display', bold: false, italic: false, text_case: 'lower', color: '#FFFFFF', scale: 2 },
        { font_name: 'Inter', bold: true, text_case: 'lower', color: '#E5484D' },
        { font_name: 'Inter', bold: true, italic: true, text_case: 'upper', color: '#F5C518' },
      ],
      speaker2_color: '#F5C518', broll_captions: 'plain',
    },
    title: {
      ...DEFAULT_TITLE_STYLE, enabled: true, show_seconds: 2, layout: 'lines', font_name: 'Inter', bold: true, caps_bold: true,
      text_case: 'upper', font_size: 30, font_color: '#FFFFFF', highlight_color: '#E5484D', accent_color: '#E5484D',
      bg_color: '#000000', bg_opacity: 1, padding: 10, border_radius: 0, position: 'center', position_y: 47,
      position_x: 50, max_width: 84, line_height: 1.12, letter_spacing: 0, text_align: 'center',
      outline_width: 0, shadow_color: 'rgba(0,0,0,0)', shadow_blur: 0, shadow_x: 0, shadow_y: 0,
    },
    exportPatch: {
      thumbnail: presetStyle('interview-tag', { aspect: '9:16', frame: 'middle' }),
      ...autoLayoutPatch(['split-2h']), auto_zoom: true, keyword_highlight: false,
      broll: true, broll_layout: 'full', broll_transition: 'fade', broll_transition_out: 'fade', broll_density: 'normal',
      video_filter: 'cinematic', video_filter_strength: 60,
      ...music(['airy', 'sirens'], 0.08), ...sfx('clean', 'light'), sfx_broll: 'whoosh-fast-soft',
      outro_card: true, outro_text: 'Watch the full episode', outro_seconds: 2,
    },
  }),

  // ── Creators and talking heads ──
  template({
    id: 'creator_talking_head', name: 'Talking Head', category: 'creator', layout: 'standard',
    blurb: 'Big bold headline and two-word captions that pop, punch-ins, emojis and B-roll: coaching, business, commentary.',
    subtitle: captions('beast'), title: titleLook('headline'),
    exportPatch: {
      camera_style: 'punch', punch_amount: 1.35, auto_emoji: true, keyword_highlight: true,
      broll: true, broll_transition: 'pop', ...sfx('standard'), video_filter: 'vivid', video_filter_strength: 45,
    },
  }),
  template({
    id: 'creator_tips', name: 'Tips and Tutorials', category: 'creator', layout: 'standard',
    blurb: 'Calm and readable: clean captions with orange key words, a modern title, and screen recordings split with your camera.',
    subtitle: captions('reap-yc', { keyword_color: '#F97316' }), title: titleLook('grotesk', { highlight_color: '#FDBA74' }),
    exportPatch: {
      ...autoLayoutPatch(['screen']), auto_zoom: true, keyword_highlight: true,
      broll: true, broll_density: 'light', broll_transition: 'slide', ...sfx('clean', 'light'),
    },
  }),
  template({
    id: 'creator_motivation', name: 'Motivation', category: 'creator', layout: 'standard',
    blurb: 'One huge word at a time over a dark cinematic grade, a slow push-in and driving music.',
    subtitle: captions('one-word', { margin_v: 520, outline_width: 0, shadow_blur: 18, shadow_color: '#000000E6' }), title: null,
    exportPatch: {
      push_in: true, auto_zoom: true, ...music(['pulse', 'ominous'], 0.12), ...sfx('clean', 'light'),
      video_filter: 'moody', video_filter_strength: 65, fade_transitions: true,
    },
  }),
  template({
    id: 'creator_business', name: 'Business & Money', category: 'creator', layout: 'standard',
    blurb: 'Opens on a headline frame, then dark caption boxes with gold key words, cash and reveal sounds, and B-roll for every number.',
    subtitle: captions('reap-pro-box', { keyword_color: '#FFD43B' }), title: hookTitle('Inter', '#FFD43B'),
    exportPatch: {
      ...OPENING_FRAME, camera_style: 'punch', punch_amount: 1.3, keyword_highlight: true,
      broll: true, broll_transition: 'whip', ...sfx('standard'), ...music(['sector'], 0.08),
      video_filter: 'cool', video_filter_strength: 40,
    },
  }),
  template({
    id: 'creator_tech', name: 'Tech Review', category: 'creator', layout: 'standard',
    blurb: 'Crisp grotesk captions with blue key words, digital clicks and beeps, cool colour and B-roll of what you talk about.',
    subtitle: captions('reap-tech-talk', { keyword_color: '#38BDF8' }), title: titleLook('grotesk', { highlight_color: '#38BDF8' }),
    exportPatch: {
      ...autoLayoutPatch(['screen']), auto_zoom: true, keyword_highlight: true,
      broll: true, broll_transition: 'zoom', ...sfx('digital'),
      video_filter: 'cool', video_filter_strength: 50,
    },
  }),
  template({
    id: 'creator_minimal', name: 'Minimal', category: 'creator', layout: 'boxed',
    blurb: 'Your video in a rounded frame on near-black, small lowercase captions and a quiet title. No zooms, no sounds.',
    subtitle: captions('lowercase', { margin_v: 250, font_size: 50 }), title: titleLook('modern', { position_y: 14 }),
    exportPatch: {
      frame: 'color', frame_bg: '#111113', box_width: 88, box_height: 46, box_y: 26, box_radius: 28,
      ...music(['airy'], 0.07), video_filter: 'dreamy', video_filter_strength: 40,
    },
  }),
  template({
    id: 'creator_fitness', name: 'Fitness Hype', category: 'creator', layout: 'standard',
    blurb: 'Huge condensed captions, hard punch-ins, loud hits and fast music for workouts, sport and transformations.',
    subtitle: captions('reap-kinetic', { highlight_color: '#A3E635' }), title: titleLook('impact', { highlight_color: '#A3E635' }),
    exportPatch: {
      camera_style: 'punch', punch_amount: 1.6, reaction_shots: true, pacing: 'gapless', loudness: 'shorts',
      ...sfx('punchy', 'dense'), ...music(['pulse'], 0.14), frame_rate: 30,
      video_filter: 'punchy', video_filter_strength: 65,
    },
  }),
  template({
    id: 'creator_vlog', name: 'Vlog Diary', category: 'creator', layout: 'standard',
    blurb: 'Handwritten captions and title, a warm golden grade, emojis and calm music. Feels like a personal diary.',
    subtitle: captions('handwritten'), title: titleLook('handwritten'),
    exportPatch: {
      auto_emoji: true, auto_zoom: true, ...sfx('clean', 'light'), ...music(['airy'], 0.1),
      video_filter: 'golden', video_filter_strength: 55,
    },
  }),

  // ── Gaming ──
  template({
    id: 'gaming_highlight', name: 'Gaming Highlight', category: 'gaming', layout: 'standard',
    blurb: 'Full-screen gameplay with glowing boxed captions, an electric title, digital sounds and punch-ins on the big plays.',
    subtitle: captions('reap-galaxy'), title: titleLook('electric'),
    exportPatch: {
      camera_style: 'punch', punch_amount: 1.4, ...sfx('digital', 'dense'),
      video_filter: 'vivid', video_filter_strength: 55, frame_rate: 30,
    },
  }),
  template({
    id: 'gaming_facecam', name: 'Gameplay + Facecam', category: 'gaming', layout: 'gameplay',
    blurb: 'Your face cam on top, the game below, chunky white captions with yellow highlights on the seam.',
    subtitle: captions('reap-hype', { margin_v: 640, words_per_page: 2 }), title: null,
    exportPatch: {
      ...autoLayoutPatch(['gameplay']), split_line_color: '#FACC15', split_line_width: 4,
      ...sfx('digital'), video_filter: 'vivid', video_filter_strength: 40, frame_rate: 30,
    },
  }),
  template({
    id: 'gaming_stream', name: 'Stream Clips', category: 'gaming', layout: 'standard',
    blurb: 'Neon cyan karaoke captions, a heavy title and emojis for funny stream moments and reactions.',
    subtitle: captions('reap-surge'), title: titleLook('dela', { highlight_color: '#22D3EE' }),
    exportPatch: {
      ...autoLayoutPatch(['gameplay']), auto_emoji: true, reaction_shots: true, camera_style: 'punch', punch_amount: 1.5,
      ...sfx('punchy', 'dense'), video_filter: 'vivid', video_filter_strength: 50, frame_rate: 30,
    },
  }),

  // ── Any video ──
  template({
    id: 'social_post', name: 'Social Post', category: 'any', layout: 'boxed',
    blurb: 'Your clip inside a post card: avatar, name, handle and the title as the post text.',
    subtitle: captions('clean-bar', { margin_v: 270 }), title: null,
    exportPatch: { frame: 'post-light', frame_name: 'Your Name', frame_handle: 'yourhandle', frame_verified: true,
      box_width: 88, box_height: 46, box_y: 35, box_radius: 28, ...sfx('clean', 'light') },
  }),
  template({
    id: 'social_blur', name: 'Blurred Frame', category: 'any', layout: 'boxed',
    blurb: 'A wide video, uncropped, over a blurred copy of itself. Great for vlogs and screen recordings.',
    subtitle: captions('sweep', { margin_v: 330 }), title: titleLook('clean-bold'),
    exportPatch: { frame: 'blur', box_width: 100, box_height: 34, box_y: 33, box_radius: 0, ...sfx('clean', 'light') },
  }),
  template({
    id: 'story_cinematic', name: 'Storytime', category: 'any', layout: 'standard',
    blurb: 'Elegant serif title and soft captions over a cinematic grade, slow push-ins and mysterious music.',
    subtitle: captions('serif'), title: titleLook('serif-italic'),
    exportPatch: {
      push_in: true, auto_zoom: true, ...music(['sirens'], 0.08), ...sfx('clean', 'light'),
      video_filter: 'cinematic', video_filter_strength: 80, fade_transitions: true,
    },
  }),
  template({
    id: 'any_news', name: 'News Flash', category: 'any', layout: 'standard',
    blurb: 'A red breaking-news title, a dark caption bar that types along, B-roll and a tense music bed.',
    subtitle: captions('reap-ticker'), title: titleLook('breaking'),
    exportPatch: {
      broll: true, broll_transition: 'wipe', auto_zoom: true, ...sfx('standard', 'light'), ...music(['sector'], 0.08),
    },
  }),
  template({
    id: 'any_documentary', name: 'Documentary', category: 'any', layout: 'standard',
    blurb: 'Plain sentence captions, a paper card title, film colour, slow fades between B-roll and a cold music bed.',
    subtitle: captions('documentary'), title: titleLook('paper'),
    exportPatch: {
      broll: true, broll_density: 'light', broll_transition: 'fade', broll_transition_out: 'fade',
      push_in: true, fade_transitions: true, ...music(['sector', 'airy'], 0.08),
      video_filter: 'cinematic', video_filter_strength: 60, frame_rate: 24,
    },
  }),
  template({
    id: 'any_comedy', name: 'Comedy', category: 'any', layout: 'standard',
    blurb: 'Bouncy captions, a white sticker title, emojis, reaction shots and plenty of sounds for skits and funny moments.',
    subtitle: captions('reap-wiggle'), title: titleLook('white-sticker'),
    exportPatch: {
      auto_emoji: true, reaction_shots: true, camera_style: 'punch', punch_amount: 1.5,
      ...sfx('standard', 'dense'), video_filter: 'vivid', video_filter_strength: 45,
    },
  }),
];

export function getPodcastTemplate(id: string): PodcastTemplate | undefined {
  const template = PODCAST_TEMPLATES.find((t) => t.id === id);
  if (!template) return undefined;
  const saved = loadTemplateOverride(id);
  return { ...template, layout: saved?.layout ?? template.layout,
    hideTitle: saved?.title.enabled === undefined ? template.hideTitle : !saved.title.enabled };

}

/**
 * Resolve a podcast template's effective StyleConfig: its built-in defaults
 * merged with the user's saved cross-project customizations (if any). Used by
 * the renderer so a per-clip template assignment produces exactly what the user
 * configured/saved in the drawer.
 */
export function getPodcastStyleConfig(id: string): StyleConfig | undefined {
  const tpl = getPodcastTemplate(id);
  if (!tpl) return undefined;
  const s = tpl.styles();
  s.title.enabled = !tpl.hideTitle;
  const ov = loadTemplateOverride(id);
  if (ov) {
    s.subtitle = { ...s.subtitle, ...ov.subtitle, preset: ov.preset };
    s.title = { ...s.title, ...ov.title };
    s.export = {
      ...s.export,
      box_radius: ov.box.radius,
      box_width: ov.box.width,
      box_height: ov.box.height,
      box_y: ov.box.y,
      ...(ov.frame ?? {}),
      ...(ov.export ?? {}),
    };
  }
  return s;
}
