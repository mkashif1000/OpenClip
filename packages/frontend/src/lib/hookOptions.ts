import type { ExportSettings } from '@/types';
import type { HookOptions } from '@viral-clipper/shared/rendering/hook';

/** The hook card settings of a template, or null when it's off. */
export function hookOptionsFrom(exp: Partial<ExportSettings> | null | undefined): HookOptions | null {
  if (!exp?.hook_card) return null;
  return {
    seconds: exp.hook_seconds ?? 0,
    widthPct: exp.hook_width ?? 94,
    heightPct: exp.hook_height ?? 52,
    yPct: exp.hook_y ?? 24,
    radiusPct: exp.hook_radius ?? 10,
    bg: exp.hook_bg ?? '#000000',
    growSec: exp.hook_grow ?? 0.6,
    ease: exp.hook_ease ?? 'smooth',
    titleExit: exp.hook_title_exit ?? 'slide',
    captionPct: exp.hook_caption_y ?? 86,
  };
}
