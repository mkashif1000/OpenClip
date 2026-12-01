import { useEffect, useState } from 'react';
import { Check, Cpu, Download, HardDrive, Loader2, Trash2 } from 'lucide-react';
import {
  FACE_MODEL,
  MODEL_PROFILES,
  OBJECT_MODELS,
  SOUND_MODEL,
  SPEECH_MODELS,
  VISION_MODELS,
  applyModelProfile,
  deleteModel,
  detectHardware,
  detectHardwareSync,
  downloadModel,
  findCoreModel,
  getActiveProfileId,
  getSelectedObjectModel,
  getSelectedSpeechModel,
  getSelectedVisionModel,
  isDownloaded,
  isModelHeavyForHardware,
  isModelRecommended,
  listDownloadedModels,
  onModelsChanged,
  recommendedProfileId,
  setSelectedObjectModel,
  setSelectedSpeechModel,
  setSelectedVisionModel,
  storedTranslationPairs,
  translationModel,
  voiceModel,
  type HardwareInfo,
  type ModelInfo,
  type ModelProfile,
} from '@/services/modelManager';
import { VOICES, storedVoices } from '@/services/ttsService';
import { pairLabel } from '@/services/translationService';
import { ModelRow } from './ModelControls';
import { cn } from '@/lib/cn';

const TIER_SUMMARY: Record<HardwareInfo['tier'], string> = {
  low: 'Lighter hardware detected — smaller English-only models will run much faster here.',
  balanced: 'Everyday hardware detected — Balanced English gives great speed and sharp captions.',
  high: 'Strong hardware detected — Accurate models and rapid tracking run smoothly here.',
};

