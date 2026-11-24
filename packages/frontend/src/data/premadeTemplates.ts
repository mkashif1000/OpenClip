/**
 * Premade podcast templates. These are read-only presets shipped with the
 * app — the user clicks a tile to apply the bundled styles + layout to all
 * clips in the current project.
 *
 * A template here is just a partial StyleConfig + layout hint + sensible
 * defaults for the customizer drawer. Applying it overwrites the global
 * project styles via styleStore.setStyles().
 */

import type { StyleConfig, CaptionPreset } from '@/types';
import {
  DEFAULT_SUBTITLE_STYLE, DEFAULT_TITLE_STYLE, DEFAULT_EXPORT,
} from '@/types';
import { loadTemplateOverride } from '@/lib/templateOverrides';

export interface PodcastTemplate {
  id: string;
  name: string;
  blurb: string;
  /** Which gallery section the tile renders in (default: 'podcast'). */
  category?: 'podcast' | 'creator' | 'social';
  /** "Hides" the title overlay (kept enabled to support the customizer's preview). */
  hideTitle?: boolean;
  /** Layout for clips that adopt this template. */
  layout: 'standard' | 'boxed' | 'split-2h' | 'split-2v';
  /** Default caption preset; the customizer can change it. */
  captionPreset: CaptionPreset;
  /** Pre-baked style overrides applied on top of the project defaults. */
  styles: () => StyleConfig;
}

const baseStyles = (): StyleConfig => ({
  subtitle: { ...DEFAULT_SUBTITLE_STYLE },
  title: { ...DEFAULT_TITLE_STYLE },
  export: { ...DEFAULT_EXPORT },
});

