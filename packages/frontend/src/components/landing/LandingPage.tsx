/**
 * Landing page. The hero headline is set like a burned-in caption and lights
 * up word by word — the product's own karaoke look is the one moment of
 * motion on the page. Everything else stays quiet.
 */

import { Suspense, lazy, useRef, useState } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { BrandLogo } from '@/components/brand/BrandLogo';
import './landing.css';

const LandingShowcase = lazy(() => import('./LandingShowcase').then((m) => ({ default: m.LandingShowcase })));

interface Props {
  onOpenWorkspace: () => void;
}

const HEADLINE = ['Long', 'video', 'in.', 'Short', 'clips', 'out.'];

const STEPS = [
  { title: 'Import a video', text: 'Podcast, interview, stream or lecture. MP4, MOV, MKV or WEBM — it stays on your computer.' },
  { title: 'Find the moments', text: 'Paste one prompt into any free AI chatbot and get the best clips, titles and B-roll ideas back. Or find them instantly on-device.' },
  { title: 'Polish each clip', text: 'Animated captions, silence and filler removal, B-roll, speaker framing and split layouts — previewed exactly as they export.' },
  { title: 'Export', text: 'Vertical 1080×1920 MP4s, rendered by your browser. No watermark, no queue, no limit.' },
];

const FEATURES = [
  { title: 'Captions people read', text: 'Twenty-plus caption and layout templates — karaoke, word pop, highlight box, one word at a time, tweet card, and more. Edit any of them.' },
  { title: 'B-roll on the right word', text: 'The AI suggests what to show and when. OpenClip pulls matching stock footage from free Pexels or Pixabay, or uses your own.' },
  { title: 'No dead air', text: 'Cuts silences, “um”, “uh” and stutters, with natural or fast jump-cut pacing. Hear the result before you export.' },
  { title: 'Two people, one frame', text: 'Detects two-person shots and screen shares frame by frame and splits them automatically, switching exactly on the cut.' },
  { title: 'Edit by text', text: 'Cut words straight from the transcript. Trim on a timeline. Rewrite the hook.' },
  { title: 'Private by design', text: 'Transcription, editing and rendering all run in your browser. Your footage is never uploaded.' },
];

const FAQ = [
  { q: 'Is it really free?', a: 'Yes. OpenClip is open source (MIT). There is no account, no watermark and no export limit. Optional stock footage uses your own free Pexels or Pixabay key.' },
  { q: 'Does my video get uploaded?', a: 'No. The video is stored in your browser and processed there. Only if you choose AssemblyAI transcription is audio sent to them, using your own key.' },
  { q: 'Which browser should I use?', a: 'A recent Chrome or Edge on a laptop or desktop works best. Phones work for editing; long exports are faster on a computer.' },
  { q: 'How long does an export take?', a: 'Roughly the length of the clip, or less, on a typical laptop. Exports run in the background — keep the tab open.' },
];

export function LandingPage({ onOpenWorkspace }: Props) {
  const createProject = useProjectStore((s) => s.createProject);
  const setFile = useProjectStore((s) => s.setFile);
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleVideo = async (file: File) => {
    if (!file.type.startsWith('video/') && !/\.(mp4|mkv|mov|avi|webm|m4v)$/i.test(file.name)) {
      setError('That file isn’t a video. Choose an MP4, MOV, MKV, AVI or WEBM file.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      await createProject(file.name.replace(/\.[^/.]+$/, '').slice(0, 40) || 'My video');
      await setFile('video', file);
      onOpenWorkspace();
    } catch (err) {
      console.error('Video import failed:', err);
      setError('The video couldn’t be saved in your browser. Free up disk space and try again.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="landing">
      <header className="landing-nav">
        <a href="#top" className="landing-brand" aria-label="OpenClip home"><BrandLogo /></a>
        <nav aria-label="Page sections" className="landing-links">
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#faq">FAQ</a>
        </nav>
        <button type="button" className="landing-btn landing-btn--ghost" onClick={onOpenWorkspace}>Open workspace</button>
      </header>

      <main id="top">
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <h1 className="landing-headline" aria-label={HEADLINE.join(' ')}>
              {HEADLINE.map((word, i) => (
                <span key={i} className="landing-word" style={{ '--i': i } as React.CSSProperties} aria-hidden="true">{word}</span>
              ))}
            </h1>
            <p className="landing-lede">
              OpenClip turns podcasts and interviews into captioned vertical clips — with B-roll, silence removal and
              speaker framing. Free, open source, and it runs entirely in your browser.
            </p>
            <div className="landing-ctas">
              <button type="button" className="landing-btn landing-btn--primary" disabled={uploading} onClick={() => inputRef.current?.click()}>
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {uploading ? 'Importing…' : 'Choose a video'}
              </button>
              <button type="button" className="landing-btn landing-btn--ghost" onClick={onOpenWorkspace}>Go to my projects</button>
            </div>
            <p className="landing-fineprint">No account. No watermark. Nothing uploaded.</p>
            {error && <p role="alert" className="landing-error">{error}</p>}
            <input
              ref={inputRef}
              type="file"
              accept="video/*,.mkv"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleVideo(f); }}
            />
          </div>

          <Suspense fallback={<div className="showcase showcase--loading" />}>
            <LandingShowcase />
          </Suspense>
        </section>

        <section id="how" className="landing-section">
          <h2 className="landing-h2">From one recording to a week of clips</h2>
          <ol className="landing-steps">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span className="landing-step-num" aria-hidden="true">{i + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="features" className="landing-section">
          <h2 className="landing-h2">Everything a clipping tool should do</h2>
          <dl className="landing-features">
            {FEATURES.map((f) => (
              <div key={f.title}>
                <dt>{f.title}</dt>
                <dd>{f.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="faq" className="landing-section landing-section--narrow">
          <h2 className="landing-h2">Questions</h2>
          {FAQ.map((item) => (
            <details key={item.q} className="landing-faq">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </section>

        <section className="landing-final">
          <p className="landing-final-line">Your next clip is already in your last recording.</p>
          <button type="button" className="landing-btn landing-btn--primary" onClick={() => inputRef.current?.click()} disabled={uploading}>
            <Upload className="h-4 w-4" /> Choose a video
          </button>
        </section>
      </main>

      <footer className="landing-footer">
        <BrandLogo />
        <p>Free and open source under the MIT license.</p>
        <a href="https://github.com/mkashif1000/OpenClip" target="_blank" rel="noopener noreferrer">Source on GitHub</a>
      </footer>
    </div>
  );
}
