/**
 * ffmpeg.wasm service — singleton wrapper around @ffmpeg/ffmpeg.
 * Handles: video probing, segment extraction, audio extraction, muxing.
 * Uses the multi-threaded core on capable devices and the smaller single-thread
 * core on low-end devices (both require the same COOP/COEP headers).
 */

import { FFmpeg, FFFSType } from '@ffmpeg/ffmpeg';
// The cores ship with the app (no CDN download in the middle of a render).
// The JS parts are loaded as raw text (the dev server would otherwise rewrite
// them, which breaks the core's threads); the wasm is a plain file URL.
import coreMtWasmUrl from '@ffmpeg/core-mt/wasm?url';
import coreStWasmUrl from '@ffmpeg/core/wasm?url';
import { opfsWriteBytes, opfsReadFile } from './opfs';
import { getPerformanceProfile } from './performanceProfile';
import { DUCK_FFMPEG } from '@viral-clipper/shared/rendering/musicMix';

export interface VideoInfo {
  duration: number;
  width: number;
  height: number;
  fps: number;
  codec: string;
  hasAudio: boolean;
}

let ffmpegInstance: FFmpeg | null = null;
const logRing: string[] = [];

/** Shown when a video has no sound track, so there is nothing to transcribe. */
export const NO_AUDIO_MESSAGE = 'This video has no sound, so there is nothing to transcribe. '
  + 'If you downloaded it, download the version with sound and import that, or upload subtitles (SRT) instead.';

/** This ffmpeg error says the input has no audio stream (checks the error itself, not older log lines). */
export function isNoAudioError(err: unknown): boolean {
  const m = (err as Error)?.message ?? '';
  return m === NO_AUDIO_MESSAGE || /does not contain any stream|matches no streams|Output file #0 does not contain/i.test(m);
}

/** True when ffmpeg's recent output says the input has no audio stream. */
export function lastRunHadNoAudio(): boolean {
  return logRing.slice(-60).some((l) =>
    /does not contain any stream|matches no streams|Output file #0 does not contain/i.test(l));
}

/**
 * libx264 thread count. With automatic threading (-threads 0 → one per core)
 * the ffmpeg.wasm multi-thread core deadlocks: the encode sits at frame 0
 * forever and exports never finish. A small fixed pool is stable and fast;
 * the single-thread core (low-end devices) must use exactly one.
 */
function x264Threads(): string[] {
  return ['-threads', loadedSingle || getPerformanceProfile().tier === 'low' ? '1' : '2'];
}
let loadPromise: Promise<void> | null = null;
/** After a stall or crash the next load uses the single-thread core (slower, but it never deadlocks). */
let forceSingleThread = false;
/** The core currently loaded is the single-thread one. */
let loadedSingle = false;
/** Bumped by every kill, so a load that was in flight can't come back as the live instance. */
let generation = 0;

/** Whether exports run on the single-thread core (slower; used for time estimates). */
export function isSingleThreadCore(): boolean {
  return forceSingleThread || loadedSingle || getPerformanceProfile().tier === 'low'
    || typeof SharedArrayBuffer === 'undefined' || !globalThis.crossOriginIsolated;
}
/** Last time ffmpeg showed any sign of life (log line, progress, download bytes). */
let lastActivity = 0;
const touch = () => { lastActivity = performance.now(); };

/** ffmpeg went silent for too long and was stopped. */
export class FFmpegStallError extends Error { override name = 'FFmpegStallError'; }
/** A render needed ffmpeg, so a background job (preview proxy) was stopped. */
export class FFmpegPreemptedError extends Error { override name = 'FFmpegPreemptedError'; }

/** Seconds of silence before ffmpeg counts as stuck. Slow laptops still print a stats line every ~0.5 s. */
const idleLimitMs = () => (getPerformanceProfile().tier === 'low' ? 45_000 : 30_000);

/** Download a core file to a blob: URL; gives up when no bytes arrive for a while. */
async function fetchBlobUrl(url: string, mime: string): Promise<string> {
  const ctrl = new AbortController();
  let last = performance.now();
  const timer = setInterval(() => { if (performance.now() - last > 30_000) ctrl.abort(); }, 1000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); last = performance.now(); touch();
    }
    return URL.createObjectURL(new Blob(chunks as BlobPart[], { type: mime }));
  } finally { clearInterval(timer); }
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new FFmpegStallError(`${what} took over ${Math.round(ms / 1000)} s`)), ms); })])
    .finally(() => clearTimeout(t));
}

/**
 * Lazy-load the ffmpeg.wasm core.
 * Safe to call multiple times — resolves immediately if already loaded.
 * Tries the bundled core first, then the CDN; the multi-thread core is only
 * used when the page is cross-origin isolated and it hasn't stalled before.
 */
export async function ensureFFmpegLoaded(
  onProgress?: (ratio: number) => void,
): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) return ffmpegInstance;

  if (!loadPromise) {
    const gen = generation;
    loadPromise = (async () => {
      const single = forceSingleThread || getPerformanceProfile().tier === 'low'
        || typeof SharedArrayBuffer === 'undefined' || !globalThis.crossOriginIsolated;
      type Src = { js: () => Promise<string>; wasm: () => Promise<string>; worker?: () => Promise<string> };
      const rawUrl = (load: () => Promise<{ default: string }>) => async () =>
        URL.createObjectURL(new Blob([(await load()).default], { type: 'text/javascript' }));
      const cdn = (pkg: string, worker: boolean): Src => ({
        js: () => fetchBlobUrl(`https://unpkg.com/${pkg}@0.12.10/dist/esm/ffmpeg-core.js`, 'text/javascript'),
        wasm: () => fetchBlobUrl(`https://unpkg.com/${pkg}@0.12.10/dist/esm/ffmpeg-core.wasm`, 'application/wasm'),
        ...(worker ? { worker: () => fetchBlobUrl(`https://unpkg.com/${pkg}@0.12.10/dist/esm/ffmpeg-core.worker.js`, 'text/javascript') } : {}),
      });
      const sources: Src[] = single
        ? [
          { js: rawUrl(() => import('@ffmpeg/core?raw')), wasm: () => fetchBlobUrl(coreStWasmUrl, 'application/wasm') },
          cdn('@ffmpeg/core', false),
        ]
        : [
          { js: rawUrl(() => import('@ffmpeg/core-mt?raw')), wasm: () => fetchBlobUrl(coreMtWasmUrl, 'application/wasm'), worker: rawUrl(() => import('@ffmpeg/core-mt/worker?raw')) },
          cdn('@ffmpeg/core-mt', true),
        ];
      let lastErr: unknown = null;
      for (const src of sources) {
        const ff = new FFmpeg();
        try {
          // Keep the last few hundred ffmpeg log lines for diagnosing slow or
          // stuck jobs (window.__ffLog in dev tools).
          const ring = logRing;
          (globalThis as unknown as { __ffLog?: string[] }).__ffLog = ring;
          ff.on('log', ({ message }) => { touch(); ring.push(message); if (ring.length > 300) ring.shift(); });
          ff.on('progress', ({ progress }) => { touch(); onProgress?.(progress); });
          const config = {
            coreURL: await src.js(),
            wasmURL: await src.wasm(),
            ...(src.worker ? { workerURL: await src.worker() } : {}),
          };
          // Compiling ~30 MB of wasm is silent; give it a generous but finite limit.
          await withTimeout(ff.load(config), 120_000, 'Loading the audio tools');
          if (gen !== generation) { ff.terminate(); throw new Error('ffmpeg was stopped (terminate) while loading'); }
          ffmpegInstance = ff;
          loadedSingle = single;
          return;
        } catch (err) {
          lastErr = err;
          try { ff.terminate(); } catch { /* not started */ }
          console.warn('ffmpeg core failed to load; trying the next source', err);
        }
      }
      throw lastErr ?? new Error('Could not load the audio tools');
    })().catch((err) => { loadPromise = null; throw err; }); // a failed load can be retried
  }

  await loadPromise;
  return ffmpegInstance!;
}

