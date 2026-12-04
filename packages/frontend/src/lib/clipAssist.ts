/**
 * Helpers around the clip-finding prompt that work the same with copy and
 * paste (any free chatbot) or with an optional OpenRouter key:
 *
 *  - Topics first: a small prompt that lists the video's chapters, so the
 *    clip prompt can look only inside the ones you tick (and stays short).
 *  - Retry with feedback: a follow-up for the same chat ("shorter", "more
 *    like clip 3"), or a standalone prompt when that chat is gone.
 *  - Taste note: what your past keeps, trims and deletes say you like.
 */

export interface Topic { start: number; end: number; title: string }

const stamp = (sec: number) => {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`;
};

export function stampToSec(v: unknown): number {
  if (typeof v === 'number') return v;
  const p = String(v ?? '').trim().replace(',', '.').split(':').map(Number);
  if (p.some((n) => !Number.isFinite(n))) return NaN;
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : p[0];
}

export function buildTopicsPrompt(transcript: string): string {
  return `Split this video transcript into its main topics or chapters, in order. Aim for 4–15 topics depending on length; each should be at least a minute unless the video is short.

Reply with ONLY a raw JSON array, no markdown or extra text:
[
  { "start": "MM:SS", "end": "MM:SS", "title": "3–8 word topic title" }
]
Use timestamps copied from the transcript. Topics must not overlap and should cover the whole video.

Transcript:
${transcript}`;
}

/** Lenient parser for the topics reply (code fences and chatter are fine). */
export function parseTopics(text: string): Topic[] {
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return [];
  let raw: unknown;
  try { raw = JSON.parse(m[0]); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  const out: Topic[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const start = stampToSec(o.start ?? o.start_time ?? o.from);
    const end = stampToSec(o.end ?? o.end_time ?? o.to);
    const title = String(o.title ?? o.topic ?? o.name ?? '').trim().slice(0, 80);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && title) out.push({ start, end, title });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Keep only transcript lines ("[MM:SS] …") inside the chosen topics. */
export function filterTranscript(transcript: string, ranges: Array<{ start: number; end: number }>): string {
  if (!ranges.length) return transcript;
  return transcript.split('\n').filter((line) => {
    const t = stampToSec(line.match(/^\[([\d:]+)\]/)?.[1]);
    return Number.isFinite(t) && ranges.some((r) => t >= r.start - 1 && t < r.end + 1);
  }).join('\n');
}

export const RETRY_CHIPS: Array<{ id: string; label: string; text: string }> = [
  { id: 'shorter', label: 'Shorter', text: 'Make every clip shorter and tighter: cut slow openings and end right on the payoff.' },
  { id: 'longer', label: 'Longer', text: 'Make the clips longer so each one includes its full context and payoff.' },
  { id: 'intro', label: 'Skip the intro', text: 'Ignore the intro, greetings and sponsor reads. Pick nothing from the first minutes of small talk.' },
  { id: 'different', label: 'Different moments', text: 'Pick different moments from the ones you already chose. Do not repeat any of them.' },
  { id: 'funnier', label: 'Funnier', text: 'Favor the funniest moments: jokes, banter, reactions.' },
  { id: 'hooks', label: 'Stronger hooks', text: 'Only pick clips whose first sentence grabs attention immediately (a bold claim, a question or a surprising fact).' },
];

export function moreLikeText(n: number, title: string): string {
  return `Find more clips like clip ${n} ("${title}"): the same kind of moment, energy and topic.`;
}

/** Follow-up for the same chat: the chatbot still has the transcript. */
export function buildRetryMessage(feedback: string[]): string {
  return `Revise your clip list based on this feedback:
${feedback.map((f) => `- ${f}`).join('\n')}

Keep every rule from before. Reply with ONLY the full JSON array in exactly the same format as before (no markdown, no extra text).`;
}

/** Extra instructions for a fresh prompt when the old chat is gone. */
export function retryAsExtra(feedback: string[], previous: Array<{ start: number; end: number; title: string }>): string {
  const prev = previous.length
    ? `\nYou suggested these clips before:\n${previous.map((c, i) => `${i + 1}. ${stamp(c.start)}–${stamp(c.end)} ${c.title}`).join('\n')}\n`
    : '';
  return `${prev}Feedback on those suggestions:\n${feedback.map((f) => `- ${f}`).join('\n')}`;
}

// ─── Taste: learn from what you keep, trim and delete ──────────────────

export interface TasteStats {
  kept: number;          // clips exported
  deleted: number;
  keptSec: number;       // total length of exported clips
  deletedSec: number;
  trimDeltaSec: number;  // sum of (new length − AI length) over trimmed clips
  trims: number;
  goals: Record<string, number>;
  deletedEarly: number;  // deleted clips from the first 10 % of the video
}

const TASTE_KEY = 'openclip_taste_v1';
export const EMPTY_TASTE: TasteStats = { kept: 0, deleted: 0, keptSec: 0, deletedSec: 0, trimDeltaSec: 0, trims: 0, goals: {}, deletedEarly: 0 };

export function loadTaste(): TasteStats {
  try { return { ...EMPTY_TASTE, ...(JSON.parse(localStorage.getItem(TASTE_KEY) || '{}') as Partial<TasteStats>) }; }
  catch { return { ...EMPTY_TASTE }; }
}
export function saveTaste(t: TasteStats): void {
  try { localStorage.setItem(TASTE_KEY, JSON.stringify(t)); } catch { /* storage full */ }
}
export function recordTaste(patch: (t: TasteStats) => void): void {
  const t = loadTaste();
  patch(t);
  saveTaste(t);
}
export function clearTaste(): void { try { localStorage.removeItem(TASTE_KEY); } catch { /* ignore */ } }

/** A short plain-English note for the prompt, or '' until there's enough signal. */
export function tasteNote(t: TasteStats): string {
  const lines: string[] = [];
  if (t.kept >= 3) {
    const avg = Math.round(t.keptSec / t.kept);
    lines.push(`Clips this creator kept and exported average about ${avg} seconds.`);
  }
  if (t.trims >= 3) {
    const d = Math.round(t.trimDeltaSec / t.trims);
    if (d <= -3) lines.push(`They usually shorten suggested clips by about ${-d} seconds, so start later and end sooner.`);
    else if (d >= 3) lines.push(`They usually lengthen suggested clips by about ${d} seconds, so include more context.`);
  }
  if (t.deleted >= 3 && t.deleted > t.kept) lines.push('They delete many suggestions, so be pickier and prefer fewer, stronger clips.');
  if (t.deletedEarly >= 2) lines.push('They often delete clips from the start of videos (intros and small talk), so avoid those.');
  const fav = Object.entries(t.goals).sort((a, b) => b[1] - a[1])[0];
  if (fav && fav[1] >= 3 && fav[0] !== 'viral' && fav[0] !== 'auto' && !fav[0].startsWith('own_')) lines.push(`They most often clip: ${fav[0].replace('-', ' ')} videos.`);
  return lines.join(' ');
}

// ─── Long videos: split the transcript into parts ──────────────────────

export interface TranscriptPart { index: number; text: string; start: number; end: number; words: number }

/** About an hour of speech; longer transcripts are split for free chatbots. */
export const LONG_TRANSCRIPT_WORDS = 9000;

/** Split "[MM:SS] …" lines into parts of at most `maxWords`, at line boundaries. */
export function splitTranscript(transcript: string, maxWords = 8000): TranscriptPart[] {
  const lines = transcript.split('\n');
  const parts: TranscriptPart[] = [];
  let cur: string[] = [];
  let count = 0;
  const flush = () => {
    if (!cur.length) return;
    const times = cur.map((l) => stampToSec(l.match(/^\[([\d:]+)\]/)?.[1])).filter((t) => Number.isFinite(t));
    parts.push({ index: parts.length, text: cur.join('\n'), start: times[0] ?? 0, end: times[times.length - 1] ?? 0, words: count });
    cur = []; count = 0;
  };
  for (const line of lines) {
    const n = line.split(/\s+/).filter(Boolean).length;
    if (count + n > maxWords && cur.length) flush();
    cur.push(line); count += n;
  }
  flush();
  return parts;
}
