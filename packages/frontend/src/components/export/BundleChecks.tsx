import { useStyleStore } from '@/stores/styleStore';
import { cn } from '@/lib/cn';

/**
 * What goes into a download besides the video: thumbnails and caption text
 * files. Saved in the export settings, so a brand kit remembers them.
 */
export function BundleChecks({ className, stacked, label = 'Add to downloads' }: { className?: string; stacked?: boolean; label?: string | null }) {
  const exp = useStyleStore((s) => s.styles.export);
  const set = useStyleStore((s) => s.setExportSettings);
  const files = exp.caption_files ?? {};
  const setFiles = (p: { each?: boolean; batch?: boolean }) => {
    const n = { ...files, ...p };
    set({ caption_files: n.each || n.batch ? { each: n.each || undefined, batch: n.batch || undefined } : undefined });
  };
  const box = (on: boolean, onChange: (v: boolean) => void, text: string, hint?: string) => (
    <label className={cn('flex cursor-pointer items-center gap-2 text-[13px] text-text-muted hover:text-text', stacked ? 'min-h-8' : 'h-9 rounded-lg px-2 hover:bg-white/[0.04]')} title={hint}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--color-accent)]" />
      {text}
    </label>
  );
  return (
    <div role="group" aria-label={label ?? 'Add to downloads'} className={cn(stacked ? 'space-y-0.5' : 'flex flex-wrap items-center gap-x-1', className)}>
      {label && <span className={cn('text-xs text-text-dim', stacked ? 'mb-1 block' : 'pl-1 pr-0.5')}>{label}:</span>}
      {box(!!exp.thumbnail_auto, (v) => set({ thumbnail_auto: v || undefined }), 'Thumbnails', 'A thumbnail for each clip, in the brand kit’s design')}
      {box(!!files.each, (v) => setFiles({ each: v }), 'Caption file for each clip', 'A .txt per clip: title, post caption, hashtags and what is said')}
      {box(!!files.batch, (v) => setFiles({ batch: v }), 'One caption file for all clips', 'One .txt with every clip, numbered, with a list of contents')}
    </div>
  );
}
