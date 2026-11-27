import { useEffect, useState } from 'react';
import { useProjectStore } from '@/stores/projectStore';
import { proxyCovers, useProxyStore } from '@/services/previewProxy';
import type { ClipData } from '@/types';

const cache = new Map<string, number[]>();

/**
 * The real loudness of the clip's audio, in `bins` bars (0–1), read from its
 * small preview copy (a few seconds of decoding, done once per clip).
 * Null until it's ready, or when there's no copy yet.
 */
export function useClipPeaks(clip: ClipData | null, bins = 120): number[] | null {
  const project = useProjectStore((s) => s.currentProject);
  const k = project && clip ? `${project.project_id}:${clip.clip_id}` : '';
  const rec = useProxyStore((s) => (k ? s.records[k] : undefined));
  const source = project?.video_file?.path ?? '';
  const ok = !!clip && proxyCovers(rec, clip, source);
  const key = ok ? `${rec!.id}:${clip!.start_time}:${clip!.end_time}:${bins}` : '';
  const [peaks, setPeaks] = useState<number[] | null>(() => (key ? cache.get(key) ?? null : null));
  useEffect(() => {
    if (!key || !rec || !clip) { setPeaks(null); return; }
    const hit = cache.get(key);
    if (hit) { setPeaks(hit); return; }
    let live = true;
    void (async () => {
      try {
        const { opfsReadFile } = await import('@/services/opfs');
        const buf = await (await opfsReadFile(rec.id)).arrayBuffer();
        const audio = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(buf);
        const data = audio.getChannelData(0), sr = audio.sampleRate;
        const a = Math.max(0, Math.floor((clip.start_time - rec.start) * sr));
        const b = Math.min(data.length, Math.floor((clip.end_time - rec.start) * sr));
        const step = Math.max(1, Math.floor((b - a) / bins));
        const out: number[] = [];
        for (let i = 0; i < bins; i++) {
          let sum = 0, n = 0;
          for (let j = a + i * step; j < Math.min(b, a + (i + 1) * step); j += 4) { sum += data[j] * data[j]; n++; }
          out.push(n ? Math.sqrt(sum / n) : 0);
        }
        const max = Math.max(1e-4, ...out);
        const norm = out.map((v) => Math.min(1, v / max));
        cache.set(key, norm);
        if (live) setPeaks(norm);
      } catch { if (live) setPeaks(null); }
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return peaks;
}
