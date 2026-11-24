/**
 * One word timeline for every feature that needs it (transcript editor,
 * silence/filler remover, B-roll placement, live preview skipping).
 *
 * Whisper / AssemblyAI give real word timestamps. When the user only uploaded
 * an SRT we derive approximate word timings by spreading each subtitle line's
 * duration across its words (weighted by length). That is accurate enough to
 * remove dead air between lines and filler words, so these features no longer
 * silently switch off for SRT-only projects.
 */

import type { Project } from '@/types';
import type { WhisperWord } from './whisperService';

export type WordSource = 'words' | 'subtitles';

export interface WordTimeline {
  words: WhisperWord[];
  source: WordSource;
}

const cache = new Map<string, Promise<WordTimeline | null>>();

function keyFor(project: Project): string | null {
  if (project.whisper_words) return `w:${project.whisper_words}`;
  if (project.srt_file?.path) return `s:${project.srt_file.path}`;
  return null;
}

/** Load (and memoize) the best available word timeline for a project. */
export function loadProjectWords(project: Project | null | undefined): Promise<WordTimeline | null> {
  if (!project) return Promise.resolve(null);
  const key = keyFor(project);
  if (!key) return Promise.resolve(null);
  let p = cache.get(key);
  if (!p) {
    p = (async () => {
      const { opfsReadFile } = await import('./opfs');
      if (project.whisper_words) {
        try {
          const f = await opfsReadFile(project.whisper_words);
          const data = JSON.parse(await f.text()) as WhisperWord[];
          if (Array.isArray(data) && data.length) {
            return { words: data.slice().sort((a, b) => a.t0 - b.t0), source: 'words' as const };
          }
        } catch { /* fall through to subtitles */ }
      }
      if (project.srt_file?.path) {
        const { readSrtEntries } = await import('./clipDetector');
        const { timeToSeconds } = await import('@viral-clipper/shared/utils');
        const entries = await readSrtEntries(project.srt_file.path);
        const words = wordsFromSubtitles(entries.map((e) => ({
          start: timeToSeconds(e.start), end: timeToSeconds(e.end), text: e.text,
        })));
        return words.length ? { words, source: 'subtitles' as const } : null;
      }
      return null;
    })().catch(() => null);
    cache.set(key, p);
    // Failed loads shouldn't stick forever.
    void p.then((r) => { if (!r) cache.delete(key); });
  }
  return p;
}

/** Spread each subtitle line across its words, weighted by word length. */
export function wordsFromSubtitles(lines: Array<{ start: number; end: number; text: string }>): WhisperWord[] {
  const out: WhisperWord[] = [];
  for (const line of lines) {
    const tokens = line.text.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean);
    const dur = line.end - line.start;
    if (!tokens.length || !(dur > 0)) continue;
    const weights = tokens.map((t) => Math.max(1, t.replace(/[^\p{L}\p{N}]/gu, '').length) + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let t = line.start;
    for (let i = 0; i < tokens.length; i++) {
      const span = (weights[i] / total) * dur;
      out.push({ t0: t, t1: t + span * 0.92, text: tokens[i] });
      t += span;
    }
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

/** Drop memoized timelines (call after a transcript is regenerated in place). */
export function clearWordTimelineCache(): void {
  cache.clear();
}
