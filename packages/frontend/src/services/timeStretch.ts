/**
 * Speed up or slow down speech without changing its pitch (WSOLA: overlapping
 * windows taken from the source at the speed's pace, each nudged to the spot
 * that lines up best with the previous one, then added together).
 *
 * Input and output are interleaved stereo floats. `speedAt` gives the speed at
 * a source time; the output follows the same timeline as makeOutMap().
 */
export function stretchStereo(pcm: Float32Array, sampleRate: number, srcStartSec: number, speedAt: (src: number) => number): Float32Array {
  const frames = pcm.length / 2;
  if (frames < 16) return pcm;
  const N = Math.max(256, Math.round(sampleRate * 0.04)); // window
  const Hs = N >> 1; // output hop (50 % overlap: Hann windows add up to 1)
  const tol = Math.round(sampleRate * 0.012); // how far a window may move to line up
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  // Where each output window reads from (source frame), following the speed.
  const reads: number[] = [];
  let pos = 0;
  while (pos < frames) {
    reads.push(pos);
    const v = speedAt(srcStartSec + (pos + Hs / 2) / sampleRate);
    pos += Hs * v;
  }
  const outFrames = reads.length * Hs + N;
  const out = new Float32Array(outFrames * 2);
  const mono = (i: number) => (i >= 0 && i < frames ? pcm[i * 2] + pcm[i * 2 + 1] : 0);

  let prevRead = -1;
  for (let k = 0; k < reads.length; k++) {
    let at = Math.round(reads[k]);
    if (prevRead >= 0) {
      // The natural continuation of the last window, and the best match near the planned spot.
      const ref = prevRead + Hs;
      let best = at, bestScore = -Infinity;
      const lo = Math.max(0, at - tol), hi = Math.min(frames - 1, at + tol);
      for (let c = lo; c <= hi; c += 4) {
        let s = 0;
        for (let i = 0; i < Hs; i += 8) s += mono(ref + i) * mono(c + i);
        if (s > bestScore) { bestScore = s; best = c; }
      }
      at = best;
    }
    prevRead = at;
    const o = k * Hs;
    for (let i = 0; i < N; i++) {
      const j = at + i;
      if (j >= frames) break;
      const w = win[i];
      out[(o + i) * 2] += pcm[j * 2] * w;
      out[(o + i) * 2 + 1] += pcm[j * 2 + 1] * w;
    }
  }
  // (The first 20 ms fade in: a single window covers them. Joins are faded anyway.)
  // Trim to the planned length (the source read past its end).
  let len = 0;
  { let s = 0; const total = frames / sampleRate; let o = 0; const h = 1 / 200;
    while (s < total - 1e-9) { const d = Math.min(h, total - s); o += d / speedAt(srcStartSec + s + d / 2); s += d; }
    len = Math.min(outFrames, Math.round(o * sampleRate)); }
  return out.slice(0, len * 2);
}
