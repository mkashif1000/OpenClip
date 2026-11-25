/**
 * Word fixes: names and terms the transcript keeps getting wrong
 * ("open clip" → "OpenClip"). Whole-word, case-insensitive replacements,
 * applied after transcription and on request to an existing project.
 */

const KEY = 'openclip_word_fixes';

export interface WordFix { from: string; to: string }

export function loadWordFixes(): WordFix[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]') as WordFix[];
    return list.filter((f) => f && typeof f.from === 'string' && typeof f.to === 'string' && f.from.trim());
  } catch { return []; }
}

export function saveWordFixes(list: WordFix[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list.filter((f) => f.from.trim()))); } catch { /* storage full */ }
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Apply every fix to a piece of text (longest phrases first). */
export function applyWordFixes(text: string, fixes: WordFix[] = loadWordFixes()): string {
  let out = text;
  for (const f of [...fixes].sort((a, b) => b.from.length - a.from.length)) {
    if (!f.from.trim()) continue;
    const pattern = f.from.trim().split(/\s+/).map(esc).join('\\s+');
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'giu'), f.to.trim());
  }
  return out;
}
