import { addToLibrary, cachedLibrary, loadLibrary, removeFromLibrary } from '@/services/brollLibrary';
/**
 * Sound effects for clips.
 *
 * The built-in library is "SFX Kit" by Wyzowl (CC0, github.com/wyzowl/sfx-kit):
 * 320 professionally designed sounds shipped with the app in public/sfx/, with
 * a catalogue giving each one's sync point (the part that should land on the
 * moment) and how far to lower it under speech. Your own sounds (uploaded
 * WAV/MP3) live in browser storage.
 *
 * Every sound comes out as interleaved stereo float samples at the requested
 * rate, aligned so sample 0 is the sound's start, already at its level under
 * speech, ready to be mixed into the export's added-audio track.
 */

export interface SfxEntry {
  id: string; name: string; cat: string; desc: string; use: string[]; tags: string[];
  dur: number; sync: number; meets: string; start: number; duck: number; tier: string;
}
export interface SfxCategory { id: string; label: string; about: string }
export interface SfxCatalog { name: string; version: string; license: string; source: string; categories: SfxCategory[]; sounds: SfxEntry[] }

const BASE = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/').replace(/\/?$/, '/');

/** Sounds from before the library: old projects keep working with the closest new sound. */
const LEGACY: Record<string, string> = {
  whoosh: 'whoosh-medium-medium', 'swoosh-up': 'zip-in-medium', riser: 'riser-2s-soft', pop: 'pop-medium-in',
  boom: 'boom-hit-medium', punch: 'impact-heavy-firm', ding: 'tone-ding-mid', notify: 'notification-message-in-clear',
  click: 'click-mouse-medium', shutter: 'mechanical-shutter-light', typing: 'keyboard-typing-steady-medium',
  cash: 'money-register', wrong: 'notification-error-soft', heartbeat: 'bass-808-short',
};
const resolveId = (sound: string) => LEGACY[sound] ?? sound;

/** A few to start with, before browsing everything. */
export const QUICK_PICKS = [
  'whoosh-medium-soft', 'whoosh-fast-medium', 'move-zoom-in', 'pop-small-in', 'impact-medium-firm', 'boom-hit-medium',
  'riser-2s-soft', 'tone-ding-mid', 'notification-success-chime', 'notification-error-soft', 'money-register',
  'click-mouse-medium', 'keyboard-typing-steady-medium', 'mechanical-shutter-light', 'celebration-applause-small', 'shimmer-short-soft',
];

let catalog: SfxCatalog | null = null;
let catalogPromise: Promise<SfxCatalog> | null = null;
const byId = new Map<string, SfxEntry>();

/** The built-in library's catalogue (fetched once, ~130 KB). */
export function loadSfxCatalog(): Promise<SfxCatalog> {
  if (catalog) return Promise.resolve(catalog);
  catalogPromise ??= fetch(`${BASE}sfx/catalog.json`).then((r) => {
    if (!r.ok) throw new Error(`Sound library missing (${r.status})`);
    return r.json() as Promise<SfxCatalog>;
  }).then((c) => {
    catalog = c;
    for (const e of c.sounds) byId.set(e.id, e);
    return c;
  }).catch((err) => { catalogPromise = null; throw err; });
  return catalogPromise;
}

/** Catalogue entry for a built-in sound (null for your own, or before the catalogue loads). */
export function sfxEntry(sound: string): SfxEntry | null {
  return sound.startsWith('file:') ? null : byId.get(resolveId(sound)) ?? null;
}

/**
 * Seconds from a sound's start to the part that should meet the moment (the
 * hit, the peak of a whoosh, the end of a riser). Start it at moment − this.
 */
export function sfxSyncSec(sound: string): number {
  return sfxEntry(sound)?.sync ?? 0;
}

// ─── Your own sounds ────────────────────────────────────────────────────

export interface UserSfx { id: string; label: string; fileId: string; duration: number }
const USER_KEY = 'openclip_user_sfx_v1';

