/**
 * Every local AI model OpenClip can use, its speed/accuracy trade-offs,
 * hardware-based recommendations, and model profiles.
 *
 * Nothing downloads until the user explicitly triggers a download (via a
 * Download button or the first transcription run). Models live in browser
 * Cache Storage ("transformers-cache" for Hugging Face ONNX models and
 * "openclip-models" for MediaPipe models) and can be deleted any time.
 */

export type ModelKind = 'speech' | 'translation' | 'face' | 'object' | 'vision' | 'voice' | 'sound';
export type HardwareTier = 'low' | 'balanced' | 'high';

export interface ModelInfo {
  id: string;
  kind: ModelKind;
  name: string;
  purpose: string;
  sizeMB: number;
  /** Hugging Face repo for transformers.js models. */
  repo?: string;
  /** Quantization dtype for transformers.js models (default 'q8'). */
  dtype?: 'q8' | 'q4';
  /** MediaPipe TFLite URL for object/sound models. */
  url?: string;
  /** Files that make the model complete (repo-relative for HF models). Defaults to the encoder/decoder q8 set. */
  files?: string[];
  /** Voice id for text-to-speech voices. */
  voiceId?: string;
  /** Heavy: show an extra note before downloading. */
  heavy?: boolean;
  /** English-only model (smaller and faster than multilingual equivalents). */
  englishOnly?: boolean;
  speed?: 'very-fast' | 'fast' | 'medium' | 'slow';
  accuracy?: 'basic' | 'good' | 'high' | 'best';
  /** Lowest hardware tier where this model runs comfortably. */
  minTier?: HardwareTier;
}

export interface HardwareInfo {
  cores: number;
  memoryGb: number | null;
  hasWebGPU: boolean;
  gpuName: string | null;
  tier: HardwareTier;
}

export interface ModelProfile {
  id: string;
  name: string;
  tagline: string;
  englishOnly: boolean;
  speechId: string;
  objectId: string;
  visionId: string;
  /** Core models downloaded when setting up this profile (speech + face). */
  coreIds: string[];
  recommendedFor?: HardwareTier[];
}

const HF = 'https://huggingface.co';
const TRANSFORMERS_CACHE = 'transformers-cache';
export const MODELS_CACHE = 'openclip-models';

const REQUIRED_Q8_FILES = ['config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'];
const REQUIRED_Q4_FILES = ['config.json', 'onnx/encoder_model_q4.onnx', 'onnx/decoder_model_merged_q4.onnx'];
const FLORENCE_FILES = [
  'config.json',
  'onnx/embed_tokens_quantized.onnx',
  'onnx/vision_encoder_q4.onnx',
  'onnx/encoder_model_q4.onnx',
  'onnx/decoder_model_merged_q4.onnx',
];

export const FACE_WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
export const FACE_FILES = [`${FACE_WASM_BASE}/vision_wasm_internal.js`, `${FACE_WASM_BASE}/vision_wasm_internal.wasm`];

// ─── Speech-to-text models (English-only + Multilingual) ─────────────────────

