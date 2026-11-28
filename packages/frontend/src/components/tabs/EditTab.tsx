import { TextHandles } from '@/components/studio/TextHandles';
import { useAutoFocus } from '@/lib/useAutoFocus';
import { musicBedUrl } from '@/data/musicBeds';
import { seedFrom } from '@viral-clipper/shared/rendering/brollFx';
/**
 * Per-clip editor.
 *
 *   ┌ Clip strip ───────────────────────────────────── [Export clip] ┐
 *   ├ Preview (9:16) + play bar + timeline ┬ Tools (tabs)             ┤
 *   │                                      │ Transcript · Text ·      │
 *   │                                      │ Layout · B-roll · Cleanup│
 *   └──────────────────────────────────────┴──────────────────────────┘
 *
 * On phones the same pieces stack: preview → controls → tools → timeline.
 *
 * Performance notes (low-end laptops / phones):
 *  - The Remotion preview is memoized, so playhead ticks don't re-render it.
 *  - Playhead state is throttled to ~12 updates/sec; only small widgets read it.
 *  - Store updates are optimistic; IndexedDB writes are coalesced.
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Select } from '@/components/ui/Select';
import {
  Film, Scissors, Loader2, ChevronLeft, ChevronRight, Download,
  Pause, Play, RotateCcw, CheckCircle2, ImageDown, FileText, Type,
  LayoutGrid, Clapperboard, Eraser, Pencil, EyeOff, Eye,
  AudioWaveform,
  LayoutTemplate,
  SunMedium, Copy, CopyPlus, Plus, Check, ChevronDown,
} from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { ModelNeeded, useModelStatus } from '@/components/models/ModelControls';
import { AutoLayoutSegments, LayoutGlyph } from '@/components/edit/AutoLayoutPanel';
import { TitlePanel } from '@/components/studio/TitlePanel';
import { TITLE_LOOKS } from '@/data/titleLooks';
import { autoLayoutChoices, needsLayoutCheck } from '@/lib/autoLayouts';
import { screenSplitOf } from '@viral-clipper/shared/rendering/geometry';
import { runLayoutCheck, stopLayoutCheck } from '@/stores/layoutCheckStore';
import { FACE_MODEL } from '@/services/modelManager';
import { useDraft } from '@/lib/useDraft';
import { useProcessingStore } from '@/stores/processingStore';
import { useUIStore } from '@/stores/uiStore';
import { useStyleStore } from '@/stores/styleStore';
import { autoTitleColors } from '@/lib/titleColors';
import type { ClipBroll } from '@/types';
import { withLanes } from '@/lib/laneToggles';
import { useClipPeaks } from '@/lib/useClipPeaks';
import type { ClipData, ClipEdits } from '@/types';
import { formatAspect } from '@/types';
import type { WhisperWord } from '@/services/whisperService';
import type { WordSource } from '@/services/wordTimeline';
import { cn } from '@/lib/cn';
import { useCustomFonts } from '@/lib/useCustomFonts';
import { createPlayhead, LivePlayhead } from '@/lib/playhead';
import { musicRangeOf, titleRangeOf } from '@/lib/musicPlan';
import { FollowPicker } from '@/components/edit/FollowPicker';
import { LowerThirdsTool } from '@/components/edit/LowerThirdsTool';
import { HookTool } from '@/components/edit/HookTool';
import { dropCutWords, wordTimesForEntries } from '@viral-clipper/shared/rendering/wordTimes';
import { timeToSeconds } from '@viral-clipper/shared/utils';
import { computeOutputDims } from '@/lib/outputDims';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { TranscriptEditor } from '@/components/edit/TranscriptEditor';
import { ClipTimeline } from '@/components/edit/ClipTimeline';
import { BrollPanel } from '@/components/edit/BrollPanel';
import { VoiceOverTool } from '@/components/edit/VoiceOverTool';
import { SoundDrop } from '@/components/edit/SfxPanel';
import { SfxPanel, SfxPreviewPlayer } from '@/components/edit/SfxPanel';
import { ThumbnailStudio } from '@/components/thumbnails/ThumbnailStudio';
import { BrollBoxHandle } from '@/components/edit/BrollBoxHandle';
import { ClipCheckup } from '@/components/edit/ClipCheckup';
import { PlatformOverlay } from '@/components/player/PlatformOverlay';
import { SafeAreaPicker, safePlatformOf } from '@/components/player/SafeAreaPicker';
import { LayoutEditorModal, type EditableLayout, type Rect01 } from '@/components/edit/LayoutEditorModal';
import { RemotionPreview, type PlayerRef } from '@/components/player/RemotionPreview';
import { PreviewQualityToggle } from '@/components/player/PreviewQualityToggle';
import { usePreviewMedia, usePreviewSource } from '@/lib/usePreviewSource';
import { onNav, takeNav } from '@/lib/navigate';
import { setLibraryAdder } from '@/lib/libraryAdd';
import { ClipReadiness } from '@/components/edit/ClipReadiness';
import { Tip } from '@/components/ui/Tip';
import { useEditLayout } from '@/stores/editLayoutStore';
import { EditLayoutMenu } from '@/components/edit/EditLayoutMenu';
import { MUSIC_BEDS } from '@/data/musicBeds';
import { ColorPanel } from '@/components/studio/ColorPanel';
import { CaptionsPanel } from '@/components/studio/CaptionsPanel';
import { useStudioHistory } from '@/components/studio/useStudioHistory';
import { useClipLook } from '@/lib/useClipLook';
import { TemplateGalleryModal, useClipTemplateName } from '@/components/templates/TemplateGallery';

const PREVIEW_FPS = 30; // Must match RemotionPreview's internal fps.
const PLAYHEAD_UPDATE_MS = 80;

type ToolTab = 'transcript' | 'text' | 'layout' | 'color' | 'broll' | 'sounds' | 'cleanup';

// Grouped: what's said (cut and add), then how it looks.
const TOOL_TABS: Array<{ id: ToolTab; label: string; icon: React.ElementType; group: 'cut' | 'look' }> = [
  { id: 'transcript', label: 'Transcript', icon: FileText, group: 'cut' },
  { id: 'cleanup', label: 'Cleanup', icon: Eraser, group: 'cut' },
  { id: 'broll', label: 'B-roll', icon: Clapperboard, group: 'cut' },
  { id: 'sounds', label: 'Sounds', icon: AudioWaveform, group: 'cut' },
  { id: 'text', label: 'Text', icon: Type, group: 'look' },
  { id: 'layout', label: 'Layout', icon: LayoutGrid, group: 'look' },
  { id: 'color', label: 'Colour', icon: SunMedium, group: 'look' },
];

const EDIT_TIPS: Partial<Record<ToolTab, string>> = {
  cleanup: 'One click removes long pauses and filler words (um, uh). Every cut shows struck through in the transcript, so you can bring any back.',
  broll: 'Add a cutaway at the playhead, or let it pick B-roll from what’s said. Your own photos and videos come from Your library first.',
  sounds: 'Drop a whoosh or a hit on a moment. Your own sounds live in Your library and show up here.',
  text: 'Tap the title in the preview to move or resize it; “Edit style” opens its look.',
  layout: 'Split screens, picture-in-picture and gameplay layouts for this clip. The look for every clip is in Templates → Layout.',
  color: 'Filters and brightness, contrast, warmth for the whole video and its B-roll. The export matches the preview.',
};

/** Copied B-roll piece or sound (Ctrl+C), pasted at the playhead with Ctrl+V. */
let editClipboard: { kind: 'broll'; item: ClipBroll } | { kind: 'sfx'; item: NonNullable<ClipEdits['sfx']>[number] } | null = null;

