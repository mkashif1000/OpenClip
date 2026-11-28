/**
 * Write frame-rate timing into an H.264 stream's SPS, so the MP4 can be made
 * with a plain stream copy (seconds) instead of re-encoding the whole video
 * with x264 in WebAssembly (minutes on older laptops).
 *
 * WebCodecs encoders emit an SPS without VUI timing; some platforms then guess
 * 25 fps. This rewrites every SPS to carry timing_info (num_units_in_tick,
 * time_scale, fixed_frame_rate_flag). Anything unusual (scaling matrices,
 * pic_order_cnt_type 1, VUI that already has timing, HRD params) returns null
 * and the caller falls back to the x264 re-encode.
 */

class BitReader {
  private pos = 0;
  constructor(private b: Uint8Array) {}
  get left(): number { return this.b.length * 8 - this.pos; }
  u(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (this.pos >= this.b.length * 8) throw new Error('SPS: out of bits');
      v = v * 2 + ((this.b[this.pos >> 3] >> (7 - (this.pos & 7))) & 1);
      this.pos++;
    }
    return v;
  }
  ue(): number {
    let zeros = 0;
    while (this.u(1) === 0) { zeros++; if (zeros > 31) throw new Error('SPS: bad ue'); }
    return zeros ? 2 ** zeros - 1 + this.u(zeros) : 0;
  }
  se(): number { const k = this.ue(); return k % 2 ? (k + 1) / 2 : -k / 2; }
}

class BitWriter {
  private bits: number[] = [];
  u(n: number, v: number): void { for (let i = n - 1; i >= 0; i--) this.bits.push(Math.floor(v / 2 ** i) % 2); }
  ue(v: number): void {
    const x = v + 1, len = Math.floor(Math.log2(x));
    for (let i = 0; i < len; i++) this.bits.push(0);
    this.u(len + 1, x);
  }
  se(v: number): void { this.ue(v <= 0 ? -2 * v : 2 * v - 1); }
  bytes(): Uint8Array {
    // rbsp_trailing_bits: a 1 then zeros to the byte boundary.
    this.bits.push(1);
    while (this.bits.length % 8) this.bits.push(0);
    const out = new Uint8Array(this.bits.length / 8);
    for (let i = 0; i < out.length; i++) { let v = 0; for (let k = 0; k < 8; k++) v = v * 2 + this.bits[i * 8 + k]; out[i] = v; }
    return out;
  }
}

function unescapeRbsp(nal: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < nal.length; i++) {
    if (i >= 2 && nal[i] === 3 && nal[i - 1] === 0 && nal[i - 2] === 0 && out.length >= 2 && out[out.length - 1] === 0 && out[out.length - 2] === 0) continue;
    out.push(nal[i]);
  }
  return Uint8Array.from(out);
}

function escapeRbsp(rbsp: Uint8Array): Uint8Array {
  const out: number[] = [];
  let zeros = 0;
  for (const byte of rbsp) {
    if (zeros >= 2 && byte <= 3) { out.push(3); zeros = 0; }
    out.push(byte);
    zeros = byte === 0 ? zeros + 1 : 0;
  }
  return Uint8Array.from(out);
}

/** Rewrite one SPS NAL payload (without the start code, with its 1-byte header) to carry timing. */
export function spsWithTiming(nal: Uint8Array, fps: number): Uint8Array | null {
  try {
    const rbsp = unescapeRbsp(nal.subarray(1));
    const r = new BitReader(rbsp);
    const w = new BitWriter();
    const copyU = (n: number) => { const v = r.u(n); w.u(n, v); return v; };
    const copyUe = () => { const v = r.ue(); w.ue(v); return v; };
    const profile = copyU(8); copyU(8); copyU(8); // profile_idc, constraint flags, level_idc
    copyUe(); // seq_parameter_set_id
    if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
      const chroma = copyUe();
      if (chroma === 3) copyU(1);
      copyUe(); copyUe(); copyU(1);
      if (copyU(1)) return null; // scaling matrices: not handled
    }
    copyUe(); // log2_max_frame_num_minus4
    const poc = copyUe();
    if (poc === 0) copyUe();
    else if (poc === 1) return null;
    copyUe(); copyU(1); // max_num_ref_frames, gaps_in_frame_num_allowed
    copyUe(); copyUe(); // pic width/height in mbs
    const frameMbsOnly = copyU(1);
    if (!frameMbsOnly) copyU(1);
    copyU(1); // direct_8x8_inference
    if (copyU(1)) { copyUe(); copyUe(); copyUe(); copyUe(); } // frame cropping
    const tick = 1000, scale = Math.round(fps * 2 * tick);
    const vuiPresent = r.u(1);
    w.u(1, 1);
    if (!vuiPresent) {
      // A minimal VUI: nothing but timing.
      w.u(1, 0); w.u(1, 0); w.u(1, 0); w.u(1, 0); // aspect, overscan, video signal, chroma loc
      w.u(1, 1); w.u(32, tick); w.u(32, scale); w.u(1, 1); // timing
      w.u(1, 0); w.u(1, 0); w.u(1, 0); w.u(1, 0); // nal hrd, vcl hrd, pic_struct, bitstream_restriction
      return Uint8Array.from([nal[0], ...escapeRbsp(w.bytes())]);
    }
    if (copyU(1)) { const idc = copyU(8); if (idc === 255) { copyU(16); copyU(16); } }
    if (copyU(1)) copyU(1);
    if (copyU(1)) { copyU(3); copyU(1); if (copyU(1)) { copyU(8); copyU(8); copyU(8); } }
    if (copyU(1)) { copyUe(); copyUe(); }
    if (r.u(1)) return nal; // already has timing (most encoders): keep it as it is
    w.u(1, 1); w.u(32, tick); w.u(32, scale); w.u(1, 1);
    const nalHrd = copyU(1), vclHrd = copyU(1);
    if (nalHrd || vclHrd) return null;
    copyU(1); // pic_struct_present_flag
    if (copyU(1)) { copyU(1); copyUe(); copyUe(); copyUe(); copyUe(); copyUe(); copyUe(); }
    return Uint8Array.from([nal[0], ...escapeRbsp(w.bytes())]);
  } catch {
    return null;
  }
}

