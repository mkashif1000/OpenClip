/**
 * Auto edit: turn a whole talking video into an edit, with no clip-finding step.
 * The AI picks the parts worth keeping for a shorter cut (in order, joined
 * with cuts); everything else (cleanup, captions, B-roll) uses the existing tools.
 */
import { timeToSeconds } from '@viral-clipper/shared/utils';

export type AutoLength = 'full' | 'cut' | 'highlight';
export const AUTO_LENGTHS: Record<Exclude<AutoLength, 'full'>, { min: number; max: number; label: string }> = {
  cut: { min: 180, max: 300, label: '3–5 min cut' },
  highlight: { min: 60, max: 90, label: '60–90 s highlight' },
};

const toSec = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v !== 'string') return null;
  const parts = v.trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((a, n) => a * 60 + n, 0);
};

/** Ask the AI which parts to keep. Returns parts snapped to whole subtitle lines, in order. */
export async function planShorterCut(opts: {
  srtFileId: string; length: Exclude<AutoLength, 'full'>; extra?: string; signal?: AbortSignal;
  onStatus?: (s: string) => void;
}): Promise<{ title: string; keeps: Array<{ start: number; end: number }> }> {
  const { srtFileId, length, extra, signal, onStatus } = opts;
  const target = AUTO_LENGTHS[length];
  const [{ buildTranscriptForPrompt, readSrtEntries }, { chat }] = await Promise.all([import('./clipDetector'), import('./openRouter')]);
  const { text } = await buildTranscriptForPrompt(srtFileId);
  const entries = (await readSrtEntries(srtFileId)).map((e) => ({ s: timeToSeconds(e.start), e: timeToSeconds(e.end) }));
  if (!entries.length) throw new Error('The transcript is empty.');
  onStatus?.('The AI is choosing the best parts…');
  const prompt = [
    `Below is the timestamped transcript of a video. Make a ${target.label} edit of it: pick the parts worth keeping so the result is between ${target.min} and ${target.max} seconds in total.`,
    'Rules:',
    '- Keep the parts in their original order. Each part is a complete thought (whole sentences), at least 4 seconds long.',
    '- The first part must be a strong hook that makes people keep watching.',
    '- Skip intros, sponsor reads, repetition, tangents and small talk. End on a satisfying line.',
    '- Use the [mm:ss] times from the transcript.',
    extra ? `- Also: ${extra}` : '',
    'Reply with JSON only, no other text: {"title": "a short catchy title", "parts": [{"start": "mm:ss", "end": "mm:ss"}]}',
    '',
    'Transcript:',
    text,
  ].filter(Boolean).join('\n');
  const { text: reply } = await chat([{ role: 'user', content: prompt }], { signal, temperature: 0.3, maxTokens: 2000 });
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
  let data: { title?: string; parts?: Array<{ start: unknown; end: unknown }> };
  try { data = JSON.parse(json); } catch { throw new Error('The AI reply couldn’t be read. Try again.'); }
  // Snap to whole subtitle lines so no word is cut in half.
  const snapStart = (t: number) => entries.reduce((best, x) => (Math.abs(x.s - t) < Math.abs(best - t) ? x.s : best), entries[0].s);
  const snapEnd = (t: number) => entries.reduce((best, x) => (Math.abs(x.e - t) < Math.abs(best - t) ? x.e : best), entries[entries.length - 1].e);
  const keeps = (data.parts ?? [])
    .map((p) => ({ s: toSec(p.start), e: toSec(p.end) }))
    .filter((p): p is { s: number; e: number } => p.s != null && p.e != null && p.e > p.s)
    .map((p) => ({ start: snapStart(p.s), end: snapEnd(p.e) }))
    .filter((p) => p.end - p.start >= 1)
    .sort((a, b) => a.start - b.start);
  // Merge overlaps and parts a breath apart.
  const merged: Array<{ start: number; end: number }> = [];
  for (const k of keeps) {
    const last = merged[merged.length - 1];
    if (last && k.start <= last.end + 0.4) last.end = Math.max(last.end, k.end);
    else merged.push({ ...k });
  }
  if (!merged.length) throw new Error('The AI didn’t pick any parts. Try again.');
  return { title: (data.title || '').trim().slice(0, 80), keeps: merged };
}

/** The gaps between kept parts, as cut ranges. */
export function gapsBetween(keeps: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (let i = 1; i < keeps.length; i++) if (keeps[i].start - keeps[i - 1].end > 0.05) out.push({ start: keeps[i - 1].end, end: keeps[i].start });
  return out;
}