export function EditTab({ onExport }: { onExport?: () => void } = {}) {
  const project = useProjectStore((s) => s.currentProject);
  const clips = useClipStore((s) => s.clips);
  const selectedClipId = useClipStore((s) => s.selectedClipId);
  const selectClip = useClipStore((s) => s.selectClip);
  const updateClip = useClipStore((s) => s.updateClip);
  const updateClipEdits = useClipStore((s) => s.updateClipEdits);
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const exportStyles = useStyleStore((s) => s.styles.export);
  const titleShowSeconds = useStyleStore((s) => s.styles.title.show_seconds);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);

  // Default-select the first clip when one isn't picked.
  useEffect(() => {
    if ((!selectedClipId || !clips.some((c) => c.clip_id === selectedClipId)) && clips.length) {
      selectClip(clips[0].clip_id);
    }
  }, [selectedClipId, clips, selectClip]);

  const clip = clips.find((c) => c.clip_id === selectedClipId) ?? null;
  const videoOpfsId = project?.video_file?.path;
  // A light copy of this clip (with sound) plays in the preview when ready, so
  // jumps over cuts don't stall on a big original; exports use the original.
  const previewSrc = usePreviewSource(clip);
  const colorHistory = useStudioHistory();
  // About 12 bars a second, so the waveform stays detailed when the timeline is zoomed in.
  const clipPeaks = useClipPeaks(clip, Math.round(Math.min(1500, Math.max(120, (clip?.duration ?? 10) * 12)) / 60) * 60);
  const screen = useEditLayout();
  // Library → "Add at playhead": B-roll for pictures, a sound effect for short sounds.
  const clipRef = useRef(clip);
  const playheadRef = useRef<() => number>(() => clip?.start_time ?? 0);
  clipRef.current = clip;
  useEffect(() => {
    setLibraryAdder(async (it, atSec) => {
      const c = clipRef.current;
      if (!c) throw new Error('Open a clip in Edit first.');
      const at = atSec ?? playheadRef.current();
      const fresh = useClipStore.getState().clips.find((x) => x.clip_id === c.clip_id) ?? c;
      if (it.kind === 'audio') {
        const sfx = [...(fresh.edits?.sfx ?? []), { id: `sfx_${Date.now().toString(36)}`, sound: `file:${it.fileId}`, at }];
        await useClipStore.getState().updateClip(c.clip_id, { edits: { ...(fresh.edits ?? {}), sfx } });
        setTool('sounds');
        return `Added “${it.name}” as a sound at ${fmt(at - c.start_time)}.`;
      }
      const len = Math.min(3, it.kind === 'video' && it.duration ? it.duration : 3, Math.max(0.5, c.duration));
      const start = Math.max(c.start_time, Math.min(c.end_time - len, at));
      const look = useStyleStore.getState().styles.export;
      const item = { id: `broll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, startSec: start, endSec: start + len,
        fileId: it.fileId, label: it.name.replace(/\.[^.]+$/, ''), kind: it.kind === 'image' ? 'image' as const : 'video' as const,
        transition: look.broll_transition ?? 'fade', ...(look.broll_grade ? { grade: look.broll_grade } : {}) };
      const { placeBroll } = await import('@/lib/brollTimeline');
      await useClipStore.getState().updateClipEdits(c.clip_id, { brolls: placeBroll(fresh.edits?.brolls ?? [], item) });
      setSelectedBrollId(item.id);
      setTool('broll');
      return `Added “${it.name}” to the timeline at ${fmt(start - c.start_time)}.`;
    });
    return () => setLibraryAdder(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const videoDuration = project?.video_file?.duration;

  const previewMedia = usePreviewMedia(previewSrc);
  const videoUrl = previewMedia.url;
  const clipMusic = clip?.edits?.musicTrack;
  const selectedTrack = clipMusic === 'none' ? null
    : ((clipMusic ? (project?.music_tracks ?? []).find((t) => t.path === clipMusic) : undefined)
      ?? (project?.music_tracks ?? []).find((t) => t.selected) ?? null);
  const musicBlobUrl = useOpfsUrl(selectedTrack?.path ?? null);
  const logoBlobUrl = useOpfsUrl(project?.logo_config?.file_id ?? null);

  // ─── B-roll blob URLs (keyed by file id so retiming never reloads) ──
  const brollFileKey = (clip?.edits?.brolls ?? []).map((b) => `${b.id}:${b.fileId}:${b.bigWord ? 1 : 0}`).join('|');
  const [brollUrls, setBrollUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const items = clip?.edits?.brolls ?? [];
    if (!items.length) { setBrollUrls({}); return; }
    let cancelled = false;
    const created: string[] = [];
    (async () => {
      const { opfsGetBlobUrl } = await import('@/services/opfs');
      const out: Record<string, string> = {};
      for (const b of items) {
        if (b.kind === 'scene') { out[b.id] = 'scene:'; continue; } // drawn, no file
        try {
          const u = await opfsGetBlobUrl(b.fileId);
          out[b.id] = u;
          created.push(u);
          // Big word: the subject cut-out for the photo (optional).
          if (b.kind === 'image' && b.bigWord) {
            const m = await (await import('@/services/segmenter')).subjectMaskUrl(b.fileId).catch(() => null);
            if (m) out[`${b.id}#mask`] = m;
          }
        } catch { /* skip unreadable items */ }
      }
      if (!cancelled) setBrollUrls(out);
    })();
    return () => { cancelled = true; created.forEach((u) => URL.revokeObjectURL(u)); };
  }, [brollFileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Word timeline (real word timings, or derived from subtitles) ───
  const [words, setWords] = useState<WhisperWord[] | null>(null);
  const [wordSource, setWordSource] = useState<WordSource | null>(null);
  const [wordsLoading, setWordsLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setWordsLoading(true);
    (async () => {
      const { loadProjectWords } = await import('@/services/wordTimeline');
      const t = await loadProjectWords(project);
      if (cancelled) return;
      setWords(t?.words ?? null);
      setWordSource(t?.source ?? null);
      setWordsLoading(false);
    })();
    return () => { cancelled = true; };
  }, [project?.whisper_words, project?.srt_file?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real word timings for word-by-word caption looks (same as the export).
  const previewWordTimes = useMemo(() => {
    if (!clip || wordSource !== 'words' || !words?.length) return undefined;
    return wordTimesForEntries(clip.entries.map((e) => ({ start: timeToSeconds(e.start), end: timeToSeconds(e.end), text: e.text })), words);
  }, [clip?.entries, words, wordSource]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Cuts the export will make (auto cleanup + transcript cuts) ─────
  const [previewCutsOn, setPreviewCutsOn] = useState(true);
  const [cutInfo, setCutInfo] = useState<{ ranges: Array<{ start: number; end: number }>; autoSec: number }>({ ranges: [], autoSec: 0 });
  useEffect(() => {
    if (!clip) return;
    let cancelled = false;
    (async () => {
      const { computeKeepSegments, cutsFromKeeps } = await import('@/services/silenceCuts');
      const userCuts = clip.edits?.cutRanges ?? [];
      const auto = !!exportStyles.remove_silences && !!words?.length;
      const keeps = computeKeepSegments(words ?? [], clip.start_time, clip.end_time, {
        autoCuts: auto,
        gapsOnly: wordSource === 'subtitles',
        level: exportStyles.silence_level ?? 'natural',
        cutPhrases: exportStyles.remove_filler_phrases !== false,
        extraCutRanges: userCuts,
      });
      const ranges = cutsFromKeeps(keeps, clip.start_time, clip.end_time);
      const autoOnly = auto
        ? computeKeepSegments(words ?? [], clip.start_time, clip.end_time, {
          autoCuts: true, gapsOnly: wordSource === 'subtitles', level: exportStyles.silence_level ?? 'natural',
          cutPhrases: exportStyles.remove_filler_phrases !== false,
        })
        : null;
      const autoSec = autoOnly ? clip.duration - autoOnly.reduce((s, k) => s + k.end - k.start, 0) : 0;
      if (!cancelled) setCutInfo({ ranges, autoSec });
    })();
    return () => { cancelled = true; };
  }, [clip?.clip_id, clip?.start_time, clip?.end_time, clip?.edits?.cutRanges, words, wordSource,
    exportStyles.remove_silences, exportStyles.silence_level, exportStyles.remove_filler_phrases]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Playback state ─────────────────────────────────────────────────
  const [player, setPlayer] = useState<PlayerRef | null>(null);
  // Not React state: see lib/playhead (keeps playback from re-rendering the editor).
  const [playhead] = useState(() => createPlayhead(clip?.start_time ?? 0));
  playheadRef.current = playhead.get;
  const setPlayheadSec = playhead.set;
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedBrollId, setSelectedBrollId] = useState<string | null>(null);
  // Follow something: the source second the picker shows (null = closed).
  const [followAt, setFollowAt] = useState<number | null>(null);
  // Timeline replace buttons: which item the B-roll or Sounds tool should swap.
  const [replaceReq, setReplaceReq] = useState<{ kind: 'broll' | 'sfx' | 'music' | 'music-open'; id?: string; n: number } | null>(null);
  const [selectedSfxId, setSelectedSfxId] = useState<string | null>(null);
  const [thumbOpen, setThumbOpen] = useState(false);
  // Side panel width: drag its left edge. Remembered on this computer.
  const [sideW, setSideW] = useState(() => { const v = Number(localStorage.getItem('openclip_edit_side_w')); return v >= 320 ? v : 400; });
  const setSideWidth = (w: number) => {
    const max = Math.max(360, Math.min(960, window.innerWidth * 0.6));
    const v = Math.round(Math.min(max, Math.max(320, w)));
    setSideW(v);
    try { localStorage.setItem('openclip_edit_side_w', String(v)); } catch { /* ignore */ }
  };
  const startSideResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX, w0 = sideW;
    let raf = 0;
    const move = (ev: PointerEvent) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setSideWidth(w0 + (x0 - ev.clientX))); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.style.cursor = ''; document.body.style.userSelect = ''; };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.body.style.cursor = 'col-resize'; document.body.style.userSelect = 'none';
  };
  const [pendingSlot, setPendingSlot] = useState<{ at: number; query: string; length?: number } | null>(null);
  const [thumbAt, setThumbAt] = useState<number | undefined>();
  const [tool, setTool] = useState<ToolTab>(() => (takeNav('tool') as ToolTab | null) ?? 'transcript');
  useEffect(() => onNav((w) => { if (w.tool) setTool(w.tool as ToolTab); }), []);
  const [editingLayout, setEditingLayout] = useState<EditableLayout | null>(null);
  // Automatic layout: a stretch whose boxes are being moved, and the check that runs when a clip opens.
  const [editingSeg, setEditingSeg] = useState<number | null>(null);
  const { ready: faceModelReady } = useModelStatus(FACE_MODEL);
  const layoutCheckDue = needsLayoutCheck(clip, exportStyles);
  const layoutChoicesKey = autoLayoutChoices(exportStyles).join(',');
  useEffect(() => {
    const id = clip?.clip_id;
    // Start once you've finished picking layouts (2 s after the last change),
    // so a half-made choice never starts a check.
    const timer = layoutCheckDue && faceModelReady && id ? window.setTimeout(() => void runLayoutCheck(id), 2000) : undefined;
    // Leaving the clip, or changing the picks, stops a check that's running (unless an export waits for it).
    return () => { window.clearTimeout(timer); if (id) stopLayoutCheck(id); };
  }, [layoutCheckDue, faceModelReady, clip?.clip_id, layoutChoicesKey]);
  const editorRef = useRef<HTMLDivElement>(null);
  const lastTickRef = useRef(0);

  useEffect(() => {
    setSelectedBrollId(null);
    setPlayheadSec(clip?.start_time ?? 0);
    setIsPlaying(false);
    player?.pause();
    player?.seekTo(0);
  }, [clip?.clip_id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Remotion frame updates → throttled source-seconds playhead + live
  // skipping over every range the export will cut.
  const stopAtRef = useRef<number | null>(null);
  // The kept parts for the preview (each gets its own pre-loaded video, so cuts play through smoothly).
  const activeCuts = previewCutsOn ? cutInfo.ranges : (clip?.edits?.cutRanges ?? []);
  const previewKeeps = useMemo(() => {
    if (!clip || !activeCuts.length) return null;
    const sorted = [...activeCuts].sort((a, b) => a.start - b.start);
    const out: Array<{ start: number; end: number }> = [];
    let cur = clip.start_time;
    for (const c of sorted) { if (c.start > cur + 0.02) out.push({ start: cur, end: Math.min(c.start, clip.end_time) }); cur = Math.max(cur, c.end); }
    if (cur < clip.end_time - 0.02) out.push({ start: cur, end: clip.end_time });
    return out;
  }, [clip?.start_time, clip?.end_time, JSON.stringify(activeCuts)]); // eslint-disable-line react-hooks/exhaustive-deps
  const cutsRef = useRef(cutInfo.ranges);
  cutsRef.current = previewCutsOn ? cutInfo.ranges : (clip?.edits?.cutRanges ?? []);
  useEffect(() => {
    if (!player || !clip) return;
    const onFrame = (e: { detail: { frame: number } }) => {
      const srcSec = clip.start_time + e.detail.frame / PREVIEW_FPS;
      if (stopAtRef.current != null && srcSec >= stopAtRef.current) {
        stopAtRef.current = null;
        player.pause();
        setPlayheadSec(srcSec);
        return;
      }
      // Jump one frame early: the next frame would be inside a cut, so the
      // player never has to show a frame from it.
      const ahead = player.isPlaying() ? 1.5 / PREVIEW_FPS : 0;
      for (const r of cutsRef.current) {
        if (srcSec + ahead >= r.start && srcSec < r.end - 0.03) {
          const skipFrame = Math.ceil((r.end - clip.start_time) * PREVIEW_FPS);
          if (skipFrame >= Math.round(clip.duration * PREVIEW_FPS)) { player.seekTo(0); return; }
          player.seekTo(skipFrame);
          return;
        }
      }
      const now = performance.now();
      if (now - lastTickRef.current >= PLAYHEAD_UPDATE_MS || !player.isPlaying()) {
        lastTickRef.current = now;
        setPlayheadSec(srcSec);
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    return () => {
      player.removeEventListener('frameupdate', onFrame);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
    };
  }, [player, clip?.clip_id, clip?.start_time, clip?.duration]); // eslint-disable-line react-hooks/exhaustive-deps

  const seekToSrcSec = useCallback((sourceSec: number) => {
    if (!clip) return;
    const clamped = Math.max(clip.start_time, Math.min(clip.end_time, sourceSec));
    const frame = Math.max(0, Math.round((clamped - clip.start_time) * PREVIEW_FPS));
    player?.seekTo(frame);
    setPlayheadSec(clamped);
  }, [clip, player]);

  const updateEdits = useCallback((patch: Partial<ClipEdits>): Promise<void> => {
    if (!clip) return Promise.resolve();
    return updateClipEdits(clip.clip_id, patch).catch(console.error);
  }, [clip, updateClipEdits]);

  // Full frame: find the speaker's face (shared with the Templates preview).
  const findingFocus = useAutoFocus(clip, videoOpfsId);

  const togglePlay = () => {
    if (!player) return;
    if (isPlaying) player.pause(); else player.play();
  };

  const seekByFrames = (delta: number) => {
    if (!player || !clip) return;
    player.pause();
    const currentFrame = Math.round((playhead.get() - clip.start_time) * PREVIEW_FPS);
    const nextFrame = Math.max(0, Math.min(Math.round(clip.duration * PREVIEW_FPS), currentFrame + delta));
    player.seekTo(nextFrame);
    setPlayheadSec(clip.start_time + nextFrame / PREVIEW_FPS);
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (e.defaultPrevented || target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'A'].includes(target.tagName)) return;
    if (!clip) return;
    const brolls = clip.edits?.brolls ?? [];
    const sfx = clip.edits?.sfx ?? [];
    const selB = brolls.find((b) => b.id === selectedBrollId);
    const selS = sfx.find((x) => x.id === selectedSfxId);
    const newId = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    // Copy / paste a B-roll piece or a sound (pasted at the playhead).
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'c' && (selB || selS)) { e.preventDefault(); editClipboard = selB ? { kind: 'broll', item: selB } : { kind: 'sfx', item: selS! }; return; }
      if (k === 'v' && editClipboard) {
        e.preventDefault();
        const at = Math.min(clip.end_time - 0.2, Math.max(clip.start_time, playhead.get()));
        if (editClipboard.kind === 'broll') {
          const b = editClipboard.item as ClipBroll, len = Math.min(b.endSec - b.startSec, clip.end_time - at);
          const copy = { ...b, id: newId('broll'), startSec: at, endSec: at + len };
          void import('@/lib/brollTimeline').then(({ placeBroll }) => updateEdits({ brolls: placeBroll(brolls, copy) }));
          setSelectedBrollId(copy.id);
        } else {
          const x = editClipboard.item as NonNullable<ClipEdits['sfx']>[number];
          const copy = { ...x, id: newId('sfx'), at, brollId: undefined, edge: undefined };
          void updateEdits({ sfx: [...sfx, copy] });
          setSelectedSfxId(copy.id);
        }
        return;
      }
      return;
    }
    if (e.altKey) return;
    // S: split the selected B-roll piece at the playhead.
    if ((e.key === 's' || e.key === 'S') && selB) {
      const t = playhead.get();
      if (t > selB.startSec + 0.2 && t < selB.endSec - 0.2) {
        e.preventDefault();
        const first = { ...selB, endSec: t };
        const second = { ...selB, id: newId('broll'), startSec: t, transition: 'cut' as const, mediaOffsetSec: (selB.mediaOffsetSec ?? 0) + (t - selB.startSec) };
        void updateEdits({ brolls: brolls.flatMap((b) => (b.id === selB.id ? [first, second] : [b])) });
        setSelectedBrollId(second.id);
      }
      return;
    }
    // Delete: remove the selected piece or sound.
    if ((e.key === 'Delete' || e.key === 'Backspace') && (selB || selS) && target.tagName !== 'BUTTON') {
      e.preventDefault();
      if (selB) { const next = brolls.filter((b) => b.id !== selB.id); void updateEdits({ brolls: next.length ? next : undefined }); setSelectedBrollId(null); }
      else if (selS) { const next = sfx.filter((x) => x.id !== selS.id); void updateEdits({ sfx: next.length ? next : undefined }); setSelectedSfxId(null); }
      return;
    }
    if (e.metaKey || e.ctrlKey || target.tagName === 'BUTTON') return;
    if (!player) return;
    switch (e.key) {
      case ' ': case 'Spacebar': case 'k': case 'K':
        e.preventDefault(); togglePlay(); break;
      case 'j': case 'J':
        e.preventDefault(); player.pause(); seekToSrcSec(playhead.get() - 5); break;
      case 'l': case 'L':
        e.preventDefault(); seekToSrcSec(playhead.get() + 5); break;
      case 'ArrowLeft': e.preventDefault(); seekByFrames(-1); break;
      case 'ArrowRight': e.preventDefault(); seekByFrames(1); break;
    }
  };

  // ─── Render & download ──────────────────────────────────────────────
  const renderClipsAction = useProcessingStore((s) => s.renderClips);
  const downloadClipAction = useProcessingStore((s) => s.downloadClip);
  const isProcessing = useProcessingStore((s) => s.isProcessing);
  const clipProgress = useProcessingStore((s) => (clip ? s.clipProgress[clip.clip_id] : null));
  const outputBlob = useProcessingStore((s) => (clip ? s.outputBlobs[clip.clip_id] : null));

  const handleRenderAndDownload = async () => {
    if (!clip || isProcessing) return;
    player?.pause();
    await renderClipsAction([clip.clip_id]);
    downloadClipAction(clip.clip_id);
  };

  const goImport = () => (onExport ? undefined : setActiveTab('import'));

  if (!project?.video_file) {
    return <EmptyEdit icon={Film} title="No video yet" body="Add a video first, then come back to edit your clips." cta={onExport ? undefined : { label: 'Add a video', onClick: () => goImport() }} />;
  }
  if (!clips.length) {
    return <EmptyEdit icon={Scissors} title="No clips yet" body="Find clips first — then every clip can be trimmed, re-titled and polished here." cta={onExport ? undefined : { label: 'Find clips', onClick: () => goImport() }} />;
  }
  if (!clip) return null;
  const laneClip = withLanes(clip);
  // Captions show only what's still said: words cut from the transcript (or by
  // cleanup) are left out of their caption line, like the export does.
  const captionCut = previewKeeps && (!exportStyles.caption_language || exportStyles.caption_language === 'original')
    ? dropCutWords(laneClip.entries, previewWordTimes, previewKeeps) : null;
  const captionClip = captionCut ? { ...laneClip, entries: captionCut.entries } : laneClip;
  const captionWordTimes = captionCut ? captionCut.wordTimes : previewWordTimes;
  // Auto: the clip switches layouts by itself (unless a layout was picked by hand).
  const autoLayoutOn = !clip.edits?.layoutManual && (clip.edits?.layout ?? 'standard') === 'standard'
    && (clip.edits?.layoutSegments !== undefined || autoLayoutChoices(exportStyles).length > 0);
  // The timeline, with a drag handle on top to make it taller or shorter.
  const timelineEl = (
    <div className="relative flex shrink-0 flex-col"
      style={screen.timelineH
        // A saved height never exceeds the window: it shrinks with it (and grows back).
        ? { height: `min(${screen.timelineH}px, ${screen.timelineFull ? '55dvh' : '44dvh'})` }
        : { maxHeight: screen.timelineFull ? '42dvh' : '46dvh' }}>
      {/* Grip: drag up for a taller timeline, down for a bigger preview. */}
      <div role="separator" aria-orientation="horizontal" aria-label="Drag to resize the timeline" title="Drag to resize the timeline · double-click to reset"
        onPointerDown={(e) => {
          e.preventDefault();
          const wrap = e.currentTarget.parentElement as HTMLElement;
          const y0 = e.clientY, h0 = wrap.offsetHeight;
          // Never taller than the room left in its column, keeping at least 180 px of preview.
          // Wrappers with `display: contents` have no box: measure the real column
          // and the boxes inside it (the preview is its first child).
          const isContents = (el: Element) => getComputedStyle(el).display === 'contents';
          let col = wrap.parentElement as HTMLElement | null;
          while (col && isContents(col)) col = col.parentElement;
          const boxes = (el: Element): HTMLElement[] => [...el.children].flatMap((k) => (isContents(k) ? boxes(k) : [k as HTMLElement]));
          let max = window.innerHeight * 0.6;
          if (!screen.timelineFull && col) {
            const kids = boxes(col);
            const gap = parseFloat(getComputedStyle(col).rowGap || '0') || 0;
            const others = kids.filter((k) => k !== wrap && k !== kids[0]).reduce((sum, k) => sum + k.offsetHeight + gap, 0);
            max = col.clientHeight - others - gap - 180;
          }
          max = Math.max(140, max);
          const move = (ev: PointerEvent) => screen.set({ timelineH: Math.round(Math.max(140, Math.min(max, h0 - (ev.clientY - y0)))) });
          const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
        }}
        onDoubleClick={() => screen.set({ timelineH: 0 })}
        className="group flex h-3.5 shrink-0 cursor-row-resize touch-none items-center justify-center">
        <span className="h-1 w-12 rounded-full bg-white/20 transition-colors group-hover:bg-accent group-active:bg-accent" />
      </div>
      {/* Lanes scroll inside when the timeline is shorter than its content. */}
      <div data-tl-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl">
      <ClipTimeline
        clip={clip}
        playhead={playhead}
        cutRanges={cutInfo.ranges}
        selectedBrollId={selectedBrollId}
        onSelectBroll={(id) => { setSelectedBrollId(id); if (id) setTool('broll'); }}
        onSeek={seekToSrcSec}
        onTrim={(s, e) => { void updateClip(clip.clip_id, { start_time: s, end_time: e }); }}
        onBrollChange={(brolls) => void updateEdits({ brolls: brolls.length ? brolls : undefined })}
        onBrollAdd={() => setTool('broll')}
        selectedSfxId={selectedSfxId}
        onSelectSfx={(id) => { setSelectedSfxId(id); if (id) setTool('sounds'); }}
        onSfxChange={(sfx) => void updateEdits({ sfx: sfx?.length ? sfx : undefined })}
        videoDurationSec={videoDuration}
        titleLabel={clip.edits?.customTitle ?? clip.title}
        onReplace={(kind, id) => {
          setReplaceReq({ kind, id, n: Date.now() });
          if (kind === 'broll') { if (id) setSelectedBrollId(id); setTool('broll'); }
          else { if (kind === 'sfx' && id) setSelectedSfxId(id); setTool('sounds'); }
        }}
        onOpenTitle={() => setTool('text')}
        titleRange={titleRangeOf(clip, titleShowSeconds)}
        onTitleRange={(r) => void updateEdits({ titleRange: r })}
        musicRange={musicRangeOf(clip)}
        musicFades={clip.edits?.music}
        onMusicRange={(r) => void updateEdits({ music: { ...clip.edits?.music,
          start: r.start <= clip.start_time + 0.01 ? undefined : r.start, end: r.end >= clip.end_time - 0.01 ? undefined : r.end } })}
        onOpenMusic={() => { setTool('sounds'); setReplaceReq({ kind: 'music-open', n: Date.now() }); }}
        musicLabel={selectedTrack?.filename ?? (exportStyles.music_bed && clip.edits?.musicTrack !== 'none' ? `${MUSIC_BEDS.find((b) => b.id === exportStyles.music_bed)?.name ?? 'Music'} (template music)` : null)}
        logoLabel={project.logo_config?.filename ?? null}
        transcriptWords={words}
        brollUrls={brollUrls}
        audioPeaks={clipPeaks}
        onLanesChange={(lanesOff) => void updateEdits({ lanesOff: Object.values(lanesOff).some(Boolean) ? lanesOff : undefined })}
      />
      </div>
    </div>
  );


  const layout = clip.edits?.layout ?? 'standard';
  const selectedBroll = clip.edits?.brolls?.find((b) => b.id === selectedBrollId) ?? null;
  const exportedLen = Math.max(0, clip.duration - cutInfo.ranges.reduce((s, r) => s + (r.end - r.start), 0));

  return (
    <div
      ref={editorRef}
      tabIndex={0}
      onKeyDown={handleEditorKeyDown}
      onPointerDownCapture={(e) => {
        const target = e.target as HTMLElement;
        if (!target.closest('button,input,textarea,select,a,[contenteditable="true"]')) {
          editorRef.current?.focus({ preventScroll: true });
        }
      }}
      className="edit-tab flex flex-col gap-3 p-3 outline-none sm:p-4 lg:h-full lg:min-h-0 lg:overflow-hidden lg:p-5"
    >
      {/* ─── Clip strip + primary action ─────────────────────────────── */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <ClipSelector clips={clips} selectedId={clip.clip_id} videoOpfsId={videoOpfsId} onSelect={selectClip} />
        <div className="flex shrink-0 items-center gap-2">
          <EditLayoutMenu />
          <EditTemplateButton clipId={clip.clip_id} clipName={clip.edits?.customTitle ?? clip.title} templateId={clip.edits?.templateId} />
          <button
            onClick={() => { setThumbAt(playhead.get()); setThumbOpen(true); }}
            disabled={!videoOpfsId || isProcessing}
            className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.04] px-3 text-xs font-medium text-text-muted hover:bg-white/[.08] hover:text-text disabled:opacity-40"
            title="Thumbnails for this clip and all others, in one style"
          >
            <ImageDown className="h-4 w-4" /> <span className="hidden sm:inline">Thumbnail</span>
          </button>
          <button
            onClick={() => void handleRenderAndDownload()}
            disabled={isProcessing}
            className={cn(
              'flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold shadow-soft sm:flex-none',
              isProcessing ? 'cursor-not-allowed border border-white/8 bg-white/10 text-text-muted' : 'bg-white text-black hover:bg-accent-hover',
            )}
            title="Render this clip with all edits, then download it"
          >
            {isProcessing && clipProgress && clipProgress.percent < 100 ? (
              <><Loader2 className="h-4 w-4 animate-spin" />{Math.round(clipProgress.percent)}%</>
            ) : outputBlob ? (
              <><CheckCircle2 className="h-4 w-4 text-success" />Export again</>
            ) : (
              <><Download className="h-4 w-4" />Export clip</>
            )}
          </button>
        </div>
      </div>

      {/* ─── Main ──────────────────────────────────────────────────── */}
      <div className={cn('flex flex-col gap-3 lg:grid lg:min-h-0 lg:flex-1 lg:gap-4', screen.toolsLeft ? 'lg:grid-cols-[var(--side-w)_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_var(--side-w)]')}
        style={{ '--side-w': `${sideW}px` } as React.CSSProperties}>
        {/* Preview column */}
        <div className="flex min-w-0 flex-col gap-2.5 max-lg:contents lg:min-h-0 lg:overflow-y-auto lg:overflow-x-hidden">
          <div className="flex items-center justify-center rounded-2xl glass p-2 max-lg:order-1 sm:p-3 lg:min-h-0 lg:flex-1">
            {videoUrl ? (
              <div
                className={cn('relative max-w-full overflow-hidden rounded-lg bg-black ring-1 ring-white/10',
                  formatAspect(exportStyles.format) <= 1.01 ? 'h-[min(42vh,640px)] sm:h-[min(50vh,640px)] lg:h-full lg:max-h-full' : 'w-full max-h-[42vh] sm:max-h-[50vh] lg:max-h-full')}
                style={{ aspectRatio: String(formatAspect(exportStyles.format)) }}>
                <EditPreview
                  keeps={previewKeeps}
                  videoOffsetSec={previewMedia.offsetSec}
                  clip={captionClip}
                  videoUrl={videoUrl}
                  width={computeOutputDims(exportStyles, project.video_file.width, project.video_file.height).width}
                  height={computeOutputDims(exportStyles, project.video_file.width, project.video_file.height).height}
                  musicSrc={clip.edits?.lanesOff?.music ? null : musicBlobUrl ?? (clip.edits?.musicTrack === 'none' ? null : musicBedUrl(exportStyles.music_bed))}
                  musicVolume={selectedTrack?.volume ?? (exportStyles.music_bed ? exportStyles.music_bed_volume ?? 0.14 : undefined)}
                  logoSrc={logoBlobUrl}
                  logo={project.logo_config}
                  brollUrls={brollUrls}
                  box={exportStyles}
                  sourceAspect={project.video_file.width && project.video_file.height ? project.video_file.width / project.video_file.height : undefined}
                  onPlayer={setPlayer}
                  wordTimes={captionWordTimes}
                />
                {tool === 'broll' && selectedBroll?.placement && !isPlaying && (
                  <LivePlayhead playhead={playhead}>
                    {(sec) => sec >= selectedBroll.startSec - 0.02 && sec < selectedBroll.endSec + 0.02 ? (
                      <BrollBoxHandle
                        place={selectedBroll.placement!}
                        onChange={(p) => void updateEdits({ brolls: (clip.edits?.brolls ?? []).map((b) => (b.id === selectedBroll.id ? { ...b, placement: p } : b)) })}
                      />
                    ) : null}
                  </LivePlayhead>
                )}
                {formatAspect(exportStyles.format) < 0.7 && <PlatformOverlay platform={safePlatformOf(exportStyles)} />}
                {!isPlaying && <TextHandles context="edit" hasTitle={!!(clip.edits?.customTitle ?? clip.title)} titleOn={!!clip.edits?.titleShow} aspect={formatAspect(exportStyles.format)} clip={clip} relTime={(player?.getCurrentFrame?.() ?? 0) / PREVIEW_FPS} />}
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="absolute inset-0 flex items-center justify-center bg-transparent focus-visible:outline-none"
                >
                  {!isPlaying && (
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm">
                      <Play className="ml-0.5 h-6 w-6" fill="currentColor" />
                    </span>
                  )}
                </button>
              </div>
            ) : (
              <div className="flex h-64 items-center gap-2 text-sm text-text-muted">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading video…
              </div>
            )}
          </div>

          {/* Play bar */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-2 max-lg:order-2">
            <button
              onClick={togglePlay}
              disabled={!player}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-black shadow-soft hover:bg-accent-hover disabled:opacity-50"
            >
              {isPlaying ? <Pause className="h-4 w-4" fill="currentColor" /> : <Play className="ml-0.5 h-4 w-4" fill="currentColor" />}
            </button>
            <button
              onClick={() => { player?.pause(); seekToSrcSec(clip.start_time); }}
              disabled={!player}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-text-muted hover:bg-white/8 hover:text-text disabled:opacity-30"
              title="Back to start"
              aria-label="Back to start"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <span className="whitespace-nowrap font-mono text-xs tabular-nums text-text-muted">
              <LivePlayhead playhead={playhead}>{(t) => fmt(t - clip.start_time)}</LivePlayhead> <span className="text-text-dim">/ {fmt(clip.duration)}</span>
            </span>
            {cutInfo.ranges.length > 0 && (
              <button
                type="button"
                onClick={() => setPreviewCutsOn((v) => !v)}
                className="ml-auto flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[13px] text-text-muted hover:bg-white/8 hover:text-text"
                title="Preview with or without the cuts"
              >
                {previewCutsOn ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span>Final {fmt(exportedLen)}</span>
              </button>
            )}
            <PreviewQualityToggle making={previewSrc.making} smooth={previewSrc.smooth} failed={previewSrc.failed} className={cutInfo.ranges.length ? '' : 'ml-auto'} />
            {formatAspect(exportStyles.format) < 0.7 && <SafeAreaPicker className="ml-auto" />}
          </div>

          <div className="flex min-w-0 flex-col gap-2.5 max-lg:order-4 lg:contents">
          {screen.showChecklist && <ClipReadiness clip={clip} wordsExact={wordSource === 'words'} cutSec={clip.duration - exportedLen}
            hasMusic={!!musicBlobUrl || (!!exportStyles.music_bed && clip.edits?.musicTrack !== 'none')} />}
          <SfxPreviewPlayer sfx={laneClip.edits?.sfx} playhead={playhead} />
          {screen.showHook && (
          <ClipCheckup
            clip={clip}
            words={words}
            videoDuration={videoDuration}
            updateEdits={updateEdits}
            onSeek={seekToSrcSec}
            onSetRange={(s, e) => {
              void updateClip(clip.clip_id, { start_time: s, end_time: e }).then(() => {
                const srt = project.srt_file?.path;
                if (srt) void useClipStore.getState().refreshEntriesForClip(clip.clip_id, srt);
              });
            }}
          />
          )}
          {!screen.timelineFull && timelineEl}
          </div>
        </div>

        {/* Tools column (drag its edge to make it wider) */}
        <div className={cn('relative flex h-[62vh] min-h-[420px] min-w-0 flex-col overflow-hidden rounded-2xl glass max-lg:order-3 lg:h-auto lg:min-h-0', screen.toolsLeft && 'lg:order-first')}>
          <div role="separator" aria-orientation="vertical" aria-label="Drag to resize the side panel" title="Drag to resize · double-click to reset"
            onPointerDown={startSideResize} onDoubleClick={() => setSideWidth(400)}
            className="absolute inset-y-0 left-0 z-30 hidden w-2 cursor-col-resize hover:bg-accent/40 active:bg-accent/60 lg:block" />
          <div role="tablist" aria-label="Editing tools" className="edit-tool-tabs flex shrink-0 gap-0.5 overflow-x-auto border-b border-white/8 p-1 sm:gap-1 sm:p-1.5">
            {TOOL_TABS.map(({ id, label, icon: Icon, group }, k) => (
              <button
                key={id}
                role="tab"
                aria-selected={tool === id}
                onClick={() => setTool(id)}
                title={group === 'cut' ? 'Edit what’s in the clip' : 'How it looks'}
                className={cn(
                  k > 0 && TOOL_TABS[k - 1].group !== group && 'ml-1 sm:ml-1.5 before:absolute before:-left-[5px] before:top-2 before:bottom-2 before:w-px before:bg-white/15',
                  'relative flex min-h-11 min-w-11 flex-auto shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[11px] font-medium sm:px-1.5',
                  tool === id ? 'bg-white text-black' : 'text-text-muted hover:bg-white/8 hover:text-text',
                )}
              >
                <Icon className="h-4 w-4" /><span className="whitespace-nowrap">{label}</span>
                {id === 'broll' && (clip.edits?.brolls?.length ?? 0) > 0 && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-success" />}
                {id === 'sounds' && (clip.edits?.sfx?.length ?? 0) > 0 && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-success" />}
                {id === 'cleanup' && exportStyles.remove_silences && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-success" />}
              </button>
            ))}
          </div>
          <div className={cn('min-h-0 flex-1', tool === 'transcript' ? 'flex flex-col' : 'overflow-y-auto p-4')}>
            {tool === 'transcript' && <div className="px-3 pt-3"><Tip id="edit-transcript">Edit the clip by editing its words: drag across words and press Delete to cut them. Struck-through words and ⏸ marks are cut automatically. Press Ctrl+K to find any setting.</Tip></div>}
            {tool !== 'transcript' && EDIT_TIPS[tool] && <Tip id={`edit-${tool}`}>{EDIT_TIPS[tool]}</Tip>}
            {tool === 'transcript' && (
              <TranscriptEditor
                clip={clip}
                autoCuts={previewCutsOn ? cutInfo.ranges : undefined}
                words={words}
                approximate={wordSource === 'subtitles'}
                loading={wordsLoading}
                playhead={playhead}
                onCutsChange={(cuts) => updateClipEdits(clip.clip_id, { cutRanges: cuts.length ? cuts : undefined })}
                onSpeakersChange={(turns) => updateClipEdits(clip.clip_id, { speakerTurns: turns })}
                onSeek={seekToSrcSec}
                onPlayRange={(a, b) => { seekToSrcSec(a); stopAtRef.current = b; player?.play(); }}
                onSetBounds={({ start, end }) => {
                  const s0 = start ?? clip.start_time, e0 = end ?? clip.end_time;
                  if (e0 - s0 < 1) return;
                  void updateClip(clip.clip_id, { start_time: s0, end_time: e0 });
                }}
                onAddBroll={(at, query, length) => { setPendingSlot({ at, query, length }); setTool('broll'); }}
                onAddText={(text, start, end) => {
                  // At least 1.2 s on screen so it can be read; time and words come from the selection.
                  const e = Math.min(clip.end_time, Math.max(end, start + 1.2));
                  void updateEdits({ textOverlays: [...(clip.edits?.textOverlays ?? []), { id: Math.random().toString(36).slice(2, 9), text, start, end: e, y: 34, look: 'bold' }] });
                  setTool('text');
                }}
                onCorrect={async (fix) => {
                  const { correctTranscript } = await import('@/services/transcriptFix');
                  const next = await correctTranscript(project, useClipStore.getState().clips, fix, updateClip);
                  if (next) setWords(next);
                  else {
                    const { loadProjectWords, clearWordTimelineCache } = await import('@/services/wordTimeline');
                    clearWordTimelineCache();
                    const t = await loadProjectWords(useProjectStore.getState().currentProject);
                    setWords(t?.words ?? null);
                  }
                }}
              />
            )}
            {tool === 'text' && (
              <div className="-mt-1">
                <TextSection id="title" title="Title" hint="The words on top of this clip" defaultOpen>
                  <TitleTool key={clip.clip_id} clip={clip} updateEdits={updateEdits} />
                </TextSection>
                <TextSection id="title-style" title="Title style" hint="Font, colours, size and position · every clip">
                  <TitlePanel history={colorHistory} clip={clip} />
                </TextSection>
                <TextSection id="hook" title="Opening hook" hint="A line over the first seconds" defaultOpen={!!clip.edits?.hook}>
                  <HookTool clip={clip} updateEdits={updateEdits} bare />
                </TextSection>
                <TextSection id="overlays" title="Text on screen" hint="Labels, stats, jokes" defaultOpen={!!clip.edits?.textOverlays?.length}>
                  <TextOverlaysTool clip={clip} getPlayhead={playhead.get} updateEdits={updateEdits} />
                </TextSection>
                <TextSection id="lower-thirds" title="Name tags & places" hint="Who's talking, where you are">
                  <LowerThirdsTool clip={clip} getPlayhead={playhead.get} updateEdits={updateEdits} />
                </TextSection>
                <TextSection id="captions" title="Caption style" hint="Changes the captions on every clip">
                  <CaptionsPanel history={colorHistory} />
                </TextSection>
              </div>
            )}
            {tool === 'layout' && (
              <LayoutTool
                layout={layout}
                autoOn={autoLayoutOn}
                onAuto={() => void updateEdits({ layout: 'standard', regionCrops: undefined, layoutRange: undefined, pipConfig: undefined,
                  layoutManual: undefined, layoutSegments: clip.edits?.layoutSegments ?? [] })}
                hasCrops={!!clip.edits?.regionCrops?.length}
                onPick={(l) => {
                  // Crops belong to a specific layout; switching layouts must
                  // not inherit boxes shaped for different regions. Picking by hand turns Auto off for this clip.
                  const changed = l !== (clip.edits?.layout ?? 'standard') || autoLayoutOn;
                  void updateEdits(changed ? { layout: l, regionCrops: undefined, layoutRange: undefined, pipConfig: undefined,
                    layoutSegments: undefined, layoutCheckedFor: undefined, layoutManual: true } : { layout: l });
                  if (l && l !== 'standard' && l !== 'boxed') setEditingLayout(l as EditableLayout);
                }}
                onAdjust={() => { if (layout !== 'standard' && layout !== 'boxed') setEditingLayout(layout as EditableLayout); }}
              />
            )}
            {tool === 'layout' && autoLayoutOn && (
              <div className="mt-4">
                <AutoLayoutSegments clip={clip} onSeek={seekToSrcSec} onAdjust={setEditingSeg}
                  onChange={(segments) => void updateEdits({ layoutSegments: segments })} />
              </div>
            )}
            {tool === 'layout' && layout === 'standard' && (
              <FramingControl
                focus={clip.edits?.frameFocus ?? null}
                auto={clip.edits?.autoFocus ?? null}
                finding={findingFocus}
                onChange={(f) => void updateEdits({ frameFocus: f })}
                follow={clip.edits?.follow ?? null}
                onFollow={() => { player?.pause?.(); setFollowAt(playhead.get()); }}
                onStopFollow={() => void updateEdits({ follow: undefined })}
              />
            )}
            {followAt != null && videoOpfsId && (
              <FollowPicker clip={clip} videoOpfsId={videoOpfsId} at={followAt} onClose={() => setFollowAt(null)} updateEdits={updateEdits} />
            )}
            {tool === 'broll' && (
              <BrollPanel
                project={project}
                clip={clip}
                getPlayhead={playhead.get}
                openSlot={pendingSlot}
                onSlotOpened={() => setPendingSlot(null)}
                selectedId={selectedBrollId}
                replaceRequest={replaceReq?.kind === 'broll' && replaceReq.id ? { id: replaceReq.id, n: replaceReq.n } : null}
                onSelect={setSelectedBrollId}
                onSeek={seekToSrcSec}
                onChange={(brolls) => void updateEdits({ brolls })}
              />
            )}
            {tool === 'color' && <ColorPanel history={colorHistory} />}
            {tool === 'sounds' && <SfxPanel clip={clip} getPlayhead={playhead.get} onSeek={seekToSrcSec} updateEdits={updateEdits} selectedId={selectedSfxId} onSelect={setSelectedSfxId}
              replaceRequest={replaceReq && replaceReq.kind !== 'broll' ? replaceReq as { kind: 'sfx' | 'music' | 'music-open'; id?: string; n: number } : null}
              extra={<SoundDrop title="Voice-over"><VoiceOverTool clip={clip} getPlayhead={playhead.get} updateEdits={updateEdits} /></SoundDrop>} />}
            {tool === 'cleanup' && (
              <CleanupTool
                enabled={!!exportStyles.remove_silences}
                level={exportStyles.silence_level ?? 'natural'}
                phrases={exportStyles.remove_filler_phrases !== false}
                hasWords={!!words?.length}
                approximate={wordSource === 'subtitles'}
                autoSec={cutInfo.autoSec}
                manualCuts={clip.edits?.cutRanges?.length ?? 0}
                onChange={(patch) => setExportSettings(patch)}
                onResetManual={() => void updateEdits({ cutRanges: undefined })}
                onResetAll={() => { void updateClip(clip.clip_id, { edits: {} }); }}
              />
            )}
          </div>
        </div>
      </div>
      {screen.timelineFull && <div className="mt-3">{timelineEl}</div>}

      {thumbOpen && videoOpfsId && (
        <ThumbnailStudio open onClose={() => setThumbOpen(false)} videoId={videoOpfsId} clips={clips} focusClipId={clip.clip_id} playheadSec={thumbAt} />
      )}
      {editingSeg !== null && (() => {
        const sg = clip.edits?.layoutSegments?.[editingSeg];
        if (!sg) return null;
        return (
          <LayoutEditorModal
            open
            layout={sg.layout as EditableLayout}
            split={sg.layout === 'screen' ? screenSplitOf(sg, project.video_file.width && project.video_file.height ? project.video_file.width / project.video_file.height : 16 / 9) : undefined}
            freeAspect={sg.layout === 'screen'}
            videoUrl={videoUrl}
            previewSec={Math.max(sg.start, clip.start_time) + 0.2 - previewMedia.offsetSec}
            sourceAspect={project.video_file.width && project.video_file.height ? project.video_file.width / project.video_file.height : 16 / 9}
            outputAspect={formatAspect(exportStyles.format)}
            initialCrops={sg.crops as Rect01[] | undefined}
            onApply={(crops) => {
              const all = [...(clip.edits?.layoutSegments ?? [])];
              all[editingSeg] = { ...sg, crops, edited: true };
              void updateEdits({ layoutSegments: all });
              setEditingSeg(null);
            }}
            onClose={() => setEditingSeg(null)}
          />
        );
      })()}
      {editingLayout && (
        <LayoutEditorModal
          open
          layout={editingLayout}
          videoUrl={videoUrl}
          previewSec={clip.start_time - previewMedia.offsetSec}
          sourceAspect={project.video_file.width && project.video_file.height ? project.video_file.width / project.video_file.height : 16 / 9}
          outputAspect={formatAspect(exportStyles.format)}
          initialCrops={clip.edits?.regionCrops as Rect01[] | undefined}
          clipDuration={clip.duration}
          initialRange={clip.edits?.layoutRange ?? null}
          onApply={(crops, range) => {
            void updateEdits({
              regionCrops: crops,
              layoutRange: range,
              ...(editingLayout === 'pip' ? { pipConfig: undefined } : {}),
            });
            setEditingLayout(null);
          }}
          onClose={() => setEditingLayout(null)}
        />
      )}
    </div>
  );
}

// ─── Memoized preview (never re-renders on playhead ticks) ───────────

const EditPreview = memo(function EditPreview({
  clip, videoUrl, width, height, musicSrc, musicVolume, logoSrc, logo, brollUrls, box, sourceAspect, onPlayer, wordTimes, keeps, videoOffsetSec,
}: {
  videoOffsetSec?: number;
  keeps?: Array<{ start: number; end: number }> | null;
  wordTimes?: Array<Array<[number, number]> | null>;
  clip: ClipData;
  videoUrl: string;
  width: number;
  height: number;
  musicSrc: string | null;
  musicVolume?: number;
  logoSrc: string | null;
  logo?: { x: number; y: number; size: number; opacity: number } | null;
  brollUrls: Record<string, string>;
  box: { box_radius?: number; box_width?: number; box_height?: number; box_y?: number };
  sourceAspect?: number;
  onPlayer: (p: PlayerRef | null) => void;
}) {
  const edits = clip.edits;
  const previewClip = useMemo(
    () => (edits?.customTitle != null ? { ...clip, title: edits.customTitle } : clip),
    [clip, edits?.customTitle],
  );
  const brolls = useMemo(() => [...(edits?.brolls ?? [])]
    .sort((a, b) => (a.track ?? 0) - (b.track ?? 0)) // higher rows on top
    .map((b) => {
      const src = brollUrls[b.id];
      if (!src) return null;
      return {
        src,
        startFrame: Math.max(0, Math.round((b.startSec - clip.start_time) * PREVIEW_FPS)),
        durationInFrames: Math.max(1, Math.round((b.endSec - b.startSec) * PREVIEW_FPS)),
        kind: b.kind, transition: b.transition, transitionOut: b.transitionOut, mediaOffsetSec: b.mediaOffsetSec, placement: b.placement ?? null, crop: b.crop ?? null,
        grade: b.grade, fit: b.fit, hud: b.hud, seed: seedFrom(b.id.split('@')[0]),
        scene: b.scene, bigWord: b.bigWord, maskSrc: brollUrls[`${b.id}#mask`],
      };
    })
    .filter((x): x is NonNullable<typeof x> => !!x),
  [edits?.brolls, brollUrls, clip.start_time]);

  const layout = edits?.layout;
  const split = (layout === 'pip' && !edits?.pipConfig) || layout === 'gameplay' || layout === 'split-2v'
    || layout === 'split-2h' || layout === 'split-3' || layout === 'split-4' ? layout : undefined;
  const look = useClipLook(edits?.templateId);
  const bx = look ? look.export : box;

  return (
    <RemotionPreview
      playerRef={onPlayer}
      overrideLook={look}
      wordTimes={wordTimes}
      keeps={keeps}
      clip={previewClip}
      videoSegmentUrl={videoUrl}
      videoOffsetSec={videoOffsetSec}
      width={width}
      height={height}
      musicSrc={musicSrc ?? undefined}
      musicVolume={musicVolume}
      logoSrc={logoSrc ?? undefined}
      logoX={logo?.x}
      logoY={logo?.y}
      logoSize={logo?.size}
      logoOpacity={logo?.opacity}
      overridePip={layout === 'pip' && edits?.pipConfig ? edits.pipConfig : undefined}
      splitLayout={split}
      sourceAspect={sourceAspect}
      frameFocus={edits?.follow?.path?.length ? null : edits?.frameFocus ?? edits?.autoFocus ?? null}
      followPath={edits?.follow?.path ?? null}
      regionCrops={edits?.regionCrops}
      splitRange={edits?.layoutRange ?? null}
      titleFontName={edits?.titleFont}
      titleWordColors={edits?.titleColors}
      boxed={layout === 'boxed'}
      boxRadiusPx={bx.box_radius}
      boxWidthPct={bx.box_width}
      boxHeightPct={bx.box_height}
      boxYPct={bx.box_y}
      brolls={brolls}
      controls={false}
      autoPlay={false}
      loop
    />
  );
});

// ─── Clip selector strip ─────────────────────────────────────────────

function ClipSelector({
  clips, selectedId, videoOpfsId, onSelect,
}: {
  clips: ClipData[]; selectedId: string; videoOpfsId?: string; onSelect: (id: string) => void;
}) {
  const idx = clips.findIndex((c) => c.clip_id === selectedId);
  const prev = clips[idx - 1];
  const next = clips[idx + 1];
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 rounded-2xl glass p-1.5">
      <button disabled={!prev} onClick={() => prev && onSelect(prev.clip_id)} aria-label="Previous clip" className="shrink-0 rounded-lg p-2 text-text-muted hover:bg-white/8 hover:text-text disabled:opacity-30">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <Select ariaLabel="Clip to edit" className="min-w-0 flex-1" value={selectedId} onChange={onSelect}
        options={clips.map((c) => ({
          value: c.clip_id,
          text: c.edits?.customTitle || c.title || `Clip ${c.index}`,
          label: (
            <span className="flex min-w-0 items-center gap-2">
              <ClipThumbnail fileId={videoOpfsId} timeSec={c.start_time + Math.min(2, c.duration / 2)} className="aspect-video w-10 shrink-0 overflow-hidden rounded ring-1 ring-white/10" />
              <span className="min-w-0 truncate">{c.edits?.customTitle || c.title || `Clip ${c.index}`}</span>
            </span>
          ),
          hint: `#${c.index} · ${Math.round(c.duration)} s${c.score ? ` · score ${c.score}` : ''}${c.status === 'completed' ? ' · exported' : ''}`,
        }))} />
      <span className="shrink-0 px-1 text-xs tabular-nums text-text-dim">{idx + 1}/{clips.length}</span>
      <button disabled={!next} onClick={() => next && onSelect(next.clip_id)} aria-label="Next clip" className="shrink-0 rounded-lg p-2 text-text-muted hover:bg-white/8 hover:text-text disabled:opacity-30">
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

// ─── Tools ───────────────────────────────────────────────────────────

const FONT_OPTIONS = ['Inter', 'Montserrat', 'Poppins', 'Archivo Black', 'Bebas Neue', 'Anton', 'Arial', 'Georgia', 'Impact'];

/** A collapsible group in the Text tool; remembers whether you left it open. */
function TextSection({ id, title, hint, defaultOpen, children }: { id: string; title: string; hint?: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const key = `openclip_textsec_${id}`;
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(key); return v == null ? !!defaultOpen : v === '1'; } catch { return !!defaultOpen; } });
  const toggle = () => setOpen((o) => { try { localStorage.setItem(key, o ? '0' : '1'); } catch { /* optional */ } return !o; });
  return (
    <section className="border-b border-white/[.07] last:border-b-0">
      <button type="button" onClick={toggle} aria-expanded={open}
        className="flex min-h-12 w-full items-center justify-between gap-3 py-2.5 text-left">
        <span className="min-w-0">
          <span className="block text-sm font-medium text-text">{title}</span>
          {hint && <span className="block truncate text-[12px] text-text-dim">{hint}</span>}
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-dim transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && <div className="pb-4 [&>div:first-child]:mt-0 [&>div:first-child]:border-t-0 [&>div:first-child]:pt-0">{children}</div>}
    </section>
  );
}

function TitleTool({
  clip, updateEdits, onOpenTemplates,
}: { clip: ClipData; updateEdits: (p: Partial<ClipEdits>) => Promise<void>; onOpenTemplates?: () => void }) {
  const customFonts = useCustomFonts();
  const templateTitleOn = useStyleStore((st) => st.styles.title.enabled !== false);
  const hidden = clip.edits?.customTitle === '' || (!templateTitleOn && !clip.edits?.titleShow);
  const value = clip.edits?.customTitle ?? clip.title;
  const title = useDraft(hidden ? '' : value, (v) => void updateEdits({ customTitle: v === clip.title ? undefined : v, titleColors: autoTitleColors(v) }));
  const tStyle = useStyleStore((st) => st.styles.title);
  const titlePalette = [tStyle.font_color, tStyle.highlight_color ?? '#FFD23F', tStyle.accent_color ?? '#FF4D4D'];
  const wordColors = clip.edits?.titleColors ?? autoTitleColors(value);
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor="clip-title" className="text-xs font-medium text-text-muted">Title shown on the video</label>
          <CopyButton text={value} label="Copy title" />
        </div>
        <textarea
          id="clip-title"
          rows={2}
          key={clip.clip_id}
          value={title.value}
          disabled={hidden}
          onChange={(e) => title.onChange(e.target.value)}
          onBlur={title.onBlur}
          placeholder="Write a hook…"
          className="w-full resize-none rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-text focus:border-white/30 focus:outline-none disabled:opacity-40"
        />
        {!hidden && value.trim() && (
          <div className="mt-2">
            <p className="mb-1 text-[11px] text-text-dim">Tap a word to change its colour (text · highlight · accent)</p>
            <div className="flex flex-wrap gap-1">
              {value.trim().split(/\s+/).map((w, i) => (
                <button key={i} type="button" onClick={() => {
                  const next = [...wordColors]; next[i] = ((next[i] ?? 0) + 1) % 3;
                  void updateEdits({ titleColors: next });
                }} className="rounded-md bg-black/30 px-2 py-1 text-xs font-semibold ring-1 ring-white/10" style={{ color: titlePalette[wordColors[i] ?? 0] }}>{w}</button>
              ))}
            </div>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              // A template with titles off has no real title look (tiny, no background):
              // give it a readable one, changeable under "Title style".
              if (hidden && !templateTitleOn) {
                const st = useStyleStore.getState();
                const tt = st.styles.title;
                if (!tt.font_size || tt.font_size < 40) {
                  const box = TITLE_LOOKS.find((l) => l.id === 'black-box') ?? TITLE_LOOKS[0];
                  st.setTitleStyle({ ...box.style, enabled: tt.enabled, position_y: tt.position_y ?? 20, max_width: tt.max_width ?? box.style.max_width });
                }
              }
              void updateEdits(hidden
                ? { customTitle: clip.edits?.customTitle === '' ? undefined : clip.edits?.customTitle, titleShow: templateTitleOn ? undefined : true }
                : { customTitle: '', titleShow: undefined });
            }}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[13px] text-text-muted hover:bg-white/8 hover:text-text"
          >
            {hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {hidden ? 'Show title' : 'Hide title'}
          </button>
          {clip.edits?.customTitle != null && !hidden && (
            <button type="button" onClick={() => void updateEdits({ customTitle: undefined })} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[13px] text-text-muted hover:bg-white/8 hover:text-text">
              <RotateCcw className="h-3.5 w-3.5" /> Original
            </button>
          )}
        </div>
      </div>
      {!hidden && (() => {
        const r = titleRangeOf(clip, tStyle.show_seconds);
        return (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/20 px-3 py-2 ring-1 ring-white/[0.07]" data-testid="title-timing">
            <p className="text-[11px] text-text-muted">
              On screen {(r.start - clip.start_time).toFixed(1)}s – {(r.end - clip.start_time).toFixed(1)}s
              <span className="text-text-dim"> · drag the title bar's ends on the timeline</span>
            </p>
            {clip.edits?.titleRange && (
              <button type="button" onClick={() => void updateEdits({ titleRange: undefined })} className="text-[11px] text-text-muted underline-offset-2 hover:text-text hover:underline">
                Use the template's timing
              </button>
            )}
          </div>
        );
      })()}
      <div>
        <label htmlFor="clip-title-font" className="mb-1.5 block text-xs font-medium text-text-muted">Title font</label>
        <Select id="clip-title-font" ariaLabel="Title font" className="w-full" value={clip.edits?.titleFont ?? ''}
          onChange={(v) => void updateEdits({ titleFont: v || undefined })}
          options={[{ value: '', label: 'Template default' },
            ...customFonts.map((f) => ({ value: f.family, label: f.family, group: 'Your fonts', style: { fontFamily: `'${f.family}'` } })),
            ...FONT_OPTIONS.map((f) => ({ value: f, label: f, group: 'Built-in fonts', style: { fontFamily: `'${f}', sans-serif` } }))]} />
      </div>
      <PostCaption key={clip.clip_id} clip={clip} />
      {(clip.reason || clip.scores) && (
        <div className="rounded-xl border border-white/8 bg-white/[.03] p-3">
          <p className="text-xs font-semibold text-text-dim">Why AI picked this{clip.score ? <span className="ml-1.5 tabular text-text">{clip.score}/100</span> : null}</p>
          {clip.reason && <p className="mt-1 text-xs leading-5 text-text-muted">{clip.reason}</p>}
          {clip.scores && <ScoreBars scores={clip.scores} />}
        </div>
      )}
      {onOpenTemplates && (
        <button type="button" onClick={onOpenTemplates} className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs text-text-muted hover:bg-white/8 hover:text-text">
          <Pencil className="h-3.5 w-3.5" /> Change caption & title style
        </button>
      )}
    </div>
  );
}

const LAYOUTS: Array<{ id: NonNullable<ClipEdits['layout']>; label: string; hint: string; preview: React.ReactNode }> = [
  { id: 'standard', label: 'Fill', hint: 'Speaker fills the frame', preview: <div className="h-full w-full rounded bg-white/25" /> },
  { id: 'boxed', label: 'Boxed', hint: 'Framed video on black', preview: <div className="flex h-full items-center"><div className="h-[45%] w-full rounded bg-white/25" /></div> },
  { id: 'split-2h', label: '2 speakers', hint: 'Stacked top / bottom', preview: <div className="flex h-full flex-col gap-0.5"><div className="flex-1 rounded-sm bg-white/30" /><div className="flex-1 rounded-sm bg-white/15" /></div> },
  { id: 'split-3', label: '3 speakers', hint: 'Stacked in thirds', preview: <div className="flex h-full flex-col gap-0.5"><div className="flex-1 rounded-sm bg-white/30" /><div className="flex-1 rounded-sm bg-white/20" /><div className="flex-1 rounded-sm bg-white/15" /></div> },
  { id: 'split-4', label: '4 speakers', hint: 'A 2×2 grid', preview: <div className="grid h-full grid-cols-2 gap-0.5"><div className="rounded-sm bg-white/30" /><div className="rounded-sm bg-white/20" /><div className="rounded-sm bg-white/20" /><div className="rounded-sm bg-white/15" /></div> },
  { id: 'pip', label: 'Screen + face', hint: 'Content on top, speaker below', preview: <div className="flex h-full flex-col gap-0.5"><div className="h-[60%] rounded-sm bg-white/30" /><div className="flex-1 rounded-sm bg-white/15" /></div> },
  { id: 'gameplay', label: 'Gameplay', hint: 'Facecam top, game below', preview: <div className="flex h-full flex-col gap-0.5"><div className="h-[36%] rounded-sm bg-white/35" /><div className="flex-1 rounded-sm bg-white/15" /></div> },
];

function LayoutTool({
  layout, hasCrops, onPick, onAdjust, autoOn, onAuto,
}: { layout: NonNullable<ClipEdits['layout']>; hasCrops: boolean; onPick: (l: ClipEdits['layout']) => void; onAdjust: () => void; autoOn: boolean; onAuto: () => void }) {
  const adjustable = !autoOn && layout !== 'standard' && layout !== 'boxed';
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-3">
        <button type="button" onClick={onAuto} aria-pressed={autoOn} title="Finds the layout of each part of the clip by itself"
          className={cn('rounded-xl border p-1.5 text-center', autoOn ? 'border-accent bg-accent/10' : 'border-white/8 bg-white/[.03] hover:bg-white/8')}>
          <div className="mx-auto mb-1 flex aspect-[9/16] w-full max-w-[44px] items-center justify-center gap-0.5 rounded-md bg-black/40 p-1">
            <LayoutGlyph id="fill" className={cn('w-3.5 bg-transparent p-0', autoOn ? 'text-accent' : 'text-white/40')} />
            <LayoutGlyph id="screen" className={cn('w-3.5 bg-transparent p-0', autoOn ? 'text-accent' : 'text-white/40')} />
          </div>
          <span className="block text-xs font-medium leading-tight text-text">Auto</span>
        </button>
        {LAYOUTS.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => onPick(l.id)}
            title={l.hint}
            aria-pressed={!autoOn && layout === l.id}
            className={cn('rounded-xl border p-1.5 text-center', !autoOn && layout === l.id ? 'border-white/40 bg-white/12' : 'border-white/8 bg-white/[.03] hover:bg-white/8')}
          >
            <div className="mx-auto mb-1 aspect-[9/16] w-full max-w-[44px] rounded-md bg-black/40 p-1">{l.preview}</div>
            <span className="block text-xs font-medium leading-tight text-text">{l.label}</span>
          </button>
        ))}
      </div>
      {adjustable && (
        <button type="button" onClick={onAdjust} className="flex w-full items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black hover:bg-accent-hover">
          <Pencil className="h-3.5 w-3.5" /> {hasCrops ? 'Adjust framing' : 'Set framing'}
        </button>
      )}
      {adjustable && <p className="text-[13px] leading-5 text-text-dim">
        Drag a box over each speaker or screen area. You can limit the layout to part of the clip.
      </p>}
    </div>
  );
}

