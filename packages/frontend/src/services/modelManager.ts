/**
 * Every AI model OpenClip can use, what it is for, how big it is, and whether
 * it is on this computer. Nothing is downloaded unless the user clicks a
 * Download button: the AI libraries are configured to refuse network model
 * loads, and only `downloadModel` lifts that for the one model being fetched.
 *
 * Storage:
 *  - Speech and translation models live in the browser's Cache Storage
 *    ("transformers-cache"), keyed by their Hugging Face file URLs.
 *  - Face detection's engine lives in our own "openclip-models" cache; its
 *    tiny model file ships with the app.
 *  Deleting removes those cache entries. The shared AI runtime and the video
 *  engine (ffmpeg) are ordinary web files in the browser's HTTP cache, which a
 *  page cannot delete; the UI says so.
 */

export type ModelKind = 'speech' | 'translation' | 'face' | 'object' | 'vision' | 'voice' | 'sound';

export interface ModelInfo {
  id: string;
  kind: ModelKind;
  name: string;
  purpose: string;
  sizeMB: number;
  /** Hugging Face repo for transformers.js models. */
  repo?: string;
  /** Files that make the model complete (repo-relative for HF models). Defaults to the encoder/decoder q8 set. */
  files?: string[];
  /** Voice id for text-to-speech voices. */
  voiceId?: string;
  /** Heavy: show the extra warning before downloading. */
  heavy?: boolean;
}

const HF = 'https://huggingface.co';
const TRANSFORMERS_CACHE = 'transformers-cache';
export const MODELS_CACHE = 'openclip-models';

/** The files that make a transformers.js model complete (q8 = "_quantized"). */
const REQUIRED_FILES = ['config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'];

export const FACE_WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
export const FACE_FILES = [`${FACE_WASM_BASE}/vision_wasm_internal.js`, `${FACE_WASM_BASE}/vision_wasm_internal.wasm`];

export const SPEECH_MODEL: ModelInfo = {
  id: 'speech', kind: 'speech', name: 'Speech to text', repo: 'onnx-community/whisper-base_timestamped', sizeMB: 80,
  purpose: 'Writes captions from your video’s audio (Whisper base, about 99 languages).',
};

export const FACE_MODEL: ModelInfo = {
  id: 'face', kind: 'face', name: 'Face detection', sizeMB: 3,
  purpose: 'Keeps the speaker in frame, follows whoever is talking, and powers auto-split.',
};

export const OBJECT_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';

export const OBJECT_MODEL: ModelInfo = {
  id: 'object', kind: 'object', name: 'Subject tracking', sizeMB: 5,
  purpose: 'Follows the main subject (a person, pet or object) when there is no clear face. Uses the face-detection engine too.',
};

const SOUND_WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@0.10.35/wasm';
export const SOUND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';
export const SOUND_FILES = [`${SOUND_WASM_BASE}/audio_wasm_internal.js`, `${SOUND_WASM_BASE}/audio_wasm_internal.wasm`, SOUND_MODEL_URL];

export const SOUND_MODEL: ModelInfo = {
  id: 'sound', kind: 'sound', name: 'Sound detection', sizeMB: 11,
  purpose: 'Hears laughter, applause and cheering so clips can be ranked by how the audience reacts (YAMNet).',
};

/** Files a MediaPipe-based model needs (face and subject share the vision engine). */
function mediapipeFiles(kind: ModelKind): string[] {
  return kind === 'face' ? FACE_FILES : kind === 'object' ? [...FACE_FILES, OBJECT_MODEL_URL] : SOUND_FILES;
}
const isMediapipe = (kind: ModelKind) => kind === 'face' || kind === 'object' || kind === 'sound';

export const VISION_MODEL: ModelInfo = {
  id: 'vision', kind: 'vision', name: 'Visual understanding', repo: 'onnx-community/Florence-2-base-ft', sizeMB: 215, heavy: true,
  purpose: 'Describes what’s on screen so the AI can find clips in videos where the picture matters (Florence-2 base). Slow: about 10–25 s per frame on a laptop.',
  files: ['config.json', 'onnx/embed_tokens_quantized.onnx', 'onnx/vision_encoder_q4.onnx', 'onnx/encoder_model_q4.onnx', 'onnx/decoder_model_merged_q4.onnx'],
};

export function voiceModel(voiceId: string, name: string, sizeMB: number): ModelInfo {
  return { id: `voice:${voiceId}`, kind: 'voice', voiceId, name: `Voice: ${name}`, sizeMB, purpose: 'Speaks voice-overs and dubs on this computer (Piper).' };
}

export function translationModel(pair: string, label: string): ModelInfo {
  return {
    id: `translate:${pair}`, kind: 'translation', name: `Translation: ${label}`, repo: `Xenova/opus-mt-${pair}`,
    sizeMB: 113, purpose: 'Translates captions on this computer (Opus-MT).',
  };
}

export class ModelNotDownloadedError extends Error {
  constructor(public model: ModelInfo) {
    super(`${model.name} isn’t downloaded yet.`);
    this.name = 'ModelNotDownloadedError';
  }
}

const hasCaches = () => typeof caches !== 'undefined';

export async function isDownloaded(model: ModelInfo): Promise<boolean> {
  if (!hasCaches()) return false;
  if (model.kind === 'voice') {
    const { storedVoices } = await import('./ttsService');
    return (await storedVoices()).includes(model.voiceId!);
  }
  if (isMediapipe(model.kind)) {
    const cache = await caches.open(MODELS_CACHE);
    for (const url of mediapipeFiles(model.kind)) if (!(await cache.match(url))) return false;
    return true;
  }
  const cache = await caches.open(TRANSFORMERS_CACHE);
  for (const f of model.files ?? REQUIRED_FILES) {
    if (!(await cache.match(`${HF}/${model.repo}/resolve/main/${f}`))) return false;
  }
  return true;
}

