import { useState, useEffect } from 'react';
import {
  Play, Square, CheckCircle2, XCircle, Loader2, RefreshCw, CheckSquare,
  Square as SquareIcon, Layers, Download, Crosshair,
  AudioLines, Film, Captions, Monitor, Wand2, Volume2, ZoomIn, Highlighter, Smile, Users, ShieldAlert, Clapperboard, Flag, Blend, Drum, ScanEye, Maximize2, AlertTriangle,
  Search, ArrowUpDown, Heart, Bookmark, ChevronDown,
} from 'lucide-react';
import { useProcessingStore } from '@/stores/processingStore';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useClipTemplateStore } from '@/stores/clipTemplateStore';
import { useStyleStore } from '@/stores/styleStore';
import { FORMAT_PRESETS, formatAspect } from '@/types';
import { AspectGlyph } from '@/components/styles/ExportFormatPanel';
import { TranslatePanel } from './TranslatePanel';
import { dubVoiceFor } from '@/lib/dubVoice';
import { ExportFormatPanel } from '@/components/styles/ExportFormatPanel';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import { FACE_MODEL, OBJECT_MODEL } from '@/services/modelManager';
import { useSettingsStore } from '@/stores/settingsStore';

import { RePIPModal } from './RePIPModal';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { dbGetTemplates } from '@/services/db';
import { PODCAST_TEMPLATES, getPodcastTemplate } from '@/data/premadeTemplates';
import { loadTemplateOverride } from '@/lib/templateOverrides';
import { autoTitleColors } from '@/lib/titleColors';
import { cn } from '@/lib/cn';
import type { Template, ClipEdits } from '@/types';

