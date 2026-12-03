/**
 * Hook card: the clip opens with the video in a rounded card under a
 * headline, then the card grows into the full frame. Shared by the preview
 * and the export so both draw the same rectangle at the same moment.
 *
 * Times are seconds from the clip start on the caption clock (source time),
 * the same clock captions and titles use.
 */

export interface HookOptions {
  /** Seconds the card stays before growing; 0/undefined = until the first sentence ends. */
  seconds?: number;
  /** Card size and top edge, % of the frame; radius as % of the card width. */
  widthPct?: number;
  heightPct?: number;
  yPct?: number;
  radiusPct?: number;
  /** Background behind the card. */
  bg?: string;
  /** Seconds the grow takes (default HOOK_GROW_SEC). */
  growSec?: number;
  /** How the grow moves: smooth (slow, fast, slow), quick (fast then settles) or steady (even speed). */
  ease?: HookEase;
  /** What the headline does as the card grows: slide up and fade, fade in place, or stay. */
  titleExit?: HookTitleExit;
  /** Where captions sit in the card while it's up, % of the card height from its top (default 86). */
  captionPct?: number;
}

export type HookEase = 'smooth' | 'quick' | 'steady';
export type HookTitleExit = 'slide' | 'fade' | 'stay';

export const HOOK_GROW_SEC = 0.6;

interface Entry { start: string; end: string; text: string }

const toSec = (t: string) => {
  const m = t.replace(',', '.').split(':').map(Number);
  return m.length === 3 ? m[0] * 3600 + m[1] * 60 + m[2] : m.length === 2 ? m[0] * 60 + m[1] : Number(t) || 0;
};

/**
 * When the card starts growing (seconds from clip start). Auto: the end of
 * the first sentence that ends after ~2.5 s, kept within 2.5–8 s, so the
 * opening line is said inside the card.
 */
export function hookEndSec(entries: Entry[], clipStartSec: number, opts: HookOptions): number {
  if (opts.seconds && opts.seconds > 0) return opts.seconds;
  let fallback = 0;
  for (const e of entries) {
    const end = toSec(e.end) - clipStartSec;
    if (end < 2.5) continue;
    if (!fallback) fallback = end;
    if (/[.!?…]["')\]]?\s*$/.test(e.text.trim())) return Math.min(8, end);
    if (end > 8) break;
  }
  return Math.min(8, fallback || 4);
}

export interface Rect { x: number; y: number; w: number; h: number; radius: number }

const EASES: Record<HookEase, (p: number) => number> = {
  smooth: (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
  quick: (p) => 1 - Math.pow(1 - p, 3),
  steady: (p) => p,
};

/** The card rect at time `t` (seconds from clip start), or null once it fills the frame. */
export function hookRectAt(t: number, endSec: number, W: number, H: number, opts: HookOptions): { rect: Rect; p: number } | null {
  const grow = Math.max(0.05, opts.growSec ?? HOOK_GROW_SEC);
  if (t >= endSec + grow) return null;
  const cw = W * ((opts.widthPct ?? 94) / 100);
  const ch = H * ((opts.heightPct ?? 52) / 100);
  const card: Rect = { x: (W - cw) / 2, y: H * ((opts.yPct ?? 24) / 100), w: cw, h: ch, radius: cw * ((opts.radiusPct ?? 10) / 100) };
  const ease = EASES[opts.ease ?? 'smooth'] ?? EASES.smooth;
  const p = t <= endSec ? 0 : ease(Math.min(1, (t - endSec) / grow));
  if (p === 0) return { rect: card, p };
  const lerp = (a: number, b: number) => a + (b - a) * p;
  return { rect: { x: lerp(card.x, 0), y: lerp(card.y, 0), w: lerp(card.w, W), h: lerp(card.h, H), radius: lerp(card.radius, 0) }, p };
}

/** Where captions sit while the card is up: near the card's bottom, moving to their normal spot as it grows. */
export function hookCaptionCenter(rect: Rect, p: number, normalCenter: number, opts?: HookOptions | null): number {
  const inCard = rect.y + rect.h * ((opts?.captionPct ?? 86) / 100);
  return inCard + (normalCenter - inCard) * p;
}

/** How the headline moves while the card grows (p = 0..1 of the grow). */
export function hookTitleMotion(p: number, H: number, opts?: HookOptions | null): { offsetY: number; alpha: number } {
  const exit = opts?.titleExit ?? 'slide';
  if (exit === 'stay') return { offsetY: 0, alpha: 1 };
  return { offsetY: exit === 'slide' ? -p * H * 0.3 : 0, alpha: 1 - p };
}