/** Stop ffmpeg right now (stuck job, cancel). The next call starts a fresh one. */
export function killFFmpeg(): void {
  generation++;
  const ff = ffmpegInstance;
  ffmpegInstance = null;
  loadPromise = null;
  try { ff?.terminate(); } catch { /* already gone */ }
  // Release every command still waiting on the old instance.
  for (const stop of [...onKill]) stop();
}
const onKill = new Set<() => void>();

/**
 * Start ffmpeg afresh for the next try (optionally on the single-thread core).
 * Waits its turn, so it never kills a job that another clip just started.
 */
export function restartFFmpeg(singleThread: boolean): Promise<void> {
  return withFF(async () => {
    if (singleThread) forceSingleThread = true;
    killFFmpeg();
  });
}

/** Use the single-thread core from now on (after the multi-thread one stalled). */
export function useSingleThreadCore(): void {
  if (forceSingleThread) return;
  forceSingleThread = true;
  killFFmpeg();
}

// ─── One job at a time ──────────────────────────────────────────────────────
// Every job shares one ffmpeg instance, its file names and mount folders, so
// jobs never overlap. Background jobs (the preview proxy) give way to a render.
let chain: Promise<unknown> = Promise.resolve();
let running: { background: boolean; preempted: boolean } | null = null;
let queuedForeground = 0;

function withFF<T>(fn: () => Promise<T>, opts: { background?: boolean } = {}): Promise<T> {
  const background = !!opts.background;
  if (!background) {
    queuedForeground++;
    preemptBackground();
  }
  const job = chain.then(async () => {
    if (!background) queuedForeground--;
    else if (queuedForeground > 0) throw new FFmpegPreemptedError('A render needs the audio tools');
    const me = { background, preempted: false };
    running = me;
    try {
      return await fn();
    } catch (err) {
      if (me.preempted) throw new FFmpegPreemptedError('A render needs the audio tools');
      throw err;
    } finally { if (running === me) running = null; }
  });
  chain = job.catch(() => {});
  return job;
}

/** Stop a running background job so a render can start at once. */
export function preemptBackground(): void {
  if (running?.background) { running.preempted = true; killFFmpeg(); }
}

/** Parsed from ffmpeg's stats line. */
export interface FFStat { frame?: number; timeSec?: number }

/**
 * Run one ffmpeg command. Throws on a non-zero exit (ffmpeg.exec resolves with
 * the code instead of throwing) and stops ffmpeg when it goes silent.
 */
async function run(ff: FFmpeg, args: string[], opts: { allowFail?: boolean; onStat?: (s: FFStat) => void } = {}): Promise<number> {
  touch();
  const onLog = ({ message }: { message: string }) => {
    touch();
    if (!opts.onStat) return;
    const fm = message.match(/frame=\s*(\d+)/);
    const tm = message.match(/time=\s*(-?\d+):(\d+):([\d.]+)/);
    if (fm || tm) opts.onStat({ frame: fm ? Number(fm[1]) : undefined, timeSec: tm ? Math.max(0, Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3])) : undefined });
  };
  ff.on('log', onLog);
  let timer: ReturnType<typeof setInterval> | undefined;
  // Dev-only fault injection for testing recovery: window.__ffFault = { match: 'mux_output', count: 1 }
  const dbg = (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV ? (globalThis as unknown as { __ffFault?: { match: string; count: number }; __ffIdleMs?: number }) : null;
  const fault = dbg?.__ffFault && dbg.__ffFault.count > 0 && args.some((x) => x.includes(dbg.__ffFault!.match)) ? dbg.__ffFault : null;
  if (fault) fault.count--;
  const limit = dbg?.__ffIdleMs ?? idleLimitMs();
  let stopKilled: (() => void) | undefined;
  const stalled = new Promise<never>((_, reject) => {
    stopKilled = () => reject(new Error('ffmpeg was stopped (terminate)'));
    onKill.add(stopKilled);
    timer = setInterval(() => {
      if (performance.now() - lastActivity > limit) reject(new FFmpegStallError(`ffmpeg stopped responding (${args.filter((a) => a.startsWith('-') === false).slice(-1)[0] ?? 'job'})`));
    }, 1000);
  });
  try {
    const code = await Promise.race([fault ? new Promise<number>(() => {}) : ff.exec(args), stalled]);
    if (code !== 0 && !opts.allowFail) {
      throw new Error(`ffmpeg failed (code ${code}): ${logRing.slice(-4).join(' | ')}`);
    }
    return code;
  } catch (err) {
    if (err instanceof FFmpegStallError) {
      // Keep the evidence: which command, and what ffmpeg said last.
      const report = { at: new Date().toISOString(), args, log: logRing.slice(-25), single: forceSingleThread };
      console.warn('ffmpeg stalled; restarting it', report);
      try { localStorage.setItem('openclip:lastFfmpegStall', JSON.stringify(report)); } catch { /* storage full */ }
      killFFmpeg();
    }
    throw err;
  } finally {
    clearInterval(timer);
    if (stopKilled) onKill.delete(stopKilled);
    try { ff.off('log', onLog); } catch { /* terminated */ }
  }
}

/** Turn ffmpeg's `time=` into a 0..1 fraction of `totalSec`. */
function statToFrac(totalSec: number, onFrac?: (f: number) => void): ((s: FFStat) => void) | undefined {
  if (!onFrac) return undefined;
  return (st) => { if (st.timeSec != null && totalSec > 0) onFrac(Math.min(1, st.timeSec / totalSec)); };
}

/** A stall/preempt/terminate: retrying in-memory with the same dead instance is pointless. */
function isFatal(err: unknown): boolean {
  const e = err as Error;
  return e instanceof FFmpegStallError || e instanceof FFmpegPreemptedError || /terminate/i.test(e?.message ?? '');
}

/**
 * Probe a video file stored in OPFS.
 * Returns duration, dimensions, fps, codec.
 */
export function probeVideo(fileId: string): Promise<VideoInfo> {
  return withFF(() => probeVideoImpl(fileId));
}

async function probeVideoImpl(fileId: string): Promise<VideoInfo> {
  const ff = await ensureFFmpegLoaded();

  // Mount, don't copy: a 3-hour recording can be several GB.
  const file = await opfsReadFile(fileId);
  const input = await mountInput(ff, file, '/mnt_probe');

  let stderrOutput = '';
  ff.on('log', ({ message }) => {
    stderrOutput += message + '\n';
  });

  // ffmpeg -i triggers an error (no output) but prints stream info to stderr
  try {
    await run(ff, ['-i', input], { allowFail: true });
  } catch (err) {
    if (isFatal(err)) throw err; // otherwise expected: no output given
  }

  await ff.unmount('/mnt_probe').catch(() => {});

  return parseFFmpegProbeOutput(stderrOutput);
}

/**
 * Last-resort path that copies the whole file into memory. Fine for short
 * videos; for long recordings it would crash the tab, so refuse clearly.
 */
async function readForFallback(fileId: string): Promise<Uint8Array> {
  const file = await opfsReadFile(fileId);
  if (file.size > 1024 * 1024 * 1024) {
    throw new Error('This video is too large to process this way. Try Chrome or Edge, which can read large files without loading them into memory.');
  }
  return new Uint8Array(await file.arrayBuffer());
}

