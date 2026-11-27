import { createContext, useContext, type ComponentType } from 'react';
import { vignetteCss } from '../rendering/videoGrade';

/** The whole-video colour (filter + vignette), shared with every video layer of a composition. */
export interface VideoGradeValue { filter: string; vignette: number }
export const VideoGradeContext = createContext<VideoGradeValue | null>(null);
export const useVideoGrade = () => useContext(VideoGradeContext);
/**
 * Preview copies start a few seconds before the clip, not at 0 like the
 * original: video layers subtract this from their source times.
 */
export const VideoOffsetContext = createContext(0);
export const useVideoOffset = () => useContext(VideoOffsetContext);
export const gradeStyle = (g: VideoGradeValue | null) => (g && g.filter !== 'none' ? { filter: g.filter } : {});

/** Vignette overlay (sits over the video and B-roll, under the captions). */
export function VignetteOverlay() {
  const g = useVideoGrade();
  if (!g || g.vignette <= 0.001) return null;
  return <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: vignetteCss(g.vignette) }} />;
}

const wrapped = new WeakMap<ComponentType<any>, ComponentType<any>>();
/** Wrap a composition so its video layers read `videoGrade` from props. */
export function withVideoGrade<P extends { videoGrade?: VideoGradeValue | null; videoOffsetSec?: number }>(C: ComponentType<P>): ComponentType<P> {
  let w = wrapped.get(C);
  if (!w) {
    w = (p: P) => <VideoOffsetContext.Provider value={p.videoOffsetSec ?? 0}><VideoGradeContext.Provider value={p.videoGrade ?? null}><C {...p} /></VideoGradeContext.Provider></VideoOffsetContext.Provider>;
    wrapped.set(C, w);
  }
  return w as ComponentType<P>;
}
