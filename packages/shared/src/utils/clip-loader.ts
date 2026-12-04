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
export function parseBrollCues(raw: unknown, clipStart: number, clipEnd: number) {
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

/** Words worth coloring in the captions: short, de-duplicated, lower-case. */
export function parseKeywords(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;]/) : [];
  const seen = new Set<string>();
  for (const k of list) {
    if (typeof k !== 'string') continue;
    const w = k.toLowerCase().replace(/[^\p{L}\p{N}'’ -]/gu, '').replace(/\s+/g, ' ').trim();
    if (w && w.length <= 30) seen.add(w);
    if (seen.size >= 12) break;
  }
  return [...seen];
}

/** Emoji cues: [{ "word": "money", "emoji": "💰" }] (also accepts { money: "💰" }). */
export function parseEmojis(raw: unknown): Array<{ word: string; emoji: string }> {
  const out: Array<{ word: string; emoji: string }> = [];
  const push = (word: unknown, emoji: unknown) => {
    if (typeof word !== 'string' || typeof emoji !== 'string') return;
    const w = word.toLowerCase().replace(/[^\p{L}\p{N}'’]/gu, '').trim();
    // Keep only emoji characters, so no stray text gets drawn.
    const e = [...emoji.trim()].filter((ch) => /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]/u.test(ch)).join('');
    if (w && e && e.length <= 16 && !out.some((x) => x.word === w)) out.push({ word: w, emoji: e });
  };
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object') {
        const o = item as Record<string, unknown>;
        push(firstDefined(o.word, o.keyword, o.text, o.trigger), firstDefined(o.emoji, o.icon));
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [w, e] of Object.entries(raw as Record<string, unknown>)) push(w, e);
  }
  return out.slice(0, 8);
}

/** "#money #mindset" or ["money", "#mindset"] → ["#money", "#mindset"] (max 8). */
export function parseHashtags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\s,]+/) : [];
  const out: string[] = [];
  for (const h of list) {
    if (typeof h !== 'string') continue;
    const tag = h.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '');
    if (tag && tag.length <= 40 && !out.includes(`#${tag}`)) out.push(`#${tag}`);
    if (out.length >= 8) break;
  }
  return out;
}

/** Comment-bait questions: a string or a list, cleaned to at most 3 short lines. */
export function parseQuestions(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|(?<=\?)\s+/) : [];
  return list.map((q) => String(q ?? '').replace(/^\s*[-*\d.)]+\s*/, '').replace(/\s+/g, ' ').trim()).filter((q) => q.length > 3).slice(0, 3).map((q) => q.slice(0, 160));
}

export interface ScoreBreakdown { hook?: number; flow?: number; value?: number; trend?: number }

/** Sub-scores 0–100 (a 0–10 scale is scaled up); missing or invalid ones are left out. */
export function parseScoreBreakdown(raw: unknown): ScoreBreakdown | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const nums: Partial<Record<keyof ScoreBreakdown, number>> = {};
  for (const key of ['hook', 'flow', 'value', 'trend'] as const) {
    const n = Number(o[key] ?? o[`${key}_score`]);
    if (Number.isFinite(n) && n >= 0) nums[key] = n;
  }
  const vals = Object.values(nums) as number[];
  if (!vals.length) return undefined;
  const tenScale = vals.every((v) => v <= 10);
  const out: ScoreBreakdown = {};
  for (const [k, v] of Object.entries(nums) as Array<[keyof ScoreBreakdown, number]>) {
    out[k] = Math.round(Math.min(100, tenScale ? v * 10 : v));
  }
  return out;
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
function parseSegments(raw: unknown): Array<{ start: number; end: number }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ start: number; end: number }> = [];
  for (const seg of raw) {
    if (!seg || typeof seg !== 'object') continue;
    const o = seg as Record<string, unknown>;
    const start = toSeconds(firstDefined(o.start_time, o.start, o.startTime, o.from, o.begin));
    const end = toSeconds(firstDefined(o.end_time, o.end, o.endTime, o.to));
    if (isFinite(start) && isFinite(end) && end - start >= 0.4) {
      out.push({ start, end });
    }
  }
  return out;
}