/** Test helper: the same SPS with its VUI removed (like encoders that write no timing). */
export function spsWithoutVui(nal: Uint8Array): Uint8Array | null {
  try {
    const r = new BitReader(unescapeRbsp(nal.subarray(1)));
    const w = new BitWriter();
    const cu = (n: number) => { const v = r.u(n); w.u(n, v); return v; };
    const ce = () => { const v = r.ue(); w.ue(v); return v; };
    const profile = cu(8); cu(8); cu(8); ce();
    if ([100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135].includes(profile)) {
      const chroma = ce(); if (chroma === 3) cu(1); ce(); ce(); cu(1); if (cu(1)) return null;
    }
    ce(); const poc = ce(); if (poc === 0) ce(); else if (poc === 1) return null;
    ce(); cu(1); ce(); ce(); if (!cu(1)) cu(1); cu(1); if (cu(1)) { ce(); ce(); ce(); ce(); }
    w.u(1, 0);
    return Uint8Array.from([nal[0], ...escapeRbsp(w.bytes())]);
  } catch { return null; }
}

/** Every SPS in an Annex B stream rewritten with timing, or null when any can't be. */
export function annexBWithTiming(stream: Uint8Array, fps: number): Uint8Array | null {
  const starts: Array<{ at: number; len: number }> = [];
  for (let i = 0; i + 3 <= stream.length; i++) {
    if (stream[i] === 0 && stream[i + 1] === 0 && stream[i + 2] === 1) {
      const four = i > 0 && stream[i - 1] === 0;
      starts.push({ at: four ? i - 1 : i, len: four ? 4 : 3 });
      i += 2;
    }
  }
  if (!starts.length) return null;
  const parts: Uint8Array[] = [];
  if (starts[0].at > 0) parts.push(stream.subarray(0, starts[0].at));
  let sawSps = false;
  for (let k = 0; k < starts.length; k++) {
    const s = starts[k], end = k + 1 < starts.length ? starts[k + 1].at : stream.length;
    const nal = stream.subarray(s.at + s.len, end);
    parts.push(stream.subarray(s.at, s.at + s.len));
    // B-frames (some hardware encoders use them): a plain copy into the MP4
    // would play frames out of order on Instagram & co. (looks like low fps).
    // Return null so the caller re-encodes with x264, which uses none.
    if (nal.length && ((nal[0] & 0x1f) === 1 || (nal[0] & 0x1f) === 5) && isBSlice(nal)) return null;
    if (nal.length && (nal[0] & 0x1f) === 7) {
      const fixed = spsWithTiming(nal, fps);
      if (!fixed) return null;
      parts.push(fixed);
      sawSps = true;
    } else parts.push(nal);
  }
  if (!sawSps) return null;
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Whether a slice NAL is a B slice (slice_type 1 or 6), read from the first bytes of its header. */
export function isBSlice(nal: Uint8Array): boolean {
  // Unescape the first bytes (drop emulation-prevention 0x03 after 0x0000).
  const head: number[] = [];
  for (let i = 1, zeros = 0; i < nal.length && head.length < 16; i++) {
    const b = nal[i];
    if (zeros >= 2 && b === 3) { zeros = 0; continue; }
    head.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  try {
    const r = new BitReader(Uint8Array.from(head));
    r.ue(); // first_mb_in_slice
    return r.ue() % 5 === 1;
  } catch { return false; }
}
