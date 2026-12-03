/**
 * Landing page. A hero with a drop bar, then a tabbed showcase where every
 * feature gets its own working demo (real renderer, real sample footage),
 * then the rest of the toolkit, why it's free, and how it works.
 */

import { Suspense, lazy, useEffect, useRef, useState, type DragEvent } from 'react';
import { Upload, Loader2, Moon, Sun, Clapperboard, FileCode2, Share2, Palette, Type, Gauge, Film } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { BrandLogo } from '@/components/brand/BrandLogo';
import './landing.css';
import { shortName } from '@/lib/shortName';

const LandingFeatures = lazy(() => import('./LandingFeatures').then((m) => ({ default: m.LandingFeatures })));

interface Props {
  onOpenWorkspace: () => void;
}

const STEPS = [
  { title: 'Add a recording', text: 'Any long video with talking in it: a podcast, stream, lecture, vlog or webinar. MP4, MOV, MKV or WEBM, and it stays on your computer.' },
  { title: 'Get the transcript', text: 'Made on your computer by a free speech model, or upload an .srt file you already have.' },
  { title: 'Find the moments', text: 'Paste one prompt into any free AI chatbot and paste its reply back. You get clips, titles and scores.' },
  { title: 'Polish and export', text: 'Pick a template, fix anything by editing the text, and export MP4s with no watermark.' },
];

const TOOLKIT = [
  { icon: Type, title: 'Edit by text', text: 'Delete a word in the transcript and it’s cut from the clip. Trim on the timeline.' },
  { icon: Gauge, title: 'Viral score', text: 'Every AI pick comes with a score and the reasons: hook, flow, value and trend.' },
  { icon: Film, title: 'B-roll on the right word', text: 'The AI suggests what to show and when; footage comes from Pexels or Pixabay with your free key.' },
  { icon: Palette, title: 'Brand kit', text: 'Save your templates, logo and style as one file and share it so your team’s clips match.' },
  { icon: FileCode2, title: 'Premiere and Resolve', text: 'Send clips to your editor as an XML timeline with captions, cut from the original video.' },
  { icon: Share2, title: 'Share to your apps', text: 'On a phone, send a finished clip straight to TikTok, Instagram or YouTube from the share sheet.' },
];

const MODELS = [
  { name: 'Speech to text', size: '80 MB', use: 'Writes the transcript and captions' },
  { name: 'Face detection', size: '3 MB', use: 'Keeps the speaker in frame' },
  { name: 'Translation', size: '113 MB per language', use: 'Translates captions' },
];

const FAQ = [
  { q: 'Is it really free?', a: 'Yes. OpenClip is open source under the MIT license. There is no account, no watermark and no export limit. It can be free because your computer does the work, not a paid server.' },
  { q: 'Does my video get uploaded?', a: 'No. The video is stored in your browser and processed there. Audio only leaves your computer if you choose AssemblyAI transcription with your own key, and text only if you paste the prompt into a chatbot.' },
  { q: 'What gets downloaded?', a: 'The app itself, and the AI models you choose. Each model is downloaded only after you click Download, and you can delete it any time in Settings → AI models.' },
  { q: 'Can I import from YouTube?', a: 'Browsers can’t download from YouTube directly. Paste the link and OpenClip gives you a ready-made command for the free yt-dlp tool; direct links to video files import straight away.' },
  { q: 'Which browser should I use?', a: 'A recent Chrome or Edge on a laptop or desktop works best. Phones work for editing; long exports are faster on a computer.' },
];

type Theme = 'light' | 'dark';
const THEME_KEY = 'openclip_landing_theme';

/** Saved choice first, otherwise the system setting. */
function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage blocked */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function useLandingTheme() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  // Match the browser chrome (mobile address bar) to the page.
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const previous = meta?.getAttribute('content');
    meta?.setAttribute('content', theme === 'dark' ? '#16181d' : '#eceef1');
    return () => { if (meta && previous) meta.setAttribute('content', previous); };
  }, [theme]);
  const toggle = () => setTheme((t) => {
    const next = t === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage blocked */ }
    return next;
  });
  return [theme, toggle] as const;
}

