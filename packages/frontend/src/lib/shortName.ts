/** Shortens a name at a word break, with an ellipsis, instead of cutting a word in half. */
export function shortName(name: string, max: number): string {
  const s = name.trim().replace(/\s+/g, ' ');
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:–—-]+$/, '')}…`;
}

/**
 * A project name for display. Older projects were cut at a fixed length
 * (40, 48 or 80 characters), which can end in half a word: tidy those.
 */
export function projectTitle(name: string): string {
  const s = name.trim();
  if ([40, 48, 80].includes(s.length) && !/[.!?)…]$/.test(s)) {
    const at = s.lastIndexOf(' ');
    if (at > s.length * 0.6) return `${s.slice(0, at).replace(/[\s,.;:–—-]+$/, '')}…`;
  }
  return s;
}