/** Your sounds: older uploads plus every sound effect in your library. */
export function userSfx(): UserSfx[] {
  let own: UserSfx[] = [];
  try { own = JSON.parse(localStorage.getItem(USER_KEY) || '[]') as UserSfx[]; } catch { /* none */ }
  const lib = cachedLibrary().filter((x) => x.kind === 'audio' && x.role === 'sfx')
    .map((x) => ({ id: x.id, label: x.name.replace(/\.[^.]+$/, '').slice(0, 40), fileId: x.fileId, duration: x.duration ?? 0 }));
  return [...own, ...lib];
}
function storedSfx(): UserSfx[] {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || '[]') as UserSfx[]; } catch { return []; }
}
// Read the library once so its sounds are listed right away.
void loadLibrary().then(() => window.dispatchEvent(new Event('openclip:sfx-changed'))).catch(() => {});
function saveUserSfx(list: UserSfx[]): void {
  try { localStorage.setItem(USER_KEY, JSON.stringify(list)); } catch { /* full */ }
  window.dispatchEvent(new Event('openclip:sfx-changed'));
}

export async function addUserSfx(file: File): Promise<UserSfx> {
  const buf = await file.arrayBuffer();
  const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(buf.slice(0));
  if (decoded.duration > 30) throw new Error('Sound effects can be up to 30 seconds long.');
  // New sounds go into your library, so they're managed with everything else.
  const [it] = await addToLibrary([file], { role: 'sfx' });
  if (!it) throw new Error('Couldn’t add that sound.');
  window.dispatchEvent(new Event('openclip:sfx-changed'));
  return { id: it.id, label: it.name.replace(/\.[^.]+$/, '').slice(0, 40), fileId: it.fileId, duration: decoded.duration };
}

export async function removeUserSfx(id: string): Promise<void> {
  if (id.startsWith('lib_')) { await removeFromLibrary([id]); window.dispatchEvent(new Event('openclip:sfx-changed')); return; }
  const it = storedSfx().find((x) => x.id === id);
  if (it) { const { opfsDeleteFile } = await import('@/services/opfs'); await opfsDeleteFile(it.fileId); }
  saveUserSfx(storedSfx().filter((x) => x.id !== id));
}

const cache = new Map<string, Promise<Float32Array | null>>();

async function decodeStereo(buf: ArrayBuffer, sampleRate: number): Promise<Float32Array> {
  const decoded = await new OfflineAudioContext(2, 1, sampleRate).decodeAudioData(buf);
  const l = decoded.getChannelData(0), r = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : l;
  const out = new Float32Array(l.length * 2);
  for (let i = 0; i < l.length; i++) { out[i * 2] = l[i]; out[i * 2 + 1] = r[i]; }
  return out;
}

/**
 * MP3 decoders differ in whether they strip the encoder's few milliseconds of
 * lead-in. Line the decoded audio up with where the original starts sounding,
 * so the sync point lands on the same frame in every browser.
 */
function alignStart(st: Float32Array, sampleRate: number, audibleStart: number): Float32Array {
  let peak = 0;
  for (let i = 0; i < st.length; i++) peak = Math.max(peak, Math.abs(st[i]));
  if (!peak) return st;
  const thr = Math.max(1e-4, peak * 0.003);
  let first = 0;
  while (first < st.length && Math.abs(st[first]) < thr) first++;
  const extra = Math.floor(first / 2) - Math.round(audibleStart * sampleRate);
  // Only correct a plausible codec delay (a few to ~60 ms).
  if (extra > sampleRate * 0.003 && extra < sampleRate * 0.06) return st.slice(extra * 2);
  return st;
}

