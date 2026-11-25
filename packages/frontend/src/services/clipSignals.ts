/**
 * Score clips on the video itself, all on this computer:
 *
 *  - Energy: how loud and lively the clip is compared with the others.
 *  - Peaks: sudden jumps in volume (shouts, punchlines, reactions).
 *  - Reactions: laughter, applause and cheering, heard by the optional
 *    sound model (YAMNet, ~11 MB, downloaded only when you choose).
 *  - Faces: how much of the clip has a face in frame (uses the face model
 *    if you've downloaded it).
 *
 * Signals that aren't available (model not downloaded) are skipped and the
 * score is built from the rest.
 */

import type { ClipData, ClipSignals, Project } from '@/types';

const SR = 16000;
const FRAME = 0.1; // seconds per loudness frame
const REACTIONS = /laugh|giggle|chuckle|chortle|snicker|applause|cheer|clapping|crowd/i;

type Classifier = { classify(data: Float32Array, sampleRate: number): Array<{ classifications: Array<{ categories: Array<{ categoryName: string; score: number }> }> }>; close?: () => void };
let classifierPromise: Promise<Classifier> | null = null;

async function getSoundClassifier(): Promise<Classifier> {
  if (!classifierPromise) {
    classifierPromise = (async () => {
      const mm = await import('./modelManager');
      await mm.requireModel(mm.SOUND_MODEL);
      const cache = await caches.open(mm.MODELS_CACHE);
      const [js, wasm] = await Promise.all(mm.SOUND_FILES.slice(0, 2).map(async (u) => URL.createObjectURL(await (await cache.match(u))!.blob())));
      const model = new Uint8Array(await (await cache.match(mm.SOUND_MODEL_URL))!.arrayBuffer());
      const { AudioClassifier } = await import('@mediapipe/tasks-audio');
      return AudioClassifier.createFromOptions({ wasmLoaderPath: js, wasmBinaryPath: wasm }, {
        baseOptions: { modelAssetBuffer: model }, maxResults: 6, scoreThreshold: 0.15,
      }) as unknown as Classifier;
    })();
    classifierPromise.catch(() => { classifierPromise = null; });
  }
  return classifierPromise;
}

export function releaseSoundClassifier(): void {
  const p = classifierPromise;
  classifierPromise = null;
  void p?.then((c) => c.close?.()).catch(() => {});
}

/** Loudness envelope in dB, one value per 0.1 s. */
export function loudness(pcm: Float32Array, sampleRate = SR): number[] {
  const n = Math.floor(sampleRate * FRAME);
  const out: number[] = [];
  for (let i = 0; i + n <= pcm.length; i += n) {
    let sum = 0;
    for (let j = i; j < i + n; j++) sum += pcm[j] * pcm[j];
    out.push(10 * Math.log10(sum / n + 1e-10));
  }
  return out;
}

