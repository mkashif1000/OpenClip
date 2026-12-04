import { AskVideo } from '@/components/import/AskVideo';
import { BatchQueue } from '@/components/import/BatchQueue';
import { useEffect, useState, type ReactNode } from 'react';
import { Select } from '@/components/ui/Select';
import {
  Loader2, Check, Download, RotateCcw, HardDrive, Cpu, Cloud, ExternalLink, Scissors, AudioLines, ChevronDown,
} from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { useUIStore } from '@/stores/uiStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useStyleStore } from '@/stores/styleStore';
import { useModelStatus } from '@/components/models/ModelControls';
import { SPEECH_MODELS, getSelectedSpeechModel, setSelectedSpeechModel, onModelsChanged } from '@/services/modelManager';
import { AiClipsGenerator, useClipFinder } from '@/components/import/AiClipsGenerator';
import { VisualNotesPanel } from '@/components/import/VisualNotesPanel';
import {
  AdvancedVideoSection as VideoSection,
  ImportFileButton as FileUploadButton,
} from '@/components/import/AdvancedImportSource';
import '@/components/import/advanced-import.css';
import { ManualClip } from '@/components/import/ManualClip';
import { AutoEditsPanel } from '@/components/brandkit/KitPanels';
import { VideoBox, BrandKitButton, ClippingCard } from '@/components/import/SetupVideo';
import { CaptionStyles, CaptionSwitch, TextStyles, TextSwitch } from '@/components/import/SetupPanels';
import { ClipsPanel } from '@/components/clips/ClipsPanel';
import { appliedTemplateInfo } from '@/lib/applyTemplate';
import { autoClipCount, useClipFindPrefs } from '@/lib/clipFindPrefs';
import { ASSEMBLYAI_OFFER_LABEL, ASSEMBLYAI_OFFER_URL } from '@/lib/assemblyaiOffer';
import { cn } from '@/lib/cn';
import { Switch } from '@/components/ui/choice';
import { projectTitle } from '@/lib/shortName';
import { zoomOn } from '@/lib/camera';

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
  const t = useTranscription();
  if (!project?.video_file) return null;
  const hasSrt = !!project.srt_file;
  const name = projectTitle(project.name);

  return (
    <div className="advanced-import">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-[760px]">
          <p className="mb-1 text-xs font-medium text-text-dim">Setting up clips from</p>
          <h1 title={project.name} className="truncate font-display text-lg font-semibold leading-snug tracking-[-0.01em] text-text sm:text-xl">{name}</h1>
          <p className="mt-1 text-sm text-text-muted">
            {!hasSrt ? 'First, the transcript: the words of your video. Then you choose the clips and how they look.'
              : findMode === 'self' ? 'The transcript is ready. Pick the part you want and edit it.'
                : 'The transcript is ready. Choose the rest, then press Get clips.'}
          </p>
        </div>
        {onShowClips && (
          <button type="button" onClick={onShowClips}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-[#1a1408] hover:bg-accent-hover">
            See the {clips.length} {clips.length === 1 ? 'clip' : 'clips'}
          </button>
        )}
      </header>

      <BatchQueue />

      <div className={cn('grid gap-8', hasSrt ? 'lg:grid-cols-[minmax(0,780px)_300px] lg:gap-10 xl:grid-cols-[minmax(0,800px)_320px] xl:gap-12' : 'max-w-[800px]')}>
        <div className="min-w-0">
          <VideoBox language={t.language} onLanguage={t.setLanguage} disabled={t.running} showSrt={!hasSrt} transcriptOnly={!hasSrt} />

          {/* Step 1: the transcript. Everything else opens once it's ready. */}
          <Section id="setup-transcript" title="Transcript"
            hint={hasSrt ? undefined : 'Clips are found and captions written from it. Already have subtitles? Use Upload SRT above.'}>
            {hasSrt ? <TranscriptDone t={t} /> : <TranscriptSource t={t} />}
          </Section>

          {hasSrt && (
            <>
              <Section id="setup-clips" title="Clipping" action={<ClippingSwitch />}
                hint={findMode === 'self' ? 'Off: make one edit from the whole video or a part of it.' : 'The AI finds the best moments and makes them into clips.'}>
                {findMode === 'self' ? <ManualClip /> : <>
                  <ClippingCard />
                  {/* Finding the clips is part of clipping: right under the choices it uses. */}
                  <div id="setup-find" className="mt-6 scroll-mt-6">
                    <FindClips />
                  </div>
                </>}
              </Section>

              <div id="setup-style" className="mt-12 scroll-mt-6"><BrandKitButton /></div>

              <Section id="setup-captions" title="Captions" hint="The spoken words, timed to the voice. Your brand kit picked this look." action={<CaptionSwitch />}>
                <div className="setup-captions"><CaptionStyles /></div>
              </Section>

              <Section id="setup-text" title="Text on screen" hint="The hook at the start of each clip and any other text you add." action={<TextSwitch />}>
                <TextStyles />
              </Section>

              <Section id="setup-auto" title="Automatic edits" hint="Done for you on every clip. Each one can be turned off later in the editor.">
                <AutoEditsPanel wide />
              </Section>

            </>
          )}

          {/* Phones and tablets: the action stays at the bottom of the screen. */}
          {hasSrt && <div className="sticky bottom-0 z-10 -mx-4 mt-6 border-t border-white/[0.08] bg-surface px-4 pb-4 pt-3 lg:hidden">
            <GetClipsPanel />
          </div>}
        </div>

        {/* Right: what will happen and the one action. Stays in view. */}
        {hasSrt && <aside aria-label="Summary" className="hidden min-w-0 lg:sticky lg:top-6 lg:block lg:self-start">
          <div className="rounded-2xl border border-white/[0.08] bg-panel p-5">
            <h2 className="text-[15px] font-semibold text-text">Summary</h2>
            <Summary t={t} />
            <GetClipsPanel />
          </div>
          <p className="mt-4 hidden gap-2 px-1 text-xs leading-5 text-text-dim lg:flex">
            <HardDrive className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            Your files stay in this browser. Only AssemblyAI (if you pick it) and chatbots you paste into get any text or audio.
          </p>
        </aside>}
      </div>
    </div>
  );
}

