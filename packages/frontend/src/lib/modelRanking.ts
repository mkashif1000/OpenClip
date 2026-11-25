/**
 * Rank OpenRouter's free models for clip finding and explain each in plain
 * words. Free models change often, so this works from what the API says
 * about each model (size in its name, how much it can read, JSON support,
 * reasoning, preview status) rather than a fixed list.
 */

export interface FreeModelInfo {
  id: string;
  name: string;
  context: number;
  maxOutput: number | null;
  created: number;
  json: boolean;
  reasoning: boolean;
  textOnly: boolean;
  /** Accepts images as input (can look at video frames). */
  images: boolean;
}

/**
 * Known quality for models the API can't rank by itself: the Artificial
 * Analysis Intelligence Index where we have it. Kept short and by hand;
 * unknown models fall back to the rules below.
 */
export const QUALITY_HINTS: Record<string, { index: number; maxImages?: number }> = {
  'inclusionai/ling-3.2-flash': { index: 30, maxImages: 200 },
};

export function qualityHint(id: string) {
  return QUALITY_HINTS[id.replace(/:free$/, '').toLowerCase()];
}

export interface RankedModel extends FreeModelInfo {
  score: number;
  /** Artificial Analysis Intelligence Index, when known. */
  index: number | null;
  pros: string[];
  cons: string[];
  tag: 'Best pick' | 'Long videos' | 'Fast' | null;
}

/** Billions of parameters from names like "31b", "550b-a55b", "1.7b". */
export function paramsB(id: string): { total: number | null; active: number | null } {
  const m = id.toLowerCase().match(/(\d+(?:\.\d+)?)b(?:-a(\d+(?:\.\d+)?)b)?/);
  if (!m) return { total: null, active: null };
  return { total: Number(m[1]), active: m[2] ? Number(m[2]) : null };
}

const hours = (tokens: number) => tokens / 12000; // ~200 tokens per spoken minute

export function rankModels(models: FreeModelInfo[]): RankedModel[] {
  const usable = models.filter((m) => m.textOnly && m.id !== 'openrouter/free');
  const newest = Math.max(0, ...usable.map((m) => m.created));
  const ranked = usable.map((m): RankedModel => {
    const id = m.id.toLowerCase();
    const { total, active } = paramsB(id);
    const big = /ultra|pro\b|-pro|super|large|maverick|405b|max/.test(id);
    const small = /nano|lite|mini|tiny|small|lightning|1\.7b|-3b|\b[1-4]b\b/.test(id) || (total != null && total < 10);
    const fast = /flash|lightning|nano|lite|mini|turbo/.test(id) || (active != null && active <= 12) || (total != null && total <= 12);
    const preview = /preview|beta|exp/.test(id);

    const hint = qualityHint(m.id);
    let score = 50;
    if (hint) score = 70 + hint.index; // a measured score beats guessing from the name
    if (total != null) score += Math.min(30, Math.log2(Math.max(total, 1)) * 4.5);
    if (big) score += 10;
    if (small) score -= 20;
    if (m.json) score += 8;
    if (m.context >= 500_000) score += 8; else if (m.context >= 120_000) score += 4; else if (m.context < 32_000) score -= 15;
    if (preview) score -= 6;
    score += Math.max(0, 6 - (newest - m.created) / (86400 * 30)); // newer is a little better

    const pros: string[] = [];
    const cons: string[] = [];
    if (hint) pros.push(`Scores ${hint.index} on the Artificial Analysis Intelligence Index`);
    if (total && total >= 100) pros.push(`Very large model (${total}B), the strongest at judging moments`);
    else if (total && total >= 20) pros.push(`Mid-size model (${total}B), solid picks`);
    else if (big) pros.push('Flagship-tier model, strong at judging moments');
    if (m.context >= 500_000) pros.push(`Reads very long transcripts (about ${Math.round(hours(m.context))}+ hours of talk)`);
    else if (m.context >= 120_000) pros.push(`Reads long transcripts (about ${Math.max(1, Math.round(hours(m.context)))} hours of talk)`);
    if (m.json) pros.push('Supports structured replies, so the clip list loads reliably');
    if (m.images) pros.push(`Sees images: can look at video frames${hint?.maxImages ? ` (up to ${hint.maxImages} per request)` : ''}`);
    if (fast) pros.push('Fast');
    if (m.images) score += 4;
    if (m.created === newest) pros.push('Newest on the list');

    if (small) cons.push('Small model: weaker at picking the best moments');
    if (m.reasoning && !fast) cons.push('Thinks before answering, so it can take a minute');
    if (!m.json) cons.push('No structured replies: an occasional reply may need a retry');
    if (m.context < 64_000) cons.push(`Reads only about ${Math.max(1, Math.round(hours(m.context) * 60))} minutes of talk; use Pick topics first on long videos`);
    if (preview) cons.push('Preview model: may change or disappear');
    if (m.maxOutput != null && m.maxOutput < 8_000) cons.push('Short replies: ask for fewer clips');
    return { ...m, score: Math.round(score), index: hint?.index ?? null, pros, cons, tag: null };
  }).sort((a, b) => b.score - a.score);

  if (ranked[0]) ranked[0].tag = 'Best pick';
  const longest = [...ranked].sort((a, b) => b.context - a.context)[0];
  if (longest && !longest.tag) longest.tag = 'Long videos';
  const fastest = ranked.find((r) => !r.tag && r.pros.includes('Fast') && r.score >= 50);
  if (fastest) fastest.tag = 'Fast';
  return ranked;
}
