import { create } from 'zustand';
import { findType, OLD_GENRES } from '@/lib/contentTypes';

/**
 * What the clip finder is asked for: how many clips and how long. Chosen on the
 * Get clips card before anything runs (and editable again next to the finder);
 * remembered for the next video.
 */
export type ClipCount = 'auto' | number;

export const LENGTH_PRESETS = [
  { id: 'auto', label: 'Auto', hint: '20–90 s', min: 20, max: 90 },
  { id: 'short', label: 'Under 30 s', hint: '', min: 10, max: 30 },
  { id: 'mid', label: '30–60 s', hint: '', min: 30, max: 60 },
  { id: 'long', label: '60–90 s', hint: '', min: 60, max: 90 },
  { id: 'xl', label: '1½–3 min', hint: '', min: 90, max: 180 },
] as const;

export const COUNT_PRESETS = [3, 5, 10, 15, 20] as const;

/**
 * What kind of video it is (a CONTENT_TYPES id, one of yours, 'auto' = the AI
 * decides, only with a key, or '' = not picked yet). Remembered.
 */
export function migrateType(v: unknown): string {
  const id = typeof v === 'string' ? v : '';
  if (id === 'auto') return 'auto';
  if (OLD_GENRES[id]) return OLD_GENRES[id];
  return findType(id) ? id : '';
}

interface ClipFindPrefs {
  count: ClipCount;
  minLen: number;
  maxLen: number;
  titles: boolean;
  /** Kind of video (content type id, 'auto' or '' = not picked). */
  genre: string;
  /** Moments to include, in the user's words (this video only, not remembered). */
  moments: string;
  setGenre: (g: string) => void;
  setMoments: (m: string) => void;
  setCount: (c: ClipCount) => void;
  setLength: (min: number, max: number) => void;
  setTitles: (v: boolean) => void;
}

const KEY = 'openclip_find_prefs';
const load = (): Pick<ClipFindPrefs, 'count' | 'minLen' | 'maxLen' | 'titles' | 'genre'> => {
  const fallback = { count: 'auto' as ClipCount, minLen: 20, maxLen: 90, titles: true, genre: '' };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!v) return fallback;
    const count = v.count === 'auto' || (Number.isFinite(v.count) && v.count >= 1) ? v.count : 'auto';
    const minLen = Number.isFinite(v.minLen) ? v.minLen : 20;
    const maxLen = Number.isFinite(v.maxLen) && v.maxLen >= minLen ? v.maxLen : Math.max(minLen, 90);
    const genre = migrateType(v.genre);
    return { count, minLen, maxLen, titles: v.titles !== false, genre };
  } catch { return fallback; }
};

export const useClipFindPrefs = create<ClipFindPrefs>((set, get) => {
  const save = () => {
    const { count, minLen, maxLen, titles, genre } = get();
    try { localStorage.setItem(KEY, JSON.stringify({ count, minLen, maxLen, titles, genre })); } catch { /* optional */ }
  };
  return {
    ...load(),
    moments: '',
    setGenre: (genre) => { set({ genre }); save(); },
    setMoments: (moments) => set({ moments }),
    setCount: (count) => { set({ count }); save(); },
    setLength: (minLen, maxLen) => { set({ minLen, maxLen: Math.max(minLen, maxLen) }); save(); },
    setTitles: (titles) => { set({ titles }); save(); },
  };
});

/** "Auto": about one clip per two minutes of video, 3 to 20. */
export function autoClipCount(durationSec: number | null | undefined): number {
  if (!durationSec || !Number.isFinite(durationSec)) return 8;
  return Math.min(20, Math.max(3, Math.round(durationSec / 120)));
}

export function resolveClipCount(count: ClipCount, durationSec: number | null | undefined): number {
  return count === 'auto' ? autoClipCount(durationSec) : count;
}
