/**
 * In-browser speech-to-text via Whisper (transformers.js / ONNX Runtime).
 *
 * Optional feature: generates an SRT (caption lines) plus word-level
 * timestamps from the project's video, entirely on-device. The model
 * (~80 MB, quantized whisper-base) is downloaded once and cached by the
 * browser. Uses WebGPU when available, WASM otherwise.
 *
 * The regular SRT-upload flow is untouched — this just produces the same
 * artifacts automatically, with word timing precise enough to drive the
 * karaoke captions and the silence/filler-removal feature.
 */

import type { SubtitleEntry } from '@/types';
import { secondsToSrtTime } from '@viral-clipper/shared/utils';
import { getPerformanceProfile, yieldToBrowser } from './performanceProfile';
import type { ModelInfo } from './modelManager';

export interface WhisperWord {
  t0: number;
  t1: number;
  text: string;
}

export interface WhisperProgress {
  /** 'model' = downloading weights, 'audio' = extracting PCM, 'transcribe' = running the model */
  stage: 'model' | 'audio' | 'transcribe';
  /** 0-100 across the whole job */
  pct: number;
  detail?: string;
}

const SEGMENT_SEC = 600; // process the source in 10-minute chunks (bounded memory)

type AsrPipeline = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{
  text: string;
  chunks?: Array<{ text: string; timestamp: [number, number | null] }>;
}>;

let asrPromise: Promise<AsrPipeline> | null = null;
let loadedModelId: string | null = null;
let asrDevice: 'webgpu' | 'wasm' = 'wasm';
/** Some integrated GPUs (Intel) hang on this model; once that happens, use the CPU on this device. */
const WASM_KEY = 'openclip:whisperWasmOnly';
const wasmOnly = () => { try { return localStorage.getItem(WASM_KEY) === '1'; } catch { return false; } };

async function getAsr(model: ModelInfo, onModelPct?: (pct: number) => void, allowDownload = false): Promise<AsrPipeline> {
  if (asrPromise && loadedModelId !== model.id) releaseWhisper();
  if (!asrPromise) {
    loadedModelId = model.id;
    asrPromise = (async () => {
      const { requireModel, configureTransformers } = await import('./modelManager');
      // Never download behind the user's back: without an explicit Download
      // click the model must already be on this computer.
      if (!allowDownload) await requireModel(model);
      const { pipeline, env } = await import('@huggingface/transformers');
      configureTransformers(env as never, allowDownload);
      const files = new Map<string, { loaded: number; total: number }>();
      const progress_callback = (p: { status?: string; loaded?: number; total?: number; file?: string }) => {
        if (p.status === 'progress' && p.file && p.total) {
          files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
          let l = 0, t = 0;
          for (const f of files.values()) { l += f.loaded; t += f.total; }
          onModelPct?.(Math.min(99, Math.round((l / Math.max(t, 1)) * 100)));
        }
      };
      const repo = model.repo ?? 'onnx-community/whisper-base.en_timestamped';
      const dtype = model.dtype ?? 'q8';
      const make = (device: 'webgpu' | 'wasm') =>
        pipeline('automatic-speech-recognition', repo, {
          device,
          dtype,
          progress_callback,
        } as Record<string, unknown>) as unknown as Promise<AsrPipeline>;

      try {
        if ((navigator as { gpu?: unknown }).gpu && !wasmOnly()) {
          try {
            const asr = await make('webgpu');
            asrDevice = 'webgpu';
            return asr;
          } catch (err) {
            console.warn('WebGPU Whisper init failed, falling back to WASM:', err);
          }
        }
        asrDevice = 'wasm';
        return await make('wasm');
      } finally {
        configureTransformers(env as never, false);
      }
    })();
    // Allow a retry on failure instead of caching a rejected promise.
    asrPromise.catch(() => { asrPromise = null; loadedModelId = null; });
  }
  return asrPromise;
}

/** Download the speech model (explicit user action) and keep it loaded. */
export async function preloadWhisper(onPct?: (pct: number) => void, model?: ModelInfo): Promise<void> {
  const { getSelectedSpeechModel, notifyModelsChanged } = await import('./modelManager');
  const target = model ?? getSelectedSpeechModel();
  releaseWhisper();
  await getAsr(target, onPct, true);
  notifyModelsChanged();
}

/** Free the Whisper model (e.g. before loading a translation model). */
export function releaseWhisper(): void {
  const p = asrPromise;
  asrPromise = null;
  loadedModelId = null;
  void p?.then((asr) => (asr as unknown as { dispose?: () => Promise<void> }).dispose?.()).catch(() => {});
}

/**
 * Transcribe the project's video. Returns SRT text (grouped caption lines),
 * the raw word timeline, and parsed entries.
 */
