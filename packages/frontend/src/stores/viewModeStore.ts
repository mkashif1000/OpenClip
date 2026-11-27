import { create } from 'zustand';

/**
 * Simple or all settings. Simple hides the rarely used sections (they show
 * anyway when they're switched on, or when search jumps to them).
 */
const KEY = 'openclip_show_all_settings';
interface ViewMode {
  showAll: boolean;
  /** A section search asked to show, even in simple mode. */
  reveal: string | null;
  setShowAll: (v: boolean) => void;
  setReveal: (title: string | null) => void;
}
export const useViewMode = create<ViewMode>((set) => ({
  showAll: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(),
  reveal: null,
  setShowAll: (showAll) => { try { localStorage.setItem(KEY, showAll ? '1' : '0'); } catch { /* ignore */ } set({ showAll, reveal: null }); },
  setReveal: (reveal) => set({ reveal }),
}));