function Section({ id, title, hint, action, children }: { id: string; title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-12 scroll-mt-6">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-[17px] font-semibold tracking-[-0.01em] text-text">{title}</h2>
          {hint && <p className="mt-1 max-w-[65ch] text-[13px] leading-5 text-text-muted">{hint}</p>}
        </div>
        {action && <div className="shrink-0 pt-0.5">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** One setting in a list: its name on the left, a control on the right, details under it. */
function Row({ title, hint, control, children }: { title: string; hint?: ReactNode; control?: ReactNode; children?: ReactNode }) {
  return (
    <div className="border-t border-white/[0.06] py-5 first:border-t-0 first:pt-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-text">{title}</h3>
          {hint && <p className="mt-0.5 max-w-[60ch] text-xs leading-5 text-text-dim">{hint}</p>}
        </div>
        {control}
      </div>
      {children && <div className="mt-3 space-y-4">{children}</div>}
    </div>
  );
}

const SIZE_NAME: Record<string, string> = { match_source: '9:16', vertical_9_16: '9:16', tiktok: '9:16', instagram_reels: '9:16', portrait_4_5: '4:5', square: '1:1', horizontal: '16:9' };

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
  const exp = styles.export;
  const dur = project?.video_file?.duration ?? 0;
  const range = project?.clip_range;
  const n = count === 'auto' ? autoClipCount(range ? range.end - range.start : dur) : count;
  const autoEdits = [exp.auto_hook, exp.narrative_clip, exp.face_tracking !== false, zoomOn(exp), exp.reaction_shots, exp.broll_autocrop !== false, exp.video_filter && exp.video_filter !== 'none', exp.broll, exp.fade_transitions,
    exp.clean_audio, exp.remove_silences || exp.remove_filler_phrases, exp.normalize_audio || exp.loudness === 'shorts', exp.sfx_auto || exp.sound_effects || exp.sfx_broll, exp.censor_captions, exp.keyword_highlight, exp.auto_emoji, exp.auto_translate].filter(Boolean).length;
  const rows: Array<[string, string, string]> = [
    ['Clips', findMode === 'self' ? 'You pick and edit them' : `${count === 'auto' ? 'About ' : ''}${n}, ${minLen} to ${maxLen} s each`, 'setup-clips'],
    ['From', range ? `${fmtTime(range.start)} to ${fmtTime(range.end)}` : `Whole video${dur ? `, ${fmtTime(dur)}` : ''}`, 'setup-clips'],
    ['Brand kit', kit ?? 'None', 'setup-style'],
    ['Size', SIZE_NAME[exp.format] ?? '9:16', 'setup-clips'],
    ['Captions', styles.subtitle?.enabled === false ? 'Off' : 'On', 'setup-captions'],
    ['Text on screen', styles.title?.enabled === false ? 'Off' : 'On', 'setup-text'],
    ['Auto edits', autoEdits ? `${autoEdits} on` : 'None', 'setup-auto'],
    // No word timeline means the transcript came from subtitles (the video's own or an uploaded SRT), not from transcribing.
    ['Transcript', project?.srt_file && !project.whisper_words
      ? (project.srt_file.filename?.startsWith('Video subtitles') ? 'The video’s subtitles' : 'Uploaded subtitles')
      : t.engine === 'assemblyai' ? 'AssemblyAI' : `${t.speechModel.name}, here`, 'setup-transcript'],
  ];
  return (
    <dl className="-mx-2 mb-5 mt-3">
      {rows.map(([k, v, id]) => (
        <div key={k}>
          <button type="button" onClick={() => jump(id)} className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-white/[0.04]">
            <dt className="shrink-0 text-[13px] text-text-muted">{k}</dt>
            <dd className="min-w-0 truncate text-right text-[13px] text-text" title={v}>{v}</dd>
          </button>
        </div>
      ))}
    </dl>
  );
}

/** Get clips (or Redo transcript) and its progress. */
function RunPanel({ t, compact, redo }: { t: Transcription; compact?: boolean; redo?: boolean }) {
  const label = redo ? (t.hasTranscript ? 'Redo transcript' : 'Make a word-perfect transcript') : 'Make the transcript';
  if (t.running) {
    return (
      <div aria-busy="true" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3 text-[13px] font-medium text-text">
          <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden /> Writing the transcript</span>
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
      <div className={cn('flex gap-2', redo ? 'flex-wrap' : 'flex-col')}>
        <button type="button" onClick={() => void t.run()} disabled={!t.canRun}
          className={cn('inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-[15px] font-semibold text-[#1a1408] hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40',
            compact || !redo ? 'w-full' : '')}>
          {redo ? <RotateCcw className="h-4 w-4" aria-hidden /> : <AudioLines className="h-4 w-4" aria-hidden />} {label}
        </button>
        {redo && t.hasTranscript && (
          <button type="button" onClick={() => void t.download()}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">
            <Download className="h-4 w-4" aria-hidden /> Download .srt
          </button>
        )}
      </div>
      {redo && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-dim">
          <span>Or use your own subtitles:</span>
          <FileUploadButton accept=".srt" fileType="srt" label="Upload SRT" variant="ghost" onUploaded={async () => { /* stored by the button */ }} />
        </div>
      )}
    </div>
  );
}

/** After the transcript: what it is, with download, and Redo opening the options. */
function TranscriptDone({ t }: { t: Transcription }) {
  const srt = useProjectStore((s) => s.currentProject?.srt_file);
  const [redo, setRedo] = useState(false);
  if (!srt) return null;
  const size = srt.size_bytes < 1024 * 1024 ? `${Math.max(1, Math.round(srt.size_bytes / 1024))} KB` : `${(srt.size_bytes / 1048576).toFixed(1)} MB`;
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.015] px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-semibold text-text"><Check className="h-4 w-4 text-success" aria-hidden /> Transcript ready</p>
        <p className="mt-0.5 truncate text-xs text-text-dim" title={srt.filename}>{srt.filename}, {size}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {t.hasTranscript && (
          <button type="button" onClick={() => void t.download()} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.12] hover:bg-white/[0.05]">
            <Download className="h-3.5 w-3.5" aria-hidden /> Download .srt
          </button>
        )}
        <button type="button" aria-expanded={redo} onClick={() => setRedo((v) => !v)} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-text-muted hover:bg-white/[0.05] hover:text-text">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Redo <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', redo && 'rotate-180')} aria-hidden />
        </button>
      </div>
      </div>
      {redo && (
        <div className="mt-3 border-t border-white/[0.06] pt-2">
          <p className="pt-2 text-xs leading-5 text-text-dim">Only needed if the words are wrong, or to try another speech model.</p>
          <TranscriptOptions t={t} />
          <div className="mt-2"><RunPanel t={t} redo /></div>
        </div>
      )}
    </div>
  );
}

