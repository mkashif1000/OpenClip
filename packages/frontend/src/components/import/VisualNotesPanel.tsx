import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { getSelectedVisionModel, onModelsChanged } from '@/services/modelManager';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import { getPerformanceProfile } from '@/services/performanceProfile';
import { useSettingsStore } from '@/stores/settingsStore';
import { Select } from '@/components/ui/Select';

const SEC_PER_FRAME = 20; // measured on a typical laptop; the live run refines it

/**
 * Heavy, optional: describe what's on screen every N seconds so the AI
 * prompt can find visual moments, not only spoken ones.
 */
export function VisualNotesPanel() {
  const project = useProjectStore((s) => s.currentProject);
  const updateCurrentProject = useProjectStore((s) => s.updateCurrentProject);
  const [visionModel, setVisionModel] = useState(getSelectedVisionModel);
  useEffect(() => onModelsChanged(() => setVisionModel(getSelectedVisionModel())), []);
  const { ready } = useModelStatus(visionModel);
  const [every, setEvery] = useState(30);
  const [progress, setProgress] = useState<{ done: number; total: number; secPerFrame: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hasKey = !!useSettingsStore((s) => s.openrouterKey);
  const off = project?.visual_notes_off !== false && !(project?.visual_notes?.length && project.visual_notes_off === undefined);
  const [mode, setMode] = useState<'online' | 'local'>(hasKey ? 'online' : 'local');
  const online = hasKey && mode === 'online';
  const setOff = (v: boolean) => void updateCurrentProject({ visual_notes_off: v });
  const [usedModel, setUsedModel] = useState<string | null>(null);
  const duration = project?.video_file?.duration ?? 0;
  const frames = Math.max(1, Math.ceil(duration / every));
  const lowEnd = getPerformanceProfile().tier === 'low';
  const notes = project?.visual_notes ?? [];
  const estimateMin = Math.ceil((frames * (progress?.secPerFrame ?? SEC_PER_FRAME)) / 60);

  const run = async () => {
    if (!project?.video_file?.path) return;
    setError(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const start = performance.now();
    setProgress({ done: 0, total: frames, secPerFrame: SEC_PER_FRAME });
    try {
      const vs = await import('@/services/visionService');
      const onProgress = (done: number, total: number) => setProgress({ done, total, secPerFrame: (performance.now() - start) / 1000 / Math.max(done, 1) });
      if (online) {
        const { notes: result, model } = await vs.describeVideoOnline({ videoOpfsId: project.video_file.path, durationSec: duration, everySec: every, signal: ctrl.signal, onProgress });
        if (!result.length) throw new Error('The model didn’t describe the frames. Try again or use the local model.');
        setUsedModel(model.replace(/:free$/, ''));
        await updateCurrentProject({ visual_notes: result });
      } else {
        const result = await vs.describeVideo({ videoOpfsId: project.video_file.path, durationSec: duration, everySec: every, signal: ctrl.signal, onProgress });
        await updateCurrentProject({ visual_notes: result });
        await vs.releaseVision();
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setError((err as Error)?.message || 'Visual understanding failed.');
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  return (
    <details className="advanced-json-import">
      <summary>Also look at the picture <span className="font-normal text-text-dim">(optional) · {off ? 'Off' : notes.length ? `On, ${notes.length} notes` : 'On'}</span></summary>
      <div className="mt-3 space-y-3 text-[13px]">
        <div role="radiogroup" aria-label="Look at the picture" className="flex rounded-lg bg-black/25 p-0.5 ring-1 ring-white/[0.07]">
          {([['off', 'Off'], ...(hasKey ? [['online', 'Free AI model (fast)']] : []), ['local', 'On this computer (private)']] as Array<[string, string]>).map(([m, label]) => {
            const checked = m === 'off' ? off : !off && (m === 'online' ? online : !online);
            return (
              <button key={m} type="button" role="radio" aria-checked={checked} disabled={!!progress}
                onClick={() => { if (m === 'off') setOff(true); else { setOff(false); setMode(m as 'online' | 'local'); } }}
                className={'flex-1 rounded-md px-2 py-1.5 text-xs font-medium ' + (checked ? 'bg-white text-black' : 'text-text-muted hover:text-text')}>
                {label}
              </button>
            );
          })}
        </div>
        {off ? (
          <p className="text-text-dim">Off: clips are found from what’s said only.{notes.length ? ` Your ${notes.length} saved notes are kept and come back when you turn this on.` : ''}</p>
        ) : <>
        <p className="text-text-muted">
          For gaming, vlogs, sports or demos, where what you see matters as much as what’s said. A local model describes
          one frame every few seconds and adds those notes to the prompt.
        </p>
        {online ? (
          <p className="rounded-lg bg-white/[0.04] p-2.5 text-text-muted">
            Sends small frames ({frames} of them) to a free image-capable model on OpenRouter, many per request. Usually a minute or two. Frames leave this computer.
            {usedModel && <span className="mt-1 block text-text-dim">Last run used {usedModel}.</span>}
          </p>
        ) : (
        <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning/10 p-2.5 text-text">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
          <span>
            Heavy: a {visionModel.sizeMB} MB download ({visionModel.name}) and about {SEC_PER_FRAME} seconds per frame on a typical laptop.
            For this video that’s {frames} frames, roughly {estimateMin} {estimateMin === 1 ? 'minute' : 'minutes'}
            {lowEnd ? '. This computer looks low-powered, so expect it to take longer and keep the tab open' : ''}.
          </span>
        </p>
        )}
        {!online && ready === false && <ModelPrompt model={visionModel} compact />}
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-text-muted">One frame every
            <span className="ml-2 inline-block w-32 align-middle"><Select ariaLabel="One frame every" size="sm" value={String(every)} disabled={!!progress} className="w-full"
              onChange={(v) => setEvery(Number(v))} options={[15, 30, 60, 120].map((s) => ({ value: String(s), label: `${s} seconds` }))} /></span>
          </label>
          {progress ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="advanced-import-button advanced-import-button--secondary">Stop</button>
          ) : (
            <button type="button" onClick={() => void run()} disabled={(!online && ready !== true) || !duration} className="advanced-import-button advanced-import-button--secondary">
              {notes.length ? 'Describe again' : 'Describe the video'}
            </button>
          )}
          {notes.length > 0 && !progress && (
            <button type="button" onClick={() => void updateCurrentProject({ visual_notes: undefined })} className="text-text-dim underline underline-offset-2">Remove notes</button>
          )}
        </div>
        {progress && (
          <p className="flex items-center gap-2 tabular text-text-muted" aria-live="polite">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Frame {progress.done} of {progress.total}
            {progress.done > 0 && ` · about ${Math.ceil(((progress.total - progress.done) * progress.secPerFrame) / 60)} min left`}
          </p>
        )}
        {error && <p role="alert" className="text-error">{error}</p>}
        </>}
      </div>
    </details>
  );
}
