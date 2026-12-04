import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { getSelectedVisionModel, onModelsChanged } from '@/services/modelManager';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import { getPerformanceProfile } from '@/services/performanceProfile';
import { useSettingsStore } from '@/stores/settingsStore';
import { Pills, Switch } from '@/components/ui/choice';
import { useClipFindPrefs } from '@/lib/clipFindPrefs';
import { findType } from '@/lib/contentTypes';
import { cn } from '@/lib/cn';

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
  // How often a picture is taken: Auto fits the video (about 40 pictures, 5 s to 1 min apart).
  const [often, setOften] = useState<'auto' | '10' | '30' | '60'>('auto');
  const autoEvery = (d: number) => Math.min(60, Math.max(5, Math.ceil(d / 40 / 5) * 5));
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
  const every = often === 'auto' ? autoEvery(duration) : Number(often);
  const frames = Math.max(1, Math.ceil(duration / every));
  const typeId = useClipFindPrefs((s) => s.genre);
  const type = findType(typeId);
  const [showAll, setShowAll] = useState(false);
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

  const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const minutes = online ? Math.max(1, Math.ceil(frames / 40)) : estimateMin;
  const recommended = !!type?.visual;
  const choose = (m: 'online' | 'local') => {
    if (m === 'online' && !hasKey) { useSettingsStore.getState().openSettings('ai'); return; }
    setMode(m);
  };
  const where: Array<{ id: 'online' | 'local'; title: string; desc: string }> = [
    { id: 'online', title: 'Free AI model', desc: hasKey ? 'Fast. The pictures are sent to a free model on OpenRouter.' : 'Fast. Needs a free OpenRouter key: add it in Settings.' },
    { id: 'local', title: 'This computer', desc: `Private. A ${visionModel.sizeMB} MB download once, then slower.` },
  ];

  return (
    <div className="visual-notes py-3">
      <div className="flex items-center justify-between gap-4">
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-text">Also look at the picture</span>
          <span className={cn('block text-xs', recommended && off ? 'text-accent' : 'text-text-dim')}>
            {notes.length && !off ? `The AI also reads ${notes.length} notes about what’s on screen.`
              : recommended ? `Recommended for ${type!.label}: the AI sees what happens, not only what’s said.`
                : 'For videos where what you see matters: gaming, sports, vlogs, demos.'}
          </span>
        </span>
        <Switch label="Also look at the picture" on={!off} onChange={(v) => setOff(!v)} />
      </div>
      {!off && <div className="mt-4 grid gap-4 text-[13px]">
        <div role="radiogroup" aria-label="Where the pictures are looked at" className="grid gap-2 sm:grid-cols-2">
          {where.map((o) => {
            const checked = o.id === 'online' ? online : !online;
            return (
              <button key={o.id} type="button" role="radio" aria-checked={checked} disabled={!!progress} onClick={() => choose(o.id)}
                className={cn('rounded-xl px-3.5 py-3 text-left ring-1 transition-colors', checked ? 'bg-accent/[0.07] ring-accent/70' : 'ring-white/10 hover:ring-white/25')}>
                <span className="block text-[13px] font-medium text-text">{o.title}</span>
                <span className="mt-0.5 block text-xs leading-5 text-text-muted">{o.desc}</span>
              </button>
            );
          })}
        </div>
        {!online && ready === false && <ModelPrompt model={visionModel} compact />}
        <div className="grid gap-2">
          <span className="text-xs font-medium text-text-muted">How often</span>
          <Pills label="How often a picture is taken" value={often} onChange={(v) => setOften(v)}
            options={[{ value: 'auto', label: 'Auto' }, { value: '10', label: 'Every 10 s' }, { value: '30', label: 'Every 30 s' }, { value: '60', label: 'Every minute' }]} />
          <p className="text-xs leading-5 text-text-dim">
            {frames} {frames === 1 ? 'picture' : 'pictures'}{often === 'auto' ? `, one every ${every} s` : ''}, about {minutes} {minutes === 1 ? 'minute' : 'minutes'}.
            {online ? ' The pictures leave this computer.' : lowEnd ? ' This computer looks low-powered: keep the tab open, it will take longer.' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {progress ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="advanced-import-button advanced-import-button--secondary">Stop</button>
          ) : (
            <button type="button" onClick={() => void run()} disabled={(!online && ready !== true) || !duration} className="advanced-import-button advanced-import-button--secondary">
              {notes.length ? 'Look again' : 'Look at the video'}
            </button>
          )}
          {notes.length > 0 && !progress && (
            <button type="button" onClick={() => void updateCurrentProject({ visual_notes: undefined })} className="text-xs text-text-dim underline underline-offset-2 hover:text-text">Remove the notes</button>
          )}
          {usedModel && !progress && <span className="text-xs text-text-dim">Last run: {usedModel}</span>}
        </div>
        {progress && (
          <p className="flex items-center gap-2 tabular text-text-muted" aria-live="polite">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Picture {progress.done} of {progress.total}
            {progress.done > 0 && ` · about ${Math.ceil(((progress.total - progress.done) * progress.secPerFrame) / 60)} min left`}
          </p>
        )}
        {error && <p role="alert" className="flex items-start gap-1.5 text-error"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{error}</p>}
        {notes.length > 0 && !progress && (
          <div className="grid gap-1.5">
            <span className="text-xs font-medium text-text-muted">What the AI will read</span>
            <ul className="grid gap-1 text-xs leading-5 text-text-muted">
              {(showAll ? notes : notes.slice(0, 3)).map((n) => (
                <li key={n.t} className="flex gap-2"><span className="w-10 shrink-0 tabular-nums text-text-dim">{fmt(n.t)}</span><span className="min-w-0">{n.text}</span></li>
              ))}
            </ul>
            {notes.length > 3 && <button type="button" onClick={() => setShowAll((v) => !v)} className="justify-self-start text-xs text-text underline underline-offset-2">{showAll ? 'Show fewer' : `Show all ${notes.length}`}</button>}
          </div>
        )}
      </div>}
    </div>
  );
}