/**
 * The one action: find the clips. Blocked until it can work: no transcript
 * yet, or (copy and paste) no chatbot reply pasted yet.
 */
function GetClipsPanel({ blocked }: { blocked?: string }) {
  const findMode = useUIStore((s) => s.findMode);
  const { mode, ready, busy, run } = useClipFinder();
  const self = findMode === 'self';
  const why = blocked ?? (self ? null : !ready ? (mode === 'paste'
    ? 'Copy the prompt into a chatbot and paste its reply under Clipping first.'
    : 'Getting the transcript ready…') : null);
  return (
    <div className="flex flex-col gap-2.5">
      <button type="button" disabled={!!why || busy} onClick={() => (self ? jump('setup-clips') : run())}
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-[15px] font-semibold text-[#1a1408] hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Scissors className="h-4 w-4" aria-hidden />}
        {busy ? 'Finding clips…' : self ? 'Make your clip' : 'Get clips'}
      </button>
      {why && (
        <p className="text-xs leading-5 text-text-dim">
          {why}{!blocked && mode === 'paste' && <> <button type="button" onClick={() => jump('setup-find')} className="text-text underline underline-offset-2">Go there</button></>}
        </p>
      )}
    </div>
  );
}

/** How the transcript is made: on this computer (model, language) or AssemblyAI. */
/** Transcribe, or (after a link import that brought subtitles) use the video's own subtitles, with what that gives up. */
function TranscriptSource({ t }: { t: Transcription }) {
  const project = useProjectStore((s) => s.currentProject);
  const updateCurrentProject = useProjectStore((s) => s.updateCurrentProject);
  const kept = project?.video_subs;
  const [useSubs, setUseSubs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const transcribe = <><TranscriptOptions t={t} /><div className="mt-5 max-w-[360px]"><RunPanel t={t} /></div></>;
  if (!kept || !project) return transcribe;
  const name = (() => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(kept.lang) ?? kept.lang; } catch { return kept.lang; } })();
  const apply = async () => {
    setBusy(true); setErr('');
    try {
      const { applyVideoSubtitles } = await import('@/services/transcribeProject');
      await updateCurrentProject(await applyVideoSubtitles(project.project_id, kept));
    } catch (e) { setErr((e as Error)?.message || 'The subtitles couldn’t be used.'); }
    setBusy(false);
  };
  return (
    <div>
      <div role="radiogroup" aria-label="Make the transcript from" className="mb-5 grid gap-2 sm:grid-cols-2">
        {([false, true] as const).map((v) => (
          <label key={String(v)} className={cn('flex cursor-pointer gap-2.5 rounded-lg p-3 ring-1 transition-colors', useSubs === v ? 'bg-white/[0.04] ring-accent/70' : 'ring-white/10 hover:ring-white/20')}>
            <input type="radio" name="transcript-source" checked={useSubs === v} disabled={t.running || busy} onChange={() => setUseSubs(v)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]" />
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-text">{v ? 'Use the video’s subtitles' : 'Transcribe the speech'}</span>
              <span className="mt-0.5 block text-xs leading-5 text-text-dim">
                {v ? `Instant, nothing to process. ${name}${kept.automatic ? ' (automatic)' : ''}, ${kept.lines} lines.` : 'Best for captions: exact word timing and punctuation. Takes a while on this computer.'}
              </span>
            </span>
          </label>
        ))}
      </div>
      {!useSubs ? transcribe : (
        <div>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] leading-6 text-text-muted">
            <li>Timing is per line, not per word, so word-by-word captions are less exact.</li>
            <li>Filler words like “um” are usually left out of subtitles, so they can’t be cut.</li>
            {kept.automatic
              ? <li>These are automatic captions: often no punctuation, and some wrong words.</li>
              : <li>Written subtitles can be shortened or differ a little from what is said.</li>}
            <li>Finding clips works the same, and you can still transcribe later with Redo.</li>
          </ul>
          <button type="button" onClick={() => void apply()} disabled={busy}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-[#1a1408] hover:bg-accent-hover disabled:opacity-60">
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Use these subtitles
          </button>
          {err && <p role="alert" className="mt-2 text-[13px] text-red-300">{err}</p>}
        </div>
      )}
    </div>
  );
}

