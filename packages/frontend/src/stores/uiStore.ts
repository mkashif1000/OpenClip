import { create } from 'zustand';
import type { TabId } from '@/types';

interface UIState {
  activeTab: TabId;
  sidebarCollapsed: boolean;
  /** Wide screens: the sidebar shows icons only. Remembered. */
  navCompact: boolean;
  setNavCompact: (v: boolean) => void;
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
  /** After the transcript: let the AI find clips, or edit the video yourself. Remembered. */
  findMode: FindMode;
  setFindMode: (m: FindMode) => void;
  /** Set by "Get clips": the clip finder starts on its own once the transcript is ready. */
  autoFindClips: boolean;
  setAutoFindClips: (v: boolean) => void;
}

export type FindMode = 'ai' | 'self';
const FIND_KEY = 'openclip_find_mode';
const NAV_KEY = 'openclip_nav_compact';

// Returning users go straight to their workspace
// instead of clicking through the marketing page every visit.
const SEEN_KEY = 'openclip_seen_workspace';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* optional */ } };

export const useUIStore = create<UIState>((set) => ({
  isLandingPage: read(SEEN_KEY) !== '1',
  activeTab: 'home',
  // Phones: the sidebar is a drawer, closed until the menu button opens it.
  sidebarCollapsed: true,
  navCompact: read(NAV_KEY) === '1',
  setNavCompact: (v) => { write(NAV_KEY, v ? '1' : '0'); set({ navCompact: v }); },
  videoTime: 0,
  videoDuration: 0,
  videoPlaying: false,

  setLandingPage: (val) => {
    if (!val) write(SEEN_KEY, '1');
    set({ isLandingPage: val });
  },
  // Going somewhere closes the phone drawer.
  setActiveTab: (tab) => set({ activeTab: tab, sidebarCollapsed: true }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setVideoTime: (t) => set({ videoTime: t }),
  setVideoDuration: (d) => set({ videoDuration: d }),
  setVideoPlaying: (p) => set({ videoPlaying: p }),
  findMode: read(FIND_KEY) === 'self' ? 'self' : 'ai',
  setFindMode: (m) => { write(FIND_KEY, m); set({ findMode: m }); },
  autoFindClips: false,
  setAutoFindClips: (v) => set({ autoFindClips: v }),
}));
