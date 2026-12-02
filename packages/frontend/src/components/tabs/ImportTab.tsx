import { AskVideo } from '@/components/import/AskVideo';
import { BatchQueue } from '@/components/import/BatchQueue';
import { useEffect, useState, type ReactNode } from 'react';
import { Select } from '@/components/ui/Select';
import {
  Film, Loader2, Check, Download, RotateCcw, HardDrive, Cpu, Cloud, ExternalLink, Scissors, ListChecks, Upload,
} from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useUIStore } from '@/stores/uiStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useStyleStore } from '@/stores/styleStore';
import { useModelStatus } from '@/components/models/ModelControls';
import { SPEECH_MODELS, getSelectedSpeechModel, setSelectedSpeechModel, onModelsChanged } from '@/services/modelManager';
import { AiClipsGenerator } from '@/components/import/AiClipsGenerator';
import { VisualNotesPanel } from '@/components/import/VisualNotesPanel';
import {
  AdvancedVideoSection as VideoSection,
  ImportFileButton as FileUploadButton,
  ImportFeedback,
  useFileImport,
  VIDEO_ACCEPT,
} from '@/components/import/AdvancedImportSource';
import '@/components/import/advanced-import.css';
import { ManualClip } from '@/components/import/ManualClip';
import { ClipChoices } from '@/components/import/ClipChoices';
import { AutoEditsPanel, SizesPanel } from '@/components/brandkit/KitPanels';
import { KitPicker, RangePicker, SetupGroup, StylePresets } from '@/components/import/SetupPanels';
import { ClipsPanel } from '@/components/clips/ClipsPanel';
import { ClipThumbnail } from '@/components/clips/ClipThumbnail';
import { appliedTemplateInfo } from '@/lib/applyTemplate';
import { autoClipCount, useClipFindPrefs } from '@/lib/clipFindPrefs';
import { ASSEMBLYAI_OFFER_LABEL, ASSEMBLYAI_OFFER_URL } from '@/lib/assemblyaiOffer';
import { cn } from '@/lib/cn';

const fmtTime = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

/**
 * The project page. No video yet: the upload box. Video in: the setup (a
 * sticky column with the video, a summary and Get clips; the choices beside
 * it). Clips found: the clips panel, with the setup one click away.
 */
export function ImportTab() {
  const { currentProject } = useProjectStore();
  const { clips, loadJsonClips } = useClipStore();
  const hasVideo = !!currentProject?.video_file;
  const hasSrt = !!currentProject?.srt_file;
  const hasClips = clips.length > 0;

  // Auto-recover: a project with a stored JSON + SRT but no clips (an earlier
  // load failed) parses its clips on open instead of asking for the files again.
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

  // Once there are clips, the clips panel is the page; the setup is one click away.
  const [showSetup, setShowSetup] = useState(false);
  useEffect(() => { setShowSetup(false); }, [projectId]);

  if (hasVideo && hasSrt && hasClips && !showSetup) {
    return (
      <div className="px-3 pb-12 pt-6 sm:px-6">
        <ClipsPanel onSetup={() => setShowSetup(true)} onRefine={() => { setShowSetup(true); window.setTimeout(() => jump('setup-find'), 50); }} />
      </div>
    );
  }

  if (!hasVideo) {
    return (
      <div className="advanced-import">
        <header className="mb-6">
          <h1 className="font-display text-[26px] font-bold leading-[1.1] tracking-[-0.02em] text-text sm:text-[32px]">{currentProject?.name ?? 'New project'}</h1>
          <p className="mt-2 text-sm text-text-muted">Add the long video you want clips from.</p>
        </header>
        <BatchQueue />
        <div className="max-w-[760px]">
          <VideoSection done={false} active file={null} onUpload={async () => { /* useFileImport stores it */ }} />
        </div>
      </div>
    );
  }

  return <SetupPage onShowClips={hasClips ? () => setShowSetup(false) : undefined} />;
}

// ─── The setup ─────────────────────────────────────────────────────────

