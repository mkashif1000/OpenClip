import type { SubtitleEntry } from '../types/index.js';
import { timeToSeconds } from './srt.js';

/** Accept a timestamp as seconds (number or numeric string) or "MM:SS"/"HH:MM:SS". */
function toSeconds(v: unknown): number {
  if (v == null) return NaN;
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  const s = String(v).trim();
  if (s === '') return NaN;
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s); // plain seconds
  if (s.includes(':')) return timeToSeconds(s);       // MM:SS / HH:MM:SS
  const n = parseFloat(s);
  return isNaN(n) ? NaN : n;
}

/**
 * Parse AI-suggested B-roll cues. Accepts
 *   [{ "at": "MM:SS", "query": "city skyline" }, …]
 * plus aliases (time/start/timestamp, search/keywords/term) and bare strings
 * (spread evenly through the clip). Times may be absolute ("12:34") or, if
 * they fall before the clip, relative offsets from the clip start.
 */
function parseBrollCues(raw: unknown, clipStart: number, clipEnd: number) {
  const out: Array<{ at: number; query: string; duration?: number }> = [];
  if (!Array.isArray(raw)) return out;
  const clipDur = clipEnd - clipStart;
  raw.forEach((cue, i) => {
    let query = '';
    let at = NaN;
    let duration: number | undefined;
    if (typeof cue === 'string') {
      query = cue;
    } else if (cue && typeof cue === 'object') {
      const c = cue as Record<string, unknown>;
      const q = firstDefined(c.query, c.search, c.keywords, c.term, c.terms, c.visual, c.description);
      query = Array.isArray(q) ? q.join(' ') : String(q ?? '');
      at = toSeconds(firstDefined(c.at, c.time, c.start, c.timestamp, c.from));
      const d = toSeconds(firstDefined(c.duration, c.length));
      if (isFinite(d) && d > 0) duration = Math.min(8, Math.max(1.5, d));
    }
    query = query.replace(/["'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!query) return;
    if (!isFinite(at)) at = clipStart + (clipDur * (i + 1)) / (raw.length + 1);
    else if (at < clipStart - 1 && at <= clipDur) at = clipStart + at; // relative offset
    if (at < clipStart || at >= clipEnd - 1) return;
    out.push({ at, query, ...(duration ? { duration } : {}) });
  });
  return out.sort((a, b) => a.at - b.at);
}

function firstDefined<T>(...vals: T[]): T | undefined {
  for (const v of vals) if (v !== undefined && v !== null) return v;
  return undefined;
}

/**
 * Load clips from a JSON definition. Tolerant of common shapes:
 *  - a bare array, or an object wrapping the array under
 *    clips / segments / data / results / items
 *  - field aliases: start_time|start|startTime|from|begin, end_time|end|endTime|to,
 *    viral_chance_score|score|viral_score, title|name, text|preview|description
 *  - timestamps as seconds (number/string) or "MM:SS" / "HH:MM:SS"
 */
export function loadClipsFromJson(
  jsonData: unknown,
  allEntries: SubtitleEntry[]
) {
  let items: any[] = [];
  if (Array.isArray(jsonData)) {
    items = jsonData;
  } else if (jsonData && typeof jsonData === 'object') {
    const o = jsonData as Record<string, unknown>;
    const wrapped = o.clips ?? o.segments ?? o.data ?? o.results ?? o.items;
    if (Array.isArray(wrapped)) items = wrapped;
  }

  const clips: Array<{
    id: number; start: number; end: number; duration: number;
    score: number; title: string; preview: string; entries: SubtitleEntry[];
    reason: string;
    broll: Array<{ at: number; query: string; duration?: number }>;
  }> = [];

  let idx = 0;
  for (const item of items) {
    idx++;
    if (!item || typeof item !== 'object') continue;

    const startSec = toSeconds(firstDefined(item.start_time, item.start, item.startTime, item.from, item.begin));
    const endSec = toSeconds(firstDefined(item.end_time, item.end, item.endTime, item.to));
    if (!isFinite(startSec) || !isFinite(endSec)) continue;
    const duration = endSec - startSec;
    if (duration <= 0) continue;

    const window = allEntries.filter(e =>
      timeToSeconds(e.start) >= startSec - 0.5 &&
      timeToSeconds(e.end) <= endSec + 0.5
    );

    const scoreRaw = firstDefined(item.viral_chance_score, item.score, item.viral_score, 0);
    const score = parseInt(String(scoreRaw), 10) || 0;

    clips.push({
      id: typeof item.id === 'number' ? item.id : idx,
      start: startSec,
      end: endSec,
      duration,
      score,
      title: String(firstDefined(item.title, item.name, '') ?? ''),
      preview: (String(firstDefined(item.text, item.preview, item.description, '') ?? '')
        || window.map((e) => e.text).join(' ')).replace(/\s+/g, ' ').trim().slice(0, 120),
      entries: window,
      reason: String(firstDefined(item.reason, item.why, '') ?? '').slice(0, 240),
      broll: parseBrollCues(firstDefined(item.broll, item.b_roll, item.brolls, item.visuals), startSec, endSec),
    });
  }

  clips.sort((a, b) => a.start - b.start);
  return clips;
}
