import { create } from 'zustand';
import type { TabId } from '@/types';

interface UIState {
  activeTab: TabId;
  sidebarCollapsed: boolean;
  videoTime: number;
  videoDuration: number;
  videoPlaying: boolean;

  isLandingPage: boolean;
  setLandingPage: (val: boolean) => void;
  setActiveTab: (tab: TabId) => void;
  toggleSidebar: () => void;
  setVideoTime: (t: number) => void;
  setVideoDuration: (d: number) => void;
  setVideoPlaying: (p: boolean) => void;
}

// Returning users go straight to their workspace
// instead of clicking through the marketing page every visit.
const SEEN_KEY = 'openclip_seen_workspace';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* optional */ } };

export const useUIStore = create<UIState>((set) => ({
  isLandingPage: read(SEEN_KEY) !== '1',
  activeTab: 'import',
  // The project drawer starts closed; the header's Projects button opens it.
  sidebarCollapsed: true,
  videoTime: 0,
  videoDuration: 0,
  videoPlaying: false,

  setLandingPage: (val) => {
    if (!val) write(SEEN_KEY, '1');
    set({ isLandingPage: val });
  },
  setActiveTab: (tab) => set({ activeTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setVideoTime: (t) => set({ videoTime: t }),
  setVideoDuration: (d) => set({ videoDuration: d }),
  setVideoPlaying: (p) => set({ videoPlaying: p }),
}));
