import { useEffect, useState } from 'react';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import { getSelectedSpeechModel, onModelsChanged } from '@/services/modelManager';
import { CheckCircle2, AlertTriangle, Loader2, Pause, Play, X, Clock } from 'lucide-react';
import { useBatchStore } from '@/services/batchImport';
import { useProjectStore } from '@/stores/projectStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';

/** The multi-video queue: what's waiting, what's running, and one click to open each. */
export function BatchQueue() {
  const { items, running, engine, language, autoFind, set, start, stop, clearFinished, remove, retry } = useBatchStore();
  const currentId = useProjectStore((s) => s.currentProjectId);
  const selectProject = useProjectStore((s) => s.selectProject);
  const hasAI = useSettingsStore((s) => !!s.openrouterKey);
  const hasAssembly = useSettingsStore((s) => !!s.assemblyaiKey);
  const [speechModel, setSpeechModel] = useState(getSelectedSpeechModel);
  useEffect(() => onModelsChanged(() => setSpeechModel(getSelectedSpeechModel())), []);
  const { ready: speechReady } = useModelStatus(speechModel);
  if (!items.length) return null;
  const needsModel = engine === 'local' && speechReady === false;
  const waiting = items.filter((i) => i.status === 'waiting').length;
  const finished = items.filter((i) => i.status === 'done' || i.status === 'error').length;

  return (
    <section aria-label="Video queue" className="mb-4 rounded-2xl border border-white/10 bg-white/[.03] p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-text">Your videos <span className="font-normal text-text-dim">{items.length}</span></h2>
          <p className="text-xs text-text-dim">
            {running ? 'Working through them one at a time. You can keep editing meanwhile.'
              : waiting ? `${waiting} waiting. They’re done one at a time so your computer stays usable.` : 'All done.'}
          </p>
        </div>
        {!running && waiting > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <Select ariaLabel="Transcribe with" value={engine} onChange={(v) => set({ engine: v as 'local' | 'assemblyai' })} className="min-w-[150px]"
              options={[{ value: 'local', label: 'On this computer' }, { value: 'assemblyai', label: hasAssembly ? 'AssemblyAI' : 'AssemblyAI (needs key)', disabled: !hasAssembly }]} />
            {engine === 'local' && (
              <Select ariaLabel="Language" value={language} onChange={(v) => set({ language: v })} className="min-w-[120px]"
                options={[['auto', 'Auto language'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['hi', 'Hindi'], ['ar', 'Arabic'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese']].map(([value, label]) => ({ value, label }))} />
            )}
            <label className={cn('flex items-center gap-1.5', !hasAI && 'opacity-50')} title={hasAI ? '' : 'Needs a free OpenRouter key (Settings → AI chat)'}>
              <input type="checkbox" checked={autoFind && hasAI} disabled={!hasAI} onChange={(e) => set({ autoFind: e.target.checked })} className="accent-[var(--color-accent)]" />
              Find clips with AI too
            </label>
          </div>
        )}
        {running
          ? <button type="button" onClick={stop} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5"><Pause className="h-3.5 w-3.5" /> Pause</button>
          : waiting > 0 && <button type="button" onClick={start} disabled={needsModel || (engine === 'local' && speechReady === null)} className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-black disabled:opacity-40"><Play className="h-3.5 w-3.5" /> {items.some((i) => i.detail === 'Will resume' || i.detail === 'Paused') ? 'Resume' : 'Start'}</button>}
        {!running && finished > 0 && <button type="button" onClick={clearFinished} className="text-xs text-text-muted underline underline-offset-2 hover:text-text">Clear finished</button>}
      </div>
      {needsModel && waiting > 0 && <div className="mt-3"><ModelPrompt model={speechModel} /></div>}
      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {items.map((it) => (
          <li key={it.projectId} className={cn('flex items-center gap-2.5 rounded-lg px-3 py-2 ring-1', it.projectId === currentId ? 'bg-white/[.06] ring-white/20' : 'ring-white/[.07]')}>
            <span className="shrink-0" aria-hidden="true">
              {it.status === 'done' ? <CheckCircle2 className="h-4 w-4 text-success" />
                : it.status === 'error' ? <AlertTriangle className="h-4 w-4 text-error" />
                : it.status === 'waiting' ? <Clock className="h-4 w-4 text-text-dim" />
                : <Loader2 className="h-4 w-4 animate-spin text-accent" />}
            </span>
            <button type="button" onClick={() => void selectProject(it.projectId)} className="min-w-0 flex-1 text-left" title="Open this project">
              <span className="block truncate text-[13px] font-medium text-text">{it.name}</span>
              <span className={cn('block truncate text-xs', it.status === 'error' ? 'text-error' : 'text-text-dim')}>
                {it.status === 'error' ? it.error
                  : it.status === 'done' ? (it.clips ? `${it.clips} clip${it.clips === 1 ? "" : "s"} ready` : it.detail ?? 'Done')
                  : it.status === 'waiting' ? (it.detail ?? 'Waiting')
                  : `${it.status === 'transcribing' ? 'Transcribing' : 'Finding clips'}${it.pct != null ? ` ${it.pct}%` : ''}${it.detail ? ` · ${it.detail}` : ''}`}
              </span>
            </button>
            {it.status === 'error' && !running && <button type="button" onClick={() => retry(it.projectId)} className="shrink-0 text-xs text-text-muted underline underline-offset-2 hover:text-text">Try again</button>}
            {it.status !== 'transcribing' && it.status !== 'finding' && (
              <button type="button" onClick={() => remove(it.projectId)} aria-label={`Remove ${it.name} from the queue`} className="rounded p-1 text-text-dim hover:bg-white/5 hover:text-text"><X className="h-3.5 w-3.5" /></button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