/** Expose a File to ffmpeg without copying it into WASM memory. */
async function mountInput(ff: FFmpeg, file: File, dir: string): Promise<string> {
  try { await ff.createDir(dir); } catch { /* exists */ }
  await ff.unmount(dir).catch(() => {});
  await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'src', data: file }] }, dir);
  return `${dir}/src`;
}

/**
 * Probe a video from a File object (before it's stored in OPFS).
 * Used during the upload flow for immediate metadata extraction.
 */
export function probeVideoFile(file: File): Promise<VideoInfo> {
  return withFF(() => probeVideoFileImpl(file));
}

async function probeVideoFileImpl(file: File): Promise<VideoInfo> {
  // Most browsers can provide the metadata without loading the ~30 MB FFmpeg
  // core or copying the entire upload into WASM memory. The FFmpeg probe below
  // remains the accuracy fallback for fps/codec when native metadata is absent.
  try {
    const native = await probeVideoElement(file);
    if (native.width && native.height && native.duration > 0) {
      // The browser can't tell the frame rate: read it from the file itself,
      // or 24 fps footage would export at 30 with repeated frames (stutter).
      const { probeFrameRate } = await import('./mp4Decoder');
      const fps = await probeFrameRate(file).catch(() => null);
      return fps ? { ...native, fps } : native;
    }
  } catch {
    // Fall through to FFmpeg for unusual containers/codecs.
  }

  const ff = await ensureFFmpegLoaded();

  const input = await mountInput(ff, file, '/mnt_probe_file');

  let stderrOutput = '';
  const logHandler = ({ message }: { message: string }) => {
    stderrOutput += message + '\n';
  };
  ff.on('log', logHandler);

  try {
    await run(ff, ['-i', input], { allowFail: true });
  } catch (err) {
    if (isFatal(err)) throw err;
  }

  ff.off('log', logHandler);
  await ff.unmount('/mnt_probe_file').catch(() => {});

  return parseFFmpegProbeOutput(stderrOutput);
}

async function probeVideoElement(file: File): Promise<VideoInfo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('native metadata timeout')), 12_000);
      const cleanup = () => window.clearTimeout(timeout);
      video.onloadedmetadata = () => { cleanup(); resolve(); };
      video.onerror = () => { cleanup(); reject(new Error('native metadata unavailable')); };
    });
    return {
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      width: video.videoWidth,
      height: video.videoHeight,
      // Native HTMLVideoElement does not expose source fps. Keep the safe
      // default; the FFmpeg fallback still provides the exact value when it is
      // required by an older project or an unsupported container.
      fps: 30,
      codec: '',
      hasAudio: true,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

function parseFFmpegProbeOutput(stderr: string): VideoInfo {
  // Duration: 00:04:32.45
  const durationMatch = stderr.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  let duration = 0;
  if (durationMatch) {
    duration =
      parseInt(durationMatch[1]) * 3600 +
      parseInt(durationMatch[2]) * 60 +
      parseFloat(durationMatch[3]);
  }

  // Locate the first Video: stream line. The fields after Video: are
  // comma-separated, but commas can appear inside parentheses too — e.g.
  // `yuv420p(tv, bt709)`. The old single-regex parse insisted on
  // comma-free fields and silently fell back to 0x0 @ 30fps on any modern file,
  // which made exports render at half the source frame rate.
  let codec = '';
  let width = 0;
  let height = 0;
  let fps = 30;

  const videoLineMatch = stderr.match(/Video:\s*([^\n]+)/);
  if (videoLineMatch) {
    const line = videoLineMatch[1];
    // Codec is the first whitespace-delimited token on the line.
    const codecMatch = line.match(/^(\w+)/);
    if (codecMatch) codec = codecMatch[1];

    // Dimensions: first WxH on the line (ignores SAR 1:1 etc.).
    const dimMatch = line.match(/(\d{2,5})x(\d{2,5})/);
    if (dimMatch) {
      width = parseInt(dimMatch[1]);
      height = parseInt(dimMatch[2]);
    }

    // Frame rate: prefer `fps`, fall back to `tbr`. Both can be a decimal or
    // a fraction (`29.97 fps`, `30000/1001 tbr`).
    const fpsMatch = line.match(/([\d.]+(?:\/[\d.]+)?)\s*fps/)
      ?? line.match(/([\d.]+(?:\/[\d.]+)?)\s*tbr/);
    if (fpsMatch) {
      const fpsStr = fpsMatch[1];
      if (fpsStr.includes('/')) {
        const [num, den] = fpsStr.split('/').map(Number);
        fps = den > 0 ? num / den : 30;
      } else {
        fps = parseFloat(fpsStr) || 30;
      }
    }
  }

  const hasAudio = /Audio:/.test(stderr);

  return { duration, width, height, fps: Math.round(fps * 100) / 100, codec, hasAudio };
}


/**
 * Create a small, silent proxy for responsive thumbnails/scrubbing. The source
 * remains untouched and final exports always use the original video.
 */
export function createPreviewProxy(
  fileId: string,
  outputId: string,
  maxWidth = 540,
): Promise<{ size_bytes: number; width: number; height: number }> {
  // Background work: a render stops it instead of waiting behind it.
  return withFF(() => createPreviewProxyImpl(fileId, outputId, maxWidth), { background: true });
}

async function createPreviewProxyImpl(
  fileId: string,
  outputId: string,
  maxWidth = 540,
): Promise<{ size_bytes: number; width: number; height: number }> {
  const ff = await ensureFFmpegLoaded();
  const source = await opfsReadFile(fileId);
  const dir = '/mnt_proxy';
  const output = 'preview_proxy.mp4';
  try { await ff.createDir(dir); } catch { /* exists */ }
  await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'src', data: source }] }, dir);
  try {
    await run(ff, [
      '-y', '-i', `${dir}/src`,
      '-vf', `scale='min(${maxWidth},iw)':-2`,
      '-an', '-c:v', 'libx264', ...x264Threads(), '-preset', 'ultrafast', '-crf', '30',
      '-movflags', '+faststart', output,
    ]);
    const bytes = await ff.readFile(output) as Uint8Array;
    await opfsWriteBytes(outputId, bytes);
    return { size_bytes: bytes.byteLength, width: maxWidth, height: 0 };
  } finally {
    await ff.deleteFile(output).catch(() => {});
    await ff.unmount(dir).catch(() => {});
  }
}

/**
 * A small copy of one clip's stretch for smooth previewing (fallback when
 * WebCodecs can't make it): scaled down, a keyframe every few frames, sound kept.
 */
export function createClipProxy(fileId: string, startSec: number, durationSec: number, height: number, gop: number, onFrac?: (f: number) => void): Promise<Uint8Array> {
  return withFF(async () => {
    const ff = await ensureFFmpegLoaded();
    const source = await opfsReadFile(fileId);
    const dir = '/mnt_clipproxy';
    const output = 'clip_proxy.mp4';
    try { await ff.createDir(dir); } catch { /* exists */ }
    await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'src', data: source }] }, dir);
    try {
      await run(ff, [
        '-y', '-ss', startSec.toFixed(3), '-i', `${dir}/src`, '-t', durationSec.toFixed(3),
        '-vf', `scale=-2:${height},fps=30`, '-c:v', 'libx264', ...x264Threads(), '-preset', 'ultrafast', '-tune', 'fastdecode',
        '-crf', '30', '-g', String(gop), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output,
      ], { onStat: (st) => { if (onFrac && st.timeSec != null) onFrac(Math.min(1, st.timeSec / durationSec)); } });
      return await ff.readFile(output) as Uint8Array;
    } finally {
      await ff.deleteFile(output).catch(() => {});
      await ff.unmount(dir).catch(() => {});
    }
  }, { background: true });
}

