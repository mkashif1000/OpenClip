import { create } from 'zustand';
import type { ClipData } from '@/types';

/** The clip the Templates preview is showing, so template cards can play it on hover. */
export interface StudioMedia { clip: ClipData | null; url: string | null; offsetSec: number; width: number; height: number; sourceAspect?: number }
export const useStudioMedia = create<StudioMedia>(() => ({ clip: null, url: null, offsetSec: 0, width: 1080, height: 1920 }));
