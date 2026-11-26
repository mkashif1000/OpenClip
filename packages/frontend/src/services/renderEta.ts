/**
 * Whole-export time estimate. The export runs in stages (video frames, audio,
 * final file). Each stage has measurable work (frames, seconds of audio) and a
 * tail with no progress to report (flushing, bleeping, writing the file
 * index). Expected times come from how fast this device did each part last
 * time; while a stage runs, its live speed takes over. Percent is time-based
 * (elapsed / (elapsed + remaining)), so the bar and the "left" label always
 * agree, and it never goes backwards.
 */
import { getPerformanceProfile } from './performanceProfile';

export type EtaStage = 'video' | 'audio' | 'mux';

interface Rates {
  videoFps: number;   // output frames per second while rendering
  videoTail: number;  // seconds after the last frame (encoder flush)
  audioX: number;     // seconds of audio work per second of clip
  audioTail: number;  // seconds of fixed audio overhead (tools, bleep…)
  muxFps: number;     // frames per second while writing the final file
  muxTail: number;    // seconds after the last frame (file index, read-back)
}

const KEY = 'openclip:renderRates:v2';

function defaults(single: boolean): Rates {
  const tier = getPerformanceProfile().tier;
  const slow = tier === 'low' || single;
  return {
    videoFps: tier === 'low' ? 10 : tier === 'balanced' ? 22 : 40,
    videoTail: 0.5,
    audioX: slow ? 0.2 : 0.08,
    audioTail: slow ? 4 : 2,
    muxFps: slow ? 40 : tier === 'balanced' ? 90 : 160,
    muxTail: 1,
  };
}

type Store = Record<string, Partial<Rates>>;
const readStore = (): Store => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Store; } catch { return {}; } };

function loadRates(mode: string, single: boolean): Rates {
  const d = defaults(single);
  const r = readStore()[mode] ?? {};
  const ok = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  return {
    videoFps: ok(r.videoFps, 0.2, 3000) ? r.videoFps : d.videoFps,
    videoTail: ok(r.videoTail, 0, 120) ? r.videoTail : d.videoTail,
    audioX: ok(r.audioX, 0.001, 20) ? r.audioX : d.audioX,
    audioTail: ok(r.audioTail, 0, 300) ? r.audioTail : d.audioTail,
    muxFps: ok(r.muxFps, 0.2, 5000) ? r.muxFps : d.muxFps,
    muxTail: ok(r.muxTail, 0, 300) ? r.muxTail : d.muxTail,
  };
}

export interface EtaSnapshot { percent: number; eta: number }

interface StageRun { start: number; workDoneAt: number | null; end: number | null; frac: number; retried: boolean }