function formatMB(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 100 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

/**
 * Local Models Manager (Sidebar → Models and Settings → AI models):
 *  - Detects your computer's hardware (CPU cores, RAM, WebGPU)
 *  - Recommends model profiles (Fast / Balanced / Accurate, English-only & All languages)
 *  - Lists every downloaded model with total size and one-click Delete
 *  - Lets you pick individual speed/accuracy models per category
 */
export function ModelsPanel() {
  const [hw, setHw] = useState<HardwareInfo>(detectHardwareSync);
  const [speechId, setSpeechId] = useState(() => getSelectedSpeechModel().id);
  const [objectId, setObjectId] = useState(() => getSelectedObjectModel().id);
  const [visionId, setVisionId] = useState(() => getSelectedVisionModel().id);
  const [activeProfile, setActiveProfile] = useState<string>(getActiveProfileId);
  const [speechFilter, setSpeechFilter] = useState<'all' | 'en' | 'multi'>('all');

  const [downloaded, setDownloaded] = useState<Array<{ model: ModelInfo; bytes: number }>>([]);
  const [pairs, setPairs] = useState<string[]>([]);
  const [voices, setVoices] = useState<string[]>([]);
  const [batchStatus, setBatchStatus] = useState<{ profileId: string; label: string; pct: number } | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void detectHardware().then((info) => { if (alive) setHw(info); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const refresh = () => {
      setSpeechId(getSelectedSpeechModel().id);
      setObjectId(getSelectedObjectModel().id);
      setVisionId(getSelectedVisionModel().id);
      setActiveProfile(getActiveProfileId());
      void listDownloadedModels().then(setDownloaded).catch(() => setDownloaded([]));
      void storedTranslationPairs().then(setPairs).catch(() => setPairs([]));
      void storedVoices().then(setVoices).catch(() => setVoices([]));
    };
    refresh();
    return onModelsChanged(refresh);
  }, []);

  const recProfileId = recommendedProfileId(hw);
  const downloadedIds = new Set(downloaded.map((d) => d.model.id));
  const totalBytes = downloaded.reduce((sum, d) => sum + d.bytes, 0);

  const installProfile = async (profile: ModelProfile) => {
    applyModelProfile(profile.id);
    setBatchError(null);
    const missing = profile.coreIds
      .map((id) => findCoreModel(id))
      .filter((m): m is ModelInfo => !!m && !downloadedIds.has(m.id));
    if (!missing.length) return;
    try {
      for (let i = 0; i < missing.length; i++) {
        const m = missing[i];
        if (await isDownloaded(m)) continue;
        setBatchStatus({ profileId: profile.id, label: `Downloading ${m.name} (${i + 1}/${missing.length})`, pct: 0 });
        await downloadModel(m, (pct) => {
          setBatchStatus({ profileId: profile.id, label: `Downloading ${m.name} (${i + 1}/${missing.length})`, pct });
        });
      }
    } catch (err) {
      console.error('Profile download failed:', err);
      setBatchError('Download didn’t finish. Check your connection and try again.');
    } finally {
      setBatchStatus(null);
    }
  };

  const quickDelete = async (m: ModelInfo) => {
    setDeletingId(m.id);
    try { await deleteModel(m); }
    finally { setDeletingId(null); }
  };

  const visibleSpeech = SPEECH_MODELS.filter((m) =>
    speechFilter === 'all' ? true : speechFilter === 'en' ? !!m.englishOnly : !m.englishOnly,
  );

  return (
    <div className="models-panel space-y-6">
      {/* Hardware summary banner */}
      <section aria-label="Your hardware" className="rounded-2xl bg-panel p-4 ring-1 ring-white/[0.08]">
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent ring-1 ring-accent/25">
            <Cpu className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-text">Your computer</h2>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-text">
                {hw.cores} CPU cores
              </span>
              {hw.memoryGb != null && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-text">
                  {hw.memoryGb >= 8 ? `${hw.memoryGb}+ GB RAM` : `${hw.memoryGb} GB RAM`}
                </span>
              )}
              <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', hw.hasWebGPU ? 'bg-success/15 text-success' : 'bg-white/10 text-text-muted')}>
                {hw.hasWebGPU ? (hw.gpuName ? `WebGPU · ${hw.gpuName}` : 'WebGPU available') : 'CPU mode (WASM)'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-text-muted">{TIER_SUMMARY[hw.tier]}</p>
          </div>
        </div>
      </section>

      {/* Model Profiles */}
      <section aria-label="Model profiles" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-text">Model profiles</h2>
            <p className="text-xs text-text-muted">Pick a ready-made combination of models. English-only profiles are smaller and faster.</p>
          </div>
          {activeProfile === 'custom' && (
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-text-muted">Custom mix active</span>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {MODEL_PROFILES.map((p) => {
            const isCurrent = activeProfile === p.id;
            const isRec = recProfileId === p.id;
            const speech = findCoreModel(p.speechId);
            const obj = findCoreModel(p.objectId);
            const coreModels = p.coreIds.map(findCoreModel).filter((m): m is ModelInfo => !!m);
            const missingCount = coreModels.filter((m) => !downloadedIds.has(m.id)).length;
            const coreMB = coreModels.reduce((sum, m) => sum + m.sizeMB, 0);
            const busyThis = batchStatus?.profileId === p.id;

            return (
              <div
                key={p.id}
                className={cn(
                  'flex flex-col gap-2.5 rounded-xl bg-panel p-3.5 ring-1 transition-colors',
                  isCurrent ? 'ring-2 ring-accent bg-accent/[0.04]' : 'ring-white/[0.08] hover:ring-white/15',
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-text">{p.name}</h3>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {isRec && (
                        <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success ring-1 ring-success/30">
                          Recommended for this computer
                        </span>
                      )}
                      {isCurrent && (
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent ring-1 ring-accent/30">
                          Active profile
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-text-dim">~{coreMB} MB</span>
                </div>
                <p className="text-xs leading-5 text-text-muted">{p.tagline}</p>
                <p className="text-[11px] text-text-dim">
                  Includes: {speech?.name ?? p.speechId} · Face detection · {obj?.name.replace(/^Subject tracking · /, '') ?? p.objectId}
                </p>
                {busyThis && batchStatus && (
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-[11px] text-accent">
                      <Loader2 className="h-3 w-3 animate-spin" /> {batchStatus.label} ({batchStatus.pct}%)
                    </p>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${batchStatus.pct}%` }} />
                    </div>
                  </div>
                )}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {!isCurrent ? (
                    <button
                      type="button"
                      disabled={!!batchStatus}
                      onClick={() => applyModelProfile(p.id)}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-semibold text-text hover:bg-white/15 disabled:opacity-50"
                    >
                      Use profile
                    </button>
                  ) : (
                    <span className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-success">
                      <Check className="h-3.5 w-3.5" /> Selected
                    </span>
                  )}
                  {missingCount > 0 ? (
                    <button
                      type="button"
                      disabled={!!batchStatus}
                      onClick={() => void installProfile(p)}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-[#1a1408] hover:bg-accent-hover disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {isCurrent ? `Download ${missingCount} missing` : `Use & download (${coreMB} MB)`}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-text-dim">
                      <Check className="h-3 w-3 text-success" /> Ready offline
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {batchError && <p role="alert" className="text-xs text-error">{batchError}</p>}
      </section>

      {/* Downloaded models summary */}
      <section aria-label="Downloaded models" className="rounded-2xl bg-panel p-4 ring-1 ring-white/[0.08]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-text-muted" />
            <h2 className="text-sm font-semibold text-text">Downloaded on this computer</h2>
          </div>
          <span className="font-mono text-xs text-text-muted">
            {downloaded.length} {downloaded.length === 1 ? 'model' : 'models'} · {totalBytes ? formatMB(totalBytes) : '0 MB'}
          </span>
        </div>
        {downloaded.length === 0 ? (
          <p className="mt-2 text-xs text-text-dim">
            No models downloaded yet. Pick a profile above or download individual models below.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-white/[0.06]">
            {downloaded.map(({ model, bytes }) => {
              const isActive = model.id === speechId || model.id === objectId || model.id === visionId || model.id === FACE_MODEL.id;
              return (
                <li key={model.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-text">{model.name}</span>
                    {isActive && <span className="ml-2 rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] font-semibold text-accent">Active</span>}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="font-mono text-text-dim">{formatMB(bytes)}</span>
                    <button
                      type="button"
                      disabled={deletingId === model.id}
                      onClick={() => void quickDelete(model)}
                      aria-label={`Remove ${model.name}`}
                      className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-text-muted ring-1 ring-white/10 hover:text-error disabled:opacity-40"
                    >
                      {deletingId === model.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Customize individual models: Speech */}
      <section aria-label="Speech to text models" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-text">Speech to text (Whisper)</h3>
            <p className="text-xs text-text-dim">Smaller models run much faster; larger models are more accurate. English-only models are smaller and sharper for English clips.</p>
          </div>
          <div role="tablist" aria-label="Filter speech models" className="flex gap-1 rounded-full bg-panel p-0.5 ring-1 ring-white/10">
            {([['all', 'All'], ['en', 'English only'], ['multi', '99 languages']] as const).map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={speechFilter === v}
                onClick={() => setSpeechFilter(v)}
                className={cn('rounded-full px-3 py-1 text-xs font-medium', speechFilter === v ? 'bg-accent text-[#1a1408]' : 'text-text-muted hover:text-text')}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <ul className="models-list">
          {visibleSpeech.map((m) => (
            <ModelRow
              key={m.id}
              model={m}
              active={speechId === m.id}
              onSelect={() => setSelectedSpeechModel(m.id)}
              recommended={isModelRecommended(m, hw)}
              heavyHint={isModelHeavyForHardware(m, hw)}
            />
          ))}
        </ul>
      </section>

      {/* Tracking & Sound */}
      <section aria-label="Tracking and sound models" className="space-y-2">
        <h3 className="text-sm font-semibold text-text">Face, subject &amp; sound tracking</h3>
        <ul className="models-list">
          <ModelRow model={FACE_MODEL} active recommended />
          {OBJECT_MODELS.map((m) => (
            <ModelRow
              key={m.id}
              model={m}
              active={objectId === m.id}
              onSelect={() => setSelectedObjectModel(m.id)}
              recommended={isModelRecommended(m, hw)}
              heavyHint={isModelHeavyForHardware(m, hw)}
            />
          ))}
          <ModelRow model={SOUND_MODEL} />
        </ul>
      </section>

      {/* Visual Understanding */}
      <section aria-label="Visual understanding models" className="space-y-2">
        <h3 className="text-sm font-semibold text-text">Visual understanding (heavy, optional)</h3>
        <ul className="models-list">
          {VISION_MODELS.map((m) => (
            <ModelRow
              key={m.id}
              model={m}
              active={visionId === m.id}
              onSelect={() => setSelectedVisionModel(m.id)}
              recommended={isModelRecommended(m, hw)}
              heavyHint={isModelHeavyForHardware(m, hw)}
            />
          ))}
        </ul>
      </section>

      {/* Translations & Voices */}
      {(pairs.length > 0 || voices.length > 0) && (
        <section aria-label="Translations and voices" className="space-y-2">
          <h3 className="text-sm font-semibold text-text">Downloaded translations &amp; voices</h3>
          <ul className="models-list">
            {pairs.map((pair) => <ModelRow key={pair} model={translationModel(pair, pairLabel(pair))} />)}
            {VOICES.filter((v) => voices.includes(v.id)).map((v) => <ModelRow key={v.id} model={voiceModel(v.id, v.name, v.sizeMB)} />)}
          </ul>
        </section>
      )}
      {voices.length === 0 && (
        <p className="models-note">Voices (about 60 MB each) can be added from Edit → Sounds → Voice-over, or for dubbing in Export → Caption language.</p>
      )}
      {pairs.length === 0 && (
        <p className="models-note">Translation models are added one language at a time from Brand kit → Translate captions or Export → Caption language.</p>
      )}

      <div className="models-note">
        <p><strong>Also cached by your browser as normal web files:</strong></p>
        <ul>
          <li>AI runtime (11–26 MB), the first time a speech or translation model runs.</li>
          <li>Video engine, ffmpeg (about 31 MB), the first time you import or export a video.</li>
        </ul>
        <p>Your browser keeps these in its regular HTTP cache, which a web page cannot delete. Clearing this site’s data in browser settings removes them.</p>
      </div>
    </div>
  );
}
