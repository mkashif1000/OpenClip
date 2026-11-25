import type { ClipData, ExportSettings } from '@/types';
import { VOICES } from '@/services/ttsService';

/**
 * The dubbing voice that will actually be used, or null. A voice only counts
 * when captions are translated, the voice speaks that language, and (for the
 * export) the clip has that translation and the voice is downloaded. Used by
 * both the Export panel and the renderer so they never disagree.
 */
export function dubVoiceFor(exp: ExportSettings | undefined): string | null {
  const lang = exp?.caption_language;
  const id = exp?.dub_voice;
  if (!id || !lang || lang === 'original') return null;
  const voice = VOICES.find((v) => v.id === id);
  return voice && voice.languageCode === lang ? id : null;
}

export async function resolveDubVoice(exp: ExportSettings | undefined, clip: ClipData): Promise<string | null> {
  const id = dubVoiceFor(exp);
  if (!id || !clip.translations?.[exp!.caption_language!]?.length) return null;
  const { storedVoices } = await import('@/services/ttsService');
  return (await storedVoices()).includes(id) ? id : null;
}
