/**
 * The caption style library: animated, short-burst caption looks in the
 * spirit of CapCut/TikTok, built from the primitives in the shared
 * captionLook renderer. Sizes are authored for a 1080-px-tall frame and
 * scale with the output (scale.ts), so every look matches at 720p and 4K.
 *
 * Every look is an original combination; names describe the feel.
 */

import { DEFAULT_SUBTITLE_STYLE, type SubtitleStyle } from '@/types';

export type LookCategory = 'Trending' | 'Bold' | 'Karaoke' | 'Clean' | 'Glow' | 'Sticker' | 'Fun' | 'Elegant';

export const LOOK_CATEGORIES: LookCategory[] = ['Trending', 'Bold', 'Karaoke', 'Clean', 'Glow', 'Sticker', 'Fun', 'Elegant'];

export interface CaptionLook {
  id: string;
  name: string;
  category: LookCategory;
  style: SubtitleStyle;
}

/** Shared base: centered, lower third, 80 % wide, upper case, 3 words at a time. */
export const LOOK_BASE: SubtitleStyle = {
  ...DEFAULT_SUBTITLE_STYLE,
  enabled: true,
  preset: 'look',
  font_name: 'Montserrat',
  font_size: 64,
  bold: true,
  italic: false,
  text_case: 'upper',
  letter_spacing: 0,
  line_height: 1.15,
  position_x: 50,
  rotation: 0,
  text_align: 'center',
  primary_color: '#FFFFFF',
  highlight_color: '#FFD43B',
  outline_color: '#000000',
  outline_width: 5,
  bg_color: '#000000',
  bg_opacity: 0,
  bg_padding: 16,
  bg_radius: 14,
  shadow_color: '#000000',
  shadow_blur: 0,
  shadow_x: 0,
  shadow_y: 0,
  active_text_color: '#FFFFFF',
  max_width: 80,
  margin_v: 390,
  words_per_page: 3,
  reveal: 'page',
  entrance: 'pop',
  active_style: 'color',
  active_scale: 1,
  glow_color: undefined,
  glow_blur: 0,
  gradient_to: undefined,
  outline2_color: undefined,
  outline2_width: 0,
  upcoming_opacity: undefined,
  word_bg: false,
  spoken_color: undefined,
  tilt: 0,
};

/**
 * Sizes below are written large for readability; this brings every pixel
 * size down to what reads well on a phone (captions about 7–8 % of the frame
 * width) while keeping each style's proportions.
 */
const SIZE = 0.72;
const PX_KEYS = ['font_size', 'outline_width', 'outline2_width', 'glow_blur', 'shadow_blur', 'shadow_x', 'shadow_y', 'bg_padding', 'bg_radius', 'letter_spacing'] as const;
const look = (id: string, name: string, category: LookCategory, patch: Partial<SubtitleStyle>): CaptionLook => {
  const style = { ...LOOK_BASE, ...patch, look_id: id } as SubtitleStyle;
  for (const k of PX_KEYS) {
    const v = style[k];
    if (typeof v === 'number') (style as unknown as Record<string, number>)[k] = Math.round(v * SIZE * 10) / 10;
  }
  // Captions sit above the apps' bottom text (about 36 % up) unless a style says otherwise.
  if (patch.margin_v == null) style.margin_v = 390;
  return { id, name, category, style };
};

