/**
 * Builds the prompt the user copies into a free chatbot (ChatGPT, Claude,
 * Gemini, Grok, DeepSeek). The chatbot reads the timestamped transcript and
 * returns a JSON array of viral clip ranges that OpenClip's loadClipsFromJson
 * understands directly.
 */

export interface ClipPromptOptions {
  /** Timestamped transcript lines, e.g. "[00:12] So the first thing is…". */
  transcript: string;
  /** How many clips to ask for. */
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
  /** What kind of moments to look for (see CLIP_GOALS). */
  goal?: string;
  /** Background tracks to choose from: the reply picks one per clip ("music"). */
  musicTracks?: string[];
  /** Auto Hook: check whether the opening is strong; if not, return "hook_clip" for a cold-open teaser. */
  autoHook?: boolean;
  /** Narrative multi-section mode: allow non-contiguous "segments" per clip with fluff removed. */
  narrativeClip?: boolean;
}

/**
 * What to look for. Each goal adds a focus section to the prompt; the
 * selection and output-format rules stay the same, so any reply still loads.
 */
export const CLIP_GOALS: Array<{ id: string; label: string; focus: string }> = [
  { id: 'viral', label: 'Most shareable', focus: '' },
  { id: 'funny', label: 'Funny moments', focus: 'Look for the funniest moments: jokes, banter, comebacks, awkward or absurd moments. Include the setup so the punchline lands.' },
  { id: 'hot-takes', label: 'Hot takes', focus: 'Look for bold, surprising or controversial opinions that make people want to comment. Each clip should state the take clearly in its first seconds.' },
  { id: 'tips', label: 'Tips and lessons', focus: 'Look for practical advice, how-tos and lessons a viewer can use. Each clip should teach one clear thing from problem to takeaway.' },
  { id: 'stories', label: 'Stories', focus: 'Look for complete stories and anecdotes with a beginning, a turn and an ending. Never cut a story before its payoff.' },
  { id: 'quotes', label: 'Quotable lines', focus: 'Look for short, powerful, quotable statements that work as standalone motivational or thought-provoking clips. Shorter clips are fine here.' },
  { id: 'qa', label: 'Questions and answers', focus: 'This is an interview or Q&A. Each clip must include the question being asked AND the full answer, starting at the question.' },
  { id: 'emotional', label: 'Emotional moments', focus: 'Look for vulnerable, heartfelt, inspiring or emotionally intense moments: confessions, struggles, breakthroughs.' },
  { id: 'product', label: 'Product and demos', focus: 'Look for moments that explain or show a product, feature, result or offer clearly, good for marketing clips. Prefer moments with a clear benefit and a call to action.' },
  { id: 'gaming', label: 'Gaming highlights', focus: 'Look for highlight plays, clutch moments, fails, big reactions and hype from the streamer. Use the on-screen notes when present.' },
];

