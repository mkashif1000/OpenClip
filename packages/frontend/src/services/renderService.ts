/**
 * Render service — coordinates client-side video encoding.
 *
 * Pipeline order (first that works wins):
 *   1. Render worker  — mp4 demux+decode → canvas overlays → VideoEncoder,
 *      all off the main thread so long renders don't jank the UI.
 *   2. Main-thread mp4 decode — same pipeline inline (worker unavailable).
 *   3. <video> seek capture — for containers mp4box can't demux.
 *   4. ffmpeg.wasm — chunked RGBA → H.264 when WebCodecs VideoEncoder is absent.
 *
 * The main thread always extracts audio and muxes the final MP4, so ffmpeg.wasm
 * only ever loads once (never inside the worker).
 */

import type { ClipData, StyleConfig, PIPConfig } from '@/types';
import { renderFrame, type LayoutType, type VideoSourceLike } from './canvasRenderer';
import {
  encodeMp4ClipToH264,
  encodeWithBrollToH264,
  emitFrame,
  configureVideoEncoder, bitrateFor,
  chunksToAnnexB,
  type ClipEncodeSpec,
  type FaceCenter,
  type BrollSegment,
} from './encodeCore';
import { ensureFontsLoaded } from './fontLoader';
import { emphasisFonts } from '@viral-clipper/shared/rendering/subtitleConfig';
import { getPerformanceProfile, yieldToBrowser } from './performanceProfile';
import type { AutoSplitFrame } from './autoSplitPolicy';

/** One user B-roll item ready to render (file read from browser storage). */
export interface BrollPlanItem {
  startSec: number;
  endSec: number;
  file: File;
  clipDurationSec: number;
  kind?: 'video' | 'image' | 'scene';
  scene?: import('@viral-clipper/shared/rendering/scenes').Scene;
  bigWord?: string;
  mask?: Blob | null;
  transition?: import('@viral-clipper/shared/rendering/brollFx').BrollTransition;
  transitionOut?: import('@viral-clipper/shared/rendering/brollFx').BrollTransition;
  placement?: { x: number; y: number; w: number; h: number } | null;
  crop?: { x: number; y: number; w: number; h: number } | null;
  /** Where in its video this piece starts (a lower row split around a higher one). */
  mediaOffsetSec?: number;
  grade?: import('@viral-clipper/shared/rendering/brollFx').BrollGrade;
  fit?: import('@viral-clipper/shared/rendering/brollFx').BrollFit;
  hud?: boolean;
  seed?: number;
}

export interface RenderJob {
  videoOpfsId: string;
  clip: ClipData;
  styleConfig: StyleConfig;
  logoOpfsId?: string | null;
  logoConfig?: { x: number; y: number; size: number; opacity: number } | null;
  musicOpfsId?: string | null;
  /** A bundled music bed (URL) when there's no project music. */
  musicUrl?: string | null;
  /** Lower the music under speech. */
  musicDuck?: boolean | 'light' | 'medium' | 'strong';
  musicVolume?: number;
  normalizeAudio?: boolean;
  /** 'shorts' = compressed, −14 LUFS. */
  loudness?: 'standard' | 'shorts';
  cleanAudio?: boolean;
  /** Enhance speech amounts, 0–100. */
  cleanNoise?: number;
  cleanVoice?: number;
  pipConfig?: PIPConfig | null;
  layoutType: LayoutType;
  pipStartSec?: number;
  pipEndSec?: number;
  outputWidth: number;
  outputHeight: number;
  fps: number;
  /** Source segments to keep (silence/filler removal). Omit for the full clip. */
  keepSegments?: Array<{ start: number; end: number }> | null;
  /** Clip speed at a source time (lib/clipSpeed); null = normal speed. */
  speedAt?: ((src: number) => number) | null;
  /** Smoothed face track for auto-centering the speaker. */
  faceTrack?: { at(t: number): { x: number; y: number } | null; listenerAt?(t: number): { x: number; y: number } | null } | null;
  /** Planned B-roll inserts (source-time spans + downloaded clip files). */
  brollPlan?: BrollPlanItem[] | null;
  /** Add a soft whoosh at each B-roll cut. */
  brollSfx?: boolean;
  /** The template's sound for B-roll cuts (SFX library id). */
  brollSfxSound?: string;
  /** Per-region source crops for split / gameplay layouts. */
  regionCrops?: Array<{ x: number; y: number; w: number; h: number }> | null;
  /** Clip-relative window the split layout applies in (null = whole clip). */
  layoutRange?: { start: number; end: number } | null;
  /** True when captions/overlays are remapped to output time 0..duration (Auto Hook / narrative). */
  stitched?: boolean;
}

export interface RenderProgress {
  clipId: string;
  percent: number;
  eta: number;
  currentFps: number;
  phase: 'verifying faces' | 'finding layouts' | 'extracting' | 'encoding' | 'muxing' | 'done';
}

