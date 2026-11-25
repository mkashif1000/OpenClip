/**
 * Bad-take detection: when a speaker restarts a sentence ("So the thing is...
 * So the main thing is..."), the earlier attempt is a candidate to cut. Only
 * suggestions: the user reviews each one in the transcript editor.
 */

const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');

export interface RetakeCandidate {
  /** Index of the earlier (weaker) sentence to cut. */
  index: number;
  /** Index of the later sentence that repeats it. */
  repeatedBy: number;
}

export function findRetakes(sentences: Array<Array<{ text: string; t0: number; t1: number }>>): RetakeCandidate[] {
  const out: RetakeCandidate[] = [];
  for (let i = 0; i < sentences.length - 1; i++) {
    const a = sentences[i].map((w) => norm(w.text)).filter(Boolean);
    if (a.length < 3) continue;
    for (let j = i + 1; j <= Math.min(i + 2, sentences.length - 1); j++) {
      const b = sentences[j].map((w) => norm(w.text)).filter(Boolean);
      if (b.length < 3) continue;
      // Too far apart to be a retake.
      if (sentences[j][0].t0 - sentences[i][sentences[i].length - 1].t1 > 6) break;
      const samePrefix = a.slice(0, 3).join(' ') === b.slice(0, 3).join(' ');
      const setA = new Set(a), setB = new Set(b);
      const shared = [...setA].filter((w) => setB.has(w)).length;
      const overlap = shared / Math.min(setA.size, setB.size);
      if ((samePrefix && overlap >= 0.5) || overlap >= 0.75) {
        out.push({ index: i, repeatedBy: j });
        break;
      }
    }
  }
  return out;
}
