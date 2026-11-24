import { create } from 'zustand';

interface ClipTemplateState {
  // clipId → templateId (null means use project defaults)
  assignments: Record<string, string | null>;

  setClipTemplate: (clipId: string, templateId: string | null) => void;
  clearAll: () => void;
  getAssignmentsForProcessing: () => Record<string, string>;
}

// Persisted so a reload doesn't silently drop every clip's template choice.
const KEY = 'openclip_clip_templates';
const load = (): Record<string, string | null> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = (a: Record<string, string | null>) => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* optional */ } };

export const useClipTemplateStore = create<ClipTemplateState>((set, get) => ({
  assignments: load(),

  setClipTemplate: (clipId, templateId) => {
    const assignments = { ...get().assignments, [clipId]: templateId };
    save(assignments);
    set({ assignments });
  },

  clearAll: () => { save({}); set({ assignments: {} }); },

  getAssignmentsForProcessing: () => {
    const result: Record<string, string> = {};
    for (const [clipId, templateId] of Object.entries(get().assignments)) {
      if (templateId) result[clipId] = templateId;
    }
    return result;
  },
}));
