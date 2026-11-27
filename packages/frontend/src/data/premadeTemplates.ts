/**
 * Premade podcast templates. These are read-only presets shipped with the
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

/**
 * Ten complete looks, one per kind of video people clip. Each combines a
 * layout, a caption style and a title style; everything stays editable in
 * the studio afterwards.
 */
export const PODCAST_TEMPLATES: PodcastTemplate[] = [
  // ── Podcasts and interviews ──
  template({
    id: 'pod_title_captions', name: 'Podcast Classic', category: 'podcast', layout: 'standard',
    blurb: 'Speaker full screen, a clean title bar on top and easy-to-read captions.',
    subtitle: captions('podcast'), title: titleLook('black-box'),
  }),
  template({
    id: 'pod_two_speakers', name: 'Two Speakers', category: 'podcast', layout: 'split-2h',
    blurb: 'Host and guest stacked, punchy captions right on the seam.',
    subtitle: captions('punch', { margin_v: 520, words_per_page: 2 }), title: null,
  }),
  template({
    id: 'pod_shorts_hook', name: 'Podcast Shorts', category: 'podcast', layout: 'standard',
    blurb: 'Opens on a two-line headline over a card that grows to full screen, punchy karaoke captions and fast B-roll.',
    subtitle: {
      ...DEFAULT_SUBTITLE_STYLE, preset: 'look', font_name: 'Anton', font_size: 40, bold: false,
      primary_color: '#FFFFFF', highlight_color: '#FF1F1F', outline_color: '#000000', outline_width: 0,
      shadow_color: '#000000', shadow_blur: 7, shadow_x: 0, shadow_y: 2,
      text_case: 'original', words_per_page: 3, reveal: 'page', entrance: 'blurpop', active_style: 'fill',
      margin_v: 478, max_width: 86, position_x: 50, letter_spacing: 0, line_height: 1.1,
    },
    title: {
      ...DEFAULT_TITLE_STYLE, enabled: true, font_name: 'Roboto Condensed', bold: true, caps_bold: true,
      font_size: 32, font_color: '#FFFFFF', line2_color: '#FF1A1A', line2_scale: 1.45,
      highlight_color: '#FFFFFF', accent_color: '#FF1A1A',
      bg_opacity: 0, padding: 0, position: 'top', position_y: 18, max_width: 94, line_height: 1.04,
      text_case: 'original', shadow_color: 'rgba(0,0,0,0)', shadow_blur: 0, shadow_y: 0,
    },
    exportPatch: {
      hook_card: true, hook_seconds: 0, hook_width: 94, hook_height: 52, hook_y: 24, hook_radius: 10, hook_bg: '#000000',
      camera_style: 'punch', punch_amount: 1.7, push_in: true, reaction_shots: true,
      broll_transition: 'ink', broll_transition_out: 'fade', broll_density: 'dense',
      pacing: 'gapless', loudness: 'shorts',
      music_bed: 'ominous', music_bed_volume: 0.1, music_duck: true,
      sfx_broll: 'whoosh-fast-soft',
      frame_rate: 24,
      video_filter: 'punchy', video_filter_strength: 60,
    },
  }),
  template({
    id: 'pod_split_broll', name: 'Split B-roll', category: 'podcast', layout: 'standard',
    blurb: 'Speaker full screen with bold condensed captions in the middle. B-roll either splits the screen (speaker on top, face in view, red seam) or takes the whole frame, cut fast.',
    subtitle: {
      ...DEFAULT_SUBTITLE_STYLE, preset: 'look', font_name: 'Oswald', font_size: 40, bold: true,
      primary_color: '#FFFFFF', highlight_color: '#FFD400', outline_color: '#000000', outline_width: 0,
      shadow_color: '#000000', shadow_blur: 8, shadow_x: 0, shadow_y: 2,
      text_case: 'upper', words_per_page: 3, reveal: 'page', entrance: 'none', active_style: 'color',
      margin_v: 560, max_width: 80, position_x: 50, letter_spacing: 0, line_height: 1.05,
    },
    title: null,
    exportPatch: {
      broll_layout: 'mix', split_line_color: '#E0201B',
      broll_transition: 'cut', broll_transition_out: 'cut', broll_density: 'dense',
      loudness: 'shorts',
    },
  }),
  // ── Creators and talking heads ──
  template({
    id: 'creator_talking_head', name: 'Talking Head', category: 'creator', layout: 'standard',
    blurb: 'Big bold headline and two-word captions that pop: coaching, business, commentary.',
    subtitle: captions('beast'), title: titleLook('headline'),
  }),
  template({
    id: 'creator_tips', name: 'Tips and Tutorials', category: 'creator', layout: 'standard',
    blurb: 'A calm card title and underlined captions that are easy to follow.',
    subtitle: captions('underline'), title: { ...titleLook('navy-card'), layout: 'kicker' },
  }),
  template({
    id: 'creator_motivation', name: 'Motivation', category: 'creator', layout: 'standard',
    blurb: 'One huge word at a time in the middle of the screen. No title.',
    subtitle: captions('one-word', { margin_v: 520 }), title: null,
    exportPatch: { video_filter: 'moody', video_filter_strength: 70 },
  }),
  // ── Gaming ──
  template({
    id: 'gaming_highlight', name: 'Gaming Highlight', category: 'gaming', layout: 'standard',
    blurb: 'Full-screen gameplay, neon title and glowing captions for big plays.',
    subtitle: captions('gamer'), title: titleLook('gamer'),
    exportPatch: { video_filter: 'vivid' },
  }),
  template({
    id: 'gaming_facecam', name: 'Gameplay + Facecam', category: 'gaming', layout: 'gameplay',
    blurb: 'Your face cam on top, the game below, comic captions on the seam.',
    subtitle: captions('comic', { margin_v: 640, words_per_page: 2 }), title: null,
  }),
  // ── Any video ──
  template({
    id: 'social_post', name: 'Social Post', category: 'any', layout: 'boxed',
    blurb: 'Your clip inside a post card: avatar, name, handle and the title as the post text.',
    subtitle: captions('clean-bar', { margin_v: 270 }), title: null,
    exportPatch: { frame: 'post-light', frame_name: 'Your Name', frame_handle: 'yourhandle', frame_verified: true,
      box_width: 88, box_height: 46, box_y: 35, box_radius: 28 },
  }),
  template({
    id: 'social_blur', name: 'Blurred Frame', category: 'any', layout: 'boxed',
    blurb: 'A wide video, uncropped, over a blurred copy of itself. Great for vlogs and screen recordings.',
    subtitle: captions('sweep', { margin_v: 330 }), title: titleLook('clean-bold'),
    exportPatch: { frame: 'blur', box_width: 100, box_height: 34, box_y: 33, box_radius: 0 },
  }),
  template({
    id: 'story_cinematic', name: 'Storytime', category: 'any', layout: 'standard',
    blurb: 'Elegant serif title and soft captions for stories, vlogs and documentaries.',
    subtitle: captions('serif'), title: titleLook('serif-italic'),
    exportPatch: { video_filter: 'cinematic', video_filter_strength: 80 },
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