/** Throws ModelNotDownloadedError so callers can offer a Download button. */
export async function requireModel(model: ModelInfo): Promise<void> {
  if (!(await isDownloaded(model))) throw new ModelNotDownloadedError(model);
}

/** Sum of the stored bytes for a model (what Delete would free). */
export async function storedBytes(model: ModelInfo): Promise<number> {
  if (!hasCaches()) return 0;
  const cache = await caches.open(isMediapipe(model.kind) ? MODELS_CACHE : TRANSFORMERS_CACHE);
  let total = 0;
  for (const req of await cache.keys()) {
    if (isMediapipe(model.kind) ? mediapipeFiles(model.kind).includes(req.url) : req.url.includes(`/${model.repo}/`)) {
      const res = await cache.match(req);
      const len = Number(res?.headers.get('content-length'));
      total += Number.isFinite(len) && len > 0 ? len : (await res?.clone().blob())?.size ?? 0;
    }
  }
  return total;
}

/** Translation pairs currently stored (e.g. ["en-es", "en-fr"]). */
export async function storedTranslationPairs(): Promise<string[]> {
  if (!hasCaches()) return [];
  const cache = await caches.open(TRANSFORMERS_CACHE);
  const pairs = new Set<string>();
  for (const req of await cache.keys()) {
    const m = req.url.match(/\/Xenova\/opus-mt-([a-zA-Z]+-[a-zA-Z]+)\/resolve\/main\/onnx\/decoder_model_merged_quantized\.onnx$/);
    if (m) pairs.add(m[1]);
  }
  return [...pairs];
}

/**
 * Download one model, with progress. This is the ONLY place network model
 * loads are allowed.
 */
export async function downloadModel(model: ModelInfo, onPct?: (pct: number) => void): Promise<void> {
  if (model.kind === 'voice') {
    const { downloadVoice } = await import('./ttsService');
    await downloadVoice(model.voiceId!, onPct);
    notifyModelsChanged();
    return;
  }
  if (model.kind === 'vision') {
    const { preloadVision } = await import('./visionService');
    await preloadVision(onPct);
    if (!(await isDownloaded(model))) throw new Error('The download didn’t finish. Try again.');
    notifyModelsChanged();
    return;
  }
  if (isMediapipe(model.kind)) {
    const cache = await caches.open(MODELS_CACHE);
    let done = 0;
    const urls = [];
    for (const u of mediapipeFiles(model.kind)) if (!(await cache.match(u))) urls.push(u);
    for (const url of urls) {
      const res = await fetch(url, { mode: 'cors' });
      if (!res.ok) throw new Error(`Download failed (${res.status})`);
      await cache.put(url, res);
      done++;
      onPct?.(Math.round((done / urls.length) * 100));
    }
    notifyModelsChanged();
    return;
  }
  if (model.kind === 'speech') {
    const { preloadWhisper } = await import('./whisperService');
    await preloadWhisper(onPct);
  } else {
    const { preloadTranslator } = await import('./translationService');
    await preloadTranslator(model.id.slice('translate:'.length), onPct);
  }
  if (!(await isDownloaded(model))) throw new Error('The download didn’t finish. Try again.');
}

/** Free memory and delete the stored files. */
export async function deleteModel(model: ModelInfo): Promise<void> {
  if (model.kind === 'speech') (await import('./whisperService')).releaseWhisper();
  if (model.kind === 'translation') await (await import('./translationService')).releaseTranslator();
  if (model.kind === 'face') (await import('./faceTracker')).releaseFaceDetector();
  if (model.kind === 'object') (await import('./subjectTracker')).releaseObjectDetector();
  if (model.kind === 'vision') await (await import('./visionService')).releaseVision();
  if (model.kind === 'voice') { await (await import('./ttsService')).deleteVoice(model.voiceId!); notifyModelsChanged(); return; }
  if (!hasCaches()) return;
  if (model.kind === 'sound') (await import('./clipSignals')).releaseSoundClassifier();
  const ours = isMediapipe(model.kind);
  const cache = await caches.open(ours ? MODELS_CACHE : TRANSFORMERS_CACHE);
  for (const req of await cache.keys()) {
    // Deleting subject tracking keeps the shared engine that face detection also uses.
    const match = model.kind === 'face' ? FACE_FILES.includes(req.url) : model.kind === 'object' ? req.url === OBJECT_MODEL_URL
      : model.kind === 'sound' ? SOUND_FILES.includes(req.url) : req.url.includes(`/${model.repo}/`);
    if (match) await cache.delete(req);
  }
  notifyModelsChanged();
}

// ─── Change notifications (so every Download button updates together) ────

const listeners = new Set<() => void>();
export function onModelsChanged(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }
export function notifyModelsChanged(): void { for (const fn of listeners) fn(); }

/**
 * Point a transformers.js copy at the browser cache only. `allowDownload`
 * is true just for the duration of an explicit download.
 */
export function configureTransformers(env: { allowRemoteModels: boolean; allowLocalModels: boolean; useBrowserCache: boolean }, allowDownload: boolean): void {
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  // transformers.js 4 refuses to load anything when local and remote are both
  // off, even from the browser cache. Callers check `requireModel` first, so the
  // files are already cached and are read from there; nothing is downloaded.
  void allowDownload;
  env.allowRemoteModels = true;
}
