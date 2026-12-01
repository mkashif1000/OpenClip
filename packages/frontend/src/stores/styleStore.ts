import { create } from 'zustand';
import type { StyleConfig, SubtitleStyle, TitleStyle, ExportSettings, LogoConfig, MusicTrack } from '@/types';
import { DEFAULT_SUBTITLE_STYLE, DEFAULT_TITLE_STYLE, DEFAULT_EXPORT } from '@/types';
import { dbSaveStyles, dbGetStyles } from '@/services/db';
import { getCurrentProjectId } from './projectStore';

const DRAFT_LOGO_KEY = 'openclip_kit_draft_logo';
const DRAFT_MUSIC_KEY = 'openclip_kit_draft_music';
function readJson<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
function writeJson(key: string, value: unknown): void {
  try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full */ }
}

// One pending save per project, so switching projects mid-debounce never
// drops the previous project's last change.
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function debouncedSave(projectId: string, styles: StyleConfig) {
  const prev = saveTimers.get(projectId);
  if (prev) clearTimeout(prev);
  saveTimers.set(projectId, setTimeout(() => {
    saveTimers.delete(projectId);
    dbSaveStyles(projectId, styles).catch(() => {});
  }, 400));
}

interface StyleState {
  styles: StyleConfig;
  /** Brand kit logo & music when no project is open (also mirrored into new kits). */
  draftLogo: LogoConfig | null;
  draftMusic: MusicTrack[];
  setSubtitleStyle: (s: Partial<SubtitleStyle>) => void;
  setTitleStyle: (s: Partial<TitleStyle>) => void;
  setExportSettings: (s: Partial<ExportSettings>) => void;
  setStyles: (s: StyleConfig) => void;
  setDraftLogo: (logo: LogoConfig | null) => void;
  setDraftMusic: (tracks: MusicTrack[]) => void;
  saveStyles: () => Promise<void>;
  loadStyles: (projectId: string) => Promise<void>;
  resetToDefaults: () => void;
}

export const useStyleStore = create<StyleState>((set, get) => ({
  styles: {
    subtitle: { ...DEFAULT_SUBTITLE_STYLE },
    title: { ...DEFAULT_TITLE_STYLE },
    export: { ...DEFAULT_EXPORT },
  },
  draftLogo: readJson<LogoConfig | null>(DRAFT_LOGO_KEY, null),
  draftMusic: readJson<MusicTrack[]>(DRAFT_MUSIC_KEY, []),

  setDraftLogo: (logo) => {
    writeJson(DRAFT_LOGO_KEY, logo);
    set({ draftLogo: logo });
  },

  setDraftMusic: (tracks) => {
    writeJson(DRAFT_MUSIC_KEY, tracks);
    set({ draftMusic: tracks });
  },

  setSubtitleStyle: (s) => {
    set((state) => ({
      styles: { ...state.styles, subtitle: { ...state.styles.subtitle, ...s } },
    }));
    const pid = getCurrentProjectId();
    if (pid) debouncedSave(pid, get().styles);
  },

  setTitleStyle: (s) => {
    set((state) => ({
      styles: { ...state.styles, title: { ...state.styles.title, ...s } },
    }));
    const pid = getCurrentProjectId();
    if (pid) debouncedSave(pid, get().styles);
  },

  setExportSettings: (s) => {
    set((state) => ({
      styles: { ...state.styles, export: { ...state.styles.export, ...s } },
    }));
    // Remembered for new projects (set it up once).
    void import('@/lib/exportDefaults').then((m) => m.rememberExportSettings(s));
    const pid = getCurrentProjectId();
    if (pid) debouncedSave(pid, get().styles);
  },

  setStyles: (s) => {
    set({ styles: s });
    const pid = getCurrentProjectId();
    if (pid) debouncedSave(pid, s);
  },

  saveStyles: async () => {
    const pid = getCurrentProjectId();
    if (!pid) return;
    await dbSaveStyles(pid, get().styles);
  },

  loadStyles: async (projectId) => {
    const styles = await dbGetStyles(projectId);
    set({ styles });
  },

  resetToDefaults: () => {
    const defaults = {
      subtitle: { ...DEFAULT_SUBTITLE_STYLE },
      title: { ...DEFAULT_TITLE_STYLE },
      export: { ...DEFAULT_EXPORT },
    };
    set({ styles: defaults });
    const pid = getCurrentProjectId();
    if (pid) debouncedSave(pid, defaults);
  },
}));
