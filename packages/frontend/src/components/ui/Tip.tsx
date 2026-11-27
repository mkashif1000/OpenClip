import { useState } from 'react';
import { Lightbulb, X } from 'lucide-react';

/**
 * A how-to note, hidden until asked for: a small lightbulb shows it, ✕ hides
 * it again. Never shown on its own.
 */
export function Tip({ id, children }: { id: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <div className="mb-1 flex justify-end">
        <button type="button" onClick={() => setOpen(true)} aria-label="Show a tip for this panel" title="Tip" data-tip={id}
          className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-text-dim hover:bg-white/5 hover:text-accent">
          <Lightbulb className="h-3.5 w-3.5" /> Tip
        </button>
      </div>
    );
  }
  return (
    <div role="note" className="mb-3 flex items-start gap-2 rounded-xl bg-accent/10 p-2.5 text-xs leading-5 text-text ring-1 ring-accent/25">
      <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      <button type="button" onClick={() => setOpen(false)} aria-label="Hide this tip" className="rounded p-0.5 text-text-dim hover:text-text"><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}