export async function transcribeVideo(opts: {
  videoOpfsId: string;
  durationSec: number;
  signal?: AbortSignal;
  onProgress?: (p: WhisperProgress) => void;
  language?: string;
  /** Transcribe from here (seconds into the video); durationSec is then the part's length. Word times stay video times. */
  startSec?: number;
}): Promise<{ srtText: string; words: WhisperWord[]; entries: SubtitleEntry[] }> {
  const { videoOpfsId, durationSec, signal, onProgress, language = 'auto' } = opts;
  const rangeStart = Math.max(0, opts.startSec ?? 0);
  const segmentSec = getPerformanceProfile().tier === 'low' ? 300 : SEGMENT_SEC;
  const { getSelectedSpeechModel } = await import('./modelManager');
  const model = getSelectedSpeechModel();
  const effectiveLang = model.englishOnly ? 'en-only' : language;

  onProgress?.({ stage: 'model', pct: 0, detail: `Loading ${model.name}` });
  let asr = await getAsr(model, (pct) => onProgress?.({ stage: 'model', pct: Math.round(pct * 0.1), detail: `Downloading model ${pct}%` }));

  const { extractPcmF32Mono } = await import('./ffmpegService');

  const words: WhisperWord[] = [];
  const segments = Math.max(1, Math.ceil(durationSec / segmentSec));

  // Resume: long recordings take a while; progress is saved after every
  // segment so a closed tab or a crash doesn't start the whole job over.
  const ckId = `whisper_ck_${videoOpfsId}`;
  const opfs = await import('./opfs');
  let first = 0;
  try {
    const ck = JSON.parse(await (await opfs.opfsReadFile(ckId)).text()) as { segmentSec: number; language: string; modelId?: string; start?: number; done: number; words: WhisperWord[] };
    if (ck.segmentSec === segmentSec && ck.language === effectiveLang && ck.modelId === model.id && ck.start === rangeStart && ck.done > 0 && ck.done < segments) {
      first = ck.done;
      words.push(...ck.words);
      onProgress?.({ stage: 'transcribe', pct: Math.round(10 + (first / segments) * 90), detail: `Resuming from ${Math.round((first * segmentSec) / 60)} min` });
    }
  } catch { /* no checkpoint */ }
  // Keep the screen (and the laptop) awake while transcribing.
  let wake: { release: () => Promise<void> } | null = null;
  try { wake = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* not allowed */ }
  const started = performance.now();

  try {
  for (let s = first; s < segments; s++) {
    signal?.throwIfAborted();
    const base = rangeStart + s * segmentSec;
    const segDur = Math.min(segmentSec, durationSec - s * segmentSec);
    if (segDur <= 0.2) break;

    const segPctBase = 10 + (s / segments) * 90;
    const segPctSpan = 90 / segments;
    onProgress?.({ stage: 'audio', pct: Math.round(segPctBase), detail: `Extracting audio ${s + 1}/${segments}` });
    const audio = await extractPcmF32Mono(videoOpfsId, base, segDur, 16000);

    signal?.throwIfAborted();
    onProgress?.({ stage: 'transcribe', pct: Math.round(segPctBase + segPctSpan * 0.05), detail: `Transcribing ${s + 1}/${segments}` });
    // Feed the model ~30 s windows (cut at a quiet moment) so progress moves
    // every window and a stuck GPU is noticed and replaced by the CPU.
    const SR = 16000;
    const windows = speechWindows(audio, SR, 28, 3);
    for (let wi = 0; wi < windows.length; wi++) {
      signal?.throwIfAborted();
      const [a0, a1] = windows[wi];
      const slice = audio.subarray(a0, a1);
      // English-only (.en) Whisper models throw if a `language` option is passed.
      const runOpts = { return_timestamps: 'word', ...(!model.englishOnly && language !== 'auto' ? { language } : {}) };
      let result: Awaited<ReturnType<AsrPipeline>>;
      try {
        result = await withStallGuard(asr(slice, runOpts), asrDevice === 'webgpu' ? Math.max(90_000, (slice.length / SR) * 6_000) : 0);
      } catch (err) {
        if (!(err instanceof StallError)) throw err;
        console.warn('Speech model stalled on the GPU; switching to the CPU for this device.', err);
        try { localStorage.setItem(WASM_KEY, '1'); } catch { /* storage full */ }
        releaseWhisper();
        asr = await getAsr(model, undefined, false);
        onProgress?.({ stage: 'transcribe', pct: Math.round(segPctBase + segPctSpan * (0.05 + 0.95 * (wi / windows.length))), detail: `Transcribing ${s + 1}/${segments} on the CPU (the graphics chip got stuck)` });
        result = await asr(slice, runOpts);
      }
      const off = base + a0 / SR;
      for (const chunk of result.chunks ?? []) {
        const text = (chunk.text ?? '').trim();
        if (!text) continue;
        const t0 = off + (chunk.timestamp?.[0] ?? 0);
        const t1 = off + (chunk.timestamp?.[1] ?? (chunk.timestamp?.[0] ?? 0) + 0.4);
        words.push({ t0, t1: Math.max(t1, t0 + 0.02), text });
      }
      const done = (wi + 1) / windows.length;
      const elapsed = (performance.now() - started) / 1000;
      const doneSec = (s - first) * segmentSec + (a1 / SR);
      const totalSec = (segments - first) * segmentSec;
      const leftMin = doneSec > 5 ? Math.ceil(((elapsed / doneSec) * Math.max(0, Math.min(durationSec - first * segmentSec, totalSec) - doneSec)) / 60) : 0;
      onProgress?.({ stage: 'transcribe', pct: Math.round(segPctBase + segPctSpan * (0.05 + 0.95 * done)),
        detail: `Transcribing ${s + 1}/${segments}${leftMin ? ` · about ${leftMin} min left` : ''}` });
      await yieldToBrowser();
    }
    const perSeg = (performance.now() - started) / 1000 / (s - first + 1);
    const leftMin = Math.ceil(((segments - s - 1) * perSeg) / 60);
    onProgress?.({ stage: 'transcribe', pct: Math.round(segPctBase + segPctSpan), detail: `Transcribed ${s + 1}/${segments}${s + 1 < segments ? ` · about ${leftMin} min left` : ''}` });
    try {
      await opfs.opfsWriteBytes(ckId, new TextEncoder().encode(JSON.stringify({ segmentSec, language: effectiveLang, modelId: model.id, start: rangeStart, done: s + 1, words })));
    } catch { /* storage full: carry on without a checkpoint */ }
    await yieldToBrowser();
  }
  } finally {
    void wake?.release().catch(() => {});
  }
  try { await opfs.opfsDeleteFile(ckId); } catch { /* none */ }

  const entries = groupWordsIntoEntries(words);
  const srtText = entriesToSrt(entries);
  return { srtText, words, entries };
}

