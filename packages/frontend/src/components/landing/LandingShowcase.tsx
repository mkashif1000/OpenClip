/**
 * Hero showcase: three phones playing real podcast footage through OpenClip's
 * own renderer, each with a different template — what you see is exactly
 * what the app exports.
 */

import { useMemo } from 'react';
import { RemotionPreview } from '@/components/player/RemotionPreview';
import { getPodcastStyleConfig, getPodcastTemplate } from '@/data/premadeTemplates';
import { SAMPLE_VIDEO, type SampleName } from '@/services/sampleFrame';
import { autoTitleColors } from '@/lib/titleColors';
import type { ClipData } from '@/types';

const srt = (sec: number) => {
  const ms = Math.round(sec * 1000);
  const s = Math.floor(ms / 1000);
  return `00:00:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};

function sampleClip(title: string, lines: string[], duration: number): ClipData {
  const step = duration / lines.length;
  return {
    clip_id: `sample-${title}`, index: 1, title, start_time: 0, end_time: duration, duration,
    score: 0, preview_text: '', status: 'completed', output_file: null,
    entries: lines.map((text, i) => ({ start: srt(i * step), end: srt((i + 1) * step - 0.05), text })),
    edits: { titleColors: autoTitleColors(title) },
  };
}

const PHONES: Array<{ id: string; sample: SampleName; title: string; lines: string[]; duration: number }> = [
  { id: 'social_post_dark', sample: 'studio', title: 'The habit that quietly changed my whole year', lines: ['You don’t need motivation', 'you need a system', 'that works on bad days'], duration: 8 },
  { id: 'pod_title_captions', sample: 'rogan', title: 'Why most people quit right before it works', lines: ['Most people quit', 'right before', 'it starts to work'], duration: 9 },
  { id: 'social_blur', sample: 'guest', title: 'Nobody tells you this part', lines: ['Discipline is', 'doing it anyway', 'when nobody’s watching'], duration: 8 },
];

function Phone({ id, sample, title, lines, duration, featured }: (typeof PHONES)[number] & { featured?: boolean }) {
  const styles = useMemo(() => getPodcastStyleConfig(id)!, [id]);
  const template = getPodcastTemplate(id)!;
  const clip = useMemo(() => sampleClip(title, lines, duration), [title, lines, duration]);
  const boxed = template.layout === 'boxed';
  return (
    <figure className={featured ? 'showcase-phone showcase-phone--main' : 'showcase-phone'}>
      <div className="showcase-screen">
        <RemotionPreview
          clip={clip}
          videoSegmentUrl={SAMPLE_VIDEO[sample]}
          width={1080}
          height={1920}
          overrideSubtitle={styles.subtitle}
          overrideTitle={styles.title}
          boxed={boxed}
          boxWidthPct={styles.export.box_width}
          boxHeightPct={styles.export.box_height}
          boxYPct={styles.export.box_y}
          boxRadiusPx={styles.export.box_radius}
          frame={{ style: styles.export.frame ?? 'none', name: 'Daily Discipline', handle: 'dailydiscipline', verified: true, bg: styles.export.frame_bg }}
          controls={false}
          autoPlay
          loop
        />
      </div>
      <figcaption>{template.name}</figcaption>
    </figure>
  );
}

export function LandingShowcase() {
  return (
    <div className="showcase" aria-label="Clips made with OpenClip templates">
      {PHONES.map((p, i) => <Phone key={p.id} {...p} featured={i === 1} />)}
    </div>
  );
}
