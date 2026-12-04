/**
 * Sound packs: which sound plays on each kind of moment.
 *
 * A brand kit picks a pack (built-in, or one you made in the Library from your
 * own sounds), can turn single moments off or give them another sound, and
 * sets how often sounds play. smartSfx() places the sounds on each clip from
 * this; the export mixes whatever is placed.
 */
import { useEffect, useState } from 'react';
import type { ExportSettings } from '@/types';

export type SfxMoment =
  | 'money' | 'win' | 'mistake' | 'time' | 'message' | 'photo' | 'cheer' | 'big'
  | 'emoji' | 'zoom' | 'broll' | 'frame' | 'text';

export const SFX_MOMENTS: Array<{ id: SfxMoment; label: string; hint: string; group: 'words' | 'edits' }> = [
  { id: 'money', label: 'Money', hint: 'Money, cash, price, profit…', group: 'words' },
  { id: 'win', label: 'A win', hint: 'Success, won, finally, nailed…', group: 'words' },
  { id: 'mistake', label: 'A mistake', hint: 'Wrong, failed, broke, lost…', group: 'words' },
  { id: 'big', label: 'Big numbers and reveals', hint: 'Million, never, secret, truth, 10,000…', group: 'words' },
  { id: 'time', label: 'Time', hint: 'Deadline, hours, overnight, late…', group: 'words' },
  { id: 'message', label: 'Messages and calls', hint: 'Text, email, DM, phone…', group: 'words' },
  { id: 'photo', label: 'Photos', hint: 'Photo, camera, selfie, screenshot…', group: 'words' },
  { id: 'cheer', label: 'Cheers', hint: 'Congrats, celebrate, proud…', group: 'words' },
  { id: 'emoji', label: 'An emoji appears', hint: 'When automatic emojis pop up', group: 'edits' },
  { id: 'zoom', label: 'The camera zooms in', hint: 'On every punch-in', group: 'edits' },
  { id: 'broll', label: 'B-roll cuts in', hint: 'When a picture or video comes on', group: 'edits' },
  { id: 'frame', label: 'The frame grows to full screen', hint: 'Video in a frame, for a set time', group: 'edits' },
  { id: 'text', label: 'Text appears', hint: 'The title and text you added', group: 'edits' },
];

export type SfxSounds = Partial<Record<SfxMoment, string>>;
export interface SfxPack { id: string; name: string; about: string; sounds: SfxSounds; own?: boolean }

const STANDARD: Required<SfxSounds> = {
  money: 'money-register', win: 'notification-success-chime', mistake: 'notification-error-soft', big: 'impact-medium-firm',
  time: 'time-clock', message: 'notification-message-in-clear', photo: 'mechanical-shutter-light', cheer: 'celebration-applause-small',
  emoji: 'pop-small-in', zoom: 'whoosh-fast-soft', broll: 'whoosh-fast-soft', frame: 'whoosh-medium-soft', text: 'pop-small-bubble',
};

export const BUILTIN_PACKS: SfxPack[] = [
  { id: 'standard', name: 'Standard', about: 'Clear sounds that fit most clips', sounds: STANDARD },
  { id: 'clean', name: 'Clean', about: 'Soft and light, for talking heads', sounds: {
    money: 'money-coin-drop', win: 'notification-success-soft', mistake: 'notification-failure-pluck', big: 'impact-light-soft',
    time: 'time-stopwatch', message: 'notification-message-in-soft', photo: 'mechanical-shutter-light', cheer: 'celebration-applause-small',
    emoji: 'pop-small-bubble', zoom: 'swish-soft', broll: 'swipe-medium-soft', frame: 'swipe-slow-soft', text: 'click-tap-soft' } },
  { id: 'punchy', name: 'Punchy', about: 'Loud hits and whooshes, for hype edits', sounds: {
    money: 'money-register', win: 'notification-success-fanfare', mistake: 'notification-failure-thud', big: 'cinematic-slam-big',
    time: 'time-clock-fast', message: 'notification-alert-clear', photo: 'mechanical-shutter-heavy', cheer: 'celebration-popper',
    emoji: 'pop-large-in', zoom: 'whoosh-fast-hard', broll: 'whoosh-fast-medium', frame: 'whoosh-medium-hard', text: 'impact-medium-firm' } },
  { id: 'podcast', name: 'Podcast', about: 'Low-key, sits under conversation', sounds: {
    money: 'money-coin-drop', win: 'tone-ding-mid', mistake: 'notification-error-soft', big: 'bass-808-short',
    time: 'time-clock', message: 'notification-message-in-soft', photo: 'mechanical-shutter-light', cheer: 'celebration-applause-small',
    emoji: 'pop-small-in', zoom: 'whoosh-fast-soft', broll: 'whoosh-medium-soft', frame: 'reverse-whoosh-short-soft', text: 'shimmer-short-soft' } },
  { id: 'digital', name: 'Digital', about: 'Blips and glitches, for tech and gaming', sounds: {
    money: 'money-card-tap', win: 'digital-power-up', mistake: 'digital-denied', big: 'digital-glitch-clear',
    time: 'time-timer', message: 'digital-blip-clear', photo: 'digital-scan-clear', cheer: 'notification-success-sparkle',
    emoji: 'digital-blip-subtle', zoom: 'zip-in-medium', broll: 'digital-glitch-subtle', frame: 'digital-process-clear', text: 'keyboard-return-medium' } },
];

