import type { ClipData, ExportSettings } from '@/types';
import type { ClipExtras } from '@viral-clipper/shared/rendering/cards';
import { censorText } from '@viral-clipper/shared/rendering/captionExtras';

/** What the shared extras layer should draw for this clip, or null for nothing. */
export function buildClipExtras(clip: ClipData | null | undefined, exp: Partial<ExportSettings> | null | undefined): ClipExtras | null {
  if (!clip || !exp) return null;
  const overlays = clip.edits?.textOverlays ?? [];
  const lowerThirds = clip.edits?.lowerThirds ?? [];
  const hook = clip.edits?.hook?.text?.trim() ? clip.edits.hook : null;
  const labels = (exp.text_labels ?? []).filter((l) => l.text?.trim());
  if (!exp.intro_card && !exp.outro_card && !exp.fade_transitions && !overlays.length && !lowerThirds.length && !hook && !labels.length) return null;
  const title = clip.edits?.customTitle ?? clip.title ?? '';
  const clean = (t: string) => (exp.censor_captions ? censorText(t) : t);
  return {
    clipStart: clip.start_time,
    clipEnd: clip.end_time,
    intro: exp.intro_card && (exp.intro_text?.trim() || title.trim()) ? { title: clean(exp.intro_text?.trim() || title), sec: exp.intro_seconds, color: exp.card_text_color, dim: exp.card_dim } : null,
    outro: exp.outro_card ? { text: clean(exp.outro_text?.trim() || 'Follow for more'), handle: exp.outro_handle?.trim() || undefined, sec: exp.outro_seconds, color: exp.card_text_color, accent: exp.card_accent, dim: exp.card_dim } : null,
    overlays: overlays.map((o) => ({ ...o, text: clean(o.text) })),
    hook: hook ? { ...hook, text: clean(hook.text) } : null,
    lowerThirds: lowerThirds.map((l) => ({ ...l, name: clean(l.name), sub: l.sub ? clean(l.sub) : l.sub })),
    labels,
    fade: !!exp.fade_transitions,
    brolls: (clip.edits?.brolls ?? []).map((b) => ({ start: b.startSec, end: b.endSec })),
  };
}
