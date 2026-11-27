import { useEffect, useRef, useState } from 'react';
import { useProjectStore } from '@/stores/projectStore';
import { ensureClipProxy, proxyCovers, useProxyStore } from '@/services/previewProxy';
import type { ClipData } from '@/types';

/**
 * What the preview should play for this clip: its smooth copy when ready
 * (with the copy's start, so video layers line up), else the original.
 */
export function usePreviewSource(clip: ClipData | null): { opfsId: string | null; offsetSec: number; smooth: boolean; making: number | null; failed: boolean } {
  const project = useProjectStore((s) => s.currentProject);
  const quality = useProxyStore((s) => s.quality);
  const k = project && clip ? `${project.project_id}:${clip.clip_id}` : '';
  const rec = useProxyStore((s) => (k ? s.records[k] : undefined));
  const status = useProxyStore((s) => (k ? s.status[k] : undefined));
  const source = project?.video_file?.path ?? null;
  const covers = !!clip && !!source && proxyCovers(rec, clip, source);

  // Make the copy after the clip settles (trimming changes its range).
  useEffect(() => {
    if (quality !== 'smooth' || !project || !clip || covers) return;
    const t = setTimeout(() => ensureClipProxy(project, clip), 900);
    return () => clearTimeout(t);
  }, [quality, project?.project_id, clip?.clip_id, clip?.start_time, clip?.end_time, covers]); // eslint-disable-line react-hooks/exhaustive-deps

  if (quality === 'smooth' && covers) return { opfsId: rec!.id, offsetSec: rec!.start, smooth: true, making: null, failed: false };
  return { opfsId: source, offsetSec: 0, smooth: false, making: quality === 'smooth' && status?.s === 'making' ? status.pct ?? 0 : null, failed: status?.s === 'failed' };
}

/**
 * The blob URL for a preview source, swapped only once the new one is ready
 * (so the player isn't torn down), together with that file's offset.
 */
export function usePreviewMedia(src: { opfsId: string | null; offsetSec: number }): { url: string | null; offsetSec: number } {
  const [cur, setCur] = useState<{ url: string | null; offsetSec: number; id: string | null }>({ url: null, offsetSec: 0, id: null });
  useEffect(() => {
    if (!src.opfsId) { setCur({ url: null, offsetSec: 0, id: null }); return; }
    if (src.opfsId === cur.id) return;
    let cancelled = false;
    void import('@/services/opfs').then((o) => o.opfsGetBlobUrl(src.opfsId!)).then((url) => {
      if (cancelled) { URL.revokeObjectURL(url); return; }
      setCur((prev) => {
        if (prev.url) window.setTimeout(() => URL.revokeObjectURL(prev.url!), 5000); // let the old video let go first
        return { url, offsetSec: src.offsetSec, id: src.opfsId };
      });
    }).catch(() => { if (!cancelled) setCur({ url: null, offsetSec: 0, id: null }); });
    return () => { cancelled = true; };
  }, [src.opfsId]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = useRef<string | null>(null);
  last.current = cur.url;
  useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);
  return { url: cur.url, offsetSec: cur.offsetSec };
}
