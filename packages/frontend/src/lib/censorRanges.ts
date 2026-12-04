import type { ClipData } from '@/types';
import { isSwearWord } from '@viral-clipper/shared/rendering/captionExtras';
import { timeToSeconds } from '@viral-clipper/shared/utils';

/**
 * Where each swear word is spoken, on the exported clip's timeline. Word
 * times are spread across each caption line by length, the same way the
 * captions highlight words, then mapped through the silence-cut list.
 */
export function swearRangesOut(clip: ClipData, keeps: Array<{ start: number; end: number }> | null, map?: { outAtClamped(t: number): number } | null): Array<{ start: number; end: number }> {
  const srcToOut = (t: number): number | null => {
    if (map) return map.outAtClamped(t);
    if (!keeps) return t - clip.start_time;
    let acc = 0;
    for (const k of keeps) {
      if (t < k.start) return acc;
      if (t <= k.end) return acc + (t - k.start);
      acc += k.end - k.start;
    }
    return null;
  };
  const out: Array<{ start: number; end: number }> = [];
  for (const e of clip.entries) {
    const a = timeToSeconds(e.start), b = timeToSeconds(e.end);
    const words = e.text.trim().split(/\s+/).filter(Boolean);
    if (!words.length || !(b > a)) continue;
    const total = words.reduce((n, w) => n + Math.max(w.length, 1), 0);
    let t = a;
    for (const w of words) {
      const d = (Math.max(w.length, 1) / total) * (b - a);
      if (isSwearWord(w)) {
        const s = srcToOut(t - 0.04), f = srcToOut(t + d + 0.04);
        if (s != null && f != null && f > s) out.push({ start: Math.max(0, s), end: f });
      }
      t += d;
    }
  }
  return out;
}
