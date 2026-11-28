import { TemplateGalleryModal, useCurrentTemplateName, useClipTemplateName } from '@/components/templates/TemplateGallery';
import { ThumbnailStudio } from '@/components/thumbnails/ThumbnailStudio';
import { useLibrary } from '@/components/broll/BrollLibrary';
import { useState, useEffect } from 'react';
import {
  Play, Square, CheckCircle2, XCircle, Loader2, RefreshCw, CheckSquare,
  Square as SquareIcon, Layers, Download, Crosshair, Pencil, Music2,
  AudioLines, Film, Captions, Monitor, Wand2, Volume2, ZoomIn, Highlighter, Smile, Users, ShieldAlert, Clapperboard, Flag, Drum, ScanEye, AlertTriangle,
  Search, ArrowUpDown, Heart, Bookmark, ChevronDown, FolderPlus,
  ImageDown,
} from 'lucide-react';
import { useProcessingStore } from '@/stores/processingStore';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useStyleStore } from '@/stores/styleStore';
import { FORMAT_PRESETS, formatAspect } from '@/types';
import type { ClipData } from '@/types';
import { AspectGlyph } from '@/components/styles/ExportFormatPanel';
import { TranslatePanel } from './TranslatePanel';
import { dubVoiceFor } from '@/lib/dubVoice';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import { FACE_MODEL, OBJECT_MODEL } from '@/services/modelManager';
import { useSettingsStore } from '@/stores/settingsStore';

import { useUIStore } from '@/stores/uiStore';
import { Select } from '@/components/ui/Select';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { cn } from '@/lib/cn';
import { templateDuck } from '@/lib/musicPlan';

