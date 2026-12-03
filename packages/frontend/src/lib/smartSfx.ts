import type { ClipData, ClipEdits, ExportSettings } from '@/types';
import { normWord } from '@viral-clipper/shared/rendering/captionExtras';
import { timeToSeconds } from '@viral-clipper/shared/utils';
import { zoomOn } from '@/lib/camera';
import { punchIns } from '@/lib/punchIns';

type Placed = NonNullable<ClipEdits['sfx']>[number];

/** What is being said → the sound that fits it. First match wins; one word is enough. */
const CUES: Array<{ sound: string; volume: number; words: string[] }> = [
  { sound: 'money-register', volume: 0.55, words: ['money', 'cash', 'dollar', 'dollars', 'paid', 'pay', 'salary', 'revenue', 'profit', 'profits', 'rich', 'income', 'sales', 'earn', 'earned', 'earning', 'price', 'expensive', 'cheap', 'bucks'] },
  { sound: 'notification-success-chime', volume: 0.5, words: ['success', 'successful', 'won', 'win', 'winning', 'finally', 'achieved', 'solved', 'worked', 'nailed', 'passed', 'perfect', 'done'] },
  { sound: 'notification-error-soft', volume: 0.5, words: ['wrong', 'mistake', 'mistakes', 'fail', 'failed', 'failure', 'error', 'broke', 'broken', 'lost', 'losing', 'rejected', 'worst'] },
  { sound: 'time-clock', volume: 0.45, words: ['deadline', 'clock', 'hours', 'minutes', 'seconds', 'overnight', 'tomorrow', 'yesterday', 'late'] },
  { sound: 'notification-message-in-clear', volume: 0.5, words: ['message', 'messages', 'text', 'texted', 'email', 'emails', 'dm', 'notification', 'notifications', 'phone', 'call', 'called'] },
  { sound: 'mechanical-shutter-light', volume: 0.5, words: ['photo', 'photos', 'picture', 'pictures', 'camera', 'selfie', 'screenshot'] },
  { sound: 'celebration-applause-small', volume: 0.4, words: ['congrats', 'congratulations', 'celebrate', 'celebrated', 'applause', 'proud'] },
  { sound: 'impact-medium-firm', volume: 0.5, words: ['million', 'millions', 'billion', 'billions', 'thousand', 'thousands', 'never', 'secret', 'truth', 'boom'] },
];
const CUE_OF = new Map<string, (typeof CUES)[number]>();
for (const c of CUES) for (const w of c.words) if (!CUE_OF.has(w)) CUE_OF.set(w, c);

const id = (i: number) => `sfx_auto_${Date.now().toString(36)}_${i}`;

/**
 * Sound effects picked from the clip itself: a sound on the word it fits
 * (money, a win, a mistake, a big number…), a soft whoosh where the camera
 * punches in, a pop when an emoji appears. Kept sparse — never two within
 * 1.2 s, a word sound at most every 5 s, nothing on top of a B-roll cut —
 * and returned as ordinary placed sounds, so each one can be moved, changed
 * or deleted on the timeline.
 */
export function smartSfx(clip: ClipData, exp: Partial<ExportSettings>): Placed[] {
  const picks: Array<{ at: number; sound: string; volume: number; rank: number; kind: 'word' | 'zoom' | 'emoji' }> = [];
  const cuts = (clip.edits?.brolls ?? []).flatMap((p) => [p.startSec, p.endSec]);
  const free = (t: number) => t >= clip.start_time + 0.2 && t <= clip.end_time - 0.2 && !cuts.some((c) => Math.abs(c - t) < 0.5);
  const wantEmoji = exp.auto_emoji && clip.emojis?.length ? new Set(clip.emojis.map((e) => e.word)) : null;
  let lastCue = -Infinity;
  for (const e of clip.entries ?? []) {
    const a = timeToSeconds(e.start), b = timeToSeconds(e.end);
    const words = e.text.trim().split(/\s+/).filter(Boolean);
    const total = words.reduce((n, w) => n + Math.max(w.length, 1), 0) || 1;
    let t = a, cueDone = false, emojiDone = false;
    for (const w of words) {
      const n = normWord(w);
      const cue = CUE_OF.get(n) ?? (/\d{4,}|\d+%|[$€£]\d/.test(w) ? CUES[CUES.length - 1] : undefined);
      if (cue && !cueDone && t - lastCue >= 5 && free(t)) { picks.push({ at: t, sound: cue.sound, volume: cue.volume, rank: 0, kind: 'word' }); lastCue = t; cueDone = true; }
      if (wantEmoji?.has(n) && !emojiDone && free(t)) { picks.push({ at: t, sound: 'pop-small-in', volume: 0.45, rank: 2, kind: 'emoji' }); emojiDone = true; }
      t += (Math.max(w.length, 1) / total) * (b - a);
    }
  }
  if (zoomOn(exp)) {
    const wins = punchIns(clip, exp);
    for (let i = 0; i < wins.length; i++) {
      const w = wins[i], before = wins[i - 1];
      const prev = before && w.start - before.end < 0.05 ? before.amount : 1;
      if (w.amount > prev + 0.05) picks.push({ at: w.start + 0.03, sound: 'whoosh-fast-soft', volume: 0.35, rank: 1, kind: 'zoom' });
    }
  }
  const kept: typeof picks = [];
  for (const p of picks.sort((x, y) => x.rank - y.rank || x.at - y.at)) {
    if (!free(p.at)) continue;
    if (kept.some((k) => Math.abs(k.at - p.at) < 1.2)) continue;
    kept.push(p);
  }
  return kept.sort((x, y) => x.at - y.at).map((p, i) => ({ id: id(i), sound: p.sound, at: p.at, volume: p.volume, auto: p.kind }));
}

/**
 * The sounds that play: automatic zoom whooshes only while that punch-in is
 * still there, emoji pops only while emojis are on. Sounds you placed (and
 * sounds you moved) always play.
 */
export function liveSfx(clip: ClipData, exp: Partial<ExportSettings>): Placed[] | undefined {
  const list = clip.edits?.sfx;
  if (!list?.length) return list;
  const starts = zoomOn(exp) ? punchIns(clip, exp).map((w) => w.start + 0.03) : [];
  const out = list.filter((s) => {
    if (s.auto === 'zoom') return starts.some((t) => Math.abs(t - s.at) < 0.08);
    if (s.auto === 'emoji') return !!exp.auto_emoji;
    return true;
  });
  return out.length === list.length ? list : out;
}

/** The clip's sounds with the automatic ones picked again (yours and B-roll cut sounds are kept). */
export function withSmartSfx(clip: ClipData, exp: Partial<ExportSettings>): Pick<ClipEdits, 'sfx' | 'sfxFilled'> {
  const own = (clip.edits?.sfx ?? []).filter((s) => !s.auto);
  return { sfx: [...own, ...smartSfx(clip, exp)].sort((a, b) => a.at - b.at), sfxFilled: true };
}
