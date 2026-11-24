/**
 * Landing page. Quiet type on a cool studio grey; the one loud thing is the
 * hero demo, which shows the product's actual job — a long recording with
 * marked moments, and the vertical clip each one becomes.
 */

import { Suspense, lazy, useRef, useState } from 'react';
import { Upload, Loader2 } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { BrandLogo } from '@/components/brand/BrandLogo';
import { TemplateThumbnail } from '@/components/styles/TemplateGalleryCard';
import { PODCAST_TEMPLATES, getPodcastTemplate } from '@/data/premadeTemplates';
import './landing.css';

const LandingShowcase = lazy(() => import('./LandingShowcase').then((m) => ({ default: m.LandingShowcase })));

interface Props {
  onOpenWorkspace: () => void;
}

const STEPS = [
  { title: 'Add a recording', text: 'A podcast, interview, stream or lecture. MP4, MOV, MKV or WEBM. It stays on your computer.' },
  { title: 'Find the moments', text: 'Paste one prompt into any free AI chatbot and get back the best clips, titles and B-roll ideas. Or let OpenClip pick them on your device.' },
  { title: 'Polish each clip', text: 'Captions, silence and filler removal, B-roll, speaker framing and split screens, previewed exactly as they export.' },
  { title: 'Export', text: 'Vertical 1080×1920 MP4s rendered in your browser. No watermark, no queue, no monthly limit.' },
];

const SHOWN_TEMPLATES = [
  'pod_title_captions', 'social_post_dark', 'creator_hormozi', 'pod_two_speaker_split',
  'social_color', 'creator_yellow_box', 'pod_white_header', 'creator_cinematic',
];

const FEATURES = [
  { title: 'Captions people actually read', text: 'Word-by-word highlights, pop-in words, one word at a time, post cards. Every template is editable.' },
  { title: 'B-roll on the right word', text: 'The AI suggests what to show and when, and OpenClip finds matching stock footage on Pexels or Pixabay with your free key.' },
  { title: 'No dead air', text: 'Removes silences, “um”, “uh” and stutters, with natural or fast jump-cut pacing.' },
  { title: 'Two people, one frame', text: 'Detects two-person shots and screen shares frame by frame and splits them, switching exactly on the cut.' },
  { title: 'Edit by text', text: 'Delete words in the transcript to cut them from the clip. Trim on the timeline. Rewrite the hook.' },
  { title: 'Private by design', text: 'Transcription, editing and rendering run in your browser. Your footage is never uploaded.' },
];

const FAQ = [
  { q: 'Is it really free?', a: 'Yes. OpenClip is open source under the MIT license. There is no account, no watermark and no export limit. Stock B-roll uses your own free Pexels or Pixabay key.' },
  { q: 'Does my video get uploaded?', a: 'No. The video is stored in your browser and processed there. Audio only leaves your computer if you choose AssemblyAI transcription, using your own key.' },
  { q: 'Which browser should I use?', a: 'A recent Chrome or Edge on a laptop or desktop works best. Phones work for editing; long exports are faster on a computer.' },
  { q: 'How long does an export take?', a: 'About the length of the clip or less on a typical laptop. Exports run in the background while the tab stays open.' },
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

  const chooseVideo = () => inputRef.current?.click();

  return (
    <div className="landing">
      <header className="landing-nav">
        <a href="#top" className="landing-brand" aria-label="OpenClip home"><BrandLogo /></a>
        <nav aria-label="Page sections" className="landing-links">
          <a href="#how">How it works</a>
          <a href="#templates">Templates</a>
          <a href="#faq">Questions</a>
        </nav>
        <button type="button" className="landing-btn landing-btn--quiet" onClick={onOpenWorkspace}>Open workspace</button>
      </header>

      <main id="top">
        <section className="landing-hero">
          <div className="landing-hero-copy">
            <h1 className="landing-headline">Turn one podcast episode into a week of clips.</h1>
            <div className="landing-hero-side">
            <p className="landing-lede">
              OpenClip finds the moments worth posting, then frames, captions and exports them as vertical videos.
              Free, open source, and it runs in your browser.
            </p>
            <div className="landing-ctas">
              <button type="button" className="landing-btn landing-btn--primary" disabled={uploading} onClick={chooseVideo}>
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {uploading ? 'Importing…' : 'Choose a video'}
              </button>
              <button type="button" className="landing-btn landing-btn--quiet" onClick={onOpenWorkspace}>Go to my projects</button>
            </div>
            <p className="landing-fineprint">No account, no watermark, and your footage is never uploaded.</p>
            {error && <p role="alert" className="landing-error">{error}</p>}
            <input
              ref={inputRef}
              type="file"
              accept="video/*,.mkv"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleVideo(f); }}
            />
            </div>
          </div>

          <Suspense fallback={<div className="demo demo--loading" />}>
            <LandingShowcase />
          </Suspense>
        </section>

        <section id="how" className="landing-section">
          <h2 className="landing-h2">How it works</h2>
          <ol className="landing-steps">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span className="landing-step-num tabular" aria-hidden="true">{i + 1}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="templates" className="landing-section">
          <div className="landing-section-head">
            <h2 className="landing-h2">{PODCAST_TEMPLATES.length} templates, all editable</h2>
            <p>Captions, podcast layouts and social post frames. Pick one for every clip, or a different one per clip.</p>
          </div>
          <ul className="landing-templates">
            {SHOWN_TEMPLATES.map((id) => {
              const t = getPodcastTemplate(id);
              if (!t) return null;
              return (
                <li key={id}>
                  <div className="landing-template-thumb"><TemplateThumbnail template={t} /></div>
                  <span>{t.name}</span>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="features" className="landing-section">
          <h2 className="landing-h2">What’s included</h2>
          <dl className="landing-features">
            {FEATURES.map((f) => (
              <div key={f.title}>
                <dt>{f.title}</dt>
                <dd>{f.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="faq" className="landing-section landing-section--split">
          <h2 className="landing-h2">Questions</h2>
          <div>
            {FAQ.map((item) => (
              <details key={item.q} className="landing-faq">
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="landing-final">
          <p className="landing-final-line">Your next clip is already in your last recording.</p>
          <button type="button" className="landing-btn landing-btn--accent" onClick={chooseVideo} disabled={uploading}>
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