export const CAPTION_LOOKS: CaptionLook[] = [
  // ── Trending ───────────────────────────────────────────────────────────
  look('punch', 'Punch', 'Trending', { font_name: 'Montserrat', font_size: 66, highlight_color: '#FFD43B', active_scale: 1.12, outline_width: 6, shadow_y: 6, shadow_color: '#000000' }),
  look('beast', 'Big Green', 'Trending', { font_name: 'Luckiest Guy', bold: false, font_size: 74, words_per_page: 2, highlight_color: '#3BFF5C', outline_width: 6, shadow_y: 7, active_scale: 1.15 }),
  look('one-word', 'One Word', 'Trending', { font_name: 'Anton', bold: false, font_size: 104, words_per_page: 1, entrance: 'pop', outline_width: 7, highlight_color: '#FFFFFF' }),
  look('spotlight', 'Spotlight', 'Trending', { font_name: 'Montserrat', font_size: 60, words_per_page: 5, upcoming_opacity: 0.35, active_style: 'color', highlight_color: '#FFFFFF', entrance: 'rise', outline_width: 4 }),
  look('purple-box', 'Purple Box', 'Trending', { font_name: 'Montserrat', font_size: 62, active_style: 'box', highlight_color: '#7C3AED', active_text_color: '#FFFFFF', outline_width: 4 }),
  look('typewriter', 'Typewriter', 'Trending', { font_name: 'Inter', font_size: 54, text_case: 'original', words_per_page: 6, reveal: 'word', entrance: 'fade', active_style: 'none', outline_width: 0, bg_opacity: 0.72, bg_radius: 12, bg_padding: 18 }),

  // ── Bold ───────────────────────────────────────────────────────────────
  look('bold-yellow', 'Bold Yellow', 'Bold', { font_name: 'Anton', bold: false, font_size: 86, words_per_page: 2, primary_color: '#FFE14D', highlight_color: '#FFFFFF', outline_width: 7, active_scale: 1.12 }),
  look('shout', 'Shout', 'Bold', { font_name: 'Dela Gothic One', bold: false, font_size: 78, words_per_page: 1, entrance: 'zoom', gradient_to: '#FFC93C', highlight_color: '#FFFFFF', outline_width: 6, active_scale: 1.1 }),
  look('red-box', 'Red Box', 'Bold', { font_name: 'Bebas Neue', bold: false, font_size: 92, entrance: 'rise', active_style: 'box', highlight_color: '#EF233C', outline_width: 0, shadow_y: 5, shadow_color: '#00000099' }),
  look('chunky', 'Chunky', 'Bold', { font_name: 'Bowlby One', bold: false, font_size: 66, words_per_page: 2, outline_color: '#6D28D9', outline_width: 5, outline2_color: '#000000', outline2_width: 5, shadow_x: 0, shadow_y: 8, highlight_color: '#FDE047' }),
  look('breaking', 'Breaking', 'Bold', { font_name: 'Archivo Black', bold: false, font_size: 54, words_per_page: 5, entrance: 'rise', active_style: 'none', outline_width: 0, bg_color: '#DC2626', bg_opacity: 1, bg_radius: 6, bg_padding: 18 }),
  look('meme', 'Classic Meme', 'Bold', { font_name: 'Impact', bold: false, font_size: 72, words_per_page: 0, entrance: 'none', active_style: 'none', outline_width: 6 }),

  // ── Karaoke ────────────────────────────────────────────────────────────
  look('sweep', 'Sweep', 'Karaoke', { font_name: 'Poppins', font_size: 60, words_per_page: 5, entrance: 'rise', active_style: 'fill', highlight_color: '#FFD43B', outline_width: 5 }),
  look('soft-sweep', 'Soft Sweep', 'Karaoke', { font_name: 'Inter', font_size: 56, text_case: 'original', words_per_page: 6, entrance: 'fade', active_style: 'fill', primary_color: '#A1A1AA', highlight_color: '#FFFFFF', outline_width: 0, shadow_blur: 10, shadow_color: '#000000CC' }),
  look('green-karaoke', 'Green Line', 'Karaoke', { font_name: 'Kanit', font_size: 62, words_per_page: 4, active_style: 'color', spoken_color: '#4ADE80', highlight_color: '#4ADE80', outline_width: 5, entrance: 'rise' }),
  look('gold-read', 'Gold Reader', 'Karaoke', { font_name: 'DM Serif Display', bold: false, font_size: 64, text_case: 'original', words_per_page: 4, active_style: 'color', spoken_color: '#F6C453', highlight_color: '#F6C453', outline_width: 0, shadow_blur: 12, shadow_color: '#000000CC', entrance: 'fade' }),
  look('underline', 'Underline', 'Karaoke', { font_name: 'Outfit', font_size: 62, words_per_page: 4, active_style: 'underline', highlight_color: '#FFD43B', outline_width: 4, entrance: 'rise' }),

  // ── Clean ──────────────────────────────────────────────────────────────
  look('clean-bar', 'Clean Bar', 'Clean', { font_name: 'Inter', font_size: 48, bold: true, text_case: 'original', words_per_page: 0, entrance: 'fade', active_style: 'none', outline_width: 0, bg_opacity: 0.6, bg_radius: 10, bg_padding: 16 }),
  look('documentary', 'Documentary', 'Clean', { font_name: 'Inter', font_size: 46, bold: false, text_case: 'original', words_per_page: 0, entrance: 'none', active_style: 'none', outline_width: 0, shadow_blur: 8, shadow_y: 2, shadow_color: '#000000E6', margin_v: 360 }),
  look('lowercase', 'Lowercase', 'Clean', { font_name: 'Space Grotesk', font_size: 58, text_case: 'lower', words_per_page: 4, entrance: 'fade', active_style: 'color', highlight_color: '#C4B5FD', outline_width: 0, shadow_blur: 12, shadow_color: '#000000CC' }),
  look('blur-in', 'Blur In', 'Clean', { font_name: 'Outfit', font_size: 60, words_per_page: 3, entrance: 'blur', active_style: 'none', outline_width: 0, shadow_blur: 14, shadow_color: '#000000CC' }),
  look('podcast', 'Podcast', 'Clean', { font_name: 'Poppins', font_size: 56, words_per_page: 4, entrance: 'rise', highlight_color: '#4ADE80', outline_width: 0, shadow_blur: 10, shadow_y: 3, shadow_color: '#000000E6' }),

  // ── Glow ───────────────────────────────────────────────────────────────
  look('neon', 'Neon', 'Glow', { font_name: 'Russo One', bold: false, font_size: 62, entrance: 'zoom', outline_width: 0, glow_color: '#22D3EE', glow_blur: 22, active_style: 'glow', highlight_color: '#F472B6' }),
  look('electric', 'Electric', 'Glow', { font_name: 'Paytone One', bold: false, font_size: 64, words_per_page: 2, entrance: 'zoom', outline_color: '#1E3A8A', outline_width: 4, glow_color: '#3B82F6', glow_blur: 20, highlight_color: '#FFFFFF', active_scale: 1.18 }),
  look('glow-up', 'Glow Up', 'Glow', { font_name: 'Kanit', font_size: 62, outline_width: 0, glow_color: '#FFFFFF', glow_blur: 14, active_style: 'glow', highlight_color: '#FDE047', entrance: 'fade' }),
  look('gamer', 'Gamer', 'Glow', { font_name: 'Black Ops One', bold: false, font_size: 64, words_per_page: 2, entrance: 'zoom', outline_width: 5, glow_color: '#22C55E', glow_blur: 16, highlight_color: '#4ADE80', active_scale: 1.1 }),
  look('fire', 'Fire', 'Glow', { font_name: 'Titan One', bold: false, font_size: 70, words_per_page: 2, entrance: 'bounce', primary_color: '#FFE14D', gradient_to: '#FF6B1A', outline_color: '#5B0F00', outline_width: 6, highlight_color: '#FFFFFF', active_scale: 1.12 }),

  // ── Sticker ────────────────────────────────────────────────────────────
  look('sticker', 'Sticker', 'Sticker', { font_name: 'Lilita One', bold: false, font_size: 62, word_bg: true, bg_color: '#FFFFFF', bg_opacity: 1, bg_radius: 12, bg_padding: 14, primary_color: '#111111', outline_width: 0, active_style: 'box', highlight_color: '#FFD43B', active_text_color: '#111111', tilt: 3, shadow_y: 6, shadow_color: '#00000066' }),
  look('signage', 'Signage', 'Sticker', { font_name: 'Bungee', bold: false, font_size: 56, words_per_page: 2, entrance: 'drop', word_bg: true, bg_color: '#FFD43B', bg_opacity: 1, bg_radius: 8, bg_padding: 14, primary_color: '#111111', outline_width: 0, active_style: 'box', highlight_color: '#FFFFFF', active_text_color: '#111111' }),
  look('terminal', 'Terminal', 'Sticker', { font_name: 'Rubik Mono One', bold: false, font_size: 46, words_per_page: 3, entrance: 'none', reveal: 'word', word_bg: true, bg_color: '#0B0F0C', bg_opacity: 0.92, bg_radius: 4, bg_padding: 12, primary_color: '#4ADE80', outline_width: 0, active_style: 'none' }),
  look('label', 'Label', 'Sticker', { font_name: 'Archivo Black', bold: false, font_size: 54, words_per_page: 3, word_bg: true, bg_color: '#111111', bg_opacity: 0.9, bg_radius: 10, bg_padding: 14, outline_width: 0, active_style: 'box', highlight_color: '#F43F5E', entrance: 'pop' }),

  // ── Fun ────────────────────────────────────────────────────────────────
  look('comic', 'Comic', 'Fun', { font_name: 'Bangers', bold: false, font_size: 78, words_per_page: 2, entrance: 'drop', primary_color: '#FFE14D', outline_width: 6, outline2_color: '#FFFFFF', outline2_width: 4, highlight_color: '#FF4D6D', tilt: 4 }),
  look('bubble', 'Bubble', 'Fun', { font_name: 'Fredoka', font_size: 66, words_per_page: 3, entrance: 'bounce', outline_color: '#EC4899', outline_width: 7, highlight_color: '#FDE047', active_scale: 1.1 }),
  look('cartoon', 'Cartoon', 'Fun', { font_name: 'Luckiest Guy', bold: false, font_size: 70, words_per_page: 2, entrance: 'bounce', primary_color: '#7DD3FC', outline_color: '#1E1B4B', outline_width: 6, shadow_y: 7, shadow_color: '#1E1B4B', highlight_color: '#FDE047', tilt: -3 }),
  look('marker', 'Marker', 'Fun', { font_name: 'Permanent Marker', bold: false, font_size: 64, text_case: 'original', words_per_page: 2, entrance: 'pop', outline_width: 4, highlight_color: '#F87171', tilt: -2 }),
  look('pastel', 'Pastel', 'Fun', { font_name: 'Nunito', font_size: 62, words_per_page: 3, entrance: 'pop', outline_color: '#A78BFA', outline_width: 6, highlight_color: '#F9A8D4', active_scale: 1.08 }),
  look('retro', 'Retro', 'Fun', { font_name: 'Righteous', bold: false, font_size: 64, words_per_page: 3, entrance: 'rise', primary_color: '#FFF1D6', outline_color: '#5C2E0E', outline_width: 4, shadow_x: 5, shadow_y: 5, shadow_color: '#F97316', highlight_color: '#FDBA74' }),

  // ── Elegant ────────────────────────────────────────────────────────────
  look('serif', 'Serif', 'Elegant', { font_name: 'Playfair Display', italic: true, font_size: 62, text_case: 'original', words_per_page: 4, entrance: 'fade', active_style: 'none', outline_width: 0, shadow_blur: 14, shadow_color: '#000000CC' }),
  look('handwritten', 'Handwritten', 'Elegant', { font_name: 'Caveat', font_size: 78, text_case: 'original', words_per_page: 3, entrance: 'rise', primary_color: '#FDE68A', highlight_color: '#FFFFFF', outline_width: 0, shadow_blur: 10, shadow_color: '#000000CC' }),
  look('script', 'Script', 'Elegant', { font_name: 'Pacifico', bold: false, font_size: 60, text_case: 'original', words_per_page: 3, entrance: 'fade', primary_color: '#FBCFE8', highlight_color: '#FFFFFF', outline_width: 0, glow_color: '#EC4899', glow_blur: 12 }),
  look('minimal-white', 'Minimal', 'Elegant', { font_name: 'Outfit', bold: false, font_size: 54, text_case: 'original', words_per_page: 5, entrance: 'fade', active_style: 'none', outline_width: 0, shadow_blur: 10, shadow_color: '#000000B3', letter_spacing: 1 }),
];

export function findLook(id: string | undefined | null): CaptionLook | undefined {
  return id ? CAPTION_LOOKS.find((l) => l.id === id) : undefined;
}