type ProgressCallback = (p: RenderProgress) => void;

let currentController: AbortController | null = null;

/** Sources already known to have no audio stream (skip extraction attempts). */
const silentSources = new Set<string>();

/**
 * Render a single clip entirely in the browser.
 * Returns a Blob of the final MP4 file.
 */
export async function renderClip(
  job: RenderJob,
  onProgress: ProgressCallback,
): Promise<Blob> {
  currentController = new AbortController();
  const signal = currentController.signal;

  const { clip, styleConfig, videoOpfsId, outputWidth, outputHeight, fps } = job;

  // Silence/filler cuts: output frames map through a piecewise timeline so
  // video and audio share the exact same cut list.
  // Speed: the whole clip is one kept part played at its speed.
  const speedAt = job.speedAt ?? null;
  const keeps = job.keepSegments?.length ? job.keepSegments
    : speedAt ? [{ start: clip.start_time, end: clip.start_time + clip.duration }] : null;
  const timeMap = keeps ? (await import('@/lib/clipSpeed')).makeOutMap(keeps, speedAt) : null;
  const effectiveDuration = timeMap ? timeMap.duration : clip.duration;
  const totalFrames = Math.ceil(effectiveDuration * fps);
  const frameSrcTime = (i: number): number =>
    timeMap ? timeMap.srcAt(i / fps) : clip.start_time + i / fps;

  const { opfsGetBlobUrl, opfsReadFile } = await import('./opfs');
  const {
    extractAudio, extractConcatAudioAac, isWebCodecsSupported, ensureFFmpegLoaded, muxVideoAudio,
  } = await import('./ffmpegService');

  // H.264 requires even dimensions — round down so the canvas, VideoFrame and
  // encoder all agree.
  const outW = outputWidth - (outputWidth % 2);
  const outH = outputHeight - (outputHeight % 2);
  onProgress({ clipId: clip.clip_id, percent: 2, eta: 0, currentFps: 0, phase: 'encoding' });

  // The audio tools are needed at the end of every export. Stop any background
  // job using them (the preview proxy) so this render never waits behind it,
  // and load them now, while the video renders, instead of at the end.
  const ffTools = await import('./ffmpegService');
  ffTools.preemptBackground();
  void ensureFFmpegLoaded().catch(() => { /* retried when needed */ });
  const killOnAbort = () => ffTools.killFFmpeg();
  signal.addEventListener('abort', killOnAbort, { once: true });
  let ticker: ReturnType<typeof setInterval> | undefined;
  try {

  // Precompute per-frame source times and face centers so the encode spec is
  // fully serializable (plain data) and can cross into the worker unchanged.
  const frameSrcTimes = new Float64Array(totalFrames);
  for (let i = 0; i < totalFrames; i++) frameSrcTimes[i] = frameSrcTime(i);
  let faceCenters: (FaceCenter | null)[] | null = null;
  if (job.faceTrack) {
    faceCenters = new Array(totalFrames);
    for (let i = 0; i < totalFrames; i++) faceCenters[i] = job.faceTrack.at(frameSrcTimes[i]);
    // Reaction cutaways: every few seconds, at a line change, hold on the
    // listener for about a second (when a second person is in the shot).
    if (styleConfig.export?.reaction_shots && job.faceTrack.listenerAt) {
      const { timeToSeconds } = await import('@viral-clipper/shared/utils');
      let next = clip.start_time + 4;
      for (const e of clip.entries) {
        const t0 = timeToSeconds(e.start);
        if (t0 < next) continue;
        const end = t0 + 1.1;
        const seen = job.faceTrack.listenerAt(t0 + 0.4);
        if (seen) {
          for (let i = 0; i < totalFrames; i++) if (frameSrcTimes[i] >= t0 && frameSrcTimes[i] < end) faceCenters[i] = job.faceTrack.listenerAt(frameSrcTimes[i]) ?? seen;
          next = t0 + 5 + ((Math.round(t0 * 7) % 3));
        }
      }
    }
  }

  // Automatic layout (the layouts your videos have, picked once): a clip not
  // checked yet in Edit is checked here, and the result is saved to the clip
  // so the next export and the Edit preview use the same stretches.
  const autoSplitFrames: (AutoSplitFrame | null)[] | null = null;
  let renderClip = clip;
  if (outH > outW && job.layoutType === 'standard') {
    const { needsLayoutCheck } = await import('@/lib/autoLayouts');
    if (needsLayoutCheck(clip, styleConfig.export)) {
      signal.throwIfAborted();
      onProgress({ clipId: clip.clip_id, percent: 2, eta: 0, currentFps: 0, phase: 'finding layouts' });
      const { layoutsForExport, useLayoutCheck } = await import('@/stores/layoutCheckStore');
      const unsub = useLayoutCheck.subscribe((st) => {
        const f = st.progress[clip.clip_id];
        if (f !== undefined) onProgress({ clipId: clip.clip_id, percent: 2 + 8 * f, eta: 0, currentFps: 0, phase: 'finding layouts' });
      });
      try {
        const segments = await layoutsForExport(clip);
        if (segments) renderClip = { ...clip, edits: { ...(clip.edits ?? {}), layoutSegments: segments } };
      } finally { unsub(); }
      signal.throwIfAborted();
    }
  }

  const spec: ClipEncodeSpec = {
    clip: renderClip,
    styleConfig,
    logoConfig: job.logoConfig ?? null,
    pipConfig: job.pipConfig ?? null,
    layoutType: job.layoutType,
    pipStartSec: job.pipStartSec,
    pipEndSec: job.pipEndSec,
    outputWidth: outW,
    outputHeight: outH,
    fps,
    totalFrames,
    frameSrcTimes,
    faceCenters,
    autoSplitFrames,
    regionCrops: job.regionCrops ?? null,
    layoutRange: job.layoutRange ?? null,
    stitched: job.stitched,
  };

  // Logo: a File for the worker (cloned cheaply) + a decoded bitmap for the
  // main-thread paths.
  let logoImg: ImageBitmap | null = null;
  let logoFile: File | null = null;
  if (job.logoOpfsId) {
    try {
      logoFile = await opfsReadFile(job.logoOpfsId);
      logoImg = await createImageBitmap(logoFile);
    } catch {
      console.warn('Failed to load logo image');
      logoFile = null;
      logoImg = null;
    }
  }

  // Image intro/outro cards: decode them before the first frame.
  await (await import('@/lib/cardImages')).preloadCardImages(styleConfig?.export).catch(() => {});

  // Load caption/title fonts for the main-thread render paths (seek capture +
  // ffmpeg fallback draw with the document FontFaceSet). The worker path loads
  // its own copy. Best-effort — never blocks the render on a font failure.
  await ensureFontsLoaded([
    styleConfig?.subtitle?.font_name || 'Arial',
    styleConfig?.subtitle?.accent_font_name,
    ...emphasisFonts(styleConfig?.subtitle),
    clip.edits?.titleFont || styleConfig?.title?.font_name || 'Inter',
  ]).catch(() => {});

  // ffmpeg is needed for both audio extraction and the wasm fallback paths.
  signal.throwIfAborted();
  onProgress({ clipId: clip.clip_id, percent: 4, eta: 0, currentFps: 0, phase: 'encoding' });

  const webCodecsOk = await isWebCodecsSupported();
  const demuxStartSec = keeps ? Math.min(...keeps.map((k) => k.start)) : clip.start_time;
  const demuxEndSec = keeps ? Math.max(...keeps.map((k) => k.end)) : clip.start_time + clip.duration;
  const demuxDurationSec = Math.max(0.1, demuxEndSec - demuxStartSec);

  // One time-based estimate for the whole export: video frames, audio, and
  // writing the final file (see renderEta.ts).
  const { createRenderEta } = await import('./renderEta');
  const etaT = createRenderEta({ frames: totalFrames, durationSec: effectiveDuration, singleThreadAudio: ffTools.isSingleThreadCore() });
  const startEnc = performance.now();
  let phaseNow: RenderProgress['phase'] = 'encoding';
  let fpsNow = 0;
  let lastEmit = 0;
  const emit = (force = false) => {
    const t = performance.now();
    if (!force && t - lastEmit < 200) return;
    lastEmit = t;
    const snap = etaT.snapshot();
    onProgress({ clipId: clip.clip_id, percent: snap.percent, eta: snap.eta, currentFps: fpsNow, phase: phaseNow });
  };
  // Keep the countdown moving during quiet stretches (audio, final file).
  ticker = setInterval(() => emit(true), 1000);
  const setPhase = (stage: 'audio' | 'mux', phase: RenderProgress['phase']) => { etaT.stage(stage); phaseNow = phase; fpsNow = 0; emit(true); };
  const reportFrames = (done: number) => {
    const elapsed = (performance.now() - startEnc) / 1000;
    fpsNow = Math.round(done / Math.max(elapsed, 0.001));
    etaT.progress(done / Math.max(totalFrames, 1));
    emit();
  };

  let mp4Blob: Blob;
  let videoH264: Uint8Array | null = null;
  // B-roll output-frame ranges, populated when the broll encoder actually runs;
  // used to seed the whoosh SFX track at each cut. Stays empty when there's no
  // broll (or it failed), so SFX never fires on plain renders.
  const brollOutSec: number[] = [];

  if (webCodecsOk) {
    // 0) B-roll path — composite stock footage over the planned spans. Runs on
    //    the main thread (multi-source segmented decode). On any failure it
    //    leaves videoH264 null so the normal paths render the clip without B-roll.
    if (job.brollPlan?.length) {
      try {
        const srcFile = await opfsReadFile(videoOpfsId);
        const brolls: BrollSegment[] = [];
        for (const item of job.brollPlan) {
          // Map the source-time span to output frame indices via the (monotonic)
          // frameSrcTimes, so it lands correctly even with silence cuts applied.
          let startFrame = -1;
          let endFrame = -1;
          for (let i = 0; i < totalFrames; i++) {
            const t = frameSrcTimes[i];
            if (startFrame < 0 && t >= item.startSec) startFrame = i;
            if (t < item.endSec) endFrame = i + 1;
          }
          if (startFrame >= 0 && endFrame > startFrame) {
            brolls.push({
              file: item.file, startFrame, endFrame, clipDurationSec: item.clipDurationSec,
              kind: item.kind, transition: item.transition, transitionOut: item.transitionOut, placement: item.placement, crop: item.crop ?? null,
              mediaOffsetSec: item.mediaOffsetSec ?? 0,
              grade: item.grade, fit: item.fit, hud: item.hud, seed: item.seed,
              scene: item.scene, bigWord: item.bigWord, mask: item.mask ?? null,
            });
          }
        }
        if (brolls.length) {
          videoH264 = await encodeWithBrollToH264({
            ...spec, sourceFile: srcFile, logoImg, brolls, signal, onProgress: reportFrames,
          });
          if (videoH264) {
            for (const b of brolls) {
              brollOutSec.push(b.startFrame / fps, b.endFrame / fps);
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        console.warn('B-roll render failed; rendering without B-roll:', err);
        videoH264 = null;
      }
    }

    // 1) Worker path — heavy work off the main thread.
    if (!videoH264) {
      try {
        const srcFile = await opfsReadFile(videoOpfsId);
        videoH264 = await renderViaWorker({
          file: srcFile, logoFile, spec, demuxStartSec, demuxDurationSec, signal, onFrames: reportFrames,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        console.warn('Worker render unavailable; falling back to main-thread encode:', err);
      }
    }

    // 2) Main-thread mp4 decode (worker missing or failed before producing output).
    if (!videoH264) {
      try {
        const srcFile = await opfsReadFile(videoOpfsId);
        videoH264 = await encodeMp4ClipToH264({
          ...spec, file: srcFile, logoImg, demuxStartSec, demuxDurationSec, signal, onProgress: reportFrames,
        });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        console.warn('MP4 decode encode failed; trying <video> seek capture:', err);
      }
    }

    // 3) <video> seek capture (non-MP4 containers / exotic codecs).
    if (!videoH264) {
      const videoUrl = await opfsGetBlobUrl(videoOpfsId);
      const video = document.createElement('video');
      video.src = videoUrl;
      video.muted = true;
      video.preload = 'auto';
      try {
        await new Promise<void>((resolve, reject) => {
          video.onloadedmetadata = () => resolve();
          video.onerror = () => reject(new Error('Video load failed'));
        });
        videoH264 = await encodeViaSeek({ video, spec, logoImg, signal, onProgress: reportFrames });
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') throw err;
        console.warn('Seek capture failed; falling back to ffmpeg.wasm:', err);
      } finally {
        URL.revokeObjectURL(videoUrl);
      }
    }
  }

  // ─── Extract audio (with music + SFX if applicable) ───────────────────────
  // Done AFTER video so we know whether B-roll fired and only mix the whoosh
  // SFX into the audio when there are real cuts to punctuate.
  setPhase('audio', 'extracting');
  signal.throwIfAborted();
  // The clip's own music timing, fades and ducking (Edit → timeline / Sounds), mapped onto the exported timeline.
  const musicPlace = await (async () => {
    const { musicRangeOf, musicDuckOf } = await import('@/lib/musicPlan');
    const r = musicRangeOf(clip);
    const toOut = (t: number): number => (timeMap ? timeMap.outAtClamped(t) : t - clip.start_time);
    const m = clip.edits?.music;
    return {
      startSec: toOut(r.start), endSec: toOut(r.end), fadeIn: m?.fadeIn ?? 0, fadeOut: m?.fadeOut ?? 0,
      duck: m?.duck ?? musicDuckOf(clip, { music_duck: job.musicDuck }),
    };
  })();
  const music = job.musicOpfsId
    ? { fileId: job.musicOpfsId, volume: job.musicVolume ?? 0.1, ...musicPlace }
    : job.musicUrl ? { url: job.musicUrl, volume: job.musicVolume ?? 0.14, ...musicPlace } : null;

  const SFX_SR = 44100;
  let sfx: { pcm: Uint8Array; sampleRate: number } | null = null;
  let dubbed = false;
  {
    // B-roll whooshes plus the automatic sound effects (synthesised, not AI).
    const events: Array<{ t: number; kind: import('./sfxBuilder').AutoSfxKind }> = [];
    // Template cut sounds placed on the B-roll pieces themselves (editable in the timeline) replace the automatic ones.
    const linkedCutSounds = (clip.edits?.sfx ?? []).some((x) => x.brollId);
    if (job.brollSfx && !linkedCutSounds) for (const t of brollOutSec) events.push({ t, kind: 'whoosh' });
    // Clips whose automatic sounds were placed on the timeline already carry them (edited or not).
    if ((styleConfig.export?.sound_effects || styleConfig.export?.sfx_auto) && !clip.edits?.sfxFilled) {
      const { sfxEvents } = await import('@/lib/sfxEvents');
      events.push(...sfxEvents(clip, styleConfig, keeps, timeMap));
    }
    let track: Float32Array | null = null;
    if (events.length) {
      try {
        const { buildSfxTrack } = await import('./sfxBuilder');
        const pcm = await buildSfxTrack(events, effectiveDuration, SFX_SR, job.brollSfxSound);
        if (pcm) track = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
      } catch (err) {
        console.warn('SFX track build failed; rendering without sound effects:', err);
      }
    }
    // Voice-overs and dubbing are mixed into the same added track.
    const voiceovers = clip.edits?.voiceovers ?? [];
    const dubLang = styleConfig.export?.caption_language;
    const dubVoice = await (await import('@/lib/dubVoice')).resolveDubVoice(styleConfig.export, clip);
    if (styleConfig.export?.dub_voice && !dubVoice) console.warn('Dubbing skipped: the voice isn’t downloaded or doesn’t match the caption language.');
    const dubLines = dubVoice && dubLang ? clip.translations?.[dubLang] : undefined;
    if (voiceovers.length || dubLines) {
      const { makeSrcToOut, placeSpeech } = await import('@/lib/voiceTrack');
      const toOut = makeSrcToOut(clip, keeps, timeMap);
      track ??= new Float32Array(Math.ceil(effectiveDuration * SFX_SR) * 2);
      for (const vo of voiceovers) {
        try {
          const file = await opfsReadFile(vo.fileId);
          const decoded = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(await file.arrayBuffer());
          const at = toOut(vo.at);
          if (at != null) placeSpeech(track, decoded.getChannelData(0), decoded.sampleRate, at);
        } catch (err) { console.warn('Voice-over skipped:', err); }
      }
      if (dubLines) {
        const { speak } = await import('./ttsService');
        const { timeToSeconds } = await import('@viral-clipper/shared/utils');
        for (let i = 0; i < clip.entries.length; i++) {
          signal.throwIfAborted();
          const text = dubLines[i]?.trim();
          if (!text) continue;
          const startOut = toOut(timeToSeconds(clip.entries[i].start));
          if (startOut == null) continue;
          const nextOut = i + 1 < clip.entries.length ? toOut(timeToSeconds(clip.entries[i + 1].start)) : effectiveDuration;
          const slot = Math.max(0.3, (nextOut ?? effectiveDuration) - startOut);
          try {
            const { samples, sampleRate } = await speak(text, dubVoice);
            const natural = samples.length / sampleRate;
            // Up to 30 % faster to fit the line's slot; anything longer is cut at the next line.
            const speed = Math.min(1.3, Math.max(1, natural / slot));
            placeSpeech(track, samples, sampleRate, startOut, { speed, maxSec: slot + 0.15 });
            dubbed = true;
          } catch (err) { console.warn('Dub line skipped:', err); }
        }
      }
    }
    // Sound effects you placed in the Edit tab.
    const placed = clip.edits?.sfx ?? [];
    if (placed.length) {
      const [{ makeSrcToOut }, { sfxSamples, sfxSyncSec, mixInto }] = await Promise.all([import('@/lib/voiceTrack'), import('@/lib/sfxSounds')]);
      const toOut = makeSrcToOut(clip, keeps, timeMap);
      track ??= new Float32Array(Math.ceil(effectiveDuration * SFX_SR) * 2);
      for (const p of placed) {
        try {
          const at = toOut(p.at);
          const samples = at != null ? await sfxSamples(p.sound, SFX_SR) : null;
          // `at` is the moment the sound should hit; start it early by its sync point.
          if (samples && at != null) mixInto(track, samples, SFX_SR, at - sfxSyncSec(p.sound), p.volume ?? 1, p.fadeIn ?? 0, p.fadeOut ?? 0);
        } catch (err) { console.warn('Sound effect skipped:', err); }
      }
    }
    if (track) sfx = { pcm: new Uint8Array(track.buffer, track.byteOffset, track.byteLength), sampleRate: SFX_SR };
  }

  let audioAac: Uint8Array | null = null;
  // Only duck the original when a dub track was actually built.
  const dubbing = dubbed;
  const ffm = await import('./ffmpegService');
  // Dubbing keeps the original quietly underneath for room sound and laughs.
  ffm.setSourceVolume(dubbing ? 0.12 : 1);
  ffm.setLoudness(job.loudness ?? 'standard');
  ffm.setCleanLevels(job.cleanNoise, job.cleanVoice);
  if (!silentSources.has(videoOpfsId)) try {
    audioAac = await ffRetry('Getting the audio', () => (keeps
      ? extractConcatAudioAac(videoOpfsId, keeps, music, sfx, job.normalizeAudio, job.cleanAudio, (f) => { etaT.progress(f); emit(); }, speedAt)
      : extractAudio(videoOpfsId, clip.start_time, clip.duration, music, sfx, job.normalizeAudio, job.cleanAudio, (f) => { etaT.progress(f); emit(); })), signal, true, () => etaT.retried());
  } catch (err) {
    signal.throwIfAborted();
    // Only a source that genuinely has no audio stream gets a silent track.
    // Any other failure still fails the clip, so nobody silently loses sound.
    const { lastRunHadNoAudio } = await import('./ffmpegService');
    if (!lastRunHadNoAudio()) throw err;
    console.warn('Source has no audio stream; exporting with a silent track.');
    silentSources.add(videoOpfsId);
  } finally {
    ffm.setSourceVolume(1);
  }
  ffm.setSourceVolume(1);
  if (!audioAac) audioAac = await ffRetry('Making a silent track', () => ffTools.makeSilentAac(effectiveDuration), signal, false, () => etaT.retried());
  // (When dubbing, the original is already quiet, so the bleep would only cut the dub.)
  else if (styleConfig.export?.censor_bleep && !dubbing) {
    // Bleep swear words on the output timeline (after any silence cuts).
    try {
      const { swearRangesOut } = await import('@/lib/censorRanges');
      const ranges = swearRangesOut(clip, keeps, timeMap);
      const src = audioAac;
      if (ranges.length) audioAac = await ffRetry('Bleeping', () => ffTools.bleepAac(src, ranges, effectiveDuration), signal, false, () => etaT.retried());
    } catch (err) {
      signal.throwIfAborted();
      console.warn('Bleep failed; exporting without it:', err);
    }
  }

  if (videoH264) {
    setPhase('mux', 'muxing');
    const v = videoH264, a = audioAac;
    mp4Blob = await ffRetry('Saving the video file', () => muxVideoAudio(v, a, fps, (f) => { etaT.progress(f); emit(); }), signal, false, () => etaT.retried());
  } else {
    // 4) Last resort: chunked ffmpeg.wasm encode.
    const videoUrl = await opfsGetBlobUrl(videoOpfsId);
    const video = document.createElement('video');
    video.src = videoUrl;
    video.muted = true;
    video.preload = 'auto';
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('Video load failed'));
      });
      mp4Blob = await encodeWithFFmpegFallback({
        video, spec, logoImg, audioAac, signal,
        onProgress: (pct, etaS) =>
          onProgress({ clipId: clip.clip_id, percent: 4 + pct * 91, eta: etaS, currentFps: 0, phase: 'encoding' }),
      });
    } finally {
      URL.revokeObjectURL(videoUrl);
    }
  }

  // Cleanup
  logoImg?.close();

  const timing = etaT.finish();
  console.info('[export timing] expected vs actual seconds', timing);
  onProgress({ clipId: clip.clip_id, percent: 100, eta: 0, currentFps: 0, phase: 'done' });
  return mp4Blob;
  } finally {
    clearInterval(ticker);
    signal.removeEventListener('abort', killOnAbort);
  }
}

/**
 * Run an audio-tools step; when it fails or stalls, start ffmpeg afresh and
 * try again, then once more on the single-thread core (which never deadlocks).
 */
async function ffRetry<T>(label: string, fn: () => Promise<T>, signal: AbortSignal, audioStep = false, onRetry?: () => void): Promise<T> {
  const ffm = await import('./ffmpegService');
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    signal.throwIfAborted();
    try {
      return await fn();
    } catch (err) {
      signal.throwIfAborted();
      if ((err as Error)?.name === 'AbortError') throw err;
      // A source with no audio at all is handled by the caller (silent track).
      if (audioStep && ffm.lastRunHadNoAudio()) throw err;
      lastErr = err;
      console.warn(`${label} failed (try ${attempt} of 3):`, err);
      onRetry?.();
      if (attempt < 3) await ffm.restartFFmpeg(attempt >= 2);
    }
  }
  throw new Error(`${label} failed after 3 tries: ${(lastErr as Error)?.message ?? String(lastErr)}`);
}

