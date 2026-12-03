import { create } from 'zustand';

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

/** What kind of video it is. Picks what the clip finder looks for (a goal in clipPrompt). Remembered. */
export const GENRES: Array<{ id: string; label: string; goal: string }> = [
  { id: 'auto', label: 'Auto', goal: 'viral' },
  { id: 'qa', label: 'Q&A and interviews', goal: 'qa' },
  { id: 'commentary', label: 'Commentary', goal: 'hot-takes' },
  { id: 'comedy', label: 'Comedy', goal: 'funny' },
  { id: 'education', label: 'Education and tutorials', goal: 'tips' },
  { id: 'webinar', label: 'Webinar', goal: 'tips' },
  { id: 'marketing', label: 'Marketing', goal: 'product' },
  { id: 'motivation', label: 'Motivational speech', goal: 'quotes' },
  { id: 'stories', label: 'Storytime', goal: 'stories' },
  { id: 'emotional', label: 'Personal and emotional', goal: 'emotional' },
  { id: 'gaming', label: 'Gaming', goal: 'gaming' },
];
export const genreGoal = (id: string | undefined) => GENRES.find((g) => g.id === id)?.goal ?? 'viral';

interface ClipFindPrefs {
  count: ClipCount;
  minLen: number;
  maxLen: number;
  titles: boolean;
  /** Kind of video (GENRES id). */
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
  const fallback = { count: 'auto' as ClipCount, minLen: 20, maxLen: 90, titles: true, genre: 'auto' };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!v) return fallback;
    const count = v.count === 'auto' || (Number.isFinite(v.count) && v.count >= 1) ? v.count : 'auto';
    const minLen = Number.isFinite(v.minLen) ? v.minLen : 20;
    const maxLen = Number.isFinite(v.maxLen) && v.maxLen >= minLen ? v.maxLen : Math.max(minLen, 90);
    const genre = GENRES.some((g) => g.id === v.genre) ? v.genre as string : 'auto';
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
