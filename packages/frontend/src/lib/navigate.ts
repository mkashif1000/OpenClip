import { useUIStore } from '@/stores/uiStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useViewMode } from '@/stores/viewModeStore';
import type { TabId } from '@/types';

/** Where a setting lives: the main step, the panel inside it, and the section. */
export interface Where {
  tab?: TabId;
  /** Templates step panel: templates | captions | title | layout | color | brand */
  studio?: string;
  /** Edit step tool: transcript | text | layout | color | broll | sounds | cleanup */
  tool?: string;
  /** Section title (or an aria-label) to open and scroll to. */
  section?: string;
  settings?: 'transcription' | 'footage' | 'privacy' | 'models' | 'storage' | 'ai';
}

const listeners = new Set<(w: Where) => void>();
let pending: Where | null = null;

/** Listen for jumps (tabs that are already open). */
export function onNav(fn: (w: Where) => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
/** A tab that mounts after a jump reads where to go. */
export function takeNav(kind: 'studio' | 'tool'): string | null {
  const v = pending?.[kind] ?? null;
  if (pending && v) pending = { ...pending, [kind]: undefined };
  return v;
}

/** Go to a setting: switch step and panel, open its section, scroll it into view and flash it. */
export function goTo(w: Where): void {
  if (w.settings) { useSettingsStore.getState().openSettings(w.settings); return; }
  pending = w;
  // Only a tab that mounts because of this jump should read it.
  window.setTimeout(() => { if (pending === w) pending = null; }, 1500);
  // One revealed section at a time (stays until the next jump).
  useViewMode.getState().setReveal(w.section ?? null);
  if (w.tab) useUIStore.getState().setActiveTab(w.tab);
  listeners.forEach((fn) => fn(w));
  if (w.section) {
    const title = w.section;
    let tries = 0;
    const find = () => {
      const btn = [...document.querySelectorAll<HTMLElement>('section[data-accordion] button[aria-expanded]')]
        .find((b) => b.textContent?.trim().toLowerCase().startsWith(title.toLowerCase()));
      const el = btn?.closest('section') as HTMLElement | null
        ?? document.querySelector<HTMLElement>(`[aria-label="${CSS.escape(title)}"]`);
      if (!el) { if (++tries < 12) window.setTimeout(find, 120); return; }
      if (btn && btn.getAttribute('aria-expanded') === 'false') btn.click();
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('nav-flash');
      window.setTimeout(() => el.classList.remove('nav-flash'), 1600);
    };
    window.setTimeout(find, 80);
  }
}
