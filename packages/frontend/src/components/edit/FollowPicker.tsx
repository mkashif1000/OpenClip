import { useEffect, useRef, useState } from 'react';
import { Crosshair, Loader2, X } from 'lucide-react';
import type { ClipData, ClipEdits } from '@/types';

type Box = { x: number; y: number; w: number; h: number };

/**
 * Pick what the framing follows: the full source frame at the playhead is
 * shown, you drag a box around the subject (a person, a car, a game
 * character), and it's tracked through the clip.
 */
export function FollowPicker({ clip, videoOpfsId, at, onClose, updateEdits }: {
  clip: ClipData; videoOpfsId: string; at: number; onClose: () => void;
  updateEdits: (patch: Partial<ClipEdits>) => Promise<void> | void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState<Box | null>(clip.edits?.follow && Math.abs(clip.edits.follow.at - at) < 0.05 ? clip.edits.follow.box : null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const drag = useRef<{ x0: number; y0: number } | null>(null);

  // The full source frame at the playhead.
  useEffect(() => {
    let url = '';
    let live = true;
    void (async () => {
      try {
        const { opfsGetBlobUrl } = await import('@/services/opfs');
        url = await opfsGetBlobUrl(videoOpfsId);
        const v = document.createElement('video');
        v.muted = true; v.preload = 'auto'; v.src = url;
        await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('load')); });
        await new Promise<void>((res) => { v.onseeked = () => res(); v.currentTime = Math.max(0, at); });
        const c = canvasRef.current;
        if (!c || !live) return;
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext('2d')!.drawImage(v, 0, 0);
        setReady(true);
      } catch { if (live) setError('Couldn’t show this frame.'); }
      finally { if (url) URL.revokeObjectURL(url); }
    })();
    return () => { live = false; abortRef.current?.abort(); };
  }, [videoOpfsId, at]);

  const toFrac = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const run = async () => {
    if (!box) return;
    setError(null); setBusy(0);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const { trackTarget } = await import('@/services/targetTracker');
      const { path, found } = await trackTarget({ videoOpfsId, startSec: clip.start_time, endSec: clip.end_time, at, box, signal: ctrl.signal, onProgress: setBusy });
      await updateEdits({ follow: { at, box, path, found }, frameFocus: undefined });
      onClose();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') { console.warn('Tracking failed:', err); setError('Tracking didn’t work on this video. Try a bigger box around something with clear detail.'); }
    } finally { setBusy(null); abortRef.current = null; }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label="Pick what to follow">
      <div className="w-full max-w-3xl space-y-3 rounded-2xl bg-[#16181d] p-4 ring-1 ring-white/10">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-text">Follow something</p>
            <p className="text-xs text-text-muted">Drag a box around what the frame should follow: a person, a car, your character in a game. Move the playhead first to pick a clear moment.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1 text-text-muted hover:bg-white/10 hover:text-text"><X className="h-4 w-4" /></button>
        </div>
        <div ref={wrapRef} className="relative mx-auto w-fit max-w-full select-none" style={{ touchAction: 'none' }}>
          <canvas ref={canvasRef} className="block max-h-[60vh] max-w-full cursor-crosshair rounded-lg bg-black"
            onPointerDown={(e) => { if (busy != null) return; const p = toFrac(e); drag.current = { x0: p.x, y0: p.y }; setBox({ x: p.x, y: p.y, w: 0, h: 0 }); (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (!drag.current) return; const p = toFrac(e); const { x0, y0 } = drag.current; setBox({ x: Math.min(x0, p.x), y: Math.min(y0, p.y), w: Math.abs(p.x - x0), h: Math.abs(p.y - y0) }); }}
            onPointerUp={() => { drag.current = null; setBox((b) => (b && (b.w < 0.02 || b.h < 0.02) ? { x: Math.max(0, b.x - 0.06), y: Math.max(0, b.y - 0.08), w: 0.12, h: 0.16 } : b)); }}
          />
          {!ready && !error && <div className="absolute inset-0 flex items-center justify-center text-xs text-text-muted"><Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> Loading the frame…</div>}
          {box && box.w > 0 && (
            <div className="pointer-events-none absolute border-2 border-accent shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
              style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />
          )}
        </div>
        {error && <p role="alert" className="text-xs text-error">{error}</p>}
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-text-dim">{busy != null ? `Following it through the clip… ${Math.round(busy * 100)}%` : box ? 'Tap Follow it. You can draw again to change the box.' : 'Tip: a box a bit bigger than the subject tracks best.'}</p>
          <div className="flex gap-2">
            {busy != null
              ? <button type="button" onClick={() => abortRef.current?.abort()} className="rounded-lg px-3 py-1.5 text-xs text-text-muted ring-1 ring-white/15 hover:text-text">Stop</button>
              : <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-xs text-text-muted ring-1 ring-white/15 hover:text-text">Cancel</button>}
            <button type="button" disabled={!box || !box.w || busy != null || !ready} onClick={() => void run()}
              className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-40">
              {busy != null ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />} Follow it
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