export function createRenderEta(opts: { frames: number; durationSec: number; singleThreadAudio?: boolean; start?: number; end?: number }) {
  const single = !!opts.singleThreadAudio;
  // Video speed doesn't depend on the audio tools; audio/mux speeds do.
  const mode = `${getPerformanceProfile().tier}:${single ? 'st' : 'mt'}`;
  const rates = loadRates(mode, single);
  const frames = Math.max(1, opts.frames);
  const dur = Math.max(0.1, opts.durationSec);
  const lo = opts.start ?? 4, hi = opts.end ?? 99;
  const work: Record<EtaStage, number> = { video: frames / rates.videoFps, audio: dur * rates.audioX, mux: frames / rates.muxFps };
  const tail: Record<EtaStage, number> = { video: rates.videoTail, audio: rates.audioTail, mux: rates.muxTail };
  const order: EtaStage[] = ['video', 'audio', 'mux'];
  const now = () => performance.now() / 1000;
  const t0 = now();
  const runs: Partial<Record<EtaStage, StageRun>> = { video: { start: t0, workDoneAt: null, end: null, frac: 0, retried: false } };
  let stage: EtaStage = 'video';
  let lastPercent = lo;
  let shownEta: number | null = null;
  let lastShownAt = t0;

  /** How much slower (>1) or faster (<1) this run is than expected, from finished stages and live speed. */
  const calibration = (): number => {
    let a = 0, e = 0;
    for (const s of order) {
      const r = runs[s];
      if (!r) continue;
      if (r.end != null) { a += r.end - r.start; e += work[s] + tail[s]; }
      else if (r.frac > 0.05 && now() - r.start > 2) { a += (now() - r.start) / r.frac; e += work[s]; }
    }
    return e > 0.5 && a > 0 ? Math.min(8, Math.max(0.2, a / e)) : 1;
  };

  const remaining = (): number => {
    const k = calibration();
    const r = runs[stage]!;
    const t = now();
    let cur: number;
    if (r.workDoneAt != null) {
      // Measured work is done; only the tail is left.
      const since = t - r.workDoneAt;
      const want = tail[stage] * k;
      cur = since < want ? want - since : 1 + since * 0.5; // longer than usual: say so
    } else {
      const el = t - r.start;
      const workLeft = r.frac > 0.05 && el > 2
        ? (el / r.frac) * (1 - r.frac)
        : Math.max(work[stage] * k * (1 - r.frac) - (r.frac > 0 ? 0 : el), 0);
      cur = workLeft + tail[stage] * k;
      // No progress at all and already past the expected time: it needs longer.
      if (r.frac === 0 && el > (work[stage] + tail[stage]) * k) cur = 2 + el * 0.5;
    }
    let rest = 0;
    for (const s of order.slice(order.indexOf(stage) + 1)) rest += (work[s] + tail[s]) * k;
    return cur + rest;
  };

  return {
    /** Move to the next stage (the previous one is finished). */
    stage(next: EtaStage) {
      const t = now();
      const r = runs[stage]!;
      r.end = t;
      if (r.workDoneAt == null) r.workDoneAt = t;
      stage = next;
      runs[next] = { start: t, workDoneAt: null, end: null, frac: 0, retried: false };
    },
    /** Progress of the measurable work in the current stage, 0..1. */
    progress(f: number) {
      const r = runs[stage]!;
      if (!Number.isFinite(f)) return;
      r.frac = Math.max(r.frac, Math.min(1, f));
      if (r.frac >= 0.995 && r.workDoneAt == null) r.workDoneAt = now();
    },
    /** The current stage had to be redone: don't learn speeds from it. */
    retried() {
      const r = runs[stage]!;
      r.retried = true; r.frac = 0; r.workDoneAt = null;
    },
    snapshot(): EtaSnapshot {
      const t = now();
      const elapsed = t - t0;
      const rem = remaining();
      const raw = lo + (hi - lo) * (elapsed / Math.max(0.001, elapsed + rem));
      lastPercent = Math.min(hi, Math.max(lastPercent, raw));
      const dt = t - lastShownAt;
      lastShownAt = t;
      const counted = shownEta == null ? rem : Math.max(0, shownEta - dt);
      // Good news arrives gently; bad news (it needs longer) shows quickly.
      shownEta = counted + (rem > counted ? 0.6 : 0.3) * (rem - counted);
      // The first seconds of a render say little about its speed.
      const settled = elapsed > 2.5 || (runs.video?.frac ?? 0) > 0.1 || stage !== 'video';
      return { percent: lastPercent, eta: settled ? Math.max(1, Math.round(shownEta)) : 0 };
    },
    /** Remember this device's speed for the next export (skipping redone stages). */
    finish() {
      const t = now();
      const r = runs[stage]!;
      r.end = t;
      if (r.workDoneAt == null) r.workDoneAt = t;
      const blend = (old: number, v: number | null) => (v == null || !Number.isFinite(v) || v < 0 ? old : old * 0.4 + v * 0.6);
      const workSec = (s: EtaStage) => { const x = runs[s]; return x && !x.retried && x.workDoneAt != null ? x.workDoneAt - x.start : null; };
      const tailSec = (s: EtaStage) => { const x = runs[s]; return x && !x.retried && x.end != null && x.workDoneAt != null ? x.end - x.workDoneAt : null; };
      const vw = workSec('video'), aw = workSec('audio'), mw = workSec('mux');
      const next: Rates = {
        videoFps: blend(rates.videoFps, vw && vw > 0.3 ? frames / vw : null),
        videoTail: blend(rates.videoTail, tailSec('video')),
        audioX: blend(rates.audioX, aw != null && aw > 0.05 ? aw / dur : null),
        audioTail: blend(rates.audioTail, tailSec('audio')),
        muxFps: blend(rates.muxFps, mw && mw > 0.3 ? frames / mw : null),
        muxTail: blend(rates.muxTail, tailSec('mux')),
      };
      try { const all = readStore(); all[mode] = next; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* storage full */ }
      const took: Record<string, number> = {};
      for (const s of order) { const x = runs[s]; if (x?.end != null) took[s] = Math.round((x.end - x.start) * 10) / 10; }
      return { mode, expected: Object.fromEntries(order.map((s) => [s, Math.round((work[s] + tail[s]) * 10) / 10])), took };
    },
  };
}
