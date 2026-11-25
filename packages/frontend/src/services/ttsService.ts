/**
 * On-device text to speech with Piper voices (VITS, ONNX) via
 * @diffusionstudio/vits-web. Each voice is a separate download (most are
 * 60–75 MB); the library keeps voices in browser storage (OPFS) and can
 * delete them. Used for voice-over and dubbing.
 */

export interface VoiceInfo { id: string; name: string; language: string; languageCode: string; quality: string; sizeMB: number }

type VitsModule = typeof import('@diffusionstudio/vits-web');
let mod: Promise<VitsModule> | null = null;
const lib = () => (mod ??= import('@diffusionstudio/vits-web'));

/** A short, curated list: one good voice per language (more exist upstream). */
export const VOICES: VoiceInfo[] = [
  { id: 'en_US-hfc_female-medium', name: 'English (US), female', language: 'English', languageCode: 'en', quality: 'medium', sizeMB: 63 },
  { id: 'en_US-ryan-medium', name: 'English (US), male', language: 'English', languageCode: 'en', quality: 'medium', sizeMB: 63 },
  { id: 'en_GB-alba-medium', name: 'English (UK), female', language: 'English', languageCode: 'en', quality: 'medium', sizeMB: 63 },
  { id: 'es_ES-davefx-medium', name: 'Spanish, male', language: 'Spanish', languageCode: 'es', quality: 'medium', sizeMB: 63 },
  { id: 'fr_FR-siwis-medium', name: 'French, female', language: 'French', languageCode: 'fr', quality: 'medium', sizeMB: 63 },
  { id: 'de_DE-thorsten-medium', name: 'German, male', language: 'German', languageCode: 'de', quality: 'medium', sizeMB: 63 },
  { id: 'it_IT-riccardo-x_low', name: 'Italian, male', language: 'Italian', languageCode: 'it', quality: 'low', sizeMB: 21 },
  { id: 'nl_NL-mls-medium', name: 'Dutch, male', language: 'Dutch', languageCode: 'nl', quality: 'medium', sizeMB: 63 },
  { id: 'ru_RU-irina-medium', name: 'Russian, female', language: 'Russian', languageCode: 'ru', quality: 'medium', sizeMB: 63 },
  { id: 'uk_UA-ukrainian_tts-medium', name: 'Ukrainian', language: 'Ukrainian', languageCode: 'uk', quality: 'medium', sizeMB: 77 },
  { id: 'vi_VN-vais1000-medium', name: 'Vietnamese, female', language: 'Vietnamese', languageCode: 'vi', quality: 'medium', sizeMB: 63 },
];

export async function storedVoices(): Promise<string[]> {
  try { return await (await lib()).stored(); } catch { return []; }
}

export async function downloadVoice(id: string, onPct?: (pct: number) => void): Promise<void> {
  await (await lib()).download(id as never, (p: { loaded: number; total: number }) => onPct?.(Math.round((p.loaded / Math.max(p.total, 1)) * 100)));
}

export async function deleteVoice(id: string): Promise<void> {
  await (await lib()).remove(id as never);
}

/** Speak `text` with a downloaded voice. Returns mono samples + rate. */
export async function speak(text: string, voiceId: string): Promise<{ samples: Float32Array; sampleRate: number }> {
  const stored = await storedVoices();
  if (!stored.includes(voiceId)) throw new Error('That voice isn’t downloaded yet.');
  const wav = await (await lib()).predict({ text, voiceId: voiceId as never });
  const ctx = new OfflineAudioContext(1, 1, 22050);
  const buf = await ctx.decodeAudioData(await wav.arrayBuffer());
  return { samples: buf.getChannelData(0).slice(), sampleRate: buf.sampleRate };
}
