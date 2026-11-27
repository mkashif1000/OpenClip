/**
 * Background music timing for one clip: when it plays, fades, and how far it
 * drops while someone talks. Times are seconds from the clip start.
 * The preview uses `musicGainAt`; the export builds the same thing in ffmpeg.
 */
export type MusicDuckLevel = 'off' | 'light' | 'medium' | 'strong';

/** Music level while someone talks (1 = not lowered). */
export const DUCK_GAIN: Record<MusicDuckLevel, number> = { off: 1, light: 0.6, medium: 0.35, strong: 0.15 };
/** ffmpeg sidechain settings that land near DUCK_GAIN. */
export const DUCK_FFMPEG: Record<Exclude<MusicDuckLevel, 'off'>, string> = {
  light: 'threshold=0.03:ratio=3:attack=20:release=450:makeup=1',
  medium: 'threshold=0.025:ratio=8:attack=20:release=450:makeup=1',
  strong: 'threshold=0.02:ratio=20:attack=15:release=500:makeup=1',
};

export interface MusicPlan {
  startSec: number;
  endSec: number;
  fadeIn: number;
  fadeOut: number;
  duck: MusicDuckLevel;
  /** Speech spans [start, end] in seconds from the clip start (for ducking in the preview). */
  speech?: Array<[number, number]>;
}

const ATTACK = 0.08, RELEASE = 0.45;

/** Fades clamped so they never overlap. */
export function fadeLengths(plan: Pick<MusicPlan, 'startSec' | 'endSec' | 'fadeIn' | 'fadeOut'>): { fadeIn: number; fadeOut: number } {
  const len = Math.max(0, plan.endSec - plan.startSec);
  const fi = Math.max(0, Math.min(plan.fadeIn || 0, len / 2));
  const fo = Math.max(0, Math.min(plan.fadeOut || 0, len / 2));
  return { fadeIn: fi, fadeOut: fo };
}

/** 0–1 multiplier for the music at `t` (seconds from the clip start). */
export function musicGainAt(t: number, plan: MusicPlan): number {
  if (t < plan.startSec || t >= plan.endSec) return 0;
  const { fadeIn, fadeOut } = fadeLengths(plan);
  let g = 1;
  if (fadeIn > 0 && t < plan.startSec + fadeIn) g *= (t - plan.startSec) / fadeIn;
  if (fadeOut > 0 && t > plan.endSec - fadeOut) g *= (plan.endSec - t) / fadeOut;
  const low = DUCK_GAIN[plan.duck] ?? 1;
  if (low < 1 && plan.speech?.length) {
    let near = 0;
    for (const [s, e] of plan.speech) {
      if (t >= s && t <= e) { near = 1; break; }
      if (t < s && s - t < ATTACK) near = Math.max(near, 1 - (s - t) / ATTACK);
      else if (t > e && t - e < RELEASE) near = Math.max(near, 1 - (t - e) / RELEASE);
    }
    g *= 1 - (1 - low) * near;
  }
  return Math.max(0, Math.min(1, g));
}