/** Optional background music to mix into the rendered audio. */
export interface MusicMix {
  fileId?: string;   // OPFS id of the music file (mp3/wav/m4a etc.)
  url?: string;      // or a bundled music bed
  volume: number;    // 0..1 — volume multiplier applied to the music track
  /** Lower the music while the voice is speaking (sidechain); true = medium. */
  duck?: boolean | 'off' | 'light' | 'medium' | 'strong';
  /** Seconds into the exported clip where the music starts / stops (unset = whole clip). */
  startSec?: number;
  endSec?: number;
  /** Fade lengths in seconds. */
  fadeIn?: number;
  fadeOut?: number;
}

/** ffmpeg chain from the music input to [m]: volume, range, fades. Null when it would be silent. */
function musicChain(input: string, m: MusicMix, totalSec: number): string | null {
  const vol = Math.max(0, Math.min(1, m.volume)).toFixed(3);
  const start = Math.max(0, Math.min(totalSec, m.startSec ?? 0));
  const end = Math.max(start, Math.min(totalSec, m.endSec ?? totalSec));
  const len = end - start;
  if (len < 0.05) return null;
  const parts = [`volume=${vol}`];
  const fi = Math.max(0, Math.min(m.fadeIn ?? 0, len / 2));
  const fo = Math.max(0, Math.min(m.fadeOut ?? 0, len / 2));
  if (start > 0 || end < totalSec - 0.01 || fi || fo) {
    parts.push(`atrim=0:${len.toFixed(3)}`, 'asetpts=PTS-STARTPTS');
    if (fi > 0) parts.push(`afade=t=in:st=0:d=${fi.toFixed(3)}`);
    if (fo > 0) parts.push(`afade=t=out:st=${(len - fo).toFixed(3)}:d=${fo.toFixed(3)}`);
    if (start > 0) parts.push(`adelay=${Math.round(start * 1000)}:all=1`);
  }
  return `${input}${parts.join(',')}[m]`;
}

function duckLevel(d: MusicMix['duck']): 'light' | 'medium' | 'strong' | null {
  if (d === true) return 'medium';
  return d === 'light' || d === 'medium' || d === 'strong' ? d : null;
}

/** The music file for ffmpeg: from browser storage, or fetched from the app. */
async function musicFileOf(m: MusicMix): Promise<File> {
  if (m.fileId) return opfsReadFile(m.fileId);
  const res = await fetch(m.url!);
  if (!res.ok) throw new Error(`Music bed missing (${res.status})`);
  return new File([await res.blob()], 'bed.mp3', { type: 'audio/mpeg' });
}

/**
 * Ducking: split the voice, use one copy to push the music down while
 * someone speaks (sidechain), and mix the other copy as usual.
 */
function applyDuck(filterParts: string[], mixLabels: string[], level: 'light' | 'medium' | 'strong'): void {
  const mi = mixLabels.indexOf('[m]');
  if (mi < 0) return;
  filterParts.push(`${mixLabels[0]}asplit=2[srcmix][srcsc]`);
  filterParts.push(`[m][srcsc]sidechaincompress=${DUCK_FFMPEG[level]}[md]`);
  mixLabels[0] = '[srcmix]';
  mixLabels[mi] = '[md]';
}

let loudness: 'standard' | 'shorts' = 'standard';
/** 'shorts': compress and normalise to −14 LUFS (social shorts) instead of −16. */
export function setLoudness(v: 'standard' | 'shorts'): void { loudness = v; }

/** Optional pre-rendered stereo f32le SFX track at a known sample rate. */
export interface SfxTrack {
  pcm: Uint8Array;   // interleaved stereo float32 little-endian
  sampleRate: number;
}

/** Level of the original recording in the next extraction (dubbing keeps it quietly underneath). */
let sourceVolume = 1;
export function setSourceVolume(v: number): void { sourceVolume = Math.min(1, Math.max(0, v)); }

/** Enhance speech amounts for the next extraction, 0–100 each. */
let cleanNoise = 50, cleanVoice = 50;
export function setCleanLevels(noise = 50, voice = 50): void {
  cleanNoise = Math.min(100, Math.max(0, noise));
  cleanVoice = Math.min(100, Math.max(0, voice));
}

/** Speech enhancement: cut rumble and hiss, reduce room noise, lift and even out the voice. */
function cleanFilters(): string[] {
  const f = ['highpass=f=80', 'lowpass=f=12000'];
  // Noise reduction: 0 = off, 50 = the old default (about 12 dB), 100 = strong (30 dB).
  if (cleanNoise > 0) f.push(`afftdn=nr=${(3 + cleanNoise * 0.27).toFixed(1)}:nf=-25`);
  // Voice boost: presence lift and a compressor that brings quiet words up.
  if (cleanVoice > 0) {
    f.push(`equalizer=f=3000:t=q:w=1:g=${(cleanVoice * 0.06).toFixed(2)}`);
    f.push(`acompressor=threshold=-20dB:ratio=${(1.5 + cleanVoice * 0.03).toFixed(2)}:attack=5:release=120:makeup=${(1 + cleanVoice * 0.02).toFixed(2)}`);
  }
  return f;
}

function audioFilter(normalize: boolean, clean: boolean): string {
  const filters: string[] = [];
  if (sourceVolume < 1) filters.push(`volume=${sourceVolume.toFixed(2)}`);
  // Speech enhancement: cut rumble and hiss, reduce steady room noise, then a
  // gentle compressor so quiet and loud words sit closer together.
  if (clean) filters.push(...cleanFilters());
  if (normalize && loudness === 'shorts') filters.push('acompressor=threshold=-24dB:ratio=4:attack=5:release=120:makeup=3', 'loudnorm=I=-14:TP=-1.5:LRA=7');
  else if (normalize) filters.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  return filters.join(',');
}

/**
 * Extract only the audio track from a clip range, optionally mixing in a
 * looping background music track and/or a pre-rendered SFX PCM track.
 * Returns raw AAC bytes suitable for muxing.
 */
export function extractAudio(
  fileId: string,
  startSec: number,
  durationSec: number,
  music?: MusicMix | null,
  sfx?: SfxTrack | null,
  normalize = false,
  cleanAudio = false,
  onFrac?: (f: number) => void,
): Promise<Uint8Array> {
  return withFF(() => extractAudioImpl(fileId, startSec, durationSec, music, sfx, normalize, cleanAudio, onFrac));
}