function TranscriptOptions({ t }: { t: Transcription }) {
  return (
    <div>
      <Row title="Made by" hint={t.engine === 'local'
        ? 'Free and private: the words are worked out right here, with Whisper.'
        : <>Faster on slow computers. Your audio goes to AssemblyAI, billed to your account. <span className="font-medium text-success">{ASSEMBLYAI_OFFER_LABEL}</span> when you sign up.</>}
        control={(
        <Select ariaLabel="Transcript made by" size="sm" className="w-[260px] max-w-full" value={t.engine} disabled={t.running} onChange={(v) => t.setEngine(v)}
          options={[
            { value: 'local', text: 'This computer (free)', label: <span className="inline-flex items-center gap-2"><Cpu className="h-3.5 w-3.5" aria-hidden /> This computer (free)</span> },
            { value: 'assemblyai', text: 'AssemblyAI (your key)', label: <span className="inline-flex items-center gap-2"><Cloud className="h-3.5 w-3.5" aria-hidden /> AssemblyAI (your key)</span> },
          ]} />
      )} />

      {t.engine === 'local' ? (
        <Row title="Speech model" hint={t.needsModel
          ? `Downloads once (${t.speechModel.sizeMB} MB), then works offline.${t.speechModel.englishOnly ? ' English only.' : ''}`
          : `Downloaded and ready.${t.speechModel.englishOnly ? ' English only.' : ''}`}
          control={(
            <div className="flex flex-wrap gap-2">
              <Select ariaLabel="Speech model" size="sm" value={t.speechModel.id} onChange={(id) => setSelectedSpeechModel(id)} disabled={t.running} className="w-[260px] max-w-full"
                options={SPEECH_MODELS.map((m) => ({ value: m.id, label: `${m.name}, ${m.sizeMB} MB` }))} />
            </div>
          )} />
      ) : (
        <Row title="Your AssemblyAI key" hint={t.assemblyaiKey ? undefined : 'Needed before Get clips works with AssemblyAI.'}
          control={t.assemblyaiKey ? (
            <span className="flex items-center gap-1.5 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" aria-hidden /> Key saved</span>
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <a href={ASSEMBLYAI_OFFER_URL} target="_blank" rel="noopener noreferrer" title="A referral link; AssemblyAI’s terms apply." className="inline-flex items-center gap-1 text-text-muted underline decoration-white/20 underline-offset-[3px] hover:text-text">
                Sign up <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
              <button type="button" onClick={t.openSettings} className="inline-flex h-8 items-center rounded-lg px-3 font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">Add key</button>
            </div>
          )} />
      )}
    </div>
  );
}

