import { useStyleStore } from '@/stores/styleStore';
import { NumberControl, FontControl } from '@/components/styles/EditorControls';
import { ColorField } from '@/components/studio/controls';
import type { TextLabel } from '@viral-clipper/shared/rendering/cards';

const field = 'w-full rounded-lg bg-black/25 px-3 py-2 text-[13px] text-text outline-none ring-1 ring-white/10 focus:ring-accent';

/**
 * Brand text: a watermark under the captions (e.g. your channel name) and any
 * text placed anywhere on the video. Project settings, never part of a template.
 */
export function BrandTextPanel() {
  const exp = useStyleStore((s) => s.styles.export);
  const set = useStyleStore((s) => s.setExportSettings);
  const wm = exp.caption_watermark;
  const labels = exp.text_labels ?? [];
  const patchWm = (p: Partial<NonNullable<typeof wm>>) => set({ caption_watermark: { text: wm?.text ?? '', ...wm, ...p } });
  const patchLabel = (i: number, p: Partial<TextLabel>) => set({ text_labels: labels.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  return (
    <div className="space-y-5">
      <section aria-label="Watermark under captions" className="space-y-2">
        <h3 className="text-sm font-semibold text-text">Watermark under captions</h3>
        <p className="text-xs text-text-dim">Your channel or show name, small, under every caption line. Empty = off.</p>
        <input aria-label="Watermark text" value={wm?.text ?? ''} placeholder="e.g. YOUR CHANNEL" onChange={(e) => patchWm({ text: e.target.value })} className={field} />
        {wm?.text?.trim() && <>
          <FontControl label="Font" value={wm.font ?? 'Archivo Black'} onChange={(v) => patchWm({ font: v })} />
          <ColorField label="Colour" value={wm.color ?? '#D4D4D4'} onChange={(v) => patchWm({ color: v })} />
          <NumberControl label="Size" value={Math.round((wm.scale ?? 0.46) * 100)} min={20} max={100} unit="% of captions" onChange={(v) => patchWm({ scale: v / 100 })} />
          <NumberControl label="Opacity" value={Math.round((wm.opacity ?? 0.7) * 100)} min={10} max={100} unit="%" onChange={(v) => patchWm({ opacity: v / 100 })} />
        </>}
      </section>

      <section aria-label="Text on the video" className="space-y-2 border-t border-white/[0.07] pt-5">
        <h3 className="text-sm font-semibold text-text">Text on the video</h3>
        <p className="text-xs text-text-dim">Put any text anywhere on every clip: an episode number, your handle, a disclaimer. Leave the times empty to show it the whole clip.</p>
        {labels.map((l, i) => (
          <div key={l.id} className="space-y-2 rounded-xl p-3 ring-1 ring-white/10">
            <div className="flex gap-2">
              <input aria-label="Text" value={l.text} onChange={(e) => patchLabel(i, { text: e.target.value })} className={field} />
              <button type="button" onClick={() => set({ text_labels: labels.filter((_, j) => j !== i) })}
                className="shrink-0 rounded-lg px-2 text-xs text-text-dim ring-1 ring-white/10 hover:text-error">Remove</button>
            </div>
            <NumberControl label="Left / right" value={l.x ?? 50} min={5} max={95} unit="%" onChange={(v) => patchLabel(i, { x: v })} />
            <NumberControl label="From the top" value={l.y} min={2} max={98} unit="%" onChange={(v) => patchLabel(i, { y: v })} />
            <NumberControl label="Size" value={l.size} min={10} max={160} unit="px" onChange={(v) => patchLabel(i, { size: v })} />
            <NumberControl label="Opacity" value={Math.round((l.opacity ?? 1) * 100)} min={10} max={100} unit="%" onChange={(v) => patchLabel(i, { opacity: v / 100 })} />
            <FontControl label="Font" value={l.font ?? 'Inter'} onChange={(v) => patchLabel(i, { font: v })} />
            <ColorField label="Colour" value={l.color} onChange={(v) => patchLabel(i, { color: v })} />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-text-muted">From (s)
                <input type="number" min={0} step={0.5} value={l.start ?? ''} placeholder="start" onChange={(e) => patchLabel(i, { start: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${field} mt-1`} /></label>
              <label className="text-xs text-text-muted">Until (s)
                <input type="number" min={0} step={0.5} value={l.end ?? ''} placeholder="end" onChange={(e) => patchLabel(i, { end: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${field} mt-1`} /></label>
            </div>
          </div>
        ))}
        <button type="button" onClick={() => set({ text_labels: [...labels, { id: `lbl_${Date.now().toString(36)}`, text: 'Your text', x: 50, y: 80, size: 30, color: '#FFFFFF', opacity: 0.85, font: 'Inter', bold: true }] })}
          className="w-full rounded-lg px-3 py-2 text-xs font-medium text-text ring-1 ring-white/15 hover:bg-white/5">+ Add text</button>
      </section>
    </div>
  );
}
