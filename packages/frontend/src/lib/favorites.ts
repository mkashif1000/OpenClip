import { useCallback, useState } from 'react';

/**
 * Starred items (caption styles, title styles…) kept on this device.
 * Returns the set of starred ids and a toggle.
 */
export function useFavorites(storageKey: string): [Set<string>, (id: string) => void] {
  const [ids, setIds] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(storageKey) ?? '[]') as string[]); } catch { return new Set(); }
  });
  const toggle = useCallback((id: string) => {
    setIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      try { localStorage.setItem(storageKey, JSON.stringify([...next])); } catch { /* storage full */ }
      return next;
    });
  }, [storageKey]);
  return [ids, toggle];
}