export const SPEECH_MODELS: ModelInfo[] = [
  {
    id: 'whisper-tiny-en',
    kind: 'speech',
    name: 'Whisper Tiny (English)',
    repo: 'onnx-community/whisper-tiny.en_timestamped',
    dtype: 'q8',
    sizeMB: 45,
    englishOnly: true,
    speed: 'very-fast',
    accuracy: 'basic',
    minTier: 'low',
    purpose: 'Smallest and fastest for English clips. Best on older laptops; occasional mistakes on fast or noisy speech.',
  },
  {
    id: 'whisper-base-en',
    kind: 'speech',
    name: 'Whisper Base (English)',
    repo: 'onnx-community/whisper-base.en_timestamped',
    dtype: 'q8',
    sizeMB: 78,
    englishOnly: true,
    speed: 'fast',
    accuracy: 'good',
    minTier: 'low',
    purpose: 'Fast and sharp for English videos — noticeably more accurate than multilingual Base at a smaller size.',
  },
  {
    id: 'whisper-small-en',
    kind: 'speech',
    name: 'Whisper Small (English)',
    repo: 'onnx-community/whisper-small.en_timestamped',
    dtype: 'q8',
    sizeMB: 250,
    englishOnly: true,
    speed: 'medium',
    accuracy: 'high',
    minTier: 'balanced',
    purpose: 'High-accuracy English transcription with clean punctuation and names. Slower without WebGPU.',
  },
  {
    id: 'whisper-tiny',
    kind: 'speech',
    name: 'Whisper Tiny (99 languages)',
    repo: 'onnx-community/whisper-tiny_timestamped',
    dtype: 'q8',
    sizeMB: 48,
    englishOnly: false,
    speed: 'very-fast',
    accuracy: 'basic',
    minTier: 'low',
    purpose: 'Fastest option when your video is not in English. Lighter accuracy on heavy accents.',
  },
  {
    id: 'whisper-base',
    kind: 'speech',
    name: 'Whisper Base (99 languages)',
    repo: 'onnx-community/whisper-base_timestamped',
    dtype: 'q8',
    sizeMB: 80,
    englishOnly: false,
    speed: 'fast',
    accuracy: 'good',
    minTier: 'low',
    purpose: 'Balanced everyday model supporting 99 languages with word-level timestamps.',
  },
  {
    id: 'whisper-small',
    kind: 'speech',
    name: 'Whisper Small (99 languages)',
    repo: 'onnx-community/whisper-small_timestamped',
    dtype: 'q8',
    sizeMB: 255,
    englishOnly: false,
    speed: 'medium',
    accuracy: 'high',
    minTier: 'balanced',
    purpose: 'More accurate captions across 99 languages; larger download and slower on CPU.',
  },
  {
    id: 'whisper-large-v3-turbo',
    kind: 'speech',
    name: 'Whisper Large v3 Turbo (99 languages)',
    repo: 'onnx-community/whisper-large-v3-turbo_timestamped',
    dtype: 'q4',
    files: REQUIRED_Q4_FILES,
    sizeMB: 620,
    heavy: true,
    englishOnly: false,
    speed: 'slow',
    accuracy: 'best',
    minTier: 'high',
    purpose: 'Highest accuracy across 99 languages. Heavy download; recommended for WebGPU machines with 16+ GB RAM.',
  },
];

// ─── Face, Subject, Sound & Vision models ────────────────────────────────────

export const FACE_MODEL: ModelInfo = {
  id: 'face',
  kind: 'face',
  name: 'Face detection (BlazeFace)',
  sizeMB: 3,
  speed: 'very-fast',
  accuracy: 'high',
  minTier: 'low',
  purpose: 'Keeps the speaker centered, powers rapid face-lock tracking, and drives automatic multi-person layouts.',
};

export const OBJECT_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';
export const OBJECT_MODEL_LITE2_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/int8/latest/efficientdet_lite2.tflite';

export const OBJECT_MODELS: ModelInfo[] = [
  {
    id: 'object-lite0',
    kind: 'object',
    name: 'Subject tracking · Fast (EfficientDet Lite0)',
    url: OBJECT_MODEL_URL,
    sizeMB: 5,
    speed: 'very-fast',
    accuracy: 'good',
    minTier: 'low',
    purpose: 'Follows a person, pet, or object when no face is visible. Very fast on any computer.',
  },
  {
    id: 'object-lite2',
    kind: 'object',
    name: 'Subject tracking · Accurate (EfficientDet Lite2)',
    url: OBJECT_MODEL_LITE2_URL,
    sizeMB: 7,
    speed: 'fast',
    accuracy: 'high',
    minTier: 'balanced',
    purpose: 'Sharper detection for small or fast-moving subjects; slightly heavier than Lite0.',
  },
];

const SOUND_WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@0.10.35/wasm';
export const SOUND_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite';
export const SOUND_FILES = [`${SOUND_WASM_BASE}/audio_wasm_internal.js`, `${SOUND_WASM_BASE}/audio_wasm_internal.wasm`, SOUND_MODEL_URL];

export const SOUND_MODEL: ModelInfo = {
  id: 'sound',
  kind: 'sound',
  name: 'Sound detection (YAMNet)',
  sizeMB: 11,
  speed: 'fast',
  accuracy: 'good',
  minTier: 'low',
  purpose: 'Hears laughter, applause, and cheering so clips can be ranked by audience reaction.',
};

export const VISION_MODELS: ModelInfo[] = [
  {
    id: 'vision-base',
    kind: 'vision',
    name: 'Visual understanding · Base (Florence-2 Base)',
    repo: 'onnx-community/Florence-2-base-ft',
    sizeMB: 215,
    heavy: true,
    speed: 'medium',
    accuracy: 'good',
    minTier: 'balanced',
    files: FLORENCE_FILES,
    purpose: 'Describes what is on screen for gaming, vlogs, and demos (~10–25 s per frame on a laptop).',
  },
  {
    id: 'vision-large',
    kind: 'vision',
    name: 'Visual understanding · Large (Florence-2 Large)',
    repo: 'onnx-community/Florence-2-large-ft',
    sizeMB: 480,
    heavy: true,
    speed: 'slow',
    accuracy: 'best',
    minTier: 'high',
    files: FLORENCE_FILES,
    purpose: 'Richer, more accurate frame descriptions for visual-heavy videos. Heavy and slow on CPU.',
  },
];