async function extractAudioImpl(
  fileId: string,
  startSec: number,
  durationSec: number,
  music?: MusicMix | null,
  sfx?: SfxTrack | null,
  normalize = false,
  cleanAudio = false,
  onFrac?: (f: number) => void,
): Promise<Uint8Array> {
  if (music || sfx) {
    try {
      return await extractAudioWithExtras(fileId, startSec, durationSec, music ?? null, sfx ?? null, normalize, cleanAudio, onFrac);
    } catch (err) {
      if (isFatal(err) || lastRunHadNoAudio()) throw err;
      console.warn('Audio mix (music/sfx) failed; falling back to source-only audio:', err);
      // fall through to source-only extraction
    }
  }

  const ff = await ensureFFmpegLoaded();
  const OUT = 'audio_output.aac';
  const args = (input: string) => [
    '-y',
    '-ss', String(startSec),
    '-i', input,
    '-t', String(durationSec),
    '-vn',              // no video
    ...((normalize || cleanAudio || sourceVolume < 1) ? ['-af', audioFilter(normalize, cleanAudio)] : []),
    '-acodec', 'aac', '-ar', '48000',
    '-b:a', '128k',
    OUT,
  ];

  // Fast path: mount the OPFS file via WORKERFS so ffmpeg seeks and reads only
  // the needed bytes, instead of copying the whole (multi-GB) file into memory
  // for every clip (which spikes memory and is slow).
  try {
    const file = await opfsReadFile(fileId);
    const dir = '/mnt_src';
    try { await ff.createDir(dir); } catch { /* may already exist */ }
    await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'src', data: file }] }, dir);
    try {
      await run(ff, args(`${dir}/src`), { onStat: statToFrac(durationSec, onFrac) });
      const result = await ff.readFile(OUT) as Uint8Array;
      await ff.deleteFile(OUT).catch(() => {});
      return result;
    } finally {
      await ff.unmount(dir).catch(() => {});
    }
  } catch (err) {
    if (isFatal(err) || lastRunHadNoAudio()) throw err;
    console.warn('WORKERFS audio extract failed; using in-memory fallback:', err);
  }

  // Fallback: load the whole file into memory (works everywhere, heavier).
  const bytes = await readForFallback(fileId);
  await ff.writeFile('audio_input.mp4', bytes);
  try {
    await run(ff, args('audio_input.mp4'), { onStat: statToFrac(durationSec, onFrac) });
    return await ff.readFile(OUT) as Uint8Array;
  } finally {
    // Always free the in-memory copy — it can be hundreds of MB.
    await ff.deleteFile('audio_input.mp4').catch(() => {});
    await ff.deleteFile(OUT).catch(() => {});
  }
}

/**
 * Mix source-clip audio with optional looping background music and/or a
 * pre-rendered SFX PCM track in one ffmpeg pass. Source plays at full volume;
 * music is scaled by `music.volume`; SFX comes in at unity (already shaped).
 * Music loops forever (-stream_loop -1); amix's `duration=first` ends when
 * source ends, and `normalize=0` keeps source at its natural level.
 */
async function extractAudioWithExtras(
  fileId: string,
  startSec: number,
  durationSec: number,
  music: MusicMix | null,
  sfx: SfxTrack | null,
  normalize: boolean,
  cleanAudio: boolean,
  onFrac?: (f: number) => void,
): Promise<Uint8Array> {
  const ff = await ensureFFmpegLoaded();
  const OUT = 'audio_mix_out.aac';
  const SFX_FILE = 'sfx_in.pcm';

  // Build a 0-based input index map so the filter graph references the right
  // streams regardless of which extras are enabled.
  const inputs: string[] = [];
  const filterParts: string[] = [];
  let nextIdx = 0;
  const srcIdx = nextIdx++;
  inputs.push('source-placeholder'); // replaced with real path below

  let musIdx = -1;
  const musChain = music ? musicChain(`[${nextIdx}:a]`, music, durationSec) : null;
  if (music && !musChain) music = null; // nothing audible in range
  if (music && musChain) {
    musIdx = nextIdx++;
    inputs.push('music-placeholder');
    filterParts.push(musChain);
  }

  let sfxIdx = -1;
  if (sfx) {
    sfxIdx = nextIdx++;
    inputs.push('sfx-placeholder');
  }

  // amix labels: source unchanged, music as [m], sfx as [${sfxIdx}:a].
  const mixLabels = [(normalize || cleanAudio || sourceVolume < 1) ? '[srcnorm]' : `[${srcIdx}:a]`];
  if (normalize || cleanAudio || sourceVolume < 1) filterParts.push(`[${srcIdx}:a]${audioFilter(normalize, cleanAudio)}[srcnorm]`);
  if (musIdx >= 0) mixLabels.push('[m]');
  if (sfxIdx >= 0) mixLabels.push(`[${sfxIdx}:a]`);
  const duck1 = duckLevel(music?.duck);
  if (duck1) applyDuck(filterParts, mixLabels, duck1);
  filterParts.push(
    `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0[a]`,
  );

  const srcFile = await opfsReadFile(fileId);
  const musicFile = music ? await musicFileOf(music) : null;
  const srcDir = '/mnt_audsrc';
  const musDir = '/mnt_audmus';
  try { await ff.createDir(srcDir); } catch { /* exists */ }
  await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'src', data: srcFile }] }, srcDir);
  if (musicFile) {
    try { await ff.createDir(musDir); } catch { /* exists */ }
    await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'mus', data: musicFile }] }, musDir);
  }
  if (sfx) await ff.writeFile(SFX_FILE, sfx.pcm.slice()); // a copy: writeFile takes the bytes, and a retry needs them

  try {
    const args: string[] = ['-y', '-ss', String(startSec), '-i', `${srcDir}/src`];
    if (musicFile) args.push('-stream_loop', '-1', '-i', `${musDir}/mus`);
    if (sfx) args.push('-f', 'f32le', '-ar', String(sfx.sampleRate), '-ac', '2', '-i', SFX_FILE);
    args.push(
      '-t', String(durationSec),
      '-filter_complex', filterParts.join(';'),
      '-map', '[a]',
      '-acodec', 'aac', '-ar', '48000', '-b:a', '128k',
      OUT,
    );
    await run(ff, args, { onStat: statToFrac(durationSec, onFrac) });
    const result = await ff.readFile(OUT) as Uint8Array;
    await ff.deleteFile(OUT).catch(() => {});
    return result;
  } finally {
    await ff.unmount(srcDir).catch(() => {});
    if (musicFile) await ff.unmount(musDir).catch(() => {});
    if (sfx) await ff.deleteFile(SFX_FILE).catch(() => {});
  }
}

/**
 * Extract raw PCM for a time range. Mounts the source via WORKERFS (no full
 * file copy); falls back to in-memory on failure.
 */
async function extractPcm(
  fileId: string,
  startSec: number,
  durationSec: number,
  sampleRate: number,
  channels: number,
  onFrac?: (f: number) => void,
): Promise<Uint8Array> {
  const ff = await ensureFFmpegLoaded();
  const OUT = 'pcm_out.raw';
  const args = (input: string) => [
    '-y',
    '-ss', String(startSec),
    '-i', input,
    '-t', String(durationSec),
    '-vn',
    '-ac', String(channels),
    '-ar', String(sampleRate),
    '-f', 'f32le',
    OUT,
  ];

  try {
    const file = await opfsReadFile(fileId);
    const dir = '/mnt_pcm';
    try { await ff.createDir(dir); } catch { /* exists */ }
    await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'src', data: file }] }, dir);
    try {
      await run(ff, args(`${dir}/src`), { onStat: statToFrac(durationSec, onFrac) });
      const result = await ff.readFile(OUT) as Uint8Array;
      await ff.deleteFile(OUT).catch(() => {});
      return result;
    } finally {
      await ff.unmount(dir).catch(() => {});
    }
  } catch (err) {
    if (isFatal(err) || lastRunHadNoAudio()) throw err;
    console.warn('WORKERFS PCM extract failed; using in-memory fallback:', err);
  }

  const bytes = await readForFallback(fileId);
  await ff.writeFile('pcm_input', bytes);
  try {
    await run(ff, args('pcm_input'));
    return await ff.readFile(OUT) as Uint8Array;
  } finally {
    await ff.deleteFile('pcm_input').catch(() => {});
    await ff.deleteFile(OUT).catch(() => {});
  }
}

/**
 * Compressed mono 16 kHz AAC/m4a for a time range — small uploads for
 * cloud transcription APIs (Whisper downsamples to 16 kHz anyway).
 */
export function extractAudioForUpload(
  fileId: string,
  durationSec: number,
  opts: { maxCopyBytes?: number; onProgress?: (frac: number) => void; startSec?: number } = {},
): Promise<Blob> {
  return withFF(() => extractAudioForUploadImpl(fileId, durationSec, opts));
}

