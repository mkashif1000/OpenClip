/**
 * What kind of video it is. Each type has its own clip-finding instructions
 * (what a complete, strong clip is for that kind of video), its own score
 * weights and the clip length that tends to work for it.
 *
 * The instructions are the part of the prompt you can rewrite. The rest of
 * the prompt (how many clips, how long, how to score, the reply format and
 * the transcript) stays fixed, so any version still loads.
 */

import { useEffect, useState } from 'react';

export interface ScoreWeights { hook: number; flow: number; value: number; trend: number }

export interface ContentType {
  id: string;
  label: string;
  /** One line under the label. */
  hint: string;
  /** What makes a great clip in this kind of video. */
  look: string[];
  /** Where a clip must start and end to be complete. */
  complete: string[];
  /** Openings that work for this kind of video. */
  hooks: string;
  /** What never makes a good clip here. */
  avoid: string;
  weights: ScoreWeights;
  /** Clip length that tends to work, in seconds (used by the score, not as a hard limit). */
  sweet: [number, number];
  /** The picture matters as much as the words (suggest "Also look at the picture"). */
  visual?: boolean;
  /** One of yours (made in the prompt editor). */
  own?: boolean;
}

const W = (hook: number, flow: number, value: number, trend: number): ScoreWeights => ({ hook, flow, value, trend });