/**
 * Run the worker render pipeline and resolve with the H.264 Annex B stream.
 * Rejects (so the caller falls back) if the worker can't be created, errors, or
 * the platform lacks Worker/OffscreenCanvas.
 */
async function renderViaWorker(opts: {
  file: File;
  logoFile: File | null;
  spec: ClipEncodeSpec;
  demuxStartSec: number;
  demuxDurationSec: number;
  signal: AbortSignal;
  onFrames: (framesDone: number) => void;
}): Promise<Uint8Array> {
  const { file, logoFile, spec, demuxStartSec, demuxDurationSec, signal, onFrames } = opts;
  // Uploaded fonts have to travel with the job: the worker has its own font set.
  const { customFontPayload } = await import('./customFonts');
  const customFonts = await customFontPayload([
    spec.styleConfig?.subtitle?.font_name, spec.styleConfig?.subtitle?.accent_font_name,
    ...emphasisFonts(spec.styleConfig?.subtitle),
    spec.clip?.edits?.titleFont, spec.styleConfig?.title?.font_name,
  ]);

  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
    return Promise.reject(new Error('Worker/OffscreenCanvas unavailable'));
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./renderWorker.ts', import.meta.url), { type: 'module' });
    } catch (e) {
      reject(e);
      return;
    }

    const onAbort = () => { try { worker.postMessage({ type: 'abort' }); } catch { /* terminated */ } };
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
      try { worker.terminate(); } catch { /* ignore */ }
    };
    signal.addEventListener('abort', onAbort);

    worker.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m?.type === 'progress') { onFrames(m.framesDone); return; }
      if (m?.type === 'done') { cleanup(); resolve(new Uint8Array(m.h264 as ArrayBuffer)); return; }
      if (m?.type === 'error') {
        cleanup();
        reject(Object.assign(new Error(m.message || 'render worker error'), { name: m.name || 'Error' }));
      }
    };
    worker.onerror = (e) => { cleanup(); reject(new Error(`render worker error: ${e.message || 'unknown'}`)); };
    worker.onmessageerror = () => { cleanup(); reject(new Error('render worker message error')); };

    try {
      worker.postMessage({
        type: 'render',
        file,
        logoFile,
        customFonts,
        clip: spec.clip,
        styleConfig: spec.styleConfig,
        logoConfig: spec.logoConfig ?? null,
        pipConfig: spec.pipConfig ?? null,
        layoutType: spec.layoutType,
        pipStartSec: spec.pipStartSec,
        pipEndSec: spec.pipEndSec,
        outputWidth: spec.outputWidth,
        outputHeight: spec.outputHeight,
        fps: spec.fps,
        totalFrames: spec.totalFrames,
        frameSrcTimes: spec.frameSrcTimes,
        faceCenters: spec.faceCenters,
        autoSplitFrames: spec.autoSplitFrames ?? null,
        regionCrops: spec.regionCrops ?? null,
        layoutRange: spec.layoutRange ?? null,
        stitched: spec.stitched,
        demuxStartSec,
        demuxDurationSec,
      });
    } catch (e) {
      cleanup();
      reject(e);
    }
  });
}

