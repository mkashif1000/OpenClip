import { useCallback, useRef } from 'react';
import { breakUndoGroup, redo, startUndoHistory, undo, useUndoState } from '@/lib/undoHistory';

/**
 * Undo/redo for the style studio, on top of the app-wide history
 * (lib/undoHistory records every change itself). `record(key)` marks where a
 * new step starts: a change to a different control is its own step, while
 * rapid changes to the same control (a slider drag) stay one.
 */
export function useStudioHistory() {
  startUndoHistory(); // started by the app; also here so the editor works on its own
  const lastKey = useRef('');
  const { canUndo, canRedo } = useUndoState();
  const record = useCallback((key: string) => {
    if (key !== lastKey.current) breakUndoGroup();
    lastKey.current = key;
  }, []);
  return { record, undo, redo, canUndo, canRedo };
}

export type StudioHistory = ReturnType<typeof useStudioHistory>;