function parseHookClip(raw: unknown): { start: number; end: number; text?: string } | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const start = toSeconds(firstDefined(o.start_time, o.start, o.startTime, o.from, o.begin));
  const end = toSeconds(firstDefined(o.end_time, o.end, o.endTime, o.to));
  if (!isFinite(start) || !isFinite(end)) return undefined;
  const dur = end - start;
  if (dur < 0.5 || dur > 12) return undefined;
  const text = typeof o.text === 'string' ? o.text.replace(/\s+/g, ' ').trim().slice(0, 140) : undefined;
  return { start, end, ...(text ? { text } : {}) };
}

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
    /** The cues as the AI wrote them, to parse again if the clip's edges move. */
    brollRaw: unknown;
    keywords: string[];
    emojis: Array<{ word: string; emoji: string }>;
    scores?: ScoreBreakdown;
    description: string;
    hashtags: string[];
    hook: string;
    questions: string[];
    /** The background track the AI picked (a name from the list it was given). */
    music: string;
    /** Non-contiguous source sections stitched into one narrative clip. */
    segments?: Array<{ start: number; end: number }>;
    /** Auto Hook cold-open segment suggested by the AI. */
    hookClip?: { start: number; end: number; text?: string };
    /** The sentences the AI quoted as the clip's opening and its payoff. */
    hookLine: string;
    payoff: string;
  }> = [];

  let idx = 0;
  for (const item of items) {
    idx++;
    if (!item || typeof item !== 'object') continue;

    const parsedSegments = parseSegments(firstDefined(item.segments, item.sections, item.parts, item.ranges));
    const multi = parsedSegments.length >= 2 ? parsedSegments : undefined;

    let startSec = toSeconds(firstDefined(item.start_time, item.start, item.startTime, item.from, item.begin));
    let endSec = toSeconds(firstDefined(item.end_time, item.end, item.endTime, item.to));
    if (multi) {
      if (!isFinite(startSec)) startSec = Math.min(...multi.map((s) => s.start));
      if (!isFinite(endSec)) endSec = Math.max(...multi.map((s) => s.end));
    }
    if (!isFinite(startSec) || !isFinite(endSec)) continue;
    const duration = multi
      ? multi.reduce((sum, s) => sum + (s.end - s.start), 0)
      : endSec - startSec;
    // A one-line clip has the same start and end stamp (end = the last line's stamp);
    // the caller snaps it out to the line's real end.
    if (duration < 0 || (multi && duration <= 0)) continue;

    const window = multi
      ? (() => {
          const picked: SubtitleEntry[] = [];
          const seen = new Set<SubtitleEntry>();
          for (const seg of multi) {
            for (const e of allEntries) {
              if (seen.has(e)) continue;
              const es = timeToSeconds(e.start), ee = timeToSeconds(e.end);
              if (es >= seg.start - 0.5 && ee <= seg.end + 0.5) {
                seen.add(e);
                picked.push(e);
              }
            }
          }
          return picked;
        })()
      : allEntries.filter(e =>
          timeToSeconds(e.start) >= startSec - 0.5 &&
          timeToSeconds(e.end) <= endSec + 0.5
        );

    const hookClip = parseHookClip(firstDefined(item.hook_clip, item.auto_hook, item.cold_open, item.teaser));
    if (hookClip && !hookClip.text) {
      const hookText = allEntries
        .filter((e) => timeToSeconds(e.end) > hookClip.start + 0.1 && timeToSeconds(e.start) < hookClip.end - 0.1)
        .map((e) => e.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (hookText) hookClip.text = hookText.slice(0, 140);
    }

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
      brollRaw: firstDefined(item.broll, item.b_roll, item.brolls, item.visuals),
      keywords: parseKeywords(firstDefined(item.keywords, item.highlight_words, item.highlights)),
      emojis: parseEmojis(firstDefined(item.emojis, item.emoji)),
      scores: parseScoreBreakdown(firstDefined(item.scores, item.score_breakdown, item.breakdown)),
      description: String(firstDefined(item.description, item.caption, item.post_text, '') ?? '').replace(/\s+/g, ' ').trim().slice(0, 400),
      hashtags: parseHashtags(firstDefined(item.hashtags, item.tags)),
      hook: String(firstDefined(item.hook, item.hook_text, item.text_hook, '') ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
      questions: parseQuestions(firstDefined(item.questions, item.comment_questions, item.comment_bait, item.cta_questions)),
      music: String(firstDefined(item.music, item.track, item.bgm, '') ?? '').trim().slice(0, 160),
      hookLine: String(firstDefined(item.hook_line, item.first_line, item.opening, '') ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
      payoff: String(firstDefined(item.payoff, item.payoff_line, item.punchline, '') ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
      ...(multi ? { segments: multi } : {}),
      ...(hookClip ? { hookClip } : {}),
    });
  }

  clips.sort((a, b) => a.start - b.start);
  return clips;
}