async function extractAudioForUploadImpl(
  fileId: string,
  durationSec: number,
  opts: { maxCopyBytes?: number; onProgress?: (frac: number) => void; startSec?: number } = {},
): Promise<Blob> {
  const ff = await ensureFFmpegLoaded();
  // Only a part of the video: seek there first and take that long.
  const seek = opts.startSec ? ['-ss', String(opts.startSec)] : [];
  const part = opts.startSec ? ['-t', String(durationSec)] : [];
  const COPY = 'aud_copy.m4a';
  const ENC = 'aud_enc.m4a';

  const runUpload = async (input: string): Promise<Blob> => {
    // Fast path: copy the first audio stream as-is — no decode/re-encode, so
    // it's near-instant and lossless. Works whenever the source audio codec is
    // MP4-compatible (AAC etc. — the common case).
    try {
      await run(ff, ['-y', ...seek, '-i', input, ...part, '-map', '0:a:0', '-c:a', 'copy', '-movflags', '+faststart', COPY]);
      const data = await ff.readFile(COPY) as Uint8Array;
      await ff.deleteFile(COPY).catch(() => {});
      // Long recordings: a big copy is slow to upload (and can time out on slow
      // connections), so make the compact speech file below instead.
      if (data.length > 0 && (!opts.maxCopyBytes || data.length <= opts.maxCopyBytes)) return new Blob([data.slice()], { type: 'audio/mp4' });
    } catch (err) {
      if (isFatal(err)) throw err;
      // No sound track at all: re-encoding (or reading the whole file into
      // memory below) can't help, so stop with a clear message.
      if (isNoAudioError(err)) throw new Error(NO_AUDIO_MESSAGE);
      // Codec can't be copied into MP4 — fall through to a compact re-encode.
    }
    // Fallback: small speech-grade 16 kHz mono AAC.
    await run(ff, [
      '-y', ...seek, '-i', input, '-t', String(durationSec),
      '-map', '0:a:0', '-ac', '1', '-ar', '16000',
      '-c:a', 'aac', '-b:a', '40k', '-movflags', '+faststart', ENC,
    ], { onStat: statToFrac(durationSec, opts.onProgress) });
    const data = await ff.readFile(ENC) as Uint8Array;
    await ff.deleteFile(ENC).catch(() => {});
    return new Blob([data.slice()], { type: 'audio/mp4' });
  };

  // Mount the source via WORKERFS so ffmpeg reads it lazily (no full copy into
  // memory), then run the copy/encode there.
  try {
    const file = await opfsReadFile(fileId);
    const dir = '/mnt_up';
    try { await ff.createDir(dir); } catch { /* exists */ }
    await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'src', data: file }] }, dir);
    try {
      return await runUpload(`${dir}/src`);
    } finally {
      await ff.unmount(dir).catch(() => {});
    }
  } catch (err) {
    if (isFatal(err) || (err as Error)?.message === NO_AUDIO_MESSAGE) throw err;
    console.warn('WORKERFS audio extract failed; in-memory fallback:', err);
  }
  const bytes = await readForFallback(fileId);
  await ff.writeFile('up_input', bytes);
  try {
    return await runUpload('up_input');
  } finally {
    await ff.deleteFile('up_input').catch(() => {});
  }
}

/**
 * Mono float32 PCM at the given sample rate — the input Whisper expects.
 */
export function extractPcmF32Mono(
  fileId: string,
  startSec: number,
  durationSec: number,
  sampleRate = 16000,
): Promise<Float32Array> {
  return withFF(() => extractPcmF32MonoImpl(fileId, startSec, durationSec, sampleRate));
}

async function extractPcmF32MonoImpl(
  fileId: string,
  startSec: number,
  durationSec: number,
  sampleRate = 16000,
): Promise<Float32Array> {
  const bytes = await extractPcm(fileId, startSec, durationSec, sampleRate, 1);
  // Copy to guarantee 4-byte alignment for the Float32Array view.
  const aligned = bytes.slice();
  return new Float32Array(aligned.buffer, 0, Math.floor(aligned.byteLength / 4));
}

/**
 * Extract several source segments, concatenate them, and encode one AAC
 * track — the audio counterpart of rendering with silence cuts applied.
 */
/** In-place linear fade-in/out on interleaved f32le PCM bytes. */
function applyEdgeFades(bytes: Uint8Array, sampleRate: number, channels: number, fadeSec: number): void {
  if (bytes.byteOffset % 4 !== 0) return; // can't view unaligned — skip (rare)
  const samples = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4));
  const frames = Math.floor(samples.length / channels);
  const fadeFrames = Math.min(Math.floor(sampleRate * fadeSec), Math.floor(frames / 2));
  for (let f = 0; f < fadeFrames; f++) {
    const g = f / fadeFrames;
    for (let c = 0; c < channels; c++) {
      samples[f * channels + c] *= g;
      samples[(frames - 1 - f) * channels + c] *= g;
    }
  }
}

/**
 * A silent stereo AAC track of the given length — used when the source video
 * has no audio stream (screen recordings, muted B-roll edits…) so the export
 * still produces a normal MP4 instead of failing.
 */
export function makeSilentAac(durationSec: number): Promise<Uint8Array> {
  return withFF(() => makeSilentAacImpl(durationSec));
}

