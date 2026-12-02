import type { ClipData, ClipEdits, ExportSettings } from '@/types';
import type { TextOverlayItem } from '@viral-clipper/shared/rendering/cards';
import { hookDefaultY } from '@viral-clipper/shared/rendering/hookStyles';

/**
 * A clip's texts on screen, with an old-style opening hook turned into one of
 * them (id 'hook', from the clip start for its seconds). Everything that shows
 * or edits texts goes through this, so the hook is just another text.
 */
export function clipTexts(clip: Pick<ClipData, 'start_time' | 'end_time'> & { edits?: ClipEdits }): TextOverlayItem[] {
  const items = clip.edits?.textOverlays ?? [];
  const h = clip.edits?.hook;
  if (!h?.text?.trim() || items.some((o) => o.id === 'hook')) return items;
  return [{
    id: 'hook', text: h.text, look: h.style, start: clip.start_time, end: Math.min(clip.end_time, clip.start_time + (h.sec ?? 2.5)),
    y: Math.round((h.y ?? hookDefaultY(h.style)) * 1000) / 10, ...(h.scale ? { scale: h.scale } : {}), ...(h.color ? { color: h.color } : {}), ...(h.kicker ? { kicker: h.kicker } : {}),
  }, ...items];
}

/** Save texts (and retire the old hook field, now one of the texts). */
export function textsPatch(items: TextOverlayItem[]): Partial<ClipEdits> {
  return { textOverlays: items.length ? items : undefined, hook: undefined };
}
import type { CardPicture, ClipExtras } from '@viral-clipper/shared/rendering/cards';
import { cardImage } from '@/lib/cardImages';
import type { CardImage } from '@/types';

const picture = (c: CardImage): CardPicture => ({ bmp: cardImage(c.src), x: c.x, y: c.y, w: c.w });
import { censorText } from '@viral-clipper/shared/rendering/captionExtras';

/** What the shared extras layer should draw for this clip, or null for nothing. */
export function buildClipExtras(clip: ClipData | null | undefined, exp: Partial<ExportSettings> | null | undefined): ClipExtras | null {
  if (!clip || !exp) return null;
  const overlays = clipTexts(clip);
  const lowerThirds = clip.edits?.lowerThirds ?? [];
  const hook = null; // the hook is drawn as one of the texts (clipTexts)
  const labels = (exp.text_labels ?? []).filter((l) => l.text?.trim());
  if (!exp.intro_card && !exp.outro_card && !exp.fade_transitions && !overlays.length && !lowerThirds.length && !hook && !labels.length) return null;
  const title = clip.edits?.customTitle ?? clip.title ?? '';
  const clean = (t: string) => (exp.censor_captions ? censorText(t) : t);
  return {
    clipStart: clip.start_time,
    clipEnd: clip.end_time,
    intro: !exp.intro_card ? null
      : exp.intro_kind === 'image'
        ? (exp.intro_image?.src ? { title: '', sec: exp.intro_seconds, dim: exp.card_dim ?? 0, image: picture(exp.intro_image) } : null)
        : (exp.intro_text?.trim() || title.trim()) ? { title: clean(exp.intro_text?.trim() || title), sec: exp.intro_seconds, color: exp.card_text_color, dim: exp.card_dim } : null,
    outro: !exp.outro_card ? null
      : exp.outro_kind === 'image'
        ? (exp.outro_image?.src ? { text: '', sec: exp.outro_seconds, dim: exp.card_dim ?? 0, image: picture(exp.outro_image) } : null)
        : { text: clean(exp.outro_text?.trim() || 'Follow for more'), handle: exp.outro_handle?.trim() || undefined, sec: exp.outro_seconds, color: exp.card_text_color, accent: exp.card_accent, dim: exp.card_dim },
    overlays: overlays.map((o) => ({ ...o, text: clean(o.text) })),
    hook,
    lowerThirds: lowerThirds.map((l) => ({ ...l, name: clean(l.name), sub: l.sub ? clean(l.sub) : l.sub })),
    labels,
    fade: !!exp.fade_transitions,
    brolls: (clip.edits?.brolls ?? []).map((b) => ({ start: b.startSec, end: b.endSec })),
  };
}