/**
 * Group the word stream into caption lines: short (≤5 words / ≤3.5s), broken
 * at sentence ends and speech gaps — reads naturally and keeps karaoke tight.
 */
export function groupWordsIntoEntries(words: WhisperWord[]): SubtitleEntry[] {
  const entries: SubtitleEntry[] = [];
  let line: WhisperWord[] = [];

  const flush = () => {
    if (!line.length) return;
    entries.push({
      start: secondsToSrtTime(line[0].t0),
      end: secondsToSrtTime(line[line.length - 1].t1),
      text: line.map((w) => w.text).join(' '),
    });
    line = [];
  };

  for (const w of words) {
    const prev = line[line.length - 1];
    const gap = prev ? w.t0 - prev.t1 : 0;
    const lineDur = line.length ? w.t1 - line[0].t0 : 0;
    const sentenceEnd = prev ? /[.!?]$/.test(prev.text) : false;
    if (line.length && (line.length >= 5 || gap > 0.8 || lineDur > 3.5 || sentenceEnd)) {
      flush();
    }
    line.push(w);
  }
  flush();
  return entries;
}

export function entriesToSrt(entries: SubtitleEntry[]): string {
  return entries
    .map((e, i) => `${i + 1}\n${e.start} --> ${e.end}\n${e.text}\n`)
    .join('\n');
}

class StallError extends Error { override name = 'StallError'; }

/** Reject when a model call takes far longer than it should (0 = no limit). */
function withStallGuard<T>(p: Promise<T>, ms: number): Promise<T> {
  if (!ms) return p;
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, rej) => { t = setTimeout(() => rej(new StallError(`no result after ${Math.round(ms / 1000)} s`)), ms); })])
    .finally(() => clearTimeout(t));
}

/**
 * Split audio into windows of about `target` seconds, each cut at the quietest
 * 50 ms within the last `slack` seconds so words aren't cut in half.
 */
export function speechWindows(audio: Float32Array, sr: number, target: number, slack: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const hop = Math.round(sr * 0.05);
  let start = 0;
  while (start < audio.length) {
    let end = Math.min(audio.length, start + Math.round(target * sr));
    if (end < audio.length) {
      let best = end, bestE = Infinity;
      for (let c = end - Math.round(slack * sr); c <= end - hop; c += hop) {
        let e = 0;
        for (let i = c; i < c + hop; i++) e += audio[i] * audio[i];
        if (e < bestE) { bestE = e; best = c + Math.round(hop / 2); }
      }
      end = best;
    }
    out.push([start, end]);
    start = end;
  }
  return out;
}
