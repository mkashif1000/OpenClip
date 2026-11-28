import { useSyncExternalStore } from 'react';
import { useClipStore } from '@/stores/clipStore';
import { useStyleStore } from '@/stores/styleStore';
import { getCurrentProjectId } from '@/stores/projectStore';
import type { ClipData, StyleConfig } from '@/types';

/**
 * One undo history for the whole app: every change to a clip (trim, title,
 * B-roll, sounds, music, layout…) and to the look (template, captions,
 * export settings) is recorded on its own, so Ctrl+Z works everywhere.
 *
 * The stores update immutably, so a snapshot just keeps references.
 * Quick runs of changes (a slider or bar drag) count as one step.
 */
type ClipPart = Pick<ClipData, 'start_time' | 'end_time' | 'duration' | 'edits' | 'title' | 'favorite'>;
interface Snap { project: string | null; styles: StyleConfig; clips: Map<string, ClipPart> }

const GROUP_MS = 600;
const LIMIT = 100;
let past: Snap[] = [];
let future: Snap[] = [];
let current: Snap | null = null;
let burstUntil = 0;
let restoring = false;
let started = false;
const listeners = new Set<() => void>();
let version = 0;
const notify = () => { version++; listeners.forEach((fn) => fn()); };

function partOf(c: ClipData): ClipPart {
  return { start_time: c.start_time, end_time: c.end_time, duration: c.duration, edits: c.edits, title: c.title, favorite: c.favorite };
}
function take(): Snap {
  const clips = new Map<string, ClipPart>();
  for (const c of useClipStore.getState().clips) clips.set(c.clip_id, partOf(c));
  return { project: getCurrentProjectId(), styles: useStyleStore.getState().styles, clips };
}
function sameClips(a: Snap, b: Snap): 'same' | 'edited' | 'different' {
  if (a.clips.size !== b.clips.size) return 'different';
  let edited = false;
  for (const [id, x] of a.clips) {
    const y = b.clips.get(id);
    if (!y) return 'different';
    if (x.edits !== y.edits || x.start_time !== y.start_time || x.end_time !== y.end_time || x.title !== y.title || x.favorite !== y.favorite) edited = true;
  }
  return edited ? 'edited' : 'same';
}

function onChange() {
  const next = take();
  if (restoring || !current) { current = next; return; }
  // A different project or a new set of clips starts a fresh history.
  const clipDiff = sameClips(current, next);
  if (next.project !== current.project || clipDiff === 'different') {
    past = []; future = []; current = next; burstUntil = 0; notify(); return;
  }
  if (clipDiff === 'same' && next.styles === current.styles) return;
  const now = Date.now();
  if (now > burstUntil) {
    past.push(current);
    if (past.length > LIMIT) past.shift();
    future = [];
    notify();
  }
  burstUntil = now + GROUP_MS;
  current = next;
}

async function apply(s: Snap) {
  restoring = true;
  try {
    if (s.styles !== useStyleStore.getState().styles) useStyleStore.getState().setStyles(s.styles);
    const { clips, updateClip } = useClipStore.getState();
    await Promise.all(clips.map((c) => {
      const want = s.clips.get(c.clip_id);
      if (!want) return undefined;
      const now = partOf(c);
      if (now.edits === want.edits && now.start_time === want.start_time && now.end_time === want.end_time && now.title === want.title && now.favorite === want.favorite) return undefined;
      return updateClip(c.clip_id, { ...want });
    }));
  } finally {
    restoring = false;
    current = take();
    burstUntil = 0;
  }
}

export async function undo(): Promise<void> {
  const prev = past.pop();
  if (!prev || !current) return;
  future.unshift(current);
  await apply(prev);
  notify();
}

export async function redo(): Promise<void> {
  const next = future.shift();
  if (!next || !current) return;
  past.push(current);
  await apply(next);
  notify();
}

/** Ends the current group, so the next change is its own undo step. */
export function breakUndoGroup(): void { burstUntil = 0; }

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && t.matches('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]),textarea,select,[contenteditable="true"],[contenteditable=""]');

/** Start recording and listen for Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y. Call once. */
export function startUndoHistory(): void {
  if (started) return;
  started = true;
  current = take();
  useClipStore.subscribe(onChange);
  useStyleStore.subscribe(onChange);
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
    // Inside a text field the browser's own undo edits the text.
    if (isTyping(e.target)) return;
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); void (e.shiftKey ? redo() : undo()); }
    else if (k === 'y') { e.preventDefault(); void redo(); }
  });
}

export function useUndoState(): { canUndo: boolean; canRedo: boolean } {
  useSyncExternalStore((fn) => { listeners.add(fn); return () => listeners.delete(fn); }, () => version, () => version);
  return { canUndo: past.length > 0, canRedo: future.length > 0 };
}

/** An automatic change (not something you did, e.g. layouts found for a clip): no undo step for it. */
export async function withoutUndo<T>(fn: () => Promise<T>): Promise<T> {
  const was = restoring;
  restoring = true;
  try { return await fn(); } finally { restoring = was; current = take(); }
}