/** Default exports kept for existing imports (callers that need the user's pick use getSelected*Model). */
export const SPEECH_MODEL: ModelInfo = SPEECH_MODELS[1]; // Whisper Base (English)
export const OBJECT_MODEL: ModelInfo = OBJECT_MODELS[0];
export const VISION_MODEL: ModelInfo = VISION_MODELS[0];

export const ALL_CORE_MODELS: ModelInfo[] = [
  ...SPEECH_MODELS,
  FACE_MODEL,
  SOUND_MODEL,
  ...OBJECT_MODELS,
  ...VISION_MODELS,
];

export function findCoreModel(id: string): ModelInfo | undefined {
  return ALL_CORE_MODELS.find((m) => m.id === id);
}

// ─── Profiles & hardware-based recommendations ───────────────────────────────

export const MODEL_PROFILES: ModelProfile[] = [
  {
    id: 'fast-en',
    name: 'Fast · English only',
    tagline: 'Smallest & quickest setup for English clips on laptops and low-RAM computers.',
    englishOnly: true,
    speechId: 'whisper-tiny-en',
    objectId: 'object-lite0',
    visionId: 'vision-base',
    coreIds: ['whisper-tiny-en', 'face'],
    recommendedFor: ['low'],
  },
  {
    id: 'balanced-en',
    name: 'Balanced · English only',
    tagline: 'Best everyday mix of speed and accuracy for English videos.',
    englishOnly: true,
    speechId: 'whisper-base-en',
    objectId: 'object-lite0',
    visionId: 'vision-base',
    coreIds: ['whisper-base-en', 'face'],
    recommendedFor: ['balanced'],
  },
  {
    id: 'accurate-en',
    name: 'Accurate · English only',
    tagline: 'Sharper English captions and tracking for strong desktops and WebGPU machines.',
    englishOnly: true,
    speechId: 'whisper-small-en',
    objectId: 'object-lite2',
    visionId: 'vision-large',
    coreIds: ['whisper-small-en', 'face'],
    recommendedFor: ['high'],
  },
  {
    id: 'balanced-multi',
    name: 'Balanced · All languages',
    tagline: 'Solid speed and accuracy across 99 languages.',
    englishOnly: false,
    speechId: 'whisper-base',
    objectId: 'object-lite0',
    visionId: 'vision-base',
    coreIds: ['whisper-base', 'face'],
  },
  {
    id: 'accurate-multi',
    name: 'Max accuracy · All languages',
    tagline: 'Whisper Large v3 Turbo + high-accuracy tracking across 99 languages. Heavy.',
    englishOnly: false,
    speechId: 'whisper-large-v3-turbo',
    objectId: 'object-lite2',
    visionId: 'vision-large',
    coreIds: ['whisper-large-v3-turbo', 'face'],
  },
];

/** Classify hardware into low / balanced / high tier (pure, unit-testable). */
export function classifyHardwareTier(hw: { cores: number; memoryGb: number | null; hasWebGPU: boolean }): HardwareTier {
  if (hw.cores <= 4 || (hw.memoryGb !== null && hw.memoryGb <= 4)) return 'low';
  if (
    (hw.hasWebGPU && hw.cores >= 8 && (hw.memoryGb === null || hw.memoryGb >= 8))
    || (hw.cores >= 12 && (hw.memoryGb === null || hw.memoryGb >= 16))
  ) {
    return 'high';
  }
  return 'balanced';
}

/** Instant hardware estimate from navigator properties. */
export function detectHardwareSync(): HardwareInfo {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { deviceMemory?: number; gpu?: unknown })
    : null;
  const cores = nav?.hardwareConcurrency ?? 4;
  const memoryGb = typeof nav?.deviceMemory === 'number' && nav.deviceMemory > 0 ? nav.deviceMemory : null;
  const hasWebGPU = !!nav?.gpu;
  return { cores, memoryGb, hasWebGPU, gpuName: null, tier: classifyHardwareTier({ cores, memoryGb, hasWebGPU }) };
}

