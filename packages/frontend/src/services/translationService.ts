/**
 * On-device caption translation with small Opus-MT models (MarianMT, ONNX,
 * via transformers.js). One model per language pair, about 113 MB quantized
 * (encoder ~53 MB + decoder ~60 MB), downloaded once and cached by the
 * browser. Nothing is sent to a server.
 *
 * Captions are translated a sentence at a time (better grammar than line by
 * line), then the translated sentence is split back across the original
 * caption lines in proportion to their length, so every line keeps its
 * original timing.
 */

import type { ClipData, SubtitleEntry } from '@/types';
import { yieldToBrowser } from './performanceProfile';

/** Languages the captions can be translated INTO from English (Latin and
 *  Cyrillic scripts, which the caption fonts render). Hindi was tested and
 *  left out: the small model's output was not usable. */
export const TRANSLATE_TARGETS: Array<{ code: string; name: string }> = [
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'ro', name: 'Romanian' },
  { code: 'sv', name: 'Swedish' },
  { code: 'da', name: 'Danish' },
  { code: 'fi', name: 'Finnish' },
  { code: 'hu', name: 'Hungarian' },
  { code: 'cs', name: 'Czech' },
  { code: 'id', name: 'Indonesian' },
  { code: 'vi', name: 'Vietnamese' },
  { code: 'ru', name: 'Russian' },
  { code: 'uk', name: 'Ukrainian' },
];

/** Spoken languages that can be translated INTO English. */
export const TRANSLATE_SOURCES: Array<{ code: string; name: string; model: string }> = [
  { code: 'es', name: 'Spanish', model: 'es-en' },
  { code: 'fr', name: 'French', model: 'fr-en' },
  { code: 'de', name: 'German', model: 'de-en' },
  { code: 'it', name: 'Italian', model: 'it-en' },
  { code: 'nl', name: 'Dutch', model: 'nl-en' },
  { code: 'ru', name: 'Russian', model: 'ru-en' },
  { code: 'uk', name: 'Ukrainian', model: 'uk-en' },
  { code: 'hi', name: 'Hindi', model: 'hi-en' },
  { code: 'ar', name: 'Arabic', model: 'ar-en' },
  { code: 'tr', name: 'Turkish', model: 'tr-en' },
  { code: 'pl', name: 'Polish', model: 'pl-en' },
  { code: 'id', name: 'Indonesian', model: 'id-en' },
  { code: 'vi', name: 'Vietnamese', model: 'vi-en' },
  { code: 'ja', name: 'Japanese', model: 'ja-en' },
  { code: 'ko', name: 'Korean', model: 'ko-en' },
  { code: 'zh', name: 'Chinese', model: 'zh-en' },
  { code: 'other', name: 'Another language', model: 'mul-en' },
];

export const MODEL_SIZE_MB = 113;

export function languageName(code: string): string {
  if (code === 'en') return 'English';
  return TRANSLATE_TARGETS.find((l) => l.code === code)?.name ?? code;
}

type Translator = ((texts: string[], opts?: Record<string, unknown>) => Promise<Array<{ translation_text: string }>>)
  & { dispose?: () => Promise<void> };

let loaded: { pair: string; translator: Promise<Translator> } | null = null;

/** The model pair for a translation direction ("en-es", "es-en", "mul-en"). */
export function pairFor(from: string, to: string): string {
  return from === 'en' ? `en-${to}` : TRANSLATE_SOURCES.find((s) => s.code === from)?.model ?? 'mul-en';
}

/** Human label for a pair: "English → Spanish". */
export function pairLabel(pair: string): string {
  const [a, b] = pair.split('-');
  const name = (c: string) => c === 'en' ? 'English' : c === 'mul' ? 'any language'
    : TRANSLATE_TARGETS.find((l) => l.code === c)?.name ?? TRANSLATE_SOURCES.find((l) => l.code === c)?.name ?? c;
  return `${name(a)} → ${name(b)}`;
}

/** Download one pair (explicit user action), then free it again. */
export async function preloadTranslator(pair: string, onPct?: (pct: number) => void): Promise<void> {
  await releaseTranslator();
  await getTranslator(pair, onPct, true);
  await releaseTranslator();
  (await import('./modelManager')).notifyModelsChanged();
}

