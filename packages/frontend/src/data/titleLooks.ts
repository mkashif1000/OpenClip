import { DEFAULT_TITLE_STYLE, type TitleStyle } from '@/types';

export type TitleCategory = 'Clean' | 'Boxed' | 'Bold' | 'Glow' | 'Fun' | 'Elegant' | 'Saved';
export const TITLE_CATEGORIES: TitleCategory[] = ['Clean', 'Boxed', 'Bold', 'Glow', 'Fun', 'Elegant'];
export interface TitleLook { id: string; name: string; category: TitleCategory; style: TitleStyle }

/**
 * Title styles. Fonts that ship in one weight (Anton, Bebas Neue, Luckiest
 * Guy…) are never set to bold, so the browser doesn't fake-bold and squash
 * them. Word colours: the AI marks 1–2 key words with the highlight colour.
 */
const TITLE_BASE: TitleStyle = {
  ...DEFAULT_TITLE_STYLE, enabled: true, font_name: 'Montserrat', font_size: 50,
  bold: true, italic: false, text_case: 'original', font_color: '#FFFFFF',
  highlight_color: '#FFD43B', accent_color: '#FFFFFF', bg_color: '#000000', bg_opacity: 0,
  padding: 20, border_radius: 14, position_y: 20, position_x: 50, max_width: 82,
  rotation: 0, text_align: 'center', letter_spacing: 0, line_height: 1.15,
  outline_color: '#000000', outline_width: 0, shadow_color: '#000000B3', shadow_blur: 10, shadow_x: 0, shadow_y: 3,
};
/** Same idea as captions: authored large, scaled to read well (about 5–6 % of the width). */
const SIZE = 0.66;
const PX_KEYS = ['font_size', 'padding', 'border_radius', 'outline_width', 'letter_spacing', 'shadow_blur', 'shadow_x', 'shadow_y'] as const;
const look = (id: string, name: string, category: TitleLook['category'], patch: Partial<TitleStyle>): TitleLook => {
  const style = { ...TITLE_BASE, ...patch } as TitleStyle;
  for (const k of PX_KEYS) {
    const v = style[k];
    if (typeof v === 'number') (style as unknown as Record<string, number>)[k] = Math.round(v * SIZE * 10) / 10;
  }
  return { id, name, category, style };
};
const noShadow = { shadow_blur: 0, shadow_y: 0 };

