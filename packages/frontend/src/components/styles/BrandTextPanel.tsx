import { Plus, Trash2 } from 'lucide-react';
import { useStyleStore } from '@/stores/styleStore';
import { NumberControl, FontControl } from '@/components/styles/EditorControls';
import { ColorField } from '@/components/studio/controls';
import { Pills } from '@/components/studio/TitlePanel';
import type { TextLabel } from '@viral-clipper/shared/rendering/cards';

const field = 'w-full rounded-lg bg-input px-3 py-2 text-[13px] text-text caret-accent outline-none ring-1 ring-white/[0.1] focus:ring-white/30';

/**
 * Extra text on every clip (an episode number, a handle, a disclaimer): each
 * one a small card with its words, look, place and when it shows.
 */
export function BrandTextPanel() {
  const exp = useStyleStore((s) => s.styles.export);
  const set = useStyleStore((s) => s.setExportSettings);
  const wm = exp.caption_watermark;
  const labels = exp.text_labels ?? [];
  const patch = (i: number, p: Partial<TextLabel>) => set({ text_labels: labels.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const add = () => set({ text_labels: [...labels, { id: `lbl_${Date.now().toString(36)}`, text: 'Your text', x: 50, y: 80, size: 30, color: '#FFFFFF', opacity: 0.85, font: 'Inter', bold: true }] });

  return (
    <section aria-label="Extra text on every clip" className="space-y-4">
      {/* The text watermark (a "text logo") was removed; an old one can still be cleared. */}
      {wm?.text?.trim() && (
        <p className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] px-3 py-2 text-xs text-text-muted">
          Text watermark “{wm.text}” is on.
          <button type="button" onClick={() => set({ caption_watermark: undefined })} className="shrink-0 font-medium text-text hover:text-error">Remove</button>
        </p>
      )}

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-text">Extra text on every clip</h4>
          <p className="mt-0.5 text-xs leading-5 text-text-dim">An episode number, your handle or a disclaimer, in the same place on every clip.</p>
        </div>
        {labels.length > 0 && (
          <button type="button" onClick={add} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.14] hover:bg-white/[0.05]">
            <Plus className="h-3.5 w-3.5" /> Add text
          </button>
        )}
      </div>

      {labels.length === 0 ? (
        <button type="button" onClick={add}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/[0.14] py-4 text-[13px] font-medium text-text-muted hover:border-white/25 hover:text-text">
          <Plus className="h-4 w-4" /> Add text
        </button>
      ) : labels.map((l, i) => {
        const part = l.start != null || l.end != null;
        return (
          <div key={l.id} className="space-y-4 rounded-xl border border-white/[0.08] p-3.5">
            <div className="flex gap-2">
              <input aria-label="Text" value={l.text} onChange={(e) => patch(i, { text: e.target.value })} className={field} />
              <button type="button" onClick={() => set({ text_labels: labels.filter((_, j) => j !== i) })} aria-label={`Remove “${l.text}”`} title="Remove"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-dim hover:bg-error/10 hover:text-error">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FontControl label="Font" value={l.font ?? 'Inter'} onChange={(v) => patch(i, { font: v })} />
              <div className="flex items-end pb-0.5"><ColorField label="Colour" value={l.color} onChange={(v) => patch(i, { color: v })} /></div>
            </div>
            <NumberControl label="Size" value={l.size} min={10} max={160} unit="px" onChange={(v) => patch(i, { size: v })} />
            <NumberControl label="Opacity" value={Math.round((l.opacity ?? 1) * 100)} min={10} max={100} unit="%" onChange={(v) => patch(i, { opacity: v / 100 })} />
            <NumberControl label="Left to right" value={l.x ?? 50} min={5} max={95} unit="%" onChange={(v) => patch(i, { x: v })} />
            <NumberControl label="Height (from the top)" value={l.y} min={2} max={98} unit="%" onChange={(v) => patch(i, { y: v })} />
            <div className="space-y-2">
              <span className="block text-xs text-text-muted">Shows</span>
              <Pills label="When it shows" value={part ? 'part' : 'whole'}
                onChange={(v) => patch(i, v === 'whole' ? { start: undefined, end: undefined } : { start: 0, end: 5 })}
                options={[{ value: 'whole', label: 'Whole clip' }, { value: 'part', label: 'Part of the clip' }]} />
              {part && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-text-muted">From (seconds)
                    <input type="number" min={0} step={0.5} value={l.start ?? ''} onChange={(e) => patch(i, { start: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${field} mt-1.5`} /></label>
                  <label className="text-xs text-text-muted">Until (seconds)
                    <input type="number" min={0} step={0.5} value={l.end ?? ''} onChange={(e) => patch(i, { end: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${field} mt-1.5`} /></label>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
