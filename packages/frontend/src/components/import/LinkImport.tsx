import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Download, FolderOpen, Link2, Loader2, Play, Square, X } from 'lucide-react';
import { shortName } from '@/lib/shortName';
import { HELPER_DOWNLOAD_URL, HELPER_PAGE_URL } from '@/services/linkHelper';

/** Highest quality offered: OpenClip edits up to 1080p (higher is VP9/AV1, slow to edit in a browser). */
const MAX_HEIGHT = 1080;

/** Sites that don't allow browsers to download their videos directly. */
const PLATFORM = /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|instagram\.com|twitter\.com|x\.com|twitch\.tv|vimeo\.com|facebook\.com|fb\.watch|kick\.com|rumble\.com|spotify\.com|zoom\.us|drive\.google\.com|dropbox\.com)$/i;

/** 75 -> 1:15, 11603 -> 3:13:23 */
const clock = (sec: number) => {
  const t = Math.round(sec), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};

/**
 * Import from a link. Direct video links (a .mp4 on a server that allows it)
 * download straight into the browser. Platform links (YouTube, TikTok, …)
 * can't be fetched by a web page, so they go through OpenClip Helper, a free
 * app on this computer; without it a pop-up offers to install or start it.
 */
export function LinkImport({ onFile, disabled, alwaysOpen = false, extra, leading, placeholder, idleAction, submitLabel = 'Import', progressTarget }: { onFile: (file: File) => Promise<void> | void; disabled?: boolean;
  /** Home: the link field is always shown (no "Import from a link" button first). */
  alwaysOpen?: boolean;
  /** Shown after the Import button in the same row (Home's Upload button). */
  extra?: ReactNode;
  /** Shown before the field (an icon). */
  leading?: ReactNode;
  placeholder?: string;
  /** Replaces the Import button while the field is empty (Home: Upload video). */
  idleAction?: ReactNode;
  submitLabel?: string;
  /** Id of an element to show the download box in (Home puts it below the link bar). */
  progressTarget?: string }) {
  const [openState, setOpen] = useState(false);
  const open = alwaysOpen || openState;
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The link helper (started by run.bat): unknown until a platform link is tried.
  const [helper, setHelper] = useState<'ok' | 'missing' | null>(null);
  // After reading a link: what it is and the quality you picked.
  const [choice, setChoice] = useState<{ link: string; info: import('@/services/linkHelper').LinkInfo; height: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** OpenClip Helper 2+: keep a copy, subtitles (.srt) and the folder they go in. */
  const [opts, setOpts] = useState({ v2: false, pause: false, section: false, transcript: false, part: false, from: '', to: '', exact: false, useSubs: false, save: false, subs: false, lang: '', autoSubs: true, folder: '', canPick: false });
  /** What was saved in the folder by the last download (shown with "Show in folder"). */
  const [saved, setSaved] = useState<{ id: string; text: string } | null>(null);
  const [waking, setWaking] = useState(false);
  const [wakeError, setWakeError] = useState('');
  /** The download in progress: a bar with Pause (helper 4+) and Stop. pct null = a step without a percentage. */
  const [progress, setProgress] = useState<{ id: string; title: string; thumb: string; step: string; pct: number | null; detail: string; paused: boolean; canPause: boolean } | null>(null);
  const [pausing, setPausing] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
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
  const saveAndImport = async (res: Response, name: string, type: string, verb: string, onPct?: (pct: number | null, mb: number, total: number) => void) => {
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
          onPct?.(total ? (got / total) * 100 : null, got / 1e6, total / 1e6);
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
    if (!st) { setStatus(null); setHelper('missing'); return; }
    if (!st.ytdlp) { setStatus(null); setError('OpenClip Helper is still setting up (it gets yt-dlp and ffmpeg once). Open it from the tray to see how far it is, then press Import again.'); return; }
    const v2 = (st.version ?? 1) >= 2 && !!st.features?.includes('save');
    setHelper('ok');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      setStatus('Reading the video…');
      const info = await linkInfo(link, ctrl.signal);
      const subs = info.subs ?? [];
      const pref = subs.find((x) => x.code === st.subLang) ?? subs.find((x) => st.subLang && x.code.startsWith(st.subLang)) ?? subs[0];
      setOpts({ v2, pause: (st.version ?? 1) >= 4 && !!st.features?.includes('pause'), section: !!st.features?.includes('section') && !!info.ffmpeg, transcript: !!st.features?.includes('transcript'), part: false, from: '', to: '', exact: false, useSubs: false, save: !!st.keepCopy, subs: v2 && !!st.subtitles && !!pref, lang: pref?.code ?? '', autoSubs: st.autoSubs !== false, folder: st.folder ?? '', canPick: !!st.canPickFolder });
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
  const download = async (link: string, height: number, subsList: import('@/services/linkHelper').SubLang[] = []) => {
    setError(null);
    setSaved(null);
    const { startLinkDownload, linkJob, linkFileResponse, cancelLinkDownload } = await import('@/services/linkHelper');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let id = '';
    setStatus('Starting the download…');
    try {
      const sub = subsList.find((x) => x.code === opts.lang);
      const useSubs = opts.transcript && opts.useSubs && !!sub;
      const section = opts.section && opts.part ? readPart(opts, choice?.info.duration ?? 0) : null;
      if (section && 'error' in section) { setError(section.error); setStatus(null); return; }
      id = await startLinkDownload(link, height, opts.v2 ? {
        save: opts.save,
        subs: (opts.subs || useSubs) && sub ? { lang: sub.code, auto: opts.autoSubs || sub.auto, save: opts.subs } : null,
        section: section as import('@/services/linkHelper').LinkSection | null,
      } : {});
      const stop = () => { void cancelLinkDownload(id); };
      ctrl.signal.addEventListener('abort', stop);
      const base = { id, title: choice?.info.title || 'Video', thumb: choice?.info.thumb || '', canPause: opts.pause };
      setProgress({ ...base, step: 'Starting the download', pct: 0, detail: '', paused: false });
      let last: import('@/services/linkHelper').LinkJob | null = null;
      for (;;) {
        if (ctrl.signal.aborted) return;
        const j = await linkJob(id);
        last = j;
        if (j.status === 'error') { setError(`yt-dlp couldn’t get this video: ${j.error} If it worked before, the site may have changed: update yt-dlp (OpenClip Helper → Settings → Update yt-dlp, or “winget upgrade yt-dlp” in a terminal).`); return; }
        if (j.status === 'cancelled') return;
        if (j.status === 'done') break;
        const step = j.status === 'paused' ? 'Stopped'
          : j.status === 'merging' ? 'Putting video and sound together'
          : j.status === 'subtitles' ? 'Getting the subtitles'
          : j.status === 'saving' ? 'Saving in your folder'
          : 'Downloading';
        const pct = j.status === 'downloading' || j.status === 'paused' ? j.pct : null;
        const detail = j.status === 'downloading' || j.status === 'paused' ? JSON.stringify({ size: j.size ?? '', speed: j.status === 'downloading' ? j.speed ?? '' : '', eta: j.status === 'downloading' ? j.eta ?? '' : '' }) : '';
        setStatus(`${step}${pct != null ? ` ${Math.round(pct)}%` : ''}`);
        setProgress({ ...base, step, pct, detail, paused: j.status === 'paused' });
        await new Promise((r) => setTimeout(r, 700));
      }
      const savedBits = [last?.savedTo ? 'the video' : '', last?.savedSubs?.length ? `${last.savedSubs.length === 1 ? 'the subtitles' : `${last.savedSubs.length} subtitle files`} (.srt)` : ''].filter(Boolean);
      const savedNote = [savedBits.length ? `Saved ${savedBits.join(' and ')} in ${opts.folder || 'your folder'}.` : '', last?.warning ?? ''].filter(Boolean).join(' ');
      if (savedNote) setSaved({ id, text: savedNote });
      const res = await linkFileResponse(id, ctrl.signal);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const title = decodeURIComponent(res.headers.get('x-title') || '') || 'video';
      setProgress((p) => p && { ...p, step: 'Bringing it into OpenClip', pct: 0, detail: '', paused: false, canPause: false });
      await saveAndImport(res, `${shortName(title, 80)}.mp4`, 'video/mp4', 'Bringing it in', (pct, mb, total) => {
        setProgress((p) => p && { ...p, pct, detail: JSON.stringify({ size: total ? `${mb.toFixed(0)} of ${total.toFixed(0)} MB` : `${mb.toFixed(0)} MB` }) });
      });
      // The video's own subtitles become the transcript (no transcription needed).
      if (opts.transcript && opts.useSubs) {
        const { linkSubs } = await import('@/services/linkHelper');
        const subs = await linkSubs(id);
        const { useProjectStore } = await import('@/stores/projectStore');
        const pid = useProjectStore.getState().currentProjectId;
        if (subs?.cues.length && pid) {
          const { attachSubtitleTranscript } = await import('@/services/transcribeProject');
          const updates = await attachSubtitleTranscript(pid, subs.cues, subs);
          await useProjectStore.getState().updateCurrentProject(updates);
        } else {
          setSaved({ id, text: 'This video had no subtitles to use, so make the transcript as usual.' });
        }
      }
      setChoice(null);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      console.warn('Link helper import failed:', err);
      setError((err as Error).message || 'The download failed. Try again.');
    } finally {
      abortRef.current = null;
      setStatus(null);
      setProgress(null);
      setPausing(false);
    }
  };

  const togglePause = async () => {
    if (!progress) return;
    setPausing(true);
    try {
      const { pauseLinkDownload } = await import('@/services/linkHelper');
      await pauseLinkDownload(progress.id, progress.paused);
      setProgress((p) => p && { ...p, paused: !p.paused, step: p.paused ? 'Downloading' : 'Stopped', detail: '' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPausing(false);
    }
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
            {status && !progress?.paused ? <Loader2 className="import-file-spinner" aria-hidden="true" /> : null}
            {progress?.paused ? 'Stopped' : status ? 'Importing' : submitLabel}
          </button>
        )}
        {(!alwaysOpen || (status && !progress)) && <button type="button" className="import-link-cancel" onClick={() => {
          if (abortRef.current) { abortRef.current.abort(); return; }
          setOpen(false); setError(null); setHelper(null); setChoice(null);
        }}>{status ? 'Stop' : 'Cancel'}</button>}
        {extra}
      </form>
      {status && !progress && <p className="import-link-note" aria-live="polite">{status}</p>}
      {progress && <DownloadBox progress={progress} busy={pausing} target={progressTarget} onStop={() => void togglePause()} onCancel={() => abortRef.current?.abort()} />}
      {error && <p className="import-link-note import-link-error" role="alert">{error}</p>}
      {saved && !status && (
        <p className="import-link-note flex flex-wrap items-center gap-x-2" role="status">
          <span>{saved.text}</span>
          <button type="button" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-text"
            onClick={() => void import('@/services/linkHelper').then(({ revealHelperDownload }) => revealHelperDownload(saved.id))}>
            <FolderOpen className="h-3.5 w-3.5" aria-hidden /> Show in folder
          </button>
        </p>
      )}
      {helper === 'missing' && (
        <HelperPrompt waking={waking} error={wakeError} onClose={() => { setHelper(null); setWakeError(''); }} onStart={() => {
          const link = url.trim();
          setWaking(true);
          setWakeError('');
          void import('@/services/linkHelper').then(async (m) => {
            const st = await m.wakeHelper();
            setWaking(false);
            if (st) { setHelper(null); void viaHelper(link); return; }
            // Shown in this box (an error under it would be hidden behind it).
            setWakeError(m.helperRefused
              ? 'OpenClip Helper is running but is an older version that doesn’t work with this site yet. Open it from its icon in the tray by the clock, go to Settings, press Check for updates, then Restart to update. Then press “It’s installed: start it”.'
              : 'OpenClip Helper didn’t answer. If it isn’t installed, press Download. If it is, open it from the Start menu, then press “It’s installed: start it”.');
          });
        }} />
      )}
      {choice && !status && (
        <div className="import-link-command mt-3 space-y-4 border-t border-white/[0.07] pt-4 text-left" data-testid="link-choice">
          {/* The video */}
          <div className="flex items-start gap-3">
            {choice.info.thumb && (
              <img src={choice.info.thumb} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} className="aspect-video w-24 shrink-0 rounded-md bg-black/40 object-cover sm:w-28" />
            )}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-semibold leading-snug text-text">{choice.info.title || 'Video'}</p>
              <p className="mt-1 truncate text-xs text-text-dim">{[choice.info.uploader, choice.info.duration ? clock(choice.info.duration) : ''].filter(Boolean).join(' · ')}</p>
            </div>
          </div>

          {/* Quality */}
          <div>
            <p className="mb-2 text-xs font-medium text-text-muted">Quality</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Quality">
              {choice.info.heights.filter((h) => h <= MAX_HEIGHT).map((h) => (
                <button key={h} type="button" role="radio" aria-checked={choice.height === h} onClick={() => setChoice({ ...choice, height: h })}
                  className={'h-8 rounded-full px-3.5 text-[13px] font-medium ring-1 transition-colors ' + (choice.height === h ? 'bg-accent text-[#1a1408] ring-accent' : 'text-text-muted ring-white/15 hover:text-text hover:ring-white/30')}>
                  {h >= 2160 ? '4K' : `${h}p`}
                </button>
              ))}
            </div>
            {choice.info.maxHeight > MAX_HEIGHT && <p className="mt-2 text-xs text-text-dim">The video goes up to {choice.info.maxHeight >= 2160 ? '4K' : `${choice.info.maxHeight}p`}; OpenClip takes 1080p at most so editing stays smooth.</p>}
            {!choice.info.ffmpeg && (
              <p className="mt-2 text-xs text-text-dim">Only low quality is available because ffmpeg is missing. In OpenClip Helper, open Settings and press <b className="text-text-muted">Reinstall</b>, then press Import again.</p>
            )}
          </div>

          {/* Copies on this computer */}
          {opts.v2 && (
            <div>
              <p className="mb-1 text-xs font-medium text-text-muted">On this computer</p>
              <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px] text-text">
                <input type="checkbox" checked={opts.save} onChange={(e) => setOpts({ ...opts, save: e.target.checked })} className="h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
                Also save the video
              </label>
              {(choice.info.subs?.length ?? 0) > 0 ? (
                <div className="flex min-h-9 flex-wrap items-center gap-x-2.5 gap-y-1">
                  <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-text">
                    <input type="checkbox" checked={opts.subs} onChange={(e) => setOpts({ ...opts, subs: e.target.checked })} className="h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
                    Save subtitles (.srt) in
                  </label>
                  <select value={opts.lang} onChange={(e) => setOpts({ ...opts, lang: e.target.value, subs: true })} aria-label="Subtitle language"
                    className="h-8 max-w-[220px] rounded-md bg-input px-2 text-[13px] text-text outline-none ring-1 ring-white/10 hover:ring-white/20 focus-visible:ring-2 focus-visible:ring-accent">
                    {choice.info.subs!.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
                  </select>
                </div>
              ) : <p className="flex min-h-9 items-center text-xs text-text-dim">No subtitles to save for this video.</p>}
              {(opts.save || opts.subs) && (
                <p className="mt-1 flex min-w-0 items-center gap-2 text-xs text-text-dim">
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0 truncate" title={opts.folder}>{opts.folder || 'Downloads\\OpenClip'}</span>
                  {opts.canPick && (
                    <button type="button" className="shrink-0 text-text-muted underline underline-offset-2 hover:text-text" onClick={() => {
                      void import('@/services/linkHelper').then(({ pickHelperFolder }) => pickHelperFolder()).then((r) => setOpts((o) => ({ ...o, folder: r.folder }))).catch((e) => setError((e as Error).message));
                    }}>Change</button>
                  )}
                </p>
              )}
            </div>
          )}

          {/* Only a part of the video */}
          {opts.section && (
            <div>
              <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-[13px] text-text">
                <input type="checkbox" checked={opts.part} onChange={(e) => setOpts({ ...opts, part: e.target.checked })} className="h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
                Only download a part of the video
              </label>
              {opts.part && (
                <div className="mt-1 flex flex-wrap items-end gap-3 pl-[26px]">
                  {(['from', 'to'] as const).map((k) => (
                    <label key={k} className="flex flex-col gap-1 text-xs text-text-muted">
                      {k === 'from' ? 'From' : 'To'}
                      <input type="text" inputMode="numeric" autoComplete="off" value={opts[k]} onChange={(e) => setOpts({ ...opts, [k]: e.target.value })}
                        placeholder={k === 'from' ? '0:00' : clock(choice.info.duration || 0)}
                        className="h-9 w-24 rounded-md bg-input px-2.5 text-[13px] tabular-nums text-text outline-none ring-1 ring-white/10 hover:ring-white/20 focus-visible:ring-2 focus-visible:ring-accent" />
                    </label>
                  ))}
                  <label className="flex h-9 cursor-pointer items-center gap-2 text-[13px] text-text">
                    <input type="checkbox" checked={opts.exact} onChange={(e) => setOpts({ ...opts, exact: e.target.checked })} className="h-4 w-4 accent-[var(--color-accent)]" />
                    Cut exactly <span className="text-text-dim">(slower)</span>
                  </label>
                  <p className="basis-full text-xs text-text-dim">Times like 1:30 or 1:02:45. Without an exact cut, the part can start a few seconds early.</p>
                </div>
              )}
            </div>
          )}

          {/* Transcript: speech recognition, or the video's own subtitles */}
          {opts.transcript && (choice.info.subs?.length ?? 0) > 0 && (
            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-text-muted">Transcript</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {([false, true] as const).map((v) => {
                  const lang = choice.info.subs!.find((x) => x.code === opts.lang);
                  return (
                    <label key={String(v)} className={'flex cursor-pointer gap-2.5 rounded-lg p-3 ring-1 transition-colors ' + (opts.useSubs === v ? 'bg-white/[0.04] ring-accent/70' : 'ring-white/10 hover:ring-white/20')}>
                      <input type="radio" name="link-transcript" checked={opts.useSubs === v} onChange={() => setOpts({ ...opts, useSubs: v })} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
                      <span className="min-w-0">
                        <span className="block text-[13px] font-medium text-text">{v ? 'Use the video’s subtitles' : 'Transcribe the speech'}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-text-dim">
                          {v ? `Instant, nothing to process. ${lang ? `Uses ${lang.name}.` : ''}` : 'Best for captions: exact word timing and punctuation. Takes a while on this computer.'}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {opts.useSubs && (
                <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs leading-5 text-text-muted">
                  <li>Timing is per line, not per word, so word-by-word captions are less exact.</li>
                  <li>Filler words like “um” are usually left out of subtitles, so they can’t be cut.</li>
                  {choice.info.subs!.find((x) => x.code === opts.lang)?.auto
                    ? <li>These are automatic captions: often no punctuation, and some wrong words.</li>
                    : <li>Written subtitles can be shortened or differ a little from what is said.</li>}
                  <li>Finding clips works the same; you can still transcribe later in the editor.</li>
                </ul>
              )}
            </fieldset>
          )}

          {/* Go */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4">
            <p className="max-w-[420px] text-xs leading-5 text-text-dim">Only download videos you own or have permission to use. You are responsible for what you download.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setChoice(null)} className="h-9 rounded-lg px-3.5 text-[13px] font-medium text-text-muted ring-1 ring-white/15 hover:bg-white/5 hover:text-text">Cancel</button>
              <button type="button" onClick={() => void download(choice.link, choice.height, choice.info.subs)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-semibold text-[#1a1408] hover:bg-accent-hover">
                <Download className="h-4 w-4" aria-hidden /> Download {choice.height}p
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** "Get OpenClip Helper": shown when a platform link needs the helper and it isn't running. */
function HelperPrompt({ waking, error, onStart, onClose }: { waking: boolean; error?: string; onStart: () => void; onClose: () => void }) {
  const [got, setGot] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="helper-prompt-title" className="relative w-full max-w-[440px] rounded-2xl bg-panel p-6 text-left shadow-[0_24px_80px_rgba(0,0,0,0.55)] ring-1 ring-white/10">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-lg text-text-muted hover:bg-white/5 hover:text-text">
          <X className="h-4 w-4" />
        </button>
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-[#1a1408]"><Download className="h-5 w-5" aria-hidden /></div>
        <h2 id="helper-prompt-title" className="font-display text-lg font-bold text-text">Get OpenClip Helper</h2>
        <p className="mt-2 text-sm leading-6 text-text-muted">
          Browsers can’t download from YouTube, TikTok or Instagram by themselves. OpenClip Helper is a free Windows app that does it on your computer.
          Install it once; after that you paste a link here and the video comes in, with the quality, subtitles and folder you pick.
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <a href={HELPER_DOWNLOAD_URL} onClick={() => setGot(true)} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-accent px-4 text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
            <Download className="h-4 w-4" aria-hidden /> Download
          </a>
          <button type="button" onClick={onStart} disabled={waking}
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50">
            {waking ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />} {waking ? 'Starting…' : 'It’s installed: start it'}
          </button>
        </div>
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-[13px] leading-5 text-red-200 ring-1 ring-red-400/25">{error}</p>}
        <p className="mt-3 text-xs leading-5 text-text-dim" aria-live="polite">
          {got
            ? <>Open the downloaded file to install. Windows may ask once: press <b>More info</b>, then <b>Run anyway</b>. When it’s set up, press <b>It’s installed: start it</b>.</>
            : <>For Windows, about 115 MB. On first start it gets yt-dlp and ffmpeg by itself (about 110 MB more). Windows may ask once before it runs (More info, then Run anyway).</>}
          {' '}<a href={HELPER_PAGE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-text">How it works</a>
        </p>
        <p className="mt-4 border-t border-white/[0.07] pt-3 text-xs leading-5 text-text-dim">Only download videos you own or have permission to use. You are responsible for what you download.</p>
      </div>
    </div>,
    document.body,
  );
}

type Progress = { id: string; title: string; thumb: string; step: string; pct: number | null; detail: string; paused: boolean; canPause: boolean };

/** "2.15GiB" -> "2.15 GiB", "04:00" -> "4:00". */
const spaced = (v: string) => v.replace(/^([\d.]+)\s*(\D)/, '$1 $2');
const shortEta = (v: string) => v.replace(/^0(\d:)/, '$1').replace(/^00:/, '0:');

/** The download in progress, in its own box: title, a big percentage, the bar, then Stop (keeps it) / Resume and Cancel (deletes it). */
function DownloadBox({ progress, busy, target, onStop, onCancel }: { progress: Progress; busy: boolean; target?: string; onStop: () => void; onCancel: () => void }) {
  let d: { size?: string; speed?: string; eta?: string } = {};
  try { d = progress.detail ? JSON.parse(progress.detail) : {}; } catch { /* plain text */ }
  const pct = progress.pct != null ? Math.round(progress.pct) : null;
  const stopped = progress.paused;
  const canStop = progress.canPause && (progress.step === 'Downloading' || stopped);
  const facts = [
    d.size && { k: 'Size', v: spaced(d.size) },
    d.speed && { k: 'Speed', v: spaced(d.speed).replace(/iB\/s$/, 'B/s') },
    d.eta && { k: 'Time left', v: shortEta(d.eta) },
  ].filter(Boolean) as { k: string; v: string }[];
  const box = (
    <section aria-label="Download" data-testid="link-progress"
      className="mt-3 w-full rounded-2xl border border-white/[0.09] bg-panel p-4 text-left sm:p-5">
      <div className="flex items-start gap-4">
        {progress.thumb && (
          <img src={progress.thumb} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }}
            className={'hidden aspect-video w-[104px] shrink-0 rounded-lg bg-black/40 object-cover sm:block ' + (stopped ? 'opacity-50 grayscale' : '')} />
        )}
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[14px] font-semibold leading-snug text-text sm:text-[15px]" title={progress.title}>{progress.title}</p>
          <p className={'mt-1 text-[13px] ' + (stopped ? 'text-[color:var(--color-warning,#fbbf24)]' : 'text-text-muted')} aria-live="polite">
            {progress.step}{pct == null && !stopped ? '…' : ''}
          </p>
        </div>
        {pct != null && (
          <p className={'shrink-0 font-display text-[28px] font-bold leading-none tabular-nums sm:text-[34px] ' + (stopped ? 'text-text-dim' : 'text-text')}>
            {pct}<span className="ml-0.5 text-[0.55em] font-semibold text-text-dim">%</span>
          </p>
        )}
      </div>

      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/[0.07]" role="progressbar" aria-label={progress.step}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
        <div className={'h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none '
          + (stopped ? 'bg-white/25' : pct == null ? 'w-full animate-pulse bg-accent/50 motion-reduce:animate-none' : 'bg-accent')}
          style={pct != null ? { width: `${Math.max(1.5, Math.min(100, progress.pct!))}%` } : undefined} />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          {facts.map((f) => (
            <div key={f.k} className="flex items-baseline gap-1.5">
              <dt className="text-text-dim">{f.k}</dt>
              <dd className="font-medium tabular-nums text-text">{f.v}</dd>
            </div>
          ))}
          {stopped && <p className="text-text-dim">What’s downloaded so far is kept.</p>}
        </dl>
        <div className="ml-auto flex gap-2">
          {canStop && (stopped ? (
            <button type="button" onClick={onStop} disabled={busy}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-[13px] font-semibold text-[#1a1408] hover:bg-accent-hover disabled:opacity-50">
              <Play className="h-4 w-4 fill-current" aria-hidden /> Resume
            </button>
          ) : (
            <button type="button" onClick={onStop} disabled={busy} title="Stop for now and keep what’s downloaded"
              className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-50">
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden /> Stop
            </button>
          ))}
          <button type="button" onClick={onCancel} title="Cancel and delete this download"
            className="inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[13px] font-medium text-text-muted ring-1 ring-white/15 hover:bg-[color:var(--color-error)]/10 hover:text-[color:var(--color-error)] hover:ring-[color:var(--color-error)]/40">
            <X className="h-4 w-4" aria-hidden /> Cancel
          </button>
        </div>
      </div>
    </section>
  );
  const el = target ? document.getElementById(target) : null;
  return el ? createPortal(box, el) : box;
}

/** "1:30" -> 90, "1:02:45" -> 3765, "90" -> 90, "1m30s" -> 90; null when it isn't a time. */
function parseTime(v: string): number | null {
  const t = v.trim().toLowerCase();
  if (!t) return null;
  const hms = t.match(/^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?$/);
  if (hms && (hms[1] || hms[2] || hms[3])) return Number(hms[1] || 0) * 3600 + Number(hms[2] || 0) * 60 + Number(hms[3] || 0);
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) return null;
  return t.split(':').reduce((a, x) => a * 60 + Number(x), 0);
}

/** The part to download from the From/To fields, or what's wrong with them. */
function readPart(o: { from: string; to: string; exact: boolean }, duration: number): { start: number; end: number; exact: boolean } | { error: string } {
  const a = parseTime(o.from || '0'), b = parseTime(o.to || (duration ? String(duration) : ''));
  if (a == null || b == null) return { error: 'Write From and To like 1:30 or 1:02:45.' };
  if (duration && b > duration + 1) return { error: `To is after the end of the video (${clock(duration)}).` };
  if (b - a < 1) return { error: 'To must be after From.' };
  return { start: a, end: duration ? Math.min(b, duration) : b, exact: o.exact };
}
