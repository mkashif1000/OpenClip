import { useCallback, useEffect, useState } from 'react';
import { Check, Download, Loader2, Trash2 } from 'lucide-react';
import type { ModelInfo } from '@/services/modelManager';
import { cn } from '@/lib/cn';

/** Live "is this model on this computer?" status, updated after any download or delete. */
export function useModelStatus(model: ModelInfo | null): { ready: boolean | null; refresh: () => void } {
  const [ready, setReady] = useState<boolean | null>(null);
  const refresh = useCallback(() => {
    if (!model) { setReady(null); return; }
    void import('@/services/modelManager').then((m) => m.isDownloaded(model)).then(setReady).catch(() => setReady(false));
  }, [model]);
  useEffect(() => {
    refresh();
    let off = () => {};
    void import('@/services/modelManager').then((m) => { off = m.onModelsChanged(refresh); });
    return () => off();
  }, [refresh]);
  return { ready, refresh };
}

/** Download with progress; shared by the inline prompts and the Settings list. */
export function useModelDownload(model: ModelInfo) {
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setError(null);
    setPct(0);
    try {
      const m = await import('@/services/modelManager');
      await m.downloadModel(model, (p) => setPct(p));
      m.notifyModelsChanged();
    } catch (err) {
      console.error('Model download failed:', err);
      setError('The download didn’t finish. Check your connection and try again.');
    } finally {
      setPct(null);
    }
  };
  return { downloading: pct !== null, pct, error, start };
}

/**
 * Shown wherever a feature needs a model that isn't on this computer yet:
 * what it is, how big, and a Download button. Nothing downloads until the
 * user clicks.
 */
export function ModelPrompt({ model, className, compact }: { model: ModelInfo; className?: string; compact?: boolean }) {
  const { downloading, pct, error, start } = useModelDownload(model);
  return (
    <div className={cn('rounded-lg border border-accent/30 bg-accent-soft p-3', className)} role="group" aria-label={`${model.name} model`}>
      <p className="text-[13px] font-medium text-text">
        Needs the {model.kind === 'translation' ? `${model.name.replace(/^Translation: /, '')} translation` : model.name.toLowerCase()} model <span className="font-normal text-text-muted">({model.sizeMB} MB, one-time download)</span>
      </p>
      {!compact && <p className="mt-1 text-xs leading-5 text-text-muted">{model.purpose} It runs on this computer; you can delete it any time in Settings → AI models.</p>}
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={() => void start()}
          disabled={downloading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[13px] font-semibold text-black disabled:opacity-60"
        >
          {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          {downloading ? `Downloading ${pct ?? 0}%` : `Download ${model.sizeMB} MB`}
        </button>
        {downloading && (
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <span className="block h-full rounded-full bg-accent transition-[width]" style={{ width: `${pct ?? 0}%` }} />
          </span>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-xs text-error">{error}</p>}
    </div>
  );
}

const SPEED_LABEL: Record<NonNullable<ModelInfo['speed']>, string> = {
  'very-fast': 'Very fast', fast: 'Fast', medium: 'Medium speed', slow: 'Slow',
};
const ACCURACY_LABEL: Record<NonNullable<ModelInfo['accuracy']>, string> = {
  basic: 'Basic accuracy', good: 'Good accuracy', high: 'High accuracy', best: 'Best accuracy',
};

/** One row in Models Manager / Settings → AI models. */
export function ModelRow({
  model,
  note,
  active,
  onSelect,
  recommended,
  heavyHint,
}: {
  model: ModelInfo;
  note?: string;
  active?: boolean;
  onSelect?: () => void;
  recommended?: boolean;
  heavyHint?: boolean;
}) {
  const { ready } = useModelStatus(model);
  const { downloading, pct, error, start } = useModelDownload(model);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const remove = async () => {
    setDeleting(true);
    try { await (await import('@/services/modelManager')).deleteModel(model); }
    finally { setDeleting(false); setConfirm(false); }
  };
  return (
    <li className={cn('models-row', active && 'ring-1 ring-accent/50 bg-accent/[0.04]')}>
      <div className="models-row-main">
        <p className="models-row-name flex flex-wrap items-center gap-1.5">
          <span>{model.name}</span>
          {active && (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent ring-1 ring-accent/30">
              Active
            </span>
          )}
          {recommended && (
            <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-semibold text-success ring-1 ring-success/30">
              Recommended
            </span>
          )}
          {model.englishOnly && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-text-muted">
              English only
            </span>
          )}
          <span className={cn('models-pill', ready ? 'models-pill--on' : '')}>
            {ready ? <><Check aria-hidden="true" /> Downloaded</> : ready === false ? 'Not downloaded' : '…'}
          </span>
        </p>
        <p className="models-row-purpose">{model.purpose}{note ? ` ${note}` : ''}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text-dim">
          <span className="font-mono tabular-nums">{model.sizeMB} MB</span>
          {model.speed && <span>· {SPEED_LABEL[model.speed]}</span>}
          {model.accuracy && <span>· {ACCURACY_LABEL[model.accuracy]}</span>}
          {heavyHint && <span className="text-warning">· May run slowly on this computer</span>}
        </div>
        {error && <p role="alert" className="models-row-error">{error}</p>}
      </div>
      <div className="models-row-actions">
        {onSelect && !active && (
          <button
            type="button"
            className="models-btn"
            onClick={onSelect}
            aria-label={`Use ${model.name}`}
          >
            Use
          </button>
        )}
        {ready ? (
          confirm ? (
            <>
              <button type="button" className="models-btn models-btn--danger" onClick={() => void remove()} disabled={deleting}>
                {deleting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />} Delete
              </button>
              <button type="button" className="models-btn" onClick={() => setConfirm(false)}>Keep</button>
            </>
          ) : (
            <button type="button" className="models-btn" onClick={() => setConfirm(true)} aria-label={`Delete ${model.name}`}>
              <Trash2 aria-hidden="true" /> Delete
            </button>
          )
        ) : (
          <button type="button" className="models-btn models-btn--primary" onClick={() => void start()} disabled={downloading || ready === null} aria-label={`Download ${model.name}`}>
            {downloading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Download aria-hidden="true" />}
            {downloading ? `${pct ?? 0}%` : 'Download'}
          </button>
        )}
      </div>
    </li>
  );
}

/** The download box, shown only while the model isn't on this computer. */
export function ModelNeeded({ model, className }: { model: ModelInfo; className?: string }) {
  const { ready } = useModelStatus(model);
  return ready === false ? <ModelPrompt model={model} compact className={className} /> : null;
}
