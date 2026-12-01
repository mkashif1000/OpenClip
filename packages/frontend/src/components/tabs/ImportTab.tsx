import { AskVideo } from '@/components/import/AskVideo';
import { BatchQueue } from '@/components/import/BatchQueue';
import { useEffect, useState } from 'react';
import { Select } from '@/components/ui/Select';
import {
  Film, Loader2, Check, ArrowRight, Download, RotateCcw, HardDrive, Cpu, Cloud, ExternalLink, Scissors, ListChecks,
} from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useUIStore, type FindMode } from '@/stores/uiStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useModelStatus } from '@/components/models/ModelControls';
import { SPEECH_MODELS, getSelectedSpeechModel, setSelectedSpeechModel, onModelsChanged } from '@/services/modelManager';
import { AiClipsGenerator } from '@/components/import/AiClipsGenerator';
import { VisualNotesPanel } from '@/components/import/VisualNotesPanel';
import {
  AdvancedVideoSection as VideoSection,
  ImportFileButton as FileUploadButton,
} from '@/components/import/AdvancedImportSource';
import '@/components/import/advanced-import.css';
import { ManualClip } from '@/components/import/ManualClip';
import { ClipChoices } from '@/components/import/ClipChoices';
import { AutoEditsPanel, SizesPanel } from '@/components/brandkit/KitPanels';
import { KitPicker, RangePicker, SetupGroup, StylePresets } from '@/components/import/SetupPanels';
import { ClipsPanel } from '@/components/clips/ClipsPanel';
import { ASSEMBLYAI_OFFER_LABEL, ASSEMBLYAI_OFFER_URL } from '@/lib/assemblyaiOffer';

type Step = 'video' | 'srt' | 'json' | 'ready';

