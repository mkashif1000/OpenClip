import type { ClipData, ExportSettings } from '@/types';
import type { ClipExtras } from '@viral-clipper/shared/rendering/cards';
import { censorText } from '@viral-clipper/shared/rendering/captionExtras';

/** What the shared extras layer should draw for this clip, or null for nothing. */
export function buildClipExtras(clip: ClipData | null | undefined, exp: Partial<ExportSettings> | null | undefined): ClipExtras | null {
  if (!clip || !exp) return null;
  const overlays = clip.edits?.textOverlays ?? [];
  if (!exp.intro_card && !exp.outro_card && !exp.fade_transitions && !overlays.length) return null;
  const title = clip.edits?.customTitle ?? clip.title ?? '';
  const clean = (t: string) => (exp.censor_captions ? censorText(t) : t);
  return {
    clipStart: clip.start_time,
    clipEnd: clip.end_time,
    intro: exp.intro_card && title.trim() ? { title: clean(title) } : null,
    outro: exp.outro_card ? { text: clean(exp.outro_text?.trim() || 'Follow for more'), handle: exp.outro_handle?.trim() || undefined } : null,
    overlays: overlays.map((o) => ({ ...o, text: clean(o.text) })),
    fade: !!exp.fade_transitions,
    brolls: (clip.edits?.brolls ?? []).map((b) => ({ start: b.startSec, end: b.endSec })),
  };
}
