import { Gauge, Loader2 } from 'lucide-react';
import { useProxyStore } from '@/services/previewProxy';
import { cn } from '@/lib/cn';

/** CapCut-style preview quality: a light copy for smooth playback, or the original. Exports are always full quality. */
export function PreviewQualityToggle({ making, smooth, failed, className }: { making: number | null; smooth: boolean; failed?: boolean; className?: string }) {
  const quality = useProxyStore((s) => s.quality);
  const setQuality = useProxyStore((s) => s.setQuality);
  const on = quality === 'smooth';
  return (
    <button type="button" onClick={() => setQuality(on ? 'full' : 'smooth')} aria-pressed={on}
      title={on ? 'Smooth preview: a lighter copy so playback and jumps never stall. Exports always use the original. Click for full quality.'
        : 'Full quality preview: plays the original file (can stutter on long or 4K videos). Click for smooth.'}
      className={cn('inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-text ring-1 ring-white/[0.08] hover:bg-white/[0.08]', className)}>
      {making != null ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Gauge className={cn('h-3.5 w-3.5', on && smooth && 'text-success')} />}
      <span className="text-text-muted">Preview</span>
      <span>{!on ? 'Full quality' : making != null ? `Smoothing ${making}%` : smooth ? 'Smooth' : failed ? 'Full (smooth copy failed)' : 'Smooth…'}</span>
    </button>
  );
}
