/**
 * Optional: call a free AI model through OpenRouter with the user's own key,
 * so clip finding can run with one click instead of copy and paste.
 *
 * - The key stays in this browser (Settings) and is sent only to
 *   openrouter.ai over HTTPS.
 * - Default model "openrouter/free" lets OpenRouter route to any free model.
 * - Free models are limited (about 20 requests a minute and 50 a day on a
 *   new account), so every feature here makes one request per action.
 */

import { useSettingsStore } from '@/stores/settingsStore';
import { rankModels, type FreeModelInfo, type RankedModel } from '@/lib/modelRanking';

export const OPENROUTER_FREE = 'openrouter/free';
const API = 'https://openrouter.ai/api/v1';

export type ChatPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string | ChatPart[] }

export class OpenRouterError extends Error {
  constructor(message: string, public status?: number) { super(message); this.name = 'OpenRouterError'; }
}

export function hasOpenRouter(): boolean {
  return !!useSettingsStore.getState().openrouterKey;
}

function friendlyError(status: number, detail: string): string {
  if (status === 401) return 'OpenRouter didn’t accept the key. Check it in Settings → AI chat.';
  if (status === 402) return 'This model needs credits. Pick a free model (or “Any free model”) in Settings → AI chat.';
  if (status === 429) return 'OpenRouter’s free limit was reached (about 50 requests a day on a new account). Try again later, or use copy and paste.';
  if (status === 408 || status === 504) return 'The model took too long. Try again or pick another free model.';
  if (status >= 500) return 'The free model is busy right now. Try again in a minute or pick another model.';
  return detail || `OpenRouter request failed (${status}).`;
}

/** The model a request will use: the chosen one, or the best-ranked free model. */
export async function resolveModel(): Promise<string> {
  const chosen = useSettingsStore.getState().openrouterModel;
  if (chosen) return chosen;
  try { return (await rankedFreeModels())[0]?.id ?? OPENROUTER_FREE; } catch { return OPENROUTER_FREE; }
}

async function request(model: string, messages: ChatMessage[], key: string, opts: { signal?: AbortSignal; temperature?: number; maxTokens?: number }) {
  const res = await fetch(`${API}/chat/completions`, {
    method: 'POST',
    signal: opts.signal,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'OpenClip', 'HTTP-Referer': location.origin },
    body: JSON.stringify({ model, messages, temperature: opts.temperature ?? 0.4, ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}) }),
  });
  let data: { choices?: Array<{ message?: { content?: string } }>; model?: string; error?: { message?: string; code?: number } } = {};
  try { data = await res.json(); } catch { /* non-JSON error page */ }
  if (!res.ok || data.error) {
    const status = data.error?.code ?? res.status;
    throw new OpenRouterError(friendlyError(status, data.error?.message ?? ''), status);
  }
  const text = data.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) throw new OpenRouterError('The model sent an empty reply. Try again or pick another free model.', 0);
  return { text, model: data.model ?? model };
}

/**
 * One chat completion. Uses the chosen (or best) free model; if that model is
 * busy, gone or returns nothing, tries once more with OpenRouter's own pick.
 */
export async function chat(messages: ChatMessage[], opts: { model?: string; signal?: AbortSignal; temperature?: number; maxTokens?: number } = {}): Promise<{ text: string; model: string; fellBack?: boolean }> {
  const { openrouterKey } = useSettingsStore.getState();
  if (!openrouterKey) throw new OpenRouterError('Add an OpenRouter key in Settings → AI chat first.');
  const model = opts.model ?? await resolveModel();
  try {
    return await request(model, messages, openrouterKey, opts);
  } catch (err) {
    const status = (err as OpenRouterError).status;
    const retryable = model !== OPENROUTER_FREE && (status === 0 || status === 404 || status === 408 || status === 429 || (status ?? 0) >= 500);
    if (!retryable || (err as Error).name === 'AbortError') throw err;
    const r = await request(OPENROUTER_FREE, messages, openrouterKey, opts);
    return { ...r, fellBack: true };
  }
}

let rankedCache: { at: number; list: RankedModel[] } | null = null;

/** Free text models OpenRouter currently lists (no key needed), best first. */
export async function rankedFreeModels(signal?: AbortSignal): Promise<RankedModel[]> {
  if (rankedCache && Date.now() - rankedCache.at < 30 * 60_000) return rankedCache.list;
  const res = await fetch(`${API}/models`, { signal });
  if (!res.ok) throw new OpenRouterError('Couldn’t load the model list.');
  const data = await res.json() as { data: Array<{
    id: string; name: string; context_length?: number; created?: number; supported_parameters?: string[];
    pricing?: { prompt?: string; completion?: string }; top_provider?: { max_completion_tokens?: number | null };
    architecture?: { input_modalities?: string[]; output_modalities?: string[] };
  }> };
  const free: FreeModelInfo[] = data.data
    .filter((m) => m.id.endsWith(':free') || (Number(m.pricing?.prompt) === 0 && Number(m.pricing?.completion) === 0))
    .map((m) => ({
      id: m.id, name: m.name.replace(/\s*\(free\)\s*$/i, ''), context: m.context_length ?? 0,
      maxOutput: m.top_provider?.max_completion_tokens ?? null, created: m.created ?? 0,
      json: !!m.supported_parameters?.some((p) => p === 'response_format' || p === 'structured_outputs'),
      reasoning: !!m.supported_parameters?.includes('reasoning'),
      textOnly: (m.architecture?.output_modalities ?? ['text']).every((x) => x === 'text') && (m.architecture?.input_modalities ?? ['text']).includes('text'),
      images: (m.architecture?.input_modalities ?? []).includes('image'),
    }));
  const list = rankModels(free);
  rankedCache = { at: Date.now(), list };
  return list;
}

/** Cheap key check: OpenRouter's key endpoint (does not use a model request). */
export async function checkKey(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(`${API}/key`, { headers: { Authorization: `Bearer ${key.trim()}` } });
    if (res.status === 401) return { ok: false, message: 'OpenRouter didn’t accept this key.' };
    if (!res.ok) return { ok: false, message: `Couldn’t check the key (${res.status}).` };
    const d = await res.json() as { data?: { is_free_tier?: boolean; limit_remaining?: number | null } };
    return { ok: true, message: d.data?.is_free_tier ? 'Key works. Free tier: about 50 free-model requests a day.' : 'Key works.' };
  } catch {
    return { ok: false, message: 'Couldn’t reach OpenRouter. Check your connection.' };
  }
}

/** The model to use for looking at frames: the chosen one if it sees images, else the best one that does. */
export async function resolveVisionModel(): Promise<{ id: string; maxImages: number } | null> {
  const list = await rankedFreeModels();
  const { qualityHint } = await import('@/lib/modelRanking');
  const chosen = useSettingsStore.getState().openrouterModel;
  const pick = list.find((m) => m.id === chosen && m.images) ?? list.find((m) => m.images);
  return pick ? { id: pick.id, maxImages: qualityHint(pick.id)?.maxImages ?? 20 } : null;
}
