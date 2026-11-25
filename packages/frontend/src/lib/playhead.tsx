import { useSyncExternalStore, type ReactNode } from 'react';

/**
 * The editor's playhead lives outside React state so a tick during playback
 * re-renders only what shows the time (the readout, the timeline needle, the
 * transcript highlight), not the whole editor with its tools and preview.
 */
export interface Playhead {
  get: () => number;
  set: (sec: number) => void;
  subscribe: (fn: () => void) => () => void;
}

export function createPlayhead(initial: number): Playhead {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (sec) => {
      if (sec === value) return;
      value = sec;
      subs.forEach((fn) => fn());
    },
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

export function usePlayhead(p: Playhead): number {
  return useSyncExternalStore(p.subscribe, p.get, p.get);
}

/** Render-prop wrapper: only its children re-render on playhead ticks. */
export function LivePlayhead({ playhead, children }: { playhead: Playhead; children: (sec: number) => ReactNode }) {
  return children(usePlayhead(playhead));
}
