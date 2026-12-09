import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { musicLabel, useResolvedMusic } from '@/lib/music';
import {
  ArrowLeft, Undo2, Redo2, ImageDown, Save, Download, ChevronDown, Settings,
  Play, Pause, SkipBack, SkipForward, Eye, EyeOff, Upload, HardDrive,
  Captions, FolderOpen, Palette, Film, Shuffle, Type,
  SunMedium, Volume2, ChevronLeft, ChevronRight, X, Check, Loader2,
  CheckCircle2, FileCode2, LayoutGrid, PanelBottomClose, PanelBottomOpen,
  Pencil, RotateCcw, Copy, CopyPlus, SlidersHorizontal,
  Crosshair, Scissors,
  Gauge,
} from 'lucide-react';
import { SpeedPanel } from '@/components/edit/SpeedPanel';
import { speedFn } from '@/lib/clipSpeed';
import { useUIStore } from '@/stores/uiStore';
import { LibraryManager } from '@/components/broll/BrollLibrary';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore, flushPendingClipWrites } from '@/stores/clipStore';
import { useStyleStore } from '@/stores/styleStore';
import { useProcessingStore } from '@/stores/processingStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { RemotionPreview, type PlayerRef } from '@/components/player/RemotionPreview';
import { PlatformOverlay } from '@/components/player/PlatformOverlay';
import { SafeAreaPicker, safePlatformOf } from '@/components/player/SafeAreaPicker';
import { PreviewQualityToggle } from '@/components/player/PreviewQualityToggle';
import { TextHandles } from '@/components/studio/TextHandles';
import { BrollBoxHandle } from '@/components/edit/BrollBoxHandle';
import { TranscriptEditor } from '@/components/edit/TranscriptEditor';
import { addCuts, removeCuts } from '@/lib/transcriptEdit';
import { ClipTimeline } from '@/components/edit/ClipTimeline';
import { ClipCheckup } from '@/components/edit/ClipCheckup';
import { BrollPanel } from '@/components/edit/BrollPanel';
import { SfxPanel, SfxPreviewPlayer, SoundDrop } from '@/components/edit/SfxPanel';
import { VoiceOverTool } from '@/components/edit/VoiceOverTool';
import { PunchInsCard } from '@/components/edit/PunchInsCard';
import { liveSfx } from '@/lib/smartSfx';
import { TextsTool } from '@/components/edit/TextsTool';
import { useImageRatio } from '@/lib/useImageRatio';
import { LowerThirdsTool } from '@/components/edit/LowerThirdsTool';
import { AutoLayoutSegments, LayoutGlyph } from '@/components/edit/AutoLayoutPanel';
import { AutoEditsPanel, ExportHistory, LayoutLookPanel } from '@/components/brandkit/KitPanels';
import { BrollLookSettings } from '@/components/studio/LayoutPanel';
import { FollowPicker } from '@/components/edit/FollowPicker';
import { LayoutEditorModal, type EditableLayout, type Rect01 } from '@/components/edit/LayoutEditorModal';
import { CaptionsPanel } from '@/components/studio/CaptionsPanel';
import { TitlePanel } from '@/components/studio/TitlePanel';
import { ColorPanel } from '@/components/studio/ColorPanel';
import { LogoPanel } from '@/components/logo/LogoPanel';
import { BrandTextPanel } from '@/components/styles/BrandTextPanel';
import { BrandKitPanel } from '@/components/styles/BrandKitPanel';
import { TranslatePanel } from '@/components/processing/TranslatePanel';
import { ThumbnailStudio } from '@/components/thumbnails/ThumbnailStudio';
import { TemplateGalleryModal, useClipTemplateName } from '@/components/templates/TemplateGallery';
import { DriveBrowser } from '@/components/drive/DriveBrowser';
import { ModelNeeded, useModelStatus } from '@/components/models/ModelControls';
import { Select } from '@/components/ui/Select';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { useStudioHistory } from '@/components/studio/useStudioHistory';
import { usePreviewMedia, usePreviewSource } from '@/lib/usePreviewSource';
import { useAutoFocus } from '@/lib/useAutoFocus';
import { useClipPeaks } from '@/lib/useClipPeaks';
import { useClipLook } from '@/lib/useClipLook';
import { useCustomFonts } from '@/lib/useCustomFonts';
import { useDraft } from '@/lib/useDraft';
import { autoTitleColors } from '@/lib/titleColors';
import { autoLayoutChoices, needsLayoutCheck } from '@/lib/autoLayouts';
import { runLayoutCheck, stopLayoutCheck } from '@/stores/layoutCheckStore';
import { createPlayhead, LivePlayhead } from '@/lib/playhead';
import { computeOutputDims } from '@/lib/outputDims';
import { withLanes } from '@/lib/laneToggles';
import { musicRangeOf, titleRangeOf } from '@/lib/musicPlan';
import { setLibraryAdder } from '@/lib/libraryAdd';
import { onNav, takeNav } from '@/lib/navigate';
import { savedTemplates } from '@/lib/applyTemplate';
import { TITLE_LOOKS } from '@/data/titleLooks';
import { FACE_MODEL } from '@/services/modelManager';
import { loadLibrary, onLibraryChange, type LibraryItem } from '@/services/brollLibrary';
import { downloadBlob } from '@/services/renderService';
import type { WhisperWord } from '@/services/whisperService';
import type { WordSource } from '@/services/wordTimeline';
import { dropCutWords, dropHiddenCaptionWords, wordTimesForEntries } from '@viral-clipper/shared/rendering/wordTimes';
import { screenSplitOf } from '@viral-clipper/shared/rendering/geometry';
import { seedFrom } from '@viral-clipper/shared/rendering/brollFx';
import { timeToSeconds } from '@viral-clipper/shared/utils';
import { FORMAT_PRESETS, formatAspect, type ClipBroll, type ClipData, type ClipEdits, type ExportSettings, type Template } from '@/types';
import { cn } from '@/lib/cn';
import { shortName } from '@/lib/shortName';

/** A side column's width (wide screens), kept between visits. */
function usePanelWidth(key: string, initial: number, min: number, max: number) {
  const clamp = (w: number) => Math.round(Math.max(min, Math.min(max, w)));
  const [width, setWidth] = useState(() => {
    try { const v = Number(localStorage.getItem(key)); return v ? clamp(v) : initial; } catch { return initial; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, String(width)); } catch { /* storage blocked */ }
  }, [key, width]);
  return { width, setWidth: (w: number) => setWidth(clamp(w)), min, max };
}

/** Drag handle on a column's edge. side = the edge it sits on. Arrow keys move it too. */
function ResizeHandle({ label, side, panel }: { label: string; side: 'left' | 'right'; panel: ReturnType<typeof usePanelWidth> }) {
  const dir = side === 'right' ? 1 : -1;
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = panel.width;
    const move = (ev: PointerEvent) => panel.setWidth(w0 + (ev.clientX - x0) * dir);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={panel.min}
      aria-valuemax={panel.max}
      aria-valuenow={panel.width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 16;
        if (e.key === 'ArrowLeft') { e.preventDefault(); panel.setWidth(panel.width - step * dir); }
        if (e.key === 'ArrowRight') { e.preventDefault(); panel.setWidth(panel.width + step * dir); }
      }}
      className={cn('group absolute top-0 z-20 hidden h-full w-2 cursor-col-resize touch-none focus-visible:outline-none lg:block', side === 'right' ? '-right-1' : '-left-1')}
    >
      <div className="mx-auto h-full w-0.5 bg-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
    </div>
  );
}

/** A collapsible part of a tool panel; open or closed is remembered. */
function ToolSection({ id, title, hint, defaultOpen, children }: { id: string; title: string; hint?: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const key = `openclip_textsec_${id}`;
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(key); return v == null ? !!defaultOpen : v === '1'; } catch { return !!defaultOpen; } });
  const toggle = () => setOpen((o) => { try { localStorage.setItem(key, o ? '0' : '1'); } catch { /* optional */ } return !o; });
  return (
    <section className="border-b border-white/[.07] last:border-b-0">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-12 w-full items-center justify-between gap-3 py-2.5 text-left">
        <span className="min-w-0">
          <span className="block text-sm font-medium text-text">{title}</span>
          {hint && <span className="block truncate text-[12px] text-text-dim">{hint}</span>}
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-dim transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && <div className="pb-4">{children}</div>}
    </section>
  );
}
const normTranscriptWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

const PREVIEW_FPS = 30;
const PLAYHEAD_UPDATE_MS = 80;

type RailToolId =
  | 'ai'
  | 'captions'
  | 'library'
  | 'brand'
  | 'broll'
  | 'transitions'
  | 'speed'
  | 'text'
  | 'graphics'
  | 'audio';

const RIGHT_RAIL: Array<{ id: RailToolId; label: string; icon: React.ElementType }> = [
  { id: 'ai', label: 'AI enhance', icon: SlidersHorizontal },
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'library', label: 'My library', icon: FolderOpen },
  { id: 'brand', label: 'Brand kit', icon: Palette },
  { id: 'broll', label: 'B-roll', icon: Film },
  { id: 'transitions', label: 'Transitions', icon: Shuffle },
  { id: 'speed', label: 'Speed', icon: Gauge },
  { id: 'text', label: 'Text', icon: Type },
  { id: 'graphics', label: 'Graphics', icon: SunMedium },
  { id: 'audio', label: 'Audio', icon: Volume2 },
];

const NAV_TOOL_MAP: Record<string, RailToolId> = {
  transcript: 'ai',
  cleanup: 'ai',
  broll: 'broll',
  sounds: 'audio',
  text: 'text',
  layout: 'graphics',
  color: 'graphics',
  captions: 'captions',
  hook: 'text',
  brand: 'brand',
  library: 'library',
  transitions: 'transitions',
};

const LAYOUTS: Array<{ id: NonNullable<ClipEdits['layout']>; label: string; hint: string }> = [
  { id: 'standard', label: 'Fill', hint: 'Speaker fills the frame' },
  { id: 'boxed', label: 'Boxed', hint: 'Framed video on black' },
  { id: 'split-2h', label: '2 speakers', hint: 'Stacked top / bottom' },
  { id: 'split-3', label: '3 speakers', hint: 'One on top, two below' },
  { id: 'split-4', label: '4 speakers', hint: '2×2 grid' },
  { id: 'pip', label: 'Screen + face', hint: 'Content top, speaker below' },
  { id: 'gameplay', label: 'Gameplay', hint: 'Facecam top, game below' },
];

const ASPECT_ITEMS: Array<{ id: ExportSettings['format']; label: string }> = [
  { id: 'match_source', label: '9:16' },
  { id: 'horizontal', label: '16:9' },
  { id: 'square', label: '1:1' },
  { id: 'portrait_4_5', label: '4:5' },
];