export function LandingPage({ onOpenWorkspace }: Props) {
  const [theme, toggleTheme] = useLandingTheme();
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
      await createProject(shortName(file.name.replace(/\.[^/.]+$/, ''), 60) || 'My video');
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
  const [dragging, setDragging] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleVideo(f);
  };

  return (
    <div className="landing" data-theme={theme}>
      <header className="landing-nav">
        <a href="#top" className="landing-brand" aria-label="OpenClip home"><BrandLogo /></a>
        <nav aria-label="Page sections" className="landing-links">
          <a href="#features">Features</a>
          <a href="#free">Why it’s free</a>
          <a href="#faq">Questions</a>
        </nav>
        <button
          type="button"
          className="landing-theme"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        >
          {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </button>
        <button type="button" className="landing-btn landing-btn--quiet" onClick={onOpenWorkspace}>Open workspace</button>
      </header>

      <main id="top">
        <section className="landing-hero landing-hero--center">
          <h1 className="landing-headline">Turn one long video into a week of clips.</h1>
          <p className="landing-lede">
            Podcasts, interviews, streams, lectures, vlogs, webinars: OpenClip finds the moments worth posting,
            then frames, captions and exports them for every feed. Free, open source, and it runs on your computer.
          </p>

          <div
            className="landing-drop"
            data-dragging={dragging}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <span className="landing-drop-icon" aria-hidden="true"><Clapperboard /></span>
            <span className="landing-drop-text">
              <strong>{dragging ? 'Drop to start' : 'Drop a long video here'}</strong>
              <span>MP4, MOV, MKV or WEBM. It never leaves your computer.</span>
            </span>
            <button type="button" className="landing-btn landing-btn--primary" disabled={uploading} onClick={chooseVideo}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {uploading ? 'Importing…' : 'Choose a video'}
            </button>
          </div>
          <p className="landing-fineprint">
            No account, no watermark, no limits. <button type="button" className="landing-link" onClick={onOpenWorkspace}>Go to my projects</button>
          </p>
          {error && <p role="alert" className="landing-error">{error}</p>}
          <input
            ref={inputRef}
            type="file"
            accept="video/*,.mkv"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleVideo(f); }}
          />
        </section>

        <section id="features" className="landing-showcase" aria-label="Features">
          <Suspense fallback={<div className="feat feat--loading" />}>
            <LandingFeatures />
          </Suspense>
        </section>

        <section className="landing-section">
          <div className="landing-section-head">
            <h2 className="landing-h2">Everything else a clipper needs</h2>
            <p>The rest of the toolkit, in the same free app.</p>
          </div>
          <ul className="landing-toolkit">
            {TOOLKIT.map((t) => (
              <li key={t.title}>
                <span className="landing-toolkit-icon" aria-hidden="true"><t.icon /></span>
                <h3>{t.title}</h3>
                <p>{t.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="free" className="landing-section landing-free">
          <div>
            <h2 className="landing-h2">Free, because your computer does the work</h2>
            <p className="landing-free-lede">
              Clipping tools charge because their servers process your video. OpenClip runs the same kind of work in your
              browser: transcription, face tracking, translation, editing and rendering. Your footage never leaves your computer.
            </p>
            <p className="landing-free-lede">
              The AI models are small and download only when you click Download. You can see and delete them any time.
            </p>
          </div>
          <table className="landing-models">
            <caption>AI models on your computer</caption>
            <thead><tr><th scope="col">Model</th><th scope="col">Used for</th><th scope="col">Size</th></tr></thead>
            <tbody>
              {MODELS.map((m) => (
                <tr key={m.name}><th scope="row">{m.name}</th><td>{m.use}</td><td className="tabular">{m.size}</td></tr>
              ))}
            </tbody>
          </table>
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
