import { useEffect, useRef, useState } from 'react';
import { PanelsTopLeft } from 'lucide-react';
import { EDIT_LAYOUT_PRESETS, useEditLayout } from '@/stores/editLayoutStore';
import { cn } from '@/lib/cn';

function Glyph({ id }: { id: string }) {
  const b = 'rounded-[2px] bg-white/40';
  return (
    <div className="grid h-9 w-14 shrink-0 gap-0.5 rounded bg-black/40 p-1" style={{
      gridTemplateColumns: id === 'left' ? '1fr 2fr' : '2fr 1fr',
      gridTemplateRows: id === 'horizontal' || id === 'timeline' ? (id === 'timeline' ? '1fr 1fr' : '2fr 1fr') : '1fr',
    }}>
      {id === 'left' ? <><div className={b} /><div className={cn(b, 'bg-accent/70')} /></> : <><div className={cn(b, 'bg-accent/70')} /><div className={b} /></>}
      {(id === 'horizontal' || id === 'timeline') && <div className={cn(b, 'col-span-2 bg-sky-400/60')} />}
    </div>
  );
}

/** Arrange the Edit tab: premade layouts, plus show/hide and swap. */
export function EditLayoutMenu() {
  const [open, setOpen] = useState(false);
  const L = useEditLayout();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const toggle = (k: 'toolsLeft' | 'timelineFull' | 'showHook' | 'showChecklist', label: string) => (
    <label className="flex items-center justify-between gap-3 py-1 text-xs text-text-muted">{label}
      <input type="checkbox" className="switch scale-90" checked={L[k]} onChange={(e) => L.set({ [k]: e.target.checked })} /></label>
  );
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Arrange this screen" aria-label="Arrange this screen"
        className="flex h-10 items-center gap-2 rounded-xl border border-white/10 px-3 text-sm text-text-muted hover:bg-white/8 hover:text-text">
        <PanelsTopLeft className="h-4 w-4" /> <span className="hidden sm:inline">View</span>
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 rounded-2xl bg-panel p-3 shadow-2xl ring-1 ring-white/10">
          <p className="mb-2 text-xs font-semibold text-text">Screen layout</p>
          <div className="space-y-1">
            {EDIT_LAYOUT_PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => L.set(p.layout)}
                className="flex w-full items-center gap-3 rounded-lg p-1.5 text-left hover:bg-white/5">
                <Glyph id={p.id} />
                <span className="min-w-0"><span className="block text-xs font-medium text-text">{p.name}</span><span className="block truncate text-[11px] text-text-dim">{p.hint}</span></span>
              </button>
            ))}
          </div>
          <div className="mt-2 border-t border-white/[0.07] pt-2">
            {toggle('showHook', 'Opening (hook) score')}
            {toggle('showChecklist', 'Clip checklist')}
            {toggle('timelineFull', 'Timeline across the full width')}
            {toggle('toolsLeft', 'Tools on the left')}
            <p className="pt-1 text-[11px] text-text-dim">Drag the top edge of the timeline to make it taller or shorter.</p>
          </div>
        </div>
      )}
    </div>
  );
}
