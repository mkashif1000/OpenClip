/**
 * The feature showcase under the hero: one tab per thing OpenClip does, each
 * with a working demo made from the app's own renderer or real sample
 * footage. Only the active tab is mounted, so at most one video plays.
 */

import { Suspense, useEffect, useRef, useState } from 'react';
import { LandingShowcase } from './LandingShowcase';
import { Check } from 'lucide-react';
import { getPodcastTemplate } from '@/data/premadeTemplates';


interface Feature {
  id: string;
  tab: string;
  title: string;
  text: string;
  points: string[];
}

const FEATURES: Feature[] = [
  { id: 'clips', tab: 'Find clips', title: 'The best moments, found for you',
    text: 'Paste one prompt into any free AI chatbot. It reads your transcript and returns the moments worth posting, each with a title, a viral score and why it works.',
    points: ['Scores for hook, flow, value and trend', 'Clip length and count are up to you', 'Or pick clips yourself on the timeline'] },
  { id: 'captions', tab: 'Captions', title: 'Captions people actually read',
    text: 'Word-by-word animated captions with the important words colored and an emoji on the right moment.',
    points: ['Keyword highlighting', 'Emoji that pop in on cue', 'Every style is editable'] },
  { id: 'reframe', tab: 'Reframe', title: 'Always on the person talking',
    text: 'Wide shots become vertical clips that cut to whoever is speaking, like a two-camera edit.',
    points: ['Follows the speaker by mouth movement', 'Splits two-person shots and screen shares', 'Punch-in zooms on the big lines'] },
  { id: 'cleanup', tab: 'No dead air', title: 'Cut the ums, keep the point',
    text: 'Silences, “um”, “uh” and stutters come out automatically. Delete any word in the transcript to cut it.',
    points: ['Natural or fast jump-cut pacing', 'Speech enhancement and even loudness', 'Edit by text or on the timeline'] },
  { id: 'translate', tab: 'Translate', title: 'Captions in other languages',
    text: 'Translate captions on your own computer with a small free model. No account, no upload.',
    points: ['15 languages including Spanish, French and German', 'Timing stays exactly on the words', 'The model downloads only when you ask'] },
  { id: 'shapes', tab: 'Every shape', title: 'One clip, every feed',
    text: 'Export vertical for Shorts, Reels and TikTok, 4:5 or square for the feed, or wide for YouTube.',
    points: ['9:16, 4:5, 1:1 and 16:9', 'Up to 1080p, no watermark', 'Premiere Pro and DaVinci Resolve XML'] },
  { id: 'templates', tab: 'Templates', title: 'A look for every show',
    text: 'Podcast layouts, caption styles and social post frames. Make one your own and share it with your team as a brand kit.',
    points: ['Post cards, blurred and color frames', 'Logo, music and fonts', 'Brand kit file for your team'] },
];

