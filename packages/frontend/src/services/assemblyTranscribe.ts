/**
 * Fast cloud transcription via AssemblyAI.
 *
 * Optional alternative to on-device Whisper: high accuracy, word-level
 * timestamps, and it handles long files server-side (no chunking). Returns the
 * same { srtText, words, entries } shape as whisperService, so SRT generation,
 * karaoke captions and silence/filler removal all work unchanged.
 *
 * Direct browser calls (AssemblyAI sends CORS headers) — no backend needed.
 * Tradeoff: the clip audio is uploaded to AssemblyAI. The API key is supplied
 * by the user, stored only in their browser, and sent only over HTTPS to
 * api.assemblyai.com.
 */

import type { SubtitleEntry } from '@/types';
import { groupWordsIntoEntries, entriesToSrt, type WhisperWord, type WhisperProgress } from './whisperService';

const BASE = 'https://api.assemblyai.com/v2';

export async function transcribeWithAssemblyAI(opts: {
  videoOpfsId: string;
  durationSec: number;
  apiKey: string;
  signal?: AbortSignal;
  onProgress?: (p: WhisperProgress) => void;
  /** Only this part: from here (seconds), durationSec long. Word times stay video times. */
  startSec?: number;
}): Promise<{ srtText: string; words: WhisperWord[]; entries: SubtitleEntry[] }> {
  const { videoOpfsId, durationSec, apiKey, signal, onProgress } = opts;
  const rangeStart = Math.max(0, opts.startSec ?? 0);
  const auth = { Authorization: apiKey };

  // 1) Pull the audio for upload. Short recordings: the audio is copied as-is
  //    (instant). Long ones: a compact speech file (mono 16 kHz, ~15 MB/hour)
  //    so the upload is quick and doesn't time out on slow connections.
  onProgress?.({ stage: 'audio', pct: 2, detail: 'Preparing the audio' });
  const { extractAudioForUpload } = await import('./ffmpegService');
  const audio = await extractAudioForUpload(videoOpfsId, durationSec, {
    maxCopyBytes: 60e6,
    startSec: rangeStart,
    onProgress: (f) => onProgress?.({ stage: 'audio', pct: Math.round(2 + f * 18), detail: `Preparing the audio ${Math.round(f * 100)}%` }),
  });

  // 2) Upload it (with progress, retried on network errors and server timeouts).
  signal?.throwIfAborted();
  const mb = (audio.size / 1e6).toFixed(audio.size > 10e6 ? 0 : 1);
  const upload_url = await withRetry(3, signal, (attempt) => uploadWithProgress(audio, apiKey, signal, (f) =>
    onProgress?.({ stage: 'audio', pct: Math.round(20 + f * 25), detail: `Uploading the audio (${mb} MB) ${Math.round(f * 100)}%${attempt ? ` · try ${attempt + 1}` : ''}` })),
  (attempt, err) => onProgress?.({ stage: 'audio', pct: 20, detail: `Upload interrupted (${(err as Error).message}); trying again (${attempt + 1} of 3)` }));

  // 3) Request a transcript with word timestamps.
  signal?.throwIfAborted();
  onProgress?.({ stage: 'transcribe', pct: 47, detail: 'Starting the transcript' });
  const { id } = await withRetry(3, signal, async () => {
    const createRes = await fetch(`${BASE}/transcript`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio_url: upload_url, punctuate: true, format_text: true }),
      signal,
    });
    if (!createRes.ok) throw new HttpError(createRes.status, errMsg(createRes.status, 'create'));
    return await createRes.json() as { id: string };
  });

  // 4) Poll until done. A long recording can take several minutes; a single
  //    failed status check (network blip, 502/504) must not end the job.
  let words: WhisperWord[] = [];
  const started = Date.now();
  let failures = 0;
  for (;;) {
    signal?.throwIfAborted();
    await sleep(failures ? Math.min(30_000, 3000 * 2 ** failures) : 3000, signal);
    let data: { status: string; error?: string; words?: Array<{ text?: string; start?: number; end?: number }> };
    try {
      const pollRes = await fetch(`${BASE}/transcript/${id}`, { headers: auth, signal });
      if (!pollRes.ok) throw new HttpError(pollRes.status, errMsg(pollRes.status, 'status check'));
      data = await pollRes.json();
      failures = 0;
    } catch (err) {
      if ((err as Error).name === 'AbortError' || !isTransient(err) || ++failures > 8) throw err;
      onProgress?.({ stage: 'transcribe', pct: 85, detail: `Connection hiccup; still waiting for AssemblyAI (retry ${failures})` });
      continue;
    }

    if (data.status === 'completed') {
      words = (data.words ?? [])
        .map((w) => {
          const t0 = rangeStart + (w.start ?? 0) / 1000; // ms → s, then video time
          const t1 = rangeStart + (w.end ?? 0) / 1000;
          return { t0, t1: Math.max(t1, t0 + 0.02), text: (w.text ?? '').trim() };
        })
        .filter((w) => w.text);
      onProgress?.({ stage: 'transcribe', pct: 100, detail: 'Done' });
      break;
    }
    if (data.status === 'error') {
      throw new Error(`AssemblyAI: ${data.error || 'transcription failed'}`);
    }
    const waited = Math.round((Date.now() - started) / 1000);
    onProgress?.({
      stage: 'transcribe',
      pct: data.status === 'processing' ? 85 : 65,
      detail: `${data.status === 'processing' ? 'AssemblyAI is transcribing' : 'Waiting in AssemblyAI’s queue'} · ${waited >= 60 ? `${Math.floor(waited / 60)} min ${waited % 60} s` : `${waited} s`}`,
    });
  }

  if (!words.length) throw new Error('AssemblyAI returned no speech');
  const entries = groupWordsIntoEntries(words);
  return { srtText: entriesToSrt(entries), words, entries };
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); this.name = 'HttpError'; }
}

