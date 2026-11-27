/**
 * Smooth preview copies (like CapCut's preview quality).
 *
 * Long recordings are big (1080p/4K) and often have a keyframe only every
 * few seconds. Each time the preview jumps (over a cut, a scrub, the next
 * piece after a removed silence) the browser decodes from the previous
 * keyframe of that big file, so the picture freezes for a moment.
 *
 * For the clip being edited we make a small copy of just its stretch (plus
 * a few seconds either side): ~540p, a keyframe every third of a second and
 * the original sound. Jumps in it take a few milliseconds. The export always
 * uses the original file at full quality.
 *
 * Made with WebCodecs (hardware decode and encode, seconds for a minute of
 * video); ffmpeg is the fallback. One copy at a time, in the background.
 */

import { create } from 'zustand';
import type { ClipData, Project } from '@/types';

export type PreviewQuality = 'smooth' | 'full';
const QUALITY_KEY = 'openclip_preview_quality';
const INDEX_KEY = 'openclip_preview_copies_v1';
const MARGIN = 3; // seconds kept either side, so small trims don't need a new copy
const FPS = 30;
const GOP = 10;

export interface ProxyRecord { id: string; start: number; end: number; height: number; source: string }
type Status = 'idle' | 'making' | 'ready' | 'failed';

interface ProxyState {
  quality: PreviewQuality;
  records: Record<string, ProxyRecord>;
  status: Record<string, { s: Status; pct?: number; at?: number; range?: string }>;
  setQuality: (q: PreviewQuality) => void;
}

const readIndex = (): Record<string, ProxyRecord> => { try { return JSON.parse(localStorage.getItem(INDEX_KEY) || '{}'); } catch { return {}; } };
const writeIndex = (r: Record<string, ProxyRecord>) => { try { localStorage.setItem(INDEX_KEY, JSON.stringify(r)); } catch { /* full */ } };

export const useProxyStore = create<ProxyState>((set) => ({
  quality: ((): PreviewQuality => { try { return localStorage.getItem(QUALITY_KEY) === 'full' ? 'full' : 'smooth'; } catch { return 'smooth'; } })(),
  records: readIndex(),
  status: {},
  setQuality: (quality) => { try { localStorage.setItem(QUALITY_KEY, quality); } catch { /* ignore */ } set({ quality }); },
}));

const keyOf = (projectId: string, clipId: string) => `${projectId}:${clipId}`;
const setStatus = (k: string, s: Status, pct?: number, range?: string) => useProxyStore.setState((st) => ({ status: { ...st.status, [k]: { s, pct, at: Date.now(), range } } }));

/** Height of the copy for this device (smaller on slow laptops and phones). */
async function targetHeight(): Promise<number> {
  const { getPerformanceProfile } = await import('./performanceProfile');
  const tier = getPerformanceProfile().tier;
  return tier === 'low' ? 360 : tier === 'balanced' ? 540 : 720;
}

/** The copy covers this clip as it is now. */
export function proxyCovers(rec: ProxyRecord | undefined, clip: Pick<ClipData, 'start_time' | 'end_time'>, source: string): rec is ProxyRecord {
  return !!rec && rec.source === source && rec.start <= clip.start_time + 0.01 && rec.end >= clip.end_time - 0.01;
}

const queue: Array<() => Promise<void>> = [];
let running = false;
const pending = new Set<string>();
async function pump() {
  if (running) return;
  running = true;
  const { useProcessingStore } = await import('@/stores/processingStore');
  while (queue.length) {
    // An export needs the decoder and encoder: wait until it's done.
    while (useProcessingStore.getState().isProcessing) await new Promise((r) => setTimeout(r, 1500));
    try { await queue.shift()!(); } catch { /* reported per job */ }
  }
  running = false;
}

/** Make (or reuse) the smooth copy for a clip. Safe to call often. */
export function ensureClipProxy(project: Project, clip: ClipData): void {
  const source = project.video_file?.path;
  if (!source) return;
  const k = keyOf(project.project_id, clip.clip_id);
  if (proxyCovers(useProxyStore.getState().records[k], clip, source) || pending.has(k)) return;
  // After a failure, try again a minute later or when the clip's range changes.
  const range = `${clip.start_time}-${clip.end_time}`;
  const st = useProxyStore.getState().status[k];
  if (st?.s === 'failed' && st.range === range && Date.now() - (st.at ?? 0) < 60_000) return;
  pending.add(k);
  setStatus(k, 'making', 0);
  queue.unshift(async () => {
    try {
      const rec = await build(project, clip, source, (p) => setStatus(k, 'making', p));
      const old = useProxyStore.getState().records[k];
      const records = { ...useProxyStore.getState().records, [k]: rec };
      writeIndex(records);
      useProxyStore.setState({ records });
      setStatus(k, 'ready');
      if (old && old.id !== rec.id) void import('./opfs').then((o) => o.opfsDeleteFile(old.id)).catch(() => {});
    } catch (e) {
      console.warn('Smooth preview copy failed; previewing the original:', e);
      setStatus(k, 'failed', undefined, range);
    } finally { pending.delete(k); }
  });
  void pump();
}

