/** Your own clip-finding instructions, saved in this browser for reuse. */
export interface SavedPrompt { id: string; name: string; text: string; goal?: string }

const KEY = 'openclip_saved_prompts';

export function loadSavedPrompts(): SavedPrompt[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]') as SavedPrompt[];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === 'string' && typeof p.text === 'string') : [];
  } catch { return []; }
}

export function saveSavedPrompts(list: SavedPrompt[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full */ }
}
