import { TemplateGallery } from '@/components/templates/TemplateGallery';
import { AskVideo } from '@/components/import/AskVideo';
import { BatchQueue } from '@/components/import/BatchQueue';
import { useEffect, useState } from 'react';
import { Select } from '@/components/ui/Select';
import {
  Film, Loader2, Check, ArrowRight, Wand2,
  Download, RotateCcw, HardDrive, Cpu, Cloud, Sparkles, Scissors,
} from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useUIStore, type FindMode } from '@/stores/uiStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useModelStatus } from '@/components/models/ModelControls';
import { SPEECH_MODEL } from '@/services/modelManager';
import { AiClipsGenerator } from '@/components/import/AiClipsGenerator';
import { VisualNotesPanel } from '@/components/import/VisualNotesPanel';
import { VideoSignalsPanel } from '@/components/import/VideoSignalsPanel';
import { StudioPreview } from '@/components/studio/StudioPreview';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import {
  AdvancedVideoSection as VideoSection,
  ImportFileButton as FileUploadButton,
} from '@/components/import/AdvancedImportSource';
import type { ClipData } from '@/types';
import '@/components/import/advanced-import.css';
import { ManualClip } from '@/components/import/ManualClip';

type Step = 'video' | 'srt' | 'json' | 'ready';

