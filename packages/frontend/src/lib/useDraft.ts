import { useEffect, useRef, useState } from 'react';

/**
 * A text field that feels instant on slow laptops: typing updates only the
 * field; the value is saved (re-rendering the preview and timeline) once you
 * pause for `delay` ms, or when the field loses focus.
 */
export function useDraft(value: string, commit: (v: string) => void, delay = 300) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<number | null>(null);
  const pending = useRef<string | null>(null);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  // Follow outside changes (another clip, undo) unless the user is mid-edit.
  useEffect(() => { if (pending.current == null) setDraft(value); }, [value]);
  const flush = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    if (pending.current != null) { const v = pending.current; pending.current = null; commitRef.current(v); }
  };
  useEffect(() => flush, []); // save on unmount
  const onChange = (v: string) => {
    setDraft(v);
    pending.current = v;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, delay);
  };
  return { value: draft, onChange, onBlur: flush };
}
