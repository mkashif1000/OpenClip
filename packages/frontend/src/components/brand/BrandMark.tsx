/**
 * OpenClip mark: a vertical 9:16 clip with a caption bar — the product's
 * output in one glyph. Sized via className like a Lucide icon.
 */
export function BrandMark({ className = 'w-5 h-5' }: { className?: string; cutoutColor?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true" focusable="false">
      <rect width="40" height="40" rx="10" fill="#FFD43B" />
      <rect x="12.5" y="5" width="15" height="30" rx="3.5" fill="#15131F" />
      <rect x="15" y="24" width="10" height="3.2" rx="1.6" fill="#FFD43B" />
    </svg>
  );
}
