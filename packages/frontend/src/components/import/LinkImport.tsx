import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Check, Copy, Link2, Loader2 } from 'lucide-react';
import { shortName } from '@/lib/shortName';

/** Highest quality offered: OpenClip edits up to 1080p (higher is VP9/AV1, slow to edit in a browser). */
const MAX_HEIGHT = 1080;
const FFMPEG_CMD = 'winget install Gyan.FFmpeg';

/** Sites that don't allow browsers to download their videos directly. */
const PLATFORM = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|twitter\.com|x\.com|twitch\.tv|vimeo\.com|facebook\.com|fb\.watch|kick\.com|rumble\.com|spotify\.com|zoom\.us|drive\.google\.com|dropbox\.com)$/i;

/** A yt-dlp command that saves an MP4 OpenClip can import (≤1080p, H.264 + AAC when available). */
export function ytDlpCommand(url: string): string {
  const safe = url.replace(/"/g, '');
  // Saves into your Downloads folder, so it's easy to find.
  return `yt-dlp -P "~/Downloads" -f "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b" --merge-output-format mp4 -o "%(title)s.%(ext)s" "${safe}"`;
}

/**
 * Import from a link. Direct video links (a .mp4 on a server that allows it)
 * download straight into the browser. Platform links (YouTube, TikTok, …)
 * can't be fetched by a web page without a paid server in between, so we hand
 * over a ready-made command for the free yt-dlp tool instead.
 */
export function LinkImport({ onFile, disabled, alwaysOpen = false, extra, leading, placeholder, idleAction, submitLabel = 'Import' }: { onFile: (file: File) => Promise<void> | void; disabled?: boolean;
  /** Home: the link field is always shown (no "Import from a link" button first). */
  alwaysOpen?: boolean;
  /** Shown after the Import button in the same row (Home's Upload button). */
  extra?: ReactNode;
  /** Shown before the field (an icon). */
  leading?: ReactNode;
  placeholder?: string;
  /** Replaces the Import button while the field is empty (Home: Upload video). */
  idleAction?: ReactNode;
  submitLabel?: string }) {
  const [openState, setOpen] = useState(false);
  const open = alwaysOpen || openState;
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [command, setCommand] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The link helper (started by run.bat): unknown until a platform link is tried.
  const [helper, setHelper] = useState<'ok' | 'missing' | 'no-ytdlp' | null>(null);
  const [hasFfmpeg, setHasFfmpeg] = useState(true);
  // After reading a link: what it is and the quality you picked.
  const [choice, setChoice] = useState<{ link: string; info: import('@/services/linkHelper').LinkInfo; height: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCommand(null);
    setChoice(null);
    let parsed: URL;
    try { parsed = new URL(url.trim()); } catch { setError('That doesn’t look like a link. Paste the full address, starting with https://'); return; }
    if (!/^https?:$/.test(parsed.protocol)) { setError('Only http and https links can be imported.'); return; }

    if (PLATFORM.test(parsed.hostname)) {
      await viaHelper(parsed.toString());
      return;
    }

    setStatus('Connecting…');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch(parsed.toString(), { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const type = res.headers.get('content-type') || '';
      if (type && !/^video\/|octet-stream/.test(type)) {
        setError('That link opens a web page, not a video file. Use a direct link to an MP4, or download it first.');
        return;
      }
      const name = decodeURIComponent(parsed.pathname.split('/').pop() || 'video.mp4') || 'video.mp4';
      await saveAndImport(res, /\.\w{2,4}$/.test(name) ? name : `${name}.mp4`, type.startsWith('video/') ? type : 'video/mp4', 'Downloading');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      console.warn('Link import failed:', err);
      setError('This site doesn’t let browsers download its videos. Download the file yourself, then drop it above.');
    } finally {
      abortRef.current = null;
      setStatus(null);
    }
  };

  /** Stream a response straight to browser storage (a multi-GB file never has to fit in memory), then import it. */
  const saveAndImport = async (res: Response, name: string, type: string, verb: string) => {
    const TEMP = 'link-import.tmp';
    const root = await navigator.storage.getDirectory();
    try {
      const total = Number(res.headers.get('content-length')) || 0;
      const handle = await root.getFileHandle(TEMP, { create: true });
      const writable = await handle.createWritable();
      const reader = res.body!.getReader();
      let got = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          await writable.write(value);
          got += value.byteLength;
          setStatus(total ? `${verb} ${Math.round((got / total) * 100)}%` : `${verb} ${(got / 1e6).toFixed(0)} MB`);
        }
        await writable.close();
      } catch (err) {
        await writable.abort().catch(() => {});
        throw err;
      }
      const stored = await handle.getFile();
      setStatus('Importing…');
      await onFile(new File([stored], name, { type }));
      setOpen(false);
      setUrl('');
    } finally {
      await root.removeEntry(TEMP).catch(() => {});
    }
  };

  /** YouTube, TikTok…: the link helper runs yt-dlp on this computer, then the video comes into the app. */
  const viaHelper = async (link: string) => {
    setStatus('Checking the link helper…');
    const { helperStatus, linkInfo } = await import('@/services/linkHelper');
    const st = await helperStatus();
    if (!st) { setStatus(null); setHelper('missing'); setCommand(ytDlpCommand(link)); return; }
    setHasFfmpeg(st.ffmpeg);
    if (!st.ytdlp) { setStatus(null); setHelper('no-ytdlp'); return; }
    setHelper('ok');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      setStatus('Reading the video…');
      const info = await linkInfo(link, ctrl.signal);
      const usable = info.heights.filter((h) => h <= MAX_HEIGHT);
      setChoice({ link, info, height: usable[0] ?? info.heights[info.heights.length - 1] ?? 720 });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setError((err as Error).message || 'Couldn’t read this link.');
    } finally {
      abortRef.current = null;
      setStatus(null);
    }
  };

  /** Download the chosen quality and bring it in. */
  const download = async (link: string, height: number) => {
    setError(null);
    const { startLinkDownload, linkJob, linkFileResponse, cancelLinkDownload } = await import('@/services/linkHelper');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let id = '';
    setStatus('Starting the download…');
    try {
      id = await startLinkDownload(link, height);
      const stop = () => { void cancelLinkDownload(id); };
      ctrl.signal.addEventListener('abort', stop);
      for (;;) {
        if (ctrl.signal.aborted) return;
        const j = await linkJob(id);
        if (j.status === 'error') { setError(`yt-dlp couldn’t get this video: ${j.error} If it worked before, sites change often: update yt-dlp with “winget upgrade yt-dlp” in a terminal.`); return; }
        if (j.status === 'cancelled') return;
        if (j.status === 'done') break;
        setStatus(j.status === 'merging' ? 'Putting video and sound together…' : `Getting the video ${Math.round(j.pct)}%`);
        await new Promise((r) => setTimeout(r, 700));
      }
      const res = await linkFileResponse(id, ctrl.signal);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const title = decodeURIComponent(res.headers.get('x-title') || '') || 'video';
      await saveAndImport(res, `${shortName(title, 80)}.mp4`, 'video/mp4', 'Bringing it in');
      setChoice(null);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      console.warn('Link helper import failed:', err);
      setError((err as Error).message || 'The download failed. Try again.');
    } finally {
      abortRef.current = null;
      setStatus(null);
    }
  };

  const copy = async () => {
    if (!command) return;
    try { await navigator.clipboard.writeText(command); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };

  if (!open) {
    return (
      <button type="button" className="import-source-help" onClick={() => setOpen(true)} disabled={disabled}>
        <Link2 aria-hidden="true" />
        <span>Import from a link</span>
      </button>
    );
  }

  return (
    <div className="import-link">
      <form onSubmit={(e) => void submit(e)} className="import-link-form">
        {leading}
        <label htmlFor="import-link-url" className="import-file-sr-only">Video link</label>
        <input
          id="import-link-url"
          type="url"
          inputMode="url"
          placeholder={placeholder ?? 'https://… (YouTube, TikTok or a direct .mp4 link)'}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={!!status}
          autoFocus={!alwaysOpen}
        />
        {idleAction && !url.trim() && !status ? idleAction : (
          <button type="submit" disabled={!url.trim() || !!status}>
            {status ? <Loader2 className="import-file-spinner" aria-hidden="true" /> : null}
            {status ? 'Importing' : submitLabel}
          </button>
        )}
        {(!alwaysOpen || status) && <button type="button" className="import-link-cancel" onClick={() => {
          if (abortRef.current) { abortRef.current.abort(); return; }
          setOpen(false); setCommand(null); setError(null); setHelper(null); setChoice(null);
        }}>{status ? 'Stop' : 'Cancel'}</button>}
        {extra}
      </form>
      {status && <p className="import-link-note" aria-live="polite">{status}</p>}
      {error && <p className="import-link-note import-link-error" role="alert">{error}</p>}
      {choice && !status && (
        <div className="import-link-command" data-testid="link-choice">
          <p className="import-link-note">
            <b>{choice.info.title || 'Video'}</b>
            {choice.info.uploader ? ` · ${choice.info.uploader}` : ''}
            {choice.info.duration ? ` · ${Math.floor(choice.info.duration / 60)}:${String(Math.round(choice.info.duration % 60)).padStart(2, '0')}` : ''}
          </p>
          <p className="import-link-note">Quality</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Quality">
            {choice.info.heights.filter((h) => h <= MAX_HEIGHT).map((h) => (
              <button key={h} type="button" role="radio" aria-checked={choice.height === h} onClick={() => setChoice({ ...choice, height: h })}
                className={'rounded-full px-3 py-1 text-xs font-medium ring-1 ' + (choice.height === h ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/15 hover:text-text')}>
                {h >= 2160 ? '4K' : `${h}p`}{h === 1080 ? ' (best)' : ''}
              </button>
            ))}
          </div>
          {choice.info.maxHeight > MAX_HEIGHT && <p className="import-link-note">This video goes up to {choice.info.maxHeight}p; OpenClip takes up to 1080p so editing stays smooth.</p>}
          {!choice.info.ffmpeg && (
            <p className="import-link-note">
              Only low quality is available because <b>ffmpeg</b> isn’t installed (yt-dlp needs it to join the video and sound of HD videos).
              Install it, then press Import again:
            </p>
          )}
          {!choice.info.ffmpeg && <CopyLine text={FFMPEG_CMD} />}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => void download(choice.link, choice.height)} className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-black">
              Download {choice.height}p
            </button>
            <button type="button" onClick={() => setChoice(null)} className="rounded-lg px-3 py-1.5 text-xs text-text-muted ring-1 ring-white/15 hover:text-text">Cancel</button>
          </div>
          <p className="import-link-note">Only download videos you have the rights to use.</p>
        </div>
      )}
      {helper === 'no-ytdlp' && (
        <div className="import-link-command">
          <p className="import-link-note"><b>One-time setup</b> (about 2 minutes, free). After this, pasting a link is all you do.</p>
          <ol className="import-link-steps">
            <li>Open a terminal: press the <b>Windows key</b>, type <b>Terminal</b> and press Enter. (Mac: press ⌘ Space, type Terminal.)</li>
            <li>Copy {hasFfmpeg ? 'this line' : 'each line'}, paste it in the terminal (right-click or Ctrl+V) and press <b>Enter</b>. Wait until it says it’s done.
              <CopyLine text="winget install yt-dlp" />
              {!hasFfmpeg && <CopyLine text={FFMPEG_CMD} />}
              {!hasFfmpeg && <span className="import-link-hint">yt-dlp gets the video; ffmpeg joins HD video and sound (without it you only get low quality).</span>}
              <span className="import-link-hint">Mac: <code>brew install yt-dlp ffmpeg</code></span>
            </li>
            <li>Come back here and press <b>Import</b> again. No restart needed.</li>
          </ol>
          <p className="import-link-note">Only download videos you have the rights to use.</p>
        </div>
      )}
      {command && (
        <div className="import-link-command">
          <p className="import-link-note">
            {helper === 'missing'
              ? <>The link helper isn’t running, so this browser can’t fetch the video by itself. Start OpenClip with <b>run.bat</b> to import links in one step, or download it yourself:</>
              : <>Browsers can’t download from this site directly. Download it yourself with the free yt-dlp tool:</>}
          </p>
          <ol className="import-link-steps">
            <li>Open a terminal: press the <b>Windows key</b>, type <b>Terminal</b> and press Enter. (Mac: ⌘ Space, Terminal.)</li>
            <li>No yt-dlp yet? Paste <code>winget install yt-dlp</code> and press Enter first (once, ever).</li>
            <li>Copy this line, paste it in the terminal and press <b>Enter</b>:
              <div className="import-link-code">
                <code>{command}</code>
                <button type="button" onClick={() => void copy()} aria-label="Copy command">
                  {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </li>
            <li>The video is saved in your <b>Downloads</b> folder. Drag it into the box above.</li>
          </ol>
          <p className="import-link-note">Only download videos you have the rights to use.</p>
        </div>
      )}
    </div>
  );
}

/** A command with a copy button. */
function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="import-link-code">
      <code>{text}</code>
      <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {})} aria-label="Copy command">
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}