/**
 * Main-thread <video> seek capture → H.264 Annex B. Used when mp4box can't
 * demux the source. Slower (bound to seek latency) but works for anything the
 * browser can play.
 */
async function encodeViaSeek(opts: {
  video: HTMLVideoElement;
  spec: ClipEncodeSpec;
  logoImg: ImageBitmap | null;
  signal: AbortSignal;
  onProgress: (framesDone: number) => void;
}): Promise<Uint8Array> {
  const { video, spec, logoImg, signal, onProgress } = opts;
  // Seeking cannot attest which decoded frame is displayed. Never apply a
  // verified split using the requested seek time as a substitute timestamp.
  const seekSpec: ClipEncodeSpec = { ...spec, autoSplitFrames: null };

  const encodedChunks: EncodedVideoChunk[] = [];
  let encoderError: Error | null = null;
  const canvas = new OffscreenCanvas(spec.outputWidth, spec.outputHeight);

  const encoder = new VideoEncoder({
    output: (chunk) => encodedChunks.push(chunk),
    error: (e) => { encoderError = e as Error; },
  });

  const configured = await configureVideoEncoder(encoder, spec.outputWidth, spec.outputHeight, spec.fps, !!spec.preferSoftware, bitrateFor(spec));
  if (!configured) {
    try { encoder.close(); } catch { /* ignore */ }
    throw new Error('VideoEncoder: no supported H.264 configuration for this output');
  }

  try {
    for (let i = 0; i < spec.totalFrames; i++) {
      signal.throwIfAborted();
      if (encoderError) throw encoderError;
      await seekVideo(video, spec.frameSrcTimes[i]);
      if (encoderError) throw encoderError;
       while (encoder.encodeQueueSize > getPerformanceProfile().encoderQueueLimit) {
        await new Promise((r) => setTimeout(r, 0));
        signal.throwIfAborted();
        if (encoderError) throw encoderError;
      }
       emitFrame(encoder, canvas, seekSpec, logoImg, i, video as VideoSourceLike);
       onProgress(i + 1);
       if ((i + 1) % getPerformanceProfile().shouldYieldEveryFrames === 0) await yieldToBrowser();
    }
    if (encoderError) throw encoderError;
    await encoder.flush();
    if (encoderError) throw encoderError;
    const h264 = chunksToAnnexB(encodedChunks);
    const { countAnnexBFrames } = await import('./encodeCore');
    const got = countAnnexBFrames(h264);
    if (got < spec.totalFrames * 0.9) throw new Error(`Seek capture: the video encoder returned ${got} of ${spec.totalFrames} frames`);
    return h264;
  } finally {
    try { if (encoder.state !== 'closed') encoder.close(); } catch { /* ignore */ }
  }
}