function SetupPage({ onShowClips }: { onShowClips?: () => void }) {
  const project = useProjectStore((s) => s.currentProject);
  const clips = useClipStore((s) => s.clips);
  const findMode = useUIStore((s) => s.findMode);
  const setFindMode = useUIStore((s) => s.setFindMode);
  const hasAiKey = !!useSettingsStore((s) => s.openrouterKey);
  const t = useTranscription();
  if (!project?.video_file) return null;
  const hasSrt = !!project.srt_file;
  const name = project.name;

  return (
    <div className="advanced-import">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 max-w-[820px]">
          <h1 title={name} className="line-clamp-2 font-display text-[24px] font-bold leading-[1.12] tracking-[-0.02em] text-text [text-wrap:balance] sm:text-[30px]">{name}</h1>
          <p className="mt-2 text-sm text-text-muted">
            {!hasSrt ? 'Choose what you want from this video, then press Get clips.'
              : findMode === 'self' ? 'The transcript is ready. Pick the part you want and edit it.'
                : 'The transcript is ready. Now find the clips.'}
          </p>
        </div>
        {onShowClips && (
          <button type="button" onClick={onShowClips}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
            See the {clips.length} {clips.length === 1 ? 'clip' : 'clips'}
          </button>
        )}
      </header>

      <BatchQueue />

      <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12 xl:grid-cols-[340px_minmax(0,1fr)]">
        {/* Left: the video, what will happen, and the one action. Stays in view. */}
        <aside aria-label="Video" className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6 lg:self-start">
          <VideoCard />
          {!hasSrt ? (
            <div className="hidden flex-col gap-4 lg:flex">
              <Summary t={t} />
              <RunPanel t={t} />
            </div>
          ) : (
            <TranscriptCard t={t} />
          )}
          <p className="hidden items-start gap-2 text-xs leading-5 text-text-dim lg:flex">
            <HardDrive className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            Your files stay in this browser. Only AssemblyAI (if you pick it) and chatbots you paste into get any text or audio.
          </p>
        </aside>

        {/* Right: the choices, top to bottom in the order they matter. */}
        <div className="min-w-0">
          {!hasSrt ? (
            <>
              <Section id="setup-clips" title="What to make">
                <div role="radiogroup" aria-label="How to make clips" className="grid gap-2.5 sm:grid-cols-2">
                  <Choice on={findMode === 'ai'} disabled={t.running} onClick={() => setFindMode('ai')} icon={<ListChecks className="h-5 w-5" />}
                    title="Find the best moments" sub={hasAiKey ? 'The AI picks them for you.' : 'Paste one prompt into a free chatbot.'} />
                  <Choice on={findMode === 'self'} disabled={t.running} onClick={() => setFindMode('self')} icon={<Film className="h-5 w-5" />}
                    title="Edit the video myself" sub="Use the whole video or a part of it." />
                </div>
                {findMode === 'ai' && <div className="mt-6"><ClipChoices disabled={t.running} /></div>}
                <div className="mt-6"><RangePicker disabled={t.running} /></div>
              </Section>

              <Section id="setup-style" title="Style" hint="Pick a brand kit and it fills in everything here. Changes apply to this video only.">
                <div className="flex flex-col gap-7">
                  <KitPicker disabled={t.running} />
                  <SetupGroup title="Sizes and layouts"><SizesPanel /></SetupGroup>
                  <div className="setup-captions flex flex-col gap-7"><StylePresets /></div>
                </div>
              </Section>

              <Section id="setup-auto" title="Automatic edits" hint="Done for you on every clip. Each one can be turned off later in the editor.">
                <AutoEditsPanel />
              </Section>

              <Section id="setup-transcript" title="Transcript" hint="The words of your video, used to find clips and write captions.">
                <TranscriptOptions t={t} />
              </Section>

              {/* Phones and tablets: the action stays at the bottom of the screen. */}
              <div className="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-white/[0.08] bg-surface px-4 pb-4 pt-3 lg:hidden">
                <RunPanel t={t} compact />
              </div>
            </>
          ) : (
            <>
              <Section id="setup-find" title={findMode === 'self' ? 'Make your clip' : 'Find the clips'}
                hint={findMode === 'self' ? 'Use the whole video or a part of it, then edit it.' : 'One click with a free AI key, or copy one prompt into any free chatbot and paste the reply.'}>
                <FindClips />
              </Section>
              <Section id="setup-transcript" title="Redo the transcript" hint="Only needed if the words are wrong, or to try another speech model.">
                <TranscriptOptions t={t} />
                <div className="mt-5"><RunPanel t={t} redo /></div>
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 border-t border-white/[0.07] py-8 first:border-t-0 first:pt-0">
      <div className="mb-5">
        <h2 id={`${id}-title`} className="text-[17px] font-semibold tracking-[-0.01em] text-text">{title}</h2>
        {hint && <p className="mt-1 max-w-[65ch] text-[13px] leading-5 text-text-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** A big either/or option with a title and one line under it. */
function Choice({ on, title, sub, icon, tag, disabled, onClick }: {
  on: boolean; title: string; sub: string; icon: ReactNode; tag?: string; disabled?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onClick}
      className={cn('flex min-w-0 items-start gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60',
        on ? 'border-accent/60 bg-accent/[0.05]' : 'border-white/[0.1] hover:border-white/[0.22]')}>
      <span className={cn('mt-0.5 shrink-0', on ? 'text-accent' : 'text-text-dim')} aria-hidden>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-text">{title}{tag && <span className="text-xs font-medium text-success">{tag}</span>}</span>
        <span className="mt-0.5 block text-[13px] leading-5 text-text-muted">{sub}</span>
      </span>
      <span aria-hidden className={cn('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', on ? 'border-accent' : 'border-white/30')}>
        {on && <span className="h-2 w-2 rounded-full bg-accent" />}
      </span>
    </button>
  );
}

/** The video: a frame from it, its name and length, and Replace (or drop a new one on it). */
function VideoCard() {
  const file = useProjectStore((s) => s.currentProject?.video_file);
  const state = useFileImport(VIDEO_ACCEPT, 'video', async () => { /* useFileImport stores it */ });
  const [dragging, setDragging] = useState(false);
  if (!file) return null;
  return (
    <section aria-label="Your video"
      className={cn('overflow-hidden rounded-xl border bg-panel', dragging ? 'border-accent' : 'border-white/[0.08]')}
      onDragOver={(e) => { if (!Array.from(e.dataTransfer.types).includes('Files')) return; e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const f = Array.from(e.dataTransfer.files).slice(0, 1); if (f.length) void state.importFiles(f); }}>
      <div className="relative aspect-video bg-input">
        {file.path && <ClipThumbnail fileId={file.path} timeSec={Math.min(30, (file.duration ?? 10) * 0.2)} className="h-full w-full rounded-none border-0" />}
        {file.duration ? <span className="absolute bottom-2 right-2.5 text-xs font-medium tabular-nums text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]">{fmtTime(file.duration)}</span> : null}
        {dragging && <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm font-semibold text-accent">Drop to replace</span>}
      </div>
      <div className="flex items-center gap-3 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-text" title={file.filename}>{file.filename}</p>
        <button type="button" onClick={state.chooseFile} disabled={state.uploading}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted ring-1 ring-white/[0.12] hover:bg-white/[0.05] hover:text-text disabled:opacity-50">
          {state.uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Replace
        </button>
      </div>
      <input ref={state.inputRef} type="file" accept={VIDEO_ACCEPT} onChange={state.onInputChange} hidden aria-label="Replace video" />
      {(state.uploading || state.error) && <div className="px-4 pb-3"><ImportFeedback state={state} fileType="video" id="setup-replace-feedback" /></div>}
    </section>
  );
}

/** What pressing Get clips will do, one line per choice; each line jumps to its section. */
function Summary({ t }: { t: Transcription }) {
  const project = useProjectStore((s) => s.currentProject);
  const findMode = useUIStore((s) => s.findMode);
  const { count, minLen, maxLen } = useClipFindPrefs();
  const styles = useStyleStore((s) => s.styles);
  const [kit, setKit] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void appliedTemplateInfo().then((i) => { if (alive) setKit(i ? `${i.name}${i.customised ? ' (changed)' : ''}` : null); }).catch(() => {});
    return () => { alive = false; };
  }, [styles]);
  const dur = project?.video_file?.duration ?? 0;
  const range = project?.clip_range;
  const n = count === 'auto' ? autoClipCount(range ? range.end - range.start : dur) : count;
  const rows: Array<[string, string, string]> = [
    ['Clips', findMode === 'self' ? 'You pick and edit them' : `${count === 'auto' ? 'About ' : ''}${n}, ${minLen} to ${maxLen} s each`, 'setup-clips'],
    ['From', range ? `${fmtTime(range.start)} to ${fmtTime(range.end)}` : `The whole video${dur ? `, ${fmtTime(dur)}` : ''}`, 'setup-clips'],
    ['Brand kit', kit ?? 'None', 'setup-style'],
    ['Transcript', t.engine === 'assemblyai' ? 'AssemblyAI, in the cloud' : `${t.speechModel.name}, on this computer`, 'setup-transcript'],
  ];
  return (
    <dl className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08]">
      {rows.map(([k, v, id]) => (
        <div key={k}>
          <button type="button" onClick={() => jump(id)} className="flex w-full items-baseline gap-3 px-4 py-2.5 text-left hover:bg-white/[0.03]">
            <dt className="w-[74px] shrink-0 text-xs text-text-dim">{k}</dt>
            <dd className="min-w-0 flex-1 text-[13px] leading-5 text-text">{v}</dd>
          </button>
        </div>
      ))}
    </dl>
  );
}

/** Get clips (or Redo transcript), its progress, and the subtitle-file shortcut. */
function RunPanel({ t, compact, redo }: { t: Transcription; compact?: boolean; redo?: boolean }) {
  const findMode = useUIStore((s) => s.findMode);
  const label = redo ? (t.hasTranscript ? 'Redo transcript' : 'Make a word-perfect transcript') : findMode === 'self' ? 'Get the transcript' : 'Get clips';
  if (t.running) {
    return (
      <div aria-busy="true" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3 text-[13px] font-medium text-text">
          <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden /> {redo ? 'Writing the transcript' : 'Writing the transcript first'}</span>
          <span className="tabular-nums">{Math.round(t.progress?.pct ?? 0)}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Transcription progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.progress?.pct ?? 0}>
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.max(0, Math.min(100, t.progress?.pct ?? 0))}%` }} />
        </div>
        <p role="status" className="text-xs text-text-muted">{t.progress?.detail || 'Preparing audio…'}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {t.error && <p role="alert" className="text-xs leading-5 text-error">{t.error}</p>}
      <div className={cn('flex gap-2', compact ? 'items-center' : redo ? 'flex-wrap' : 'flex-col')}>
        <button type="button" onClick={() => void t.run()} disabled={!t.canRun}
          className={cn('inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-[15px] font-semibold text-[#1a1408] hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40',
            compact ? 'flex-1' : redo ? '' : 'w-full')}>
          {redo ? <RotateCcw className="h-4 w-4" aria-hidden /> : <Scissors className="h-4 w-4" aria-hidden />} {label}
        </button>
        {redo && t.hasTranscript && (
          <button type="button" onClick={() => void t.download()}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">
            <Download className="h-4 w-4" aria-hidden /> Download .srt
          </button>
        )}
      </div>
      {!compact && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-dim">
          <span>{redo ? 'Or use your own subtitles:' : 'Have subtitles already?'}</span>
          <FileUploadButton accept=".srt" fileType="srt" label="Upload SRT" variant="ghost" onUploaded={async () => { /* stored by the button */ }} />
        </div>
      )}
    </div>
  );
}

/** After the transcript: what it is, with download and a way back to redo it. */
function TranscriptCard({ t }: { t: Transcription }) {
  const srt = useProjectStore((s) => s.currentProject?.srt_file);
  if (!srt) return null;
  const size = srt.size_bytes < 1024 * 1024 ? `${Math.max(1, Math.round(srt.size_bytes / 1024))} KB` : `${(srt.size_bytes / 1048576).toFixed(1)} MB`;
  return (
    <section aria-label="Transcript" className="rounded-xl border border-white/[0.08] px-4 py-3.5">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-text"><Check className="h-4 w-4 text-success" aria-hidden /> Transcript ready</p>
      <p className="mt-1 truncate text-xs text-text-dim" title={srt.filename}>{srt.filename}, {size}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {t.hasTranscript && (
          <button type="button" onClick={() => void t.download()} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.12] hover:bg-white/[0.05]">
            <Download className="h-3.5 w-3.5" aria-hidden /> Download .srt
          </button>
        )}
        <button type="button" onClick={() => jump('setup-transcript')} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted hover:bg-white/[0.05] hover:text-text">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Redo
        </button>
      </div>
    </section>
  );
}

/** How the transcript is made: on this computer (model, language) or AssemblyAI. */
function TranscriptOptions({ t }: { t: Transcription }) {
  return (
    <div className="flex flex-col gap-5">
      <div role="radiogroup" aria-label="Transcript made by" className="grid gap-2.5 sm:grid-cols-2">
        <Choice on={t.engine === 'local'} disabled={t.running} onClick={() => t.setEngine('local')} icon={<Cpu className="h-5 w-5" />}
          title="On this computer" sub="Free and private, with Whisper." />
        <Choice on={t.engine === 'assemblyai'} disabled={t.running} onClick={() => t.setEngine('assemblyai')} icon={<Cloud className="h-5 w-5" />}
          title="AssemblyAI" sub="In the cloud with your key. Faster on slow computers." tag={ASSEMBLYAI_OFFER_LABEL} />
      </div>

      {t.engine === 'local' ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1.5">
              <span className="text-[13px] font-medium text-text">Speech model</span>
              <Select ariaLabel="Speech model" value={t.speechModel.id} onChange={(id) => setSelectedSpeechModel(id)} disabled={t.running} className="w-full"
                options={SPEECH_MODELS.map((m) => ({ value: m.id, label: `${m.name}, ${m.sizeMB} MB` }))} />
            </label>
            {!t.speechModel.englishOnly && (
              <label className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[13px] font-medium text-text">Language</span>
                <Select ariaLabel="Transcript language" value={t.language} onChange={t.setLanguage} disabled={t.running} className="w-full"
                  options={[['auto', 'Detect it'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']].map(([value, label]) => ({ value, label }))} />
              </label>
            )}
          </div>
          <p className="text-xs leading-5 text-text-dim">
            {t.needsModel
              ? `The first run downloads ${t.speechModel.name} (${t.speechModel.sizeMB} MB) once; after that it works offline.`
              : `${t.speechModel.name} is downloaded and ready.`}
            {t.speechModel.englishOnly ? ' English only: smaller and sharper for English videos.' : ''}
          </p>
        </>
      ) : (
        <div className="flex flex-col gap-2 text-xs leading-5 text-text-muted">
          <p>Your audio is sent to AssemblyAI and billed to your AssemblyAI account.</p>
          {t.assemblyaiKey ? (
            <p className="flex items-center gap-1.5 text-success"><Check className="h-3.5 w-3.5" aria-hidden /> Key saved</p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button type="button" onClick={t.openSettings} className="font-medium text-text underline decoration-white/30 underline-offset-[3px] hover:decoration-white">Add your AssemblyAI key</button>
              <a href={ASSEMBLYAI_OFFER_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-text-muted underline decoration-white/20 underline-offset-[3px] hover:text-text">
                Sign up and get {ASSEMBLYAI_OFFER_LABEL} <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
              <span className="text-text-dim">A referral link; AssemblyAI’s terms apply.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Finding clips once the transcript exists: AI, chatbot prompt, JSON or by hand. */
function FindClips() {
  const loadJsonClips = useClipStore((s) => s.loadJsonClips);
  const findMode = useUIStore((s) => s.findMode);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="advanced-clips-flow">
      {findMode === 'self' && <ManualClip open />}
      <p className="advanced-import-note">The prompt includes your transcript. Pasting it into a chatbot shares that text with the provider you choose.</p>
      <AiClipsGenerator />
      <AskVideo />
      <VisualNotesPanel />
      <details className="advanced-json-import">
        <summary>Or upload a JSON file instead</summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <FileUploadButton accept=".json" fileType="json" label="Choose JSON File" variant="ghost"
            onUploaded={async () => {
              setNotice(null);
              const proj = useProjectStore.getState().currentProject;
              if (!proj?.srt_file?.path) { setNotice('Generate or upload subtitles first, then the JSON.'); return; }
              if (!proj?.json_file?.path) return;
              try {
                await loadJsonClips(proj.json_file.path, proj.srt_file.path);
                if (useClipStore.getState().clips.length === 0) setNotice('No clips were found in that JSON. Check its format and try again.');
              } catch (err) {
                console.error('Failed to load clips from JSON:', err);
                setNotice('Could not read that JSON file. Make sure it is valid JSON.');
              }
            }} />
        </div>
      </details>
      {findMode !== 'self' && <ManualClip />}
      {notice && <p role="alert" className="advanced-import-notice text-warning">{notice}</p>}
    </div>
  );
}

// ─── Transcription (shared by the summary, the button and the options) ─────

type Engine = 'local' | 'assemblyai';
type Transcription = ReturnType<typeof useTranscription>;

function useTranscription() {
  const currentProject = useProjectStore((s) => s.currentProject);
  const updateCurrentProject = useProjectStore((s) => s.updateCurrentProject);
  const assemblyaiKey = useSettingsStore((s) => s.assemblyaiKey);
  const openSettings = useSettingsStore((s) => s.openSettings);
  const findMode = useUIStore((s) => s.findMode);
  const hasAiKey = !!useSettingsStore((s) => s.openrouterKey);
  const [engine, setEngine] = useState<Engine>(assemblyaiKey ? 'assemblyai' : 'local');
  const [language, setLanguage] = useState('auto');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; detail?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [speechModel, setSpeechModelState] = useState(getSelectedSpeechModel);
  useEffect(() => onModelsChanged(() => setSpeechModelState(getSelectedSpeechModel())), []);
  const { ready: speechReady, refresh: refreshModel } = useModelStatus(speechModel);

  const hasVideo = !!currentProject?.video_file?.path;
  const hasTranscript = !!currentProject?.whisper_words;
  const needsModel = engine === 'local' && speechReady === false;
  const canRun = hasVideo && !(engine === 'assemblyai' && !assemblyaiKey) && !(engine === 'local' && speechReady === null);

  const download = async () => {
    const proj = useProjectStore.getState().currentProject;
    if (!proj?.project_id) return;
    try {
      const { opfsReadFile } = await import('@/services/opfs');
      const file = await opfsReadFile(`${proj.project_id}_srt_whisper`);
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

  const run = async () => {
    const proj = useProjectStore.getState().currentProject;
    if (!proj?.video_file?.path || !proj.video_file.duration) return;
    if (engine === 'assemblyai' && !assemblyaiKey) { openSettings(); return; }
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
      await updateCurrentProject(updates);
      setProgress({ pct: 100, detail: 'Done' });
      // First run: carry straight on to finding clips.
      if (!hadTranscript && findMode === 'ai' && hasAiKey) useUIStore.getState().setAutoFindClips(true);
    } catch (err) {
      console.error('Transcription failed:', err);
      const { isChunkLoadError } = await import('@/lib/chunkReload');
      if (isChunkLoadError(err)) {
        setError('A newer version of OpenClip is live. Reload to continue (see the prompt at the bottom).');
        window.dispatchEvent(new CustomEvent('app:chunk-reload-required'));
      } else {
        setError((err as Error)?.message || 'Transcription failed');
      }
    }
    setRunning(false);
  };

  return {
    engine, setEngine, language, setLanguage, running, progress, error, speechModel, needsModel,
    canRun, hasTranscript, assemblyaiKey, openSettings, run, download,
  };
}
