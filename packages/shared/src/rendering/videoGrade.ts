/**
 * Colour for the whole video: a premade filter (with a strength) plus your
 * own adjustments (brightness, contrast, saturation, warmth, tint, fade,
 * vignette).
 *
 * Everything becomes one CSS filter string, so the preview (CSS on the
 * video) and the export (canvas ctx.filter) draw the same picture.
 */

export interface VideoAdjust {
  /** -100..100 */ brightness?: number;
  /** -100..100 */ contrast?: number;
  /** -100..100 (-100 = black and white) */ saturation?: number;
  /** -100 (cool) .. 100 (warm) */ warmth?: number;
  /** -100..100: shifts every colour */ tint?: number;
  /** 0..100: lifted, washed-out blacks */ fade?: number;
  /** 0..100: darker corners */ vignette?: number;
}

interface Grade { brightness: number; contrast: number; saturate: number; sepia: number; grayscale: number; hue: number; vignette: number }
const ID: Grade = { brightness: 1, contrast: 1, saturate: 1, sepia: 0, grayscale: 0, hue: 0, vignette: 0 };

export interface VideoFilter { id: string; label: string; grade: Partial<Grade> }

/** Premade filters (ids are stored in templates; keep them stable). */
export const VIDEO_FILTERS: VideoFilter[] = [
  { id: 'none', label: 'Original', grade: {} },
  { id: 'vivid', label: 'Vivid', grade: { saturate: 1.35, contrast: 1.08 } },
  { id: 'punchy', label: 'Punchy', grade: { contrast: 1.25, saturate: 1.2, brightness: 1.02 } },
  { id: 'cinematic', label: 'Cinematic', grade: { contrast: 1.15, saturate: 0.85, sepia: 0.12, brightness: 0.97, vignette: 35 } },
  { id: 'golden', label: 'Golden hour', grade: { sepia: 0.3, saturate: 1.3, brightness: 1.04 } },
  { id: 'cool', label: 'Cool', grade: { hue: 10, saturate: 0.85, brightness: 1.02, contrast: 1.05 } },
  { id: 'matte', label: 'Matte', grade: { contrast: 0.85, brightness: 1.06, saturate: 0.85 } },
  { id: 'vintage', label: 'Vintage', grade: { sepia: 0.4, contrast: 0.9, brightness: 1.05, saturate: 0.85, vignette: 30 } },
  { id: 'moody', label: 'Moody', grade: { brightness: 0.9, contrast: 1.2, saturate: 0.75, vignette: 40 } },
  { id: 'dreamy', label: 'Dreamy', grade: { brightness: 1.08, saturate: 1.15, contrast: 0.9 } },
  { id: 'bw', label: 'Black & white', grade: { grayscale: 1, contrast: 1.1 } },
  { id: 'noir', label: 'Noir', grade: { grayscale: 1, contrast: 1.45, brightness: 0.9, vignette: 50 } },
];

export interface VideoGradeSettings {
  video_filter?: string;
  /** 0..100, default 100. */
  video_filter_strength?: number;
  video_adjust?: VideoAdjust;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

function gradeOf(s: VideoGradeSettings | null | undefined): Grade {
  const f = VIDEO_FILTERS.find((x) => x.id === s?.video_filter);
  const k = Math.max(0, Math.min(1, (s?.video_filter_strength ?? 100) / 100));
  const g: Grade = { ...ID };
  if (f) for (const key of Object.keys(f.grade) as Array<keyof Grade>) g[key] = ID[key] + ((f.grade[key] as number) - ID[key]) * k;
  const a = s?.video_adjust ?? {};
  const v = (n?: number) => Math.max(-100, Math.min(100, n ?? 0)) / 100;
  g.brightness *= 1 + v(a.brightness) * 0.5;
  g.contrast *= 1 + v(a.contrast) * 0.6;
  g.saturate *= 1 + v(a.saturation);
  const w = v(a.warmth);
  if (w > 0) { g.sepia = Math.min(1, g.sepia + w * 0.35); g.saturate *= 1 + w * 0.2; }
  if (w < 0) { g.hue += -w * 14; g.saturate *= 1 + w * 0.15; }
  g.hue += v(a.tint) * 40;
  const fade = Math.max(0, v(a.fade));
  g.contrast *= 1 - fade * 0.35; g.brightness *= 1 + fade * 0.12;
  g.vignette = Math.min(100, g.vignette + Math.max(0, a.vignette ?? 0));
  return g;
}

/** The CSS / canvas filter string, or 'none'. */
export function videoGradeFilter(s: VideoGradeSettings | null | undefined): string {
  const g = gradeOf(s);
  const out: string[] = [];
  if (Math.abs(g.grayscale) > 0.001) out.push(`grayscale(${r3(g.grayscale)})`);
  if (Math.abs(g.sepia) > 0.001) out.push(`sepia(${r3(g.sepia)})`);
  if (Math.abs(g.hue) > 0.05) out.push(`hue-rotate(${r3(g.hue)}deg)`);
  if (Math.abs(g.saturate - 1) > 0.001) out.push(`saturate(${r3(g.saturate)})`);
  if (Math.abs(g.contrast - 1) > 0.001) out.push(`contrast(${r3(g.contrast)})`);
  if (Math.abs(g.brightness - 1) > 0.001) out.push(`brightness(${r3(g.brightness)})`);
  return out.length ? out.join(' ') : 'none';
}

/** Vignette strength 0..1 (0 = none). */
export function videoVignette(s: VideoGradeSettings | null | undefined): number {
  return gradeOf(s).vignette / 100;
}

/** CSS background for the vignette overlay (ellipse reaching the corners). */
export function vignetteCss(amount: number): string {
  return `radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,${r3(amount * 0.75)}) 100%)`;
}

/** Draw the vignette on a canvas, matching vignetteCss. */
export function drawVignette(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number, amount: number): void {
  if (amount <= 0.001) return;
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, h / w); // circle → ellipse with the frame's shape
  const R = (w / 2) * Math.SQRT2;
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
  g.addColorStop(0.45, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${amount * 0.75})`);
  ctx.fillStyle = g;
  ctx.fillRect(-R, -R, R * 2, R * 2);
  ctx.restore();
}

/** Does this look change the picture at all? */
export function hasVideoGrade(s: VideoGradeSettings | null | undefined): boolean {
  return videoGradeFilter(s) !== 'none' || videoVignette(s) > 0.001;
}
