import { lazy, Suspense, useMemo } from 'react';
import { getPodcastStyleConfig, type PodcastTemplate } from '@/data/premadeTemplates';
import type { ClipData } from '@/types';

const RemotionPreview = lazy(() => import('@/components/player/RemotionPreview').then((m) => ({ default: m.RemotionPreview })));

/** A short sample clip with word-timed captions, so a template's animations play. */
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

/** The template playing live (captions, title, opening card, colour) on sample footage. */
export default function TemplateHoverPreview({ template }: { template: PodcastTemplate }) {
  const look = useMemo(() => getPodcastStyleConfig(template.id) ?? template.styles(), [template]);
  return (
    <Suspense fallback={null}>
      <div className="pointer-events-none absolute inset-0">
        <RemotionPreview clip={SAMPLE} videoSegmentUrl="/samples/rogan.mp4" width={1080} height={1920}
          overrideLook={look} boxed={template.layout === 'boxed'} autoPlay loop controls={false}
          style={{ width: '100%', height: '100%' }} />
      </div>
    </Suspense>
  );
}
