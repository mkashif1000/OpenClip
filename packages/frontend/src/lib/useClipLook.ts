import { useEffect, useState } from 'react';
import type { StyleConfig, Template } from '@/types';
import { clipLook, savedTemplates } from './applyTemplate';

/** The look a clip renders with when it has its own template; null means "the project's template". */
export function useClipLook(templateId: string | undefined): StyleConfig | null {
  const [saved, setSaved] = useState<Template[]>([]);
  useEffect(() => {
    if (!templateId?.startsWith('saved:')) return;
    let live = true;
    const load = () => savedTemplates().then((t) => { if (live) setSaved(t); });
    load();
    window.addEventListener('openclip:templates-changed', load);
    return () => { live = false; window.removeEventListener('openclip:templates-changed', load); };
  }, [templateId]);
  return clipLook(templateId, saved);
}