const median = (xs: number[]) => { if (!xs.length) return -60; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

/** Energy and peaks for one clip, relative to the whole set's typical level. */
export function audioScores(db: number[], typical: number): { energy: number; peaks: number } {
  const voiced = db.filter((v) => v > -50);
  if (!voiced.length) return { energy: 0, peaks: 0 };
  const level = median(voiced);
  const energy = clamp(50 + (level - typical) * 6 + (voiced.length / db.length - 0.7) * 60);
  // A peak: 8 dB over the clip's own level, counted once per half second.
  let peaks = 0, last = -10;
  db.forEach((v, i) => { if (v > level + 8 && i - last > 5) { peaks++; last = i; } });
  const perMin = peaks / Math.max(db.length * FRAME / 60, 0.1);
  return { energy, peaks: clamp(perMin * 12) };
}

async function reactionScore(pcm: Float32Array): Promise<number> {
  const c = await getSoundClassifier();
  const results = c.classify(pcm, SR);
  let hits = 0;
  for (const r of results) {
    const cats = r.classifications?.[0]?.categories ?? [];
    if (cats.some((k) => REACTIONS.test(k.categoryName) && k.score > 0.2)) hits++;
  }
  // ~1 result per second; a few seconds of laughter in a minute is a lot.
  const perMin = hits / Math.max(pcm.length / SR / 60, 0.1);
  return clamp(perMin * 15);
}

async function faceScore(videoUrl: string, clip: ClipData): Promise<number> {
  const { getFaceDetector } = await import('./faceTracker');
  const detector = await getFaceDetector();
  const video = document.createElement('video');
  video.muted = true; video.src = videoUrl;
  await new Promise<void>((res, rej) => { video.onloadeddata = () => res(); video.onerror = () => rej(new Error('video')); });
  const canvas = document.createElement('canvas');
  const k = Math.min(1, 480 / Math.max(video.videoWidth, 1));
  canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
  const ctx = canvas.getContext('2d')!;
  let seen = 0, size = 0;
  const N = 5;
  for (let i = 0; i < N; i++) {
    video.currentTime = clip.start_time + ((i + 0.5) / N) * clip.duration;
    await new Promise<void>((res) => { video.onseeked = () => res(); });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const d = detector.detect(canvas).detections.filter((x) => (x.categories?.[0]?.score ?? 0) > 0.5);
    if (d.length) {
      seen++;
      const b = d[0].boundingBox;
      if (b) size += (b.width * b.height) / (canvas.width * canvas.height);
    }
  }
  video.removeAttribute('src'); video.load();
  // Present in most frames, and big enough to read emotion, scores high.
  return clamp((seen / N) * 75 + Math.min(25, (size / Math.max(seen, 1)) * 250));
}

/** Weighted mix of whatever signals exist. */
export function combineSignals(s: Omit<ClipSignals, 'score'>): number {
  const parts: Array<[number | null, number]> = [[s.energy, 0.35], [s.peaks, 0.2], [s.reactions, 0.3], [s.faces, 0.15]];
  let sum = 0, w = 0;
  for (const [v, k] of parts) if (v != null) { sum += v * k; w += k; }
  return w ? Math.round(sum / w) : 0;
}

export async function analyzeClips(project: Project, clips: ClipData[], opts: {
  signal?: AbortSignal; onProgress?: (done: number, total: number, stage: string) => void;
} = {}): Promise<Record<string, ClipSignals>> {
  const videoId = project.video_file?.path;
  if (!videoId) throw new Error('Add a video first.');
  const mm = await import('./modelManager');
  const [hasSound, hasFace] = await Promise.all([mm.isDownloaded(mm.SOUND_MODEL), mm.isDownloaded(mm.FACE_MODEL)]);
  const { ensureFFmpegLoaded, extractPcmF32Mono } = await import('./ffmpegService');
  await ensureFFmpegLoaded();
  const total = clips.length;

  // Pass 1: audio for every clip (needed to know the "typical" level).
  const audio: Record<string, { pcm: Float32Array; db: number[] }> = {};
  for (let i = 0; i < clips.length; i++) {
    opts.signal?.throwIfAborted();
    opts.onProgress?.(i, total, 'Listening');
    const c = clips[i];
    const pcm = await extractPcmF32Mono(videoId, c.start_time, c.duration, SR);
    audio[c.clip_id] = { pcm, db: loudness(pcm) };
  }
  const typical = median(Object.values(audio).flatMap((a) => a.db.filter((v) => v > -50)));

  let videoUrl: string | null = null;
  if (hasFace) videoUrl = await (await import('./opfs')).opfsGetBlobUrl(videoId);
  const out: Record<string, ClipSignals> = {};
  try {
    for (let i = 0; i < clips.length; i++) {
      opts.signal?.throwIfAborted();
      opts.onProgress?.(i, total, hasSound || hasFace ? 'Watching and listening' : 'Scoring');
      const c = clips[i];
      const { energy, peaks } = audioScores(audio[c.clip_id].db, typical);
      let reactions: number | null = null;
      let faces: number | null = null;
      if (hasSound) { try { reactions = await reactionScore(audio[c.clip_id].pcm); } catch (e) { console.warn('Sound detection skipped:', e); } }
      if (videoUrl) { try { faces = await faceScore(videoUrl, c); } catch (e) { console.warn('Face check skipped:', e); } }
      const s = { energy, peaks, reactions, faces };
      out[c.clip_id] = { ...s, score: combineSignals(s) };
    }
  } finally {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }
  opts.onProgress?.(total, total, 'Done');
  return out;
}
