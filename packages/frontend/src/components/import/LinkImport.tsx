import { useRef, useState, type FormEvent } from 'react';
import { Check, Copy, Link2, Loader2 } from 'lucide-react';

/** Sites that don't allow browsers to download their videos directly. */
const PLATFORM = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|twitter\.com|x\.com|twitch\.tv|vimeo\.com|facebook\.com|fb\.watch|kick\.com|rumble\.com|spotify\.com|zoom\.us|drive\.google\.com|dropbox\.com)$/i;

/** A yt-dlp command that saves an MP4 OpenClip can import (≤1080p, H.264 + AAC when available). */
export function ytDlpCommand(url: string): string {
  const safe = url.replace(/"/g, '');
  return `yt-dlp -f "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b" --merge-output-format mp4 -o "%(title)s.%(ext)s" "${safe}"`;
}

/**
 * Import from a link. Direct video links (a .mp4 on a server that allows it)
 * download straight into the browser. Platform links (YouTube, TikTok, …)
 * can't be fetched by a web page without a paid server in between, so we hand
 * over a ready-made command for the free yt-dlp tool instead.
 */
export function LinkImport({ onFile, disabled }: { onFile: (file: File) => Promise<void> | void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [command, setCommand] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCommand(null);
    let parsed: URL;
    try { parsed = new URL(url.trim()); } catch { setError('That doesn’t look like a link. Paste the full address, starting with https://'); return; }
    if (!/^https?:$/.test(parsed.protocol)) { setError('Only http and https links can be imported.'); return; }

    if (PLATFORM.test(parsed.hostname)) {
      setCommand(ytDlpCommand(parsed.toString()));
      return;
    }

    setStatus('Connecting…');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const TEMP = 'link-import.tmp';
    let root: FileSystemDirectoryHandle | null = null;
    try {
      const res = await fetch(parsed.toString(), { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const type = res.headers.get('content-type') || '';
      if (type && !/^video\/|octet-stream/.test(type)) {
        setError('That link opens a web page, not a video file. Use a direct link to an MP4, or download it first.');
        return;
      }
      const total = Number(res.headers.get('content-length')) || 0;
      // Stream straight to browser storage so a multi-GB recording never
      // has to fit in memory.
      root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(TEMP, { create: true });
      const writable = await handle.createWritable();
      const reader = res.body.getReader();
      let got = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          await writable.write(value);
          got += value.byteLength;
          setStatus(total ? `Downloading ${Math.round((got / total) * 100)}%` : `Downloading ${(got / 1e6).toFixed(0)} MB`);
        }
        await writable.close();
      } catch (err) {
        await writable.abort().catch(() => {});
        throw err;
      }
      const stored = await handle.getFile();
      const name = decodeURIComponent(parsed.pathname.split('/').pop() || 'video.mp4') || 'video.mp4';
      const file = new File([stored], /\.\w{2,4}$/.test(name) ? name : `${name}.mp4`, { type: type.startsWith('video/') ? type : 'video/mp4' });
      setStatus('Importing…');
      await onFile(file);
      setOpen(false);
      setUrl('');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      console.warn('Link import failed:', err);
      setError('This site doesn’t let browsers download its videos. Download the file yourself, then drop it above.');
    } finally {
      abortRef.current = null;
      setStatus(null);
      if (root) await root.removeEntry(TEMP).catch(() => {});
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
        <label htmlFor="import-link-url" className="import-file-sr-only">Video link</label>
        <input
          id="import-link-url"
          type="url"
          inputMode="url"
          placeholder="https://… (YouTube, TikTok or a direct .mp4 link)"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          disabled={!!status}
          autoFocus
        />
        <button type="submit" disabled={!url.trim() || !!status}>
          {status ? <Loader2 className="import-file-spinner" aria-hidden="true" /> : null}
          {status ? 'Importing' : 'Import'}
        </button>
        <button type="button" className="import-link-cancel" onClick={() => {
          if (abortRef.current) { abortRef.current.abort(); return; }
          setOpen(false); setCommand(null); setError(null);
        }}>{status ? 'Stop' : 'Cancel'}</button>
      </form>
      {status && <p className="import-link-note" aria-live="polite">{status}</p>}
      {error && <p className="import-link-note import-link-error" role="alert">{error}</p>}
      {command && (
        <div className="import-link-command">
          <p className="import-link-note">
            Browsers can’t download from this site directly. Run this once in a terminal with the free
            {' '}<a href="https://github.com/yt-dlp/yt-dlp#installation" target="_blank" rel="noopener noreferrer">yt-dlp</a>{' '}
            tool, then drop the saved MP4 above. Only download videos you have the rights to use.
          </p>
          <div className="import-link-code">
            <code>{command}</code>
            <button type="button" onClick={() => void copy()} aria-label="Copy command">
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
