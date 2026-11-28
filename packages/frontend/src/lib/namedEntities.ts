import type { WhisperWord } from '@/services/whisperService';

/**
 * Names said in the video (people, companies, products, places), found from
 * capitalisation: transcripts write "Elon Musk", "Tesla", "New York" with
 * capitals, ordinary words without. The first word of a sentence and common
 * capitalised words ("I", "Monday", "God") don't count on their own.
 */
export interface SpokenName { name: string; t0: number; t1: number }

const COMMON = new Set([
  'i', "i'm", "i've", "i'd", "i'll", 'ok', 'okay', 'oh', 'yeah', 'yes', 'no', 'hey', 'mr', 'mrs', 'ms', 'dr', 'sir',
  'god', 'lord', 'jesus', 'christ', 'bro', 'dude', 'man', 'guys', 'mom', 'dad', 'mama', 'papa',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'english', 'internet', 'tv', 'ceo', 'ai', 'usa', 'us', 'uk', 'eu', 'covid', 'christmas', 'easter',
  // Groups of people, not someone you can show a photo of.
  'democrat', 'democrats', 'republican', 'republicans', 'liberal', 'liberals', 'conservative', 'conservatives',
  'american', 'americans', 'british', 'european', 'europeans', 'chinese', 'russian', 'russians', 'indian', 'indians',
  'christian', 'christians', 'muslim', 'muslims', 'jewish', 'catholic', 'catholics', 'black', 'white', 'asian', 'latino',
  'the', 'a', 'an', 'and', 'but', 'so', 'or', 'if', 'when', 'what', 'why', 'how', 'who', 'this', 'that', 'it', 'he', 'she', 'we', 'they', 'you',
]);
// Short joining words allowed inside a multi-word name ("Bank of America", "Leonardo da Vinci").
const JOINERS = new Set(['of', 'the', 'de', 'da', 'van', 'von', 'la', 'le', 'del', 'di', '&']);

const clean = (t: string) => t.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}'&.]+$/gu, '').replace(/['’]s$/i, '').replace(/\.$/, '');
const isCap = (t: string) => /^\p{Lu}[\p{L}\p{N}'&.-]*$/u.test(t);

export function spokenNames(words: WhisperWord[], from = -Infinity, to = Infinity): SpokenName[] {
  const out: SpokenName[] = [];
  const list = words.filter((w) => w.t1 > from && w.t0 < to);
  let i = 0;
  while (i < list.length) {
    const raw = list[i].text;
    const w = clean(raw);
    const prev = i > 0 ? list[i - 1].text.trim() : '';
    // A sentence start (or a long pause before) is capitalised anyway.
    const sentenceStart = i === 0 || /[.!?]["')\]]?$/.test(prev) || list[i].t0 - list[i - 1].t1 > 1.2;
    if (!w || !isCap(w) || COMMON.has(w.toLowerCase())) { i++; continue; }
    // Grow a run of capitalised words (with joiners between them).
    const parts = [w];
    let j = i + 1, t1 = list[i].t1;
    while (j < list.length) {
      // A comma or full stop ends the name ("Tesla, Apple" are two names).
      if (/[,;:.!?]["')\]]?$/.test(list[j - 1].text.trim())) break;
      const nw = clean(list[j].text);
      if (isCap(nw) && !COMMON.has(nw.toLowerCase())) { parts.push(nw); t1 = list[j].t1; j++; continue; }
      if (JOINERS.has(nw.toLowerCase()) && j + 1 < list.length && isCap(clean(list[j + 1].text))) { parts.push(nw); j++; continue; }
      break;
    }
    // Stop at punctuation inside the run ("Tesla, Apple" are two names).
    const name = parts.join(' ').trim();
    const multi = parts.filter((p) => isCap(p)).length >= 2;
    // One word at a sentence start is usually just the first word; a single mid-sentence capital (≥3 letters) counts.
    if (multi || (!sentenceStart && w.length >= 3)) out.push({ name, t0: list[i].t0, t1 });
    i = j;
  }
  // Each name once (first time it's said), and a short form of a full name said
  // in the same clip ("Elon" after "Elon Musk") is the same person.
  const seen = new Set<string>();
  const unique = out.filter((n) => { const k = n.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  return unique.filter((n) => !unique.some((m) => m !== n && m.name.length > n.name.length
    && m.name.toLowerCase().split(' ').includes(n.name.toLowerCase())));
}