export function LandingFeatures() {
  const [active, setActive] = useState(0);
  const f = FEATURES[active];
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const next = e.key === 'ArrowRight' ? (i + 1) % FEATURES.length : e.key === 'ArrowLeft' ? (i - 1 + FEATURES.length) % FEATURES.length : -1;
    if (next < 0) return;
    e.preventDefault();
    setActive(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="feat">
      <div className="feat-tabs" role="tablist" aria-label="What OpenClip does">
        {FEATURES.map((x, i) => (
          <button
            key={x.id}
            ref={(el) => { tabRefs.current[i] = el; }}
            role="tab"
            type="button"
            id={`feat-tab-${x.id}`}
            aria-selected={i === active}
            aria-controls="feat-panel"
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {x.tab}
          </button>
        ))}
      </div>

      <div className="feat-panel" role="tabpanel" id="feat-panel" aria-labelledby={`feat-tab-${f.id}`}>
        <div className="feat-visual">
          <Suspense fallback={<div className="feat-loading" />}>
            {f.id === 'clips' && <LandingShowcase />}
            {f.id === 'captions' && <CaptionsDemo />}
            {f.id === 'reframe' && <ReframeDemo />}
            {f.id === 'cleanup' && <CleanupDemo />}
            {f.id === 'translate' && <TranslateDemo />}
            {f.id === 'shapes' && <ShapesDemo />}
            {f.id === 'templates' && <TemplatesDemo />}
          </Suspense>
        </div>
        {f.id !== 'clips' && (
          <div className="feat-copy">
            <h3>{f.title}</h3>
            <p>{f.text}</p>
            <ul>{f.points.map((pt) => <li key={pt}><Check aria-hidden="true" />{pt}</li>)}</ul>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Captions: real exports with keywords + emoji on ───────────────────────

const CAPTION_STYLES = [
  { file: 'cap-punch', name: 'Punch' },
  { file: 'cap-sticker', name: 'Sticker' },
  { file: 'cap-neon', name: 'Neon' },
  { file: 'cap-comic', name: 'Comic' },
  { file: 'cap-sweep', name: 'Karaoke sweep' },
];

function CaptionsDemo() {
  const [i, setI] = useState(0);
  const ref = useRef<HTMLVideoElement>(null);
  // Swap the source but keep the time, so switching styles is instant.
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const t = v.currentTime;
    v.src = `/samples/demos/${CAPTION_STYLES[i].file}.mp4`;
    v.currentTime = t;
    void v.play().catch(() => {});
  }, [i]);
  return (
    <div className="feat-phone-wrap">
      <PausingPhone>
        <video ref={ref} src={`/samples/demos/${CAPTION_STYLES[0].file}.mp4`} poster={`/samples/demos/${CAPTION_STYLES[0].file}.jpg`}
          muted loop playsInline autoPlay preload="auto" aria-label={`Caption style: ${CAPTION_STYLES[i].name}`} />
      </PausingPhone>
      <div className="feat-chips" role="group" aria-label="Caption style">
        {CAPTION_STYLES.map((c, k) => (
          <button key={c.file} type="button" aria-pressed={k === i} onClick={() => setI(k)}>{c.name}</button>
        ))}
      </div>
    </div>
  );
}

/** A phone frame whose player pauses when scrolled out of view. */
function PausingPhone({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      el.querySelectorAll('video').forEach((v) => { if (e.isIntersecting) void v.play().catch(() => {}); else v.pause(); });
    }, { threshold: 0.1 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className="feat-phone"><div className="feat-phone-screen">{children}</div></div>;
}

// ─── Reframe: wide two-shot → vertical crop that cuts to the speaker ───────

/** Who is "talking" in the sample: left for the first half, right after. */
const speakerAt = (t: number) => (t % 8 < 4 ? 0.25 : 0.75);

function ReframeDemo() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      const v = videoRef.current, c = canvasRef.current, box = boxRef.current;
      if (v && c && v.videoWidth) {
        const cx = speakerAt(v.currentTime);
        const cropW = v.videoHeight * 9 / 16;
        const sx = Math.min(v.videoWidth - cropW, Math.max(0, cx * v.videoWidth - cropW / 2));
        c.getContext('2d')?.drawImage(v, sx, 0, cropW, v.videoHeight, 0, 0, c.width, c.height);
        if (box) { box.style.left = `${(sx / v.videoWidth) * 100}%`; box.style.width = `${(cropW / v.videoWidth) * 100}%`; }
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="feat-reframe">
      <div className="feat-wide">
        <video ref={videoRef} src="/samples/twoshot.mp4" muted loop playsInline autoPlay preload="auto" aria-hidden="true" />
        <div ref={boxRef} className="feat-cropbox" aria-hidden="true"><span>9:16</span></div>
      </div>
      <div className="feat-phone feat-phone--small"><div className="feat-phone-screen"><canvas ref={canvasRef} width={360} height={640} aria-label="Vertical clip following the speaker" /></div></div>
    </div>
  );
}

// ─── Cleanup: filler words and pauses struck out ───────────────────────────

const TRANSCRIPT: Array<{ w: string; cut?: 'filler' | 'pause' }> = [
  { w: 'So' }, { w: 'um,', cut: 'filler' }, { w: 'the' }, { w: 'first' }, { w: 'thing' }, { w: '1.4 s', cut: 'pause' },
  { w: 'you' }, { w: 'need' }, { w: 'to' }, { w: 'know' }, { w: 'is,' }, { w: 'uh,', cut: 'filler' }, { w: 'that' },
  { w: 'it' }, { w: 'it', cut: 'filler' }, { w: 'compounds.' }, { w: '2.1 s', cut: 'pause' }, { w: 'Most' }, { w: 'people,' },
  { w: 'you know,', cut: 'filler' }, { w: 'start' }, { w: 'too' }, { w: 'late.' },
];

function CleanupDemo() {
  const [clean, setClean] = useState(true);
  return (
    <div className="feat-clean">
      <div className="feat-clean-toggle" role="group" aria-label="Show transcript">
        <button type="button" aria-pressed={!clean} onClick={() => setClean(false)}>Before</button>
        <button type="button" aria-pressed={clean} onClick={() => setClean(true)}>After</button>
      </div>
      <p className="feat-transcript" data-clean={clean}>
        {TRANSCRIPT.map((t, i) => (
          <span key={i} className={t.cut ? `feat-cut feat-cut--${t.cut}` : undefined}>{t.w}</span>
        ))}
      </p>
      <div className="feat-wave" data-clean={clean} aria-hidden="true">
        {Array.from({ length: 48 }, (_, i) => {
          const gap = (i > 14 && i < 19) || (i > 33 && i < 39);
          return <span key={i} data-gap={gap} style={{ height: `${gap ? 6 : 20 + Math.abs(Math.sin(i * 1.9)) * 70}%` }} />;
        })}
      </div>
      <p className="feat-clean-stats tabular">{clean ? '0:33 after cleanup' : '0:41 as recorded'}</p>
    </div>
  );
}

// ─── Translate: the same line in several languages ─────────────────────────

const LINES: Array<{ code: string; name: string; text: string; key: string }> = [
  { code: 'en', name: 'English', text: 'Most people quit right before it starts to work', key: 'quit' },
  { code: 'es', name: 'Español', text: 'La mayoría se rinde justo antes de que empiece a funcionar', key: 'rinde' },
  { code: 'fr', name: 'Français', text: 'La plupart abandonnent juste avant que ça marche', key: 'abandonnent' },
  { code: 'de', name: 'Deutsch', text: 'Die meisten geben kurz vor dem Durchbruch auf', key: 'Durchbruch' },
  { code: 'ru', name: 'Русский', text: 'Большинство сдаётся прямо перед успехом', key: 'сдаётся' },
];

function TranslateDemo() {
  const [i, setI] = useState(1);
  const line = LINES[i];
  return (
    <div className="feat-phone-wrap">
      <div className="feat-phone">
        <div className="feat-phone-screen feat-still" style={{ backgroundImage: 'url(/samples/rogan.jpg)' }}>
          <p className="feat-caption" lang={line.code}>
            {line.text.split(' ').map((w, k) => <span key={k} data-key={w.replace(/[.,]/g, '') === line.key}>{w} </span>)}
          </p>
        </div>
      </div>
      <div className="feat-chips" role="group" aria-label="Caption language">
        {LINES.map((l, k) => <button key={l.code} type="button" aria-pressed={k === i} onClick={() => setI(k)}>{l.name}</button>)}
      </div>
    </div>
  );
}

// ─── Shapes: the same frame in four aspect ratios ──────────────────────────

function ShapesDemo() {
  const shapes = [['9:16', 9 / 16], ['4:5', 4 / 5], ['1:1', 1], ['16:9', 16 / 9]] as const;
  return (
    <div className="feat-shapes">
      {shapes.map(([label, ratio]) => (
        <figure key={label} style={{ '--r': ratio } as React.CSSProperties}>
          <div className="feat-shape" style={{ aspectRatio: String(ratio), backgroundImage: 'url(/samples/studio.jpg)' }}>
            <span className="feat-caption feat-caption--small"><span data-key="true">THIS </span>CHANGES EVERYTHING</span>
          </div>
          <figcaption>{label}</figcaption>
        </figure>
      ))}
    </div>
  );
}

// ─── Templates: thumbnails pre-rendered by the app's template renderer ──────

const SHOWN = ['pod_title_captions', 'social_post_dark', 'creator_hormozi', 'pod_two_speaker_split', 'social_color', 'creator_yellow_box', 'pod_white_header', 'creator_cinematic'];

function TemplatesDemo() {
  return (
    <ul className="feat-templates">
      {SHOWN.map((id) => {
        const t = getPodcastTemplate(id);
        if (!t) return null;
        return (
          <li key={id}>
            <div className="feat-template-thumb"><img src={`/samples/demos/tpl-${id}.jpg`}  alt="" decoding="async" /></div>
            <span>{t.name}</span>
          </li>
        );
      })}
    </ul>
  );
}