/** Worth trying again: no connection, request timeout, rate limit, or a server-side error. */
function isTransient(err: unknown): boolean {
  if (err instanceof HttpError) return err.status === 408 || err.status === 429 || err.status >= 500;
  return err instanceof TypeError || (err as Error)?.name === 'TimeoutError' || /network|timed? ?out|failed to fetch/i.test((err as Error)?.message ?? '');
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(t); reject(signal?.reason ?? new DOMException('Aborted', 'AbortError')); };
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Run `fn`, trying again (2 s, 6 s, 18 s apart) when it fails for a temporary reason. */
async function withRetry<T>(tries: number, signal: AbortSignal | undefined, fn: (attempt: number) => Promise<T>, onRetry?: (attempt: number, err: unknown) => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || attempt + 1 >= tries || !isTransient(err)) throw err;
      onRetry?.(attempt + 1, err);
      await sleep(2000 * 3 ** attempt, signal);
    }
  }
}

/** POST the audio with upload progress (fetch can't report upload progress). */
function uploadWithProgress(audio: Blob, apiKey: string, signal: AbortSignal | undefined, onFrac: (f: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}/upload`);
    xhr.setRequestHeader('Authorization', apiKey);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onFrac(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) { reject(new HttpError(xhr.status, errMsg(xhr.status, 'upload'))); return; }
      try { resolve((JSON.parse(xhr.responseText) as { upload_url: string }).upload_url); } catch { reject(new HttpError(502, 'AssemblyAI upload returned an unreadable reply')); }
    };
    xhr.onerror = () => reject(new TypeError('network error during upload'));
    xhr.ontimeout = () => reject(new TypeError('upload timed out'));
    const abort = () => { xhr.abort(); reject(new DOMException('Aborted', 'AbortError')); };
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    xhr.send(audio);
  });
}

function errMsg(status: number, where: string): string {
  if (status === 401) return 'Invalid AssemblyAI API key — check it in Settings';
  if (status === 429) return 'AssemblyAI rate/credit limit reached';
  if (status === 408 || status === 504) return `AssemblyAI ${where} timed out (HTTP ${status})`;
  return `AssemblyAI ${where} failed (HTTP ${status})`;
}
