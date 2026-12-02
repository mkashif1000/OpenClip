import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** An on/off switch that looks like one (not a checkbox). */
export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        on ? 'bg-accent' : 'bg-white/15')}>
      <span aria-hidden className={cn('absolute left-0 top-0.5 h-5 w-5 rounded-full shadow transition-transform', on ? 'translate-x-[22px] bg-[#16181d]' : 'translate-x-0.5 bg-white')} />
    </button>
  );
}

/** A few choices in one small row (sizes to its content, not the full width). */
export function Pills<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: Array<{ value: T; label: ReactNode; title?: string }>; onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg bg-input p-0.5 ring-1 ring-white/[0.08]">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.title} onClick={() => onChange(o.value)}
          className={cn('min-h-8 rounded-md px-3 text-xs font-medium', value === o.value ? 'bg-white/[0.12] text-text' : 'text-text-muted hover:text-text')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}


/** A block of related settings: a heading, a line under it, an optional switch on the right. */
export function SettingGroup({ title, hint, control, children, className }: {
  title: string; hint?: ReactNode; control?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <section aria-label={title} className={cn('border-t border-white/[0.06] pt-6 first:border-t-0 first:pt-0', className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h4 className="text-[13px] font-semibold text-text">{title}</h4>
          {hint && <p className="mt-0.5 text-xs leading-5 text-text-dim">{hint}</p>}
        </div>
        {control}
      </div>
      {children && <div className="mt-3.5 space-y-4">{children}</div>}
    </section>
  );
}

/** A small label above a control. */
export function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="mb-1.5 block text-xs text-text-muted">{children}</span>;
}
