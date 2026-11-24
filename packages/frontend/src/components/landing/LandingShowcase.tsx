/**
 * Hero demo: the product's whole job in one picture. A wide podcast
 * recording plays with its episode timeline underneath; three moments are
 * marked on it, and the selected one plays beside it as a finished vertical
 * clip, rendered by OpenClip's own renderer. Visitors switch moments to see
 * different templates. Only one player is mounted, and both videos pause
 * while the demo is off-screen.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerRef } from '@remotion/player';
import { RemotionPreview } from '@/components/player/RemotionPreview';
import { getPodcastStyleConfig, getPodcastTemplate } from '@/data/premadeTemplates';
import { SAMPLE_VIDEO } from '@/services/sampleFrame';
import { autoTitleColors } from '@/lib/titleColors';
import type { ClipData } from '@/types';

const FPS = 30;
const DURATION = 9; // seconds of bundled sample footage

const srt = (sec: number) => {
  const ms = Math.round(sec * 1000);
  const s = Math.floor(ms / 1000);
  return `00:00:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};

function sampleClip(id: string, title: string, lines: string[]): ClipData {
  const step = DURATION / lines.length;
  return {
    clip_id: `demo-${id}`, index: 1, title, start_time: 0, end_time: DURATION, duration: DURATION,
    score: 0, preview_text: '', status: 'completed', output_file: null,
    entries: lines.map((text, i) => ({ start: srt(i * step), end: srt((i + 1) * step - 0.05), text })),
    edits: { titleColors: autoTitleColors(title) },
  };
}

/** Example copy, not quotes of the people on screen. */
const MOMENTS = [
  { template: 'pod_title_captions', at: 0.14, width: 0.07, length: '0:41',
    title: 'Why most people quit right before it works', lines: ['Most people quit', 'right before', 'it starts to work'] },
  { template: 'social_post_light', at: 0.46, width: 0.05, length: '0:28',
    title: 'The habit that quietly changed my whole year', lines: ['You don’t need motivation', 'you need a system', 'that works on bad days'] },
  { template: 'social_blur', at: 0.74, width: 0.08, length: '0:52',
    title: 'Nobody tells you this part', lines: ['Discipline is', 'doing it anyway', 'when nobody’s watching'] },
];

/** A fixed, speech-like waveform for the episode strip (no randomness at render). */
const WAVE = Array.from({ length: 160 }, (_, i) => {
  const v = Math.abs(Math.sin(i * 1.7) * 0.55 + Math.sin(i * 0.37) * 0.3 + Math.sin(i * 5.3) * 0.15);
  return 0.18 + v * 0.82;
});

export function LandingShowcase() {
  const [active, setActive] = useState(0);
  const [progress, setProgress] = useState(0);
  const playerRef = useRef<PlayerRef>(null);
  const sourceRef = useRef<HTMLVideoElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const moment = MOMENTS[active];

  const styles = useMemo(() => getPodcastStyleConfig(moment.template)!, [moment.template]);
  const template = getPodcastTemplate(moment.template)!;
  const clip = useMemo(() => sampleClip(moment.template, moment.title, moment.lines), [moment]);

  // Keep the wide source in step with the clip, and move the playhead.
  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const onFrame = (e: { detail: { frame: number } }) => {
      const t = e.detail.frame / FPS;
      setProgress(t / DURATION);
      const v = sourceRef.current;
      if (v && Math.abs(v.currentTime - t) > 0.25) v.currentTime = t;
    };
    player.addEventListener('frameupdate', onFrame);
    return () => player.removeEventListener('frameupdate', onFrame);
  }, [active]);

  // Pause both videos when the demo scrolls out of view.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => {
      const p = playerRef.current, v = sourceRef.current;
      if (entry.isIntersecting) { p?.play(); void v?.play().catch(() => {}); }
      else { p?.pause(); v?.pause(); }
    }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const playhead = moment.at + moment.width * progress;

  return (
    <div ref={rootRef} className="demo" aria-label="Example: one episode turned into vertical clips">
      <div className="demo-source">
        <div className="demo-screen demo-screen--wide">
          <video ref={sourceRef} src={SAMPLE_VIDEO.rogan} muted loop playsInline autoPlay preload="auto" aria-hidden="true" />
        </div>

        <div className="demo-timeline">
          <svg className="demo-wave" viewBox={`0 0 ${WAVE.length} 10`} preserveAspectRatio="none" aria-hidden="true">
            {WAVE.map((h, i) => <rect key={i} x={i + 0.2} y={5 - h * 5} width={0.6} height={h * 10} />)}
          </svg>
          {MOMENTS.map((m, i) => (
            <button
              key={m.template}
              type="button"
              className="demo-range"
              data-active={i === active}
              style={{ left: `${m.at * 100}%`, width: `${m.width * 100}%` }}
              onClick={() => setActive(i)}
              aria-label={`Play moment ${i + 1}`}
            />
          ))}
          <span className="demo-playhead" style={{ left: `${playhead * 100}%` }} aria-hidden="true" />
        </div>
        <p className="demo-timeline-caption">
          <span>Full episode</span>
          <span>{MOMENTS.length} moments worth posting</span>
        </p>
      </div>

      <div className="demo-clip">
        <div className="demo-screen demo-screen--tall">
          <RemotionPreview
            key={moment.template}
            playerRef={playerRef}
            clip={clip}
            videoSegmentUrl={SAMPLE_VIDEO.rogan}
            width={1080}
            height={1920}
            sourceAspect={16 / 9}
            overrideSubtitle={styles.subtitle}
            overrideTitle={styles.title}
            boxed={template.layout === 'boxed'}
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
        <div className="demo-picker" role="group" aria-label="Clip template">
          {MOMENTS.map((m, i) => (
            <button key={m.template} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>
              {getPodcastTemplate(m.template)?.name}
              <span className="tabular">{m.length}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