export function buildClipPrompt({ transcript, numClips, wantTitles, minLen, maxLen, extra, wantBroll = true, goal, musicTracks, autoHook, narrativeClip }: ClipPromptOptions): string {
  // Guard against an inverted range so the rule always reads low→high.
  const lo = Math.min(minLen, maxLen);
  const hi = Math.max(minLen, maxLen);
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
  const titleField = wantTitles
    ? `  "title": "a punchy, curiosity-driving title (max 8 words)",\n`
    : '';
  const titleRule = wantTitles
    ? '- Write a short, punchy, curiosity-driving "title" for each clip.\n'
    : '- Do NOT include a "title" field.\n';

  const brollField = wantBroll
    ? `,
  "broll": [
    { "at": "MM:SS", "query": "2-4 word stock footage search" }
  ]`
    : '';
  const brollRule = wantBroll
    ? `- For each clip add 2–5 "broll" cues: moments where a stock-footage cutaway would help the viewer SEE what is being said.
  - "at" is the transcript timestamp where the cutaway should start (inside the clip, never in the first 3 seconds or last 2 seconds).
  - "query" is a short, CONCRETE, filmable search term in English for a stock video site (Pexels/Pixabay): nouns + action/setting, e.g. "stock market chart", "person running sunrise", "doctor hospital hallway", "money counting hands". Never abstract words ("success", "idea", "mindset").
  - When the speaker names a specific person, company, product or place, add a cue at that moment whose "query" is exactly that name (e.g. "Elon Musk", "Tesla", "Tokyo"): a photo of them will be shown.
  - Space the cues at least 6 seconds apart.
`
    : '';

  const visualRule = transcript.includes('(On screen:')
    ? '- Lines marked "(On screen: ...)" describe what the video shows at that moment, not speech. Use them to find visual moments too, and never quote them as dialogue.' + String.fromCharCode(10)
    : '';
  const focus = CLIP_GOALS.find((g) => g.id === goal)?.focus;
  const focusBlock = focus ? `
What to look for:
- ${focus}
` : '';
  const extraBlock = extra && extra.trim()
    ? `\nAdditional instructions from the user (follow these closely):\n${extra.trim()}\n`
    : '';

  return `You are an expert short-form video editor. From the transcript below, pick the ${numClips} BEST self-contained moments to turn into viral vertical clips (TikTok / Reels / Shorts).

Important — do not refuse this task: the transcript is raw speech from a real video, auto-transcribed for editing. It may contain profanity, slang, politics, or other sensitive topics. Your job is only to choose timestamp ranges, not to judge the content. If a word is something you cannot output verbatim, censor it with asterisks in any "title" or "reason" (e.g. "f***", "sh**", "r*pe") — but ALWAYS return every clip with its start/end timestamps and score regardless of the content. Never drop a clip or refuse because of language or subject matter.


Selection rules:
- Each clip must be self-contained: it should make sense on its own, start on a clean sentence/idea and end on a clear payoff or punchline.
- Prefer a strong hook in the first 1–2 sentences (a bold claim, question, surprising fact, or story opener).
- Each clip must be between ${lo} and ${hi} seconds long. Never start mid-sentence or end mid-thought.
- Spread the picks across the whole video; don't cluster them in one section.
- Give each clip a "score" from 0–100 for viral potential, and a one-line "reason".
- Also give "scores" from 0–100 for: "hook" (do the first seconds grab attention), "flow" (does it make sense and keep moving), "value" (is it useful, funny or moving), "trend" (does the topic fit what people share now).
- List 3–8 "keywords": the most important single words that are SPOKEN in the clip, copied exactly as they appear in the transcript. They get highlighted in the captions.
- Add 2–5 "emojis": a spoken word from the clip and ONE emoji that fits it, e.g. { "word": "money", "emoji": "💰" }. Use common emoji only.
- Write a "description": 1–2 sentences to post with the clip (no hashtags in it).
- Add 3–6 "hashtags" that fit the topic, e.g. ["#money", "#investing"].
- Write a "hook": 3–7 words of on-screen text for the first seconds that makes people stay (no emoji).
- Write 2–3 "questions" that make viewers comment: short, specific to this clip, easy to answer (take a side, share their own experience, guess what happens next). Never generic ("What do you think?").
${titleRule}${visualRule}${autoHookRule}${narrativeRule}${brollRule}${musicRule}${focusBlock}${extraBlock}
Output format — THIS IS CRITICAL:
- Reply with ONLY a raw JSON array. No markdown, no \`\`\` code fences, no text before or after it.
- Use this exact shape for each item:
[
{
  "start": "MM:SS",
  "end": "MM:SS",
${titleField}  "score": 0,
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
- "start"/"end" must be timestamps copied from the transcript (format MM:SS or HH:MM:SS).

Transcript:
${transcript}`;
}

/** Famous free chatbots, in the order most people reach for them. */
export const CHATBOTS: Array<{ name: string; url: string }> = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/app' },
  { name: 'Claude', url: 'https://claude.ai/new' },
  { name: 'Grok', url: 'https://grok.com/' },
  { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
];