async function getTranslator(pair: string, onPct?: (pct: number) => void, allowDownload = false): Promise<Translator> {
  if (loaded?.pair === pair) return loaded.translator;
  const mm = await import('./modelManager');
  const info = mm.translationModel(pair, pairLabel(pair));
  if (!allowDownload) await mm.requireModel(info);
  await releaseTranslator();
  // Whisper and a translator together are ~200 MB+ of weights; free Whisper first.
  try { (await import('./whisperService')).releaseWhisper?.(); } catch { /* not loaded */ }
  const translator = (async () => {
    // transformers.js 3.x: its stable ONNX Runtime loads these Marian models;
    // the 4.x pre-release runtime used for Whisper rejects them.
    const { pipeline, env } = await import('transformers-v3');
    // transformers.js 3.x refuses to start with remote loading switched off,
    // even when every file is cached. The gate for this copy is the
    // requireModel() check above: outside an explicit download, a model that
    // isn't completely on this computer never reaches pipeline().
    mm.configureTransformers(env as never, true);
    const files = new Map<string, { loaded: number; total: number }>();
    const progress_callback = (p: { status?: string; loaded?: number; total?: number; file?: string }) => {
      if (p.status === 'progress' && p.file && p.total) {
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
        let l = 0, t = 0;
        for (const f of files.values()) { l += f.loaded; t += f.total; }
        onPct?.(Math.min(99, Math.round((l / Math.max(t, 1)) * 100)));
      }
    };
    try {
      return await (pipeline('translation', `Xenova/opus-mt-${pair}`, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback,
      } as Record<string, unknown>) as unknown as Promise<Translator>);
    } finally {
      /* remote stays allowed for this copy; see above */
    }
  })();
  loaded = { pair, translator };
  translator.catch(() => { if (loaded?.translator === translator) loaded = null; });
  return translator;
}

export async function releaseTranslator(): Promise<void> {
  const prev = loaded;
  loaded = null;
  if (prev) {
    try { await (await prev.translator).dispose?.(); } catch { /* already gone */ }
  }
}

/** Group caption lines into sentences (max 6 lines) for better translations. */
function sentenceGroups(entries: SubtitleEntry[]): number[][] {
  const groups: number[][] = [];
  let cur: number[] = [];
  entries.forEach((e, i) => {
    cur.push(i);
    if (/[.!?…]["')\]]?\s*$/.test(e.text.trim()) || cur.length >= 6) { groups.push(cur); cur = []; }
  });
  if (cur.length) groups.push(cur);
  return groups;
}

/** Split a translated sentence back over lines, in proportion to their source length. */
export function splitAcross(translated: string, sourceLines: string[]): string[] {
  const words = translated.trim().split(/\s+/).filter(Boolean);
  const n = words.length;
  const L = sourceLines.length;
  if (L <= 1) return [words.join(' ')];
  const weights = sourceLines.map((l) => Math.max(1, l.trim().length));
  const total = weights.reduce((a, b) => a + b, 0);
  const out: string[] = [];
  let used = 0;
  let acc = 0;
  for (let i = 0; i < L; i++) {
    acc += weights[i];
    let end: number;
    if (i === L - 1) end = n;
    else {
      const left = L - i - 1; // lines still to fill after this one
      const minEnd = n - used > left ? used + 1 : used;       // this line gets a word if there are spares
      const maxEnd = Math.max(minEnd, n - left);              // leave one word for each later line
      end = Math.min(maxEnd, Math.max(minEnd, Math.round((acc / total) * n)));
    }
    out.push(words.slice(used, end).join(' '));
    used = end;
  }
  return out;
}

export interface TranslateProgress { stage: 'model' | 'translate'; pct: number; detail: string }

/**
 * Translate the captions of `clips`. `from` is the spoken language ('en' or a
 * TRANSLATE_SOURCES code), `to` the target ('en' or a TRANSLATE_TARGETS code).
 * Returns per-clip translated lines aligned 1:1 with each clip's entries.
 */
export async function translateClips(opts: {
  clips: ClipData[];
  from: string;
  to: string;
  signal?: AbortSignal;
  onProgress?: (p: TranslateProgress) => void;
}): Promise<Record<string, string[]>> {
  const { clips, from, to, signal, onProgress } = opts;
  const pair = pairFor(from, to);
  if (from !== 'en' && to !== 'en') throw new Error('Only translation from or to English is available.');

  onProgress?.({ stage: 'model', pct: 0, detail: `Downloading the ${languageName(to)} model` });
  const translator = await getTranslator(pair, (pct) => onProgress?.({ stage: 'model', pct: Math.round(pct * 0.3), detail: `Downloading the ${languageName(to)} model (${pct}%)` }));

  const result: Record<string, string[]> = {};
  const totalLines = clips.reduce((n, c) => n + c.entries.length, 0) || 1;
  let doneLines = 0;
  for (const clip of clips) {
    signal?.throwIfAborted();
    const lines = new Array<string>(clip.entries.length).fill('');
    const groups = sentenceGroups(clip.entries);
    // Small batches keep memory flat on low-end laptops.
    for (let g = 0; g < groups.length; g += 4) {
      signal?.throwIfAborted();
      const batch = groups.slice(g, g + 4);
      const texts = batch.map((idx) => idx.map((i) => clip.entries[i].text.trim()).join(' '));
      const out = await translator(texts, { max_new_tokens: 256 });
      batch.forEach((idx, k) => {
        const parts = splitAcross(out[k]?.translation_text ?? '', idx.map((i) => clip.entries[i].text));
        idx.forEach((entryIdx, j) => { lines[entryIdx] = parts[j] || ''; });
        doneLines += idx.length;
      });
      onProgress?.({ stage: 'translate', pct: 30 + Math.round((doneLines / totalLines) * 70), detail: `Translating captions (${Math.min(doneLines, totalLines)}/${totalLines} lines)` });
      await yieldToBrowser();
    }
    result[clip.clip_id] = lines;
  }
  return result;
}