export function ProcessingPanel({ compact = false }: { compact?: boolean }) {
  const {
    isProcessing, clipProgress, completedClips, failedClips, totalClips,
    renderClips, cancelRendering, downloadClip, resumeQueue,
    outputBlobs,
  } = useProcessingStore();
  const project = useProjectStore((s) => s.currentProject);
  const clips = useClipStore((s) => s.clips);
  const updateClip = useClipStore((s) => s.updateClip);

  const { styles, setExportSettings } = useStyleStore();
  const { pexelsKey, pixabayKey, openSettings } = useSettingsStore();
  const hasBrollKey = !!(pexelsKey || pixabayKey);
  const hasTranscript = !!(project?.whisper_words || project?.srt_file);
  const libraryCount = useLibrary()?.length ?? 0;
  const [thumbOpen, setThumbOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const templateName = useCurrentTemplateName();
  const brollReady = true; // your library, stock video (with a key), or free photos
  const exp = styles.export;
  const faceNeeded = exp.face_tracking !== false || !!exp.auto_split_faces || !!exp.auto_split_screen_share;
  const { ready: faceReady } = useModelStatus(FACE_MODEL);
  const { ready: objectReady } = useModelStatus(OBJECT_MODEL);
  const heavySummary = listOrNone([exp.subject_tracking && 'Subject tracking', exp.export_4k && '4K', dubVoiceFor(exp) && 'Dubbed']);
  const framingSummary = listOrNone([
    exp.face_tracking !== false && (exp.face_tracking_mode === 'active' ? 'Follows the speaker' : 'Auto-center'),
    exp.auto_split_faces && 'Two-face split', exp.auto_split_screen_share && 'Screen-share split', exp.auto_zoom && 'Auto zoom',
  ]) + (faceNeeded && faceReady === false ? ' · needs face detection' : '');
  const captionSummary = listOrNone([
    exp.caption_language && exp.caption_language !== 'original' && `Translated (${exp.caption_language.toUpperCase()})`,
    exp.keyword_highlight && 'Keywords', exp.auto_emoji && 'Emoji', exp.censor_captions && (exp.censor_bleep ? 'Censored + bleep' : 'Censored'),
  ]);
  const extrasSummary = listOrNone([exp.intro_card && 'Intro card', exp.outro_card && 'End card', exp.fade_transitions && 'Fades']);
  const audioSummary = listOrNone([
    exp.remove_silences && 'Silence removal', exp.clean_audio && 'Enhanced speech', exp.normalize_audio && 'Even loudness',
    exp.music_duck && 'Music lowered under speech',
    exp.broll && brollReady && 'B-roll', exp.sound_effects && 'Sound effects',
  ]);

  const [selectedClips, setSelectedClips] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<string>('all'); // 'all' | 'pending' | 'completed' | 'favorite' | 'col:<name>'
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'index' | 'score' | 'duration'>('index');
  const [resumeAvailable, setResumeAvailable] = useState(false);


  useEffect(() => {
    try {
      const raw = localStorage.getItem('openclip_pending_render_queue');
      const pending = raw ? JSON.parse(raw) as { projectId?: string; clipIds?: string[]; completed?: string[] } : null;
      setResumeAvailable(!!pending && pending.projectId === project?.project_id && (pending.clipIds?.length ?? 0) > (pending.completed?.length ?? 0));
    } catch { setResumeAvailable(false); }
  }, [project?.project_id, isProcessing]);

  useEffect(() => {
    if (clips.length > 0) {
      setSelectedClips(new Set(clips.map((c) => c.clip_id)));
    }
  }, [clips.length]);

  const hasVideo = !!project?.video_file;

  const handleStart = async () => {
    if (!project || selectedClips.size === 0) return;
    const clipIds = [...selectedClips];
    await renderClips(clipIds);
  };

  const handleRerender = async (clipId: string) => {
    await renderClips([clipId]);
  };

  // Per-clip changes now live in the Edit tab.
  const openInEdit = (clipId: string) => {
    useClipStore.getState().selectClip(clipId);
    useUIStore.getState().setActiveTab('edit');
  };
  const musicTracks = project?.music_tracks ?? [];

  const toggleClipSelected = (clipId: string) => {
    setSelectedClips((prev) => {
      const next = new Set(prev);
      if (next.has(clipId)) next.delete(clipId);
      else next.add(clipId);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedClips.size === clips.length) setSelectedClips(new Set());
    else setSelectedClips(new Set(clips.map((c) => c.clip_id)));
  };

  const overallPercent = totalClips > 0
    ? ((completedClips + failedClips) / totalClips) * 100
    : 0;

  const allSelected = selectedClips.size === clips.length;
  const allCollections = [...new Set(clips.flatMap((c) => c.collections ?? []))].sort((a, b) => a.localeCompare(b));
  const visibleClips = [...clips]
    .filter((clip) => filter === 'all' || (filter === 'favorite' ? !!clip.favorite : filter.startsWith('col:') ? !!clip.collections?.includes(filter.slice(4)) : clip.status === filter))
    .filter((clip) => !query.trim() || `${clip.title} ${clip.preview_text}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => sortBy === 'score' ? b.score - a.score : sortBy === 'duration' ? b.duration - a.duration : a.index - b.index);

  if (!hasVideo) {
    return (
      <div className="rounded-2xl glass p-10 text-center text-text-muted text-sm animate-rise">
        Import a video file first to process clips.
      </div>
    );
  }

  // ─── Status copy for the Queue Status panel ────────────────────────────
  const queueStatus = isProcessing
    ? { label: 'Processing', tone: 'bg-warning/15 text-warning border-warning/30' }
    : completedClips > 0 || failedClips > 0
      ? { label: 'Complete', tone: 'bg-success/15 text-success border-success/30' }
      : { label: 'Ready', tone: 'bg-success/15 text-success border-success/30' };

  return (
    <div className={cn('grid gap-6', compact ? 'items-start quick-processing xl:grid-cols-[minmax(0,1fr)_270px]'
      // Desktop: both columns end at the same line; each scrolls inside itself.
      : 'items-start lg:h-[calc(100dvh-200px)] lg:min-h-[560px] lg:grid-cols-[1fr_360px] lg:items-stretch xl:grid-cols-[1fr_400px]')}>
      {/* ─── Left Column: Active Queue ───────────────────────────────── */}
      <div className="flex min-w-0 flex-col gap-6 lg:min-h-0">
        {resumeAvailable && !isProcessing && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/25 bg-warning/10 px-3 py-2.5 text-xs text-text-muted">
            <span>An unfinished render queue is available from this project.</span>
            <button onClick={() => { void resumeQueue(); setResumeAvailable(false); }} className="rounded-lg bg-white px-3 py-1.5 font-semibold text-black hover:bg-accent-hover">Resume queue</button>
          </div>
        )}
        {/* ─── Overall progress (only while processing) ─────────────────── */}
        {isProcessing && (
          <div className="rounded-2xl glass-subtle p-4 animate-rise">
            <div className="flex justify-between text-xs text-text-muted mb-2">
              <span className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Overall Progress</span>
              </span>
              <span className="font-mono">{completedClips + failedClips} / {totalClips}</span>
            </div>
            <div className="relative h-2 bg-white/8 rounded-full overflow-hidden progress-shimmer">
              <div
                className="h-full bg-white transition-all duration-500 rounded-full"
                style={{ width: `${overallPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* ─── Active Queue ─────────────────────────────────────────────── */}
        {clips.length > 0 && (
          <section className={cn('rounded-2xl p-5 animate-rise', compact ? 'quick-panel-soft' : 'glass hairline-top lg:flex lg:min-h-0 lg:flex-1 lg:flex-col')} style={{ animationDelay: '140ms' }}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[15px] font-semibold text-text">Clips <span className="ml-1 font-normal text-text-dim tabular">{clips.length}</span></h3>
              <button type="button" onClick={() => setThumbOpen(true)} disabled={!project?.video_file?.path}
                className="ml-auto mr-3 flex items-center gap-1.5 text-xs text-text-muted hover:text-text disabled:opacity-40">
                <ImageDown className="h-3.5 w-3.5" /> Thumbnails
              </button>
              {thumbOpen && project?.video_file?.path && (
                <ThumbnailStudio open onClose={() => setThumbOpen(false)} videoId={project.video_file.path} clips={clips} />
              )}
              {!isProcessing && (
                <button
                  onClick={toggleAll}
                  className="flex items-center gap-1.5 text-xs text-text-muted hover:text-text"
                >
                  {allSelected ? <CheckSquare className="w-3.5 h-3.5" /> : <SquareIcon className="w-3.5 h-3.5" />}
                  {allSelected ? 'Deselect all' : 'Select all'}
                </button>
              )}
            </div>

            {/* One template for every clip in the queue. */}
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-[13px] font-medium text-text-muted">Template</span>
              <button type="button" disabled={isProcessing} onClick={() => setGalleryOpen(true)} aria-label="Choose a template for all clips"
                className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-black/25 px-3 py-2 text-left text-[13px] text-text ring-1 ring-white/10 hover:ring-white/25 disabled:opacity-50">
                <span className="truncate">{templateName}</span>
                <span className="shrink-0 text-xs text-text-muted">Change</span>
              </button>
              <TemplateGalleryModal open={galleryOpen} onClose={() => setGalleryOpen(false)} />
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-2">
              <label className="flex min-w-[180px] flex-1 items-center gap-2 rounded-lg border border-white/8 bg-white/[.035] px-2.5 py-1.5 text-xs text-text-muted">
                <Search className="h-3.5 w-3.5" />
                <input aria-label="Search clips" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search clips" className="min-w-0 flex-1 bg-transparent text-xs text-text outline-none placeholder:text-text-dim" />
              </label>
              <Select ariaLabel="Filter clips" size="sm" value={filter} onChange={(v) => setFilter(v)}
                options={[{ value: 'all', label: 'All clips' }, { value: 'pending', label: 'Pending' }, { value: 'completed', label: 'Completed' }, { value: 'favorite', label: 'Favorites' },
                  ...allCollections.map((c) => ({ value: `col:${c}`, label: c, group: 'Collections' }))]} />
              <Select ariaLabel="Sort clips" size="sm" icon={<ArrowUpDown />} value={sortBy} onChange={(v) => setSortBy(v as typeof sortBy)}
                options={[{ value: 'index', label: 'Original order' }, { value: 'score', label: 'Highest score' }, { value: 'duration', label: 'Longest first' }]} />
            </div>

            {(completedClips > 0 || failedClips > 0) && (
              <div className="flex items-center gap-4 mb-3 text-xs">
                <span className="text-success flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> {completedClips} done
                </span>
                {failedClips > 0 && (
                  <span className="text-error flex items-center gap-1.5">
                    <XCircle className="w-3.5 h-3.5" /> {failedClips} failed
                  </span>
                )}
              </div>
            )}

            <div className="space-y-2 lg:-mr-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-2">
              {visibleClips.map((clip, idx) => {
                const progress = clipProgress[clip.clip_id];
                const pct = progress?.percent ?? 0;
                const eta = progress?.eta ?? 0;
                const phase = progress?.phase ?? '';
                const currFps = progress?.currentFps ?? 0;
                const status = progress?.phase === 'done' ? 'completed'
                  : progress?.phase === 'failed' ? 'failed'
                  : progress?.percent != null && isProcessing ? 'processing'
                  // A render that was stopped (tab closed, cancelled) isn't still running.
                  : clip.status === 'processing' && !isProcessing ? 'pending'
                  : clip.status;
                const isSelected = selectedClips.has(clip.clip_id);
                const isCompleted = status === 'completed';
                const isFailed = status === 'failed';
                const isActive = status === 'processing';
                const hasOutput = !!outputBlobs[clip.clip_id];

                return (
                  <div
                    key={clip.clip_id}
                    className={cn(
                      'group rounded-xl glass-subtle p-3 transition-all duration-300',
                      isActive && 'ring-1 ring-white/15 shadow-soft',
                      !isSelected && !isActive && 'opacity-60',
                    )}
                    style={{ animationDelay: `${160 + idx * 30}ms` }}
                  >
                    <div className={cn('flex items-start gap-3', compact && 'quick-queue-row')}>
                      {!isProcessing && (
                        <input
                          type="checkbox"
                          aria-label={`Select clip ${clip.index}`}
                          checked={isSelected}
                          onChange={() => toggleClipSelected(clip.clip_id)}
                          className="mt-1 w-4 h-4 rounded accent-white shrink-0"
                        />
                      )}

                      <ClipThumbnail
                        fileId={project?.video_file?.file_id}
                        timeSec={clip.start_time + Math.min(2, clip.duration / 2)}
                        className="w-24 aspect-video self-start rounded-lg overflow-hidden ring-1 ring-white/8 shrink-0"
                      />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-mono text-text-dim">#{clip.index}</span>
                            <span className="text-sm text-text font-medium truncate">{clip.title || 'Untitled'}</span>
                            <button
                              onClick={() => updateClip(clip.clip_id, { favorite: !clip.favorite })}
                              className="shrink-0 rounded p-0.5 text-text-dim hover:text-warning"
                              title={clip.favorite ? 'Remove favorite' : 'Favorite clip'}
                              aria-label={clip.favorite ? 'Remove favorite' : 'Favorite clip'}
                            >
                              {compact ? <Bookmark className={cn('h-4 w-4', clip.favorite && 'fill-[#9aefc1] text-[#9aefc1]')} /> : <Heart className={cn('h-3.5 w-3.5', clip.favorite && 'fill-warning text-warning')} />}
                            </button>
                            <CollectionsButton clip={clip} all={allCollections} />
                            <span className="text-xs text-text-dim shrink-0 px-1.5 py-0.5 rounded-md bg-white/5 border border-white/8">
                              {clip.duration.toFixed(0)}s
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isActive && (
                              <>
                                <Loader2 className="w-3.5 h-3.5 text-text/80 animate-spin" />
                                {currFps > 0 && <span className="text-xs text-text-dim font-mono">{currFps}fps</span>}
                                <span className="text-xs text-text-muted font-mono">{Math.round(pct)}%{eta > 0 ? ` · ${eta >= 90 ? `${Math.round(eta / 60)} min` : `${Math.ceil(eta)} s`} left` : ''}</span>
                              </>
                            )}
                            {isCompleted && <CheckCircle2 className="w-4 h-4 text-success" />}
                            {isFailed && <XCircle className="w-4 h-4 text-error" />}
                          </div>
                        </div>

                        {clip.scoreReasons && clip.scoreReasons.length > 0 && (
                          <div className="mb-2 flex flex-wrap gap-1">
                            {clip.scoreReasons.slice(0, 3).map((reason) => (
                              <span key={reason} className="rounded-md border border-white/8 bg-white/[.035] px-1.5 py-0.5 text-xs text-text-dim" title="Why this clip was selected">
                                {reason}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Phase label */}
                        {phase && isActive && (
                          <p className="text-xs text-text-dim mb-1.5">{PHASE_LABEL[phase] ?? `${phase[0].toUpperCase()}${phase.slice(1)}…`}</p>
                        )}

                        {/* Template + action buttons */}
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          {musicTracks.length > 0 && (
                            <Select ariaLabel={`Music for clip ${clip.index}`} size="sm" icon={<Music2 />} className="min-w-0 max-w-[220px]" disabled={isActive}
                              value={clip.edits?.musicTrack ?? ''}
                              onChange={(v) => void useClipStore.getState().updateClipEdits(clip.clip_id, { musicTrack: v || undefined })}
                              options={[
                                { value: '', label: 'Project music', hint: musicTracks.find((t) => t.selected)?.filename ?? 'None selected' },
                                { value: 'none', label: 'No music' },
                                ...musicTracks.map((t) => ({ value: t.path, label: t.filename, group: 'Your music' })),
                              ]} />
                          )}

                          {(isCompleted || isFailed) && !isProcessing && (
                            <ActionPill
                              onClick={() => handleRerender(clip.clip_id)}
                              tone="neutral"
                              icon={<RefreshCw className="w-3 h-3" />}
                            >
                              {isFailed ? 'Retry' : 'Re-render'}
                            </ActionPill>
                          )}

                          {!isActive && !isProcessing && <ClipTemplatePill clipId={clip.clip_id} clipName={clip.title} templateId={clip.edits?.templateId} />}

                          {!isActive && !isProcessing && (
                            <ActionPill
                              onClick={() => openInEdit(clip.clip_id)}
                              tone="neutral"
                              icon={<Pencil className="w-3 h-3" />}
                            >
                              Edit
                            </ActionPill>
                          )}

                          {hasOutput && (
                            <ActionPill
                              onClick={() => downloadClip(clip.clip_id)}
                              tone="success"
                              icon={<Download className="w-3 h-3" />}
                            >
                              Save
                            </ActionPill>
                          )}
                        </div>

                        {/* Progress bar */}
                        <div
                          className={cn(
                            'relative h-1.5 bg-white/8 rounded-full overflow-hidden',
                            isActive && 'progress-shimmer',
                          )}
                        >
                          <div
                            className={cn(
                              'h-full transition-all duration-300 rounded-full',
                              isCompleted ? 'bg-success' :
                              isFailed ? 'bg-error' :
                              isActive ? 'bg-white' : 'bg-white/15'
                            )}
                            style={{ width: `${isCompleted ? 100 : pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* ─── Right Column: Batch Options + Queue Status ────────────── */}
      <div className={cn('flex min-w-0 flex-col gap-6', compact ? 'xl:sticky xl:top-28' : 'lg:min-h-0')}>
        {/* Export action: the one primary action of this page, kept at the top. */}
        <section className="rounded-2xl glass p-5" aria-label="Export">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-text">
                {isProcessing ? 'Exporting…' : `${selectedClips.size} of ${clips.length} ${clips.length === 1 ? 'clip' : 'clips'} selected`}
              </p>
              <p className="mt-0.5 text-[13px] text-text-dim">{FORMAT_LABEL[styles.export.format] ?? '9:16 vertical'} · rendered on this computer</p>
            </div>
            <span className={cn('shrink-0 px-2 py-0.5 rounded-md text-xs font-semibold border', queueStatus.tone)}>{queueStatus.label}</span>
          </div>
          <div className="mt-4">
            {isProcessing ? (
              <button
                onClick={cancelRendering}
                className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-error/15 hover:bg-error/25 text-error font-semibold text-sm border border-error/30"
              >
                <Square className="w-3.5 h-3.5" />
                Cancel Processing
              </button>
            ) : (
              <button
                onClick={handleStart}
                disabled={clips.length === 0 || selectedClips.size === 0}
                className={cn(
                  'w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-semibold text-sm',
                  clips.length === 0 || selectedClips.size === 0
                    ? 'bg-white/8 text-text-dim cursor-not-allowed'
                    : 'bg-white text-black hover:bg-accent-hover',
                )}
              >
                <Play className="w-3.5 h-3.5" strokeWidth={2.25} fill="currentColor" />
                {selectedClips.size > 1 ? `Export ${selectedClips.size} clips` : 'Export clip'}
              </button>
            )}
          </div>
        </section>

        {!compact && (
          <section
            className="rounded-2xl glass p-5 animate-rise hairline-top lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
            style={{ animationDelay: '40ms' }}
          >
            <h3 className="text-[15px] font-semibold text-text">Clip options</h3>
            <p className="mt-1 mb-3 text-[13px] text-text-dim">Applied to every clip you export. All processing runs on this computer. Set them up once: new projects start with the same choices.</p>
            <div role="radiogroup" aria-label="Clip shape" className="grid grid-cols-4 gap-1.5 pb-3">
              {SHAPES.map((shape) => {
                const active = (styles.export.format || 'match_source') === shape.key
                  || (shape.key === 'match_source' && ['vertical_9_16', 'tiktok', 'instagram_reels'].includes(styles.export.format));
                const preset = FORMAT_PRESETS[shape.key];
                return (
                  <button
                    key={shape.key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={isProcessing}
                    onClick={() => setExportSettings({ format: shape.key, width: preset.width, height: preset.height })}
                    className={cn('flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-xs disabled:opacity-50',
                      active ? 'bg-accent-soft text-text' : 'text-text-muted hover:bg-white/[0.05] hover:text-text')}
                  >
                    <AspectGlyph aspect={formatAspect(shape.key)} active={active} />
                    <span className="font-medium">{shape.label}</span>
                    <span className="text-text-dim">{shape.hint}</span>
                  </button>
                );
              })}
            </div>
            <QualityBlock disabled={isProcessing} />
            <OptionGroup title="Framing" summary={framingSummary}>
              {faceNeeded && faceReady === false && (
                <div className="py-3">
                  <ModelPrompt model={FACE_MODEL} compact />
                  <p className="mt-1.5 text-xs text-text-dim">Without it, clips are center-cropped and the face options below are skipped.</p>
                </div>
              )}
              <OptionToggle
                icon={<Crosshair className="w-3.5 h-3.5" />}
                title="Auto-center speaker"
                subtitle="Keeps the speaker’s face in frame."
                checked={styles.export.face_tracking !== false}
                onChange={(v) => setExportSettings({ face_tracking: v })}
                disabled={isProcessing}
              />
              <div className="pl-11">
                <OptionToggle
                  icon={<Users className="w-3.5 h-3.5" />}
                  title="Follow whoever is talking"
                  subtitle="With two or more people in the shot, cuts to the person whose mouth is moving."
                  checked={styles.export.face_tracking_mode === 'active'}
                  onChange={(v) => setExportSettings({ face_tracking_mode: v ? 'active' : 'smart' })}
                  disabled={isProcessing || styles.export.face_tracking === false}
                />
              </div>
              <div role="group" aria-label="Automatic split options" className="flex flex-col divide-y divide-border">
                <OptionToggle
                  icon={<Layers className="w-3.5 h-3.5" />}
                  title="Auto-split when several people are on screen"
                  subtitle="Two people stacked, three in thirds, four in a grid, each framed on their face. Decided shot by shot, so one clip can switch between full frame, split and screen share. Checked frame by frame, so exports take longer. Clips with a layout you set in Edit keep it."
                  checked={!!styles.export.auto_split_faces}
                  onChange={(v) => setExportSettings({ auto_split_faces: v })}
                  disabled={isProcessing}
                  extra={styles.export.auto_split_faces ? (
                    <div role="radiogroup" aria-label="Most people in a split" className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-xs text-text-dim">Up to</span>
                      {([2, 3, 4] as const).map((n) => (
                        <button key={n} type="button" role="radio" aria-checked={(styles.export.auto_split_people ?? 4) === n}
                          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setExportSettings({ auto_split_people: n }); }}
                          className={cn('rounded-full px-2.5 py-1 text-xs font-medium ring-1', (styles.export.auto_split_people ?? 4) === n ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
                          {n} people
                        </button>
                      ))}
                    </div>
                  ) : undefined}
                />
                <OptionToggle
                  icon={<Monitor className="w-3.5 h-3.5" />}
                  title="Auto-split screen share"
                  subtitle="When a screen share has a webcam in the corner, shows the screen on top and the speaker below."
                  checked={!!styles.export.auto_split_screen_share}
                  onChange={(v) => setExportSettings({ auto_split_screen_share: v })}
                  disabled={isProcessing}
                />
                <div className="pl-11">
                  <OptionToggle
                    icon={<Captions className="w-3.5 h-3.5" />}
                    title="Center captions while split"
                    subtitle="Moves captions to the middle while the screen is split."
                    checked={!!styles.export.auto_split_center_captions}
                    onChange={(v) => setExportSettings({ auto_split_center_captions: v })}
                    disabled={isProcessing || !(styles.export.auto_split_faces || styles.export.auto_split_screen_share)}
                  />
                </div>
              </div>
              <OptionToggle
                icon={<ZoomIn className="w-3.5 h-3.5" />}
                title="Auto zoom"
                subtitle="Punches in and out as the speaker talks, tighter on key words. Full-frame clips only."
                checked={!!styles.export.auto_zoom}
                onChange={(v) => setExportSettings({ auto_zoom: v })}
                disabled={isProcessing}
              />
            </OptionGroup>
            <OptionGroup title="Captions" summary={captionSummary}>
              <TranslatePanel disabled={isProcessing} />
              <OptionToggle
                icon={<Highlighter className="w-3.5 h-3.5" />}
                title="Highlight keywords"
                subtitle="Colors the important words in the captions. Uses the AI’s keywords, or picks them itself."
                checked={!!styles.export.keyword_highlight}
                onChange={(v) => setExportSettings({ keyword_highlight: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<Smile className="w-3.5 h-3.5" />}
                title="Emoji in captions"
                subtitle={clips.some((c) => c.emojis?.length) ? 'Pops an emoji above the captions on the words the AI picked.' : 'Needs clips found with the AI prompt, which suggests the emoji.'}
                checked={!!styles.export.auto_emoji}
                onChange={(v) => setExportSettings({ auto_emoji: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<ShieldAlert className="w-3.5 h-3.5" />}
                title="Censor swear words"
                subtitle="Masks them in captions, the title and caption files, e.g. “f***”."
                checked={!!styles.export.censor_captions}
                onChange={(v) => setExportSettings({ censor_captions: v, ...(v ? {} : { censor_bleep: false }) })}
                disabled={isProcessing}
              />
              <div className="pl-11">
                <OptionToggle
                  icon={<AudioLines className="w-3.5 h-3.5" />}
                  title="Bleep them in the audio"
                  subtitle="Replaces each swear word with a beep."
                  checked={!!styles.export.censor_bleep}
                  onChange={(v) => setExportSettings({ censor_bleep: v })}
                  disabled={isProcessing || !styles.export.censor_captions}
                />
              </div>
            </OptionGroup>
            <OptionGroup title="Audio and B-roll" summary={audioSummary}>
              <OptionToggle
                icon={<AudioLines className="w-3.5 h-3.5" />}
                title="Remove silences & fillers"
                subtitle={hasTranscript ? 'Cuts dead air, “um”, “uh” and stutters.' : 'Needs a transcript. Add one in Import.'}
                checked={!!styles.export.remove_silences && hasTranscript}
                onChange={(v) => setExportSettings({ remove_silences: v })}
                disabled={isProcessing || !hasTranscript}
              />
              <OptionToggle
                icon={<Wand2 className="w-3.5 h-3.5" />}
                title="Enhance speech"
                subtitle="Reduces hum, hiss and room noise, and evens out the voice."
                checked={!!styles.export.clean_audio}
                onChange={(v) => setExportSettings({ clean_audio: v })}
                disabled={isProcessing}
                extra={styles.export.clean_audio ? <SpeechSliders /> : undefined}
              />
              <OptionToggle
                icon={<Volume2 className="w-3.5 h-3.5" />}
                title="Even out loudness"
                subtitle="Matches the volume social apps expect, so clips aren’t too quiet or too loud."
                checked={!!styles.export.normalize_audio}
                onChange={(v) => setExportSettings({ normalize_audio: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<Music2 className="w-3.5 h-3.5" />}
                title="Lower the music while someone talks"
                subtitle="Auto duck: background music drops under speech and comes back in the pauses."
                checked={!!styles.export.music_duck}
                onChange={(v) => setExportSettings({ music_duck: v ? 'medium' : undefined })}
                disabled={isProcessing}
                extra={<DuckExtra />}
              />
              <OptionToggle
                icon={<Film className="w-3.5 h-3.5" />}
                title="Add B-roll footage"
                subtitle={
                  `Adds pictures at the moments the AI picked, on clips without B-roll: ${[libraryCount ? 'your library' : '', hasBrollKey ? 'stock video' : '', 'free photos'].filter(Boolean).join(', then ')}.`
                }
                checked={!!styles.export.broll && brollReady}
                onChange={(v) => setExportSettings({ broll: v })}
                disabled={isProcessing || !brollReady}
                extra={
                  !brollReady && (
                    <button
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); openSettings(); }}
                      className="text-xs text-text/90 underline underline-offset-2 hover:text-text"
                    >
                      Add a key in Settings
                    </button>
                  )
                }
              />
              <OptionToggle
                icon={<Drum className="w-3.5 h-3.5" />}
                title="Sound effects"
                subtitle="A small pop when an emoji appears and a quick whoosh when the picture punches in, set under the voice. Add your own in Edit → Sounds."
                checked={!!styles.export.sound_effects}
                onChange={(v) => setExportSettings({ sound_effects: v })}
                disabled={isProcessing}
              />
            </OptionGroup>
            <OptionGroup title="Cards and transitions" summary={extrasSummary}>
              <OptionToggle
                icon={<Clapperboard className="w-3.5 h-3.5" />}
                title="Intro card"
                subtitle="Shows the clip’s title big over the first 1.6 seconds, as a hook."
                checked={!!styles.export.intro_card}
                onChange={(v) => setExportSettings({ intro_card: v })}
                disabled={isProcessing}
              />
              <OptionToggle
                icon={<Flag className="w-3.5 h-3.5" />}
                title="End card"
                subtitle="A call to action over the last 2 seconds. Doesn’t make the clip longer."
                checked={!!styles.export.outro_card}
                onChange={(v) => setExportSettings({ outro_card: v })}
                disabled={isProcessing}
              />
              <CardCustomizer />
            </OptionGroup>
            <OptionGroup title="Heavy extras (optional)" summary={heavySummary}>
              <p className="flex gap-2 py-3 text-xs leading-5 text-text-muted">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                <span>These run on this computer and make exports noticeably slower. On an older laptop or a phone, try one clip first.
                  Dubbing is under Captions → Caption language; voice-over is in Edit → Sounds. Fades and B-roll sounds are template settings (Templates → Layout).</span>
              </p>
              <OptionToggle
                icon={<ScanEye className="w-3.5 h-3.5" />}
                title="Track the subject when there’s no face"
                subtitle={<>For pets, products, sports or someone facing away: follows the main person or object instead. Needs a {OBJECT_MODEL.sizeMB} MB model and adds a few seconds per clip. For games, or to choose exactly what to follow, use Edit → Layout → <b>Follow something</b>.</>}
                checked={!!styles.export.subject_tracking}
                onChange={(v) => setExportSettings({ subject_tracking: v })}
                disabled={isProcessing}
              />
              {styles.export.subject_tracking && objectReady === false && (
                <div className="pb-3 pl-11"><ModelPrompt model={OBJECT_MODEL} compact /></div>
              )}
            </OptionGroup>
          </section>
        )}

      </div>

    </div>
  );
}

/** A collapsed settings group whose header says what's turned on inside. */
function OptionGroup({ title, summary, children }: { title: string; summary: string; children: React.ReactNode }) {
  return (
    <details className="group border-t border-border">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-text">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-text-dim">{summary}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-text-dim transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="flex flex-col divide-y divide-border pb-2">{children}</div>
    </details>
  );
}

const FORMAT_LABEL: Record<string, string> = {
  match_source: '9:16 vertical', vertical_9_16: '9:16 vertical', tiktok: '9:16 vertical', instagram_reels: '9:16 vertical',
  portrait_4_5: '4:5 feed', square: '1:1 square', horizontal: '16:9 wide',
};

function listOrNone(items: Array<string | false | undefined | null>): string {
  const on = items.filter(Boolean) as string[];
  return on.length ? on.join(', ') : 'Nothing on';
}

const SHAPES = [
  { key: 'match_source', label: 'Vertical', hint: '9:16' },
  { key: 'portrait_4_5', label: 'Feed', hint: '4:5' },
  { key: 'square', label: 'Square', hint: '1:1' },
  { key: 'horizontal', label: 'Wide', hint: '16:9' },
] as const;

/* ─── Toggle row card (icon + title + subtitle + switch) ────────────────── */
function OptionToggle({
  icon, title, subtitle, checked, onChange, disabled, extra,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  extra?: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        'group flex items-start gap-3 py-3.5 select-none',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
      )}
    >
      <div className="mt-0.5 w-8 h-8 rounded-full bg-white/[0.05] flex items-center justify-center text-text-muted shrink-0 [&>svg]:w-4 [&>svg]:h-4">
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm text-text font-medium leading-tight">{title}</p>
        {subtitle && <p className="text-[13px] text-text-dim leading-snug mt-1">{subtitle}</p>}
        {extra && <div className="mt-1">{extra}</div>}
      </div>
      <input
        type="checkbox"
        aria-label={title}
        className="switch mt-1.5"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/* ─── Small action pill button used on each clip row ───────────────────── */
function ActionPill({
  onClick, tone, icon, children,
}: {
  onClick: () => void;
  tone: 'neutral' | 'success';
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[13px] font-medium shrink-0 border',
        tone === 'success'
          ? 'bg-success/15 text-success border-success/25 hover:bg-success/25'
          : 'bg-white/6 text-text border-white/10 hover:bg-white/12 hover:border-white/20',
      )}
    >
      {icon}
      {children}
    </button>
  );
}


/** "Template: Same as all" / a clip's own template, with the gallery for just this clip. */
function ClipTemplatePill({ clipId, clipName, templateId }: { clipId: string; clipName?: string; templateId?: string }) {
  const [open, setOpen] = useState(false);
  const own = useClipTemplateName(templateId);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Use a different template for this clip"
        className={cn('flex max-w-[180px] items-center gap-1.5 px-2.5 py-1 rounded-lg text-[13px] font-medium shrink-0 border',
          own ? 'bg-accent/15 text-text border-accent/40 hover:bg-accent/25' : 'bg-white/6 text-text-muted border-white/10 hover:bg-white/12 hover:text-text')}>
        <Layers className="w-3 h-3 shrink-0" />
        <span className="truncate">{own ?? 'Same template'}</span>
      </button>
      <TemplateGalleryModal open={open} onClose={() => setOpen(false)} clipId={clipId} clipName={clipName} />
    </>
  );
}

/** Plain words for each export step. */
const PHASE_LABEL: Record<string, string> = {
  analyzing: 'Getting ready…',
  'finding b-roll': 'Finding B-roll…',
  'verifying faces': 'Checking who is on screen…',
  extracting: 'Preparing the sound…',
  encoding: 'Rendering the video…',
  muxing: 'Saving the video file…',
};

/** Resolution, frame rate and file size: the first thing people look for. */
function QualityBlock({ disabled }: { disabled: boolean }) {
  const exp = useStyleStore((st) => st.styles.export);
  const set = useStyleStore((st) => st.setExportSettings);
  const res = exp.export_res ?? (exp.export_4k ? '2160' : 'auto');
  const chip = (on: boolean) => cn('rounded-lg px-2.5 py-1.5 text-xs font-medium ring-1 disabled:opacity-50', on ? 'bg-white text-black ring-white' : 'text-text-muted ring-white/10 hover:text-text');
  return (
    <div className="mb-1 space-y-3 rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
      <p className="text-sm font-semibold text-text">Quality</p>
      <div className="space-y-1.5">
        <p className="text-xs text-text-muted">Resolution</p>
        <div role="radiogroup" aria-label="Resolution" className="flex flex-wrap gap-1.5">
          {([['auto', 'Like the video'], ['720', '720p'], ['1080', '1080p'], ['2160', '4K']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={res === v} disabled={disabled} className={chip(res === v)}
              onClick={() => set({ export_res: v === 'auto' ? undefined : v, export_4k: undefined })}>{l}</button>
          ))}
        </div>
        {res === '2160' && <p className="text-[11px] leading-4 text-text-dim">4K: sharper text; the video can’t be sharper than your source. 3–4× slower and bigger; may run out of memory on low-end devices.</p>}
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-text-muted">Frame rate</p>
        <div role="radiogroup" aria-label="Frame rate" className="flex flex-wrap gap-1.5">
          {([[0, 'Like the video'], [24, '24 fps'], [30, '30 fps'], [60, '60 fps']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={(exp.frame_rate ?? 0) === v} disabled={disabled} className={chip((exp.frame_rate ?? 0) === v)}
              onClick={() => set({ frame_rate: v ? v : undefined })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-text-muted">Encoding</p>
        <div role="radiogroup" aria-label="Encoding" className="flex flex-wrap gap-1.5">
          {([['small', 'Smaller files'], ['standard', 'Standard'], ['high', 'Highest quality']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={(exp.video_quality ?? 'standard') === v} disabled={disabled} className={chip((exp.video_quality ?? 'standard') === v)}
              onClick={() => set({ video_quality: v === 'standard' ? undefined : v })}>{l}</button>
          ))}
        </div>
        <p className="text-[11px] text-text-dim">H.264 MP4, plays everywhere. Higher quality means bigger files; uploads re-compress anyway.</p>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-text-muted">Also export as</p>
        <div role="group" aria-label="Also export as" className="flex flex-wrap gap-1.5">
          {([['portrait_4_5', '4:5 feed'], ['square', '1:1 square'], ['horizontal', '16:9 wide']] as const).filter(([v]) => v !== exp.format).map(([v, l]) => {
            const on = (exp.extra_formats ?? []).includes(v);
            return (
              <button key={v} type="button" aria-pressed={on} disabled={disabled} className={chip(on)}
                onClick={() => { const cur = exp.extra_formats ?? []; const next = on ? cur.filter((x) => x !== v) : [...cur, v]; set({ extra_formats: next.length ? next : undefined }); }}>{l}</button>
            );
          })}
        </div>
        <p className="text-[11px] text-text-dim">{exp.extra_formats?.length
          ? `Each clip is also made in ${exp.extra_formats.length === 1 ? 'that size' : 'those sizes'}, reframed on the speaker. Takes ${exp.extra_formats.length + 1}× as long.`
          : 'Make other sizes of every clip in the same export (feed posts, YouTube).'}</p>
      </div>
    </div>
  );
}

/** Intro and end cards: what they say, how long, colours. */
function CardCustomizer() {
  const exp = useStyleStore((st) => st.styles.export);
  const set = useStyleStore((st) => st.setExportSettings);
  if (!exp.intro_card && !exp.outro_card) return null;
  const input = 'min-w-0 rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text focus:border-accent focus:outline-none';
  return (
    <div className="space-y-2.5 py-3 pl-11">
      {exp.intro_card && <div className="grid grid-cols-[1fr_auto] gap-2">
        <input aria-label="Intro card text" value={exp.intro_text ?? ''} placeholder="Intro text (empty = the clip’s title)" onChange={(e) => set({ intro_text: e.target.value || undefined })} className={input} />
        <label className="flex items-center gap-1 text-[11px] text-text-dim"><input type="number" min={0.8} max={5} step={0.1} value={exp.intro_seconds ?? 1.6} onChange={(e) => set({ intro_seconds: Number(e.target.value) || undefined })} className={cn(input, 'w-16')} aria-label="Intro seconds" />s</label>
      </div>}
      {exp.outro_card && <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
        <input aria-label="End card text" value={exp.outro_text ?? ''} placeholder="Follow for more" onChange={(e) => set({ outro_text: e.target.value })} className={input} />
        <input aria-label="End card handle" value={exp.outro_handle ?? ''} placeholder="@yourhandle" onChange={(e) => set({ outro_handle: e.target.value })} className={input} />
        <label className="flex items-center gap-1 text-[11px] text-text-dim"><input type="number" min={1} max={6} step={0.1} value={exp.outro_seconds ?? 2} onChange={(e) => set({ outro_seconds: Number(e.target.value) || undefined })} className={cn(input, 'w-16')} aria-label="End card seconds" />s</label>
      </div>}
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-text-dim">
        <label className="flex items-center gap-1.5">Text <input type="color" value={exp.card_text_color ?? '#FFFFFF'} onChange={(e) => set({ card_text_color: e.target.value })} aria-label="Card text colour" className="h-6 w-7 bg-transparent" /></label>
        {exp.outro_card && <label className="flex items-center gap-1.5">Handle <input type="color" value={exp.card_accent ?? '#FFD43B'} onChange={(e) => set({ card_accent: e.target.value })} aria-label="Handle colour" className="h-6 w-7 bg-transparent" /></label>}
        <label className="flex items-center gap-1.5">Background darkness <input type="range" min={0} max={0.95} step={0.05} value={exp.card_dim ?? 0.64} onChange={(e) => set({ card_dim: Number(e.target.value) })} aria-label="Background darkness" className="w-24 accent-[var(--color-accent)]" /></label>
      </div>
    </div>
  );
}

/** How far the music drops, and clips that set their own level in Edit. */
function DuckExtra() {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const clips = useClipStore((s) => s.clips);
  const level = templateDuck(exp);
  const own = clips.filter((c) => c.edits?.music?.duck);
  const stop = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
  const clearOwn = () => {
    for (const c of own) {
      const { duck: _d, ...rest } = c.edits!.music!;
      void useClipStore.getState().updateClipEdits(c.clip_id, { music: Object.keys(rest).length ? rest : undefined });
    }
  };
  return (
    <div className="space-y-1.5">
      {level !== 'off' && (
        <div role="radiogroup" aria-label="How much to lower the music" className="flex gap-1">
          {(['light', 'medium', 'strong'] as const).map((l) => (
            <button key={l} type="button" role="radio" aria-checked={level === l}
              onClick={(e) => { stop(e); setExportSettings({ music_duck: l }); }}
              className={cn('rounded-full px-2.5 py-1 text-xs font-medium ring-1', level === l ? 'bg-accent text-black ring-accent' : 'text-text-muted ring-white/10 hover:text-text')}>
              {l[0].toUpperCase() + l.slice(1)}
            </button>
          ))}
        </div>
      )}
      {own.length > 0 && (
        <p className="text-xs text-text-dim">
          {own.length === 1 ? '1 clip has its own setting' : `${own.length} clips have their own setting`} from Edit.{' '}
          <button type="button" onClick={(e) => { stop(e); clearOwn(); }} className="text-text-muted underline underline-offset-2 hover:text-text">Use this for all clips</button>
        </p>
      )}
    </div>
  );
}

/** How much noise to remove and how much to lift the voice (Enhance speech). */
function SpeechSliders() {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const row = (label: string, key: 'clean_noise' | 'clean_voice') => (
    <label className="flex items-center gap-2 text-xs text-text-muted" onClick={(e) => { e.preventDefault(); stop(e); }}>
      <span className="w-28 shrink-0">{label}</span>
      <input type="range" min={0} max={100} step={5} value={exp[key] ?? 50} aria-label={label}
        onPointerDown={stop} onClick={stop}
        onChange={(e) => setExportSettings({ [key]: Number(e.target.value) })}
        className="min-w-0 flex-1 accent-[var(--color-accent)]" />
      <span className="w-8 text-right font-mono text-text">{exp[key] ?? 50}</span>
    </label>
  );
  return <div className="space-y-1.5 pt-1">{row('Noise reduction', 'clean_noise')}{row('Voice boost', 'clean_voice')}</div>;
}

/** Put a clip in your own collections ("For TikTok", "Client A"…). */
function CollectionsButton({ clip, all }: { clip: ClipData; all: string[] }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const mine = clip.collections ?? [];
  const toggle = (c: string) => {
    const next = mine.includes(c) ? mine.filter((x) => x !== c) : [...mine, c];
    void useClipStore.getState().updateClip(clip.clip_id, { collections: next.length ? next : undefined });
  };
  return (
    <span className="relative shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label="Collections" title={mine.length ? `In: ${mine.join(', ')}` : 'Add to a collection'}
        className={cn('flex items-center gap-0.5 rounded p-0.5 text-text-dim hover:text-text', mine.length > 0 && 'text-accent')}>
        <FolderPlus className="h-3.5 w-3.5" />{mine.length > 0 && <span className="text-[10px]">{mine.length}</span>}
      </button>
      {open && (
        <div className="absolute left-0 top-6 z-30 w-52 space-y-1 rounded-lg bg-[#16181d] p-2 shadow-xl ring-1 ring-white/15" role="dialog" aria-label="Collections">
          {all.length === 0 && <p className="px-1 text-[11px] text-text-dim">No collections yet. Name one below.</p>}
          {all.map((c) => (
            <label key={c} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-text hover:bg-white/5">
              <input type="checkbox" checked={mine.includes(c)} onChange={() => toggle(c)} /> <span className="truncate">{c}</span>
            </label>
          ))}
          <form className="flex gap-1 pt-1" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n && !mine.includes(n)) toggle(n); setName(''); }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New collection" aria-label="New collection name"
              className="min-w-0 flex-1 rounded bg-black/30 px-2 py-1 text-[11px] text-text ring-1 ring-white/10 focus:outline-none focus:ring-white/30" />
            <button type="submit" disabled={!name.trim()} className="rounded bg-white/10 px-2 text-[11px] text-text disabled:opacity-40">Add</button>
          </form>
          <button type="button" onClick={() => setOpen(false)} className="w-full pt-1 text-right text-[11px] text-text-muted hover:text-text">Done</button>
        </div>
      )}
    </span>
  );
}