/** Samples for any placed sound: a built-in id (or an old name) or "file:<fileId>". */
export function sfxSamples(sound: string, sampleRate: number): Promise<Float32Array | null> {
  const key = `${sound}@${sampleRate}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (async () => {
      if (sound.startsWith('file:')) {
        const { opfsReadFile } = await import('@/services/opfs');
        const file = await opfsReadFile(sound.slice(5));
        return decodeStereo(await file.arrayBuffer(), sampleRate);
      }
      await loadSfxCatalog();
      const e = sfxEntry(sound);
      if (!e) return null;
      const res = await fetch(`${BASE}sfx/${e.cat}/${e.id}.mp3`);
      if (!res.ok) throw new Error(`Sound ${e.id} missing (${res.status})`);
      const st = alignStart(await decodeStereo(await res.arrayBuffer(), sampleRate), sampleRate, e.start);
      // Sit it under speech: half the reduction the library recommends for
      // narration, since social clips want effects you can actually hear
      // (and phone speakers lose most of a boom's bass). Each placed sound
      // still has its own volume.
      const g = 10 ** (e.duck / 2 / 20);
      for (let i = 0; i < st.length; i++) st[i] *= g;
      return st;
    })();
    hit.catch(() => cache.delete(key)); // a failed load can be tried again
    cache.set(key, hit);
  }
  return hit;
}

export function sfxLabel(sound: string): string {
  if (sound.startsWith('file:')) return userSfx().find((u) => `file:${u.fileId}` === sound)?.label ?? 'Your sound';
  return sfxEntry(sound)?.name ?? sound;
}

/** Mix a sound into an interleaved stereo track starting at `atSec` (may be negative: its start is cut off). */
/** Gain at frame i of a sound `frames` long, with linear fades (seconds). */
export function sfxGain(i: number, frames: number, sampleRate: number, volume: number, fadeIn = 0, fadeOut = 0): number {
  let g = volume;
  const fi = fadeIn * sampleRate, fo = fadeOut * sampleRate;
  if (fi > 1 && i < fi) g *= i / fi;
  if (fo > 1 && i > frames - fo) g *= Math.max(0, (frames - i) / fo);
  return g;
}

export function mixInto(track: Float32Array, samples: Float32Array, sampleRate: number, atSec: number, volume = 1, fadeIn = 0, fadeOut = 0): void {
  const startFrame = Math.floor(atSec * sampleRate);
  const skip = startFrame < 0 ? -startFrame * 2 : 0;
  const start = Math.max(0, startFrame) * 2;
  const len = Math.min(samples.length - skip, track.length - start);
  const frames = samples.length / 2;
  for (let i = 0; i < len; i++) track[start + i] += samples[skip + i] * sfxGain((skip + i) >> 1, frames, sampleRate, volume, fadeIn, fadeOut);
}

/** About how long a sound lasts (for the timeline), in seconds. */
export function sfxDurSec(sound: string): number {
  if (sound.startsWith('file:')) return userSfx().find((u) => `file:${u.fileId}` === sound)?.duration || 1;
  return sfxEntry(sound)?.dur || 0.8;
}

// ─── Preview ────────────────────────────────────────────────────────────

let ctx: AudioContext | null = null;

/** Decode sounds ahead of time so the preview plays them on the beat. */
export function warmSfx(sounds: string[]): void {
  if (!sounds.length || typeof AudioContext === 'undefined') return;
  ctx ??= new AudioContext();
  for (const s of new Set(sounds)) void sfxSamples(s, ctx.sampleRate).catch(() => {});
}

/** Play a sound now (for previews and the editor). `offsetSec` skips its start. */
export async function playSfx(sound: string, volume = 1, offsetSec = 0, fadeIn = 0, fadeOut = 0): Promise<void> {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
  const sr = ctx.sampleRate;
  const data = await sfxSamples(sound, sr).catch(() => null);
  if (!data) return;
  const frames = data.length / 2;
  const buf = ctx.createBuffer(2, frames, sr);
  const l = buf.getChannelData(0), r = buf.getChannelData(1);
  for (let i = 0; i < frames; i++) { const g = sfxGain(i, frames, sr, volume, fadeIn, fadeOut); l[i] = data[i * 2] * g; r[i] = data[i * 2 + 1] * g; }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start(0, Math.max(0, Math.min(offsetSec, buf.duration - 0.01)));
}
