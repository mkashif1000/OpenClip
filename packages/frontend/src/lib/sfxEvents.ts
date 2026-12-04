import type { ClipData, StyleConfig } from '@/types';
import { normWord } from '@viral-clipper/shared/rendering/captionExtras';
import { zoomOn } from '@/lib/camera';
import { punchIns } from '@/lib/punchIns';
import { timeToSeconds } from '@viral-clipper/shared/utils';

/**
 * When the automatic sound effects fire, on the output timeline:
 * a pop when an emoji appears, a quick whoosh when auto zoom punches in.
 */
export function sfxEvents(clip: ClipData, style: StyleConfig, keeps: Array<{ start: number; end: number }> | null, map?: { outAt(t: number): number | null } | null): Array<{ t: number; kind: 'zoom' | 'pop' }> {
  const toOut = (t: number): number | null => {
    if (map) return map.outAt(t);
    if (!keeps) return t - clip.start_time;
    let acc = 0;
    for (const k of keeps) {
      if (t < k.start) return null;
      if (t <= k.end) return acc + (t - k.start);
      acc += k.end - k.start;
    }
    return null;
  };
  const out: Array<{ t: number; kind: 'zoom' | 'pop' }> = [];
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
  if (zoomOn(exp)) {
    // A whoosh where the camera moves in: the same punch-ins the picture uses (edited or automatic).
    const wins = punchIns(clip, exp);
    for (let i = 0; i < wins.length; i++) {
      const w = wins[i], before = wins[i - 1];
      const prev = before && w.start - before.end < 0.05 ? before.amount : 1;
      if (w.amount > prev + 0.05) { const o = toOut(w.start + 0.03); if (o != null) out.push({ t: o, kind: 'zoom' }); }
    }
  }
  return out.sort((x, y) => x.t - y.t);
}
