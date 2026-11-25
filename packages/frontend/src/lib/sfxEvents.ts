import type { ClipData, StyleConfig } from '@/types';
import { autoZoomAt, keywordSet, normWord } from '@viral-clipper/shared/rendering/captionExtras';
import { timeToSeconds } from '@viral-clipper/shared/utils';

/**
 * When the automatic sound effects fire, on the output timeline:
 * a pop when an emoji appears, a whoosh when auto zoom punches in.
 */
export function sfxEvents(clip: ClipData, style: StyleConfig, keeps: Array<{ start: number; end: number }> | null): Array<{ t: number; kind: 'whoosh' | 'pop' }> {
  const toOut = (t: number): number | null => {
    if (!keeps) return t - clip.start_time;
    let acc = 0;
    for (const k of keeps) {
      if (t < k.start) return null;
      if (t <= k.end) return acc + (t - k.start);
      acc += k.end - k.start;
    }
    return null;
  };
  const out: Array<{ t: number; kind: 'whoosh' | 'pop' }> = [];
  const exp = style.export;
  if (exp.auto_emoji && clip.emojis?.length) {
    const want = new Set(clip.emojis.map((e) => e.word));
    for (const e of clip.entries) {
      const a = timeToSeconds(e.start), b = timeToSeconds(e.end);
      const words = e.text.trim().split(/\s+/).filter(Boolean);
      const total = words.reduce((n, w) => n + Math.max(w.length, 1), 0) || 1;
      let t = a;
      for (const w of words) {
        if (want.has(normWord(w))) { const o = toOut(t); if (o != null) out.push({ t: o, kind: 'pop' }); break; }
        t += (Math.max(w.length, 1) / total) * (b - a);
      }
    }
  }
  if (exp.auto_zoom) {
    const keys = keywordSet(clip.keywords, clip.entries);
    let prev = 1;
    for (const e of clip.entries) {
      const t = timeToSeconds(e.start) + 0.2;
      const z = autoZoomAt(clip.entries, keys, t);
      if (z > prev + 0.05) { const o = toOut(timeToSeconds(e.start)); if (o != null) out.push({ t: o, kind: 'whoosh' }); }
      prev = z;
    }
  }
  return out.sort((x, y) => x.t - y.t);
}
