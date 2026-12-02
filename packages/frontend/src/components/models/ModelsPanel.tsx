import { useEffect, useState } from 'react';
import { Check, Download, Loader2, Trash2 } from 'lucide-react';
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
  low: 'A lighter computer. The small English-only models run fastest here.',
  balanced: 'An everyday computer. Balanced models give good speed and sharp captions.',
  high: 'A strong computer. The accurate models and fast tracking run smoothly here.',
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
    <div className="models-panel space-y-8">
      {/* This computer: what was detected and what that means. */}
      <section aria-labelledby="hw-title" className="rounded-xl border border-white/[0.08]">
        <div className="px-5 pb-4 pt-4">
          <h2 id="hw-title" className="text-[15px] font-semibold text-text">This computer</h2>
          <p className="mt-1 text-[13px] leading-5 text-text-muted">{TIER_SUMMARY[hw.tier]}</p>
        </div>
        <dl className={cn('grid border-t border-white/[0.06] sm:divide-x sm:divide-white/[0.06]', hw.memoryGb == null ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>
          <div className="px-5 py-3.5">
            <dt className="text-xs text-text-dim">Processor</dt>
            <dd className="mt-1 text-sm font-semibold tabular-nums text-text">{hw.cores} cores</dd>
          </div>
          {hw.memoryGb != null && (
            <div className="border-t border-white/[0.06] px-5 py-3.5 sm:border-t-0">
              <dt className="text-xs text-text-dim">Memory</dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums text-text">{hw.memoryGb >= 8 ? `${hw.memoryGb} GB or more` : `${hw.memoryGb} GB`}</dd>
            </div>
          )}
          <div className="min-w-0 border-t border-white/[0.06] px-5 py-3.5 sm:border-t-0">
            <dt className="text-xs text-text-dim">Graphics</dt>
            <dd className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-text">
              <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', hw.hasWebGPU ? 'bg-success' : 'bg-white/30')} />
              {hw.hasWebGPU ? 'GPU speed-up on' : 'Processor only'}
            </dd>
            {hw.hasWebGPU && hw.gpuName && <dd className="mt-0.5 line-clamp-2 break-words text-xs text-text-dim" title={hw.gpuName}>{hw.gpuName}</dd>}
          </div>
        </dl>
      </section>

      {/* Profiles: pick one; the button downloads whatever it still needs. */}
      <section aria-labelledby="profiles-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="profiles-title" className="text-[15px] font-semibold text-text">Profiles</h2>
          {activeProfile === 'custom' && <span className="text-xs text-text-dim">You are using your own mix of models</span>}
        </div>
        <p className="mt-1 max-w-[65ch] text-[13px] text-text-muted">A profile picks every model at once. English-only profiles are smaller and faster for English videos.</p>
        {([['English videos', MODEL_PROFILES.filter((p) => /english/i.test(p.name))], ['Any language', MODEL_PROFILES.filter((p) => !/english/i.test(p.name))]] as const).map(([group, list]) => list.length > 0 && (
          <div key={group} className="mt-4">
            <h3 className="mb-1.5 text-xs text-text-dim">{group}</h3>
            <ul role="radiogroup" aria-label={`Profiles for ${group.toLowerCase()}`} className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08]">
              {list.map((p) => {
                const isCurrent = activeProfile === p.id;
                const isRec = recProfileId === p.id;
                const coreModels = p.coreIds.map(findCoreModel).filter((m): m is ModelInfo => !!m);
                const missing = coreModels.filter((m) => !downloadedIds.has(m.id));
                const missingMB = missing.reduce((sum, m) => sum + m.sizeMB, 0);
                const coreMB = coreModels.reduce((sum, m) => sum + m.sizeMB, 0);
                const busyThis = batchStatus?.profileId === p.id;
                const title = p.name.split(' · ')[0];
                const speech = findCoreModel(p.speechId);
                return (
                  <li key={p.id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3', isCurrent && 'bg-white/[0.04]')}>
                    <button type="button" role="radio" aria-checked={isCurrent} disabled={!!batchStatus} onClick={() => applyModelProfile(p.id)}
                      className="flex min-w-0 flex-1 basis-[260px] items-start gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent disabled:opacity-60">
                      <span aria-hidden className={cn('mt-[3px] flex h-4 w-4 shrink-0 items-center justify-center rounded-full border', isCurrent ? 'border-accent' : 'border-white/30')}>
                        {isCurrent && <span className="h-2 w-2 rounded-full bg-accent" />}
                      </span>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-baseline gap-x-2.5">
                          <span className="text-sm font-semibold text-text">{title}</span>
                          {isRec && <span className="text-xs font-medium text-success">Recommended for this computer</span>}
                        </span>
                        <span className="mt-0.5 block text-[13px] leading-5 text-text-muted">{p.tagline}</span>
                        <span className="mt-0.5 block text-xs text-text-dim">Speech: {speech?.name ?? p.speechId}</span>
                      </span>
                    </button>
                    <div className="ml-7 flex shrink-0 items-center gap-3 sm:ml-0">
                      <span className="text-xs tabular-nums text-text-dim">{coreMB} MB</span>
                      {busyThis && batchStatus ? (
                        <span className="flex w-40 flex-col gap-1">
                          <span className="flex items-center gap-1.5 text-xs text-accent"><Loader2 className="h-3 w-3 animate-spin" /> {batchStatus.pct}%</span>
                          <span className="h-1 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full bg-accent transition-[width]" style={{ width: `${batchStatus.pct}%` }} /></span>
                        </span>
                      ) : missing.length > 0 ? (
                        <button type="button" disabled={!!batchStatus} onClick={() => void installProfile(p)}
                          className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-50',
                            isCurrent ? 'bg-accent text-[#1a1408] hover:bg-accent-hover' : 'text-text ring-1 ring-white/[0.14] hover:bg-white/[0.06]')}>
                          <Download className="h-3.5 w-3.5" /> {isCurrent ? `Download ${missingMB} MB` : 'Use and download'}
                        </button>
                      ) : (
                        <span className="inline-flex h-8 items-center gap-1 text-xs text-text-muted"><Check className="h-3.5 w-3.5 text-success" /> Ready offline</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {batchStatus && <p role="status" className="mt-2 text-xs text-text-muted">{batchStatus.label}</p>}
        {batchError && <p role="alert" className="mt-2 text-xs text-error">{batchError}</p>}
      </section>

      {/* What is on this computer now. */}
      <section aria-labelledby="dl-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="dl-title" className="text-[15px] font-semibold text-text">Downloaded</h2>
          <span className="text-xs tabular-nums text-text-dim">
            {downloaded.length} {downloaded.length === 1 ? 'model' : 'models'}, {totalBytes ? formatMB(totalBytes) : '0 MB'}
          </span>
        </div>
        {downloaded.length === 0 ? (
          <p className="mt-1 text-[13px] text-text-muted">Nothing yet. Pick a profile above, or download single models below.</p>
        ) : (
          <ul className="mt-2 divide-y divide-white/[0.06] border-y border-white/[0.06]">
            {downloaded.map(({ model, bytes }) => {
              const isActive = model.id === speechId || model.id === objectId || model.id === visionId || model.id === FACE_MODEL.id;
              return (
                <li key={model.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-text">{model.name}</span>
                    {isActive && <span className="ml-2 text-xs text-accent">In use</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="text-xs tabular-nums text-text-dim">{formatMB(bytes)}</span>
                    <button type="button" disabled={deletingId === model.id} onClick={() => void quickDelete(model)} aria-label={`Remove ${model.name}`}
                      className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-text-muted hover:bg-error/10 hover:text-error disabled:opacity-40">
                      {deletingId === model.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />} Remove
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <h2 className="!mt-10 text-[15px] font-semibold text-text">Single models</h2>
      {/* Customize individual models: Speech */}
      <section aria-label="Speech to text models" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-text">Speech to text</h3>
            <p className="mt-0.5 max-w-[65ch] text-[13px] text-text-muted">Small models are faster, large ones more accurate. English-only models are smaller and sharper for English videos.</p>
          </div>
          <div role="tablist" aria-label="Filter speech models" className="flex gap-0.5 rounded-lg bg-input p-0.5 ring-1 ring-white/[0.08]">
            {([['all', 'All'], ['en', 'English only'], ['multi', '99 languages']] as const).map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={speechFilter === v}
                onClick={() => setSpeechFilter(v)}
                className={cn('rounded-md px-3 py-1.5 text-xs font-medium', speechFilter === v ? 'bg-white/[0.1] text-text' : 'text-text-muted hover:text-text')}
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
        <h3 className="text-sm font-semibold text-text">Faces, subjects and sounds</h3>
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
        <div><h3 className="text-sm font-semibold text-text">Seeing what is on screen</h3><p className="mt-0.5 text-[13px] text-text-muted">Optional and heavy. Useful for gaming, vlogs and demos with little talking.</p></div>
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
          <h3 className="text-sm font-semibold text-text">Translations and voices</h3>
          <ul className="models-list">
            {pairs.map((pair) => <ModelRow key={pair} model={translationModel(pair, pairLabel(pair))} />)}
            {VOICES.filter((v) => voices.includes(v.id)).map((v) => <ModelRow key={v.id} model={voiceModel(v.id, v.name, v.sizeMB)} />)}
          </ul>
        </section>
      )}
      {voices.length === 0 && (
        <p className="models-note">Voices (about 60 MB each) download when you add a voice-over in the editor or dub a clip while exporting.</p>
      )}
      {pairs.length === 0 && (
        <p className="models-note">Translation models download one language at a time, the first time you translate captions.</p>
      )}

      <div className="models-note">
        <p>Your browser also keeps two engines in its normal cache: the AI runtime (11 to 26 MB, the first time a model runs) and the video engine (about 31 MB, the first time you import or export). OpenClip can’t delete these itself; clearing this site’s data in your browser settings removes them.</p>
      </div>
    </div>
  );
}
