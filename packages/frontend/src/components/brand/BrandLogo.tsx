import { BrandMark } from './BrandMark';
import { cn } from '@/lib/cn';

/** Shared lockup for landing and workspace navigation; the parent owns the link. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap text-left select-none', className)}>
      <BrandMark className="h-8 w-8 shrink-0" />
      <span className="font-display text-[17px] leading-none text-text">OpenClip</span>
    </span>
  );
}