export const PODCAST_TEMPLATES: PodcastTemplate[] = [
  {
    id: 'pod_clean_captions',
    name: 'Clean Captions',
    blurb: 'No title overlay — just bold karaoke-style captions front and center.',
    hideTitle: true,
    layout: 'standard',
    captionPreset: 'karaoke',
    styles: () => {
      const s = baseStyles();
      s.subtitle.preset = 'karaoke';
      s.subtitle.bold = true;
      s.subtitle.font_name = 'Arial';
      s.subtitle.font_size = 50;
      s.subtitle.primary_color = '#FFFFFF';
      s.subtitle.highlight_color = '#FFFF00';
      s.subtitle.outline_color = '#000000';
      s.subtitle.outline_width = 4;
      s.subtitle.margin_v = 281;
      s.subtitle.max_width = 90;
      // Hide title by zeroing the background and color so nothing draws even
      // if the clip has a title string. Saves users from custom code paths.
      s.title.bg_opacity = 0;
      s.title.font_color = '#00000000';
      return s;
    },
  },
  {
    id: 'pod_title_captions',
    name: 'Title + Captions',
    blurb: 'A bold framing title at the top + karaoke captions at the bottom.',
    layout: 'standard',
    captionPreset: 'karaoke',
    styles: () => {
      const s = baseStyles();
      // Captions — bold karaoke at the bottom.
      s.subtitle.preset = 'karaoke';
      s.subtitle.bold = true;
      s.subtitle.font_name = 'Arial';
      s.subtitle.font_size = 50;
      s.subtitle.primary_color = '#FFFFFF';
      s.subtitle.highlight_color = '#FFFF00';
      s.subtitle.margin_v = 264;
      s.subtitle.max_width = 90;
      // Title — framing heading in a rounded bar at the top.
      s.title.font_name = 'Inter';
      s.title.font_color = '#FFFFFF';
      s.title.highlight_color = '#FFD23F';
      s.title.accent_color = '#FF4D4D';
      s.title.bg_color = '#000000';
      s.title.bg_opacity = 0.78;
      s.title.position = 'top';
      s.title.position_y = 19;
      s.title.font_size = 40;
      s.title.padding = 18;
      s.title.border_radius = 40;
      s.title.max_chars_per_line = 25;
      s.title.max_width = 80;
      return s;
    },
  },
  {
    id: 'pod_boxed_video',
    name: 'Boxed Video',
    blurb: 'Rounded video card on a black backdrop with a punchy title above.',
    layout: 'boxed',
    captionPreset: 'karaoke',
    styles: () => {
      const s = baseStyles();
      // Captions — bold karaoke below the boxed video.
      s.subtitle.preset = 'karaoke';
      s.subtitle.bold = true;
      s.subtitle.font_name = 'Arial';
      s.subtitle.font_size = 41;
      s.subtitle.primary_color = '#FFFFFF';
      s.subtitle.highlight_color = '#FFD23F';
      s.subtitle.margin_v = 245;
      s.subtitle.max_width = 90;
      // Title — punchy multi-color heading above the box.
      s.title.font_name = 'Inter';
      s.title.font_color = '#FFFFFF';
      s.title.highlight_color = '#FFD23F';
      s.title.accent_color = '#FF4D4D';
      s.title.bg_color = '#000000';
      s.title.bg_opacity = 0;
      s.title.position = 'top';
      s.title.position_y = 20;
      s.title.font_size = 40;
      s.title.padding = 12;
      s.title.border_radius = 6;
      s.title.max_chars_per_line = 22;
      s.title.max_width = 86;
      // Boxed video geometry (% of frame) + corner radius (px).
      s.export.box_width = 88;
      s.export.box_height = 45;
      s.export.box_y = 26;
      s.export.box_radius = 30;
      return s;
    },
  },
  {
    id: 'pod_two_speaker_split',
    name: 'Two-Speaker Split',
    blurb: 'Both speakers stacked top/bottom — drag the boxes to frame each one.',
    hideTitle: true,
    layout: 'split-2h',
    captionPreset: 'karaoke',
    styles: () => {
      const s = baseStyles();
      // Captions — bold karaoke near the center seam, over both speakers.
      s.subtitle.preset = 'karaoke';
      s.subtitle.bold = true;
      s.subtitle.font_name = 'Arial';
      s.subtitle.font_size = 50;
      s.subtitle.primary_color = '#FFFFFF';
      s.subtitle.highlight_color = '#FFFF00';
      s.subtitle.outline_color = '#000000';
      s.subtitle.outline_width = 4;
      s.subtitle.margin_v = 281;
      s.subtitle.max_width = 90;
      // No title overlay — same trick as Clean Captions.
      s.title.bg_opacity = 0;
      s.title.font_color = '#00000000';
      return s;
    },
  },

  // ─── Creator caption styles (no title, standard layout — pure caption looks) ──
  ...creatorStyle('creator_hormozi', 'Hormozi', 'Huge pop captions with a green active word — the classic talking-head look.', (s) => {
    s.subtitle.preset = 'pop';
    s.subtitle.font_name = 'Montserrat';
    s.subtitle.font_size = 54;
    s.subtitle.highlight_color = '#86FF4D';
    s.subtitle.margin_v = 500;
    s.subtitle.max_width = 74;
  }),
  ...creatorStyle('creator_beast', 'Beast Mode', 'Loud Impact captions, yellow active word, thick outline.', (s) => {
    s.subtitle.preset = 'pop';
    s.subtitle.font_name = 'Impact';
    s.subtitle.font_size = 58;
    s.subtitle.highlight_color = '#FFE100';
    s.subtitle.outline_width = 5;
    s.subtitle.margin_v = 300;
  }),
  ...creatorStyle('creator_karaoke', 'Classic Karaoke', 'White captions, yellow word-by-word highlight. Works everywhere.', (s) => {
    s.subtitle.preset = 'karaoke';
    s.subtitle.font_name = 'Arial';
    s.subtitle.font_size = 50;
    s.subtitle.highlight_color = '#FFFF00';
    s.subtitle.margin_v = 281;
  }),
  ...creatorStyle('creator_neon', 'Neon', 'Cyan active word with a heavy dark outline — high-energy gaming vibe.', (s) => {
    s.subtitle.preset = 'karaoke';
    s.subtitle.font_name = 'Poppins';
    s.subtitle.font_size = 52;
    s.subtitle.highlight_color = '#00E5FF';
    s.subtitle.outline_width = 6;
    s.subtitle.margin_v = 300;
  }),
  ...creatorStyle('creator_newsbar', 'Minimal Bar', 'Clean text on a dark bar — calm, premium, brand-safe.', (s) => {
    s.subtitle.preset = 'minimal';
    s.subtitle.font_name = 'Inter';
    s.subtitle.font_size = 42;
    s.subtitle.bold = false;
    s.subtitle.margin_v = 220;
  }),
  ...creatorStyle('creator_alert', 'Highlight Pill', 'Active word on a red pill — urgent news/commentary energy.', (s) => {
    s.subtitle.preset = 'box';
    s.subtitle.font_name = 'Archivo Black';
    s.subtitle.font_size = 48;
    s.subtitle.highlight_color = '#FF3B30';
    s.subtitle.margin_v = 300;
  }),
  ...creatorStyle('creator_one_word', 'One Word', 'One huge word at a time, dead center — maximum retention.', (s) => {
    s.subtitle.preset = 'word';
    s.subtitle.font_name = 'Anton';
    s.subtitle.font_size = 86;
    s.subtitle.highlight_color = '#FFFFFF';
    s.subtitle.outline_width = 6;
    s.subtitle.margin_v = 470;
  }),
  ...creatorStyle('creator_yellow_box', 'Yellow Box', 'Bold Montserrat with the spoken word on a yellow pill.', (s) => {
    s.subtitle.preset = 'box';
    s.subtitle.font_name = 'Montserrat';
    s.subtitle.font_size = 50;
    s.subtitle.highlight_color = '#FFD400';
    s.subtitle.margin_v = 420;
    s.subtitle.max_width = 80;
  }),
  ...creatorStyle('creator_cinematic', 'Cinematic', 'Tall Bebas Neue captions with a red accent word.', (s) => {
    s.subtitle.preset = 'karaoke';
    s.subtitle.font_name = 'Bebas Neue';
    s.subtitle.font_size = 70;
    s.subtitle.highlight_color = '#FF4D4D';
    s.subtitle.outline_width = 3;
    s.subtitle.margin_v = 380;
  }),
  ...creatorStyle('creator_comic', 'Comic Pop', 'Playful Bangers font that pops on every word — great for funny clips.', (s) => {
    s.subtitle.preset = 'pop';
    s.subtitle.font_name = 'Bangers';
    s.subtitle.font_size = 64;
    s.subtitle.highlight_color = '#FF9F1C';
    s.subtitle.outline_width = 6;
    s.subtitle.margin_v = 360;
  }),
  ...creatorStyle('creator_subtle', 'Subtle', 'Small clean white captions low in the frame — for educational content.', (s) => {
    s.subtitle.preset = 'plain';
    s.subtitle.font_name = 'Inter';
    s.subtitle.font_size = 40;
    s.subtitle.highlight_color = '#FFFFFF';
    s.subtitle.outline_width = 3;
    s.subtitle.margin_v = 200;
    s.subtitle.max_width = 84;
  }),
  ...creatorStyle('creator_center_green', 'Center Stage', 'Captions in the middle of the frame with a green active word.', (s) => {
    s.subtitle.preset = 'karaoke';
    s.subtitle.font_name = 'Poppins';
    s.subtitle.font_size = 56;
    s.subtitle.highlight_color = '#2BFF88';
    s.subtitle.outline_width = 5;
    s.subtitle.margin_v = 480;
    s.subtitle.max_width = 80;
  }),
  {
    id: 'pod_white_header',
    name: 'White Header',
    blurb: 'Black-on-white title card at the top with bold yellow karaoke captions.',
    layout: 'standard',
    captionPreset: 'karaoke',
    styles: () => {
      const s = baseStyles();
      s.subtitle.preset = 'karaoke';
      s.subtitle.bold = true;
      s.subtitle.font_name = 'Montserrat';
      s.subtitle.font_size = 48;
      s.subtitle.primary_color = '#FFFFFF';
      s.subtitle.highlight_color = '#FFD400';
      s.subtitle.outline_color = '#000000';
      s.subtitle.outline_width = 4;
      s.subtitle.margin_v = 300;
      s.subtitle.max_width = 88;
      s.title.font_name = 'Montserrat';
      s.title.bold = true;
      s.title.font_color = '#111111';
      s.title.highlight_color = '#E11D48';
      s.title.accent_color = '#2563EB';
      s.title.bg_color = '#FFFFFF';
      s.title.bg_opacity = 1;
      s.title.position = 'top';
      s.title.position_y = 12;
      s.title.font_size = 38;
      s.title.padding = 18;
      s.title.border_radius = 14;
      s.title.max_chars_per_line = 24;
      s.title.max_width = 84;
      return s;
    },
  },
  {
    id: 'pod_boxed_minimal',
    name: 'Boxed Minimal',
    blurb: 'Framed video, clean title on top and calm captions on a dark bar below.',
    layout: 'boxed',
    captionPreset: 'minimal',
    styles: () => {
      const s = baseStyles();
      s.subtitle.preset = 'minimal';
      s.subtitle.bold = false;
      s.subtitle.font_name = 'Inter';
      s.subtitle.font_size = 40;
      s.subtitle.primary_color = '#FFFFFF';
      s.subtitle.highlight_color = '#FFFFFF';
      s.subtitle.margin_v = 330;
      s.subtitle.max_width = 86;
      s.title.font_name = 'Inter';
      s.title.bold = true;
      s.title.font_color = '#FFFFFF';
      s.title.highlight_color = '#A3E635';
      s.title.accent_color = '#38BDF8';
      s.title.bg_color = '#000000';
      s.title.bg_opacity = 0;
      s.title.position = 'top';
      s.title.position_y = 14;
      s.title.font_size = 42;
      s.title.padding = 10;
      s.title.border_radius = 6;
      s.title.max_chars_per_line = 22;
      s.title.max_width = 86;
      s.export.box_width = 92;
      s.export.box_height = 42;
      s.export.box_y = 27;
      s.export.box_radius = 24;
      return s;
    },
  },
  {
    id: 'pod_speaker_split_title',
    name: 'Split + Title',
    blurb: 'Two speakers stacked, a title bar across the seam, karaoke captions.',
    layout: 'split-2h',
    captionPreset: 'karaoke',
    styles: () => {
      const s = baseStyles();
      s.subtitle.preset = 'karaoke';
      s.subtitle.bold = true;
      s.subtitle.font_name = 'Montserrat';
      s.subtitle.font_size = 46;
      s.subtitle.primary_color = '#FFFFFF';
      s.subtitle.highlight_color = '#86FF4D';
      s.subtitle.outline_color = '#000000';
      s.subtitle.outline_width = 5;
      s.subtitle.margin_v = 220;
      s.subtitle.max_width = 88;
      s.title.font_name = 'Inter';
      s.title.font_color = '#FFFFFF';
      s.title.highlight_color = '#86FF4D';
      s.title.accent_color = '#FFD23F';
      s.title.bg_color = '#000000';
      s.title.bg_opacity = 0.85;
      s.title.position = 'top';
      s.title.position_y = 46;
      s.title.font_size = 34;
      s.title.padding = 14;
      s.title.border_radius = 30;
      s.title.max_chars_per_line = 28;
      s.title.max_width = 80;
      return s;
    },
  },
  // ─── Social frames (video inside a designed frame) ───────────────────────
  ...socialFrame('social_post_light', 'Post Card', 'Your video inside a light social post — avatar, name, handle and the title as the post.', 'post-light', (s) => {
    s.subtitle.preset = 'karaoke';
    s.subtitle.font_name = 'Inter';
    s.subtitle.font_size = 40;
    s.subtitle.primary_color = '#FFFFFF';
    s.subtitle.highlight_color = '#FFD43B';
    s.subtitle.margin_v = 380;
  }),
  ...socialFrame('social_post_dark', 'Post Card Dark', 'The same post card on black — reads like a viral post in dark mode.', 'post-dark', (s) => {
    s.subtitle.preset = 'box';
    s.subtitle.font_name = 'Inter';
    s.subtitle.font_size = 40;
    s.subtitle.highlight_color = '#1D9BF0';
    s.subtitle.margin_v = 380;
  }),
  ...socialFrame('social_blur', 'Blurred Background', 'Full video framed over a blurred copy of itself. Nothing gets cropped.', 'blur', (s) => {
    s.subtitle.preset = 'pop';
    s.subtitle.font_name = 'Montserrat';
    s.subtitle.font_size = 46;
    s.subtitle.highlight_color = '#86FF4D';
    s.subtitle.margin_v = 250;
    s.title.enabled = true;
    s.title.font_name = 'Montserrat';
    s.title.font_color = '#FFFFFF';
    s.title.bg_opacity = 0;
    s.title.font_size = 44;
    s.title.position = 'top';
    s.title.position_y = 14;
    s.title.max_width = 86;
    s.title.highlight_color = '#86FF4D';
    s.export.box_width = 100;
    s.export.box_height = 34;
    s.export.box_y = 33;
    s.export.box_radius = 0;
  }),
  ...socialFrame('social_color', 'Color Frame', 'Clean video card on a bold color with a big title on top.', 'color', (s) => {
    s.subtitle.preset = 'karaoke';
    s.subtitle.font_name = 'Archivo Black';
    s.subtitle.font_size = 44;
    s.subtitle.highlight_color = '#FFD43B';
    s.subtitle.margin_v = 240;
    s.title.enabled = true;
    s.title.font_name = 'Archivo Black';
    s.title.font_color = '#FFFFFF';
    s.title.bg_opacity = 0;
    s.title.font_size = 48;
    s.title.position = 'top';
    s.title.position_y = 12;
    s.title.max_width = 88;
    s.title.highlight_color = '#FFD43B';
    s.export.frame_bg = '#5B3DF5';
    s.export.box_width = 88;
    s.export.box_height = 44;
    s.export.box_y = 30;
    s.export.box_radius = 36;
  }),
];