export const TITLE_LOOKS: TitleLook[] = [
  // Clean
  look('clean-bold', 'Clean Bold', 'Clean', { font_name: 'Montserrat', font_size: 52 }),
  look('modern', 'Modern', 'Clean', { font_name: 'Outfit', font_size: 52, highlight_color: '#A5B4FC' }),
  look('grotesk', 'Grotesk', 'Clean', { font_name: 'Space Grotesk', font_size: 50, highlight_color: '#5EEAD4', letter_spacing: -0.5 }),
  look('caps-tracked', 'Tracked Caps', 'Clean', { font_name: 'Inter', font_size: 40, text_case: 'upper', letter_spacing: 3, highlight_color: '#FFD43B' }),

  // Boxed
  look('black-box', 'Black Box', 'Boxed', { font_name: 'Inter', font_size: 48, bg_opacity: 0.88, bg_color: '#0A0A0A', border_radius: 18, ...noShadow }),
  look('yellow-tape', 'Yellow Tape', 'Boxed', { font_name: 'Archivo Black', bold: false, font_size: 46, text_case: 'upper', font_color: '#111111', highlight_color: '#C2410C', accent_color: '#111111', bg_color: '#FFD43B', bg_opacity: 1, border_radius: 4, ...noShadow }),
  look('breaking', 'Breaking', 'Boxed', { font_name: 'Anton', bold: false, font_size: 58, text_case: 'upper', highlight_color: '#FFE14D', bg_color: '#E11D48', bg_opacity: 1, border_radius: 6, ...noShadow }),
  look('glass', 'Glass', 'Boxed', { font_name: 'Poppins', font_size: 48, bg_color: '#FFFFFF', bg_opacity: 0.18, border_radius: 26, highlight_color: '#FDE047' }),
  look('navy-card', 'Navy Card', 'Boxed', { font_name: 'Kanit', font_size: 50, bg_color: '#1E3A8A', bg_opacity: 0.95, border_radius: 16, highlight_color: '#7DD3FC', ...noShadow }),
  look('paper', 'Paper', 'Boxed', { font_name: 'DM Serif Display', bold: false, font_size: 52, font_color: '#1C1917', highlight_color: '#B45309', accent_color: '#1C1917', bg_color: '#F5EEDC', bg_opacity: 1, border_radius: 8, ...noShadow }),
  look('white-sticker', 'White Sticker', 'Boxed', { font_name: 'Lilita One', bold: false, font_size: 52, font_color: '#111111', highlight_color: '#7C3AED', accent_color: '#111111', bg_color: '#FFFFFF', bg_opacity: 1, border_radius: 16, rotation: -3, shadow_color: '#00000066', shadow_blur: 0, shadow_y: 6 }),

  // Bold
  look('headline', 'Headline', 'Bold', { font_name: 'Bebas Neue', bold: false, font_size: 74, text_case: 'upper', letter_spacing: 1, outline_width: 3, highlight_color: '#FFD43B' }),
  look('impact', 'Impact', 'Bold', { font_name: 'Anton', bold: false, font_size: 66, text_case: 'upper', outline_width: 5, highlight_color: '#FF4D4D', shadow_y: 5, shadow_blur: 0 }),
  look('chunky', 'Chunky', 'Bold', { font_name: 'Bowlby One', bold: false, font_size: 46, text_case: 'upper', letter_spacing: 1, outline_color: '#4C1D95', outline_width: 4, highlight_color: '#FDE047', shadow_blur: 0, shadow_y: 6 }),
  look('dela', 'Heavy', 'Bold', { font_name: 'Dela Gothic One', bold: false, font_size: 48, text_case: 'upper', outline_width: 4, highlight_color: '#4ADE80' }),

  // Glow
  look('neon-pink', 'Neon Pink', 'Glow', { font_name: 'Russo One', bold: false, font_size: 50, highlight_color: '#F9A8D4', shadow_color: '#EC4899', shadow_blur: 26, shadow_y: 0 }),
  look('electric', 'Electric', 'Glow', { font_name: 'Paytone One', bold: false, font_size: 50, font_color: '#FFFFFF', highlight_color: '#7DD3FC', accent_color: '#FFFFFF', shadow_color: '#2563EB', shadow_blur: 30, shadow_y: 0 }),
  look('gamer', 'Gamer', 'Glow', { font_name: 'Black Ops One', bold: false, font_size: 52, text_case: 'upper', highlight_color: '#4ADE80', shadow_color: '#22C55E', shadow_blur: 20, shadow_y: 0 }),

  // Fun
  look('cartoon', 'Cartoon', 'Fun', { font_name: 'Luckiest Guy', bold: false, font_size: 56, outline_color: '#1E1B4B', outline_width: 6, highlight_color: '#FDE047', shadow_color: '#1E1B4B', shadow_blur: 0, shadow_y: 6 }),
  look('comic', 'Comic', 'Fun', { font_name: 'Bangers', bold: false, font_size: 62, font_color: '#FFE14D', highlight_color: '#FF4D6D', accent_color: '#FFE14D', outline_width: 5, rotation: -3, shadow_blur: 0, shadow_y: 5 }),
  look('marker', 'Marker', 'Fun', { font_name: 'Permanent Marker', bold: false, font_size: 54, highlight_color: '#F87171', rotation: -2 }),
  look('retro', 'Retro', 'Fun', { font_name: 'Righteous', bold: false, font_size: 52, font_color: '#FFF1D6', highlight_color: '#FB923C', accent_color: '#FFF1D6', outline_width: 0, shadow_color: '#C2410C', shadow_blur: 0, shadow_x: 3, shadow_y: 3 }),

  // Elegant
  look('serif-italic', 'Serif', 'Elegant', { font_name: 'Playfair Display', italic: true, font_size: 52, highlight_color: '#F6C453' }),
  look('handwritten', 'Handwritten', 'Elegant', { font_name: 'Caveat', font_size: 66, font_color: '#FDE68A', highlight_color: '#FFFFFF', accent_color: '#FDE68A' }),
  look('script', 'Script', 'Elegant', { font_name: 'Pacifico', bold: false, font_size: 48, font_color: '#FBCFE8', highlight_color: '#FFFFFF', accent_color: '#FBCFE8', shadow_color: '#BE185D', shadow_blur: 16, shadow_y: 0 }),
];

export const SAVED_TITLE_KEY = 'openclip:title-presets:v1';
export function readTitleLooks(): TitleLook[] {
  try {
    const data = JSON.parse(localStorage.getItem(SAVED_TITLE_KEY) ?? '[]');
    return Array.isArray(data) ? data.filter((p) => p?.id && p?.name && p?.style?.font_name).map((p) => ({ ...p, category: 'Saved' })) : [];
  } catch { return []; }
}
