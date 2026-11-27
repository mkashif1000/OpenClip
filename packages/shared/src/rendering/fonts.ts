/**
 * Curated font catalog for subtitles + titles.
 *
 * `google: true` fonts are loaded from Google Fonts — via the <link> in
 * index.html for the live preview (main thread / Remotion), and via the
 * FontFace API in fontLoader.ts for the worker export pipeline (which has its
 * own FontFaceSet that the document's <link> doesn't reach).
 *
 * System fonts (`google: false`) need no loading — they're always available in
 * both the document and the worker's OffscreenCanvas.
 */

export interface FontOption {
  /** font-family value used in CSS / canvas ctx.font. */
  value: string;
  /** Display label in the picker. */
  label: string;
  /** Whether it must be loaded from Google Fonts. */
  google: boolean;
  /** Ships in one weight only (requesting 700 would fail). */
  single?: boolean;
  /** Heaviest weight it ships beyond bold (e.g. 900), for "heavier caps" titles. */
  heavy?: number;
}

export const FONT_OPTIONS: FontOption[] = [
  // ── Bold / display (great for titles + punchy captions) ──
  { value: 'Anton', label: 'Anton — Heavy Impact', google: true, single: true },
  { value: 'Archivo Black', label: 'Archivo Black', google: true, single: true },
  { value: 'Bebas Neue', label: 'Bebas Neue — Tall', google: true, single: true },
  { value: 'Oswald', label: 'Oswald — Condensed', google: true },
  { value: 'Roboto Condensed', label: 'Roboto Condensed — News', google: true, heavy: 900 },
  { value: 'Teko', label: 'Teko — Narrow', google: true },
  { value: 'Bangers', label: 'Bangers — Comic', google: true, single: true },
  { value: 'Luckiest Guy', label: 'Luckiest Guy — Cartoon', google: true, single: true },
  { value: 'Titan One', label: 'Titan One — Chunky', google: true, single: true },
  { value: 'Lilita One', label: 'Lilita One — Rounded', google: true, single: true },
  { value: 'Bungee', label: 'Bungee — Signage', google: true, single: true },
  { value: 'Russo One', label: 'Russo One — Tech', google: true, single: true },
  { value: 'Paytone One', label: 'Paytone One', google: true, single: true },
  { value: 'Bowlby One', label: 'Bowlby One — Fat', google: true, single: true },
  { value: 'Dela Gothic One', label: 'Dela Gothic One', google: true, single: true },
  { value: 'Black Ops One', label: 'Black Ops One — Stencil', google: true, single: true },
  { value: 'Rubik Mono One', label: 'Rubik Mono One', google: true, single: true },
  { value: 'Righteous', label: 'Righteous — Retro', google: true, single: true },
  { value: 'Kanit', label: 'Kanit', google: true },
  { value: 'Impact', label: 'Impact', google: false, single: true },

  // ── Modern sans (clean, versatile) ──
  { value: 'Inter', label: 'Inter', google: true, heavy: 900 },
  { value: 'Montserrat', label: 'Montserrat', google: true, heavy: 900 },
  { value: 'Poppins', label: 'Poppins', google: true, heavy: 900 },
  { value: 'Roboto', label: 'Roboto', google: true, heavy: 900 },
  { value: 'Rubik', label: 'Rubik', google: true },
  { value: 'Barlow', label: 'Barlow', google: true },
  { value: 'Outfit', label: 'Outfit', google: true },
  { value: 'Space Grotesk', label: 'Space Grotesk', google: true },
  { value: 'Nunito', label: 'Nunito — Soft', google: true },
  { value: 'Fredoka', label: 'Fredoka — Friendly', google: true },

  // ── Personality (handwritten, script, serif) ──
  { value: 'Permanent Marker', label: 'Permanent Marker', google: true, single: true },
  { value: 'Caveat', label: 'Caveat — Handwritten', google: true },
  { value: 'Pacifico', label: 'Pacifico — Script', google: true, single: true },
  { value: 'Playfair Display', label: 'Playfair Display — Serif', google: true },
  { value: 'DM Serif Display', label: 'DM Serif Display', google: true, single: true },

  // ── System classics ──
  { value: 'Arial', label: 'Arial', google: false },
  { value: 'Helvetica', label: 'Helvetica', google: false },
  { value: 'Verdana', label: 'Verdana', google: false },
  { value: 'Trebuchet MS', label: 'Trebuchet MS', google: false },
  { value: 'Tahoma', label: 'Tahoma', google: false },
  { value: 'Georgia', label: 'Georgia (Serif)', google: false },
  { value: 'Times New Roman', label: 'Times New Roman (Serif)', google: false },
];

const GOOGLE = new Set(FONT_OPTIONS.filter((f) => f.google).map((f) => f.value));
const SINGLE = new Set(FONT_OPTIONS.filter((f) => f.single).map((f) => f.value));
const HEAVY = new Map(FONT_OPTIONS.filter((f) => f.heavy).map((f) => [f.value, f.heavy!]));

/** The heaviest weight a family ships (900 for some), or null when bold is the max. */
export function heavyWeight(family?: string | null): number | null {
  if (!family) return null;
  if (HEAVY.has(family)) return HEAVY.get(family)!;
  // System fonts: Arial/Helvetica fake a black weight convincingly enough.
  return family === 'Arial' || family === 'Helvetica' ? 900 : null;
}

/** True if the family ships in one weight only. */
export function isSingleWeightFont(family: string): boolean {
  return SINGLE.has(family);
}

/** True if a family must be fetched from Google Fonts (vs. a system font). */
export function isGoogleFont(family: string): boolean {
  return GOOGLE.has(family);
}

/** A safe CSS font stack for a chosen family (falls back gracefully). */
export function fontStack(family?: string | null): string {
  const f = family && family.trim() ? family : 'Inter';
  return `'${f}', Arial, sans-serif`;
}
