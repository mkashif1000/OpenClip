/**
 * Hero demo: the product's whole job in one picture. A wide recording plays
 * with its timeline underneath; three moments are marked on it, and the
 * selected one plays beside it as a finished vertical clip.
 *
 * The clips are real OpenClip exports (rendered once by the app's own export
 * pipeline into public/samples/demos), played as plain <video> elements.
 * Running the live renderer here made the landing page lag on ordinary
 * laptops; a video costs the browser almost nothing.
 */

import { useEffect, useRef, useState } from 'react';
import { SAMPLE_VIDEO } from '@/services/sampleFrame';

const DURATION = 9; // seconds of bundled sample footage

const MOMENTS = [
  { name: 'Title + Captions', file: 'clip-title', at: 0.14, width: 0.07, length: '0:41' },
  { name: 'Post Card', file: 'clip-post', at: 0.46, width: 0.05, length: '0:28' },
  { name: 'Blurred Background', file: 'clip-blur', at: 0.74, width: 0.08, length: '0:52' },
];

/** A fixed, speech-like waveform for the episode strip (no randomness at render). */
const WAVE = Array.from({ length: 160 }, (_, i) => {
  const v = Math.abs(Math.sin(i * 1.7) * 0.55 + Math.sin(i * 0.37) * 0.3 + Math.sin(i * 5.3) * 0.15);
  return 0.18 + v * 0.82;
});

export function LandingShowcase() {
  const [active, setActive] = useState(0);
  const clipRef = useRef<HTMLVideoElement>(null);
  const sourceRef = useRef<HTMLVideoElement>(null);
  const playheadRef = useRef<HTMLSpanElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const moment = MOMENTS[active];

  // Playhead + source sync from the clip's clock, without React re-renders.
  useEffect(() => {
    const clip = clipRef.current;
    if (!clip) return;
    const onTime = () => {
      const t = clip.currentTime;
      const m = MOMENTS[activeRef.current];
      if (playheadRef.current) playheadRef.current.style.left = `${(m.at + m.width * Math.min(1, t / DURATION)) * 100}%`;
      const v = sourceRef.current;
      if (v && Math.abs(v.currentTime - t) > 0.3) v.currentTime = t;
    };
    clip.addEventListener('timeupdate', onTime);
    return () => clip.removeEventListener('timeupdate', onTime);
  }, []);

  // Switching moments keeps the clock running, so the demo never flashes black.
  useEffect(() => {
    const clip = clipRef.current;
    if (!clip) return;
    const t = clip.currentTime;
    clip.src = `/samples/demos/${moment.file}.mp4`;
    clip.currentTime = t;
    void clip.play().catch(() => {});
  }, [moment.file]);

  // Pause both videos while the demo is off-screen.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entry]) => {
      for (const v of [clipRef.current, sourceRef.current]) {
        if (!v) continue;
        if (entry.isIntersecting) void v.play().catch(() => {}); else v.pause();
      }
    }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={rootRef} className="demo" aria-label="Example: one recording turned into vertical clips">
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
              key={m.file}
              type="button"
              className="demo-range"
              data-active={i === active}
              style={{ left: `${m.at * 100}%`, width: `${m.width * 100}%` }}
              onClick={() => setActive(i)}
              aria-label={`Play moment ${i + 1}`}
            />
          ))}
          <span ref={playheadRef} className="demo-playhead" style={{ left: `${moment.at * 100}%` }} aria-hidden="true" />
        </div>
        <p className="demo-timeline-caption">
          <span>Full recording</span>
          <span>{MOMENTS.length} moments worth posting</span>
        </p>
      </div>

      <div className="demo-clip">
        <div className="demo-screen demo-screen--tall">
          <video
            ref={clipRef}
            src={`/samples/demos/${MOMENTS[0].file}.mp4`}
            poster={`/samples/demos/${MOMENTS[0].file}.jpg`}
            muted loop playsInline autoPlay preload="auto"
            aria-label={`Exported clip, ${moment.name} template`}
          />
        </div>
        <div className="demo-picker" role="group" aria-label="Clip template">
          {MOMENTS.map((m, i) => (
            <button key={m.file} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>
              {m.name}
              <span className="tabular">{m.length}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
