/**
 * Visual understanding (heavy, optional): Florence-2 base describes sampled
 * frames of the video, and those notes go into the clip-finding prompt so
 * the chatbot can pick moments where the picture matters (gaming, vlogs,
 * sports, demos), not only the words.
 *
 * About 215 MB (quantized) and roughly 10–25 seconds per frame on a laptop,
 * so the sampling interval is the user's choice and the job is cancellable.
 */

import type { ModelInfo } from './modelManager';

const DTYPE = { embed_tokens: 'q8', vision_encoder: 'q4', encoder_model: 'q4', decoder_model_merged: 'q4' };

type Loaded = {
  model: { generate: (o: Record<string, unknown>) => Promise<unknown>; dispose?: () => Promise<void> };
  processor: { construct_prompts: (t: string) => unknown; post_process_generation: (text: string, task: string, size: unknown) => Record<string, string> } & ((img: unknown, p: unknown) => Promise<Record<string, unknown>>);
  tokenizer: { batch_decode: (ids: unknown, o: Record<string, unknown>) => string[] };
  RawImage: { fromBlob: (b: Blob) => Promise<{ size: unknown }> };
};

let loaded: Promise<Loaded> | null = null;
let loadedVisionId: string | null = null;

async function load(allowDownload: boolean, onPct?: (pct: number) => void, targetModel?: ModelInfo): Promise<Loaded> {
  const mm = await import('./modelManager');
  const target = targetModel ?? mm.getSelectedVisionModel();
  if (loaded && loadedVisionId !== target.id) await releaseVision();
  if (!loaded) {
    loadedVisionId = target.id;
    loaded = (async () => {
      if (!allowDownload) await mm.requireModel(target);
      // Drop the other big models first: this one needs the memory.
      try { (await import('./whisperService')).releaseWhisper(); } catch { /* not loaded */ }
      try { await (await import('./translationService')).releaseTranslator(); } catch { /* not loaded */ }
      const T = await import('transformers-v3');
      const repo = target.repo ?? 'onnx-community/Florence-2-base-ft';
      const files = new Map<string, { l: number; t: number }>();
      const progress_callback = (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status === 'progress' && p.file && p.total) {
          files.set(p.file, { l: p.loaded ?? 0, t: p.total });
          let l = 0, t = 0;
          for (const f of files.values()) { l += f.l; t += f.t; }
          onPct?.(Math.min(99, Math.round((l / Math.max(t, 1)) * 100)));
        }
      };
      const model = await T.Florence2ForConditionalGeneration.from_pretrained(repo, { device: 'wasm', dtype: DTYPE, progress_callback } as never);
      const processor = await T.AutoProcessor.from_pretrained(repo);
      const tokenizer = await T.AutoTokenizer.from_pretrained(repo);
      return { model, processor, tokenizer, RawImage: T.RawImage } as unknown as Loaded;
    })();
    loaded.catch(() => { loaded = null; loadedVisionId = null; });
  }
  return loaded;
}

export async function preloadVision(onPct?: (pct: number) => void, model?: ModelInfo): Promise<void> {
  await load(true, onPct, model);
  await releaseVision();
}

export async function releaseVision(): Promise<void> {
  const p = loaded;
  loaded = null;
  loadedVisionId = null;
  if (p) { try { await (await p).model.dispose?.(); } catch { /* gone */ } }
}

export interface VisualNote { t: number; text: string }