export const CONTENT_TYPES: ContentType[] = [
  {
    id: 'podcast', label: 'Podcast', hint: 'Hosts talking, long conversations',
    look: [
      'Strong opinions, surprising facts, confessions and disagreements between the hosts.',
      'A single idea explained from setup to conclusion, or a short story with its ending.',
      'Funny banter only when the joke is clear without the rest of the episode.',
    ],
    complete: [
      'Start on the line that sets up the idea or the question, never on a reply to something cut out.',
      'If someone else asks or challenges, include it: the exchange is the clip.',
      'End right after the conclusion, the punchline or the strongest reaction to it.',
    ],
    hooks: 'a bold claim ("Nobody talks about this…"), a number, a confession, a direct question, a disagreement.',
    avoid: 'intros, sponsor reads, "welcome back", housekeeping, inside jokes that need earlier context.',
    weights: W(0.3, 0.25, 0.3, 0.15), sweet: [30, 75],
  },
  {
    id: 'interview', label: 'Interview and Q&A', hint: 'One asks, one answers',
    look: [
      'The best questions with their full answers: revealing, emotional, controversial or very useful.',
      'Answers with a clear point, a story or a strong opinion; skip vague or polite answers.',
    ],
    complete: [
      'Every clip starts AT the question (the asker’s words), then the whole answer.',
      'End when the answer lands, not at the next question.',
      'If the question is long, start on its last sentence that still makes sense alone.',
    ],
    hooks: 'a sharp question, a surprising first sentence of the answer, a confession.',
    avoid: 'small talk, thank-yous, questions without a real answer, answers cut before their point.',
    weights: W(0.3, 0.3, 0.3, 0.1), sweet: [30, 90],
  },
  {
    id: 'commentary', label: 'Commentary and reactions', hint: 'Opinions on news, videos, culture',
    look: [
      'Hot takes stated clearly, with the reason behind them.',
      'Reactions where the viewer understands what is being reacted to.',
      'Moments that make people want to agree or argue in the comments.',
    ],
    complete: [
      'State the take in the first seconds, then the argument, then the strongest line.',
      'If it reacts to something, include what is being reacted to (a quote, a line, what happened).',
    ],
    hooks: 'the take itself, "This is the worst…", "Everyone is wrong about…", a rhetorical question.',
    avoid: 'rambling setup, reading long passages, reactions without the thing reacted to.',
    weights: W(0.35, 0.2, 0.2, 0.25), sweet: [25, 60],
  },
  {
    id: 'comedy', label: 'Comedy', hint: 'Stand-up, sketches, funny chats',
    look: [
      'Complete jokes and bits: setup, build and punchline.',
      'Big laughs, awkward moments, comebacks and absurd situations.',
    ],
    complete: [
      'Never cut the setup: the punchline only works with it.',
      'End on the punchline or the laugh after it; don’t continue into the next bit.',
      'Short is fine when the joke is short.',
    ],
    hooks: 'an absurd premise, a weird first line, starting mid-situation.',
    avoid: 'callbacks to jokes not in the clip, crowd work that needs the earlier exchange.',
    weights: W(0.25, 0.25, 0.4, 0.1), sweet: [15, 60],
  },
  {
    id: 'education', label: 'Education', hint: 'Explainers, lessons, lectures',
    look: [
      'One clear idea, fact or lesson explained fully.',
      'Surprising facts, common mistakes, "most people get this wrong" moments, simple explanations of hard things.',
    ],
    complete: [
      'Start with the question or the problem, end with the answer or takeaway.',
      'Don’t include a lesson that depends on a slide or earlier step not in the clip.',
    ],
    hooks: 'a surprising fact, "Most people think… but…", a question the clip answers, a common mistake.',
    avoid: 'agendas, recaps, "as we saw earlier", long lists without explanation.',
    weights: W(0.25, 0.3, 0.35, 0.1), sweet: [30, 90],
  },
  {
    id: 'tutorial', label: 'Tutorial and how-to', hint: 'Step by step, screen recordings',
    look: [
      'One tip, trick or shortcut shown from start to result.',
      'The "aha" step: the result appearing, a before and after, a fix for a common problem.',
    ],
    complete: [
      'Start by naming the problem or the result, end when the result is shown or said.',
      'Steps in order; no step that depends on one outside the clip.',
    ],
    hooks: '"Stop doing X", "The fastest way to…", showing the result first, a problem everyone has.',
    avoid: 'setup and installs, "like and subscribe", steps without their result.',
    weights: W(0.25, 0.3, 0.35, 0.1), sweet: [20, 75], visual: true,
  },
  {
    id: 'business', label: 'Business and money', hint: 'Finance, marketing, entrepreneurs',
    look: [
      'Specific numbers, results and lessons: how much, how fast, what worked, what failed.',
      'Contrarian advice and mistakes, with the reason.',
      'Short stories of a deal, a failure or a turning point, with the outcome.',
    ],
    complete: [
      'Start on the claim or the number, end on the lesson or the result.',
      'Keep the number and its context in the same clip.',
    ],
    hooks: 'a number ("I made $40k in…"), a mistake, a bold claim, "Nobody tells you…".',
    avoid: 'vague motivation, pitches for their product, figures without context.',
    weights: W(0.3, 0.25, 0.35, 0.1), sweet: [25, 70],
  },
  {
    id: 'motivation', label: 'Motivation', hint: 'Speeches, mindset, self-improvement',
    look: [
      'Quotable lines and short passages that stand alone as a message.',
      'Emotional peaks: the moment the speaker’s voice rises or the story turns.',
    ],
    complete: [
      'Start on the first line of the message, end on its strongest line.',
      'Short is good: one powerful thought beats a long one.',
    ],
    hooks: 'a direct challenge ("You are not tired…"), a hard truth, a quotable line.',
    avoid: 'generic filler ("it’s all about mindset"), lists of tips without punch, long backstory.',
    weights: W(0.35, 0.15, 0.35, 0.15), sweet: [15, 45],
  },
  {
    id: 'storytime', label: 'Storytime and personal', hint: 'Stories, confessions, life updates',
    look: [
      'Complete stories with a beginning, a turn and an ending.',
      'Vulnerable or emotional moments: struggles, confessions, breakthroughs.',
    ],
    complete: [
      'Start where the story starts (or just before the turn), never after it.',
      'Never cut a story before its payoff or reveal.',
    ],
    hooks: 'the most dramatic line of the story first, "So this happened…", a confession.',
    avoid: 'context-heavy setups, stories without an ending, small talk.',
    weights: W(0.25, 0.3, 0.35, 0.1), sweet: [30, 90],
  },
  {
    id: 'vlog', label: 'Vlog and lifestyle', hint: 'Day in the life, travel, food',
    look: [
      'Moments where something happens: a reveal, a reaction, a funny or beautiful moment, a mishap.',
      'Clear mini-scenes (arriving somewhere, trying something, a result) with a feeling or a punchline.',
    ],
    complete: [
      'Start just before the moment, end right after the reaction.',
      'Use the on-screen notes when present: the picture often matters more than the words.',
    ],
    hooks: 'starting mid-action, a reaction, a question ("Is this worth $50?").',
    avoid: 'walking and talking with nothing happening, filler narration.',
    weights: W(0.35, 0.2, 0.3, 0.15), sweet: [15, 45], visual: true,
  },
  {
    id: 'news', label: 'News and politics', hint: 'Debates, current events, analysis',
    look: [
      'Clear statements of what happened and why it matters.',
      'Sharp exchanges in debates, strong claims and their rebuttals.',
    ],
    complete: [
      'In a debate, include the claim AND the answer to it.',
      'Start with the fact or the claim, end on the conclusion; keep enough context to be fair.',
    ],
    hooks: 'the key fact, a sharp question, a clash between speakers.',
    avoid: 'clips that change the meaning by leaving out context, procedural talk.',
    weights: W(0.3, 0.25, 0.2, 0.25), sweet: [25, 75],
  },
  {
    id: 'sports', label: 'Sports', hint: 'Games, highlights, sports talk',
    look: [
      'Big plays, goals, saves, wins and the commentary or reaction around them.',
      'In sports talk: bold predictions, rankings and arguments.',
    ],
    complete: [
      'Start a few seconds before the play, end after the reaction or the replay of it.',
      'Use the on-screen notes and loud moments in the commentary to find the plays.',
    ],
    hooks: 'the play itself, the commentator’s peak, a bold prediction.',
    avoid: 'stoppages, ads, slow build-up without a payoff.',
    weights: W(0.35, 0.15, 0.35, 0.15), sweet: [10, 45], visual: true,
  },
  {
    id: 'gaming', label: 'Gaming and streams', hint: 'Gameplay, streams, reactions',
    look: [
      'Clutch plays, fails, funny moments, rage and big reactions from the streamer.',
      'Chat or teammates’ reactions that make the moment funnier.',
    ],
    complete: [
      'Start a few seconds before the play, end on the reaction.',
      'Use the on-screen notes and the streamer’s shouting, laughing or silence to find the moments.',
    ],
    hooks: 'the reaction, "No way…", starting right at the action.',
    avoid: 'menus, loading, long quiet gameplay, reading chat with no payoff.',
    weights: W(0.35, 0.15, 0.4, 0.1), sweet: [10, 45], visual: true,
  },
  {
    id: 'webinar', label: 'Webinar and talks', hint: 'Keynotes, panels, presentations',
    look: [
      'Insights and frameworks stated clearly, with an example.',
      'Strong audience questions and their answers; memorable stories from the stage.',
    ],
    complete: [
      'Start on the idea, end on its takeaway; nothing that needs the slides to make sense.',
    ],
    hooks: 'a surprising stat, a contrarian idea, a question from the audience.',
    avoid: 'agendas, introductions of speakers, "next slide", logistics.',
    weights: W(0.25, 0.3, 0.35, 0.1), sweet: [30, 90],
  },
  {
    id: 'product', label: 'Product and reviews', hint: 'Demos, unboxings, reviews',
    look: [
      'The verdict, the best feature shown working, a surprising flaw, a comparison.',
      'Before and after, the result, the price reveal.',
    ],
    complete: [
      'Start with the claim or the question ("Is it worth it?"), end on the verdict or the result.',
    ],
    hooks: 'the verdict first, the price, "I was wrong about…", the result.',
    avoid: 'specs read out without a point, unboxing without a reaction, discount codes.',
    weights: W(0.3, 0.25, 0.35, 0.1), sweet: [20, 60], visual: true,
  },
  {
    id: 'fitness', label: 'Health and fitness', hint: 'Workouts, nutrition, health',
    look: [
      'One tip or myth explained with the reason, a form fix, a transformation story.',
    ],
    complete: [
      'Start with the problem or the myth, end on the fix or the result.',
    ],
    hooks: '"Stop doing this exercise", a myth, a surprising number, a transformation.',
    avoid: 'long warm-ups, general encouragement without a tip.',
    weights: W(0.3, 0.25, 0.35, 0.1), sweet: [20, 60],
  },
  {
    id: 'faith', label: 'Sermons and speeches', hint: 'Church, talks, ceremonies',
    look: [
      'The central message stated powerfully, a story or illustration with its meaning, a quotable line.',
    ],
    complete: [
      'Start on the line that opens the thought, end on the line that closes it.',
    ],
    hooks: 'a question to the audience, a powerful statement, the start of a story.',
    avoid: 'announcements, long readings without explanation, greetings.',
    weights: W(0.3, 0.25, 0.35, 0.1), sweet: [30, 90],
  },
];