/**
 * ffmpeg.wasm fallback path: render frames and encode in bounded segments so
 * the whole clip's raw RGBA never sits in memory at once (that OOMed on real
 * clips). Each segment is encoded to H.264 Annex B and the segments are
 * concatenated, then muxed with the audio.
 */
async function encodeWithFFmpegFallback(opts: {
  video: HTMLVideoElement;
  spec: ClipEncodeSpec;
  logoImg: ImageBitmap | null;
  audioAac: Uint8Array;
  signal: AbortSignal;
  onProgress: (pct: number, eta: number) => void;
}): Promise<Blob> {
  const { video, spec, logoImg, audioAac, signal, onProgress } = opts;
  const { encodeRgbaFramesToH264, muxVideoAudio } = await import('./ffmpegService');

  const { outputWidth, outputHeight, fps, totalFrames } = spec;

  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  // Bound memory: ~one segment of raw RGBA at a time. A 1080x1920 frame is
  // ~8 MB, so without this a few minutes of footage would buffer many GB.
  const frameSize = outputWidth * outputHeight * 4;
  const MEM_BUDGET = 128 * 1024 * 1024; // ~128 MB of raw frames per segment
  const segFrames = Math.max(1, Math.min(Math.floor(MEM_BUDGET / frameSize), Math.round(fps * 4)));

  const h264Parts: Uint8Array[] = [];
  let batch: Uint8Array[] = [];

  const flushBatch = async () => {
    if (!batch.length) return;
    h264Parts.push(await encodeRgbaFramesToH264(batch, fps, outputWidth, outputHeight));
    batch = [];
  };

  const startTime = performance.now();
  for (let i = 0; i < totalFrames; i++) {
    signal.throwIfAborted();

    const videoTimeSec = spec.frameSrcTimes[i];
    await seekVideo(video, videoTimeSec);

    renderFrame({
      video, canvas,
      currentTimeSec: videoTimeSec,
      clipStartSec: spec.clip.start_time,
      ...(spec.stitched ? { overlayTimeSec: i / fps, overlayClipStartSec: 0 } : {}),
      clip: spec.clip,
      styleConfig: spec.styleConfig,
      logoImg,
      logoConfig: spec.logoConfig ?? null,
      pipConfig: spec.pipConfig ?? null,
      layoutType: spec.layoutType,
      pipStartSec: spec.pipStartSec,
      pipEndSec: spec.pipEndSec,
      width: outputWidth, height: outputHeight,
      faceCenter: spec.faceCenters?.[i] ?? null,
      autoSplitFrame: null, // HTMLVideoElement fallback has no verified frame timestamp.
      regionCrops: spec.regionCrops ?? undefined,
      layoutRange: spec.layoutRange ?? undefined,
    });

    // getImageData returns a fresh buffer each call, so this view is safe to keep.
    const imageData = ctx.getImageData(0, 0, outputWidth, outputHeight);
    batch.push(new Uint8Array(imageData.data.buffer));
    if (batch.length >= segFrames) await flushBatch();

    const elapsed = (performance.now() - startTime) / 1000;
    const eta = elapsed > 0 ? (totalFrames - i) / Math.max(i / elapsed, 0.01) : 0;
    onProgress((i / Math.max(totalFrames, 1)) * 0.9, eta); // render+segment encode = 90%
  }
  await flushBatch();

  // Concatenate the per-segment Annex B streams.
  let total = 0;
  for (const p of h264Parts) total += p.length;
  const videoH264 = new Uint8Array(total);
  let off = 0;
  for (const p of h264Parts) { videoH264.set(p, off); off += p.length; }

  onProgress(0.95, 0);
  return muxVideoAudio(videoH264, audioAac, fps);
}

/**
 * Seek video to exact time and wait for the seeked event.
 */
function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - timeSec) < 0.001) {
      resolve();
      return;
    }
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      resolve();
    };
    video.addEventListener('seeked', onSeeked);
    video.currentTime = timeSec;
  });
}

/**
 * Cancel the currently running render.
 */
export function cancelRender(): void {
  currentController?.abort();
  currentController = null;
  cancelListeners.forEach((fn) => fn());
}

/** Work that runs before renderClip (face tracking, B-roll, analysis) listens here to stop on Cancel. */
const cancelListeners = new Set<() => void>();
export function onRenderCancel(fn: () => void): () => void { cancelListeners.add(fn); return () => cancelListeners.delete(fn); }

/**
 * Trigger browser download of a Blob.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Generate a safe filename for a rendered clip.
 */
export function getClipFilename(clip: ClipData, index: number): string {
  const safe = (clip.title || '')
    .slice(0, 30)
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return `clip_${String(index).padStart(2, '0')}_${safe || 'untitled'}.mp4`;
}
