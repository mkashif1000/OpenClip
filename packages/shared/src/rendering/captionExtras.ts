/**
 * Caption extras shared by the preview and the export: keyword coloring,
 * emoji pop-ups and the auto-zoom curve. Everything is a pure function of the
 * clip's own data and the current time, so both renderers stay identical.
 */

import type { SubtitleEntry } from '../types/index';

/** Lower-case, letters and digits only, so "Money," matches "money". */
export function normWord(w: string): string {
  return w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

const STOP = new Set((
  'the a an and or but if then so of to in on at for with from by as is are was were be been being it its this that these those ' +
  'i you he she we they me him her us them my your his our their what which who whom when where why how not no yes do does did ' +
  'have has had just like really very about into over than also more most some any all can could would should will shall may might ' +
  'there here out up down off again only own same too because while each other such going gonna wanna know think thing things ' +
  'people actually basically literally right okay yeah well even still much many something anything everything nothing someone'
).split(' '));

const derivedCache = new WeakMap<SubtitleEntry[], Set<string>>();

/**
 * Keywords for clips the AI didn't annotate: numbers and long, uncommon words,
 * at most one per caption line, so highlighting stays meaningful.
 */
export function deriveKeywords(entries: SubtitleEntry[]): Set<string> {
  const hit = derivedCache.get(entries);
  if (hit) return hit;
  const out = new Set<string>();
  for (const e of entries) {
    let best = '';
    for (const raw of e.text.split(/\s+/)) {
      const w = normWord(raw);
      if (!w || STOP.has(w)) continue;
      const isNumber = /\d/.test(w);
      if (isNumber) { best = w; break; }
      if (w.length >= 7 && w.length > best.length) best = w;
    }
    if (best) out.add(best);
  }
  derivedCache.set(entries, out);
  return out;
}

/** Keyword set from AI keywords (phrases split into words), else derived. */
export function keywordSet(keywords: string[] | undefined, entries: SubtitleEntry[]): Set<string> {
  if (keywords && keywords.length) {
    const s = new Set<string>();
    for (const k of keywords) for (const part of k.split(/\s+/)) { const w = normWord(part); if (w && !STOP.has(w)) s.add(w); }
    if (s.size) return s;
  }
  return deriveKeywords(entries);
}

export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

// ─── Auto zoom ─────────────────────────────────────────────────────────────

function toSec(t: string): number {
  const p = t.replace(',', '.').trim().split(':').map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : p[0] || 0;
}

/**
 * Punch-in zoom for talking-head clips, keyed to SOURCE time so silence cuts
 * stay aligned. The camera follows a plan of zoom windows: the automatic plan
 * comes from the captions (see zoomPlan), and a clip can carry its own edited
 * list instead (ClipEdits.zooms). Preview, export and the zoom whooshes all
 * read the same windows, so what you see is what you get.
 */
export interface CameraStyle {
  /** 'subtle' = the gentle two-camera alternation; 'punch' = hard cuts to a tight close-up. */
  mode?: 'subtle' | 'punch';
  /** Tight framing for 'punch' (1.3–2.2). */
  amount?: number;
  /** Slow push-in inside every shot. */
  pushIn?: boolean;
}

/** One stretch where the camera is closer than the wide shot. Times in seconds (source time). */
export interface ZoomWindow { start: number; end: number; amount: number }

/** Words that usually carry the point of a line (worth a closer shot). */
const STRONG = new Set((
  'never always best worst biggest secret secrets million millions billion billions crazy insane huge important mistake mistakes ' +
  'truth problem nobody everyone everybody wrong'
).split(' '));

/** A line that lands a point: a keyword, a number or amount, an exclamation, or a strong word. */
function isEmphasis(text: string, keywords: Set<string> | null): boolean {
  if (/[!]/.test(text) || /[\d$€£%]/.test(text)) return true;
  for (const raw of text.split(/\s+/)) {
    const w = normWord(raw);
    if (!w) continue;
    if (keywords?.has(w) || STRONG.has(w)) return true;
  }
  return false;
}

const planCache = new WeakMap<SubtitleEntry[], Map<string, ZoomWindow[]>>();

/**
 * The automatic punch-ins for a clip. Lines that land a point get the closest
 * shot; between them the camera changes every line or two (like cutting
 * between two cameras), short lines keep the current framing so it never
 * twitches, and short pauses hold the shot.
 */
export function zoomPlan(entries: SubtitleEntry[], keywords: Set<string> | null, cam?: CameraStyle): ZoomWindow[] {
  const mode = cam?.mode ?? 'subtle';
  const amount = Math.min(2.4, Math.max(1.1, cam?.amount ?? 1.7));
  const key = `${mode}|${amount}|${keywords ? [...keywords].join(',') : ''}`;
  let byKey = planCache.get(entries);
  const hit = byKey?.get(key);
  if (hit) return hit;
  const lines: Array<{ start: number; end: number; zoom: number }> = [];
  let tight = false, run = 0;
  for (const e of entries) {
    const start = toSec(e.start), end = toSec(e.end);
    if (!(end > start)) continue;
    const strong = isEmphasis(e.text, keywords);
    if (mode === 'punch') {
      run++;
      if (strong) { tight = true; run = 0; } else if (end - start >= 0.9 && run >= (tight ? 1 : 2)) { tight = !tight; run = 0; }
      lines.push({ start, end, zoom: tight ? amount : 1 });
    } else {
      if (end - start >= 1.2) tight = !tight;
      lines.push({ start, end, zoom: strong ? 1.16 : tight ? 1.08 : 1 });
    }
  }
  const out: ZoomWindow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.zoom <= 1) continue;
    // Hold through a short pause to the next line.
    const next = lines[i + 1];
    const end = next && next.start - l.end < 0.6 ? Math.max(l.end, next.start) : l.end;
    const last = out[out.length - 1];
    if (last && last.amount === l.zoom && l.start - last.end < 0.35) last.end = end;
    else out.push({ start: l.start, end, amount: l.zoom });
  }
  if (!byKey) { byKey = new Map(); planCache.set(entries, byKey); }
  byKey.set(key, out);
  return out;
}

