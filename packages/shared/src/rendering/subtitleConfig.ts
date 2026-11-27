import { resolveSubtitleStyle } from './overlays';
import type { DuoCaptionConfig } from './duoConfig';

export interface SubtitleConfig extends DuoCaptionConfig {
  enabled?: boolean;
  italic?: boolean;
  text_case?: 'upper' | 'lower' | 'original';
  letter_spacing?: number;
  line_height?: number;
  position_x?: number;
  rotation?: number;
  text_align?: 'left' | 'center' | 'right';
  bg_color?: string;
  bg_opacity?: number;
  bg_padding?: number;
  bg_radius?: number;
  shadow_color?: string;
  shadow_blur?: number;
  shadow_x?: number;
  shadow_y?: number;
  active_text_color?: string;
  font_name: string;
  font_size: number | null;
  bold: boolean;
  primary_color: string;
  highlight_color: string;
  outline_color: string;
  outline_width: number;
  position: string;
  margin_v: number | null;
  /** Max caption width as a % of frame width (controls wrapping). */
  max_width?: number;
  preset?: string;
  keyword_color?: string;
  speaker2_color?: string;
  // Animated "look" captions (preset 'look'): see shared rendering/captionLook.ts.
  words_per_page?: number;
  reveal?: 'page' | 'word';
  entrance?: 'none' | 'pop' | 'bounce' | 'rise' | 'fade' | 'zoom' | 'drop' | 'blur' | 'blurpop';
  active_style?: 'none' | 'color' | 'box' | 'underline' | 'fill' | 'glow';
  active_scale?: number;
  glow_color?: string;
  glow_blur?: number;
  gradient_to?: string;
  outline2_color?: string;
  outline2_width?: number;
  upcoming_opacity?: number;
  word_bg?: boolean;
  spoken_color?: string;
  tilt?: number;
  /** Fixed name under the captions ("JULIAN DOREY"), the whole clip. */
  tag_text?: string;
  tag_color?: string;
  tag_opacity?: number;
  /** Tag size × caption size (0.55 default). */
  tag_scale?: number;
  tag_font?: string;
  /** Library id of the look this style came from (for the picker). */
  look_id?: string;
}

/** One adapter for persisted styles, used by preview, galleries and export. */
export function subtitleStyleFromConfig(style: SubtitleConfig, width: number, height: number) {
  return resolveSubtitleStyle({
    accent_font_name: style.accent_font_name,
    accent_scale: style.accent_scale,
    accent_bold: style.accent_bold,
    accent_italic: style.accent_italic,
    duo_emphasis: style.duo_emphasis,
    duo_layout: style.duo_layout,
    duo_effect: style.duo_effect,
    enabled: style.enabled,
    italic: style.italic,
    textCase: style.text_case,
    letterSpacing: style.letter_spacing,
    lineHeight: style.line_height,
    positionX: style.position_x,
    rotation: style.rotation,
    textAlign: style.text_align,
    bgColor: style.bg_color,
    bgOpacity: style.bg_opacity,
    bgPadding: style.bg_padding,
    bgRadius: style.bg_radius,
    shadowColor: style.shadow_color,
    shadowBlur: style.shadow_blur,
    shadowX: style.shadow_x,
    shadowY: style.shadow_y,
    activeTextColor: style.active_text_color,
    primaryColor: style.primary_color,
    highlightColor: style.highlight_color,
    outlineColor: style.outline_color,
    outlineWidth: style.outline_width,
    fontSize: style.font_size ?? undefined,
    fontName: style.font_name,
    bold: style.bold,
    marginV: style.margin_v ?? undefined,
    maxWidthPct: style.max_width,
    preset: style.preset,
    keywordColor: style.keyword_color,
    speaker2Color: style.speaker2_color,
    wordsPerPage: style.words_per_page,
    reveal: style.reveal,
    entrance: style.entrance,
    activeStyle: style.active_style,
    activeScale: style.active_scale,
    glowColor: style.glow_color,
    glowBlur: style.glow_blur,
    gradientTo: style.gradient_to,
    outline2Color: style.outline2_color,
    outline2Width: style.outline2_width,
    upcomingOpacity: style.upcoming_opacity,
    wordBg: style.word_bg,
    spokenColor: style.spoken_color,
    tilt: style.tilt,
  }, width, height);
}