/** Async hardware probe (also checks WebGPU adapter details when supported). */
export async function detectHardware(): Promise<HardwareInfo> {
  const base = detectHardwareSync();
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<{ info?: { description?: string; vendor?: string; architecture?: string } } | null> } }).gpu;
    if (gpu?.requestAdapter) {
      const adapter = await gpu.requestAdapter();
      if (!adapter) {
        return { ...base, hasWebGPU: false, tier: classifyHardwareTier({ cores: base.cores, memoryGb: base.memoryGb, hasWebGPU: false }) };
      }
      const info = adapter.info;
      const gpuName = [info?.description, info?.vendor, info?.architecture].find((s) => s && s.trim()) ?? 'WebGPU graphics';
      return { ...base, hasWebGPU: true, gpuName, tier: classifyHardwareTier({ cores: base.cores, memoryGb: base.memoryGb, hasWebGPU: true }) };
    }
  } catch { /* keep sync estimate */ }
  return base;
}

/** Hardware-matched default profile id. */
export function recommendedProfileId(hw: Pick<HardwareInfo, 'tier'>): string {
  return hw.tier === 'low' ? 'fast-en' : hw.tier === 'high' ? 'accurate-en' : 'balanced-en';
}

const TIER_RANK: Record<HardwareTier, number> = { low: 0, balanced: 1, high: 2 };

/** True when this individual model is the hardware-recommended pick in its category. */
export function isModelRecommended(model: ModelInfo, hw: Pick<HardwareInfo, 'tier'>): boolean {
  const prof = MODEL_PROFILES.find((p) => p.id === recommendedProfileId(hw));
  if (!prof) return false;
  return model.id === prof.speechId || model.id === prof.objectId || model.id === prof.visionId || model.id === FACE_MODEL.id;
}

/** True when this model may feel slow on the current hardware. */
export function isModelHeavyForHardware(model: ModelInfo, hw: Pick<HardwareInfo, 'tier'>): boolean {
  return !!model.minTier && TIER_RANK[model.minTier] > TIER_RANK[hw.tier];
}

// ─── User's active model choices (persisted in localStorage) ────────────────

const SPEECH_KEY = 'openclip_selected_speech_model';
const OBJECT_KEY = 'openclip_selected_object_model';
const VISION_KEY = 'openclip_selected_vision_model';

