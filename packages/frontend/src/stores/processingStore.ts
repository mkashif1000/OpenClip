import { create } from 'zustand';
import type { RenderProgress } from '@/services/renderService';
import type { StyleConfig, PIPConfig, Template } from '@/types';
import { pickLookExport, isPortraitFormat } from '@/types';
import type { LayoutType } from '@/services/canvasRenderer';
import { renderClip, cancelRender, downloadBlob, getClipFilename } from '@/services/renderService';
import { getPodcastStyleConfig } from '@/data/premadeTemplates';
import { useClipStore, flushPendingClipWrites } from './clipStore';
import { useSettingsStore } from './settingsStore';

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
      for (const id of clipIds) delete outputBlobs[id];
      return {
        isProcessing: true,
        clipProgress: {},
        completedClips: 0,
        failedClips: 0,
        totalClips: targetClips.length,
        outputBlobs,
      };
    });

    let completed = 0;
    let failed = 0;
    const profile = getPerformanceProfile();

    // Resolve project styles + per-clip template assignments once up front.
    const { useStyleStore } = await import('./styleStore');
    const baseStyles = useStyleStore.getState().styles;
    const { useClipTemplateStore } = await import('./clipTemplateStore');
    const assignments = useClipTemplateStore.getState().assignments;
    const templateMap = new Map<string, Template>();
    try {
      const { dbGetTemplates } = await import('@/services/db');
      for (const t of await dbGetTemplates()) templateMap.set(t.template_id, t);
    } catch { /* no templates available */ }

    for (const clip of targetClips) {
      if (!get().isProcessing) break; // cancelled
      // Keep the editor responsive between expensive analysis/render phases.
      // Low-tier devices intentionally render sequentially and yield more often.
      await yieldToBrowser();

      const override = overrides[clip.clip_id];

      // An assigned template provides the base styles/layout for this clip;
      // RePIP "Customize" overrides still take precedence on top.
      const assignedId = assignments[clip.clip_id] ?? null;
      const template = assignedId ? templateMap.get(assignedId) : undefined;
      // A podcast template (selected per-clip on the Process page) resolves to
      // its own StyleConfig; saved DB templates use their stored styles.
      const podcastStyles = assignedId && !template ? getPodcastStyleConfig(assignedId) : undefined;
      const base = podcastStyles ?? template?.styles ?? baseStyles;

      // Box geometry lives in `export`; for a per-clip podcast template pull its
      // geometry so each clip's boxed layout is correct, while keeping global
      // encode settings (format/B-roll/face-tracking/silence) from the project.
      const boxStyles = podcastStyles ?? template?.styles;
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
      const fps = Math.min(Math.max(project.video_file.fps ?? 30, 10), 60);

      // One source of truth for output size (shared with every preview).
      {
        const { computeOutputDims } = await import('@/lib/outputDims');
        const dims = computeOutputDims(exportS, project.video_file.width, project.video_file.height);
        outputWidth = dims.width;
        outputHeight = dims.height;
        // Optional 4K: the same frame scaled so its short side is 2160
        // (captions and cards scale with the frame, so the layout is identical).
        if (exportS.export_4k) {
          const k = 2160 / Math.min(outputWidth, outputHeight);
          if (k > 1) {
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

      // Resolve music
      const selectedTrack = (project.music_tracks || []).find((t) => t.selected);
      const musicOpfsId = selectedTrack?.path || null;  // path stores OPFS id in new arch

      useClipStore.getState().updateClipStatus(clip.clip_id, 'processing');

      // Silence/filler removal + user-disabled transcript words. Both merge
      // into one cut list. Works from Whisper word timings when available and
      // from subtitle-derived timings otherwise.
      let keepSegments: Array<{ start: number; end: number }> | null = null;
      const userCuts = clip.edits?.cutRanges ?? [];
      const wantAuto = !!styleConfig.export.remove_silences;
      if (wantAuto || userCuts.length) {
        try {
          const { loadProjectWords } = await import('@/services/wordTimeline');
          const timeline = await loadProjectWords(project);
          const { computeKeepSegments } = await import('@/services/silenceCuts');
          const segs = computeKeepSegments(timeline?.words ?? [], clip.start_time, clip.end_time, {
            autoCuts: wantAuto && !!timeline?.words.length,
            // Word positions inside subtitle lines are estimates — only trust
            // the pauses between lines.
            gapsOnly: timeline?.source === 'subtitles',
            level: styleConfig.export.silence_level ?? 'natural',
            cutPhrases: styleConfig.export.remove_filler_phrases !== false,
            extraCutRanges: userCuts,
          });
          const total = segs.reduce((s, k) => s + (k.end - k.start), 0);
          if (segs.length > 1 || total < clip.duration - 0.05) keepSegments = segs;
        } catch (err) {
          console.warn('Silence/transcript cuts unavailable for this clip:', err);
        }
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
        }
      } catch { /* estimate word timing instead */ }

      // Face tracking pre-pass (auto-center the speaker).
      let faceTrack: { at(t: number): { x: number; y: number } | null } | null = null;
      if (styleConfig.export.face_tracking !== false) {
        try {
          set((s) => ({
            clipProgress: {
              ...s.clipProgress,
              [clip.clip_id]: { percent: 1, eta: 0, currentFps: 0, phase: 'analyzing' },
            },
          }));
          const { buildFaceTrack } = await import('@/services/faceTracker');
          faceTrack = await buildFaceTrack({
            videoOpfsId,
            startSec: clip.start_time,
            endSec: clip.end_time,
            mode: styleConfig.export.face_tracking_mode ?? 'smart',
          }).catch(() => null);
          // No usable face: follow the main subject instead, if that's turned on.
          if (!faceTrack && styleConfig.export.subject_tracking) {
            faceTrack = await buildFaceTrack({ videoOpfsId, startSec: clip.start_time, endSec: clip.end_time, mode: 'subject' }).catch((err) => {
              console.warn('Subject tracking unavailable:', err);
              return null;
            });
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
      const { pexelsKey, pixabayKey } = useSettingsStore.getState();
      if (!clip.edits?.brolls?.length && styleConfig.export.broll && (pexelsKey || pixabayKey) && layoutType !== 'pip') {
        try {
          set((s) => ({
            clipProgress: { ...s.clipProgress, [clip.clip_id]: { percent: 2, eta: 0, currentFps: 0, phase: 'finding b-roll' } },
          }));
          const { generateAutoBroll } = await import('@/services/brollAuto');
          const avoid = layoutType === 'hybrid' && pipStartSec != null && pipEndSec != null
            ? [{ start: clip.start_time + pipStartSec, end: clip.start_time + pipEndSec }]
            : [];
          const result = await generateAutoBroll({ project, clip, vertical, avoidRanges: avoid });
          if (result.items.length) {
            await useClipStore.getState().updateClipEdits(clip.clip_id, { brolls: result.items });
          }
        } catch (err) {
          console.warn('B-roll prep failed; rendering without B-roll:', err);
        }
      }

      // B-roll prep: user-curated B-roll from the Edit tab takes precedence
      // over the auto-planner. Each item references an OPFS file we read +
      // probe for duration.
      let brollPlan: import('@/services/renderService').BrollPlanItem[] | null = null;
      // Re-read: auto B-roll above may have just added items to this clip.
      const freshClip = useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id) ?? clip;
      const userBrolls = freshClip.edits?.brolls ?? [];
      if (userBrolls.length && layoutType !== 'pip') {
        try {
          const { opfsReadFile } = await import('@/services/opfs');
          const { probeVideoFile } = await import('@/services/ffmpegService');
          const items: import('@/services/renderService').BrollPlanItem[] = [];
          for (const b of userBrolls) {
            if (!get().isProcessing) break;
            try {
              const file = await opfsReadFile(b.fileId);
              let dur = 0;
              if (b.kind !== 'image') {
                try { dur = (await probeVideoFile(file)).duration || 0; } catch { /* fall back to span dur */ }
              }
              items.push({
                startSec: b.startSec, endSec: b.endSec, file,
                clipDurationSec: Math.max(dur, b.endSec - b.startSec, 0.5),
                kind: b.kind ?? 'video', transition: b.transition ?? 'fade', placement: b.placement ?? null,
              });
            } catch (err) {
              console.warn('Skipping B-roll item — file read failed:', err);
            }
          }
          if (items.length) brollPlan = items;
        } catch (err) {
          console.warn('User B-roll prep failed; falling through to auto planner:', err);
        }
      }
      if (!get().isProcessing) break; // cancelled during B-roll prep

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
            musicVolume: selectedTrack?.volume ?? 0.1,
            normalizeAudio: !!styleConfig.export.normalize_audio,
            cleanAudio: !!styleConfig.export.clean_audio,
            outputWidth,
            outputHeight,
            fps,
            keepSegments,
            faceTrack,
            brollPlan,
            brollSfx: !!styleConfig.export.broll_sfx,
            regionCrops: clip.edits?.regionCrops ?? template?.region_crops ?? null,
            layoutRange: clip.edits?.layoutRange ?? template?.layout_range ?? null,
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
        console.error(`Render failed for clip ${clip.clip_id}:`, err);
        failed++;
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

    set({ isProcessing: false });
    const snapshot = readQueue();
    if (snapshot?.projectId === projectId && snapshot.completed.length + snapshot.failed.length >= snapshot.clipIds.length) writeQueue(null);
  },

  cancelRendering: () => {
    cancelRender();
    set({ isProcessing: false });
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
    if (blob && clip) {
      downloadBlob(blob, getClipFilename(clip, clip.index));
    }
  },

  // Reload persisted rendered outputs from OPFS (after a page refresh or
  // project switch) for completed clips that aren't in memory yet.
  hydrateOutputs: async () => {
    const projectId = getCurrentProjectId();
    if (!projectId) return;
    const { clips } = useClipStore.getState();
    const { outputBlobs } = get();
    const missing = clips.filter((c) => c.status === 'completed' && !outputBlobs[c.clip_id]);
    if (!missing.length) return;

    const { opfsReadFile } = await import('@/services/opfs');
    const loaded: Record<string, Blob> = {};
    for (const clip of missing) {
      try {
        loaded[clip.clip_id] = await opfsReadFile(`${projectId}_out_${clip.clip_id}`);
      } catch { /* nothing persisted for this clip */ }
    }
    if (Object.keys(loaded).length) {
      set((s) => ({ outputBlobs: { ...s.outputBlobs, ...loaded } }));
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