async function makeSilentAacImpl(durationSec: number): Promise<Uint8Array> {
  const ff = await ensureFFmpegLoaded();
  const SR = 44100;
  const frames = Math.max(1, Math.ceil(durationSec * SR));
  await ff.writeFile('silence.pcm', new Uint8Array(frames * 2 * 4));
  await run(ff, ['-y', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', 'silence.pcm', '-c:a', 'aac', '-b:a', '64k', 'silence.aac']);
  const out = await ff.readFile('silence.aac') as Uint8Array;
  await ff.deleteFile('silence.pcm').catch(() => {});
  await ff.deleteFile('silence.aac').catch(() => {});
  return out;
}

export function extractConcatAudioAac(
  fileId: string,
  segments: Array<{ start: number; end: number }>,
  music?: MusicMix | null,
  sfx?: SfxTrack | null,
  normalize = false,
  cleanAudio = false,
  onFrac?: (f: number) => void,
  /** Clip speed at a source time: each part is stretched to it, pitch kept (lib/clipSpeed). */
  speedAt?: ((src: number) => number) | null,
): Promise<Uint8Array> {
  return withFF(() => extractConcatAudioAacImpl(fileId, segments, music, sfx, normalize, cleanAudio, onFrac, speedAt));
}

async function extractConcatAudioAacImpl(
  fileId: string,
  segments: Array<{ start: number; end: number }>,
  music?: MusicMix | null,
  sfx?: SfxTrack | null,
  normalize = false,
  cleanAudio = false,
  onFrac?: (f: number) => void,
  speedAt?: ((src: number) => number) | null,
): Promise<Uint8Array> {
  const SR = 44100;
  const parts: Uint8Array[] = [];
  let total = 0;
  const srcDur = segments.reduce((a, g) => a + Math.max(g.end - g.start, 0.01), 0);
  const stretch = speedAt ? (await import('./timeStretch')).stretchStereo : null;
  let doneDur = 0;
  for (const seg of segments) {
    const dur = Math.max(seg.end - seg.start, 0.01);
    const base = doneDur;
    let pcm = await extractPcm(fileId, seg.start, dur, SR, 2, (f) => onFrac?.(0.75 * (base + f * dur) / srcDur));
    doneDur += dur;
    if (stretch && speedAt) {
      const f32 = new Float32Array(pcm.slice().buffer);
      const st = stretch(f32, SR, seg.start, speedAt);
      pcm = new Uint8Array(st.buffer, st.byteOffset, st.byteLength);
    }
    // A hard butt-splice of two waveforms clicks audibly. A ~8 ms fade at
    // each join is inaudible as a dip but removes the click entirely.
    if (segments.length > 1) applyEdgeFades(pcm, SR, 2, 0.008);
    parts.push(pcm);
    total += pcm.length;
  }
  const joined = new Uint8Array(total);
  let off = 0;
  for (const p of parts) { joined.set(p, off); off += p.length; }
  // The length that plays (after any speed change).
  const totalDur = total / (SR * 2 * 4);

  const ff = await ensureFFmpegLoaded();
  await ff.writeFile('concat.pcm', joined);

  // Mix music and/or SFX into the final encode if requested. Music is mounted
  // via WORKERFS and looped; SFX is a pre-rendered PCM track written to MEMFS;
  // the source PCM concat is the f32le input. Falls back to source-only on
  // any failure so a bad extra never breaks the render.
  if (music || sfx) {
    const musDir = '/mnt_concatmus';
    const SFX_FILE = 'concat_sfx.pcm';
    let mounted = false;
    try {
      const inputs: string[] = ['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', 'concat.pcm'];
      let nextIdx = 1;
      const filterParts: string[] = [];
       const mixLabels = [(normalize || cleanAudio || sourceVolume < 1) ? '[srcnorm]' : '[0:a]'];
       if (normalize || cleanAudio || sourceVolume < 1) filterParts.push(`[0:a]${audioFilter(normalize, cleanAudio)}[srcnorm]`);

      const musChain = music ? musicChain(`[${nextIdx}:a]`, music, totalDur) : null;
      if (music && musChain) {
        const musicFile = await musicFileOf(music);
        try { await ff.createDir(musDir); } catch { /* exists */ }
        await ff.mount(FFFSType.WORKERFS, { blobs: [{ name: 'mus', data: musicFile }] }, musDir);
        mounted = true;
        inputs.push('-stream_loop', '-1', '-i', `${musDir}/mus`);
        filterParts.push(musChain);
        mixLabels.push('[m]');
        nextIdx++;
      }
      if (sfx) {
        await ff.writeFile(SFX_FILE, sfx.pcm.slice()); // a copy: a retry needs the original
        inputs.push('-f', 'f32le', '-ar', String(sfx.sampleRate), '-ac', '2', '-i', SFX_FILE);
        mixLabels.push(`[${nextIdx}:a]`);
        nextIdx++;
      }
       const duck2 = musChain ? duckLevel(music?.duck) : null;
       if (duck2) applyDuck(filterParts, mixLabels, duck2);
       filterParts.push(
         `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0[a]`,
       );

      try {
        await run(ff, [
          '-y',
          ...inputs,
          '-filter_complex', filterParts.join(';'),
          '-map', '[a]',
          '-acodec', 'aac', '-ar', '48000', '-b:a', '128k',
          'concat_out.aac',
        ], { onStat: statToFrac(totalDur, (f) => onFrac?.(0.75 + 0.25 * f)) });
        const result = await ff.readFile('concat_out.aac') as Uint8Array;
        await ff.deleteFile('concat.pcm').catch(() => {});
        await ff.deleteFile('concat_out.aac').catch(() => {});
        if (sfx) await ff.deleteFile(SFX_FILE).catch(() => {});
        return result;
      } finally {
        if (mounted) await ff.unmount(musDir).catch(() => {});
      }
    } catch (err) {
      if (isFatal(err)) throw err;
      console.warn('Mix (music/sfx) on concat failed; using source-only audio:', err);
      if (mounted) await ff.unmount(musDir).catch(() => {});
      // fall through to source-only encode below
    }
  }

  await run(ff, [
    '-y',
    '-f', 'f32le', '-ar', String(SR), '-ac', '2',
     '-i', 'concat.pcm',
     ...((normalize || cleanAudio || sourceVolume < 1) ? ['-af', audioFilter(normalize, cleanAudio)] : []),
    '-acodec', 'aac', '-ar', '48000', '-b:a', '128k',
    'concat_out.aac',
  ], { onStat: statToFrac(totalDur, (f) => onFrac?.(0.75 + 0.25 * f)) });
  const result = await ff.readFile('concat_out.aac') as Uint8Array;
  await ff.deleteFile('concat.pcm').catch(() => {});
  await ff.deleteFile('concat_out.aac').catch(() => {});
  return result;
}

/**
 * Mux an H.264 bitstream + AAC audio into a final MP4 container.
 * Returns a Blob ready for download.
 */
export function muxVideoAudio(
  videoH264: Uint8Array,
  audioAac: Uint8Array,
  fps = 30,
  onFrac?: (f: number) => void,
): Promise<Blob> {
  return withFF(() => muxVideoAudioImpl(videoH264, audioAac, fps, onFrac));
}

async function muxVideoAudioImpl(
  videoH264: Uint8Array,
  audioAac: Uint8Array,
  fps = 30,
  onFrac?: (f: number) => void,
): Promise<Blob> {
  // ── Why we re-encode the video instead of `-c copy` ─────────────────
  // WebCodecs' VideoEncoder emits H.264 SPS NAL units WITHOUT VUI timing
  // (timing_info_present_flag = 0 — the elementary stream carries no
  // frame-rate metadata at all). VLC and HTML <video> tolerate this and
  // read the rate from the MP4 sample-table durations that `-r {fps}` sets.
  // But TikTok / Instagram / X transcoders read the SPS VUI first; finding
  // nothing, they assume the H.264 elementary-stream default of 25 fps and
  // re-encode the upload at that rate while the actual frames are
  // timestamped at {fps}fps. Their transcoder drops frames to fit the
  // assumed 25fps timeline — that's the "framerate drop after upload"
  // users report.
  //
  // Earlier attempt: `-bsf:v h264_metadata=tick_rate=...:fixed_frame_rate_flag=1`
  // to rewrite the SPS in-place. That broke browser decode because the
  // rewritten SPS / auto-generated avcC pair was malformed under
  // ffmpeg.wasm's build of that BSF (see commit c80cc40).
  //
  // The reliable fix is a single-pass libx264 re-encode. libx264 ALWAYS
  // writes proper VUI timing (time_scale / num_units_in_tick /
  // fixed_frame_rate_flag) and a matching avcC, so the resulting MP4
  // decodes everywhere AND uploads to TikTok / Instagram at the correct
  // frame rate. Audio is still copied (already AAC).
  //
  // ultrafast + crf 18 keeps it fast and visually near-transparent;
  // -g sets a 2-second GOP for stable seeking; -pix_fmt yuv420p +
  // -profile:v high is the universally compatible H.264 flavor.
  // Each attempt starts from a fresh ffmpeg (a stall kills the old one and
  // its in-memory files), so the inputs are written again every time.
  const frameCount = Math.max(1, countAnnexBFrames(videoH264));
  const attempt = async (reencode: boolean, stream: Uint8Array = videoH264): Promise<Uint8Array> => {
    const ff = await ensureFFmpegLoaded();
    await ff.writeFile('mux_video.h264', stream.slice());
    await ff.writeFile('mux_audio.aac', audioAac.slice());
    try {
      await run(ff, reencode ? [
        '-y',
        '-r', String(fps),
        '-i', 'mux_video.h264',
        '-i', 'mux_audio.aac',
        '-c:v', 'libx264',
        ...x264Threads(),
        '-preset', 'ultrafast',
        '-crf', '18',
        '-pix_fmt', 'yuv420p',
        '-profile:v', 'high',
        '-g', String(Math.max(2, Math.round(fps * 2))),
        '-c:a', 'copy',
        '-movflags', '+faststart',
        '-shortest',
        'mux_output.mp4',
      ] : [
        '-y',
        '-r', String(fps),
        '-i', 'mux_video.h264',
        '-i', 'mux_audio.aac',
        '-c', 'copy',
        '-movflags', '+faststart',
        '-shortest',
        'mux_output.mp4',
      ], { onStat: (st) => { if (onFrac && st.frame != null) onFrac(Math.min(1, st.frame / frameCount)); } });
      return await ff.readFile('mux_output.mp4') as Uint8Array;
    } finally {
      for (const f of ['mux_video.h264', 'mux_audio.aac', 'mux_output.mp4']) await ff.deleteFile(f).catch(() => {});
    }
  };

  let result: Uint8Array | null = null;
  // Fast path: put the frame rate in the stream's SPS ourselves (most
  // encoders already do) and copy it into the MP4 — seconds, not minutes.
  const { annexBWithTiming } = await import('./spsTiming');
  const timed = annexBWithTiming(videoH264, fps);
  if (timed) {
    try {
      onFrac?.(0.5);
      result = await attempt(false, timed);
    } catch (err) {
      if (err instanceof FFmpegPreemptedError) throw err;
      console.warn('Stream-copy mux failed; re-encoding instead:', err);
    }
  }
  if (!result) try {
    result = await attempt(true);
  } catch (err) {
    if (err instanceof FFmpegPreemptedError) throw err;
    console.warn('libx264 re-encode failed in mux:', err);
    // A stall is the multi-thread core deadlocking: redo it on the
    // single-thread core, which doesn't.
    if (err instanceof FFmpegStallError && !forceSingleThread) {
      useSingleThreadCore();
      try { result = await attempt(true); } catch (err2) { console.warn('libx264 re-encode failed again:', err2); }
    }
  }
  // Last resort: still deliver a playable file by copying the stream as-is
  // (it lacks the SPS frame-rate info, see above).
  if (!result) result = await attempt(false);
  return new Blob([result as BlobPart], { type: 'video/mp4' });
}

/** Number of coded pictures in an Annex B H.264 stream (slices with first_mb_in_slice = 0). */
function countAnnexBFrames(b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) {
      const type = b[i + 3] & 0x1f;
      // first_mb_in_slice == 0 is coded as a leading 1 bit (ue(v) of 0).
      if ((type === 1 || type === 5) && (b[i + 4] & 0x80)) n++;
      i += 3;
    }
  }
  return n;
}