/** The camera zoom at time t for a list of zoom windows. */
export function zoomFromWindows(windows: ZoomWindow[], t: number, cam?: CameraStyle): number {
  if (!windows.length) return 1;
  const level = (x: number) => {
    let z = 1;
    for (const w of windows) if (x >= w.start && x < w.end) z = Math.max(z, w.amount);
    return z;
  };
  // The last change of framing at or before t.
  let b = -Infinity;
  for (const w of windows) {
    if (w.start <= t && w.start > b) b = w.start;
    if (w.end <= t && w.end > b) b = w.end;
  }
  let z = level(t);
  const punch = cam?.mode === 'punch';
  if (!punch && b > -Infinity) {
    // Fast ease (~0.12 s) into the new framing, never a slow drift.
    const RAMP = 0.12, k = (t - b) / RAMP;
    if (k < 1) { const from = level(b - 1e-4); z = from + (z - from) * (1 - Math.pow(1 - Math.max(0, k), 3)); }
  }
  // Slow push-in from the start of the shot (≈4 % over 3 s), never jumping.
  if (punch && cam?.pushIn && b > -Infinity) z *= 1 + 0.04 * Math.min(1, Math.max(0, (t - b) / 3));
  return z;
}

export function autoZoomAt(
  entries: SubtitleEntry[],
  keywords: Set<string> | null,
  srcTimeSec: number,
  strength = 1,
  cam?: CameraStyle,
  /** The clip's own edited punch-ins; when given, they replace the automatic plan. */
  windows?: ZoomWindow[] | null,
): number {
  if (strength <= 0) return 1;
  if (!windows && !entries.length) return 1;
  const z = zoomFromWindows(windows ?? zoomPlan(entries, keywords, cam), srcTimeSec, cam);
  return 1 + (z - 1) * strength;
}

// ─── Censoring ─────────────────────────────────────────────────────────────

/** Common English swear words (stems match plurals and -ing/-ed forms). */
const SWEAR_STEMS = [
  'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'cunt', 'pussy', 'cock', 'motherfuck',
  'bullshit', 'damn', 'goddamn', 'piss', 'slut', 'whore', 'wanker', 'twat', 'prick', 'douche',
];
const SWEAR_EXACT = new Set(['ass', 'asses', 'crap', 'hell', 'fag', 'fags', 'retard', 'retarded']);

export function isSwearWord(word: string): boolean {
  const w = normWord(word);
  if (!w) return false;
  if (SWEAR_EXACT.has(w)) return true;
  return SWEAR_STEMS.some((s) => w.startsWith(s) || (s.length >= 4 && w.includes(s)));
}

/** "fucking" → "f******" (keeps punctuation and the first letter). */
export function censorWord(word: string): string {
  if (!isSwearWord(word)) return word;
  let kept = false;
  return word.replace(/[\p{L}\p{N}]/gu, (ch) => { if (!kept) { kept = true; return ch; } return '*'; });
}

export function censorText(text: string): string {
  return text.split(/(\s+)/).map((part) => (/\s/.test(part) ? part : censorWord(part))).join('');
}

// ─── Speaker colors ────────────────────────────────────────────────────────

export interface SpeakerTurn { t: number; speaker: number }

/** Which speaker (0 = first, 1 = second) is talking at source time `t`. */
export function speakerAt(turns: SpeakerTurn[] | undefined, t: number): number {
  if (!turns?.length) return 0;
  let s = 0;
  for (const turn of [...turns].sort((a, b) => a.t - b.t)) {
    if (turn.t <= t + 1e-3) s = turn.speaker; else break;
  }
  return s;
}
