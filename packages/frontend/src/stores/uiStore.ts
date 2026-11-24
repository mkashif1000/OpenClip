import { create } from 'zustand';
import type { TabId } from '@/types';

interface UIState {
  workspaceMode: 'quick' | 'advanced';
  activeTab: TabId;
  sidebarCollapsed: boolean;
  videoTime: number;
  videoDuration: number;
  videoPlaying: boolean;

  isLandingPage: boolean;
  setLandingPage: (val: boolean) => void;
  setWorkspaceMode: (mode: 'quick' | 'advanced') => void;
  setActiveTab: (tab: TabId) => void;
  toggleSidebar: () => void;
  setVideoTime: (t: number) => void;
  setVideoDuration: (d: number) => void;
  setVideoPlaying: (p: boolean) => void;
}

// Returning users go straight to their workspace (in the mode they last used)
// instead of clicking through the marketing page every visit.
const SEEN_KEY = 'openclip_seen_workspace';
const MODE_KEY = 'openclip_workspace_mode';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* optional */ } };

export const useUIStore = create<UIState>((set) => ({
  workspaceMode: read(MODE_KEY) === 'advanced' ? 'advanced' : 'quick',
  isLandingPage: read(SEEN_KEY) !== '1',
  activeTab: 'import',
  // Phones/tablets start with the project drawer closed.
  sidebarCollapsed: typeof window !== 'undefined' && window.innerWidth < 1024,
  videoTime: 0,
  videoDuration: 0,
  videoPlaying: false,

  setLandingPage: (val) => {
    if (!val) write(SEEN_KEY, '1');
    set({ isLandingPage: val });
  },
  setWorkspaceMode: (workspaceMode) => {
    write(MODE_KEY, workspaceMode);
    set({ workspaceMode });
  },
  setActiveTab: (tab) => set({ activeTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setVideoTime: (t) => set({ videoTime: t }),
  setVideoDuration: (d) => set({ videoDuration: d }),
  setVideoPlaying: (p) => set({ videoPlaying: p }),
}));
