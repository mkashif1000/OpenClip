import { create } from 'zustand';

/**
 * Where automatic B-roll comes from. Kept simple: four switches and one
 * preference; the order follows from them. Saved on this device.
 *
 *   Your library (always first) → photos of named people/brands/places →
 *   stock videos and free photos, whichever you prefer first.
 */
export type BrollSourceId = 'library' | 'wikipedia' | 'pexels' | 'pixabay' | 'commons' | 'openverse';

export interface BrollPrefs {
  library: boolean;
  /** Real photos of people, companies and places that are named (Wikipedia). */
  names: boolean;
  /** Stock videos (Pexels, Pixabay; need a free key). */
  videos: boolean;
  /** Free photos (Wikimedia Commons, Openverse). */
  photos: boolean;
  /** Which kind is tried first for ordinary moments. */
  prefer: 'videos' | 'photos';
}

const DEFAULT: BrollPrefs = { library: true, names: true, videos: true, photos: true, prefer: 'videos' };
const KEY = 'openclip_broll_prefs';

function read(): BrollPrefs {
  try { return { ...DEFAULT, ...(JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<BrollPrefs>) }; } catch { return DEFAULT; }
}

export const useBrollSources = create<{ prefs: BrollPrefs; set: (p: Partial<BrollPrefs>) => void; reset: () => void }>((set, get) => ({
  prefs: read(),
  set: (patch) => {
    const next = { ...get().prefs, ...patch };
    // Something must stay on.
    if (!next.library && !next.names && !next.videos && !next.photos) return;
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* full */ }
    set({ prefs: next });
  },
  reset: () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } set({ prefs: DEFAULT }); },
}));

/** The sources to try, in order. */
export function brollSourceOrder(p: BrollPrefs): BrollSourceId[] {
  const out: BrollSourceId[] = [];
  if (p.library) out.push('library');
  if (p.names) out.push('wikipedia');
  const videos: BrollSourceId[] = p.videos ? ['pexels', 'pixabay'] : [];
  const photos: BrollSourceId[] = p.photos ? ['commons', 'openverse'] : [];
  out.push(...(p.prefer === 'photos' ? [...photos, ...videos] : [...videos, ...photos]));
  return out;
}

export function enabledBrollSources(): BrollSourceId[] {
  return brollSourceOrder(useBrollSources.getState().prefs);
}

/** "your library, photos of names, stock videos, then free photos". */
export function brollSourcesSummary(p: BrollPrefs): string {
  const parts: string[] = [];
  if (p.library) parts.push('your library');
  if (p.names) parts.push('photos of names');
  const v = p.videos ? 'stock videos' : null, ph = p.photos ? 'free photos' : null;
  const rest = (p.prefer === 'photos' ? [ph, v] : [v, ph]).filter(Boolean) as string[];
  parts.push(...rest);
  if (parts.length <= 1) return parts[0] ?? 'nothing';
  return `${parts.slice(0, -1).join(', ')}, then ${parts[parts.length - 1]}`;
}
