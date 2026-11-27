import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

/** One-of-N choice shown as a joined row of buttons. */
export function Segmented<T extends string | number>({ label, value, options, onChange, size = 'md' }: {
  label: string; value: T; options: Array<{ value: T; label: ReactNode; title?: string }>;
  onChange: (v: T) => void; size?: 'sm' | 'md';
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-text-muted">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-black/25 p-0.5 ring-1 ring-white/[0.07]">
        {options.map((o) => (
          <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} title={o.title}
            onClick={() => onChange(o.value)}
            className={cn('min-w-0 flex-1 rounded-md px-2 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent',
              size === 'sm' ? 'py-1 text-xs' : 'py-1.5 text-[13px]',
              value === o.value ? 'bg-white text-black shadow-sm' : 'text-text-muted hover:text-text')}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Wrapping chips for choices with more options than fit in one row. */
export function Chips<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-text-muted">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
            className={cn('rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-accent',
              value === o.value ? 'bg-accent text-[#16181d] ring-accent' : 'bg-white/[0.04] text-text-muted ring-white/10 hover:text-text hover:ring-white/20')}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A titled group that can fold away (open by default unless `closed`). */
/**
 * A collapsible group of settings. Sections side by side behave like an
 * accordion: the first starts open, and opening one closes the others, so a
 * panel never turns into a wall of controls.
 */
export function Section(props: {
  title: string; hint?: string; closed?: boolean; children: ReactNode; right?: ReactNode;
  /** Hidden in simple mode (unless search jumps to it). */
  advanced?: boolean;
}) {
  // Every section is always shown (the Simple / All settings switch was removed).
  return <SectionBody {...props} />;
}

function SectionBody({ title, hint, closed, children, right }: {
  title: string; hint?: string; closed?: boolean; children: ReactNode; right?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    if (!closed && parent.querySelector(':scope > section[data-accordion]') === el) setOpen(true);
    // Sections open and close on their own (opening one no longer closes the others).
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => setOpen((o) => {
    if (!o && ref.current?.parentElement) window.dispatchEvent(new CustomEvent('studio-section-open', { detail: { parent: ref.current.parentElement, id } }));
    return !o;
  });
  return (
    <section ref={ref} data-accordion="" className="border-t border-white/[0.07] first:border-t-0">
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle}
          className="flex min-w-0 flex-1 items-center gap-2 py-3.5 text-left focus-visible:outline-2 focus-visible:outline-accent">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-text">{title}</span>
            {hint && <span className="mt-0.5 block truncate text-xs text-text-dim">{hint}</span>}
          </span>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-dim transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
        {right}
      </div>
      {open && <div id={id} className="space-y-4 pb-5">{children}</div>}
    </section>
  );
}

/** Small round colour well with a hex field. */
export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const hex = /^#[\da-f]{6}/i.test(value) ? value.slice(0, 7) : '#000000';
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full ring-1 ring-white/20" style={{ background: value }}>
        <input aria-label={`${label} colour`} type="color" value={hex} onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </span>
      <span className="min-w-0">
        <label htmlFor={id} className="block text-xs text-text-muted">{label}</label>
        <input id={id} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false}
          className="w-[86px] bg-transparent font-mono text-xs uppercase text-text outline-none focus:underline" />
      </span>
    </div>
  );
}
