import type { ClipData } from '@/types';

/** Map a source time to the exported clip's timeline (after silence cuts). */
export function makeSrcToOut(clip: ClipData, keeps: Array<{ start: number; end: number }> | null, map?: { outAt(t: number): number | null } | null) {
  return (t: number): number | null => {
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
}

/**
 * Add mono speech into a stereo 44.1 kHz float track at `startSec`.
 * `speed` > 1 plays it faster (resampling, so pitch rises slightly) to fit a
 * slot; `maxSec` stops it before the next line starts.
 */
export function placeSpeech(
  track: Float32Array, samples: Float32Array, sampleRate: number,
  startSec: number, opts: { speed?: number; maxSec?: number; gain?: number } = {},
): void {
  const SR = 44100;
  const speed = opts.speed ?? 1;
  const gain = opts.gain ?? 1;
  const ratio = (sampleRate / SR) * speed;
  const outLen = Math.floor(samples.length / ratio);
  const limit = opts.maxSec ? Math.min(outLen, Math.floor(opts.maxSec * SR)) : outLen;
  const start = Math.max(0, Math.floor(startSec * SR));
  const frames = track.length / 2;
  const fade = Math.floor(SR * 0.01);
  for (let i = 0; i < limit && start + i < frames; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const f = pos - i0;
    const v = ((samples[i0] ?? 0) * (1 - f) + (samples[i0 + 1] ?? 0) * f) * gain
      * Math.min(1, (limit - i) / fade);
    track[(start + i) * 2] += v;
    track[(start + i) * 2 + 1] += v;
  }
}

/** Encode mono float samples as a 16-bit WAV (for saving voice-overs). */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}