/** Full frame: follow the speaker automatically, or set the framing by hand. */
function FramingControl({ focus, auto, finding, onChange, follow, onFollow, onStopFollow }: {
  focus: { x: number; y: number } | null; auto: { x: number; y: number } | null; finding: boolean;
  onChange: (f: { x: number; y: number } | null) => void;
  /** Something picked to follow (how much of the clip it was found in). */
  follow?: { found: number } | null; onFollow: () => void; onStopFollow: () => void;
}) {
  const cur = focus ?? auto ?? { x: 0.5, y: 0.5 };
  const following = !!follow;
  if (following) focus = null;
  return (
    <div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-white/[.03] p-3.5">
      <div>
        <p className="text-sm font-medium text-text">Framing</p>
        <p className="mt-0.5 text-[13px] leading-4 text-text-muted">Which part of the video stays in the frame.</p>
      </div>
      <ModelNeeded model={FACE_MODEL} />
      <div role="radiogroup" aria-label="Framing" className="grid grid-cols-2 gap-1.5">
        <button type="button" role="radio" aria-checked={!focus && !following} onClick={() => { if (following) onStopFollow(); onChange(null); }}
          className={cn('rounded-lg px-2.5 py-2 text-left text-xs ring-1', !focus && !following ? 'bg-accent/10 text-text ring-accent/70' : 'text-text-muted ring-white/10 hover:text-text')}>
          <span className="block font-semibold">Follow the speaker</span>
          <span className="block text-text-dim">{finding ? 'Finding the face…' : auto ? 'Face found' : 'Needs face detection (below)'}</span>
        </button>
        <button type="button" role="radio" aria-checked={!!focus} onClick={() => { if (following) onStopFollow(); onChange(focus ?? cur); }}
          className={cn('rounded-lg px-2.5 py-2 text-left text-xs ring-1', focus ? 'bg-accent/10 text-text ring-accent/70' : 'text-text-muted ring-white/10 hover:text-text')}>
          <span className="block font-semibold">Set by hand</span>
          <span className="block text-text-dim">Same framing all clip</span>
        </button>
        <button type="button" role="radio" aria-checked={following} onClick={onFollow}
          className={cn('col-span-2 rounded-lg px-2.5 py-2 text-left text-xs ring-1', following ? 'bg-accent/10 text-text ring-accent/70' : 'text-text-muted ring-white/10 hover:text-text')}>
          <span className="block font-semibold">Follow something</span>
          <span className="block text-text-dim">{following
            ? `Following what you picked${follow!.found < 0.6 ? ` · lost it for part of the clip (found ${Math.round(follow!.found * 100)}%)` : ''}. Tap to pick again.`
            : 'Draw a box around anything: a person, a car, your character in a game.'}</span>
        </button>
      </div>
      {focus && <>
        <label className="block text-xs text-text-muted">Left ↔ right
          <input type="range" min={0} max={1} step={0.005} value={focus.x} onChange={(e) => onChange({ ...focus, x: Number(e.target.value) })} aria-label="Framing left to right" className="mt-1 w-full accent-[var(--color-accent)]" />
        </label>
        <label className="block text-xs text-text-muted">Up ↔ down
          <input type="range" min={0} max={1} step={0.005} value={focus.y} onChange={(e) => onChange({ ...focus, y: Number(e.target.value) })} aria-label="Framing up and down" className="mt-1 w-full accent-[var(--color-accent)]" />
        </label>
        {auto && <button type="button" onClick={() => onChange(auto)} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Start from the speaker’s face</button>}
      </>}
    </div>
  );
}