export function ProcessingPanel({ compact = false }: { compact?: boolean }) {
  const {
    isProcessing, clipProgress, completedClips, failedClips, totalClips,
    renderClips, cancelRendering, downloadClip, resumeQueue,
    outputBlobs,
  } = useProcessingStore();
  const project = useProjectStore((s) => s.currentProject);
  const clips = useClipStore((s) => s.clips);
  const updateClip = useClipStore((s) => s.updateClip);
  const { assignments, setClipTemplate } = useClipTemplateStore();

  // Assign a template to a single clip from its dropdown. Podcast templates also
  // stamp the clip's layout + title colors so the render + Edit preview match;
  // saved templates resolve at render time, and "Default" just clears it.
  const assignTemplate = (clip: typeof clips[0], id: string) => {
    setClipTemplate(clip.clip_id, id || null);
    const pod = id ? getPodcastTemplate(id) : undefined;
    if (pod) {
      const edits: ClipEdits = { ...(clip.edits ?? {}), layout: pod.layout };
      // Hidden titles are handled by the template's style (title off). The
      // clip keeps its title — post-card templates show it as the post text.
      if (edits.customTitle === '') delete edits.customTitle;
      edits.titleColors = autoTitleColors(edits.customTitle ?? clip.title);
      // Split templates: carry the user's saved box framing (if customized).
      if (pod.layout === 'split-2h' || pod.layout === 'split-2v') {
        const saved = loadTemplateOverride(pod.id)?.regionCrops;
        if (saved && saved.length) edits.regionCrops = saved;
      }
      updateClip(clip.clip_id, { edits }).catch(console.error);
    }
  };
  const { styles, setExportSettings } = useStyleStore();
  const { pexelsKey, pixabayKey, openSettings } = useSettingsStore();
  const hasBrollKey = !!(pexelsKey || pixabayKey);
  const hasTranscript = !!(project?.whisper_words || project?.srt_file);
  const brollReady = hasBrollKey;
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
    exp.broll && brollReady && 'B-roll', exp.sound_effects && 'Sound effects',
  ]);

  const [templates, setTemplates] = useState<Template[]>([]);
  const [selectedClips, setSelectedClips] = useState<Set<string>>(new Set());
  const [repipClip, setRepipClip] = useState<typeof clips[0] | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed' | 'favorite'>('all');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'index' | 'score' | 'duration'>('index');
  const [resumeAvailable, setResumeAvailable] = useState(false);

  // Load templates from IndexedDB
  useEffect(() => {
    dbGetTemplates().then(setTemplates).catch(() => {});
  }, []);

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

  const handleRepip = async (clipId: string, override: { pip?: any; subtitle?: any; title?: any }) => {
    await renderClips([clipId], { [clipId]: override });
  };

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
  const visibleClips = [...clips]
    .filter((clip) => filter === 'all' || (filter === 'favorite' ? !!clip.favorite : clip.status === filter))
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
    <div className={cn('grid gap-6 items-start', compact ? 'quick-processing xl:grid-cols-[minmax(0,1fr)_270px]' : 'lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_400px]')}>
      {/* ─── Left Column: Active Queue ───────────────────────────────── */}
      <div className="space-y-6 min-w-0">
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
          <section className={cn('rounded-2xl p-5 animate-rise', compact ? 'quick-panel-soft' : 'glass hairline-top')} style={{ animationDelay: '140ms' }}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[15px] font-semibold text-text">Clips <span className="ml-1 font-normal text-text-dim tabular">{clips.length}</span></h3>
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
            <label className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-[13px] font-medium text-text-muted">Template for all clips</span>
              <select
                aria-label="Template for all clips"
                value={(() => { const ids = new Set(clips.map((c) => assignments[c.clip_id] ?? '')); return ids.size === 1 ? [...ids][0] : 'mixed'; })()}
                onChange={(e) => { if (e.target.value !== 'mixed') clips.forEach((c) => assignTemplate(c, e.target.value)); }}
                disabled={isProcessing}
                className="min-w-0 flex-1 rounded-lg border border-border-light bg-input px-3 py-2 text-[13px] text-text focus:outline-none focus:border-accent disabled:opacity-50"
              >
                <option value="mixed" disabled>Mixed — pick one to apply to all</option>
                <option value="">Project style (from Templates)</option>
                <TemplateOptionGroups />
                {templates.length > 0 && (
                  <optgroup label="Saved">
                    {templates.map((t) => <option key={t.template_id} value={t.template_id}>{t.name}</option>)}
                  </optgroup>
                )}
              </select>
            </label>

            <div className="mb-3 flex flex-wrap items-center gap-2">
              <label className="flex min-w-[180px] flex-1 items-center gap-2 rounded-lg border border-white/8 bg-white/[.035] px-2.5 py-1.5 text-xs text-text-muted">
                <Search className="h-3.5 w-3.5" />
                <input aria-label="Search clips" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search clips" className="min-w-0 flex-1 bg-transparent text-xs text-text outline-none placeholder:text-text-dim" />
              </label>
              <select aria-label="Filter clips" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)} className="rounded-lg border border-white/8 bg-white/[.035] px-2.5 py-1.5 text-xs text-text">
                <option value="all">All clips</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="favorite">Favorites</option>
              </select>
              <label className="flex items-center gap-1.5 rounded-lg border border-white/8 bg-white/[.035] px-2.5 py-1.5 text-xs text-text-muted"><ArrowUpDown className="h-3 w-3" /><select value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)} className="bg-transparent text-xs text-text outline-none"><option value="index">Original order</option><option value="score">Highest score</option><option value="duration">Longest first</option></select></label>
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

            <div className="space-y-2">
              {visibleClips.map((clip, idx) => {
                const progress = clipProgress[clip.clip_id];
                const pct = progress?.percent ?? 0;
                const eta = progress?.eta ?? 0;
                const phase = progress?.phase ?? '';
                const currFps = progress?.currentFps ?? 0;
                const status = progress?.phase === 'done' ? 'completed'
                  : progress?.phase === 'failed' ? 'failed'
                  : progress?.percent != null ? 'processing'
                  : clip.status;
                const isSelected = selectedClips.has(clip.clip_id);
                const isCompleted = status === 'completed';
                const isFailed = status === 'failed';
                const isActive = status === 'processing';
                const hasOutput = !!outputBlobs[clip.clip_id];
                const assignedTemplate = assignments[clip.clip_id] ?? null;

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
                            <span className="text-xs text-text-dim shrink-0 px-1.5 py-0.5 rounded-md bg-white/5 border border-white/8">
                              {clip.duration.toFixed(0)}s
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isActive && (
                              <>
                                <Loader2 className="w-3.5 h-3.5 text-text/80 animate-spin" />
                                {currFps > 0 && <span className="text-xs text-text-dim font-mono">{currFps}fps</span>}
                                {eta > 0 && <span className="text-xs text-text-muted font-mono">ETA: {Math.ceil(eta)}s</span>}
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
                          <p className="text-xs text-text-dim mb-1.5 capitalize">{phase}…</p>
                        )}

                        {/* Template + action buttons */}
                        <div className="flex items-center gap-2 mb-2 flex-wrap">
                          <select
                            aria-label={`Template for clip ${clip.index}`}
                            value={assignedTemplate ?? ''}
                            onChange={(e) => assignTemplate(clip, e.target.value)}
                            disabled={isActive}
                            className="min-w-0 flex-1 max-w-xs px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-text text-xs focus:outline-none focus:border-white/30 disabled:opacity-50"
                          >
                            <option value="">Project style (from Templates)</option>
                            <TemplateOptionGroups />
                            {templates.length > 0 && (
                              <optgroup label="Saved">
                                {templates.map((t) => (
                                  <option key={t.template_id} value={t.template_id}>
                                    {t.name}{t.layout === 'pip' ? ' (PIP)' : ''}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>

                          {(isCompleted || isFailed) && !isProcessing && (
                            <ActionPill
                              onClick={() => handleRerender(clip.clip_id)}
                              tone="neutral"
                              icon={<RefreshCw className="w-3 h-3" />}
                            >
                              {isFailed ? 'Retry' : 'Re-render'}
                            </ActionPill>
                          )}

                          {!isActive && !isProcessing && (
                            <ActionPill
                              onClick={() => setRepipClip(clip)}
                              tone="neutral"
                              icon={<Layers className="w-3 h-3" />}
                            >
                              Customize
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
      <div className={cn('flex min-w-0 flex-col gap-6', compact ? 'xl:sticky xl:top-28' : 'sticky top-6')}>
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
            className="rounded-2xl glass p-5 animate-rise hairline-top"
            style={{ animationDelay: '40ms' }}
          >
            <h3 className="text-[15px] font-semibold text-text">Clip options</h3>
            <p className="mt-1 mb-3 text-[13px] text-text-dim">Applied to every clip you export. All processing runs on this computer.</p>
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
                  title="Auto-split two faces"
                  subtitle="When two people are on screen, shows them stacked. Checked frame by frame, so exports take longer. Clips with a layout you set in Edit keep it."
                  checked={!!styles.export.auto_split_faces}
                  onChange={(v) => setExportSettings({ auto_split_faces: v })}
                  disabled={isProcessing}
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
                icon={<Film className="w-3.5 h-3.5" />}
                title="Add B-roll footage"
                subtitle={
                  !hasBrollKey
                    ? 'Needs a free Pexels or Pixabay key.'
                    : 'Adds stock footage at the moments the AI picked, on clips without B-roll.'
                }
                checked={!!styles.export.broll && brollReady}
                onChange={(v) => setExportSettings({ broll: v })}
                disabled={isProcessing || !brollReady}
                extra={
                  !hasBrollKey && (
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
                subtitle="A soft pop on emoji moments and a whoosh when the picture punches in. Made by the app, not AI, so they’re simple."
                checked={!!styles.export.sound_effects}
                onChange={(v) => setExportSettings({ sound_effects: v })}
                disabled={isProcessing}
              />
              {styles.export.broll && brollReady && (
                <OptionToggle
                  icon={<AudioLines className="w-3.5 h-3.5" />}
                  title="Whoosh on B-roll cuts"
                  subtitle="A soft sound at each cutaway."
                  checked={!!styles.export.broll_sfx}
                  onChange={(v) => setExportSettings({ broll_sfx: v })}
                  disabled={isProcessing}
                />
              )}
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
              {styles.export.outro_card && (
                <div className="grid grid-cols-2 gap-2 py-3 pl-11">
                  <input aria-label="End card text" value={styles.export.outro_text ?? ''} placeholder="Follow for more"
                    onChange={(e) => setExportSettings({ outro_text: e.target.value })}
                    className="min-w-0 rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text focus:border-accent focus:outline-none" />
                  <input aria-label="End card handle" value={styles.export.outro_handle ?? ''} placeholder="@yourhandle"
                    onChange={(e) => setExportSettings({ outro_handle: e.target.value })}
                    className="min-w-0 rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text focus:border-accent focus:outline-none" />
                </div>
              )}
              <OptionToggle
                icon={<Blend className="w-3.5 h-3.5" />}
                title="Fade transitions"
                subtitle="Fades in and out, and dips briefly to black around B-roll cutaways."
                checked={!!styles.export.fade_transitions}
                onChange={(v) => setExportSettings({ fade_transitions: v })}
                disabled={isProcessing}
              />
            </OptionGroup>
            <OptionGroup title="Heavy extras (optional)" summary={heavySummary}>
              <p className="flex gap-2 py-3 text-xs leading-5 text-text-muted">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                <span>These run on this computer and make exports noticeably slower. On an older laptop or a phone, try one clip first.
                  Dubbing is under Captions → Caption language; voice-over is in Edit → Text.</span>
              </p>
              <OptionToggle
                icon={<ScanEye className="w-3.5 h-3.5" />}
                title="Track the subject when there’s no face"
                subtitle={`For pets, products, sports or someone facing away: follows the main person or object instead. Needs a ${OBJECT_MODEL.sizeMB} MB model and adds a few seconds per clip.`}
                checked={!!styles.export.subject_tracking}
                onChange={(v) => setExportSettings({ subject_tracking: v })}
                disabled={isProcessing}
              />
              {styles.export.subject_tracking && objectReady === false && (
                <div className="pb-3 pl-11"><ModelPrompt model={OBJECT_MODEL} compact /></div>
              )}
              <OptionToggle
                icon={<Maximize2 className="w-3.5 h-3.5" />}
                title="Export in 4K"
                subtitle="2160×3840 for vertical clips. Text and captions get sharper; the video itself can’t be sharper than your source. About 3–4× slower, 2–3× larger files, and may run out of memory on low-end devices."
                checked={!!styles.export.export_4k}
                onChange={(v) => setExportSettings({ export_4k: v })}
                disabled={isProcessing}
              />
            </OptionGroup>
            <OptionGroup title="Quality" summary={`${styles.export.preset === 'slow' ? 'Best' : styles.export.preset === 'ultrafast' ? 'Fastest' : 'Balanced'} encoding`}>
              <div className="py-3"><ExportFormatPanel hideFormats /></div>
            </OptionGroup>
          </section>
        )}

      </div>

      {repipClip && (
        <RePIPModal
          clip={repipClip}
          onClose={() => setRepipClip(null)}
          onApply={handleRepip}
        />
      )}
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

/** Premade templates grouped like the Templates tab. */
function TemplateOptionGroups() {
  return <>
    {([['social', 'Social frames'], ['podcast', 'Podcast layouts'], ['creator', 'Caption styles']] as const).map(([key, label]) => (
      <optgroup key={key} label={label}>
        {PODCAST_TEMPLATES.filter((t) => (t.category ?? 'podcast') === key).map((t) => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </optgroup>
    ))}
  </>;
}
