/**
 * Resolution-independent caption/title sizing.
 *
 * Template sizes (font size, margins, outlines, padding…) are authored in
 * pixels for a 1080-px-tall frame (a 1080p source cropped to 9:16). Every
 * renderer — the live preview at any size and the export at 720p, 1080p or
 * 1920p — scales them by frameHeight / 1080 so a template looks identical
 * everywhere. Percent-based values (position, max width) need no scaling.
 */

export const STYLE_REFERENCE_HEIGHT = 1080;

export function styleScale(_width: number, height: number): number {
  if (!(height > 0)) return 1;
  return height / STYLE_REFERENCE_HEIGHT;
}

const SUB_PX_KEYS = [
  'font_size', 'margin_v', 'outline_width', 'letter_spacing', 'bg_padding', 'bg_radius',
  'shadow_blur', 'shadow_x', 'shadow_y', 'glow_blur', 'outline2_width',
] as const;

const TITLE_PX_KEYS = [
  'font_size', 'padding', 'border_radius', 'outline_width', 'letter_spacing',
  'shadow_blur', 'shadow_x', 'shadow_y',
] as const;

function scaleKeys<T extends object>(style: T, keys: readonly string[], k: number): T {
  if (Math.abs(k - 1) < 1e-6) return style;
  const out = { ...style } as Record<string, unknown>;
  for (const key of keys) {
    const v = out[key];
    // Whole pixels: fractional radii/spacing anti-alias differently between
    // HTMLCanvas (main thread) and OffscreenCanvas (export worker).
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = v === 0 ? 0 : Math.sign(v) * Math.max(Math.abs(v) >= 0.5 ? 1 : 0, Math.round(Math.abs(v) * k));
  }
  return out as T;
}

// Null sizes mean "renderer default" (see overlays.ts). Fill the same
// defaults first so they scale with the frame like authored sizes do.
function withDefaults<T extends object>(style: T, defaults: Record<string, number>): T {
  const out = { ...style } as Record<string, unknown>;
  for (const [k, v] of Object.entries(defaults)) if (out[k] == null) out[k] = v;
  return out as T;
}

export function scaleSubtitleConfig<T extends object>(style: T, width: number, height: number): T {
  const vertical = height >= width;
  const filled = withDefaults(style, { font_size: vertical ? 62 : 36, margin_v: vertical ? 120 : 60 });
  return scaleKeys(filled, SUB_PX_KEYS, styleScale(width, height));
}

export function scaleTitleConfig<T extends object>(style: T, width: number, height: number): T {
  const filled = withDefaults(style, { font_size: height >= width ? 32 : 22, padding: 20, border_radius: 6 });
  return scaleKeys(filled, TITLE_PX_KEYS, styleScale(width, height));
}
