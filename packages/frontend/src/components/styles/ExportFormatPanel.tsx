import { useStyleStore } from '@/stores/styleStore';
import { FORMAT_PRESETS, formatAspect } from '@/types';
import { cn } from '@/lib/cn';

export function ExportFormatPanel({ hideFormats }: { hideFormats?: boolean } = {}) {
  const { styles, setExportSettings } = useStyleStore();
  const current = styles.export;

  return (
    <div className="space-y-4">
      {!hideFormats && <h3 className="text-sm font-semibold text-text">Export Format</h3>}

      {!hideFormats && <div className="grid grid-cols-2 gap-3">
        {Object.entries(FORMAT_PRESETS).map(([key, preset]) => (
          <button
            key={key}
            onClick={() => setExportSettings({ format: key, width: preset.width, height: preset.height })}
            className={cn(
              'flex items-center gap-3 p-3 rounded-lg border transition-all text-left',
              current.format === key
                ? 'border-accent bg-accent/10'
                : 'border-border bg-surface hover:border-accent/30'
            )}
          >
            <AspectGlyph aspect={formatAspect(key)} active={current.format === key} />
            <div>
              <p className={cn('text-sm font-medium', current.format === key ? 'text-accent' : 'text-text')}>
                {preset.label}
              </p>
              <p className="text-xs text-text-muted">
                {key === 'match_source' ? 'Same as your video (max 1080p)' : `${preset.width}x${preset.height}`}
              </p>
            </div>
          </button>
        ))}
      </div>}

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-text-muted mb-1">Quality: {current.crf <= 20 ? 'High' : current.crf <= 26 ? 'Balanced' : 'Small file'} ({current.crf})</label>
          <input
            type="range"
            min={15}
            max={35}
            value={current.crf}
            onChange={(e) => setExportSettings({ crf: Number(e.target.value) })}
            className="w-full accent-accent"
          />
          <div className="flex justify-between text-xs text-text-dim">
            <span>High quality</span>
            <span>Smaller file</span>
          </div>
        </div>
        <div>
          <label className="block text-xs text-text-muted mb-1">Encoding speed</label>
          <select
            value={current.preset}
            onChange={(e) => setExportSettings({ preset: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-input border border-border text-text text-sm focus:outline-none focus:border-accent"
          >
            <option value="ultrafast">Ultrafast</option>
            <option value="fast">Fast</option>
            <option value="medium">Medium</option>
            <option value="slow">Slow (better quality)</option>
          </select>
        </div>
      </div>


      <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-input p-3">
        <span><span className="block text-xs font-medium text-text">Face tracking strategy</span><span className="mt-1 block text-xs text-text-muted">Smart mode follows the same speaker before switching to a clearly closer face.</span></span>
        <select value={current.face_tracking_mode ?? 'smart'} onChange={(e) => setExportSettings({ face_tracking_mode: e.target.value as 'smart' | 'largest' | 'active' })} className="rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-xs text-text">
          <option value="active">Whoever is talking</option><option value="smart">Smart speaker</option><option value="largest">Largest face</option>
        </select>
      </label>


      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-input p-3">
        <input
          type="checkbox"
          checked={!!current.show_safe_zones}
          onChange={(e) => setExportSettings({ show_safe_zones: e.target.checked })}
          className="mt-0.5 h-4 w-4 accent-white"
        />
        <span>
          <span className="block text-xs font-medium text-text">Show social safe zones in preview</span>
          <span className="mt-1 block text-xs leading-4 text-text-muted">Preview guide only — guides are never burned into the exported video.</span>
        </span>
      </label>
    </div>
  );
}

/** A small outline of the output shape (9:16, 4:5, 1:1, 16:9). */
export function AspectGlyph({ aspect, active }: { aspect: number; active?: boolean }) {
  const w = aspect >= 1 ? 22 : Math.round(22 * aspect);
  const h = aspect >= 1 ? Math.round(22 / aspect) : 22;
  return (
    <span className="grid h-6 w-6 shrink-0 place-items-center" aria-hidden="true">
      <span className={cn('block rounded-[3px] border-2', active ? 'border-accent' : 'border-text-dim')} style={{ width: w, height: h }} />
    </span>
  );
}