/** Clipping on or off: on, the AI finds the clips; off, one edit made by hand. On by default. */
function ClippingSwitch() {
  const findMode = useUIStore((s) => s.findMode);
  const setFindMode = useUIStore((s) => s.setFindMode);
  return <Switch label="Clipping" on={findMode !== 'self'} onChange={(v) => setFindMode(v ? 'ai' : 'self')} />;
}

/** Finding clips once the transcript exists: AI, chatbot prompt or a JSON file. */
function FindClips() {
  const loadJsonClips = useClipStore((s) => s.loadJsonClips);
  const mode = useClipFinder((s) => s.mode);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <div className="advanced-clips-flow">
      <AiClipsGenerator externalRun />
      <div className="setup-other">
        <p className="clip-choices-label pb-1">Other ways</p>
        {/* Asking the video needs an AI key: copy and paste can't answer questions. */}
        {mode === 'auto' && <AskVideo />}
        <VisualNotesPanel />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
          <span className="min-w-0">
            <span className="block text-[13px] text-text">Already have a list of clips?</span>
            <span className="block text-xs text-text-dim">A JSON file with start and end times.</span>
          </span>
          <FileUploadButton accept=".json" fileType="json" label="Upload JSON" variant="ghost"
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
      </div>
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
  const [engine, setEngine] = useState<Engine>(assemblyaiKey ? 'assemblyai' : 'local');
  const [language, setLanguageState] = useState(() => { try { return localStorage.getItem('openclip_speech_language') || 'auto'; } catch { return 'auto'; } });
  // Remembered for the next video. Another language than English moves an English-only model to its all-languages version.
  const setLanguage = (v: string) => {
    setLanguageState(v);
    try { localStorage.setItem('openclip_speech_language', v); } catch { /* optional */ }
    const m = getSelectedSpeechModel();
    if (v !== 'auto' && v !== 'en' && m.englishOnly) {
      const multi = SPEECH_MODELS.find((x) => x.id === m.id.replace(/-en$/, ''));
      if (multi) setSelectedSpeechModel(multi.id);
    }
  };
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
      // The rest of the setup opens now; Get clips is pressed when the choices are made.
      if (!hadTranscript) window.setTimeout(() => jump('setup-style'), 150);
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