export function ImportTab() {
  const { currentProject } = useProjectStore();
  const { clips, loadJsonClips } = useClipStore();
  const findMode = useUIStore((s) => s.findMode);
  const [clipNotice, setClipNotice] = useState<string | null>(null);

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
  // Once there are clips, the clips panel is the page; the setup is one click away.
  const [showSetup, setShowSetup] = useState(false);
  useEffect(() => { setShowSetup(false); }, [projectId]);

  if (currentStep === 'ready' && !showSetup) {
    return (
      <div className="px-3 pb-12 pt-5 sm:px-6">
        <div className="mx-auto mb-3 flex max-w-[1280px] justify-end">
          <button type="button" onClick={() => setShowSetup(true)} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Video and setup</button>
        </div>
        <ClipsPanel onRefine={() => { setShowSetup(true); setReopened('json'); }} />
      </div>
    );
  }

  return (
    <div className="advanced-import">
      <div className="advanced-import-heading">
        <div>
          <h2>{currentProject?.name ?? 'New project'}</h2>
          <p className="advanced-import-intro">
            Choose what you want from this video, then press Get clips.
          </p>
        </div>
        {hasClips && <button type="button" onClick={() => setShowSetup(false)} className="advanced-import-button advanced-import-button--primary">See the {clips.length} clips</button>}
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
            description={hasSrt ? 'The words of your video, used for captions and finding clips.' : 'Pick what you want, then press Get clips. It writes the transcript and finds the clips in one go.'}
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
  const [speechModel, setSpeechModelState] = useState(getSelectedSpeechModel);
  useEffect(() => onModelsChanged(() => setSpeechModelState(getSelectedSpeechModel())), []);
  const { ready: speechReady, refresh: refreshModel } = useModelStatus(speechModel);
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
        const { isDownloaded, downloadModel, getSelectedSpeechModel: getActive } = await import('@/services/modelManager');
        const activeModel = getActive();
        if (!(await isDownloaded(activeModel))) {
          await downloadModel(activeModel, (pct) => setProgress({ pct: 0, detail: `Getting ${activeModel.name} ready (one time, ${activeModel.sizeMB} MB): ${Math.round(pct)}%` }));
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

  const engineBtn = (id: TranscribeEngine, title: string, sub: string, icon: React.ReactNode, tag?: string) => (
    <button
      type="button"
      onClick={() => setEngine(id)}
      disabled={running}
      aria-pressed={engine === id}
      className="advanced-transcribe-choice"
    >
      <span className="advanced-transcribe-icon" aria-hidden="true">{icon}</span>
      <span className="advanced-transcribe-label"><strong>{title}{tag && <span className="advanced-offer-tag">{tag}</span>}</strong><span>{sub}</span></span>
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
      {!hasSrt && (
        <fieldset className="advanced-transcribe-providers">
          <legend>Clips</legend>
          <div className="advanced-transcribe-options">
            {findBtn('ai', 'Find the best moments', hasAiKey ? 'The AI picks them for you' : 'Paste one prompt into a free chatbot', <ListChecks />)}
            {findBtn('self', 'Edit the video myself', 'Use the whole video or a part of it', <Film />)}
          </div>
        </fieldset>
      )}
      {!hasSrt && findMode === 'ai' && <ClipChoices disabled={running} />}
      {!hasSrt && <RangePicker disabled={running} />}
      {!hasSrt && <div className="get-clips-divider" aria-hidden="true" />}
      {!hasSrt && <KitPicker disabled={running} />}
      {!hasSrt && <SetupGroup title="Sizes and layouts"><SizesPanel /></SetupGroup>}
      {!hasSrt && <SetupGroup title="Automatic edits"><AutoEditsPanel /></SetupGroup>}
      {!hasSrt && <StylePresets />}
      {!hasSrt && <div className="get-clips-divider" aria-hidden="true" />}
      <fieldset className="advanced-transcribe-providers">
        <legend>Transcript</legend>
        <div className="advanced-transcribe-options">
          {engineBtn('local', 'AI On-device', 'Whisper · Runs on this computer', <Cpu />)}
          {engineBtn('assemblyai', 'AssemblyAI', 'Cloud processing · Your API key', <Cloud />, ASSEMBLYAI_OFFER_LABEL)}
        </div>
      </fieldset>

      {engine === 'local' && (
        <>
          <label className="advanced-transcribe-language">
            <span>
              <strong>Local speech model</strong>
              <span>English-only models are smaller and faster; larger models are more accurate.</span>
            </span>
            <Select
              ariaLabel="Local speech model"
              value={speechModel.id}
              onChange={(id) => setSelectedSpeechModel(id)}
              disabled={running}
              className="min-w-[210px]"
              options={SPEECH_MODELS.map((m) => ({
                value: m.id,
                label: `${m.name} · ${m.sizeMB} MB`,
              }))}
            />
          </label>
          {!speechModel.englishOnly && (
            <label className="advanced-transcribe-language">
              <span><strong>Transcript language</strong><span>Choose a language or let Whisper detect it.</span></span>
              <Select ariaLabel="Transcript language" value={language} onChange={setLanguage} disabled={running} className="min-w-[150px]"
                options={[['auto', 'Auto detect'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']].map(([value, label]) => ({ value, label }))} />
            </label>
          )}
        </>
      )}

      <div className="advanced-transcribe-info">
        {engine === 'local' ? (
          needsModel
            ? <p>Runs on this computer using <strong>{speechModel.name}</strong>. First run downloads {speechModel.sizeMB} MB once and keeps it offline.{speechModel.englishOnly ? ' Optimized for English speech.' : ''}</p>
            : <p>Runs on this computer with <strong>{speechModel.name}</strong> ({speechModel.sizeMB} MB, already downloaded).{speechModel.englishOnly ? ' English only — faster and sharper on English clips.' : ''}</p>
        ) : (
          <>
            <p>Audio is sent to AssemblyAI for transcription. Usage is billed through your AssemblyAI account.</p>
            {assemblyaiKey ? (
              <p className="advanced-transcribe-connected"><Check aria-hidden="true" /> API key connected</p>
            ) : (
              <>
                <a href={ASSEMBLYAI_OFFER_URL} target="_blank" rel="noopener noreferrer" className="advanced-import-text-button">Sign up and get {ASSEMBLYAI_OFFER_LABEL} <ExternalLink aria-hidden="true" /></a>
                <button type="button" onClick={openSettings} className="advanced-import-text-button">Paste your AssemblyAI key <ArrowRight aria-hidden="true" /></button>
                <p className="text-[12px] text-text-dim">Referral link. AssemblyAI’s terms and eligibility apply.</p>
              </>
            )}
          </>
        )}
      </div>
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
              {hasSrt ? <RotateCcw aria-hidden="true" /> : <Scissors aria-hidden="true" />}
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
    </div>
  );
}

