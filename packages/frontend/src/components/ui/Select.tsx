import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface SelectOption<T extends string = string> {
  value: T;
  label: ReactNode;
  /** Plain text for type-ahead and the closed button when `label` isn't a string. */
  text?: string;
  group?: string;
  disabled?: boolean;
  hint?: string;
  /** Inline style for the option row (e.g. a font preview). */
  style?: CSSProperties;
}

/**
 * The app's dropdown: a button and a dark menu that matches the rest of the
 * UI (native menus can't be styled). Keyboard: arrows, Home/End, Enter,
 * Escape, and typing jumps to an option. The menu is portaled so scrolling
 * panels never clip it, and it opens upward when there's no room below.
 */
export function Select<T extends string>({ value, options, onChange, ariaLabel, placeholder = 'Choose…', disabled, className, size = 'md', icon, id, collapsibleGroups }: {
  /** Group headers open and close (the group with the current value starts open). */
  collapsibleGroups?: boolean;
  value: T | '' | undefined;
  options: Array<SelectOption<T>>;
  onChange: (value: T) => void;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
  icon?: ReactNode;
  id?: string;
}) {
  const autoId = useId();
  const listId = `${id ?? autoId}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number; maxH: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const visible = (o: SelectOption<T>) => !collapsibleGroups || !o.group || openGroups.has(o.group);
  const enabled = useMemo(() => options.map((o, i) => (o.disabled || !visible(o) ? -1 : i)).filter((i) => i >= 0), [options, openGroups, collapsibleGroups]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = options.find((o) => o.value === value);
  const textOf = (o: SelectOption<T>) => o.text ?? (typeof o.label === 'string' ? o.label : String(o.value));

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 8, above = r.top - 8;
    const up = below < 220 && above > below;
    setPos({ left: Math.min(r.left, window.innerWidth - Math.max(r.width, 200) - 8), width: Math.max(r.width, 200),
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }), maxH: Math.min(340, (up ? above : below) - 4) });
  };
  const openMenu = () => {
    if (disabled) return;
    place();
    const i = options.findIndex((o) => o.value === value);
    if (collapsibleGroups) setOpenGroups(new Set([options[i]?.group ?? options.find((o) => o.group)?.group ?? ''].filter(Boolean)));
    setActive(i >= 0 ? i : enabled[0] ?? 0);
    setOpen(true);
  };
  const choose = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    onChange(o.value);
    setOpen(false);
    btn.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const onMove = () => place();
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('resize', onMove); window.removeEventListener('scroll', onMove, true); };
  }, [open]);

  const step = (dir: 1 | -1) => {
    const at = enabled.indexOf(active);
    const next = enabled[Math.max(0, Math.min(enabled.length - 1, (at < 0 ? 0 : at) + dir))];
    if (next != null) setActive(next);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu(); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(enabled[0]); }
    else if (e.key === 'End') { e.preventDefault(); setActive(enabled[enabled.length - 1]); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape' || e.key === 'Tab') { if (e.key === 'Escape') e.preventDefault(); setOpen(false); }
    else if (e.key.length === 1) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = options.findIndex((o) => !o.disabled && textOf(o).toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) setActive(hit);
    }
  };

  let lastGroup: string | undefined;
  return (
    <>
      <button ref={btn} id={id} type="button" disabled={disabled} onClick={() => (open ? setOpen(false) : openMenu())} onKeyDown={onKey}
        role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-label={ariaLabel}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        className={cn('ui-select flex min-w-0 items-center gap-2 rounded-lg bg-black/25 text-left text-text ring-1 ring-white/10 transition-colors hover:ring-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50',
          size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-10 px-3 text-[13px]', open && 'ring-accent', className)}>
        {icon && <span className="shrink-0 text-text-muted [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>}
        <span className={cn('min-w-0 flex-1 truncate', !current && 'text-text-dim')} style={current?.style}>{current ? current.label : placeholder}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-text-dim transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && pos && createPortal(
        <div ref={list} id={listId} role="listbox" aria-label={ariaLabel}
          className="fixed z-[1000] overflow-y-auto rounded-xl bg-[#1e2128] p-1 shadow-2xl ring-1 ring-white/12"
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, minWidth: pos.width, maxWidth: Math.max(pos.width, 360), maxHeight: pos.maxH }}>
          {options.map((o, i) => {
            const header = o.group && o.group !== lastGroup ? o.group : null;
            lastGroup = o.group;
            return (
              <div key={`${o.group ?? ''}:${o.value}`}>
                {header && (collapsibleGroups ? (
                  <button type="button" tabIndex={-1} onClick={() => setOpenGroups((g) => { const n = new Set(g); if (n.has(header)) n.delete(header); else n.add(header); return n; })}
                    aria-expanded={openGroups.has(header)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-text hover:bg-white/[0.05]">
                    {header}
                    <span className="flex items-center gap-1.5 font-normal text-text-dim">
                      {options.filter((x) => x.group === header && !x.disabled).length}
                      <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', openGroups.has(header) && 'rotate-180')} aria-hidden="true" />
                    </span>
                  </button>
                ) : <p className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-text-dim first:pt-1">{header}</p>)}
                {visible(o) && <div id={`${listId}-${i}`} data-index={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
                  onPointerEnter={() => !o.disabled && setActive(i)} onClick={() => choose(i)}
                  className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13px]',
                    o.disabled ? 'cursor-not-allowed text-text-dim' : i === active ? 'bg-white/[0.08] text-text' : 'text-text-muted')}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" style={o.style}>{o.label}</span>
                    {o.hint && <span className="block truncate text-xs text-text-dim">{o.hint}</span>}
                  </span>
                  {o.value === value && <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />}
                </div>}
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}
