import { lazy, Suspense, useMemo } from 'react';
import { getPodcastStyleConfig, type PodcastTemplate } from '@/data/premadeTemplates';
import { useStudioMedia } from '@/stores/studioMediaStore';
import type { ClipData } from '@/types';

const RemotionPreview = lazy(() => import('@/components/player/RemotionPreview').then((m) => ({ default: m.RemotionPreview })));

/** Used where no project clip is open (e.g. the landing page). */
const SAMPLE: ClipData = {
  clip_id: 'template-sample', index: 0, title: 'Why most people quit | right before it works', start_time: 0, end_time: 6, duration: 6,
  entries: [
    { start: '00:00:00,000', end: '00:00:02,000', text: 'This changes everything' },
    { start: '00:00:02,000', end: '00:00:04,000', text: 'nobody tells you this' },
    { start: '00:00:04,000', end: '00:00:06,000', text: 'watch what happens next' },
  ],
  keywords: ['changes', 'nobody', 'happens'],
  status: 'ready',
} as unknown as ClipData;

const SPLITS = new Set(['split-2h', 'split-2v', 'gameplay']);

/** The template playing live on the clip you're working on (captions, title, opening card, colour, layout). */
export default function TemplateHoverPreview({ template }: { template: PodcastTemplate }) {
  const look = useMemo(() => getPodcastStyleConfig(template.id) ?? template.styles(), [template]);
  const media = useStudioMedia();
  const own = !!(media.clip && media.url);
  const clip = own ? media.clip! : SAMPLE;
  const layout = template.layout;
  return (
    <Suspense fallback={null}>
      <div className="pointer-events-none absolute inset-0 bg-black">
        <RemotionPreview key={`${template.id}:${clip.clip_id}`} clip={clip} videoSegmentUrl={own ? media.url! : '/samples/rogan.mp4'}
          videoOffsetSec={own ? media.offsetSec : 0}
          width={own ? media.width : 1080} height={own ? media.height : 1920} sourceAspect={own ? media.sourceAspect : 16 / 9}
          overrideLook={look} boxed={layout === 'boxed'}
          splitLayout={SPLITS.has(layout) ? (layout as never) : undefined}
          autoPlay loop controls={false} style={{ width: '100%', height: '100%' }} />
      </div>
    </Suspense>
  );
}
