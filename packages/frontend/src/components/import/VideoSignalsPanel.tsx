import { useRef, useState } from 'react';
import { Activity, Loader2 } from 'lucide-react';
import { useProjectStore } from '@/stores/projectStore';
import { useClipStore } from '@/stores/clipStore';
import { SOUND_MODEL, FACE_MODEL } from '@/services/modelManager';
import { ModelPrompt, useModelStatus } from '@/components/models/ModelControls';
import type { ClipData } from '@/types';

/** "Rank by the video": score clips on loudness, peaks, reactions and faces. */
export function VideoSignalsPanel({ clips }: { clips: ClipData[] }) {
  const project = useProjectStore((s) => s.currentProject);
  const updateClip = useClipStore((s) => s.updateClip);
  const { ready: soundReady } = useModelStatus(SOUND_MODEL);
  const { ready: faceReady } = useModelStatus(FACE_MODEL);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showModels, setShowModels] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const scored = clips.filter((c) => c.signals).length;

  const run = async () => {
    if (!project) return;
    setError(null);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const { analyzeClips } = await import('@/services/clipSignals');
      const result = await analyzeClips(project, clips, {
        signal: ctrl.signal,
        onProgress: (done, total, stage) => setProgress(`${stage} · clip ${Math.min(done + 1, total)} of ${total}`),
      });
      await Promise.all(Object.entries(result).map(([id, signals]) => updateClip(id, { signals })));
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') setError((err as Error)?.message || 'Couldn’t analyze the video.');
    } finally {
      setProgress(null);
      abort.current = null;
    }
  };

  return (
    <div className="mt-4 rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/[0.07]">
      <div className="flex flex-wrap items-center gap-2">
        <Activity className="h-4 w-4 text-text-muted" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-[13px] text-text">
          Rank by the video <span className="text-text-dim">· loudness, big moments{soundReady ? ', laughter' : ''}{faceReady ? ', faces' : ''}</span>
        </p>
        {progress ? (
          <button type="button" onClick={() => abort.current?.abort()} className="text-xs text-text-muted underline underline-offset-2">Stop</button>
        ) : (
          <button type="button" onClick={() => void run()} disabled={!clips.length}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5 disabled:opacity-40">
            {scored ? 'Check again' : 'Check the video'}
          </button>
        )}
      </div>
      {progress && <p className="mt-2 flex items-center gap-1.5 text-xs text-text-muted" aria-live="polite"><Loader2 className="h-3 w-3 animate-spin" /> {progress}</p>}
      {error && <p role="alert" className="mt-2 text-xs text-error">{error}</p>}
      <p className="mt-1.5 text-xs text-text-dim">Runs on this computer. {soundReady === false || faceReady === false ? (
        <button type="button" onClick={() => setShowModels((v) => !v)} className="underline underline-offset-2 hover:text-text">
          {showModels ? 'Hide' : 'Add laughter or face checks'}
        </button>
      ) : null}</p>
      {showModels && (
        <div className="mt-2 space-y-2">
          {soundReady === false && <ModelPrompt model={SOUND_MODEL} compact />}
          {faceReady === false && <ModelPrompt model={FACE_MODEL} compact />}
        </div>
      )}
    </div>
  );
}
