import { withLanes } from '@/lib/laneToggles';
import { speedFn } from '@/lib/clipSpeed';
import { seedFrom } from '@viral-clipper/shared/rendering/brollFx';
import { create } from 'zustand';
import type { RenderProgress } from '@/services/renderService';
import type { StyleConfig, PIPConfig, Template } from '@/types';
import { pickLookExport, isPortraitFormat, FORMAT_PRESETS } from '@/types';
import type { LayoutType } from '@/services/canvasRenderer';
import { renderClip, cancelRender, downloadBlob, getClipFilename, onRenderCancel } from '@/services/renderService';
import { useClipStore, flushPendingClipWrites } from './clipStore';

import { getCurrentProjectId } from './projectStore';
import { getPerformanceProfile, yieldToBrowser } from '@/services/performanceProfile';

interface ClipProgressData {
  percent: number;
  eta: number;
  currentFps: number;
  phase: string;
}

interface ProcessingState {
  isProcessing: boolean;
  clipProgress: Record<string, ClipProgressData>;
  completedClips: number;
  failedClips: number;
  totalClips: number;
  outputBlobs: Record<string, Blob>;   // clipId → rendered Blob
  /** Extra sizes rendered in the same export (Export → Also export as). */
  extraOutputs: Record<string, Array<{ format: string; filename: string; blob: Blob }>>;
  downloadExtra: (clipId: string, format: string) => void;

  renderClips: (clipIds: string[], overrides?: Record<string, ClipOverride>) => Promise<void>;
  cancelRendering: () => void;
  downloadClip: (clipId: string) => void;
  hydrateOutputs: () => Promise<void>;
  reset: () => void;
  resumeQueue: () => Promise<void>;
}

const QUEUE_KEY = 'openclip_pending_render_queue';
type QueueSnapshot = { projectId: string; clipIds: string[]; completed: string[]; failed: string[]; savedAt: string };
function readQueue(): QueueSnapshot | null {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || 'null') as QueueSnapshot | null; } catch { return null; }
}
function writeQueue(snapshot: QueueSnapshot | null): void {
  try { if (snapshot) localStorage.setItem(QUEUE_KEY, JSON.stringify(snapshot)); else localStorage.removeItem(QUEUE_KEY); } catch { /* storage is optional */ }
}

export interface ClipOverride {
  pip?: {
    contentBox: { x: number; y: number; width: number; height: number };
    speakerBox: { x: number; y: number; width: number; height: number };
    splitRatio: number;
    pipStartSec?: number;
    pipEndSec?: number;
  };
  subtitle?: Partial<StyleConfig['subtitle']>;
  title?: Partial<StyleConfig['title']>;
}