function CleanupTool({
  enabled, level, phrases, hasWords, approximate, autoSec, manualCuts, onChange, onResetManual, onResetAll,
}: {
  enabled: boolean; level: 'natural' | 'tight' | 'gapless'; phrases: boolean; hasWords: boolean; approximate: boolean;
  autoSec: number; manualCuts: number;
  onChange: (p: { remove_silences?: boolean; silence_level?: 'natural' | 'tight' | 'gapless'; remove_filler_phrases?: boolean }) => void;
  onResetManual: () => void; onResetAll: () => void;
}) {
  return (
    <div className="space-y-4">
      <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3.5">
        <span>
          <span className="block text-sm font-medium text-text">Remove silences & filler words</span>
          <span className="mt-1 block text-[13px] leading-4 text-text-muted">Cuts dead air, “um / uh”, and stutters. Applies to every clip.</span>
        </span>
        <input type="checkbox" className="switch mt-0.5 shrink-0" checked={enabled} disabled={!hasWords} onChange={(e) => onChange({ remove_silences: e.target.checked })} />
      </label>
      {!hasWords && <p className="text-[13px] text-warning">Add a transcript first — cleanup needs to know where the words are.</p>}
      {enabled && hasWords && (
        <>
          <div>
            <p className="mb-1.5 text-xs font-medium text-text-muted">Pacing</p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/25 p-1">
              {(['natural', 'tight', 'gapless'] as const).map((l) => (
                <button key={l} type="button" aria-pressed={level === l} onClick={() => onChange({ silence_level: l })} className={cn('rounded-md py-2 text-xs', level === l ? 'bg-white/15 text-text' : 'text-text-muted hover:bg-white/5')}>
                  {l === 'natural' ? 'Natural' : l === 'tight' ? 'Fast' : 'No gaps'}
                </button>
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-text-muted">
            Also cut “you know” / “I mean”
            <input type="checkbox" className="switch" checked={phrases} onChange={(e) => onChange({ remove_filler_phrases: e.target.checked })} />
          </label>
          <div className="rounded-xl border border-success/25 bg-success/[.07] p-3 text-xs text-text">
            This clip gets <b>{autoSec.toFixed(1)}s</b> shorter. Press play to hear the result — the preview skips the cuts.
            {approximate && <span className="mt-1 block text-[13px] text-text-muted">Using subtitle timing, so only pauses between lines are cut. Generate an AI transcript to also remove “um/uh” and stutters.</span>}
          </div>
        </>
      )}
      <div className="border-t border-white/8 pt-4">
        <p className="mb-2 text-xs font-medium text-text-muted">Manual cuts</p>
        <p className="mb-2 text-[13px] leading-4 text-text-dim">In the Transcript tab, switch to “Cut” and tap words to remove them.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!manualCuts} onClick={onResetManual} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[13px] text-text-muted hover:bg-white/8 hover:text-text disabled:opacity-40">
            Restore {manualCuts || ''} cut {manualCuts === 1 ? 'range' : 'ranges'}
          </button>
          <button type="button" onClick={onResetAll} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[13px] text-text-muted hover:bg-error/10 hover:text-error">
            Reset all edits for this clip
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Shared bits ─────────────────────────────────────────────────────

function EmptyEdit({
  icon: Icon, title, body, cta,
}: { icon: React.ElementType; title: string; body: string; cta?: { label: string; onClick: () => void } }) {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <div className="max-w-md rounded-2xl glass p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl glass">
          <Icon className="h-6 w-6 text-text/85" strokeWidth={1.5} />
        </div>
        <h3 className="mb-1 text-lg font-semibold text-text">{title}</h3>
        <p className="mb-5 text-sm text-text-muted">{body}</p>
        {cta && (
          <button onClick={cta.onClick} className="rounded-xl bg-white px-5 py-2.5 text-sm font-medium text-black shadow-soft hover:bg-accent-hover">
            {cta.label}
          </button>
        )}
      </div>
    </div>
  );
}

/** Blob URL for an OPFS file, revoked on change/unmount. */
function useOpfsUrl(opfsId: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    setUrl(null);
    if (!opfsId) return;
    (async () => {
      try {
        const { opfsGetBlobUrl } = await import('@/services/opfs');
        created = await opfsGetBlobUrl(opfsId);
        if (cancelled) URL.revokeObjectURL(created);
        else setUrl(created);
      } catch { /* missing file → no URL */ }
    })();
    return () => { cancelled = true; if (created) URL.revokeObjectURL(created); };
  }, [opfsId]);
  return url;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  return `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
}

const SCORE_LABELS = [
  ['hook', 'Hook', 'Do the first seconds grab attention'],
  ['flow', 'Flow', 'Makes sense on its own and keeps moving'],
  ['value', 'Value', 'Useful, funny or moving'],
  ['trend', 'Trend', 'A topic people share right now'],
] as const;

/** Viral score breakdown from the AI (hook, flow, value, trend). */
export function ScoreBars({ scores }: { scores: NonNullable<ClipData['scores']> }) {
  return (
    <dl className="mt-3 grid gap-2">
      {SCORE_LABELS.map(([key, label, hint]) => {
        const v = scores[key];
        if (v == null) return null;
        return (
          <div key={key} className="grid grid-cols-[52px_1fr_28px] items-center gap-2" title={hint}>
            <dt className="text-xs text-text-muted">{label}</dt>
            <dd className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]" aria-label={`${label} ${v} out of 100`}>
              <span className={cn('block h-full rounded-full', v >= 75 ? 'bg-success' : v >= 50 ? 'bg-accent' : 'bg-text-dim')} style={{ width: `${v}%` }} />
            </dd>
            <span className="text-right text-xs tabular text-text-muted">{v}</span>
          </div>
        );
      })}
    </dl>
  );
}

/** Description + hashtags to post with the clip (AI-written, editable). */
/** A small copy-to-clipboard icon that confirms with a tick. */
function CopyButton({ text, label, all }: { text: string; label: string; all?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" title={label} aria-label={label} disabled={!text.trim()}
      onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); }).catch(() => {}); }}
      className="flex items-center gap-1 rounded-md p-1.5 text-text-muted hover:bg-white/8 hover:text-text disabled:opacity-30">
      {done ? <Check className="h-3.5 w-3.5 text-success" /> : all ? <CopyPlus className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  );
}

function PostCaption({ clip }: { clip: ClipData }) {
  const updateClip = useClipStore((s) => s.updateClip);
  const tags = (clip.hashtags ?? []).join(' ');
  const desc = useDraft(clip.description ?? '', (v) => void updateClip(clip.clip_id, { description: v }));
  const full = [clip.edits?.customTitle ?? clip.title, clip.description, clip.comment_questions?.[0], tags].filter(Boolean).join(String.fromCharCode(10, 10));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label htmlFor="clip-description" className="text-xs font-semibold text-text-dim">Post caption</label>
        <span className="flex items-center gap-1">
          <CopyButton text={clip.description ?? ''} label="Copy post caption" />
          <CopyButton text={full} label="Copy everything (title, caption, question, hashtags)" all />
        </span>
      </div>
      <textarea
        id="clip-description"
        rows={3}
        value={desc.value}
        onChange={(e) => desc.onChange(e.target.value)}
        onBlur={desc.onBlur}
        placeholder="What to write under the post. The AI prompt fills this in."
        className="w-full resize-y rounded-lg border border-white/10 bg-white/5 px-2.5 py-2 text-sm text-text placeholder:text-text-dim focus:outline-none focus:border-accent"
      />
      <div className="flex items-center gap-1">
      <input
        key={clip.clip_id}
        aria-label="Hashtags"
        defaultValue={tags}
        onBlur={(e) => void updateClip(clip.clip_id, { hashtags: e.target.value.split(/[\s,]+/).filter(Boolean).map((t) => (t.startsWith('#') ? t : `#${t}`)) })}
        placeholder="#hashtags"
        className="h-9 w-full rounded-lg border border-white/10 bg-white/5 px-2.5 text-sm text-text placeholder:text-text-dim focus:outline-none focus:border-accent"
      />
      <CopyButton text={tags} label="Copy hashtags" />
      </div>
      <CommentQuestions clip={clip} />
    </div>
  );
}

