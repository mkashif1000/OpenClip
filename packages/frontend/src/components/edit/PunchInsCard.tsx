import { useMemo } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { ClipData, ClipEdits, ExportSettings } from '@/types';
import { Select } from '@/components/ui/Select';
import { editablePunchIns, punchInAt, tidyPunchIns, type PunchIn } from '@/lib/punchIns';
import { ZOOM_SIZES, nearestZoomSize } from '@/lib/camera';

const fmt = (sec: number) => `${Math.floor(Math.max(0, sec) / 60)}:${(Math.max(0, sec) % 60).toFixed(1).padStart(4, '0')}`;


/**
 * The punch-ins on this clip, under the "Zoom in on moments" switch: the
 * automatic ones are listed until you change something, then the clip keeps
 * its own list (and can go back to automatic).
 */
export function PunchInsCard({ clip, exp, getPlayhead, onSeek, updateEdits }: {
  clip: ClipData;
  exp: Partial<ExportSettings>;
  getPlayhead: () => number;
  onSeek: (sec: number) => void;
  updateEdits: (patch: Partial<ClipEdits>) => void | Promise<void>;
}) {
  const list = useMemo(() => editablePunchIns(clip, exp), [clip, exp]);
  const edited = !!clip.edits?.zooms;
  const save = (next: PunchIn[]) => void updateEdits({ zooms: tidyPunchIns(next) });
  const add = () => {
    const at = getPlayhead();
    const z = punchInAt(clip, exp, at);
    // Over an existing punch-in: nothing to add, just show it.
    if (list.some((x) => at >= x.start && at < x.end)) return;
    save([...list, z]);
  };

  return (
    <div className="rounded-xl border border-border bg-panel p-2.5 text-xs">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-semibold text-text">
          {list.length} punch-in{list.length === 1 ? '' : 's'} · <span className="font-normal text-text-dim">{edited ? 'edited' : 'automatic'}</span>
        </span>
        {edited && (
          <button type="button" onClick={() => void updateEdits({ zooms: undefined })}
            className="flex items-center gap-1 text-[11px] text-text-muted hover:text-text">
            <RotateCcw className="h-3 w-3" aria-hidden="true" /> Back to automatic
          </button>
        )}
      </div>
      {list.length > 0 && (
        <ul className="max-h-56 space-y-1 overflow-y-auto pr-0.5">
          {list.map((z) => (
            <li key={z.id} className="flex items-center gap-1.5">
              <button type="button" onClick={() => onSeek(z.start)} title="Play from here"
                className="shrink-0 whitespace-nowrap rounded-md px-1.5 py-1 text-left font-mono text-[11px] tabular-nums text-text-muted hover:bg-white/[0.06] hover:text-text">
                {fmt(z.start - clip.start_time)}–{fmt(z.end - clip.start_time)}
              </button>
              <Select size="sm" ariaLabel={`How close at ${fmt(z.start - clip.start_time)}`} className="h-7 min-w-0 flex-1"
                value={nearestZoomSize(z.amount)} options={ZOOM_SIZES.map((s) => ({ value: s.value, label: s.label }))}
                onChange={(v) => save(list.map((x) => (x.id === z.id ? { ...x, amount: +v } : x)))} />
              <button type="button" onClick={() => save(list.filter((x) => x.id !== z.id))} aria-label={`Remove punch-in at ${fmt(z.start - clip.start_time)}`}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-text-dim hover:bg-white/[0.06] hover:text-error">
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={add}
        className="mt-2 flex items-center gap-1.5 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-text hover:bg-white/15">
        <Plus className="h-3 w-3" aria-hidden="true" /> Add at playhead
      </button>
    </div>
  );
}