// ─── Your own types and your own versions of the instructions ─────────

const OWN_KEY = 'openclip_own_types_v1';
const EDIT_KEY = 'openclip_type_prompts_v1';
const EVENT = 'openclip:types-changed';

interface OwnType { id: string; label: string; text: string }

function read<T>(key: string, fallback: T): T {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v ?? fallback; } catch { return fallback; }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full */ }
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* tests */ }
}

export function ownTypes(): ContentType[] {
  const list = read<OwnType[]>(OWN_KEY, []);
  return (Array.isArray(list) ? list : []).filter((t) => t && t.id && t.label).map((t) => ({
    id: t.id, label: t.label, hint: 'Your own', look: [], complete: [], hooks: '', avoid: '',
    weights: W(0.3, 0.25, 0.3, 0.15), sweet: [20, 75] as [number, number], own: true,
  }));
}

export function allTypes(): ContentType[] { return [...CONTENT_TYPES, ...ownTypes()]; }

export function findType(id: string | undefined | null): ContentType | undefined {
  return id ? allTypes().find((t) => t.id === id) : undefined;
}

/** The built-in instructions for a type, as editable text. */
export function defaultInstructions(type: ContentType): string {
  if (type.own) return '';
  return [
    `This video is: ${type.label} (${type.hint.toLowerCase()}).`,
    '',
    'What makes a great clip here:',
    ...type.look.map((l) => `- ${l}`),
    '',
    'A clip is complete when:',
    ...type.complete.map((l) => `- ${l}`),
    '',
    `Openings that work: ${type.hooks}`,
    `Never pick: ${type.avoid}`,
  ].join('\n');
}