/** How often sounds play: the gap between word sounds, and between any two sounds. */
export const SFX_AMOUNT = {
  light: { wordGap: 9, anyGap: 2.5 },
  normal: { wordGap: 5, anyGap: 1.2 },
  dense: { wordGap: 2.5, anyGap: 0.8 },
} as const;
export const sfxAmount = (exp: Partial<ExportSettings> | undefined) => SFX_AMOUNT[exp?.sfx_amount ?? 'normal'];

// ─── Your packs (made in the Library) ──────────────────────────────────

const KEY = 'openclip_sfx_packs_v1';
const EVENT = 'openclip:sfx-packs-changed';

export function ownPacks(): SfxPack[] {
  try { return (JSON.parse(localStorage.getItem(KEY) || '[]') as SfxPack[]).map((p) => ({ ...p, own: true })); } catch { return []; }
}
function saveOwn(list: SfxPack[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list.map(({ own: _own, ...p }) => p))); } catch { /* storage full */ }
  window.dispatchEvent(new Event(EVENT));
}
export function allPacks(): SfxPack[] { return [...BUILTIN_PACKS, ...ownPacks()]; }

export function createPack(name: string, sounds: SfxSounds = {}): SfxPack {
  const list = ownPacks();
  const base = name.trim() || 'My sounds';
  let n = base, i = 2;
  while (allPacks().some((p) => p.name.toLowerCase() === n.toLowerCase())) n = `${base} ${i++}`;
  const pack: SfxPack = { id: `pack_${Math.random().toString(36).slice(2, 10)}`, name: n, about: 'Your sounds', sounds, own: true };
  saveOwn([...list, pack]);
  return pack;
}
export function updatePack(id: string, patch: Partial<Pick<SfxPack, 'name' | 'sounds'>>): void {
  saveOwn(ownPacks().map((p) => (p.id === id ? { ...p, ...patch } : p)));
}
export function deletePack(id: string): void { saveOwn(ownPacks().filter((p) => p.id !== id)); }
/** Sounds removed from the library leave every pack. */
export function prunePackSounds(fileIds: string[]): void {
  const gone = new Set(fileIds.map((f) => `file:${f}`));
  const list = ownPacks();
  let changed = false;
  for (const p of list) for (const k of Object.keys(p.sounds) as SfxMoment[]) if (gone.has(p.sounds[k]!)) { delete p.sounds[k]; changed = true; }
  if (changed) saveOwn(list);
}

export function usePacks(): SfxPack[] {
  const [list, setList] = useState(allPacks);
  useEffect(() => {
    const on = () => setList(allPacks());
    window.addEventListener(EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return list;
}

// ─── What plays ────────────────────────────────────────────────────────

export function kitPack(exp: Partial<ExportSettings> | undefined, packs: SfxPack[] = allPacks()): SfxPack {
  return packs.find((p) => p.id === exp?.sfx_pack) ?? BUILTIN_PACKS[0];
}

/** The sound for a moment, or null when that moment is off. Your pack's empty moments use Standard's. */
export function sfxSoundFor(moment: SfxMoment, exp: Partial<ExportSettings> | undefined, packs?: SfxPack[]): string | null {
  // B-roll cut sounds keep their own setting (placed on the B-roll pieces, see lib/brollSfx).
  if (moment === 'broll') return exp?.sfx_broll && exp.sfx_broll !== 'none' ? exp.sfx_broll : null;
  const own = exp?.sfx_moments?.[moment];
  if (own === false) return null;
  if (typeof own === 'string') return own;
  return kitPack(exp, packs).sounds[moment] ?? STANDARD[moment];
}
