import { useStyleStore } from '@/stores/styleStore';
import { cn } from '@/lib/cn';
import { SAFE_PLATFORMS, type SafePlatform } from './PlatformOverlay';
import type { ExportSettings } from '@/types';

/** The platform whose interface is drawn over the preview (old on/off setting maps to TikTok). */
export function safePlatformOf(exp: ExportSettings): SafePlatform {
  return exp.safe_zone ?? (exp.show_safe_zones ? 'tiktok' : 'none');
}

/** Compact None / TikTok / Reels / Shorts switch for previews. Preview only; never exported. */
export function SafeAreaPicker({ className }: { className?: string }) {
  const exp = useStyleStore((s) => s.styles.export);
  const setExportSettings = useStyleStore((s) => s.setExportSettings);
  const value = safePlatformOf(exp);
  return (
    <div role="radiogroup" aria-label="Show an app's interface over the preview" title="Shaded: outside each app’s ad safe-zone template (1080×1920). Preview only, never exported."
      className={cn('flex items-center rounded-lg bg-black/25 p-0.5 text-xs ring-1 ring-white/[0.08]', className)}>
      <span className="px-2 text-text-dim">Safe area</span>
      {SAFE_PLATFORMS.map((p) => (
        <button key={p.value} type="button" role="radio" aria-checked={value === p.value}
          onClick={() => setExportSettings({ safe_zone: p.value, show_safe_zones: p.value !== 'none' })}
          className={cn('rounded-md px-2 py-1 font-medium', value === p.value ? 'bg-white text-black' : 'text-text-muted hover:text-text')}>
          {p.label}
        </button>
      ))}
    </div>
  );
}
