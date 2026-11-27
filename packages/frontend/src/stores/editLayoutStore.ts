import { create } from 'zustand';

/** How the Edit tab is arranged. Saved in this browser. */
export interface EditLayout {
  toolsLeft: boolean;
  /** Timeline across the full width, under the preview and the tools. */
  timelineFull: boolean;
  /** Timeline height in px (0 = automatic). */
  timelineH: number;
  showHook: boolean;
  showChecklist: boolean;
}
export const EDIT_LAYOUT_PRESETS: Array<{ id: string; name: string; hint: string; layout: EditLayout }> = [
  { id: 'vertical', name: 'Vertical clips', hint: 'Tall preview on the left, tools on the right', layout: { toolsLeft: false, timelineFull: false, timelineH: 0, showHook: true, showChecklist: true } },
  { id: 'horizontal', name: 'Horizontal clips', hint: 'Wide preview, timeline across the bottom', layout: { toolsLeft: false, timelineFull: true, timelineH: 240, showHook: true, showChecklist: true } },
  { id: 'timeline', name: 'Timeline first', hint: 'A tall timeline for B-roll and sounds', layout: { toolsLeft: false, timelineFull: true, timelineH: 380, showHook: false, showChecklist: true } },
  { id: 'minimal', name: 'Minimal', hint: 'Just preview, timeline and tools', layout: { toolsLeft: false, timelineFull: false, timelineH: 0, showHook: false, showChecklist: false } },
  { id: 'left', name: 'Tools on the left', hint: 'Mirror of the default', layout: { toolsLeft: true, timelineFull: false, timelineH: 0, showHook: true, showChecklist: true } },
];
const KEY = 'openclip_edit_layout_v1';
const read = (): EditLayout => { try { return { ...EDIT_LAYOUT_PRESETS[0].layout, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return EDIT_LAYOUT_PRESETS[0].layout; } };

export const useEditLayout = create<EditLayout & { set: (p: Partial<EditLayout>) => void }>((setState, get) => ({
  ...read(),
  set: (p) => {
    setState(p);
    const { set: _s, ...rest } = { ...get(), ...p }; void _s;
    try { localStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* ignore */ }
  },
}));