/** Helper: a template whose boxed video sits inside a frame. */
function socialFrame(
  id: string, name: string, blurb: string,
  frame: NonNullable<StyleConfig['export']['frame']>, tune: (s: StyleConfig) => void,
): PodcastTemplate[] {
  const post = frame === 'post-light' || frame === 'post-dark';
  const styles = () => {
    const s = baseStyles();
    s.export.frame = frame;
    s.export.frame_name = 'Your Name';
    s.export.frame_handle = 'yourhandle';
    s.export.frame_verified = true;
    s.subtitle.bold = true;
    s.subtitle.outline_color = '#000000';
    s.subtitle.outline_width = 4;
    s.subtitle.max_width = 86;
    if (post) {
      // The post text IS the title, so the regular title overlay is off.
      s.title.enabled = false;
      s.title.bg_opacity = 0;
      s.export.box_width = 88;
      s.export.box_height = 50;
      s.export.box_y = 38;
      s.export.box_radius = 28;
    }
    tune(s);
    return s;
  };
  return [{
    id, name, blurb,
    category: 'social',
    hideTitle: post,
    layout: 'boxed',
    captionPreset: (styles().subtitle.preset ?? 'karaoke') as CaptionPreset,
    styles,
  }];
}

/** Helper: a caption-only creator preset (standard layout, hidden title). */
function creatorStyle(
  id: string, name: string, blurb: string, tune: (s: StyleConfig) => void,
): PodcastTemplate[] {
  const styles = () => {
    const s = baseStyles();
    s.subtitle.bold = true;
    s.subtitle.primary_color = '#FFFFFF';
    s.subtitle.outline_color = '#000000';
    s.subtitle.max_width = 88;
    s.title.bg_opacity = 0;
    s.title.font_color = '#00000000';
    tune(s);
    return s;
  };
  return [{
    id, name, blurb,
    category: 'creator',
    hideTitle: true,
    layout: 'standard',
    captionPreset: (styles().subtitle.preset ?? 'karaoke') as CaptionPreset,
    styles,
  }];
}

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
    };
  }
  return s;
}