function readPref(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writePref(key: string, val: string): void {
  try { localStorage.setItem(key, val); } catch { /* storage blocked */ }
}

export function getSelectedSpeechModel(): ModelInfo {
  const saved = readPref(SPEECH_KEY);
  if (saved) {
    const found = SPEECH_MODELS.find((m) => m.id === saved);
    if (found) return found;
  }
  const rec = MODEL_PROFILES.find((p) => p.id === recommendedProfileId(detectHardwareSync()));
  return SPEECH_MODELS.find((m) => m.id === rec?.speechId) ?? SPEECH_MODEL;
}

export function setSelectedSpeechModel(id: string): void {
  if (!SPEECH_MODELS.some((m) => m.id === id)) return;
  writePref(SPEECH_KEY, id);
  notifyModelsChanged();
}

export function getSelectedObjectModel(): ModelInfo {
  const saved = readPref(OBJECT_KEY);
  return OBJECT_MODELS.find((m) => m.id === saved) ?? OBJECT_MODELS[0];
}

export function setSelectedObjectModel(id: string): void {
  if (!OBJECT_MODELS.some((m) => m.id === id)) return;
  writePref(OBJECT_KEY, id);
  notifyModelsChanged();
}

export function getSelectedVisionModel(): ModelInfo {
  const saved = readPref(VISION_KEY);
  return VISION_MODELS.find((m) => m.id === saved) ?? VISION_MODELS[0];
}

export function setSelectedVisionModel(id: string): void {
  if (!VISION_MODELS.some((m) => m.id === id)) return;
  writePref(VISION_KEY, id);
  notifyModelsChanged();
}

export function applyModelProfile(profileId: string): ModelProfile | null {
  const p = MODEL_PROFILES.find((x) => x.id === profileId);
  if (!p) return null;
  writePref(SPEECH_KEY, p.speechId);
  writePref(OBJECT_KEY, p.objectId);
  writePref(VISION_KEY, p.visionId);
  notifyModelsChanged();
  return p;
}

export function getActiveProfileId(): string | 'custom' {
  const s = getSelectedSpeechModel().id;
  const o = getSelectedObjectModel().id;
  const v = getSelectedVisionModel().id;
  const match = MODEL_PROFILES.find((p) => p.speechId === s && p.objectId === o && p.visionId === v);
  return match?.id ?? 'custom';
}

// ─── Storage helpers (Cache Storage inspection, download & delete) ───────────

function mediapipeFilesFor(model: ModelInfo): string[] {
  if (model.kind === 'face') return FACE_FILES;
  if (model.kind === 'object') return [...FACE_FILES, model.url ?? OBJECT_MODEL_URL];
  return SOUND_FILES;
}
const isMediapipe = (kind: ModelKind) => kind === 'face' || kind === 'object' || kind === 'sound';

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

function requiredFilesFor(model: ModelInfo): string[] {
  if (model.files) return model.files;
  return model.dtype === 'q4' ? REQUIRED_Q4_FILES : REQUIRED_Q8_FILES;
}

export async function isDownloaded(model: ModelInfo): Promise<boolean> {
  if (!hasCaches()) return false;
  if (model.kind === 'voice') {
    const { storedVoices } = await import('./ttsService');
    return (await storedVoices()).includes(model.voiceId!);
  }
  if (isMediapipe(model.kind)) {
    const cache = await caches.open(MODELS_CACHE);
    for (const url of mediapipeFilesFor(model)) if (!(await cache.match(url))) return false;
    return true;
  }
  const cache = await caches.open(TRANSFORMERS_CACHE);
  for (const f of requiredFilesFor(model)) {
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
  if (model.kind === 'voice') return Math.round(model.sizeMB * 1024 * 1024);
  const cache = await caches.open(isMediapipe(model.kind) ? MODELS_CACHE : TRANSFORMERS_CACHE);
  const urls = isMediapipe(model.kind)
    ? (model.kind === 'object' ? [model.url ?? OBJECT_MODEL_URL] : mediapipeFilesFor(model))
    : null;
  let total = 0;
  for (const req of await cache.keys()) {
    const hit = urls ? urls.includes(req.url) : (!!model.repo && req.url.includes(`/${model.repo}/`));
    if (hit) {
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

/** Every model currently downloaded on this computer, with approximate stored bytes. */
export async function listDownloadedModels(): Promise<Array<{ model: ModelInfo; bytes: number }>> {
  const out: Array<{ model: ModelInfo; bytes: number }> = [];
  for (const model of ALL_CORE_MODELS) {
    if (await isDownloaded(model)) {
      const bytes = await storedBytes(model);
      out.push({ model, bytes: bytes || Math.round(model.sizeMB * 1024 * 1024) });
    }
  }
  try {
    const { pairLabel } = await import('./translationService');
    for (const pair of await storedTranslationPairs()) {
      const model = translationModel(pair, pairLabel(pair));
      const bytes = await storedBytes(model);
      out.push({ model, bytes: bytes || Math.round(model.sizeMB * 1024 * 1024) });
    }
  } catch { /* ignore */ }
  try {
    const { VOICES, storedVoices } = await import('./ttsService');
    const have = new Set(await storedVoices());
    for (const v of VOICES) {
      if (have.has(v.id)) {
        const model = voiceModel(v.id, v.name, v.sizeMB);
        out.push({ model, bytes: Math.round(v.sizeMB * 1024 * 1024) });
      }
    }
  } catch { /* ignore */ }
  return out;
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
    await preloadVision(onPct, model);
    if (!(await isDownloaded(model))) throw new Error('The download didn’t finish. Try again.');
    notifyModelsChanged();
    return;
  }
  if (isMediapipe(model.kind)) {
    const cache = await caches.open(MODELS_CACHE);
    let done = 0;
    const urls: string[] = [];
    for (const u of mediapipeFilesFor(model)) if (!(await cache.match(u))) urls.push(u);
    if (!urls.length) { onPct?.(100); notifyModelsChanged(); return; }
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
    await preloadWhisper(onPct, model);
  } else {
    const { preloadTranslator } = await import('./translationService');
    await preloadTranslator(model.id.slice('translate:'.length), onPct);
  }
  if (!(await isDownloaded(model))) throw new Error('The download didn’t finish. Try again.');
  notifyModelsChanged();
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
    // Deleting subject tracking keeps the shared WASM engine that face detection also uses.
    const match = model.kind === 'face'
      ? FACE_FILES.includes(req.url)
      : model.kind === 'object'
        ? req.url === (model.url ?? OBJECT_MODEL_URL)
        : model.kind === 'sound'
          ? SOUND_FILES.includes(req.url)
          : !!model.repo && req.url.includes(`/${model.repo}/`);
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
  void allowDownload;
  env.allowRemoteModels = true;
}