export function ImportTab() {
  const { currentProject } = useProjectStore();
  const { clips, loadJsonClips } = useClipStore();
  const setActiveTab = useUIStore((s) => s.setActiveTab);
  const findMode = useUIStore((s) => s.findMode);
  const [clipNotice, setClipNotice] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewClip = clips.find((c) => c.clip_id === previewId) ?? [...clips].sort((a, b) => (b.score || 0) - (a.score || 0))[0] ?? null;

  const hasVideo = !!currentProject?.video_file;
  const hasSrt = !!currentProject?.srt_file;
  const hasClips = clips.length > 0;

  // 'ready' is gated on actual clips existing — not merely on a JSON file being
  // present — so a JSON that yields no clips keeps the user on the Clips step
  // instead of a dead "All Set".
  const currentStep: Step = !hasVideo ? 'video' : !hasSrt ? 'srt' : !hasClips ? 'json' : 'ready';

  // Auto-recover: if a project already has a JSON + SRT stored but no clips
  // (e.g. uploaded before this fix, or a prior load failed), parse the clips on
  // load instead of forcing the user to re-upload. Runs once per project.
  const projectId = currentProject?.project_id;
  useEffect(() => {
    if (!projectId) return;
    const proj = useProjectStore.getState().currentProject;
    if (!proj?.json_file?.path || !proj?.srt_file?.path) return;
    if (useClipStore.getState().clips.length > 0) return;
    loadJsonClips(proj.json_file.path, proj.srt_file.path).catch((e) =>
      console.error('Auto clip-load from stored JSON failed:', e),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // A finished step can be reopened with "Change"; the current step is always open.
  const [reopened, setReopened] = useState<Step | null>(null);
  const isOpen = (step: Step) => currentStep === step || reopened === step;
  const toggle = (step: Step) => setReopened((r) => (r === step ? null : step));

  return (
    <div className="advanced-import">
      <div className="advanced-import-heading">
        <div>
          <h2>Import</h2>
          <p className="advanced-import-intro">
            Add a video, then press Get clips. It writes the transcript and finds the best moments in one go.
          </p>
        </div>
      </div>

      <BatchQueue />
      <div className="import-grid" data-ready={currentStep === 'ready'}>
      <ol className="advanced-import-steps">
        <li>
          <VideoSection
            done={hasVideo}
            active={currentStep === 'video'}
            file={currentProject?.video_file}
            // FileUploadButton (inside VideoSection) already calls setFile.
            onUpload={async () => { /* handled by FileUploadButton.setFile */ }}
          />
        </li>

        <li>
          <StepCard
            step={2}
            title={hasSrt ? 'Transcript' : 'Get clips'}
            description={hasSrt ? 'The words of your video, used for captions and finding clips.' : 'Check the choices, then press Get clips. Everything runs on this computer unless you pick a cloud service.'}
            done={hasSrt}
            active={currentStep === 'srt'}
            open={isOpen('srt')}
            onToggle={hasSrt ? () => toggle('srt') : undefined}
            summary={currentProject?.srt_file ? <><span className="import-compact-name">{currentProject.srt_file.filename}</span><span className="tabular">{currentProject.srt_file.size_bytes < 1024 * 1024 ? `${Math.max(1, Math.round(currentProject.srt_file.size_bytes / 1024))} KB` : `${(currentProject.srt_file.size_bytes / 1048576).toFixed(1)} MB`}</span></> : null}
          >
            <SubtitlesSection onUploadSrt={async () => { setReopened(null); }} />
          </StepCard>
        </li>

        <li>
          <StepCard
            step={3}
            title={findMode === 'self' ? 'Make your clip' : 'Find the clips'}
            description={findMode === 'self' ? 'Use the whole video or a part of it, then edit it.' : 'One click with a free AI key, or copy one prompt into any free chatbot and paste the reply.'}
            done={hasClips}
            active={currentStep === 'json'}
            open={isOpen('json')}
            onToggle={hasClips ? () => toggle('json') : undefined}
            summary={hasClips ? <span className="advanced-clips-count"><Check aria-hidden="true" />{clips.length} {clips.length === 1 ? 'clip' : 'clips'} found</span> : null}
          >
            <div className="advanced-clips-flow">
              {findMode === 'self' && <ManualClip open />}
              <p className="advanced-import-note">The prompt includes your transcript. Pasting it into a chatbot shares that text with the provider you choose.</p>
              <AiClipsGenerator />
              <AskVideo />
              <VisualNotesPanel />

              <details className="advanced-json-import">
                <summary>Or upload a JSON file instead</summary>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <FileUploadButton
                    accept=".json"
                    fileType="json"
                    label="Choose JSON File"
                    variant="ghost"
                    onUploaded={async () => {
                      setClipNotice(null);
                      const proj = useProjectStore.getState().currentProject;
                      if (!proj?.srt_file?.path) {
                        setClipNotice('Generate or upload subtitles first, then the JSON.');
                        return;
                      }
                      if (!proj?.json_file?.path) return;
                      try {
                        await loadJsonClips(proj.json_file.path, proj.srt_file.path);
                        if (useClipStore.getState().clips.length === 0) {
                          setClipNotice('No clips were found in that JSON. Check its format and try again.');
                        } else setReopened(null);
                      } catch (err) {
                        console.error('Failed to load clips from JSON:', err);
                        setClipNotice('Could not read that JSON file. Make sure it is valid JSON.');
                      }
                    }}
                  />
                </div>
              </details>
              {findMode !== 'self' && <ManualClip />}
              {clipNotice && (
                <p role="alert" className="advanced-import-notice text-warning">{clipNotice}</p>
              )}
            </div>
          </StepCard>
        </li>
      </ol>

      {currentStep === 'ready' && (
        <ReadyCard
          clips={clips}
          onEdit={(id) => { if (id) useClipStore.getState().selectClip(id); setActiveTab('edit'); }}
          onProcess={() => setActiveTab('process')}
          onStyle={() => setActiveTab('style')}
          onRefine={() => setReopened('json')}
          selectedId={previewClip?.clip_id ?? null}
          onSelect={setPreviewId}
          videoId={currentProject?.video_file?.path}
        />
      )}
      {currentStep === 'ready' && hasVideo && (
        <section aria-label="Live preview" className="import-preview">
          <StudioPreview clips={clips} clip={previewClip} onClip={setPreviewId} />
        </section>
      )}
      {currentStep === 'ready' && hasVideo && (
        <section aria-label="Templates" className="import-templates">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-text">Template</h2>
              <p className="text-xs text-text-dim">The look of every clip: captions, title and layout. Pick one to see it in the preview.</p>
            </div>
            <button type="button" onClick={() => setActiveTab('style')} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Customize or save your own</button>
          </div>
          <TemplateGallery cardWidth={112} />
        </section>
      )}
      </div>

      <p className="advanced-import-privacy">
        <HardDrive aria-hidden="true" />
        <span>Your files stay in this browser. Speech-to-text runs on this computer; AssemblyAI (optional) and chatbot prompts send text or audio to the service you choose.</span>
      </p>
    </div>
  );
}

// ─── Step card ──────────────────────────────────────────────────────────

function StepCard({
  step, title, description, done, active, open, onToggle, summary, children,
}: {
  step: number; title: string; description: string;
  done: boolean; active: boolean; open: boolean;
  onToggle?: () => void;
  summary?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (done && !open) {
    return (
      <section className="advanced-step-card import-step-compact" data-state="done" data-open="false" aria-labelledby={`advanced-step-${step}`}>
        <div className="import-compact-row">
          <span className="advanced-step-icon" aria-hidden="true"><Check strokeWidth={2} /></span>
          <div className="import-compact-copy">
            <h3 id={`advanced-step-${step}`}>{title}</h3>
            {summary && <div className="import-compact-summary">{summary}</div>}
          </div>
          {onToggle && <button type="button" className="advanced-step-toggle" onClick={onToggle} aria-expanded={false}>Change</button>}
        </div>
      </section>
    );
  }
  return (
    <section
      className="advanced-step-card"
      data-state={done ? 'done' : active ? 'active' : 'pending'}
      data-open={open}
      aria-labelledby={`advanced-step-${step}`}
    >
      <div className="advanced-step-header">
        <span className="advanced-step-icon" aria-hidden="true">
          {done ? <Check strokeWidth={2} /> : <span className="tabular">{step}</span>}
        </span>
        <div className="advanced-step-copy">
          <h3 id={`advanced-step-${step}`}>{title}</h3>
          {(open || !done) && <p>{description}</p>}
          {done && !open && summary && <div className="advanced-step-summary">{summary}</div>}
        </div>
        {onToggle ? (
          <button type="button" className="advanced-step-toggle" onClick={onToggle} aria-expanded={open}>
            {open ? 'Close' : 'Change'}
          </button>
        ) : !done && !active ? <span className="advanced-step-state">Waiting</span> : null}
      </div>
      {open && <div className="advanced-step-body">{children}</div>}
      {!open && !done && !active && (
        <p className="advanced-step-waiting">{step === 2 ? 'Available after you import a video.' : 'Available after you add subtitles.'}</p>
      )}
    </section>
  );
}

// ─── Ready (terminal) card ──────────────────────────────────────────────

function ReadyCard({
  clips, onEdit, onProcess, onStyle, onRefine, selectedId, onSelect, videoId,
}: {
  videoId?: string;
  clips: ClipData[]; onEdit: (clipId?: string) => void; onProcess: () => void; onStyle: () => void; onRefine: () => void;
  selectedId: string | null; onSelect: (id: string) => void;
}) {
  const [rank, setRank] = useState<'ai' | 'video' | 'both'>('ai');
  const hasSignals = clips.some((c) => c.signals);
  const value = (c: ClipData) => rank === 'video' ? (c.signals?.score ?? -1)
    : rank === 'both' ? Math.round(((c.score || 0) + (c.signals?.score ?? c.score ?? 0)) / 2) : (c.score || 0);
  const sorted = [...clips].sort((a, b) => value(b) - value(a));
  const count = clips.length;
  return (
    <section className="advanced-ready-card" aria-labelledby="advanced-ready-title">
      <div className="advanced-ready-copy">
        <span className="advanced-ready-icon"><Check aria-hidden="true" strokeWidth={2} /></span>
        <div>
          <h3 id="advanced-ready-title">{count} {count === 1 ? 'clip' : 'clips'} ready</h3>
          <p>Best first. Open one to polish it, or export them all.</p>
        </div>
      </div>
      {hasSignals && (
        <div className="mt-3 flex items-center gap-2 text-xs text-text-muted" role="radiogroup" aria-label="Rank clips by">
          Rank by
          {(['ai', 'video', 'both'] as const).map((r) => (
            <button key={r} type="button" role="radio" aria-checked={rank === r} onClick={() => setRank(r)}
              className={'rounded-full px-2.5 py-1 ' + (rank === r ? 'bg-white text-black' : 'ring-1 ring-white/10 hover:text-text')}>
              {r === 'ai' ? 'AI score' : r === 'video' ? 'The video' : 'Both'}
            </button>
          ))}
        </div>
      )}
      <ul className="advanced-ready-grid">
        {sorted.map((c) => (
          <li key={c.clip_id} data-selected={c.clip_id === selectedId} className="advanced-ready-item">
            <button type="button" onClick={() => onSelect(c.clip_id)} aria-pressed={c.clip_id === selectedId} title="Preview this clip" className="advanced-ready-pick">
              {videoId && <ClipThumbnail fileId={videoId} timeSec={c.start_time + Math.min(2, c.duration / 3)} className="advanced-ready-thumb" />}
              <span className="advanced-ready-info">
                <span className="advanced-ready-row">
                  <span className="advanced-ready-score tabular" data-tone={value(c) >= 80 ? 'high' : value(c) >= 50 ? 'mid' : 'low'}
                    title={c.signals ? `AI ${c.score || '–'} · Video ${c.signals.score} (energy ${c.signals.energy}, big moments ${c.signals.peaks}${c.signals.reactions != null ? `, reactions ${c.signals.reactions}` : ''}${c.signals.faces != null ? `, faces ${c.signals.faces}` : ''})` : undefined}>
                    {value(c) >= 0 ? value(c) || '–' : '–'}
                  </span>
                  <span className="advanced-ready-dur tabular">{Math.round(c.duration)} s</span>
                </span>
                <span className="advanced-ready-title">{c.edits?.customTitle || c.title || `Clip ${c.index}`}</span>
                {(c.reason || c.description) && <span className="advanced-ready-reason">{c.reason || c.description}</span>}
              </span>
            </button>
            <button type="button" className="advanced-ready-edit" onClick={() => onEdit(c.clip_id)} aria-label={`Edit ${c.edits?.customTitle || c.title}`}>Edit</button>
          </li>
        ))}
      </ul>
      <VideoSignalsPanel clips={clips} />
      <div className="advanced-ready-actions">
        <button type="button" onClick={() => onEdit()} className="advanced-import-button advanced-import-button--primary">
          <Film className="w-4 h-4" strokeWidth={1.75} />
          Edit clips
          <ArrowRight className="w-4 h-4" />
        </button>
        <button type="button" onClick={onProcess} className="advanced-import-button advanced-import-button--secondary">
          Export clips
        </button>
        <button type="button" onClick={onStyle} className="advanced-ready-link">Choose a caption style</button>
        <button type="button" onClick={onRefine} className="advanced-ready-link">Not quite right? Ask again</button>
      </div>
      <div className="mt-4"><AskVideo /></div>
    </section>
  );
}

// ─── Whisper section (used inside Step 2) ───────────────────────────────

type TranscribeEngine = 'local' | 'assemblyai';

function SubtitlesSection({ onUploadSrt }: { onUploadSrt: (file: File) => Promise<void> }) {
  const currentProject = useProjectStore((s) => s.currentProject);
  const updateCurrentProject = useProjectStore((s) => s.updateCurrentProject);
  const assemblyaiKey = useSettingsStore((s) => s.assemblyaiKey);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const [engine, setEngine] = useState<TranscribeEngine>(assemblyaiKey ? 'assemblyai' : 'local');
  const [language, setLanguage] = useState('auto');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; detail?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasVideo = !!currentProject?.video_file?.path;
  const hasTranscript = !!currentProject?.whisper_words;
  const { ready: speechReady, refresh: refreshModel } = useModelStatus(SPEECH_MODEL);
  const needsModel = engine === 'local' && speechReady === false;
  const findMode = useUIStore((s) => s.findMode);
  const setFindMode = useUIStore((s) => s.setFindMode);
  const hasAiKey = !!useSettingsStore((s) => s.openrouterKey);
  const hasSrt = !!currentProject?.srt_file;

  const handleDownload = async () => {
    const proj = useProjectStore.getState().currentProject;
    if (!proj?.project_id) return;
    try {
      const { opfsReadFile } = await import('@/services/opfs');
      const srtId = `${proj.project_id}_srt_whisper`;
      const file = await opfsReadFile(srtId);
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = proj.srt_file?.filename || 'transcript.srt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      console.error('Transcript download failed:', err);
      setError('Could not read the transcript file to download.');
    }
  };

  const handleGenerate = async () => {
    const proj = useProjectStore.getState().currentProject;
    if (!proj?.video_file?.path || !proj.video_file.duration) return;
    if (engine === 'assemblyai' && !assemblyaiKey) {
      openSettings();
      return;
    }
    const hadTranscript = !!proj.srt_file;
    setRunning(true);
    setError(null);
    setProgress({ pct: 0, detail: 'Starting' });
    try {
      // The speech model downloads once, as part of the first run.
      if (engine === 'local') {
        const { isDownloaded, downloadModel } = await import('@/services/modelManager');
        if (!(await isDownloaded(SPEECH_MODEL))) {
          await downloadModel(SPEECH_MODEL, (pct) => setProgress({ pct: 0, detail: `Getting the speech model ready (one time, ${SPEECH_MODEL.sizeMB} MB): ${Math.round(pct)}%` }));
          refreshModel();
        }
      }
      const { transcribeProject } = await import('@/services/transcribeProject');
      const updates = await transcribeProject(proj, {
        engine, language, assemblyaiKey,
        onProgress: (p) => setProgress({ pct: p.pct, detail: p.detail }),
      });
      // Saved to the database already; this refreshes the open project.
      await updateCurrentProject(updates);
      setProgress({ pct: 100, detail: 'Done' });
      // First run: carry straight on to finding clips.
      if (!hadTranscript && findMode === 'ai' && hasAiKey) useUIStore.getState().setAutoFindClips(true);
    } catch (err) {
      console.error('Transcription failed:', err);
      const { isChunkLoadError } = await import('@/lib/chunkReload');
      if (isChunkLoadError(err)) {
        setError('A newer version of OpenClip is live — reload to continue. (See the prompt at the bottom.)');
        window.dispatchEvent(new CustomEvent('app:chunk-reload-required'));
      } else {
        setError((err as Error)?.message || 'Transcription failed');
      }
    }
    setRunning(false);
  };

  const engineBtn = (id: TranscribeEngine, title: string, sub: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setEngine(id)}
      disabled={running}
      aria-pressed={engine === id}
      className="advanced-transcribe-choice"
    >
      <span className="advanced-transcribe-icon" aria-hidden="true">{icon}</span>
      <span className="advanced-transcribe-label"><strong>{title}</strong><span>{sub}</span></span>
      <span className="advanced-transcribe-check" aria-hidden="true">{engine === id && <Check strokeWidth={2.5} />}</span>
    </button>
  );

  const findBtn = (id: FindMode, title: string, sub: string, icon: React.ReactNode) => (
    <button type="button" onClick={() => setFindMode(id)} disabled={running} aria-pressed={findMode === id} className="advanced-transcribe-choice">
      <span className="advanced-transcribe-icon" aria-hidden="true">{icon}</span>
      <span className="advanced-transcribe-label"><strong>{title}</strong><span>{sub}</span></span>
      <span className="advanced-transcribe-check" aria-hidden="true">{findMode === id && <Check strokeWidth={2.5} />}</span>
    </button>
  );

  return (
    <div className="advanced-subtitles">
      <fieldset className="advanced-transcribe-providers">
        <legend>Transcript</legend>
        <div className="advanced-transcribe-options">
          {engineBtn('local', 'AI On-device', 'Whisper · Runs on this computer', <Cpu />)}
          {engineBtn('assemblyai', 'AssemblyAI', 'Cloud processing · Your API key', <Cloud />)}
        </div>
      </fieldset>

      {engine === 'local' && (
        <label className="advanced-transcribe-language">
          <span><strong>Transcript language</strong><span>Choose a language or let Whisper detect it.</span></span>
          <Select ariaLabel="Transcript language" value={language} onChange={setLanguage} disabled={running} className="min-w-[150px]"
            options={[['auto', 'Auto detect'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']].map(([value, label]) => ({ value, label }))} />
        </label>
      )}

      <div className="advanced-transcribe-info">
        {engine === 'local' ? (
          needsModel
            ? <p>Runs on this computer. The first time, it downloads the free speech model ({SPEECH_MODEL.sizeMB} MB) and keeps it for next time.</p>
            : <p>Runs on this computer with the speech model you downloaded. Speed depends on the recording length and your hardware.</p>
        ) : (
          <>
            <p>Audio is sent to AssemblyAI for transcription. Usage is billed through your AssemblyAI account.</p>
            {assemblyaiKey ? (
              <p className="advanced-transcribe-connected"><Check aria-hidden="true" /> API key connected</p>
            ) : (
              <button type="button" onClick={openSettings} className="advanced-import-text-button">Add your AssemblyAI key in Settings <ArrowRight aria-hidden="true" /></button>
            )}
          </>
        )}
      </div>
      {!hasSrt && (
        <fieldset className="advanced-transcribe-providers">
          <legend>Then</legend>
          <div className="advanced-transcribe-options">
            {findBtn('ai', 'Find the best clips', hasAiKey ? 'The AI picks them by itself (your free key)' : 'Copy one prompt into a free chatbot', <Sparkles />)}
            {findBtn('self', 'Edit the video myself', 'The whole video or a part, no AI needed', <Scissors />)}
          </div>
        </fieldset>
      )}
      {error && <p role="alert" className="advanced-import-notice text-error">{error}</p>}

      {!running ? (
        <div className="advanced-transcribe-actions">
          <div className="advanced-transcribe-generate">
            <button
              type="button"
              onClick={handleGenerate}
              disabled={!hasVideo || (engine === 'assemblyai' && !assemblyaiKey) || (engine === 'local' && speechReady === null)}
              className="advanced-import-button advanced-import-button--primary"
            >
              {hasSrt ? <RotateCcw aria-hidden="true" /> : <Wand2 aria-hidden="true" />}
              {hasSrt ? (hasTranscript ? 'Redo transcript' : 'Make a word-perfect transcript') : 'Get clips'}
            </button>
            {hasTranscript && (
              <button type="button" onClick={handleDownload} className="advanced-import-button advanced-import-button--secondary">
                <Download aria-hidden="true" /> Download .srt
              </button>
            )}
          </div>
          <div className="advanced-transcribe-upload">
            <span>{hasSrt ? 'or' : 'Have subtitles already?'}</span>
            <FileUploadButton accept=".srt" fileType="srt" label="Upload SRT" variant="ghost" onUploaded={onUploadSrt} />
          </div>
        </div>
      ) : (
        <div className="advanced-transcribe-progress" aria-busy="true">
          <div className="advanced-transcribe-progress-heading">
            <span><Loader2 aria-hidden="true" className="animate-spin" /> {hasSrt ? 'Writing the transcript' : 'Getting clips: writing the transcript first'}</span>
            <strong>{Math.round(progress?.pct ?? 0)}%</strong>
          </div>
          <div className="advanced-transcribe-track" role="progressbar" aria-label="Transcription progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress?.pct ?? 0}>
            <div style={{ width: `${Math.max(0, Math.min(100, progress?.pct ?? 0))}%` }} />
          </div>
          <p role="status">{progress?.detail || 'Preparing audio…'}</p>
        </div>
      )}
      <WordFixesEditor />
    </div>
  );
}

/** Names and terms the transcript gets wrong, fixed automatically. */
function WordFixesEditor() {
  const [fixes, setFixes] = useState<Array<{ from: string; to: string }>>(() => {
    try { return JSON.parse(localStorage.getItem('openclip_word_fixes') || '[]'); } catch { return []; }
  });
  const [msg, setMsg] = useState<string | null>(null);
  const update = async (next: Array<{ from: string; to: string }>) => {
    setFixes(next);
    (await import('@/lib/wordFixes')).saveWordFixes(next);
  };
  const applyNow = async () => {
    const { applyWordFixes } = await import('@/lib/wordFixes');
    const proj = useProjectStore.getState().currentProject;
    let changedLines = 0;
    // Transcript file: rewrite it so new clips get the fixed words too.
    if (proj?.srt_file?.path) {
      const { opfsReadFile, opfsWriteBytes } = await import('@/services/opfs');
      const text = await (await opfsReadFile(proj.srt_file.path)).text();
      const fixed = applyWordFixes(text);
      if (fixed !== text) await opfsWriteBytes(proj.srt_file.path, new TextEncoder().encode(fixed));
    }
    // Clips keep their own copy of the lines; fix those, and drop translations of the old text.
    const { clips, updateClip } = useClipStore.getState();
    for (const c of clips) {
      const entries = c.entries.map((e) => ({ ...e, text: applyWordFixes(e.text) }));
      const n = entries.filter((e, i) => e.text !== c.entries[i].text).length;
      if (n) { changedLines += n; await updateClip(c.clip_id, { entries, translations: undefined }); }
    }
    setMsg(changedLines ? `Fixed ${changedLines} caption ${changedLines === 1 ? 'line' : 'lines'} in this project.` : 'Nothing to fix in this project.');
  };
  return (
    <details className="advanced-json-import">
      <summary>Fix words the transcript gets wrong{fixes.length ? ` (${fixes.length})` : ''}</summary>
      <div className="mt-3 space-y-2">
        <p className="text-[13px] text-text-dim">For names, brands and jargon. Applied to every new transcript automatically.</p>
        {fixes.map((f, i) => (
          <div key={i} className="flex items-center gap-2">
            <input aria-label="Heard as" value={f.from} placeholder="open clip" onChange={(e) => void update(fixes.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)))}
              className="min-w-0 flex-1 rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text" />
            <span aria-hidden="true" className="text-text-dim">→</span>
            <input aria-label="Should be" value={f.to} placeholder="OpenClip" onChange={(e) => void update(fixes.map((x, k) => (k === i ? { ...x, to: e.target.value } : x)))}
              className="min-w-0 flex-1 rounded-lg border border-border-light bg-input px-2.5 py-1.5 text-[13px] text-text" />
            <button type="button" aria-label="Remove fix" onClick={() => void update(fixes.filter((_, k) => k !== i))} className="px-1.5 text-text-dim hover:text-error">×</button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" onClick={() => void update([...fixes, { from: '', to: '' }])} className="advanced-import-button advanced-import-button--secondary">Add a fix</button>
          {fixes.some((f) => f.from.trim()) && (
            <button type="button" onClick={() => void applyNow()} className="advanced-import-button advanced-import-button--secondary">Apply to this project now</button>
          )}
        </div>
        {msg && <p role="status" className="text-[13px] text-success">{msg}</p>}
      </div>
    </details>
  );
}