const FONT_OPTIONS = ['Inter', 'Montserrat', 'Poppins', 'Archivo Black', 'Bebas Neue', 'Anton', 'Arial', 'Georgia', 'Impact'];

let editClipboard:
  | { kind: 'broll'; item: ClipBroll }
  | { kind: 'sfx'; item: NonNullable<ClipEdits['sfx']>[number] }
  | null = null;

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  return `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
}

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
      } catch { /* missing */ }
    })();
    return () => { cancelled = true; if (created) URL.revokeObjectURL(created); };
  }, [opfsId]);
  return url;
}

export function OpusEditorPage() {
  // Leaving the editor: main's clips list and setup live on the Import tab.
  const [libraryOpen, setLibraryOpen] = useState(false);
  const setRoute = (route: 'home' | 'recipe' | 'clips' | 'assets') => {
    if (route === 'assets') { setLibraryOpen(true); return; }
    useUIStore.getState().setActiveTab('import');
  };
  const project = useProjectStore((s) => s.currentProject);
  const createProject = useProjectStore((s) => s.createProject);
  const setFile = useProjectStore((s) => s.setFile);
  const clips = useClipStore((s) => s.clips);
  const selectedClipId = useClipStore((s) => s.selectedClipId);
  const selectClip = useClipStore((s) => s.selectClip);
  const addClip = useClipStore((s) => s.addClip);
  const updateClip = useClipStore((s) => s.updateClip);
  const updateClipEdits = useClipStore((s) => s.updateClipEdits);

  const exportStyles = useStyleStore((s) => s.styles.export);
  const titleShowSeconds = useStyleStore((s) => s.styles.title.show_seconds);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);

  // Side column widths (wide screens), remembered between visits.
  const transcriptPanel = usePanelWidth('openclip:transcript-width', 300, 240, 640);
  const toolPanel = usePanelWidth('openclip:tool-panel-width', 340, 280, 640);

  const renderClipsAction = useProcessingStore((s) => s.renderClips);
  const downloadClipAction = useProcessingStore((s) => s.downloadClip);
  const isProcessing = useProcessingStore((s) => s.isProcessing);
  const openSettings = useSettingsStore((s) => s.openSettings);

  // Auto-select first clip
  useEffect(() => {
    if ((!selectedClipId || !clips.some((c) => c.clip_id === selectedClipId)) && clips.length) {
      selectClip(clips[0].clip_id);
    }
  }, [selectedClipId, clips, selectClip]);

  const clip = clips.find((c) => c.clip_id === selectedClipId) ?? null;
  const clipProgress = useProcessingStore((s) => (clip ? s.clipProgress[clip.clip_id] : null));
  const outputBlob = useProcessingStore((s) => (clip ? s.outputBlobs[clip.clip_id] : null));

  const videoOpfsId = project?.video_file?.path;
  const videoDuration = project?.video_file?.duration;
  const previewSrc = usePreviewSource(clip);
  const previewMedia = usePreviewMedia(previewSrc);
  const videoUrl = previewMedia.url;
  const studioHistory = useStudioHistory();
  const clipPeaks = useClipPeaks(clip, Math.round(Math.min(1500, Math.max(120, (clip?.duration ?? 10) * 12)) / 60) * 60);

  // Active right rail tool (null = drawer collapsed)
  const [railTool, setRailTool] = useState<RailToolId | null>(() => {
    const t = takeNav('tool');
    return t ? (NAV_TOOL_MAP[t] ?? 'captions') : 'captions';
  });
  useEffect(() => onNav((w) => {
    if (w.tool && NAV_TOOL_MAP[w.tool]) setRailTool(NAV_TOOL_MAP[w.tool]);
  }), []);

  // Top bar & stage popovers
  const [clipMenuOpen, setClipMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [aspectMenuOpen, setAspectMenuOpen] = useState(false);
  const [trackMenuOpen, setTrackMenuOpen] = useState(false);
  const [speechPopOpen, setSpeechPopOpen] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [thumbOpen, setThumbOpen] = useState(false);
  const [thumbAt, setThumbAt] = useState<number | undefined>();
  const [savedNotice, setSavedNotice] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(true);
  // Timeline height: fits its rows by default (never taller than ~45% of the
  // window, so it can't run off the bottom); dragging the handle sets it by hand.
  const [timelineManualH, setTimelineH] = useState<number | null>(null);
  const [timelineFitH, setTimelineFitH] = useState(270);
  const [viewH, setViewH] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setViewH(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const timelineBodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const body = timelineBodyRef.current;
    const card = body?.firstElementChild;
    if (!timelineOpen || !body || !card) return;
    // Handle (10 px) + bottom padding (8 px) + the card itself.
    const fit = () => setTimelineFitH(Math.ceil(card.getBoundingClientRect().height) + 20);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(card);
    return () => ro.disconnect();
  }, [timelineOpen, clip?.clip_id]);
  const timelineDragMax = Math.max(140, Math.round(viewH * 0.6));
  const timelineH = timelineManualH != null
    ? Math.min(timelineManualH, timelineDragMax)
    : Math.max(120, Math.min(timelineFitH, Math.round(viewH * 0.45)));
  const [showCheckup, setShowCheckup] = useState(false);

  // Empty-state import
  const [emptyDragging, setEmptyDragging] = useState(false);
  const [emptyBusy, setEmptyBusy] = useState<string | null>(null);
  const [driveOpen, setDriveOpen] = useState(false);
  const emptyFileRef = useRef<HTMLInputElement>(null);

  // Clip media URLs
  const clipMusic = clip?.edits?.musicTrack;
  const resolvedMusic = useResolvedMusic(exportStyles, project?.music_tracks, clipMusic, clip?.clip_id);
  const selectedTrack = resolvedMusic.kind === 'track' ? resolvedMusic.track : null;
  const musicBlobUrl = useOpfsUrl(selectedTrack?.path ?? null);
  const logoBlobUrl = useOpfsUrl(project?.logo_config?.file_id ?? null);
  const logoRatio = useImageRatio(logoBlobUrl);

  // B-roll blob URLs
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
        if (b.kind === 'scene') { out[b.id] = 'scene:'; continue; }
        try {
          const u = await opfsGetBlobUrl(b.fileId);
          out[b.id] = u;
          created.push(u);
          if (b.kind === 'image' && b.bigWord) {
            const m = await (await import('@/services/segmenter')).subjectMaskUrl(b.fileId).catch(() => null);
            if (m) out[`${b.id}#mask`] = m;
          }
        } catch { /* skip */ }
      }
      if (!cancelled) setBrollUrls(out);
    })();
    return () => { cancelled = true; created.forEach((u) => URL.revokeObjectURL(u)); };
  }, [brollFileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Word timeline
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

  const previewWordTimes = useMemo(() => {
    if (!clip || wordSource !== 'words' || !words?.length) return undefined;
    return wordTimesForEntries(
      clip.entries.map((e) => ({ start: timeToSeconds(e.start), end: timeToSeconds(e.end), text: e.text })),
      words,
    );
  }, [clip?.entries, words, wordSource]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cuts preview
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

  // Playback state (playhead stays out of React state!)
  const [player, setPlayer] = useState<PlayerRef | null>(null);
  const [playhead] = useState(() => createPlayhead(clip?.start_time ?? 0));
  const setPlayheadSec = playhead.set;
  const [isPlaying, setIsPlaying] = useState(false);
  const [selectedBrollId, setSelectedBrollId] = useState<string | null>(null);
  const [selectedSfxId, setSelectedSfxId] = useState<string | null>(null);
  const [pendingSlot, setPendingSlot] = useState<{ at: number; query: string; length?: number } | null>(null);
  const [replaceReq, setReplaceReq] = useState<{ kind: 'broll' | 'sfx' | 'music' | 'music-open'; id?: string; n: number } | null>(null);
  const [followAt, setFollowAt] = useState<number | null>(null);
  const [editingLayout, setEditingLayout] = useState<EditableLayout | null>(null);
  const [editingSeg, setEditingSeg] = useState<number | null>(null);

  const clipRef = useRef(clip);
  const playheadRef = useRef<() => number>(() => clip?.start_time ?? 0);
  clipRef.current = clip;
  playheadRef.current = playhead.get;
  const editorRef = useRef<HTMLDivElement>(null);
  const lastTickRef = useRef(0);
  const stopAtRef = useRef<number | null>(null);

  // Wire global library "Add at playhead"
  useEffect(() => {
    setLibraryAdder(async (it, atSec) => {
      const c = clipRef.current;
      if (!c) throw new Error('Open a clip in the Editor first.');
      const at = atSec ?? playheadRef.current();
      const fresh = useClipStore.getState().clips.find((x) => x.clip_id === c.clip_id) ?? c;
      if (it.kind === 'audio') {
        const sfx = [...(fresh.edits?.sfx ?? []), { id: `sfx_${Date.now().toString(36)}`, sound: `file:${it.fileId}`, at }];
        await useClipStore.getState().updateClip(c.clip_id, { edits: { ...(fresh.edits ?? {}), sfx } });
        setRailTool('audio');
        return `Added “${it.name}” at ${fmt(at - c.start_time)}.`;
      }
      const len = Math.min(3, it.kind === 'video' && it.duration ? it.duration : 3, Math.max(0.5, c.duration));
      const start = Math.max(c.start_time, Math.min(c.end_time - len, at));
      const look = useStyleStore.getState().styles.export;
      const item = {
        id: `broll_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        startSec: start,
        endSec: start + len,
        fileId: it.fileId,
        label: it.name.replace(/\.[^.]+$/, ''),
        kind: it.kind === 'image' ? 'image' as const : 'video' as const,
        transition: look.broll_transition ?? 'fade',
        ...(look.broll_grade ? { grade: look.broll_grade } : {}),
      };
      const { placeBroll } = await import('@/lib/brollTimeline');
      await useClipStore.getState().updateClipEdits(c.clip_id, { brolls: placeBroll(fresh.edits?.brolls ?? [], item) });
      setSelectedBrollId(item.id);
      setRailTool('broll');
      return `Added “${it.name}” at ${fmt(start - c.start_time)}.`;
    });
    return () => setLibraryAdder(null);
  }, []);

  // Automatic layout check
  const { ready: faceModelReady } = useModelStatus(FACE_MODEL);
  const layoutCheckDue = needsLayoutCheck(clip, exportStyles);
  const layoutChoicesKey = autoLayoutChoices(exportStyles).join(',');
  useEffect(() => {
    const id = clip?.clip_id;
    const timer = layoutCheckDue && faceModelReady && id ? window.setTimeout(() => void runLayoutCheck(id), 2000) : undefined;
    return () => { window.clearTimeout(timer); if (id) stopLayoutCheck(id); };
  }, [layoutCheckDue, faceModelReady, clip?.clip_id, layoutChoicesKey]);

  const findingFocus = useAutoFocus(clip, videoOpfsId);

  useEffect(() => {
    setSelectedBrollId(null);
    setPlayheadSec(clip?.start_time ?? 0);
    setIsPlaying(false);
    player?.pause();
    player?.seekTo(0);
  }, [clip?.clip_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeCuts = previewCutsOn ? cutInfo.ranges : (clip?.edits?.cutRanges ?? []);
  const previewKeeps = useMemo(() => {
    if (!clip || !activeCuts.length) return null;
    const sorted = [...activeCuts].sort((a, b) => a.start - b.start);
    const out: Array<{ start: number; end: number }> = [];
    let cur = clip.start_time;
    for (const c of sorted) {
      if (c.start > cur + 0.02) out.push({ start: cur, end: Math.min(c.start, clip.end_time) });
      cur = Math.max(cur, c.end);
    }
    if (cur < clip.end_time - 0.02) out.push({ start: cur, end: clip.end_time });
    return out;
  }, [clip?.start_time, clip?.end_time, JSON.stringify(activeCuts)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Speed: the preview plays at the clip's speed at the playhead (the sound keeps its pitch).
  const speedRef = useRef<((s: number) => number) | null>(null);
  speedRef.current = clip ? speedFn(clip) : null;
  const [previewRate, setPreviewRate] = useState(1);
  const rateRef = useRef(1);
  const cutsRef = useRef(cutInfo.ranges);
  cutsRef.current = previewCutsOn ? cutInfo.ranges : (clip?.edits?.cutRanges ?? []);

  useEffect(() => {
    if (!player || !clip) return;
    const onFrame = (e: { detail: { frame: number } }) => {
      const srcSec = clip.start_time + e.detail.frame / PREVIEW_FPS;
      const want = speedRef.current ? Math.round(speedRef.current(srcSec) * 20) / 20 : 1;
      if (want !== rateRef.current) { rateRef.current = want; setPreviewRate(want); }
      if (stopAtRef.current != null && srcSec >= stopAtRef.current) {
        stopAtRef.current = null;
        player.pause();
        setPlayheadSec(srcSec);
        return;
      }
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

  // Dismiss popovers on outside click / Esc
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (!el.closest('[data-ed-pop]')) {
        setClipMenuOpen(false);
        setExportMenuOpen(false);
        setLayoutMenuOpen(false);
        setAspectMenuOpen(false);
        setSpeechPopOpen(false);
        setTrackMenuOpen(false);
      }
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setClipMenuOpen(false);
        setExportMenuOpen(false);
        setLayoutMenuOpen(false);
        setAspectMenuOpen(false);
        setSpeechPopOpen(false);
        setTrackMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', esc);
    };
  }, []);

  const seekToSrcSec = useCallback((sourceSec: number) => {
    if (!clip) return;
    const clamped = Math.max(clip.start_time, Math.min(clip.end_time, sourceSec));
    const frame = Math.max(0, Math.round((clamped - clip.start_time) * PREVIEW_FPS));
    player?.seekTo(frame);
    setPlayheadSec(clamped);
  }, [clip, player, setPlayheadSec]);

  const updateEdits = useCallback((patch: Partial<ClipEdits>): Promise<void> => {
    if (!clip) return Promise.resolve();
    return updateClipEdits(clip.clip_id, patch).catch(console.error);
  }, [clip, updateClipEdits]);

  // Automatic sound effects (brand kit switch): placed once per clip, then they are ordinary sounds you can edit.
  useEffect(() => {
    if (!clip || !exportStyles.sfx_auto || clip.edits?.sfxFilled || !clip.entries?.length) return;
    void import('@/lib/smartSfx').then(({ withSmartSfx }) => updateEdits(withSmartSfx(clip, exportStyles, { title: useStyleStore.getState().styles.title.enabled !== false && !!clip.title })));
  }, [clip?.clip_id, exportStyles.sfx_auto, clip?.edits?.sfxFilled]); // eslint-disable-line react-hooks/exhaustive-deps

  // Automatic B-roll crop: each piece is framed around its subject for the shape it shows in.
  // Runs again when a piece is replaced or its box changes shape; hand crops are never touched.
  const brollCropKey = clip?.edits?.brolls?.map((b) => `${b.id}:${b.fileId}:${b.cropAuto ?? ''}:${b.crop ? 1 : 0}:${b.placement ? `${b.placement.w}x${b.placement.h}` : 'full'}`).join('|') ?? '';
  useEffect(() => {
    if (!clip?.edits?.brolls?.length || !project?.video_file) return;
    if (exportStyles.broll_autocrop === false) {
      // Switched off in the brand kit: take the automatic crops off, keep hand crops.
      void import('@/lib/smartCrop').then(({ withoutAutoCrops }) => {
        const off = withoutAutoCrops(clip.edits?.brolls ?? []);
        if (off) void updateClipEdits(clip.clip_id, { brolls: off });
      });
      return;
    }
    const dims = computeOutputDims(exportStyles, project.video_file.width, project.video_file.height);
    const outAspect = dims.width / dims.height;
    let live = true;
    void (async () => {
      const { needsSmartCrop, withSmartCrops } = await import('@/lib/smartCrop');
      if (!clip.edits!.brolls!.some((b) => needsSmartCrop(b, outAspect))) return;
      const { opfsReadFile } = await import('@/services/opfs');
      const done = await withSmartCrops(clip.edits!.brolls!, outAspect, opfsReadFile);
      if (!live || !done) return;
      // Merge onto the latest list: only pieces still the same file and still waiting for a crop.
      const fresh = useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id)?.edits?.brolls ?? [];
      const byId = new Map(done.map((b) => [b.id, b]));
      const next = fresh.map((b) => {
        const d = byId.get(b.id);
        return d && d.fileId === b.fileId && needsSmartCrop(b, outAspect) && JSON.stringify(b.placement ?? null) === JSON.stringify(d.placement ?? null)
          ? { ...b, crop: d.crop, cropAuto: d.cropAuto } : b;
      });
      if (next.some((b, i) => b !== fresh[i])) await updateClipEdits(clip.clip_id, { brolls: next });
    })();
    return () => { live = false; };
  }, [clip?.clip_id, brollCropKey, exportStyles.format, exportStyles.width, exportStyles.height, exportStyles.broll_autocrop]); // eslint-disable-line react-hooks/exhaustive-deps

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
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'c' && (selB || selS)) { e.preventDefault(); editClipboard = selB ? { kind: 'broll', item: selB } : { kind: 'sfx', item: selS! }; return; }
      if (k === 'v' && editClipboard) {
        e.preventDefault();
        const at = Math.min(clip.end_time - 0.2, Math.max(clip.start_time, playhead.get()));
        if (editClipboard.kind === 'broll') {
          const b = editClipboard.item as ClipBroll;
          const len = Math.min(b.endSec - b.startSec, clip.end_time - at);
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
    if ((e.key === 'Delete' || e.key === 'Backspace') && (selB || selS) && target.tagName !== 'BUTTON') {
      e.preventDefault();
      if (selB) { const next = brolls.filter((b) => b.id !== selB.id); void updateEdits({ brolls: next.length ? next : undefined }); setSelectedBrollId(null); }
      else if (selS) { const next = sfx.filter((x) => x.id !== selS.id); void updateEdits({ sfx: next.length ? next : undefined }); setSelectedSfxId(null); }
      return;
    }
    if (e.metaKey || e.ctrlKey || target.tagName === 'BUTTON' || !player) return;
    switch (e.key) {
      case ' ': case 'Spacebar': case 'k': case 'K': e.preventDefault(); togglePlay(); break;
      case 'j': case 'J': e.preventDefault(); player.pause(); seekToSrcSec(playhead.get() - 5); break;
      case 'l': case 'L': e.preventDefault(); seekToSrcSec(playhead.get() + 5); break;
      case 'ArrowLeft': e.preventDefault(); seekByFrames(-1); break;
      case 'ArrowRight': e.preventDefault(); seekByFrames(1); break;
    }
  };

  const handleSave = async () => {
    await flushPendingClipWrites();
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleRenderAndDownload = async () => {
    if (!clip || isProcessing) return;
    setExportMenuOpen(false);
    player?.pause();
    await renderClipsAction([clip.clip_id]);
    downloadClipAction(clip.clip_id);
  };

  const handleExportXml = async () => {
    if (!project?.video_file || !clip) return;
    setExportMenuOpen(false);
    const dims = computeOutputDims(exportStyles, project.video_file.width, project.video_file.height);
    const { buildNleBundle } = await import('@/services/nleExport');
    const zip = await buildNleBundle(project, [clip], dims.width, dims.height, exportStyles.caption_language, !!exportStyles.censor_captions);
    downloadBlob(zip, `${(clip.edits?.customTitle || clip.title || 'clip').replace(/[^\w-]+/g, '_')}_xml.zip`);
  };

  const handleQuickEmptyImport = async (file: File) => {
    if (!file.type.startsWith('video/') && !/\.(mp4|mkv|mov|avi|webm|m4v)$/i.test(file.name)) return;
    setEmptyBusy('Importing video…');
    try {
      const name = shortName(file.name.replace(/\.[^/.]+$/, ''), 60) || 'Untitled video';
      await createProject(name);
      await setFile('video', file, (pct) => setEmptyBusy(`Importing ${Math.round(pct)}%…`));
      const dur = useProjectStore.getState().currentProject?.video_file?.duration ?? 30;
      const id = await addClip({ title: name, start_time: 0, end_time: Math.max(1, dur) });
      if (id) selectClip(id);
    } finally {
      setEmptyBusy(null);
    }
  };

  const ownTemplateName = useClipTemplateName(clip?.edits?.templateId);

  // ── Empty Editor State (Exact OpusClip dashed upload canvas) ──────────
  if (!project?.video_file || !clips.length || !clip) {
    return (
      <div className="flex h-[100dvh] flex-col bg-input text-text">
        <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-border bg-surface px-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setRoute('home')}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text"
              aria-label="Back to Home"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <span className="text-sm font-semibold text-text">OpenClip Editor</span>
          </div>
          <button
            type="button"
            onClick={() => openSettings()}
            aria-label="Open settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text"
          >
            <Settings className="h-4 w-4" />
          </button>
        </header>

        <div className="flex flex-1 items-center justify-center p-6">
          <div
            onDragOver={(e: DragEvent) => { e.preventDefault(); setEmptyDragging(true); }}
            onDragLeave={() => setEmptyDragging(false)}
            onDrop={(e: DragEvent) => {
              e.preventDefault();
              setEmptyDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleQuickEmptyImport(f);
            }}
            className={cn(
              'opus-dashed-tile flex w-full max-w-xl flex-col items-center justify-center gap-4 rounded-2xl p-10 text-center',
              emptyDragging && 'border-accent bg-white/[0.08]',
            )}
          >
            <Upload className="h-9 w-9 text-text-muted" />
            {project?.video_file && !clips.length ? (
              <>
                <h2 className="text-lg font-semibold text-text">Ready to edit “{project.name}”</h2>
                <p className="max-w-sm text-xs leading-5 text-text-muted">
                  Open the full video directly in the timeline, or use a Recipe to let AI find the top clips first.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const dur = project.video_file?.duration ?? 30;
                      const id = await addClip({ title: project.name || 'Full video', start_time: 0, end_time: Math.max(1, dur) });
                      if (id) selectClip(id);
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-xs font-semibold text-black hover:bg-accent-hover"
                  >
                    <Scissors className="h-3.5 w-3.5" /> Edit full video
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoute('recipe')}
                    className="rounded-full border border-border-light px-5 py-2.5 text-xs font-medium text-text hover:bg-white/[0.06]"
                  >
                    Open Recipe setup
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold text-text">Drop a video to start editing</h2>
                <p className="max-w-sm text-xs leading-5 text-text-muted">
                  Edit by transcript, add B-roll &amp; sound effects, style captions, and render MP4s locally in your browser.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={!!emptyBusy}
                    onClick={() => emptyFileRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-xs font-semibold text-black hover:bg-accent-hover disabled:opacity-50"
                  >
                    {emptyBusy ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> {emptyBusy}</> : <><Upload className="h-3.5 w-3.5" /> Upload video</>}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDriveOpen(true)}
                    className="inline-flex items-center gap-2 rounded-full border border-border-light bg-panel px-4 py-2.5 text-xs font-medium text-text hover:bg-panel-light"
                  >
                    <HardDrive className="h-3.5 w-3.5" /> Google Drive
                  </button>
                </div>
              </>
            )}
            <input
              ref={emptyFileRef}
              type="file"
              accept="video/*,.mkv"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleQuickEmptyImport(f); }}
            />
          </div>
        </div>

        <DriveBrowser
          open={driveOpen}
          mode="video"
          onClose={() => setDriveOpen(false)}
          onImport={async (file) => { setDriveOpen(false); await handleQuickEmptyImport(file); }}
        />
      </div>
    );
  }

  // ── Loaded Editor Computations ───────────────────────────────────────
  const laneClip = withLanes(clip);
  const captionCut = previewKeeps && (!exportStyles.caption_language || exportStyles.caption_language === 'original')
    ? dropCutWords(laneClip.entries, previewWordTimes, previewKeeps)
    : null;
  const originalLang = !exportStyles.caption_language || exportStyles.caption_language === 'original';
  const captionHidden = clip.edits?.captionCuts?.length && originalLang
    ? dropHiddenCaptionWords(captionCut ? captionCut.entries : laneClip.entries, captionCut ? captionCut.wordTimes : previewWordTimes, clip.edits.captionCuts)
    : null;
  const captionClip = captionHidden ? { ...laneClip, entries: captionHidden.entries } : captionCut ? { ...laneClip, entries: captionCut.entries } : laneClip;
  const captionWordTimes = captionHidden ? captionHidden.wordTimes : captionCut ? captionCut.wordTimes : previewWordTimes;
  const layout = clip.edits?.layout ?? 'standard';
  const autoLayoutOn = !clip.edits?.layoutManual && layout === 'standard'
    && (clip.edits?.layoutSegments !== undefined || autoLayoutChoices(exportStyles).length > 0);
  const selectedBroll = clip.edits?.brolls?.find((b) => b.id === selectedBrollId) ?? null;
  const exportedLen = Math.max(0, clip.duration - cutInfo.ranges.reduce((s, r) => s + (r.end - r.start), 0));
  const clipIdx = clips.findIndex((c) => c.clip_id === clip.clip_id);
  const activeAspectLabel = ASPECT_ITEMS.find((a) => a.id === exportStyles.format)?.label ?? '9:16';
  const activeLayoutLabel = autoLayoutOn ? 'Auto' : (LAYOUTS.find((l) => l.id === layout)?.label ?? 'Fill');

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
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-input text-text outline-none"
    >
      {/* ─── 1. Top bar: back, clip, brand kit, undo/redo, thumbnail, save, export ─── */}
      <header className="flex min-h-[52px] shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-border bg-surface px-3 py-1.5 sm:px-4 xl:flex-nowrap">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setRoute(clips.length > 0 ? 'clips' : 'home')}
            aria-label="Back"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          {/* Clip Switcher Dropdown */}
          <div className="relative min-w-0" data-ed-pop>
            <div className="flex items-center gap-1 rounded-lg border border-border bg-panel px-1 py-0.5">
              <button
                type="button"
                disabled={clipIdx <= 0}
                onClick={() => selectClip(clips[clipIdx - 1].clip_id)}
                aria-label="Previous clip"
                className="flex h-7 w-6 items-center justify-center rounded text-text-muted hover:text-text disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setClipMenuOpen((v) => !v)}
                className="flex min-w-0 max-w-[180px] items-center gap-1.5 px-1.5 text-xs font-medium text-text sm:max-w-[260px]"
              >
                <span className="truncate">{clip.edits?.customTitle || clip.title || `Clip ${clip.index}`}</span>
                <span className="shrink-0 text-[11px] text-text-muted tabular-nums">{clipIdx + 1}/{clips.length}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" />
              </button>
              <button
                type="button"
                disabled={clipIdx >= clips.length - 1}
                onClick={() => selectClip(clips[clipIdx + 1].clip_id)}
                aria-label="Next clip"
                className="flex h-7 w-6 items-center justify-center rounded text-text-muted hover:text-text disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {clipMenuOpen && (
              <div className="absolute left-0 top-10 z-50 max-h-72 w-72 overflow-y-auto rounded-xl border border-border bg-panel p-1.5 shadow-2xl">
                {clips.map((c) => (
                  <button
                    key={c.clip_id}
                    type="button"
                    onClick={() => { selectClip(c.clip_id); setClipMenuOpen(false); }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs',
                      c.clip_id === clip.clip_id ? 'bg-white/10 text-text' : 'text-text hover:bg-white/[0.06]',
                    )}
                  >
                    <ClipThumbnail
                      fileId={videoOpfsId}
                      timeSec={c.start_time + Math.min(2, c.duration / 2)}
                      className="aspect-video w-10 shrink-0 rounded bg-black object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{c.edits?.customTitle || c.title || `Clip ${c.index}`}</p>
                      <p className="text-[10.5px] text-text-muted">#{c.index} · {Math.round(c.duration)}s {c.score ? `· ${c.score}` : ''}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setTemplateModalOpen(true)}
            className="hidden h-8 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.08] hover:bg-white/[0.08] lg:inline-flex"
            title="Use a different brand kit for this clip"
          >
            <Palette className="h-3.5 w-3.5 text-text-muted" />
            <span className="text-text-muted">Brand kit</span>
            <span className="max-w-[120px] truncate">{ownTemplateName ?? 'Same as project'}</span>
          </button>
        </div>

        {/* Right Actions: Undo/Redo, Thumbnail, Save, Export Split Button, Settings */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={!studioHistory.canUndo}
            onClick={studioHistory.undo}
            aria-label="Undo"
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text disabled:opacity-30 sm:flex"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!studioHistory.canRedo}
            onClick={studioHistory.redo}
            aria-label="Redo"
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text disabled:opacity-30 sm:flex"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => { setThumbAt(playhead.get()); setThumbOpen(true); }}
            disabled={!videoOpfsId || isProcessing}
            className="hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text disabled:opacity-40 md:inline-flex"
          >
            <ImageDown className="h-3.5 w-3.5" /> Thumbnail
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            className="hidden h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text sm:inline-flex"
          >
            {savedNotice ? <><Check className="h-3.5 w-3.5 text-accent" /> Saved</> : <><Save className="h-3.5 w-3.5" /> Save</>}
          </button>

          {/* Export, with its settings on the arrow */}
          <div className="relative flex items-center" data-ed-pop>
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => void handleRenderAndDownload()}
              className="flex h-8 items-center gap-1.5 rounded-l-lg bg-accent pl-3.5 pr-2.5 text-xs font-semibold text-[#1a1408] hover:bg-accent-hover disabled:opacity-50"
            >
              {isProcessing && clipProgress && clipProgress.percent < 100 ? (
                <><Loader2 className="h-3.5 w-3.5 animate-spin" /> {Math.round(clipProgress.percent)}%</>
              ) : outputBlob ? (
                <><CheckCircle2 className="h-3.5 w-3.5 text-black" /> Export</>
              ) : (
                <><Download className="h-3.5 w-3.5" /> Export</>
              )}
            </button>
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              aria-label="Export options"
              className="flex h-8 w-7 items-center justify-center rounded-r-lg border-l border-black/15 bg-accent text-[#1a1408] hover:bg-accent-hover"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-white/[0.1] bg-panel p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                <p className="text-xs font-semibold text-text">Export settings</p>
                <div className="mt-2.5 space-y-2.5">
                  <div>
                    <span className="mb-1 block text-[11px] text-text-muted">Resolution</span>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
                      {(['720', '1080', '2160'] as const).map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => setExportSettings({ export_res: res, export_4k: res === '2160' })}
                          className={cn(
                            'rounded-md py-1 text-[11px] font-medium',
                            (exportStyles.export_res ?? (exportStyles.export_4k ? '2160' : '1080')) === res
                              ? 'bg-white/[0.12] text-text'
                              : 'text-text-muted hover:text-text',
                          )}
                        >
                          {res === '2160' ? '4K' : `${res}p`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="mb-1 block text-[11px] text-text-muted">Quality</span>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
                      {(['small', 'standard', 'high'] as const).map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setExportSettings({ video_quality: q })}
                          className={cn(
                            'rounded-md py-1 text-[11px] font-medium capitalize',
                            (exportStyles.video_quality ?? 'standard') === q
                              ? 'bg-white/[0.12] text-text'
                              : 'text-text-muted hover:text-text',
                          )}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1 border-t border-border pt-2">
                    <button
                      type="button"
                      onClick={() => void handleRenderAndDownload()}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent py-2 text-xs font-semibold text-[#1a1408] hover:bg-accent-hover"
                    >
                      <Download className="h-3.5 w-3.5" /> Export and download MP4
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportXml()}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium text-text ring-1 ring-white/[0.12] hover:bg-white/[0.05]"
                    >
                      <FileCode2 className="h-3.5 w-3.5" /> XML for Premiere or DaVinci
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => openSettings()}
            aria-label="Open settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* ─── 2. Transcript | preview | tool panel and rail ─── */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        {/* Left Column: Transcript & Speech Cleanup (~300px) */}
        <aside
          style={{ '--tw-w': `${transcriptPanel.width}px` } as React.CSSProperties}
          className="relative order-2 flex h-[340px] w-full shrink-0 flex-col border-t border-border bg-surface lg:order-1 lg:h-auto lg:w-[var(--tw-w)] lg:border-r lg:border-t-0"
        >
          <ResizeHandle label="Resize transcript" side="right" panel={transcriptPanel} />
          <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5">
            <span className="text-[13px] font-semibold text-text">Transcript</span>
            <div className="relative flex items-center gap-1.5" data-ed-pop>
              <button
                type="button"
                onClick={() => setSpeechPopOpen((v) => !v)}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-[11px] font-medium text-text ring-1 ring-white/[0.08] hover:bg-white/[0.08]"
              >
                <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', exportStyles.remove_silences ? 'bg-success' : 'bg-white/25')} />
                Speech cleanup
              </button>
              {speechPopOpen && (
                <div className="absolute right-0 top-9 z-40 w-64 rounded-xl border border-white/[0.1] bg-panel p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                  <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-text">
                    <span>Remove pauses &amp; fillers</span>
                    <input
                      type="checkbox"
                      className="switch"
                      checked={!!exportStyles.remove_silences}
                      onChange={(e) => setExportSettings({ remove_silences: e.target.checked })}
                    />
                  </label>
                  {exportStyles.remove_silences && (
                    <div className="mt-3 space-y-2.5">
                      <div className="grid grid-cols-3 gap-1 rounded-lg bg-surface p-1">
                        {(['natural', 'tight', 'gapless'] as const).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setExportSettings({ silence_level: lvl })}
                            className={cn(
                              'rounded-md py-1 text-[11px] font-medium capitalize',
                              (exportStyles.silence_level ?? 'natural') === lvl ? 'bg-white/[0.12] text-text' : 'text-text-muted hover:text-text',
                            )}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                      <label className="flex cursor-pointer items-center justify-between text-[11px] text-text">
                        <span>Cut “you know / I mean”</span>
                        <input
                          type="checkbox"
                          className="accent-[var(--color-accent)]"
                          checked={exportStyles.remove_filler_phrases !== false}
                          onChange={(e) => setExportSettings({ remove_filler_phrases: e.target.checked })}
                        />
                      </label>
                      <p className="text-[11px] text-text-muted">Cuts {cutInfo.autoSec.toFixed(1)} s of silence from this clip.</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <TranscriptEditor
              key={clip.clip_id}
              clip={clip}
              autoCuts={previewCutsOn ? cutInfo.ranges : undefined}
              words={words}
              approximate={wordSource === 'subtitles'}
              loading={wordsLoading}
              playhead={playhead}
              onCutsChange={(cuts) => updateClipEdits(clip.clip_id, { cutRanges: cuts.length ? cuts : undefined })}
              onSpeakersChange={(turns) => updateClipEdits(clip.clip_id, { speakerTurns: turns })}
              projectId={project.project_id}
              onCaptionCutsChange={(r) => updateClipEdits(clip.clip_id, { captionCuts: r.length ? r : undefined })}
              onSetKeywords={(ws, on) => {
                const cur = useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id)?.keywords ?? [];
                const drop = new Set(ws.map(normTranscriptWord));
                const kept = cur.filter((k) => !drop.has(normTranscriptWord(k)));
                if (on) setExportSettings({ keyword_highlight: true });
                return updateClip(clip.clip_id, { keywords: on ? [...kept, ...ws] : kept });
              }}
              onSetEmoji={(word, emoji) => {
                const cur = useClipStore.getState().clips.find((c) => c.clip_id === clip.clip_id)?.emojis ?? [];
                const rest = cur.filter((e) => normTranscriptWord(e.word) !== normTranscriptWord(word));
                if (emoji) setExportSettings({ auto_emoji: true });
                return updateClip(clip.clip_id, { emojis: emoji ? [...rest, { word, emoji }] : rest });
              }}
              onAddSection={async (r) => {
                // Grow the clip to include the part, and cut what lies between.
                const c = useClipStore.getState().clips.find((x) => x.clip_id === clip.clip_id) ?? clip;
                const s0 = c.start_time, e0 = c.end_time;
                let cuts = removeCuts(c.edits?.cutRanges ?? [], [r]);
                if (r.end < s0) cuts = addCuts(cuts, [{ start: r.end, end: s0 }]);
                if (r.start > e0) cuts = addCuts(cuts, [{ start: e0, end: r.start }]);
                await updateClip(clip.clip_id, {
                  start_time: Math.min(s0, r.start),
                  end_time: Math.max(e0, r.end),
                  edits: { ...(c.edits ?? {}), cutRanges: cuts.length ? cuts : undefined },
                });
              }}
              onSeek={seekToSrcSec}
              onPlayRange={(a, b) => { seekToSrcSec(a); stopAtRef.current = b; player?.play(); }}
              onSetBounds={({ start, end }) => {
                const s0 = start ?? clip.start_time;
                const e0 = end ?? clip.end_time;
                if (e0 - s0 < 1) return;
                void updateClip(clip.clip_id, { start_time: s0, end_time: e0 });
              }}
              onAddBroll={(at, query, length) => { setPendingSlot({ at, query, length }); setRailTool('broll'); }}
              onAddText={(text, start, end) => {
                const e = Math.min(clip.end_time, Math.max(end, start + 1.2));
                void updateEdits({
                  textOverlays: [...(clip.edits?.textOverlays ?? []), { id: Math.random().toString(36).slice(2, 9), text, start, end: e, y: 34, look: 'bold' }],
                });
                setRailTool('text');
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
          </div>

          {/* Collapsible Clip Checkup */}
          <div className="border-t border-white/[0.07]">
            <button
              type="button"
              onClick={() => setShowCheckup((v) => !v)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-text-muted hover:text-text"
            >
              <span>Check the hook and pacing</span>
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showCheckup && 'rotate-180')} />
            </button>
            {showCheckup && (
              <div className="max-h-52 overflow-y-auto px-3 pb-3">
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
              </div>
            )}
          </div>
        </aside>

        {/* Center Preview Stage */}
        <section className="order-1 flex min-h-[380px] min-w-0 flex-1 flex-col bg-input lg:order-2 lg:min-h-0">
          {/* Floating Stage Toolbar: Aspect | Layout Popover | Track ON/OFF | Safe Area | Quality */}
          <div className="flex flex-wrap items-center justify-center gap-2 border-b border-white/[0.06] bg-surface px-3 py-2">
            {/* Aspect Picker */}
            <div className="relative" data-ed-pop>
              <button
                type="button"
                onClick={() => setAspectMenuOpen((v) => !v)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.08] hover:bg-white/[0.08]"
                aria-label="Clip size"
              >
                <span className="text-text-muted">Size</span> {activeAspectLabel} <ChevronDown className="h-3 w-3 text-text-muted" />
              </button>
              {aspectMenuOpen && (
                <div className="absolute left-0 top-9 z-40 w-36 rounded-xl border border-white/[0.1] bg-panel p-1 shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                  {ASPECT_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        const preset = FORMAT_PRESETS[item.id];
                        setExportSettings({ format: item.id, width: preset.width, height: preset.height });
                        setAspectMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-text hover:bg-white/[0.08]"
                    >
                      <span>{item.label}</span>
                      {activeAspectLabel === item.label && <Check className="h-3 w-3 text-accent" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Layout Popover */}
            <div className="relative" data-ed-pop>
              <button
                type="button"
                onClick={() => setLayoutMenuOpen((v) => !v)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.08] hover:bg-white/[0.08]"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-text-muted" />
                <span className="text-text-muted">Layout</span> {activeLayoutLabel}
                <ChevronDown className="h-3 w-3 text-text-muted" />
              </button>
              {layoutMenuOpen && (
                <div className="absolute left-1/2 top-9 z-40 w-[340px] -translate-x-1/2 rounded-xl border border-white/[0.1] bg-panel p-3.5 shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                  <div className="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void updateEdits({
                          layout: 'standard', regionCrops: undefined, layoutRange: undefined, pipConfig: undefined,
                          layoutManual: undefined, layoutSegments: clip.edits?.layoutSegments ?? [],
                        });
                      }}
                      className={cn(
                        'rounded-xl border p-2 text-center text-[11px] font-medium',
                        autoLayoutOn ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface text-text-muted hover:text-text',
                      )}
                    >
                      <div className="mx-auto mb-1 flex h-8 items-center justify-center gap-0.5">
                        <LayoutGlyph id="fill" className="w-3 bg-transparent p-0 text-white/70" />
                        <LayoutGlyph id="screen" className="w-3 bg-transparent p-0 text-white/70" />
                      </div>
                      Auto
                    </button>
                    {LAYOUTS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          const changed = l.id !== layout || autoLayoutOn;
                          void updateEdits(changed
                            ? { layout: l.id, regionCrops: undefined, layoutRange: undefined, pipConfig: undefined, layoutSegments: undefined, layoutCheckedFor: undefined, layoutManual: true }
                            : { layout: l.id });
                          if (l.id !== 'standard' && l.id !== 'boxed') {
                            setEditingLayout(l.id as EditableLayout);
                            setLayoutMenuOpen(false);
                          }
                        }}
                        className={cn(
                          'rounded-xl border p-2 text-center text-[11px] font-medium',
                          !autoLayoutOn && layout === l.id ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface text-text-muted hover:text-text',
                        )}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                  {!autoLayoutOn && layout !== 'standard' && layout !== 'boxed' && (
                    <button
                      type="button"
                      onClick={() => { setEditingLayout(layout as EditableLayout); setLayoutMenuOpen(false); }}
                      className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent py-1.5 text-xs font-semibold text-black"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Adjust framing crops
                    </button>
                  )}
                  {autoLayoutOn && (
                    <div className="mt-3 max-h-40 overflow-y-auto border-t border-border pt-2.5">
                      <AutoLayoutSegments
                        clip={clip}
                        onSeek={seekToSrcSec}
                        onAdjust={(idx) => { setEditingSeg(idx); setLayoutMenuOpen(false); }}
                        onChange={(segments) => void updateEdits({ layoutSegments: segments })}
                      />
                    </div>
                  )}
                  {layout === 'standard' && (
                    <div className="mt-3 border-t border-border pt-2.5">
                      <div className="mb-1.5 flex items-center justify-between text-[11px] text-text-muted">
                        <span>Framing</span>
                        <button
                          type="button"
                          onClick={() => { player?.pause?.(); setFollowAt(playhead.get()); setLayoutMenuOpen(false); }}
                          className="text-accent hover:underline"
                        >
                          {clip.edits?.follow ? 'Change tracked object' : 'Track an object'}
                        </button>
                      </div>
                      <ModelNeeded model={FACE_MODEL} />
                      <div className="mt-1.5 flex gap-1">
                        <button
                          type="button"
                          onClick={() => void updateEdits({ frameFocus: null, follow: undefined })}
                          className={cn('flex-1 rounded-lg py-1 text-[11px] font-medium', !clip.edits?.frameFocus && !clip.edits?.follow ? 'bg-accent text-black' : 'bg-surface text-text-muted')}
                        >
                          {findingFocus ? 'Finding face…' : 'Follow speaker'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void updateEdits({ follow: undefined, frameFocus: clip.edits?.frameFocus ?? clip.edits?.autoFocus ?? { x: 0.5, y: 0.5 } })}
                          className={cn('flex-1 rounded-lg py-1 text-[11px] font-medium', clip.edits?.frameFocus ? 'bg-accent text-black' : 'bg-surface text-text-muted')}
                        >
                          Manual pan
                        </button>
                      </div>
                      {clip.edits?.frameFocus && (
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          aria-label="Pan left to right"
                          value={clip.edits.frameFocus.x}
                          onChange={(e) => void updateEdits({ frameFocus: { ...clip.edits!.frameFocus!, x: Number(e.target.value) } })}
                          className="mt-2 w-full accent-[var(--color-accent)]"
                        />
                      )}
                      {!clip.edits?.frameFocus && !clip.edits?.follow && exportStyles.face_tracking !== false && (
                        <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Camera tracking speed">
                          {([['smart', 'Smooth'], ['rapid', 'Rapid lock'], ['active', 'Active']] as const).map(([v, l]) => (
                            <button
                              key={v}
                              type="button"
                              role="radio"
                              aria-checked={(exportStyles.face_tracking_mode ?? 'smart') === v}
                              onClick={() => setExportSettings({ face_tracking_mode: v })}
                              className={cn(
                                'flex-1 rounded-lg py-1 text-[11px] font-medium',
                                (exportStyles.face_tracking_mode ?? 'smart') === v ? 'bg-accent/20 text-accent ring-1 ring-accent/40' : 'bg-surface text-text-muted hover:text-text',
                              )}
                            >
                              {l}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="mt-3 max-h-60 overflow-y-auto">
                    <LayoutLookPanel />
                  </div>
                </div>
              )}
            </div>

            {/* Camera tracking: a small menu with the four modes. */}
            <div className="relative" data-ed-pop>
              <button type="button" onClick={() => setTrackMenuOpen((v) => !v)} aria-expanded={trackMenuOpen} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.08] hover:bg-white/[0.08]">
                <Crosshair className="h-3.5 w-3.5 text-text-muted" />
                <span className="text-text-muted">Camera</span>
                {exportStyles.face_tracking === false ? 'Still' : exportStyles.face_tracking_mode === 'rapid' ? 'Locked on' : exportStyles.face_tracking_mode === 'active' ? 'Switch speakers' : 'Follow'}
                <ChevronDown className="h-3 w-3 text-text-muted" />
              </button>
              {trackMenuOpen && (
                <div role="menu" className="absolute left-0 top-9 z-40 w-60 rounded-xl border border-white/[0.1] bg-panel p-1 shadow-[0_20px_50px_rgba(0,0,0,0.5)]">
                  {([
                    ['still', 'Still', 'The camera doesn’t move.'],
                    ['smart', 'Follow', 'Smoothly keeps the speaker in frame.'],
                    ['rapid', 'Locked on', 'Stays tight on the face, even when they move fast.'],
                    ['active', 'Switch speakers', 'Cuts to whoever is talking.'],
                  ] as const).map(([id, label, hint]) => {
                    const cur = exportStyles.face_tracking === false ? 'still' : (exportStyles.face_tracking_mode ?? 'smart');
                    return (
                      <button key={id} type="button" role="menuitemradio" aria-checked={cur === id}
                        onClick={() => { setExportSettings(id === 'still' ? { face_tracking: false } : { face_tracking: true, face_tracking_mode: id }); setTrackMenuOpen(false); }}
                        className="flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.06]">
                        <span className="mt-0.5 w-3.5 shrink-0">{cur === id && <Check className="h-3.5 w-3.5 text-accent" />}</span>
                        <span><span className="block text-xs font-medium text-text">{label}</span><span className="block text-[11px] leading-4 text-text-dim">{hint}</span></span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <PreviewQualityToggle making={previewSrc.making} smooth={previewSrc.smooth} failed={previewSrc.failed} />
            {formatAspect(exportStyles.format) < 0.7 && <SafeAreaPicker />}
          </div>

          {/* Centered Remotion Video Canvas */}
          <div className="flex min-h-0 flex-1 items-center justify-center p-3">
            {videoUrl ? (
              <div
                className={cn(
                  'relative max-w-full overflow-hidden rounded-xl bg-black ring-1 ring-border shadow-2xl',
                  formatAspect(exportStyles.format) <= 1.01
                    ? 'h-[min(42vh,580px)] lg:h-full lg:max-h-full'
                    : 'w-full max-h-[42vh] lg:max-h-full',
                )}
                style={{ aspectRatio: String(formatAspect(exportStyles.format)) }}
              >
                <EditPreview
                  keeps={previewKeeps}
                  videoOffsetSec={previewMedia.offsetSec}
                  clip={captionClip}
                  videoUrl={videoUrl}
                  width={computeOutputDims(exportStyles, project.video_file.width, project.video_file.height).width}
                  height={computeOutputDims(exportStyles, project.video_file.width, project.video_file.height).height}
                  musicSrc={clip.edits?.lanesOff?.music ? null : musicBlobUrl ?? (resolvedMusic.kind === 'builtin' ? resolvedMusic.url : null)}
                  musicVolume={resolvedMusic.kind === 'none' ? undefined : clip.edits?.music?.volume ?? resolvedMusic.volume}
                  logoSrc={logoBlobUrl}
                  logo={project.logo_config}
                  brollUrls={brollUrls}
                  box={exportStyles}
                  sourceAspect={project.video_file.width && project.video_file.height ? project.video_file.width / project.video_file.height : undefined}
                  onPlayer={setPlayer}
                  wordTimes={captionWordTimes}
                  playbackRate={previewRate}
                />
                {!isPlaying && (
                  <LivePlayhead playhead={playhead}>
                    {(sec) => {
                      const activeBoxBroll = (selectedBroll?.placement && sec >= selectedBroll.startSec - 0.02 && sec < selectedBroll.endSec + 0.02)
                        ? selectedBroll
                        : (clip.edits?.brolls ?? []).find((b) => b.placement && sec >= b.startSec - 0.02 && sec < b.endSec + 0.02);
                      return (
                        <>
                          {activeBoxBroll?.placement && (
                            <BrollBoxHandle
                              place={activeBoxBroll.placement}
                              onChange={(p) => void updateEdits({ brolls: (clip.edits?.brolls ?? []).map((b) => (b.id === activeBoxBroll.id ? { ...b, placement: p } : b)) })}
                            />
                          )}
                          <TextHandles
                            context="edit"
                            hasTitle={!!(clip.edits?.customTitle ?? clip.title)}
                            titleOn={!!clip.edits?.titleShow}
                            aspect={formatAspect(exportStyles.format)}
                            clip={clip}
                            relTime={Math.max(0, sec - clip.start_time)}
                            logo={project.logo_config && logoBlobUrl ? { x: project.logo_config.x ?? 50, y: project.logo_config.y ?? 85, size: project.logo_config.size ?? 15, ratio: logoRatio } : null}
                          />
                        </>
                      );
                    }}
                  </LivePlayhead>
                )}
                {formatAspect(exportStyles.format) < 0.7 && <PlatformOverlay platform={safePlatformOf(exportStyles)} />}
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="absolute inset-0 flex items-center justify-center bg-transparent focus-visible:outline-none"
                >
                  {!isPlaying && (
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-text backdrop-blur-xs">
                      <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
                    </span>
                  )}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-text-muted">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading video…
              </div>
            )}
          </div>
          <SfxPreviewPlayer sfx={liveSfx(laneClip, exportStyles)} playhead={playhead} />
        </section>

        {/* Right Active Tool Panel (310px) + Exact 68px 10-Icon OpusClip Tool Rail */}
        <div className="order-3 flex shrink-0 flex-col border-t border-border bg-surface lg:flex-row lg:border-l lg:border-t-0">
          {railTool && (
            <section
              aria-label="Editor tool panel"
              style={{ '--tp-w': `${toolPanel.width}px` } as React.CSSProperties}
              className="relative flex h-[380px] w-full flex-col border-b border-border bg-surface lg:h-auto lg:w-[var(--tp-w)] lg:border-b-0 lg:border-r"
            >
              <ResizeHandle label="Resize tool panel" side="left" panel={toolPanel} />
              <div className={cn('flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5', railTool === 'captions' && 'justify-end border-b-0 pb-0')}>
                {/* The captions tool has its own heading with an on/off switch. */}
                <h2 className={cn('text-[13px] font-semibold text-text', railTool === 'captions' && 'sr-only')}>
                  {RIGHT_RAIL.find((r) => r.id === railTool)?.label}
                </h2>
                <button
                  type="button"
                  onClick={() => setRailTool(null)}
                  aria-label="Close this panel"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-text-muted hover:bg-white/[0.08] hover:text-text"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="@container min-h-0 flex-1 overflow-y-auto p-3.5">
                <ExportHistory.Provider value={studioHistory.record}>
                {railTool === 'ai' && (
                  <div className="space-y-4">
                    <AutoEditsPanel editor={{
                      onAutoHook: (v) => {
                        if (v && !clip.edits?.hookSegment && !clip.edits?.hookDisabled) {
                          void import('@/lib/clipSegments').then(({ detectAutoHook }) => {
                            const found = detectAutoHook(clip);
                            if (found) void updateEdits({ hookSegment: found });
                          });
                        }
                      },
                      hook: (
                        <div className="rounded-xl border border-border bg-panel p-2.5 text-xs">
                        {clip.edits?.hookSegment && !clip.edits.hookDisabled ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-accent">Cold-open hook active</span>
                              <span className="font-mono text-[11px] text-text-dim">
                                {fmt(clip.edits.hookSegment.start)}–{fmt(clip.edits.hookSegment.end)}
                              </span>
                            </div>
                            {clip.edits.hookSegment.text && (
                              <p className="line-clamp-2 text-text-muted">“{clip.edits.hookSegment.text}”</p>
                            )}
                            <button
                              type="button"
                              onClick={() => void updateEdits({ hookDisabled: true, hookSegment: null })}
                              className="text-[11px] text-text-muted underline hover:text-error"
                            >
                              Remove hook on this clip
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-text-muted">Opening already looks strong (or no hook set).</span>
                            <button
                              type="button"
                              onClick={() => {
                                void import('@/lib/clipSegments').then(({ detectAutoHook }) => {
                                  const found = detectAutoHook(clip);
                                  if (found) void updateEdits({ hookSegment: found, hookDisabled: undefined });
                                });
                              }}
                              className="shrink-0 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-text hover:bg-white/15"
                            >
                              Detect hook
                            </button>
                          </div>
                        )}
                      </div>
                      ),
                      zoom: <PunchInsCard clip={clip} exp={exportStyles} getPlayhead={playhead.get} onSeek={seekToSrcSec} updateEdits={updateEdits} />,
                    }} />
                    {clip.segments && clip.segments.length > 1 && (
                      <div className="rounded-xl border border-border bg-panel p-2.5 text-xs">
                        <p className="mb-1.5 font-semibold text-text">Stitched narrative ({clip.segments.length} sections)</p>
                        <ul className="space-y-1 text-[11px] text-text-muted">
                          {clip.segments.map((s, idx) => (
                            <li key={`${s.start}-${s.end}-${idx}`} className="flex items-center justify-between">
                              <span>Part {idx + 1}</span>
                              <span className="font-mono tabular-nums">{fmt(s.start)}–{fmt(s.end)} ({(s.end - s.start).toFixed(1)}s)</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="border-t border-white/[0.06] pt-4">
                      <p className="mb-2 text-[13px] font-semibold text-text">Translate or dub the captions</p>
                      <TranslatePanel disabled={isProcessing} />
                    </div>
                  </div>
                )}

                {railTool === 'captions' && <CaptionsPanel history={studioHistory} presetsFirst />}

                {railTool === 'library' && (
                  <InlineMyLibrary
                    onAddAtPlayhead={async (it) => {
                      const at = playhead.get();
                      if (it.kind === 'audio') {
                        const sfx = [...(clip.edits?.sfx ?? []), { id: `sfx_${Date.now().toString(36)}`, sound: `file:${it.fileId}`, at }];
                        await updateEdits({ sfx });
                        setRailTool('audio');
                      } else {
                        const len = Math.min(3, it.duration ?? 3, Math.max(0.5, clip.duration));
                        const start = Math.max(clip.start_time, Math.min(clip.end_time - len, at));
                        const item: ClipBroll = {
                          id: `broll_${Date.now().toString(36)}`,
                          startSec: start,
                          endSec: start + len,
                          fileId: it.fileId,
                          label: it.name.replace(/\.[^.]+$/, ''),
                          kind: it.kind === 'image' ? 'image' : 'video',
                          transition: exportStyles.broll_transition ?? 'fade',
                        };
                        const { placeBroll } = await import('@/lib/brollTimeline');
                        await updateEdits({ brolls: placeBroll(clip.edits?.brolls ?? [], item) });
                        setSelectedBrollId(item.id);
                      }
                    }}
                    onOpenFullLibrary={() => setRoute('assets')}
                  />
                )}
                <LibraryManager open={libraryOpen} onClose={() => setLibraryOpen(false)} />

                {railTool === 'brand' && (
                  <div className="space-y-5">
                    <LogoPanel />
                    <div className="border-t border-border pt-4"><BrandTextPanel /></div>
                    <div className="border-t border-border pt-4"><EditorBrandKitPanel /></div>
                  </div>
                )}

                {railTool === 'broll' && (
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

                {railTool === 'transitions' && (
                  <div className="space-y-4">
                    <p className="text-xs leading-5 text-text-dim">For every clip, the same as the brand kit’s B-roll section. A single piece can have its own in the B-roll tool.</p>
                    <BrollLookSettings history={studioHistory} />
                  </div>
                )}

                {railTool === 'text' && (
                  <div className="-mt-2">
                    <ToolSection id="title" title="Title" hint="The words on top of this clip" defaultOpen>
                      <ClipTitleEditor key={clip.clip_id} clip={clip} updateEdits={updateEdits} />
                    </ToolSection>
                    <ToolSection id="title-style" title="Title style" hint="Font, colours, size and position · every clip">
                      <TitlePanel history={studioHistory} clip={clip} narrow />
                    </ToolSection>
                    <ToolSection id="texts" title="Texts" hint="Labels, callouts, stats: add as many as you like, each with its own time on screen" defaultOpen>
                      <TextsTool clip={clip} getPlayhead={playhead.get} updateEdits={updateEdits} />
                    </ToolSection>
                    <ToolSection id="lower-thirds" title="Name tags & places" hint="Who’s talking, where you are">
                      <LowerThirdsTool clip={clip} getPlayhead={playhead.get} updateEdits={updateEdits} />
                    </ToolSection>
                  </div>
                )}

                {railTool === 'speed' && (
                  <SpeedPanel clip={clip} updateEdits={updateEdits} getPlayhead={playhead.get} />
                )}

                {railTool === 'graphics' && (
                  <div className="space-y-4">
                    <ColorPanel history={studioHistory} />
                    <div className="border-t border-border pt-4">
                      <button
                        type="button"
                        onClick={() => setLayoutMenuOpen(true)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-panel py-2 text-xs font-medium text-text hover:bg-panel-light"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Split-screen &amp; framing options
                      </button>
                    </div>
                  </div>
                )}

                {railTool === 'audio' && (
                  <SfxPanel
                    clip={clip}
                    getPlayhead={playhead.get}
                    onSeek={seekToSrcSec}
                    updateEdits={updateEdits}
                    selectedId={selectedSfxId}
                    onSelect={setSelectedSfxId}
                    replaceRequest={replaceReq && replaceReq.kind !== 'broll' ? replaceReq as { kind: 'sfx' | 'music' | 'music-open'; id?: string; n: number } : null}
                    extra={<SoundDrop title="Voice-over"><VoiceOverTool clip={clip} getPlayhead={playhead.get} updateEdits={updateEdits} /></SoundDrop>}
                  />
                )}
                </ExportHistory.Provider>
              </div>
            </section>
          )}

          {/* Tool rail */}
          <nav
            aria-label="Editor tools"
            className="flex shrink-0 flex-row gap-1 overflow-x-auto bg-background p-1.5 lg:w-[70px] lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto"
          >
            {RIGHT_RAIL.map(({ id, label, icon: Icon }) => {
              const active = railTool === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRailTool((cur) => (cur === id ? null : id))}
                  aria-pressed={active}
                  className={cn(
                    'flex shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-center transition-colors focus-visible:outline-2 focus-visible:outline-accent lg:w-full',
                    active ? 'bg-white/[0.08] text-text' : 'text-text-muted hover:bg-white/[0.04] hover:text-text',
                  )}
                >
                  <Icon className={cn('h-[18px] w-[18px]', active ? 'text-accent' : '')} strokeWidth={1.8} />
                  <span className="whitespace-nowrap text-[11px] font-medium leading-tight">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* ─── 3. Playback bar and timeline ─── */}
      <div className="shrink-0 border-t border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTimelineOpen((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted hover:bg-white/[0.06] hover:text-text"
            >
              {timelineOpen ? <PanelBottomClose className="h-3.5 w-3.5" /> : <PanelBottomOpen className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{timelineOpen ? 'Hide timeline' : 'Show timeline'}</span>
            </button>
            {cutInfo.ranges.length > 0 && (
              <button
                type="button"
                onClick={() => setPreviewCutsOn((v) => !v)}
                title={previewCutsOn ? 'Playing with cuts. Click to hear the uncut clip.' : 'Playing uncut. Click to hear it with the cuts.'}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-text-muted ring-1 ring-white/[0.1] hover:text-text"
              >
                {previewCutsOn ? <Eye className="h-3.5 w-3.5 text-accent" /> : <EyeOff className="h-3.5 w-3.5" />}
                Final {fmt(exportedLen)}
              </button>
            )}
          </div>

          {/* Centered Play Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { player?.pause(); seekToSrcSec(clip.start_time); }}
              aria-label="Back to start"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text"
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              disabled={!player}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-[#1a1408] hover:bg-accent-hover disabled:opacity-40"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" fill="currentColor" /> : <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" />}
            </button>
            <button
              type="button"
              onClick={() => seekByFrames(15)}
              aria-label="Step forward"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-text-muted hover:bg-white/[0.08] hover:text-text"
            >
              <SkipForward className="h-3.5 w-3.5" />
            </button>
            <span className="ml-1 text-xs text-text tabular-nums">
              <LivePlayhead playhead={playhead}>{(t) => fmt(t - clip.start_time)}</LivePlayhead>
              <span className="text-text-dim"> / {fmt(clip.duration)}</span>
            </span>
          </div>

          <span className="hidden items-center gap-3 text-[11px] text-text-dim md:flex">
            <span><kbd className="rounded px-1 ring-1 ring-white/10">Space</kbd> play</span>
            <span><kbd className="rounded px-1 ring-1 ring-white/10">J</kbd> <kbd className="rounded px-1 ring-1 ring-white/10">K</kbd> <kbd className="rounded px-1 ring-1 ring-white/10">L</kbd> scrub</span>
            <span><kbd className="rounded px-1 ring-1 ring-white/10">S</kbd> split B-roll</span>
          </span>
        </div>

        {timelineOpen && (
          <div className="relative flex shrink-0 flex-col border-t border-border" style={{ height: `${timelineH}px` }}>
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize timeline"
              onPointerDown={(e) => {
                e.preventDefault();
                const y0 = e.clientY;
                const h0 = timelineH;
                const move = (ev: PointerEvent) => setTimelineH(Math.max(120, Math.min(timelineDragMax, h0 - (ev.clientY - y0))));
                const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', up);
              }}
              onDoubleClick={() => setTimelineH(null)}
              title="Drag to resize. Double-click to fit."
              className="group flex h-2.5 shrink-0 cursor-row-resize items-center justify-center"
            >
              <span className="h-1 w-10 rounded-full bg-white/15 group-hover:bg-accent" />
            </div>
            <div ref={timelineBodyRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
              <ClipTimeline
                clip={clip}
                playhead={playhead}
                cutRanges={cutInfo.ranges}
                selectedBrollId={selectedBrollId}
                onSelectBroll={(id) => { setSelectedBrollId(id); if (id) setRailTool('broll'); }}
                onSeek={seekToSrcSec}
                onTrim={(s, e) => { void updateClip(clip.clip_id, { start_time: s, end_time: e }); }}
                onBrollChange={(brolls) => void updateEdits({ brolls: brolls.length ? brolls : undefined })}
                onBrollAdd={() => setRailTool('broll')}
                selectedSfxId={selectedSfxId}
                onSelectSfx={(id) => { setSelectedSfxId(id); if (id) setRailTool('audio'); }}
                onSfxChange={(sfx) => void updateEdits({ sfx: sfx?.length ? sfx : undefined })}
                videoDurationSec={videoDuration}
                titleLabel={clip.edits?.customTitle ?? clip.title}
                onReplace={(kind, id) => {
                  setReplaceReq({ kind, id, n: Date.now() });
                  if (kind === 'broll') { if (id) setSelectedBrollId(id); setRailTool('broll'); }
                  else { if (kind === 'sfx' && id) setSelectedSfxId(id); setRailTool('audio'); }
                }}
                onOpenTitle={() => setRailTool('text')}
                titleRange={titleRangeOf(clip, titleShowSeconds)}
                onTitleRange={(r) => void updateEdits({ titleRange: r })}
                musicRange={musicRangeOf(clip)}
                musicFades={clip.edits?.music}
                onMusicRange={(r) => void updateEdits({
                  music: {
                    ...clip.edits?.music,
                    start: r.start <= clip.start_time + 0.01 ? undefined : r.start,
                    end: r.end >= clip.end_time - 0.01 ? undefined : r.end,
                  },
                })}
                onOpenMusic={() => { setRailTool('audio'); setReplaceReq({ kind: 'music-open', n: Date.now() }); }}
                musicLabel={musicLabel(resolvedMusic)}
                logoLabel={project.logo_config?.filename ?? null}
                transcriptWords={words}
                brollUrls={brollUrls}
                audioPeaks={clipPeaks}
                onLanesChange={(lanesOff) => void updateEdits({ lanesOff: Object.values(lanesOff).some(Boolean) ? lanesOff : undefined })}
              />
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <TemplateGalleryModal open={templateModalOpen} onClose={() => setTemplateModalOpen(false)} clipId={clip.clip_id} clipName={clip.edits?.customTitle ?? clip.title} />
      {thumbOpen && videoOpfsId && (
        <ThumbnailStudio open onClose={() => setThumbOpen(false)} videoId={videoOpfsId} clips={clips} focusClipId={clip.clip_id} playheadSec={thumbAt} />
      )}
      {followAt != null && videoOpfsId && (
        <FollowPicker clip={clip} videoOpfsId={videoOpfsId} at={followAt} onClose={() => setFollowAt(null)} updateEdits={updateEdits} />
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

// ─── Memoized Remotion Preview (zero re-renders on playhead ticks) ──────────
const EditPreview = memo(function EditPreview({
  clip, videoUrl, width, height, musicSrc, musicVolume, logoSrc, logo, brollUrls, box, sourceAspect, onPlayer, wordTimes, keeps, videoOffsetSec, playbackRate,
}: {
  playbackRate?: number;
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
    .sort((a, b) => (a.track ?? 0) - (b.track ?? 0))
    .map((b) => {
      const src = brollUrls[b.id];
      if (!src) return null;
      return {
        src,
        startFrame: Math.max(0, Math.round((b.startSec - clip.start_time) * PREVIEW_FPS)),
        durationInFrames: Math.max(1, Math.round((b.endSec - b.startSec) * PREVIEW_FPS)),
        kind: b.kind, transition: b.transition, transitionOut: b.transitionOut, mediaOffsetSec: b.mediaOffsetSec,
        placement: b.placement ?? null, crop: b.crop ?? null, grade: b.grade, fit: b.fit, hud: b.hud,
        seed: seedFrom(b.id.split('@')[0]), scene: b.scene, bigWord: b.bigWord, maskSrc: brollUrls[`${b.id}#mask`],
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
      playbackRate={playbackRate}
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

function InlineMyLibrary({ onAddAtPlayhead, onOpenFullLibrary }: { onAddAtPlayhead: (item: LibraryItem) => Promise<void>; onOpenFullLibrary: () => void }) {
  const [items, setItems] = useState<LibraryItem[]>([]);
  useEffect(() => {
    const load = () => { void loadLibrary().then(setItems); };
    load();
    return onLibraryChange(load);
  }, []);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-text-muted">{items.length} media items</span>
        <button type="button" onClick={onOpenFullLibrary} className="text-xs font-medium text-accent hover:underline">
          Manage library →
        </button>
      </div>
      {items.length === 0 ? (
        <div className="rounded-xl border border-border bg-panel p-4 text-center">
          <p className="text-xs text-text-muted">Upload reusable B-roll photos, videos, or audio in Asset library to drop them here in 1 click.</p>
          <button type="button" onClick={onOpenFullLibrary} className="mt-3 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-black">
            Open Asset library
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {items.slice(0, 20).map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => void onAddAtPlayhead(it)}
              className="group overflow-hidden rounded-xl border border-border bg-panel text-left hover:border-border-light"
            >
              <div className="aspect-[4/3] w-full bg-black">
                {it.thumb ? <img src={it.thumb} alt={it.name} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-[10px] uppercase text-text-muted">{it.kind}</div>}
              </div>
              <p className="truncate px-2 py-1 text-[11px] text-text">{it.name}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ClipTitleEditor({ clip, updateEdits }: { clip: ClipData; updateEdits: (p: Partial<ClipEdits>) => Promise<void> }) {
  const customFonts = useCustomFonts();
  const templateTitleOn = useStyleStore((st) => st.styles.title.enabled !== false);
  const hidden = clip.edits?.customTitle === '' || (!templateTitleOn && !clip.edits?.titleShow);
  const value = clip.edits?.customTitle ?? clip.title;
  const title = useDraft(hidden ? '' : value, (v) => void updateEdits({ customTitle: v === clip.title ? undefined : v, titleColors: autoTitleColors(v) }));
  const tStyle = useStyleStore((st) => st.styles.title);
  const palette = [tStyle.font_color, tStyle.highlight_color ?? '#FFD23F', tStyle.accent_color ?? '#FF4D4D'];
  const wordColors = clip.edits?.titleColors ?? autoTitleColors(value);
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label htmlFor="opus-clip-title" className="text-xs font-semibold text-text-muted">Headline over video</label>
        <button
          type="button"
          onClick={() => { void navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1200); }}
          className="text-xs text-text-muted hover:text-text"
          title="Copy title"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-accent" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
      <textarea
        id="opus-clip-title"
        rows={2}
        value={title.value}
        disabled={hidden}
        onChange={(e) => title.onChange(e.target.value)}
        onBlur={title.onBlur}
        placeholder="Write a hook headline…"
        className="w-full resize-none rounded-xl border border-border bg-panel px-3 py-2 text-xs text-text outline-none focus:border-accent disabled:opacity-40"
      />
      {!hidden && value.trim() && (
        <div className="flex flex-wrap gap-1">
          {value.trim().split(/\s+/).map((w, i) => (
            <button
              key={i}
              type="button"
              onClick={() => {
                const next = [...wordColors];
                next[i] = ((next[i] ?? 0) + 1) % 3;
                void updateEdits({ titleColors: next });
              }}
              className="rounded-md bg-black/40 px-2 py-0.5 text-xs font-semibold ring-1 ring-border"
              style={{ color: palette[wordColors[i] ?? 0] }}
            >
              {w}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-xs text-text hover:bg-panel-light"
        >
          {hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          {hidden ? 'Show title' : 'Hide title'}
        </button>
        {clip.edits?.customTitle != null && !hidden && (
          <button
            type="button"
            onClick={() => void updateEdits({ customTitle: undefined })}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Original
          </button>
        )}
      </div>
      <div>
        <label className="mb-1 block text-xs text-text-muted">Title font</label>
        <Select
          ariaLabel="Title font"
          className="w-full"
          value={clip.edits?.titleFont ?? ''}
          onChange={(v) => void updateEdits({ titleFont: v || undefined })}
          options={[
            { value: '', label: 'Brand kit default' },
            ...customFonts.map((f) => ({ value: f.family, label: f.family, group: 'Your fonts', style: { fontFamily: `'${f.family}'` } })),
            ...FONT_OPTIONS.map((f) => ({ value: f, label: f, group: 'Built-in fonts', style: { fontFamily: `'${f}', sans-serif` } })),
          ]}
        />
      </div>
      <PostCaptionInline clip={clip} />
    </div>
  );
}

function PostCaptionInline({ clip }: { clip: ClipData }) {
  const updateClip = useClipStore((s) => s.updateClip);
  const desc = useDraft(clip.description ?? '', (v) => void updateClip(clip.clip_id, { description: v }));
  const tags = (clip.hashtags ?? []).join(' ');
  const [copiedAll, setCopiedAll] = useState(false);
  const full = [clip.edits?.customTitle ?? clip.title, clip.description, tags].filter(Boolean).join('\n\n');
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-text-muted">Social post caption</span>
        <button
          type="button"
          onClick={() => { void navigator.clipboard.writeText(full); setCopiedAll(true); setTimeout(() => setCopiedAll(false), 1200); }}
          className="inline-flex items-center gap-1 text-[11px] text-text hover:text-text"
        >
          {copiedAll ? <Check className="h-3 w-3 text-accent" /> : <CopyPlus className="h-3 w-3" />} Copy all
        </button>
      </div>
      <textarea
        rows={2}
        value={desc.value}
        onChange={(e) => desc.onChange(e.target.value)}
        onBlur={desc.onBlur}
        placeholder="Post caption…"
        className="w-full resize-none rounded-xl border border-border bg-panel px-2.5 py-2 text-xs text-text outline-none"
      />
      <input
        key={clip.clip_id}
        defaultValue={tags}
        onBlur={(e) => void updateClip(clip.clip_id, { hashtags: e.target.value.split(/[\s,]+/).filter(Boolean).map((t) => (t.startsWith('#') ? t : `#${t}`)) })}
        placeholder="#hashtags"
        className="h-8 w-full rounded-xl border border-border bg-panel px-2.5 text-xs text-text outline-none"
      />
    </div>
  );
}

function EditorBrandKitPanel() {
  const [saved, setSaved] = useState<Template[]>([]);
  useEffect(() => {
    const load = () => { void savedTemplates().then(setSaved); };
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => window.removeEventListener('openclip:templates-changed', load);
  }, []);
  return <BrandKitPanel existing={saved} onImported={() => window.dispatchEvent(new Event('openclip:templates-changed'))} />;
}

