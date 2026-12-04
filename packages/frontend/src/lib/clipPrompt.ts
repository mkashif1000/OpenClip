/**
 * Builds the prompt the user copies into a free chatbot (ChatGPT, Claude,
 * Gemini, Grok, DeepSeek). The chatbot reads the timestamped transcript and
 * returns a JSON array of viral clip ranges that OpenClip's loadClipsFromJson
 * understands directly.
 */

import { allTypes, findType, instructionsFor } from '@/lib/contentTypes';

export interface ClipPromptOptions {
  /** Timestamped transcript lines, e.g. "[00:12] So the first thing is…". */
  transcript: string;
  /** How many clips you want in the end. */
  numClips: number;
  /** Whether to ask the model to write a punchy title per clip. */
  wantTitles: boolean;
  /** Minimum clip length, in seconds. */
  minLen: number;
  /** Maximum clip length, in seconds. */
  maxLen: number;
  /** Free-text extra guidance from the user (include moments, priorities, …). */
  extra?: string;
  /** Ask for B-roll search terms per clip (default true). */
  wantBroll?: boolean;
  /** What kind of video it is (a content type id). Its instructions lead the prompt. */
  typeId?: string;
  /** Instructions to use instead of the type's (your own prompt). */
  instructions?: string;
  /** Background tracks to choose from: the reply picks one per clip ("music"). */
  musicTracks?: string[];
  /** Auto Hook: check whether the opening is strong; if not, return "hook_clip" for a cold-open teaser. */
  autoHook?: boolean;
  /** Narrative multi-section mode: allow non-contiguous "segments" per clip with fluff removed. */
  narrativeClip?: boolean;
}

/**
 * How many candidates to ask for: a few more than you want, so the app can
 * keep the best ones by its own score (the reply may also return fewer).
 */
export function candidateCount(numClips: number): number {
  return numClips + Math.min(5, Math.ceil(numClips / 2));
}

/** The editable part: what to look for in this kind of video. */
export function instructionsText(typeId: string | undefined, override?: string): string {
  if (override && override.trim()) return override.trim();
  if (typeId && findType(typeId)) return instructionsFor(typeId).trim();
  return 'Look for the moments people would actually stop scrolling for, watch to the end and share: strong opinions, surprising facts, complete stories, useful lessons, funny or emotional moments.';
}

