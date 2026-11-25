import { useCallback, useEffect, useRef, useState } from 'react';
import { useStyleStore } from '@/stores/styleStore';
import { useClipStore } from '@/stores/clipStore';
import type { ClipEdits, StyleConfig } from '@/types';

type LayoutEdits = Pick<ClipEdits, 'layout' | 'regionCrops' | 'layoutRange' | 'pipConfig' | 'titleColors' | 'customTitle'>;
interface Snap { styles: StyleConfig; clips: Record<string, LayoutEdits> }

const LAYOUT_KEYS = ['layout', 'regionCrops', 'layoutRange', 'pipConfig', 'titleColors', 'customTitle'] as const;

function snapshot(): Snap {
  const styles = JSON.parse(JSON.stringify(useStyleStore.getState().styles)) as StyleConfig;
  const clips: Snap['clips'] = {};
  for (const c of useClipStore.getState().clips) {
    const e: LayoutEdits = {};
    for (const k of LAYOUT_KEYS) if (c.edits?.[k] !== undefined) (e as Record<string, unknown>)[k] = JSON.parse(JSON.stringify(c.edits[k]));
    clips[c.clip_id] = e;
  }
  return { styles, clips };
}

async function restore(s: Snap) {
  useStyleStore.getState().setStyles(s.styles);
  const { clips, updateClip } = useClipStore.getState();
  await Promise.all(clips.map((c) => {
    const want = s.clips[c.clip_id];
    if (!want) return undefined;
    const edits = { ...(c.edits ?? {}) } as Record<string, unknown>;
    for (const k of LAYOUT_KEYS) { if (want[k] === undefined) delete edits[k]; else edits[k] = want[k]; }
    return updateClip(c.clip_id, { edits: edits as ClipEdits });
  }));
}

/**
 * Undo/redo for the style studio. Edits go straight to the project (it saves
 * itself); this keeps snapshots of the look and every clip's layout so any
 * change, including applying a template to all clips, can be taken back.
 * Rapid changes to the same control (a slider drag) count as one step.
 */
export function useStudioHistory() {
  const past = useRef<Snap[]>([]);
  const future = useRef<Snap[]>([]);
  const last = useRef({ key: '', time: 0 });
  const [, bump] = useState(0);

  const record = useCallback((key: string) => {
    const now = Date.now();
    if (last.current.key === key && now - last.current.time < 700) { last.current.time = now; return; }
    last.current = { key, time: now };
    past.current = [...past.current, snapshot()].slice(-80);
    future.current = [];
    bump((n) => n + 1);
  }, []);

  const undo = useCallback(async () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.unshift(snapshot());
    last.current.key = '';
    await restore(prev);
    bump((n) => n + 1);
  }, []);

  const redo = useCallback(async () => {
    const next = future.current.shift();
    if (!next) return;
    past.current.push(snapshot());
    last.current.key = '';
    await restore(next);
    bump((n) => n + 1);
  }, []);

  // Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z, Ctrl+Y (not while typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target as HTMLElement;
      if (t.matches('input:not([type=range]):not([type=checkbox]),textarea,select,[contenteditable="true"]')) return;
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); void (e.shiftKey ? redo() : undo()); }
      else if (k === 'y') { e.preventDefault(); void redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  return { record, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0 };
}

export type StudioHistory = ReturnType<typeof useStudioHistory>;
