import type { StyleConfig } from '@/types';
import { CAPTION_LOOKS } from '@/data/captionLooks';
import { MUSIC_BEDS } from '@/data/musicBeds';
import { TITLE_LAYOUTS } from '@viral-clipper/shared/rendering/overlays';
import { VIDEO_FILTERS } from '@viral-clipper/shared/rendering/videoGrade';
import { BROLL_TRANSITIONS } from '@viral-clipper/shared/rendering/brollFx';

const SHAPE: Record<string, string> = { match_source: '9:16', vertical_9_16: '9:16', tiktok: '9:16', instagram_reels: '9:16', portrait_4_5: '4:5', square: '1:1', horizontal: '16:9' };
const LAYOUT_NAME: Record<string, string> = { standard: 'full frame', boxed: 'framed', 'split-2h': 'stacked', 'split-2v': 'side by side', gameplay: 'gameplay', pip: 'screen + face' };

/** A look in plain words, one line per group (the same words as the Customize panel). */
export function lookSummary(s: StyleConfig, layout?: string): { captions: string; headline: string; video: string; sound: string } {
  const sub = s.subtitle, t = s.title, e = s.export;
  const look = CAPTION_LOOKS.find((l) => l.id === sub.look_id)?.name;
  const captions = sub.enabled === false ? 'Off'
    : `${look ?? sub.font_name ?? 'Captions'} · ${sub.font_size ?? 46}px · ${sub.words_per_page ? `${sub.words_per_page} words at a time` : 'line by line'}`;
  const headline = t.enabled === false ? 'Off'
    : `${TITLE_LAYOUTS.find((l) => l.id === (t.layout ?? 'block'))?.label ?? 'Box'} · ${t.font_name ?? 'Inter'}${t.line2_color ? ' · two-line' : ''} · ${t.show_seconds ? `first ${t.show_seconds}s` : 'whole clip'}`;
  const filter = VIDEO_FILTERS.find((f) => f.id === e.video_filter)?.label;
  const inAnim = BROLL_TRANSITIONS.find((x) => x.id === e.broll_transition)?.label;
  const video = [SHAPE[e.format] ?? e.format, LAYOUT_NAME[layout ?? 'standard'] ?? layout, e.hook_card && 'opening card',
    e.camera_style === 'punch' ? 'punch-ins' : e.auto_zoom ? 'gentle zooms' : null, filter, inAnim && `B-roll: ${inAnim.toLowerCase()}`].filter(Boolean).join(' · ');
  const bed = MUSIC_BEDS.find((b) => b.id === e.music_bed)?.name;
  const sound = [bed ? `Music: ${bed}` : 'No music', e.sfx_broll && 'B-roll cut sounds', e.sfx_auto && 'pops and whooshes', e.loudness === 'shorts' && 'loud like shorts'].filter(Boolean).join(' · ');
  return { captions, headline, video, sound };
}
