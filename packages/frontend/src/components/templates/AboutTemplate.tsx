import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AudioLines, Captions, Clapperboard, SlidersHorizontal, Type, X } from 'lucide-react';
import { lookSummary } from '@/lib/lookSummary';
import type { StyleConfig } from '@/types';

/** A read-only overview of a template, in plain words. */
export function AboutTemplate({ name, blurb, styles, layout, onClose, onCustomize }: {
  name: string; blurb?: string; styles: StyleConfig; layout?: string; onClose: () => void; onCustomize?: () => void;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const s = lookSummary(styles, layout);
  const rows: Array<[React.ElementType, string, string]> = [[Captions, 'Captions', s.captions], [Type, 'Headline', s.headline], [Clapperboard, 'Video', s.video], [AudioLines, 'Sound', s.sound]];
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={`About ${name}`} className="w-full max-w-[440px] rounded-2xl bg-panel p-5 ring-1 ring-white/10">
        <div className="mb-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">{name}</h2>
            {blurb && <p className="mt-0.5 text-xs leading-5 text-text-dim">{blurb}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-text-muted hover:bg-white/5 hover:text-text"><X className="h-4 w-4" /></button>
        </div>
        <ul className="space-y-2">
          {rows.map(([Icon, title, text]) => (
            <li key={title} className="flex items-start gap-3 rounded-xl bg-white/[.03] p-3 ring-1 ring-white/[.07]">
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
              <span className="min-w-0"><span className="block text-xs font-semibold text-text">{title}</span><span className="block text-xs leading-5 text-text-muted">{text}</span></span>
            </li>
          ))}
        </ul>
        {onCustomize && (
          <button type="button" onClick={onCustomize} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2.5 text-sm font-semibold text-black hover:brightness-105">
            <SlidersHorizontal className="h-4 w-4" /> Use it and customize
          </button>
        )}
      </div>
    </div>, document.body);
}
