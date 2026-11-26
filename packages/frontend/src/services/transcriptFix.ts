/**
 * Correct the transcript text without touching the audio: fix one misheard
 * word, or find and replace everywhere (names, brands). Updates the word
 * timeline (transcript, word-by-word captions) and every clip's caption
 * lines, so the fix shows everywhere at once.
 */

import type { ClipData, Project } from '@/types';
import type { WhisperWord } from './whisperService';
import { replaceWords } from '@/lib/transcriptEdit';
import { timeToSeconds } from '@viral-clipper/shared/utils';

const clean = (s: string) => s.toLocaleLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

/** Apply a fix to a word list. Multi-word finds ("open clip") merge into one word. */
export function fixWords(words: WhisperWord[], fix: { from: string; to: string; t0?: number }): WhisperWord[] {
  const find = fix.from.trim().split(/\s+/).map(clean).filter(Boolean);
  if (!find.length) return words;
  const out: WhisperWord[] = [];
  for (let i = 0; i < words.length; i++) {
    const here = fix.t0 == null || Math.abs(words[i].t0 - fix.t0) < 0.02;
    const match = here && find.every((f, k) => words[i + k] && clean(words[i + k].text) === f);
    if (!match) { out.push(words[i]); continue; }
    const last = words[i + find.length - 1];
    const lead = words[i].text.match(/^\s*/)?.[0] ?? '';
    const trail = last.text.trim().match(/[^\p{L}\p{N}']+$/u)?.[0] ?? '';
    out.push({ ...words[i], t1: last.t1, text: `${lead}${fix.to.trim()}${trail}` });
    i += find.length - 1;
  }
  return out;
}

export async function correctTranscript(project: Project, clips: ClipData[], fix: { from: string; to: string; t0?: number }, updateClip: (id: string, data: Partial<ClipData>) => Promise<void>): Promise<WhisperWord[] | null> {
  let words: WhisperWord[] | null = null;
  if (project.whisper_words) {
    const { opfsReadFile, opfsWriteBytes } = await import('./opfs');
    const all = JSON.parse(await (await opfsReadFile(project.whisper_words)).text()) as WhisperWord[];
    words = fixWords(all, fix);
    await opfsWriteBytes(project.whisper_words, new TextEncoder().encode(JSON.stringify(words)));
    (await import('./wordTimeline')).clearWordTimelineCache();
  }
  for (const c of clips) {
    let changed = false;
    const entries = c.entries.map((e) => {
      if (fix.t0 != null && !(fix.t0 >= timeToSeconds(e.start) - 0.05 && fix.t0 <= timeToSeconds(e.end) + 0.05)) return e;
      const text = replaceWords(e.text, fix.from, fix.to, fix.t0 != null);
      if (text === e.text) return e;
      changed = true;
      return { ...e, text };
    });
    if (changed) await updateClip(c.clip_id, { entries });
  }
  return words;
}
