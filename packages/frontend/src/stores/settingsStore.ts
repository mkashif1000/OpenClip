import { create } from 'zustand';

/**
 * App-wide settings that live in localStorage (not tied to any project).
 * API keys (AssemblyAI transcription; Pexels/Pixabay B-roll) are configured
 * once here and reused everywhere.
 *
 * Safety: keys are kept only in this browser's localStorage, sent only to their
 * providers over HTTPS, and are never written into project data, OPFS, or the
 * repository.
 */

const STORAGE = {
  assemblyai: 'openclip_assemblyai_key',
  pexels: 'openclip_pexels_key',
  pixabay: 'openclip_pixabay_key',
  openrouter: 'openclip_openrouter_key',
  openrouterModel: 'openclip_openrouter_model',
  googleClientId: 'openclip_google_client_id',
} as const;

function readKey(name: keyof typeof STORAGE): string {
  try {
    return localStorage.getItem(STORAGE[name]) ?? '';
  } catch {
    return '';
  }
}

function writeKey(name: keyof typeof STORAGE, value: string): string {
  const trimmed = value.trim();
  try {
    if (trimmed) localStorage.setItem(STORAGE[name], trimmed);
    else localStorage.removeItem(STORAGE[name]);
  } catch { /* storage unavailable */ }
  return trimmed;
}

interface SettingsState {
  assemblyaiKey: string;
  pexelsKey: string;
  pixabayKey: string;
  /** Optional OpenRouter key: lets the app call a free AI model directly instead of copy and paste. */
  openrouterKey: string;
  /** OpenRouter model id; '' = best free model (ranked), 'openrouter/free' = let OpenRouter pick. */
  openrouterModel: string;
  /** Google OAuth client ID for Drive import ('' = the one the site was built with, if any). */
  googleClientId: string;
  settingsOpen: boolean;
  /** Section to show when the dialog opens. */
  settingsSection: 'transcription' | 'footage' | 'privacy' | 'models' | 'storage' | 'ai';
  setAssemblyaiKey: (key: string) => void;
  clearAssemblyaiKey: () => void;
  setPexelsKey: (key: string) => void;
  setPixabayKey: (key: string) => void;
  setOpenrouterKey: (key: string) => void;
  setOpenrouterModel: (model: string) => void;
  setGoogleClientId: (id: string) => void;
  openSettings: (section?: SettingsState['settingsSection'] | unknown) => void;
  closeSettings: () => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  assemblyaiKey: readKey('assemblyai'),
  pexelsKey: readKey('pexels'),
  pixabayKey: readKey('pixabay'),
  openrouterKey: readKey('openrouter'),
  openrouterModel: readKey('openrouterModel'),
  googleClientId: readKey('googleClientId'),
  settingsOpen: false,
  settingsSection: 'transcription',
  setAssemblyaiKey: (key) => set({ assemblyaiKey: writeKey('assemblyai', key) }),
  clearAssemblyaiKey: () => set({ assemblyaiKey: writeKey('assemblyai', '') }),
  setPexelsKey: (key) => set({ pexelsKey: writeKey('pexels', key) }),
  setPixabayKey: (key) => set({ pixabayKey: writeKey('pixabay', key) }),
  setOpenrouterKey: (key) => set({ openrouterKey: writeKey('openrouter', key) }),
  setOpenrouterModel: (model) => set({ openrouterModel: writeKey('openrouterModel', model) }),
  setGoogleClientId: (id) => set({ googleClientId: writeKey('googleClientId', id) }),
  // Click handlers pass the event; only accept a real section name.
  openSettings: (section) => set({ settingsOpen: true, settingsSection: typeof section === 'string' ? (section as SettingsState['settingsSection']) : 'transcription' }),
  closeSettings: () => set({ settingsOpen: false }),
}));