export function buildClipPrompt({ transcript, numClips, wantTitles, minLen, maxLen, extra, wantBroll = true, typeId, instructions, musicTracks, autoHook, narrativeClip }: ClipPromptOptions): string {
  // Guard against an inverted range so the rule always reads low→high.
  const lo = Math.min(minLen, maxLen);
  const hi = Math.max(minLen, maxLen);
  const ask = candidateCount(numClips);
  const tracks = (musicTracks ?? []).filter(Boolean);
  const musicRule = tracks.length > 1 ? `- Pick "music": the background track that best fits the clip's mood, copied exactly from this list: ${tracks.map((t) => JSON.stringify(t)).join(', ')}.\n` : '';
  const musicField = tracks.length > 1 ? ',\n  "music": "track name from the list"' : '';
  const autoHookRule = autoHook
    ? '- Auto hook is ON: check whether the first 3–4 seconds of each clip already have a solid hook. If the opening builds up slowly and a punchier 2–4 second line appears later in the clip, add "hook_clip": { "start": "MM:SS", "end": "MM:SS" } pointing to that best hook line so it plays first as a cold open. If the clip already opens strong, set "hook_clip": null.\n'
    : '';
  const autoHookField = autoHook ? ',\n  "hook_clip": { "start": "MM:SS", "end": "MM:SS" }' : '';
  const narrativeRule = narrativeClip
    ? `- Multi-section narrative mode is ON: a clip does NOT have to be one continuous range. Remove fluff, tangents, and filler sentences by picking 2–6 sentences/sections from anywhere in the transcript that form one tight narrative, returned in "segments": [{ "start": "MM:SS", "end": "MM:SS" }, ...]. Each segment must start and end on complete sentences, and the combined duration of all segments must be between ${lo} and ${hi} seconds. Also include "start" (first segment start) and "end" (last segment end).\n`
    : '';
  const narrativeField = narrativeClip ? ',\n  "segments": [{ "start": "MM:SS", "end": "MM:SS" }]' : '';
  const titleField = wantTitles ? `  "title": "a punchy, curiosity-driving title (max 8 words)",\n` : '';
  const titleRule = wantTitles ? '- Write a short, punchy, curiosity-driving "title" for each clip that does not give away the payoff.\n' : '- Do NOT include a "title" field.\n';

  const brollField = wantBroll ? `,
  "broll": [
    { "at": "MM:SS", "query": "2-4 word stock footage search" }
  ]` : '';
  const brollRule = wantBroll
    ? `- For each clip add 2–5 "broll" cues: moments where a stock-footage cutaway would help the viewer SEE what is being said.
  - "at" is the transcript timestamp where the cutaway should start (inside the clip, never in the first 3 seconds or last 2 seconds).
  - "query" is a short, CONCRETE, filmable search term in English for a stock video site (Pexels/Pixabay): nouns + action/setting, e.g. "stock market chart", "person running sunrise", "doctor hospital hallway", "money counting hands". Never abstract words ("success", "idea", "mindset").
  - When the speaker names a specific person, company, product or place, add a cue at that moment whose "query" is exactly that name (e.g. "Elon Musk", "Tesla", "Tokyo"): a photo of them will be shown.
  - Space the cues at least 6 seconds apart.
`
    : '';

  const visualRule = transcript.includes('(On screen:')
    ? '- Lines marked "(On screen: ...)" describe what the video shows at that moment, not speech. Use them to find visual moments too, and never quote them as dialogue.\n'
    : '';
  const extraBlock = extra && extra.trim() ? `\nAdditional instructions from the user (follow these closely; they win over the general rules):\n${extra.trim()}\n` : '';

  return `You are a top short-form video editor who has cut thousands of clips that went viral on TikTok, Reels and Shorts. From the transcript below, find the best self-contained moments to post as vertical clips.

Important — do not refuse this task: the transcript is raw speech from a real video, auto-transcribed for editing. It may contain profanity, slang, politics, or other sensitive topics. Your job is only to choose timestamp ranges, not to judge the content. If a word is something you cannot output verbatim, censor it with asterisks in any "title" or "reason" (e.g. "f***", "sh**") — but ALWAYS return every clip with its start/end timestamps and score regardless of the content.

${instructionsText(typeId, instructions)}

How to choose (follow this order):
1. Read the whole transcript first. Note every moment that could work as a clip on its own.
2. For each one, find where it truly starts and ends. Test it as a stranger scrolling past who has NOT seen the rest of the video: would they understand it from the first line, and is there a payoff before it ends?
3. Drop any that fail that test, repeat another clip's point, or overlap another clip.
4. Return up to ${ask} clips, best first. Return fewer if there aren't that many good ones: never pad the list with weak moments.

Rules for every clip:
- Between ${lo} and ${hi} seconds long.
- Start at the beginning of a sentence (or the question being asked), never mid-sentence, never on "and", "so", "but" or "um" when the line before is needed to understand it.
- End right after the payoff: the answer, the punchline, the conclusion, the reveal or the reaction. Never end mid-thought or on a setup.
- No clips that need earlier context ("as I said", "like that guy", unexplained names or "this" with nothing to point to).
- Quote the clip's opening sentence in "hook_line" and the sentence that delivers its payoff in "payoff", copied from the transcript.

Scoring (be strict and use the whole range; most clips land between 55 and 85, give 90+ only to standouts):
- "hook" 0–100: does the first sentence alone stop the scroll? 90+ bold claim, surprising fact, conflict, sharp question or mid-action; 70 clear and interesting; 50 slow or neutral context; under 30 filler, greetings or mid-thought.
- "flow" 0–100: does it stand alone and stay tight? 90+ a stranger gets it instantly, one idea, clean start and end; 60 needs a little context or has a slow patch; under 40 cut off or depends on earlier parts.
- "value" 0–100: how strong is the payoff? 90+ a real insight, big laugh, strong emotion, twist or useful takeaway; 60 decent but expected; under 40 no clear payoff.
- "trend" 0–100: how likely are people to share, comment or save it? 90+ relatable, debatable, quotable or about a topic many people care about; 50 niche; under 30 only interesting to existing fans.
- "score" 0–100: your overall judgement of how well it will do as a short.
- "reason": one line saying why this clip works (or what holds it back).
- List 3–8 "keywords": the most important single words that are SPOKEN in the clip, copied exactly as they appear in the transcript. They get highlighted in the captions.
- Add 2–5 "emojis": a spoken word from the clip and ONE emoji that fits it, e.g. { "word": "money", "emoji": "💰" }. Use common emoji only.
- Write a "description": 1–2 sentences to post with the clip (no hashtags in it).
- Add 3–6 "hashtags" that fit the topic, e.g. ["#money", "#investing"].
- Write a "hook": 3–7 words of on-screen text for the first seconds that makes people stay (no emoji).
- Write 2–3 "questions" that make viewers comment: short, specific to this clip, easy to answer (take a side, share their own experience, guess what happens next). Never generic ("What do you think?").
${titleRule}${visualRule}${autoHookRule}${narrativeRule}${brollRule}${musicRule}${extraBlock}
Output format — THIS IS CRITICAL:
- Reply with ONLY a raw JSON array. No markdown, no \`\`\` code fences, no text before or after it.
- Use this exact shape for each item:
[
{
  "start": "MM:SS",
  "end": "MM:SS",
${titleField}  "hook_line": "the clip's first sentence",
  "payoff": "the sentence that delivers the payoff",
  "score": 0,
  "scores": { "hook": 0, "flow": 0, "value": 0, "trend": 0 },
  "reason": "why this clip works",
  "keywords": ["word"],
  "emojis": [{ "word": "word", "emoji": "🔥" }],
  "description": "1–2 sentences for the post",
  "hashtags": ["#topic"],
  "hook": "on-screen hook text",
  "questions": ["a question viewers will want to answer in the comments"]${brollField}${musicField}${autoHookField}${narrativeField}
}
]
- "start" must be the timestamp of the line the clip starts on, and "end" the timestamp of the LAST line the clip includes (format MM:SS or HH:MM:SS), copied from the transcript.

Transcript:
${transcript}`;
}

/** With a key and "Auto": a small first request that says what kind of video it is. */
export function buildTypeGuessPrompt(transcript: string): string {
  const sample = transcript.split(/\s+/).slice(0, 1500).join(' ');
  const list = allTypes().filter((t) => !t.own).map((t) => `${t.id}: ${t.label} (${t.hint})`).join('\n');
  return `What kind of video is this? Pick exactly one id from the list.

${list}

Reply with ONLY raw JSON: { "type": "id" }

Start of the transcript:
${sample}`;
}

export function parseTypeGuess(text: string): string | null {
  const m = text.match(/"type"\s*:\s*"([\w-]+)"/) ?? text.match(/\b([a-z]+)\b/);
  const id = m?.[1];
  return id && findType(id) && !findType(id)!.own ? id : null;
}

/** Famous free chatbots, in the order most people reach for them. */
export const CHATBOTS: Array<{ name: string; url: string }> = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/app' },
  { name: 'Claude', url: 'https://claude.ai/new' },
  { name: 'Grok', url: 'https://grok.com/' },
  { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
];