/**
 * Questions that get people commenting: put one at the end of the caption or
 * pin it as the first comment. Written by the clip-finding prompt; a free AI
 * model can write them for clips that don't have any.
 */
function CommentQuestions({ clip }: { clip: ClipData }) {
  const updateClip = useClipStore((s) => s.updateClip);
  const hasAI = useSettingsStore((s) => !!s.openrouterKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const qs = clip.comment_questions ?? [];
  const write = async () => {
    setBusy(true); setError(null);
    try {
      const { chat } = await import('@/services/openRouter');
      const { parseQuestions } = await import('@viral-clipper/shared/utils');
      const said = clip.entries.map((e) => e.text).join(' ').slice(0, 4000);
      const r = await chat([{ role: 'user', content: `Write 3 short questions to put under this short video so viewers comment. Specific to what is said, easy to answer (take a side, share their own experience, guess what happens next). Never generic ("What do you think?"). Reply with ONLY a JSON array of 3 strings.\n\nTitle: ${clip.edits?.customTitle ?? clip.title}\nWhat is said: ${said}` }], { temperature: 0.8 });
      const m = r.text.match(/\[[\s\S]*\]/);
      const list = parseQuestions(m ? JSON.parse(m[0]) : r.text);
      if (!list.length) throw new Error('No questions came back. Try again.');
      await updateClip(clip.clip_id, { comment_questions: list });
    } catch (e) { setError((e as Error).message || 'That didn’t work. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-text-dim">Comment starters</p>
        {hasAI && <button type="button" onClick={() => void write()} disabled={busy} className="text-xs text-text-muted hover:text-text disabled:opacity-50">{busy ? 'Writing…' : qs.length ? 'New ones' : 'Write with AI'}</button>}
      </div>
      {!qs.length ? (
        <p className="text-xs leading-5 text-text-dim">{hasAI ? 'Questions that get people commenting. Pin one as the first comment.' : <>Questions that get people commenting. <button type="button" onClick={() => useSettingsStore.getState().openSettings('ai')} className="text-text-muted underline underline-offset-2 hover:text-text">Add a free AI key</button> to write them.</>}</p>
      ) : (
        <ul className="space-y-1">
          {qs.map((q, i) => (
            <li key={i} className="flex items-start gap-2 rounded-lg bg-white/[.04] px-2.5 py-1.5 ring-1 ring-white/[.07]">
              <input defaultValue={q} key={`${clip.clip_id}-${i}-${q}`} aria-label={`Comment question ${i + 1}`}
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== q) void updateClip(clip.clip_id, { comment_questions: qs.map((x, j) => (j === i ? v : x)).filter(Boolean) }); }}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none" />
              <button type="button" onClick={() => { void navigator.clipboard.writeText(q).then(() => { setCopied(i); setTimeout(() => setCopied(null), 1200); }).catch(() => {}); }}
                className="shrink-0 text-xs text-text-muted hover:text-text">{copied === i ? 'Copied' : 'Copy'}</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-xs text-error">{error}</p>}
    </div>
  );
}

/** Free text on screen for a stretch of the clip (stored in source time). */
function TextOverlaysTool({ clip, getPlayhead, updateEdits }: {
  clip: ClipData; getPlayhead: () => number; updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>;
}) {
  const items = clip.edits?.textOverlays ?? [];
  const save = (next: typeof items) => void updateEdits({ textOverlays: next.length ? next : undefined });
  const rel = (t: number) => Math.max(0, t - clip.start_time);
  const add = () => {
    const start = Math.min(Math.max(getPlayhead(), clip.start_time), clip.end_time - 0.5);
    save([...items, { id: Math.random().toString(36).slice(2, 9), text: 'Your text', start, end: Math.min(start + 3, clip.end_time), y: 34, look: 'bold' }]);
  };
  return (
    <div className="mt-5 space-y-3 border-t border-white/8 pt-5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-text-dim">Text on screen</p>
        <button type="button" onClick={add} className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-black hover:brightness-105"><Plus className="h-3.5 w-3.5" /> Add text</button>
      </div>
      {!items.length && <p className="text-xs text-text-dim">Add a line of text that shows for a few seconds, like a label, a stat or a joke.</p>}
      {items.map((o) => {
        const patch = (p: Partial<typeof o>) => save(items.map((x) => (x.id === o.id ? { ...x, ...p } : x)));
        return (
          <div key={o.id} className="space-y-2 rounded-lg bg-white/[0.035] p-2.5">
            <input aria-label="Overlay text" value={o.text} onChange={(e) => patch({ text: e.target.value })}
              className="h-9 w-full rounded-lg border border-white/10 bg-white/5 px-2.5 text-sm text-text focus:border-accent focus:outline-none" />
            <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-1.5 text-xs text-text-muted">
              <label className="flex items-center gap-1">From
                <input aria-label="Overlay start (seconds into clip)" type="number" step={0.1} min={0} value={rel(o.start).toFixed(1)}
                  onChange={(e) => { const v = clip.start_time + Number(e.target.value); if (Number.isFinite(v)) patch({ start: Math.min(v, o.end - 0.2) }); }}
                  className="w-full min-w-0 rounded border border-white/10 bg-white/5 px-1.5 py-1 text-text" /></label>
              <label className="flex items-center gap-1">to
                <input aria-label="Overlay end (seconds into clip)" type="number" step={0.1} min={0} value={rel(o.end).toFixed(1)}
                  onChange={(e) => { const v = clip.start_time + Number(e.target.value); if (Number.isFinite(v)) patch({ end: Math.max(v, o.start + 0.2) }); }}
                  className="w-full min-w-0 rounded border border-white/10 bg-white/5 px-1.5 py-1 text-text" /></label>
              <Select ariaLabel="Overlay position" size="sm" value={o.y <= 40 ? 'top' : o.y >= 66 ? 'bottom' : 'middle'}
                onChange={(v) => patch({ y: v === 'top' ? 34 : v === 'bottom' ? 74 : 50 })}
                options={[{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }]} />
              <button type="button" aria-label="Remove text" onClick={() => save(items.filter((x) => x.id !== o.id))} className="px-1.5 text-text-dim hover:text-error">×</button>
            </div>
            <div className="flex gap-1" role="group" aria-label="Text style">
              {(['bold', 'pill', 'subtle'] as const).map((look) => (
                <button key={look} type="button" aria-pressed={o.look === look} onClick={() => patch({ look })}
                  className={cn('rounded-md px-2 py-1 text-xs', o.look === look ? 'bg-accent-soft text-text' : 'text-text-muted hover:text-text')}>
                  {look === 'bold' ? 'Bold' : look === 'pill' ? 'Highlight' : 'Subtle'}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** This clip's template: the project's, or one of its own. */
function EditTemplateButton({ clipId, clipName, templateId }: { clipId: string; clipName?: string; templateId?: string }) {
  const [open, setOpen] = useState(false);
  const own = useClipTemplateName(templateId);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Use a different template for this clip"
        className={cn('flex h-10 max-w-[170px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium',
          own ? 'border-accent/40 bg-accent/15 text-text hover:bg-accent/25' : 'border-white/10 bg-white/[.04] text-text-muted hover:bg-white/[.08] hover:text-text')}>
        <LayoutTemplate className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{own ?? 'Template'}</span>
      </button>
      <TemplateGalleryModal open={open} onClose={() => setOpen(false)} clipId={clipId} clipName={clipName} />
    </>
  );
}