export const useProcessingStore = create<ProcessingState>((set, get) => ({
  isProcessing: false,
  clipProgress: {},
  completedClips: 0,
  failedClips: 0,
  totalClips: 0,
  outputBlobs: {},
  extraOutputs: {},

  renderClips: async (clipIds, overrides = {}) => {
    await flushPendingClipWrites().catch(() => {});
    const { clips } = useClipStore.getState();
    const projectId = getCurrentProjectId();
    if (!projectId) return;

    const targetClips = clips.filter((c) => clipIds.includes(c.clip_id));
    if (!targetClips.length) return;
    writeQueue({ projectId, clipIds: [...clipIds], completed: [], failed: [], savedAt: new Date().toISOString() });

    set((s) => {
      // Only drop in-memory outputs for the clips being (re-)rendered — other
      // clips' rendered outputs stay visible in the gallery.
      const outputBlobs = { ...s.outputBlobs };
      const extraOutputs = { ...s.extraOutputs };
      for (const id of clipIds) { delete outputBlobs[id]; delete extraOutputs[id]; }
      return {
        isProcessing: true,
        clipProgress: {},
        completedClips: 0,
        failedClips: 0,
        totalClips: targetClips.length,
        outputBlobs,
        extraOutputs,
      };
    });

    let completed = 0;
    let failed = 0;
    const profile = getPerformanceProfile();
    // Cancel stops the analysis steps before rendering too (face tracking, B-roll).
    const pre = new AbortController();
    const offCancel = onRenderCancel(() => pre.abort());

    // Resolve project styles + per-clip template assignments once up front.
    const { useStyleStore } = await import('./styleStore');
    const baseStyles = useStyleStore.getState().styles;
    // One template per project (what every preview shows). Old per-clip
    // picks are cleared so the export always matches the preview.
    const { useClipTemplateStore } = await import('./clipTemplateStore');
    useClipTemplateStore.getState().clearAll();
    const assignments: Record<string, string> = {};
    const templateMap = new Map<string, Template>();
    try {
      const { dbGetTemplates } = await import('@/services/db');
      for (const t of await dbGetTemplates()) templateMap.set(t.template_id, t);
    } catch { /* no templates available */ }

    // Each clip in the main size, then any extra sizes (Export → Also export as).
    const extraFormats = (baseStyles.export.extra_formats ?? []).filter((f) => f !== baseStyles.export.format && FORMAT_PRESETS[f]);
    const jobs: Array<{ rawClip: typeof targetClips[number]; fmt?: string }> = [];
    for (const c of targetClips) { jobs.push({ rawClip: c }); for (const f of extraFormats) jobs.push({ rawClip: c, fmt: f }); }
    if (extraFormats.length) set({ totalClips: jobs.length });
    for (const { rawClip, fmt: extraFmt } of jobs) {
      // Lanes switched off on the timeline (B-roll, sounds, captions, title, music) stay out of the export.
      const clip = withLanes(rawClip);
      if (!get().isProcessing) break; // cancelled
      // Keep the editor responsive between expensive analysis/render phases.
      // Low-tier devices intentionally render sequentially and yield more often.
      await yieldToBrowser();

      const override = overrides[clip.clip_id];

      // An assigned template provides the base styles/layout for this clip;
      // RePIP "Customize" overrides still take precedence on top.
      const assignedId = clip.edits?.templateId ?? assignments[clip.clip_id] ?? null;
      // A clip's own template (Export / Edit): the same resolver the previews
      // use, so the render matches what you saw.
      const { clipLook } = await import('@/lib/applyTemplate');
      const look = clipLook(assignedId ?? undefined, [...templateMap.values()]);
      const base = look ?? baseStyles;
      const template = assignedId ? templateMap.get(assignedId.replace(/^saved:/, '')) : undefined;

      // Box geometry lives in `export`; for a per-clip template pull its
      // geometry so each clip's boxed layout is correct, while keeping global
      // encode settings (format/B-roll/face-tracking/silence) from the project.
      const boxStyles = look;
      const boxGeom = boxStyles ? pickLookExport(boxStyles.export) : {};

      const styleConfig: StyleConfig = {
        subtitle: { ...base.subtitle, ...(override?.subtitle || {}) },
        // Per-clip titleFont (from the Edit tab) wins over the base/template title.
        title: {
          ...base.title,
          ...(override?.title || {}),
          ...(clip.edits?.titleFont ? { font_name: clip.edits.titleFont } : {}),
        },
        // Export/encode settings (format, B-roll, face-tracking, silence removal)
        // are global choices from the Style/Process panel — a saved template must
        // not shadow them. Box geometry is the exception (layout, not encode).
        export: { ...baseStyles.export, ...boxGeom },
      };
      // An extra size: the same clip reframed for that shape.
      if (extraFmt) {
        const pr = FORMAT_PRESETS[extraFmt];
        styleConfig.export = { ...styleConfig.export, format: extraFmt, width: pr.width, height: pr.height };
      }

      const exportS = styleConfig.export;
      const vertical = isPortraitFormat(exportS.format);
      let outputWidth = exportS.width || (vertical ? 720 : 1280);
      let outputHeight = exportS.height || (vertical ? 1280 : 720);

      // Resolve video OPFS ID from project
      const { useProjectStore } = await import('./projectStore');
      const project = useProjectStore.getState().currentProject;
      if (!project?.video_file?.path) {
        failed++;
        useClipStore.getState().updateClipStatus(clip.clip_id, 'failed');
        set((s) => ({ failedClips: s.failedClips + 1 }));
        continue;
      }

      const videoOpfsId = project.video_file.path;
      // Use the probed source frame rate so motion stays as smooth as the
      // input (clamped to a sane range; 30 when the probe didn't run).
      const fps = styleConfig.export.frame_rate ?? Math.min(Math.max(project.video_file.fps ?? 30, 10), 60);

      // One source of truth for output size (shared with every preview).
      {
        const { computeOutputDims } = await import('@/lib/outputDims');
        const dims = computeOutputDims(exportS, project.video_file.width, project.video_file.height);
        outputWidth = dims.width;
        outputHeight = dims.height;
        // Optional 4K: the same frame scaled so its short side is 2160
        // (captions and cards scale with the frame, so the layout is identical).
        const res = exportS.export_res ?? (exportS.export_4k ? '2160' : undefined);
        if (res) {
          const k = Number(res) / Math.min(outputWidth, outputHeight);
          if (Math.abs(k - 1) > 0.01) {
            outputWidth = Math.round((outputWidth * k) / 2) * 2;
            outputHeight = Math.round((outputHeight * k) / 2) * 2;
          }
        }
      }

      // Resolve PIP config from override or template
      let pipConfig: PIPConfig | null = null;
      let layoutType: LayoutType = 'standard';
      let pipStartSec: number | undefined;
      let pipEndSec: number | undefined;

      if (override?.pip) {
        pipConfig = {
          contentBox: override.pip.contentBox,
          speakerBox: override.pip.speakerBox,
          splitRatio: override.pip.splitRatio,
        };
        if (override.pip.pipStartSec != null && override.pip.pipEndSec != null) {
          layoutType = 'hybrid';
          pipStartSec = override.pip.pipStartSec;
          pipEndSec = override.pip.pipEndSec;
        } else {
          layoutType = 'pip';
        }
      } else if (clip.edits?.layout === 'pip' && clip.edits.pipConfig) {
        // Per-clip PIP from the Edit tab takes precedence over templates.
        pipConfig = clip.edits.pipConfig;
        layoutType = 'pip';
      } else if (
        clip.edits?.layout === 'pip' ||
        clip.edits?.layout === 'gameplay' ||
        clip.edits?.layout === 'split-2v' ||
        clip.edits?.layout === 'split-2h' ||
        clip.edits?.layout === 'split-3' ||
        clip.edits?.layout === 'split-4' ||
        clip.edits?.layout === 'boxed'
      ) {
        // Multi-source split layouts + boxed — canvasRenderer handles them.
        // ('pip' here is the region-crops variant from the Edit tab's box
        // editor; legacy pipConfig PIP was handled in the branch above.)
        layoutType = clip.edits.layout;
      } else if (!clip.edits?.layout && template?.layout === 'pip' && template.pip_config) {
        // Use the assigned template's PIP layout.
        pipConfig = template.pip_config;
        layoutType = 'pip';
      }

      if (!override?.pip && !clip.edits?.layout && template?.layout && template.layout !== 'pip') layoutType = template.layout;

      // Resolve music (lib/music.ts): the clip's own pick, else the kit's playlist or
      // built-in mood; with several tracks on, each clip gets one of them (shuffled, the same one the preview plays).
      const { loadPlaylists } = await import('@/services/playlists');
      const { resolveMusic } = await import('@/lib/music');
      const music = resolveMusic(styleConfig.export, project.music_tracks ?? [], clip.edits?.musicTrack, {
        playlists: await loadPlaylists(),
        key: clip.clip_id,
      });
      const musicOpfsId = music.kind === 'track' ? music.track.path : null;

      if (!extraFmt) useClipStore.getState().updateClipStatus(clip.clip_id, 'processing');

      // Silence/filler removal + user-disabled transcript words + multi-section narrative + Auto Hook.
      const { isStitchedPlayback, resolvePlaybackSegments, remapCaptionsToSegments } = await import('@/lib/clipSegments');
      const stitched = isStitchedPlayback(clip, !!styleConfig.export.auto_hook);
      let keepSegments: Array<{ start: number; end: number }> | null = null;
      let bodyKeeps: Array<{ start: number; end: number }> | null = null;
      const userCuts = clip.edits?.cutRanges ?? [];
      const gapless = styleConfig.export.pacing === 'gapless';
      const wantAuto = !!styleConfig.export.remove_silences || gapless;
      if (wantAuto || userCuts.length) {
        try {
          const { loadProjectWords } = await import('@/services/wordTimeline');
          const timeline = await loadProjectWords(project);
          const { computeKeepSegments } = await import('@/services/silenceCuts');
          const baseSpans = clip.segments?.length ? clip.segments : [{ start: clip.start_time, end: clip.end_time }];
          const segs: Array<{ start: number; end: number }> = [];
          for (const sp of baseSpans) {
            segs.push(...computeKeepSegments(timeline?.words ?? [], sp.start, sp.end, {
              autoCuts: wantAuto && !!timeline?.words.length,
              gapsOnly: timeline?.source === 'subtitles',
              level: gapless ? 'gapless' : styleConfig.export.silence_level ?? 'natural',
              cutPhrases: styleConfig.export.remove_filler_phrases !== false,
              extraCutRanges: userCuts,
            }));
          }
          const total = segs.reduce((s, k) => s + (k.end - k.start), 0);
          if (segs.length > 1 || total < clip.duration - 0.05) {
            bodyKeeps = segs;
            keepSegments = segs;
          }
        } catch (err) {
          console.warn('Silence/transcript cuts unavailable for this clip:', err);
        }
      }
      if (stitched) {
        const resolved = resolvePlaybackSegments(clip, !!styleConfig.export.auto_hook, bodyKeeps, userCuts);
        if (resolved.length) keepSegments = resolved.map(({ start, end }) => ({ start, end }));
      }

      // Title override from per-clip edits.
      // `!= null` (not truthy) so an explicit empty string hides the title —
      // used by the "Clean Captions" template.
      const renderedClip: typeof clip = clip.edits?.customTitle != null
        ? { ...clip, title: clip.edits.customTitle }
        : { ...clip };
      // Real word times for on-beat word styles (render-time only, never saved).
      try {
        const { loadProjectWords } = await import('@/services/wordTimeline');
        const tl = await loadProjectWords(project);
        if (tl?.source === 'words') {
          const { wordTimesForEntries } = await import('@viral-clipper/shared/rendering/wordTimes');
          const { timeToSeconds } = await import('@viral-clipper/shared/utils');
          renderedClip.word_times = wordTimesForEntries(
            clip.entries.map((e) => ({ start: timeToSeconds(e.start), end: timeToSeconds(e.end), text: e.text })), tl.words);
          // Captions show only what's still said: cut words leave their caption line (same as the preview).
          const lang = styleConfig.export.caption_language;
          if (!stitched && keepSegments && (!lang || lang === 'original')) {
            const { dropCutWords } = await import('@viral-clipper/shared/rendering/wordTimes');
            const dropped = dropCutWords(renderedClip.entries, renderedClip.word_times, keepSegments);
            renderedClip.entries = dropped.entries;
            renderedClip.word_times = dropped.wordTimes;
          }
          // Words removed from the captions only (Edit → transcript → Remove caption).
          if (clip.edits?.captionCuts?.length && (!lang || lang === 'original')) {
            const { dropHiddenCaptionWords } = await import('@viral-clipper/shared/rendering/wordTimes');
            const hidden = dropHiddenCaptionWords(renderedClip.entries, renderedClip.word_times, clip.edits.captionCuts);
            renderedClip.entries = hidden.entries;
            renderedClip.word_times = hidden.wordTimes;
          }
        }
      } catch { /* estimate word timing instead */ }

      // For stitched clips (Auto Hook / multi-section narrative), remap captions,
      // word timings and translations onto contiguous output time 0..totalDuration.
      if (stitched && keepSegments?.length) {
        const remapped = remapCaptionsToSegments(renderedClip.entries, renderedClip.word_times, keepSegments, renderedClip.translations);
        renderedClip.entries = remapped.entries;
        if (remapped.wordTimes) renderedClip.word_times = remapped.wordTimes;
        if (remapped.translations) renderedClip.translations = remapped.translations;
        if (renderedClip.edits?.zooms) {
          const { remapSpansToSegments } = await import('@/lib/clipSegments');
          renderedClip.edits = { ...renderedClip.edits, zooms: remapSpansToSegments(renderedClip.edits.zooms, keepSegments) };
        }
        renderedClip.start_time = 0;
        renderedClip.end_time = remapped.totalDuration;
        renderedClip.duration = remapped.totalDuration;
        // With a speed, move the joined captions to where they play.
        const sp = speedFn(clip);
        if (sp) {
          const { makeOutMap, retimeJoined } = await import('@/lib/clipSpeed');
          const { secondsToSrtTime, timeToSeconds } = await import('@viral-clipper/shared/utils');
          const map = makeOutMap(keepSegments, sp);
          const f = retimeJoined(keepSegments, map);
          renderedClip.entries = renderedClip.entries.map((e) => ({ ...e, start: secondsToSrtTime(f(timeToSeconds(e.start))), end: secondsToSrtTime(f(timeToSeconds(e.end))) }));
          if (renderedClip.word_times) renderedClip.word_times = renderedClip.word_times.map((w) => w && w.map(([a, b]) => [f(a), f(b)] as [number, number]));
          if (renderedClip.edits?.zooms) renderedClip.edits = { ...renderedClip.edits, zooms: renderedClip.edits.zooms.map((z) => ({ ...z, start: f(z.start), end: f(z.end) })) };
          renderedClip.end_time = map.duration;
          renderedClip.duration = map.duration;
        }
      }

      // Face tracking pre-pass (auto-center the speaker).
      let faceTrack: { at(t: number): { x: number; y: number } | null } | null = null;
      // Framing set by hand in Edit: hold that point in frame for the whole clip.
      const standard = (clip.edits?.layout ?? 'standard') === 'standard';
      const handFocus = standard ? clip.edits?.frameFocus : null;
      // Something you picked to follow (Edit → Framing): its tracked path.
      const followPath = standard ? clip.edits?.follow?.path : null;
      if (followPath?.length) {
        const { pathAt } = await import('@viral-clipper/shared/rendering/followPath');
        faceTrack = { at: (t: number) => pathAt(followPath, t) };
      } else if (handFocus) faceTrack = { at: () => ({ x: handFocus.x, y: handFocus.y }) } as typeof faceTrack;
      if (!handFocus && !followPath?.length && styleConfig.export.face_tracking !== false) {
        try {
          set((s) => ({
            clipProgress: {
              ...s.clipProgress,
              [clip.clip_id]: { percent: 1, eta: 0, currentFps: 0, phase: 'analyzing' },
            },
          }));
          const { buildFaceTrack } = await import('@/services/faceTracker');
          const trackMode = styleConfig.export.face_tracking_mode ?? 'smart';
          const buildTrackForRange = async (startSec: number, endSec: number) => {
            let tr = await buildFaceTrack({ videoOpfsId, startSec, endSec, mode: trackMode, signal: pre.signal }).catch(() => null);
            if (!tr && styleConfig.export.subject_tracking) {
              tr = await buildFaceTrack({ videoOpfsId, startSec, endSec, mode: 'subject', signal: pre.signal }).catch((err) => {
                console.warn('Subject tracking unavailable:', err);
                return null;
              });
            }
            return tr;
          };
          // For wide-span multi-section clips (> 3 min total span), track each
          // section individually so we don't scan unused minutes of video.
          const spans = clip.segments?.length && (clip.end_time - clip.start_time > 180) ? clip.segments : null;
          if (spans) {
            const perSpan: Array<{ start: number; end: number; track: { at(t: number): { x: number; y: number } | null } }> = [];
            for (const sp of spans) {
              const tr = await buildTrackForRange(sp.start, sp.end);
              if (tr) perSpan.push({ start: sp.start, end: sp.end, track: tr });
            }
            if (perSpan.length) {
              faceTrack = {
                at: (t: number) => {
                  const hit = perSpan.find((p) => t >= p.start - 0.5 && t <= p.end + 0.5) ?? perSpan[0];
                  return hit.track.at(t);
                },
              };
            }
          } else {
            faceTrack = await buildTrackForRange(clip.start_time, clip.end_time);
          }
          if (profile.tier === 'low') await yieldToBrowser();
        } catch (err) {
          console.warn('Face tracking unavailable, using centered crop:', err);
        }
      }
      if (!get().isProcessing) break; // cancelled during analysis

      // Auto B-roll (export toggle) for clips the user hasn't curated yet.
      // Uses the AI clip-finder's search terms when present, otherwise
      // keywords from the transcript. Results are saved onto the clip so the
      // Edit tab shows them and the next export reuses them.
      // (generateAutoBroll throws when there's neither a stock key nor a library.)
      // Every layout gets it (Screen + face included), the same as the editor's brand kit step.
      if (!clip.edits?.brolls?.length && styleConfig.export.broll) {
        try {
          set((s) => ({
            clipProgress: { ...s.clipProgress, [clip.clip_id]: { percent: 2, eta: 0, currentFps: 0, phase: 'finding b-roll' } },
          }));
          const { generateAutoBroll } = await import('@/services/brollAuto');
          const avoid = layoutType === 'hybrid' && pipStartSec != null && pipEndSec != null
            ? [{ start: clip.start_time + pipStartSec, end: clip.start_time + pipEndSec }]
            : [];
          const result = await generateAutoBroll({ project, clip, vertical, avoidRanges: avoid, signal: pre.signal,
            density: styleConfig.export.broll_density, transition: styleConfig.export.broll_transition, grade: styleConfig.export.broll_grade });
          if (result.items.length) {
            await useClipStore.getState().updateClipEdits(clip.clip_id, { brolls: result.items });
          }
        } catch (err) {
          console.warn('B-roll prep failed; rendering without B-roll:', err);
        }
      }

      // Automatic B-roll crop (same as the editor does): framed around the subject, hand crops kept.
      {
        const cur = useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id) ?? clip;
        if (cur.edits?.brolls?.length) {
          try {
            const { withSmartCrops, withoutAutoCrops } = await import('@/lib/smartCrop');
            const { opfsReadFile } = await import('@/services/opfs');
            const cropped = styleConfig.export.broll_autocrop === false
              ? withoutAutoCrops(cur.edits.brolls)
              : await withSmartCrops(cur.edits.brolls, outputWidth / outputHeight, opfsReadFile);
            if (cropped) await useClipStore.getState().updateClipEdits(clip.clip_id, { brolls: cropped });
          } catch (err) {
            console.warn('Automatic B-roll crop skipped:', err);
          }
        }
      }

      // B-roll prep: user-curated B-roll from the Edit tab takes precedence
      // over the auto-planner. Each item references an OPFS file we read +
      // probe for duration.
      let brollPlan: import('@/services/renderService').BrollPlanItem[] | null = null;
      // Re-read: auto B-roll above may have just added items to this clip.
      const freshClip = useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id) ?? clip;
      const userBrolls = freshClip.edits?.brolls ?? [];
      // Every layout keeps the pieces placed in Edit (PIP / screen share included).
      if (userBrolls.length) {
        try {
          const { opfsReadFile } = await import('@/services/opfs');
          const { probeVideoFile } = await import('@/services/ffmpegService');
          const items: import('@/services/renderService').BrollPlanItem[] = [];
          const tracks: number[] = [];
          for (const b of userBrolls) {
            if (!get().isProcessing) break;
            try {
              const file = b.kind === 'scene' ? new File([], 'scene') : await opfsReadFile(b.fileId);
              let dur = 0;
              // A photo with a big word: cut the subject out once (needs the vision engine; optional).
              let mask: Blob | null = null;
              if (b.kind === 'image' && b.bigWord) {
                try { mask = await (await import('@/services/segmenter')).subjectMask(b.fileId); } catch { /* word sits over the photo */ }
              }
              if (b.kind === 'video' || !b.kind) {
                try { dur = (await probeVideoFile(file)).duration || 0; } catch { /* fall back to span dur */ }
              }
              tracks.push(b.track ?? 0);
              items.push({
                startSec: b.startSec, endSec: b.endSec, file,
                clipDurationSec: Math.max(dur, b.endSec - b.startSec, 0.5),
                kind: b.kind ?? 'video', transition: b.transition ?? 'fade', transitionOut: b.transitionOut, mediaOffsetSec: b.mediaOffsetSec, placement: b.placement ?? null, crop: b.crop ?? null,
                grade: b.grade, fit: b.fit, hud: b.hud, seed: seedFrom(b.id),
                scene: b.scene, bigWord: b.bigWord, mask,
              });
            } catch (err) {
              console.warn('Skipping B-roll item — file read failed:', err);
            }
          }
          // Rows: where full-screen pieces overlap, the higher row wins; boxes stack bottom to top.
          if (items.length) {
            const { flattenForExport } = await import('@/lib/brollTimeline');
            brollPlan = flattenForExport(items.map((it, i) => ({ ...it, id: String(i), track: tracks[i] ?? 0 })))
              .map(({ id: _id, track: _t, ...rest }) => rest as import('@/services/renderService').BrollPlanItem);
          }
        } catch (err) {
          console.warn('User B-roll prep failed; falling through to auto planner:', err);
        }
      }
      if (!get().isProcessing) break; // cancelled during B-roll prep

      // Automatic zoom whooshes and emoji pops only where those still happen (source time, before any remap).
      {
        const cur = useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id) ?? clip;
        const { liveSfx } = await import('@/lib/smartSfx');
        renderedClip.edits = { ...(renderedClip.edits ?? {}), sfx: liveSfx(cur, styleConfig.export) };
      }
      // Automatic sound effects: placed on the clip once (like auto B-roll), so
      // the Edit timeline shows the same sounds and anything removed stays removed.
      if (styleConfig.export.sfx_auto && !freshClip.edits?.sfxFilled) {
        try {
          const { withSmartSfx } = await import('@/lib/smartSfx');
          const patch = withSmartSfx(freshClip, styleConfig.export, { title: styleConfig.title?.enabled !== false && !!freshClip.title });
          await useClipStore.getState().updateClipEdits(clip.clip_id, patch);
          renderedClip.edits = { ...(renderedClip.edits ?? {}), ...patch };
        } catch (err) {
          console.warn('Automatic sound effects skipped:', err);
        }
      }

      try {
        const blob = await renderClip(
          {
            videoOpfsId,
            clip: renderedClip,
            styleConfig,
            pipConfig,
            layoutType,
            pipStartSec,
            pipEndSec,
            logoOpfsId: project.logo_config?.file_id ?? null,
            logoConfig: project.logo_config ?? null,
            musicOpfsId,
            musicVolume: music.kind === 'none' ? 0.1 : clip.edits?.music?.volume ?? music.volume,
            normalizeAudio: !!styleConfig.export.normalize_audio || styleConfig.export.loudness === 'shorts',
            loudness: styleConfig.export.loudness ?? 'standard',
            musicUrl: music.kind === 'builtin' ? music.url : null,
            musicDuck: styleConfig.export.music_duck,
            cleanAudio: !!styleConfig.export.clean_audio,
            cleanNoise: styleConfig.export.clean_noise,
            cleanVoice: styleConfig.export.clean_voice,
            outputWidth,
            outputHeight,
            fps,
            keepSegments,
            speedAt: speedFn(clip),
            faceTrack,
            brollPlan,
            brollSfx: !!styleConfig.export.broll_sfx || !!styleConfig.export.sfx_broll,
            brollSfxSound: styleConfig.export.sfx_broll,
            regionCrops: clip.edits?.regionCrops ?? template?.region_crops ?? null,
            layoutRange: clip.edits?.layoutRange ?? template?.layout_range ?? null,
            stitched,
          },
          (progress: RenderProgress) => {
            set((s) => ({
              clipProgress: {
                ...s.clipProgress,
                [clip.clip_id]: {
                  percent: progress.percent,
                  eta: progress.eta,
                  currentFps: progress.currentFps,
                  phase: progress.phase,
                },
              },
            }));
          },
        );

        completed++;
        if (extraFmt) {
          const label = ({ portrait_4_5: '4x5', square: '1x1', horizontal: '16x9' } as Record<string, string>)[extraFmt] ?? extraFmt;
          const extraName = getClipFilename(clip, clip.index).replace(/(\.\w+)$/, `_${label}$1`);
          set((s) => ({
            extraOutputs: { ...s.extraOutputs, [clip.clip_id]: [...(s.extraOutputs[clip.clip_id] ?? []).filter((x) => x.format !== extraFmt), { format: extraFmt, filename: extraName, blob }] },
            completedClips: s.completedClips + 1,
            clipProgress: { ...s.clipProgress, [clip.clip_id]: { percent: 100, eta: 0, currentFps: 0, phase: 'done' } },
          }));
          try {
            const outId = `${projectId}_out_${clip.clip_id}_${extraFmt}`;
            const { opfsWriteBytes } = await import('@/services/opfs');
            await opfsWriteBytes(outId, new Uint8Array(await blob.arrayBuffer()));
          } catch (err) { console.warn('Failed to keep the extra size:', err); }
          continue;
        }
        const snapshot = readQueue();
        if (snapshot?.projectId === projectId) { snapshot.completed.push(clip.clip_id); writeQueue(snapshot); }
        const filename = getClipFilename(clip, clip.index);

        // Store output blob in memory and update clip status
        set((s) => ({
          outputBlobs: { ...s.outputBlobs, [clip.clip_id]: blob },
          completedClips: s.completedClips + 1,
          clipProgress: {
            ...s.clipProgress,
            [clip.clip_id]: { percent: 100, eta: 0, currentFps: 0, phase: 'done' },
          },
        }));

        useClipStore.getState().updateClipStatus(clip.clip_id, 'completed', filename, blob);
        // Learn what length you keep, and whether you trimmed the AI's pick.
        void import('@/lib/clipAssist').then(({ recordTaste }) => recordTaste((t) => {
          t.kept++; t.keptSec += clip.duration;
          if (clip.ai_duration && Math.abs(clip.duration - clip.ai_duration) > 0.5) { t.trims++; t.trimDeltaSec += clip.duration - clip.ai_duration; }
        }));

        // Persist the rendered MP4 to OPFS so it survives refresh. The id is
        // deterministic per clip, so a re-render replaces the previous output.
        try {
          const outId = `${projectId}_out_${clip.clip_id}`;
          const { opfsWriteBytes } = await import('@/services/opfs');
          await opfsWriteBytes(outId, new Uint8Array(await blob.arrayBuffer()));
          const { dbRegisterFile } = await import('@/services/db');
          await dbRegisterFile({
            file_id: outId,
            filename,
            file_type: 'output',
            size_bytes: blob.size,
            opfs_id: outId,
            project_id: projectId,
          });
        } catch (err) {
          console.warn('Failed to persist rendered clip:', err);
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') break;
        console.error(`Render failed for clip ${clip.clip_id}${extraFmt ? ` (${extraFmt})` : ''}:`, err);
        failed++;
        if (extraFmt) { set((s) => ({ failedClips: s.failedClips + 1 })); continue; } // the main size is still fine
        const snapshot = readQueue();
        if (snapshot?.projectId === projectId) { snapshot.failed.push(clip.clip_id); writeQueue(snapshot); }
        useClipStore.getState().updateClipStatus(clip.clip_id, 'failed');
        set((s) => ({
          failedClips: s.failedClips + 1,
          clipProgress: {
            ...s.clipProgress,
            [clip.clip_id]: { percent: 0, eta: 0, currentFps: 0, phase: 'failed' },
          },
        }));
      }
    }

    offCancel();
    // Clips left half-way (cancelled) go back to waiting, not "processing" forever.
    for (const c of useClipStore.getState().clips) {
      if (c.status === 'processing') useClipStore.getState().updateClipStatus(c.clip_id, 'pending');
    }
    set({ isProcessing: false });
    const snapshot = readQueue();
    if (snapshot?.projectId === projectId && snapshot.completed.length + snapshot.failed.length >= snapshot.clipIds.length) writeQueue(null);
  },

  cancelRendering: () => {
    cancelRender();
    // Clear the half-done progress bars so nothing looks stuck.
    set({ isProcessing: false, clipProgress: {} });
  },

  resumeQueue: async () => {
    const snapshot = readQueue();
    const projectId = getCurrentProjectId();
    if (!snapshot || snapshot.projectId !== projectId) return;
    const remaining = snapshot.clipIds.filter((id) => !snapshot.completed.includes(id));
    if (remaining.length) await get().renderClips(remaining);
  },

  downloadClip: (clipId) => {
    const { outputBlobs } = get();
    const { clips } = useClipStore.getState();
    const clip = clips.find((c) => c.clip_id === clipId);
    const blob = outputBlobs[clipId];
    if (!blob || !clip) return;
    void (async () => {
      const [{ useStyleStore }, bundle] = await Promise.all([import('./styleStore'), import('@/lib/exportBundle')]);
      const exp = useStyleStore.getState().styles.export;
      const choices = bundle.bundleChoices(exp);
      if (!bundle.bundlesExtras(choices)) { downloadBlob(blob, getClipFilename(clip, clip.index)); return; }
      try {
        const [{ createZip }, { useProjectStore }] = await Promise.all([import('@/services/zip'), import('./projectStore')]);
        const project = useProjectStore.getState().currentProject;
        const entries = [{ name: getClipFilename(clip, clip.index), data: new Uint8Array(await blob.arrayBuffer()) }];
        entries.push(...await bundle.extraEntries([clip], { choices, exp, videoId: project?.video_file?.path, projectName: project?.name, folders: false }));
        downloadBlob(createZip(entries), getClipFilename(clip, clip.index).replace(/\.mp4$/i, '.zip'));
      } catch (err) {
        console.warn('Bundle failed, downloading the video alone:', err);
        downloadBlob(blob, getClipFilename(clip, clip.index));
      }
    })();
  },

  downloadExtra: (clipId, format) => {
    const x = get().extraOutputs[clipId]?.find((e) => e.format === format);
    if (x) downloadBlob(x.blob, x.filename);
  },

  // Reload persisted rendered outputs (main + extra aspect ratios) from OPFS
  // after a page refresh or project switch for completed clips not yet in memory.
  hydrateOutputs: async () => {
    const projectId = getCurrentProjectId();
    if (!projectId) return;
    const { clips } = useClipStore.getState();
    const { outputBlobs, extraOutputs } = get();
    const { useStyleStore } = await import('./styleStore');
    const configuredExtras = useStyleStore.getState().styles.export.extra_formats ?? [];
    const candidateFormats = Array.from(new Set([...configuredExtras, 'match_source', 'portrait_4_5', 'square', 'horizontal']));
    const completedClips = clips.filter((c) => c.status === 'completed');
    if (!completedClips.length) return;

    const { opfsReadFile } = await import('@/services/opfs');
    const loaded: Record<string, Blob> = {};
    const loadedExtras: Record<string, Array<{ format: string; filename: string; blob: Blob }>> = {};
    const labelOf: Record<string, string> = { match_source: '9x16', portrait_4_5: '4x5', square: '1x1', horizontal: '16x9' };

    for (const clip of completedClips) {
      if (!outputBlobs[clip.clip_id]) {
        try {
          loaded[clip.clip_id] = await opfsReadFile(`${projectId}_out_${clip.clip_id}`);
        } catch { /* nothing persisted for this clip */ }
      }
      if (!extraOutputs[clip.clip_id]?.length) {
        const list: Array<{ format: string; filename: string; blob: Blob }> = [];
        for (const fmt of candidateFormats) {
          try {
            const blob = await opfsReadFile(`${projectId}_out_${clip.clip_id}_${fmt}`);
            const label = labelOf[fmt] ?? fmt;
            const filename = getClipFilename(clip, clip.index).replace(/(\.\w+)$/, `_${label}$1`);
            list.push({ format: fmt, filename, blob });
          } catch { /* not exported in this format */ }
        }
        if (list.length) loadedExtras[clip.clip_id] = list;
      }
    }
    if (Object.keys(loaded).length || Object.keys(loadedExtras).length) {
      set((s) => ({
        outputBlobs: { ...s.outputBlobs, ...loaded },
        extraOutputs: { ...s.extraOutputs, ...loadedExtras },
      }));
    }
  },

  reset: () =>
    set({
      isProcessing: false,
      clipProgress: {},
      completedClips: 0,
      failedClips: 0,
      totalClips: 0,
    }),
}));