/** The instructions used for a type: your version if you saved one, otherwise the built-in one. */
export function instructionsFor(typeId: string): string {
  const t = findType(typeId);
  if (!t) return '';
  if (t.own) return read<OwnType[]>(OWN_KEY, []).find((x) => x.id === typeId)?.text ?? '';
  const edited = read<Record<string, string>>(EDIT_KEY, {})[typeId];
  return typeof edited === 'string' && edited.trim() ? edited : defaultInstructions(t);
}

export function isEdited(typeId: string): boolean {
  const edited = read<Record<string, string>>(EDIT_KEY, {})[typeId];
  return typeof edited === 'string' && !!edited.trim();
}

/** Save your version of a type's instructions (empty or the same as built-in = back to built-in). */
export function saveInstructions(typeId: string, text: string): void {
  const t = findType(typeId);
  if (!t) return;
  if (t.own) {
    write(OWN_KEY, read<OwnType[]>(OWN_KEY, []).map((x) => x.id === typeId ? { ...x, text } : x));
    return;
  }
  const all = { ...read<Record<string, string>>(EDIT_KEY, {}) };
  if (!text.trim() || text.trim() === defaultInstructions(t).trim()) delete all[typeId]; else all[typeId] = text;
  write(EDIT_KEY, all);
}

export function createOwnType(label: string, text: string): ContentType {
  const id = `own_${Math.random().toString(36).slice(2, 9)}`;
  write(OWN_KEY, [...read<OwnType[]>(OWN_KEY, []), { id, label: label.trim() || 'My type', text }]);
  return findType(id)!;
}
export function renameOwnType(id: string, label: string): void {
  write(OWN_KEY, read<OwnType[]>(OWN_KEY, []).map((x) => x.id === id ? { ...x, label: label.trim() || x.label } : x));
}
export function deleteOwnType(id: string): void {
  write(OWN_KEY, read<OwnType[]>(OWN_KEY, []).filter((x) => x.id !== id));
}

/** Re-render when types or instructions change (any tab). */
export function useContentTypes(): ContentType[] {
  const [, setN] = useState(0);
  useEffect(() => {
    const on = () => setN((n) => n + 1);
    window.addEventListener(EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return allTypes();
}

/** Old "genre" ids (before content types) mapped to the new ones. */
export const OLD_GENRES: Record<string, string> = {
  qa: 'interview', commentary: 'commentary', comedy: 'comedy', education: 'education', webinar: 'webinar',
  marketing: 'business', motivation: 'motivation', stories: 'storytime', emotional: 'storytime', gaming: 'gaming',
};