/** Describe one frame every `everySec` seconds. */
export async function describeVideo(opts: {
  videoOpfsId: string;
  durationSec: number;
  everySec: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}): Promise<VisualNote[]> {
  const { videoOpfsId, durationSec, everySec, signal, onProgress } = opts;
  const v = await load(false);
  const { opfsGetBlobUrl } = await import('./opfs');
  const url = await opfsGetBlobUrl(videoOpfsId);
  const video = document.createElement('video');
  video.muted = true;
  video.src = url;
  await new Promise<void>((res, rej) => { video.onloadedmetadata = () => res(); video.onerror = () => rej(new Error('video load failed')); });
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 768 / Math.max(video.videoWidth, 1));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext('2d')!;
  const times: number[] = [];
  for (let t = Math.min(2, durationSec / 2); t < durationSec; t += everySec) times.push(t);
  const notes: VisualNote[] = [];
  const TASK = '<MORE_DETAILED_CAPTION>';
  try {
    for (let i = 0; i < times.length; i++) {
      signal?.throwIfAborted();
      video.currentTime = times[i];
      await new Promise<void>((res) => { video.onseeked = () => res(); });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.85));
      const image = await v.RawImage.fromBlob(blob);
      const inputs = await v.processor(image, v.processor.construct_prompts(TASK));
      const ids = await v.model.generate({ ...inputs, max_new_tokens: 48 });
      const text = v.tokenizer.batch_decode(ids, { skip_special_tokens: false })[0];
      const caption = v.processor.post_process_generation(text, TASK, image.size)[TASK] ?? '';
      if (caption.trim()) notes.push({ t: times[i], text: caption.trim() });
      onProgress?.(i + 1, times.length);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  return notes;
}

/**
 * Online and optional: describe sampled frames with a free image-capable
 * model on OpenRouter (the user's key). Much faster than the local model:
 * many frames go in one request. Frames are sent to OpenRouter.
 */
export async function describeVideoOnline(opts: {
  videoOpfsId: string;
  durationSec: number;
  everySec: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ notes: VisualNote[]; model: string }> {
  const { videoOpfsId, durationSec, everySec, signal, onProgress } = opts;
  const or = await import('./openRouter');
  const vm = await or.resolveVisionModel();
  if (!vm) throw new Error('None of the free models can see images right now. Use the local model instead.');
  const { opfsGetBlobUrl } = await import('./opfs');
  const url = await opfsGetBlobUrl(videoOpfsId);
  const video = document.createElement('video');
  video.muted = true; video.src = url;
  await new Promise<void>((res, rej) => { video.onloadedmetadata = () => res(); video.onerror = () => rej(new Error('video load failed')); });
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 512 / Math.max(video.videoWidth, video.videoHeight, 1));
  canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext('2d')!;
  const times: number[] = [];
  for (let t = Math.min(2, durationSec / 2); t < durationSec; t += everySec) times.push(Math.round(t));
  // Keep each request a sensible size even when the model allows more.
  const batch = Math.max(1, Math.min(vm.maxImages, 60));
  const notes: VisualNote[] = [];
  let model = vm.id;
  try {
    for (let i = 0; i < times.length; i += batch) {
      signal?.throwIfAborted();
      const chunk = times.slice(i, i + batch);
      const parts: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [{
        type: 'text',
        text: `These are ${chunk.length} frames from one video, in order, taken at these seconds: ${chunk.join(', ')}.
For each frame write one short sentence about what is visible: people and what they're doing, objects, the setting, any text on screen, anything dramatic or funny.
Reply with ONLY a raw JSON array, no markdown: [{ "t": <seconds>, "text": "<sentence>" }]`,
      }];
      for (const t of chunk) {
        video.currentTime = t;
        await new Promise<void>((res) => { video.onseeked = () => res(); });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        parts.push({ type: 'image_url', image_url: { url: canvas.toDataURL('image/jpeg', 0.72) } });
      }
      const r = await or.chat([{ role: 'user', content: parts }], { model: vm.id, signal, temperature: 0.2 });
      model = r.model;
      const m = r.text.match(/\[[\s\S]*\]/);
      if (m) {
        try {
          for (const o of JSON.parse(m[0]) as Array<{ t?: unknown; text?: unknown }>) {
            const t = Number(o.t), text = String(o.text ?? '').trim();
            if (Number.isFinite(t) && text) notes.push({ t, text: text.slice(0, 200) });
          }
        } catch { /* skip a malformed batch */ }
      }
      onProgress?.(Math.min(i + batch, times.length), times.length);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  return { notes: notes.sort((a, b) => a.t - b.t), model };
}