/** Forget every copy of a project (they're rebuilt on demand). */
export async function dropProjectProxies(projectId: string): Promise<void> {
  const records = { ...useProxyStore.getState().records };
  const { opfsDeleteFile } = await import('./opfs');
  for (const [k, r] of Object.entries(records)) if (k.startsWith(`${projectId}:`)) { await opfsDeleteFile(r.id).catch(() => {}); delete records[k]; }
  writeIndex(records);
  useProxyStore.setState({ records });
}

/** Ids of all preview copies still in use (for the storage screen). */
export function liveProxyIds(): Set<string> {
  return new Set(Object.values(useProxyStore.getState().records).map((r) => r.id));
}

async function sourceSize(file: File, project: Project): Promise<{ w: number; h: number }> {
  const v = project.video_file;
  if (v?.width && v?.height) return { w: v.width, h: v.height };
  const url = URL.createObjectURL(file);
  try {
    const el = document.createElement('video');
    el.preload = 'metadata'; el.muted = true; el.src = url;
    await new Promise<void>((res, rej) => { el.onloadedmetadata = () => res(); el.onerror = () => rej(new Error('unreadable video')); });
    return { w: el.videoWidth, h: el.videoHeight };
  } finally { URL.revokeObjectURL(url); }
}

async function build(project: Project, clip: ClipData, source: string, onPct: (p: number) => void): Promise<ProxyRecord> {
  const { opfsReadFile, opfsWriteFile } = await import('./opfs');
  const file = await opfsReadFile(source);
  const total = project.video_file?.duration || Infinity;
  const start = Math.max(0, clip.start_time - MARGIN);
  const end = Math.min(total, clip.end_time + MARGIN);
  const dur = Math.max(0.5, end - start);
  const size = await sourceSize(file, project);
  const want = await targetHeight();
  const h = Math.min(want, size.h) & ~1;
  const w = Math.max(2, Math.round((size.w * h) / size.h / 2) * 2);
  const id = `${project.project_id}_preview_${clip.clip_id}_${Date.now().toString(36)}`;
  const ff = await import('./ffmpegService');

  let blob: Blob | null = null;
  try {
    const h264 = await encodeVideo(file, start, dur, w, h, (p) => onPct(Math.round(p * 80)));
    let aac: Uint8Array;
    try { aac = await ff.extractAudio(source, start, dur); }
    catch { aac = await ff.makeSilentAac(dur); }
    onPct(90);
    blob = await ff.muxVideoAudio(h264, aac, FPS);
  } catch (e) {
    if ((e as Error).name === 'FFmpegPreemptedError') throw e;
    console.warn('WebCodecs preview copy failed; using ffmpeg:', e);
    const bytes = await ff.createClipProxy(source, start, dur, h, GOP, (f) => onPct(Math.round(f * 100)));
    blob = new Blob([bytes as BlobPart], { type: 'video/mp4' });
  }
  await opfsWriteFile(id, blob);
  onPct(100);
  return { id, start, end, height: h, source };
}

/** Decode the stretch, scale it down, encode with a keyframe every GOP frames. */
async function encodeVideo(file: File, start: number, dur: number, w: number, h: number, onFrac: (f: number) => void): Promise<Uint8Array> {
  if (typeof VideoEncoder === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('WebCodecs unavailable');
  const { decodeClipFrames } = await import('./mp4Decoder');
  const { configureVideoEncoder, chunksToAnnexB } = await import('./encodeCore');
  const chunks: EncodedVideoChunk[] = [];
  let err: Error | null = null;
  const enc = new VideoEncoder({ output: (c) => chunks.push(c), error: (e) => { err = e as Error; } });
  if (!(await configureVideoEncoder(enc, w, h, FPS, false, Math.max(600_000, Math.round(w * h * FPS * 0.09))))) {
    enc.close(); throw new Error('No H.264 encoder');
  }
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d')!;
  const frames = Math.ceil(dur * FPS);
  const ac = new AbortController();
  try {
    await decodeClipFrames({
      file, startSec: start, durationSec: dur, fps: FPS, signal: ac.signal,
      paused: () => enc.encodeQueueSize > 6,
      onFrame: (src, i) => {
        if (err) throw err;
        ctx.drawImage(src, 0, 0, w, h);
        const vf = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(vf, { keyFrame: i % GOP === 0 });
        vf.close();
      },
      onProgress: (d) => onFrac(Math.min(1, d / frames)),
    });
    await enc.flush();
    if (err) throw err;
    return chunksToAnnexB(chunks);
  } finally { try { if (enc.state !== 'closed') enc.close(); } catch { /* closed */ } }
}