/**
 * Encode one bounded batch of raw RGBA frames into an H.264 Annex B stream.
 *
 * This is the building block of the chunked ffmpeg fallback (used when the
 * WebCodecs VideoEncoder is unavailable, e.g. older Safari/Firefox). Callers
 * feed frames a segment at a time and concatenate the returned Annex B
 * segments, so the whole clip's raw frames never sit in memory at once — the
 * previous "buffer every frame" approach OOMed on real clips (a 1080x1920
 * frame is ~8 MB, so a few minutes of footage is many GB).
 *
 * Each segment is independently encoded and therefore starts with SPS/PPS and
 * an IDR keyframe, which makes the concatenated Annex B stream cleanly
 * decodable and remuxable by {@link muxVideoAudio}.
 *
 * @param frames  Raw RGBA frames, each a Uint8Array of width*height*4 bytes
 * @param fps     Frames per second
 * @param width   Frame width (even)
 * @param height  Frame height (even)
 */
export function encodeRgbaFramesToH264(
  frames: Uint8Array[],
  fps: number,
  width: number,
  height: number,
): Promise<Uint8Array> {
  return withFF(() => encodeRgbaFramesToH264Impl(frames, fps, width, height));
}

async function encodeRgbaFramesToH264Impl(
  frames: Uint8Array[],
  fps: number,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const ff = await ensureFFmpegLoaded();

  const frameSize = width * height * 4;
  const rawBuffer = new Uint8Array(frames.length * frameSize);
  let offset = 0;
  for (const frame of frames) {
    rawBuffer.set(frame, offset);
    offset += frameSize;
  }

  await ff.writeFile('seg_frames.rgba', rawBuffer);

  await run(ff, [
    '-y',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgba',
    '-s', `${width}x${height}`,
    '-r', String(fps),
    '-i', 'seg_frames.rgba',
    '-an',
    '-c:v', 'libx264',
    ...x264Threads(),
    '-preset', 'fast',
    '-crf', '20',
    '-pix_fmt', 'yuv420p',
    '-f', 'h264',
    'seg_frames.h264',
  ]);

  const result = await ff.readFile('seg_frames.h264') as Uint8Array;

  await ff.deleteFile('seg_frames.rgba').catch(() => {});
  await ff.deleteFile('seg_frames.h264').catch(() => {});

  // Copy out before MEMFS is reused so the returned bytes stay valid.
  return result.slice();
}

/**
 * Check if WebCodecs VideoEncoder is available and functional.
 */
export async function isWebCodecsSupported(): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false;
  try {
    const support = await VideoEncoder.isConfigSupported({
      codec: 'avc1.42E01F',
      width: 640,
      height: 480,
    });
    return support.supported ?? false;
  } catch {
    return false;
  }
}

/**
 * Reset the ffmpeg instance (useful after errors).
 */
export function resetFFmpeg(): void {
  ffmpegInstance = null;
  loadPromise = null;
}

/**
 * Bleep: silence the given output-time ranges and lay a 1 kHz tone over them.
 * Works on the finished AAC track, so it is correct with or without silence
 * removal (ranges are already on the output timeline).
 */
export function bleepAac(aac: Uint8Array, ranges: Array<{ start: number; end: number }>, durationSec: number): Promise<Uint8Array> {
  return withFF(() => bleepAacImpl(aac, ranges, durationSec));
}

async function bleepAacImpl(aac: Uint8Array, ranges: Array<{ start: number; end: number }>, durationSec: number): Promise<Uint8Array> {
  if (!ranges.length) return aac;
  const ff = await ensureFFmpegLoaded();
  const SR = 44100;
  const frames = Math.max(1, Math.ceil(durationSec * SR));
  // Tone track: 1 kHz sine inside the ranges, silence elsewhere.
  const tone = new Float32Array(frames * 2);
  for (const r of ranges) {
    const a = Math.max(0, Math.floor(r.start * SR)), b = Math.min(frames, Math.ceil(r.end * SR));
    for (let i = a; i < b; i++) {
      const edge = Math.min(1, (i - a) / (SR * 0.005), (b - i) / (SR * 0.005)); // 5 ms ramps: no clicks
      const v = Math.sin((2 * Math.PI * 1000 * i) / SR) * 0.28 * edge;
      tone[i * 2] = v; tone[i * 2 + 1] = v;
    }
  }
  const expr = ranges.map((r) => `between(t,${r.start.toFixed(3)},${r.end.toFixed(3)})`).join('+');
  await ff.writeFile('bleep_in.aac', aac.slice()); // a copy: if bleeping fails, the export keeps the original
  await ff.writeFile('bleep_tone.pcm', new Uint8Array(tone.buffer));
  await run(ff, [
    '-y', '-i', 'bleep_in.aac', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', 'bleep_tone.pcm',
    '-filter_complex', `[0:a]volume='if(${expr},0,1)':eval=frame[m];[m][1:a]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
    '-map', '[a]', '-c:a', 'aac', '-ar', '48000', '-b:a', '128k', 'bleep_out.aac',
  ]);
  const out = await ff.readFile('bleep_out.aac') as Uint8Array;
  for (const f of ['bleep_in.aac', 'bleep_tone.pcm', 'bleep_out.aac']) await ff.deleteFile(f).catch(() => {});
  return out;
}
