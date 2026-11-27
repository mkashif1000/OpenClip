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

const zoomCache = new WeakMap<SubtitleEntry[], Array<{ start: number; end: number; zoom: number }>>();

/**
 * Punch-in zoom for talking-head clips, keyed to SOURCE time so silence cuts
 * stay aligned. Caption lines alternate between a wide and a tight framing
 * (like a two-camera edit), and lines with a keyword get the tightest punch.
 * Changes are fast eases (~0.12 s), not slow drifts.
 */
export interface CameraStyle {
  /** 'subtle' = the gentle two-camera alternation; 'punch' = hard cuts to a tight close-up. */
  mode?: 'subtle' | 'punch';
  /** Tight framing for 'punch' (1.3–2.2). */
  amount?: number;
  /** Slow push-in inside every shot. */
  pushIn?: boolean;
}

const punchCache = new WeakMap<SubtitleEntry[], Array<{ start: number; end: number; tight: boolean }>>();

/**
 * Editorial punch-ins: hard cuts between a wide and a tight shot of the same
 * speaker, on line changes, with every key line tight (like cutting to the
 * close-up camera on the words that matter), and an optional slow push-in.
 */
function punchZoomAt(entries: SubtitleEntry[], keywords: Set<string> | null, t: number, cam: CameraStyle): number {
  let plan = punchCache.get(entries);
  if (!plan) {
    plan = [];
    let tight = false, run = 0;
    for (const e of entries) {
      const start = toSec(e.start), end = toSec(e.end);
      if (!(end > start)) continue;
      const hasKey = !!keywords && e.text.split(/\s+/).some((w) => keywords.has(normWord(w)));
      // Change shot every one or two lines; hold short lines so it doesn't flicker.
      run++;
      if (hasKey) { tight = true; run = 0; } else if (end - start >= 0.9 && run >= (tight ? 1 : 2)) { tight = !tight; run = 0; }
      plan.push({ start, end, tight });
    }
    punchCache.set(entries, plan);
  }
  let seg = plan[0];
  for (const p of plan) { if (t >= p.start) seg = p; else break; }
  if (!seg) return 1;
  const amount = Math.min(2.4, Math.max(1.1, cam.amount ?? 1.7));
  const base = seg.tight ? amount : 1;
  if (!cam.pushIn) return base;
  // Slow push-in from the start of the shot (≈4% over 3 s), never jumping.
  let shotStart = seg.start;
  for (let i = plan.indexOf(seg) - 1; i >= 0 && plan[i].tight === seg.tight; i--) shotStart = plan[i].start;
  return base * (1 + 0.04 * Math.min(1, Math.max(0, (t - shotStart) / 3)));
}

export function autoZoomAt(
  entries: SubtitleEntry[],
  keywords: Set<string> | null,
  srcTimeSec: number,
  strength = 1,
  cam?: CameraStyle,
): number {
  if (!entries.length || strength <= 0) return 1;
  if (cam?.mode === 'punch') return punchZoomAt(entries, keywords, srcTimeSec, cam);
  let plan = zoomCache.get(entries);
  if (!plan) {
    plan = [];
    let tight = false;
    for (const e of entries) {
      const start = toSec(e.start), end = toSec(e.end);
      if (!(end > start)) continue;
      const hasKey = !!keywords && e.text.split(/\s+/).some((w) => keywords.has(normWord(w)));
      // Short lines keep the previous framing so the camera doesn't twitch.
      if (end - start >= 1.2) tight = !tight;
      plan.push({ start, end, zoom: hasKey ? 1.16 : tight ? 1.08 : 1 });
    }
    zoomCache.set(entries, plan);
  }
  let target = 1, prev = 1, segStart = -Infinity;
  for (let i = 0; i < plan.length; i++) {
    const p = plan[i];
    if (srcTimeSec >= p.start && srcTimeSec < p.end) {
      target = p.zoom; segStart = p.start;
      prev = i > 0 && plan[i - 1].end > p.start - 0.3 ? plan[i - 1].zoom : 1;
      break;
    }
    if (srcTimeSec < p.start) { target = i > 0 ? plan[i - 1].zoom : 1; break; }
    target = p.zoom;
  }
  const RAMP = 0.12;
  const k = segStart === -Infinity ? 1 : Math.min(1, Math.max(0, (srcTimeSec - segStart) / RAMP));
  const eased = k < 1 ? 1 - Math.pow(1 - k, 3) : 1;
  const z = prev + (target - prev) * eased;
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
