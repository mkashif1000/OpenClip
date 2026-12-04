/**
 * Reads the clip list out of whatever a chatbot replied (ChatGPT, Claude,
 * Gemini, Grok, DeepSeek…), pasted from its page or returned by the API.
 *
 * It copes with: text before and after the list, code fences and "Copy code"
 * labels, several code blocks, square brackets in the text ("at [04:12]"),
 * smart quotes, single quotes, comments, trailing or missing commas, keys
 * without quotes, unquoted times (00:12), quotes inside quoted lines, raw line
 * breaks inside text, Python True/False/None, invisible web characters, a reply
 * that was cut off (the complete clips are kept), objects without the
 * surrounding [ ], and, with no JSON at all, lines like "00:12 – 01:05 Title".
 * It returns the best list found (which loadClipsFromJson then normalizes) or a
 * plain explanation of what to do.
 */

export interface ParseResult {
  ok: boolean;
  /** Present when ok. The clips, always as a list. */
  data?: unknown[];
  /** Present when ok and something was fixed that the user should know about. */
  warning?: string;
  /** Present when !ok. A human-friendly explanation. */
  error?: string;
}

type Obj = Record<string, unknown>;

const START_KEYS = ['start', 'start_time', 'startTime', 'from', 'begin', 'start_timestamp'];
const END_KEYS = ['end', 'end_time', 'endTime', 'to', 'finish', 'end_timestamp'];
const RANGE_KEYS = ['timestamp', 'timestamps', 'time', 'time_range', 'timeRange', 'range', 'timecode', 'times'];
const SEG_KEYS = ['segments', 'sections', 'parts', 'ranges'];
const LIST_KEYS = ['clips', 'segments', 'data', 'results', 'items', 'highlights', 'moments', 'shorts', 'output', 'response'];

// ── time helpers ─────────────────────────────────────────────────────────────

const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?`;
const RANGE_RE = new RegExp(String.raw`(${TIME})\s*(?:-|–|—|to|→|->|until|till)\s*(${TIME})`, 'i');

/** "1:02:03", "01:02", "[00:12]", "72s", "72 sec", "1m 12s", "00:01:12,000" → a value the loader reads. */
function normTime(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const t = v.trim().replace(/^[[(]|[\])]$/g, '').trim();
  if (/^\d+(?:\.\d+)?$/.test(t)) return parseFloat(t);
  const m = t.match(new RegExp(`^(${TIME})$`));
  if (m) return m[1].replace(',', '.');
  const hms = t.match(/^(?:(\d+)\s*h(?:ours?|rs?)?\s*)?(?:(\d+)\s*m(?:in(?:utes?)?)?\s*)?(?:(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?)?$/i);
  if (hms && (hms[1] || hms[2] || hms[3])) return (+(hms[1] || 0)) * 3600 + (+(hms[2] || 0)) * 60 + (+(hms[3] || 0));
  const inner = t.match(new RegExp(TIME));
  return inner ? inner[0].replace(',', '.') : v;
}

function firstKey(o: Obj, keys: string[]): string | undefined {
  for (const k of keys) if (o[k] != null && o[k] !== '') return k;
  const lower = Object.keys(o).reduce<Record<string, string>>((a, k) => { a[k.toLowerCase().replace(/[\s-]/g, '_')] = k; return a; }, {});
  for (const k of keys) { const real = lower[k.toLowerCase()]; if (real && o[real] != null && o[real] !== '') return real; }
  return undefined;
}

/** Fill start/end from a "00:12 – 01:05" range field, and tidy time values. */
function normClip(o: Obj): Obj {
  const out: Obj = { ...o };
  let sk = firstKey(out, START_KEYS);
  let ek = firstKey(out, END_KEYS);
  if (!sk || !ek) {
    const rk = firstKey(out, RANGE_KEYS);
    const m = rk && typeof out[rk] === 'string' ? (out[rk] as string).match(RANGE_RE) : null;
    if (m) { out.start = m[1]; out.end = m[2]; sk = 'start'; ek = 'end'; }
  }
  if (sk && sk !== 'start' && out.start == null) out.start = out[sk];
  if (ek && ek !== 'end' && out.end == null) out.end = out[ek];
  if (out.start != null) out.start = normTime(out.start);
  if (out.end != null) out.end = normTime(out.end);
  const segKey = firstKey(out, SEG_KEYS);
  if (segKey && Array.isArray(out[segKey])) {
    out[segKey] = (out[segKey] as unknown[]).map((s) => {
      if (s && typeof s === 'object' && !Array.isArray(s)) return normClip(s as Obj);
      if (typeof s === 'string') { const m = s.match(RANGE_RE); if (m) return { start: normTime(m[1]), end: normTime(m[2]) }; }
      return s;
    });
  }
  return out;
}

function isClipLike(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Obj;
  if (firstKey(o, START_KEYS) && firstKey(o, END_KEYS)) return true;
  const rk = firstKey(o, RANGE_KEYS);
  if (rk && typeof o[rk] === 'string' && RANGE_RE.test(o[rk] as string)) return true;
  const sk = firstKey(o, SEG_KEYS);
  return !!sk && Array.isArray(o[sk]) && (o[sk] as unknown[]).length > 0;
}

/** The clip list inside a parsed value: an array, a wrapper object, or one clip. */
function listOf(v: unknown): unknown[] | undefined {
  if (Array.isArray(v)) {
    if (v.some(isClipLike)) return v;
    // [[…clips…]] or [{ clips: [...] }]
    for (const x of v) { const inner = listOf(x); if (inner) return inner; }
    return undefined;
  }
  if (v && typeof v === 'object') {
    const o = v as Obj;
    const k = firstKey(o, LIST_KEYS);
    if (k && Array.isArray(o[k]) && (o[k] as unknown[]).some(isClipLike)) return o[k] as unknown[];
    if (isClipLike(o)) return [o];
    for (const x of Object.values(o)) if (Array.isArray(x) && x.some(isClipLike)) return x;
  }
  return undefined;
}

// ── a forgiving JSON reader ──────────────────────────────────────────────────

const OPEN_Q: Record<string, string> = { '"': '"”', "'": "'’", '“': '”"', '‘': '’\'', '”': '”"', '„': '“”"' };

class Loose {
  i = 0;
  cut = false;
  constructor(private s: string) {}

  private ws() {
    const s = this.s;
    for (;;) {
      while (this.i < s.length && /\s/.test(s[this.i])) this.i++;
      if (s.startsWith('//', this.i)) { const n = s.indexOf('\n', this.i); this.i = n < 0 ? s.length : n + 1; continue; }
      if (s.startsWith('/*', this.i)) { const n = s.indexOf('*/', this.i + 2); this.i = n < 0 ? s.length : n + 2; continue; }
      if (s[this.i] === '#' && (this.i === 0 || s[this.i - 1] === '\n')) { const n = s.indexOf('\n', this.i); this.i = n < 0 ? s.length : n + 1; continue; }
      return;
    }
  }

  value(): unknown {
    this.ws();
    const c = this.s[this.i];
    if (c === undefined) { this.cut = true; return undefined; }
    if (c === '{') return this.object();
    if (c === '[') return this.array();
    if (c in OPEN_Q) return this.string(false);
    return this.bare(false);
  }

  private object(): Obj | undefined {
    const out: Obj = {};
    this.i++;
    for (;;) {
      this.ws();
      const c = this.s[this.i];
      if (c === undefined) { this.cut = true; return out; }
      if (c === '}') { this.i++; return out; }
      if (c === ',' || c === ';') { this.i++; continue; }
      if (c === ']') { this.i++; return out; } // wrong closer: accept
      const key = c in OPEN_Q ? this.string(true) : this.bare(true);
      this.ws();
      if (this.s[this.i] === ':' || this.s[this.i] === '=') this.i++;
      else if (this.i >= this.s.length) { this.cut = true; return out; }
      const before = this.cut;
      const v = this.value();
      if (this.cut && !before) return out; // the cut-off value is dropped
      if (typeof key === 'string' && key) out[key] = v;
    }
  }

  private array(): unknown[] {
    const out: unknown[] = [];
    this.i++;
    for (;;) {
      this.ws();
      const c = this.s[this.i];
      if (c === undefined) { this.cut = true; return out; }
      if (c === ']') { this.i++; return out; }
      if (c === ',' || c === ';') { this.i++; continue; }
      if (c === '}') { this.i++; continue; }
      const start = this.i;
      const before = this.cut;
      const v = this.value();
      if (this.cut && !before) return out; // drop the item that was cut off
      if (this.i === start) this.i++; // never stall
      if (v !== undefined && v !== '...' && v !== '…') out.push(v);
    }
  }

  /** A quoted string. A quote only closes it when what follows fits JSON. */
  private string(isKey: boolean): string {
    const s = this.s;
    const closers = OPEN_Q[s[this.i]];
    this.i++;
    let out = '';
    while (this.i < s.length) {
      const c = s[this.i];
      if (c === '\\') {
        const n = s[this.i + 1];
        const map: Record<string, string> = { n: '\n', t: '\t', r: '', b: '', f: '', '"': '"', "'": "'", '\\': '\\', '/': '/' };
        if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(this.i + 2, this.i + 6))) { out += String.fromCharCode(parseInt(s.slice(this.i + 2, this.i + 6), 16)); this.i += 6; continue; }
        out += n in map ? map[n] : n ?? '';
        this.i += 2;
        continue;
      }
      if (closers.includes(c) && this.closes(isKey)) { this.i++; return out; }
      out += c;
      this.i++;
    }
    this.cut = true;
    return out;
  }

  private closes(isKey: boolean): boolean {
    const s = this.s;
    let j = this.i + 1;
    while (j < s.length && (s[j] === ' ' || s[j] === '\t')) j++;
    const n = s[j];
    if (n === undefined || n === '}' || n === ']') return true;
    if (n === ':') return true;
    if (isKey) return false;
    if (n === '\n' || n === '\r') {
      // A line break after the quote: close if the next line looks like JSON.
      let k = j; while (k < s.length && /\s/.test(s[k])) k++;
      return k >= s.length || /["'“‘}\]{[]/.test(s[k]) || /^[A-Za-z_]\w*\s*:/.test(s.slice(k, k + 40));
    }
    if (n === ',') {
      // `"a", "b"` or `"x", key: …` — but not `"he said "stop", then left"`.
      let k = j + 1; while (k < s.length && /\s/.test(s[k])) k++;
      const rest = s.slice(k, k + 60);
      return k >= s.length || /^["'“‘{[\]}]/.test(rest) || /^[A-Za-z_]\w*\s*:/.test(rest) || /^-?\d/.test(rest) || /^(true|false|null)\b/i.test(rest);
    }
    return false;
  }

  /** An unquoted key or value: up to the next separator. */
  private bare(isKey: boolean): unknown {
    const s = this.s;
    const start = this.i;
    if (isKey) {
      while (this.i < s.length && !/[:=,{}[\]\n]/.test(s[this.i])) this.i++;
      return s.slice(start, this.i).trim();
    }
    while (this.i < s.length && !/[,}\]\n\r]/.test(s[this.i])) this.i++;
    if (this.i >= s.length) this.cut = true;
    const raw = s.slice(start, this.i).trim();
    if (/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(raw)) return parseFloat(raw);
    const lower = raw.toLowerCase();
    if (lower === 'true') return true;
    if (lower === 'false') return false;
    if (lower === 'null' || lower === 'none' || lower === 'undefined' || lower === 'nan') return null;
    return raw;
  }
}

function loose(s: string): { value: unknown; end: number; cut: boolean } {
  const p = new Loose(s);
  const value = p.value();
  return { value, end: p.i, cut: p.cut };
}

// ── finding the list in the reply ────────────────────────────────────────────

function clean(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[\u00A0\u2007\u202F\u3000]/g, ' ')
    .replace(/\r\n?/g, '\n')
    // Markdown escapes that rich-text copying adds: \[ \] \_ \* \{ \}
    // HTML entities from copying a web page's source.
    .replace(/&quot;|&#34;|&#x22;/gi, '"').replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    // Markdown escapes that rich-text copying adds: \[ \] \_ \* \{ \}
    .replace(/\\([[\]_*{}#>-])/g, '$1')
    // Bold or code marks around keys: **"start"**: or `start`:
    .replace(/(\*\*|__|`)\s*("?[A-Za-z_][\w ]*"?)\s*\1(\s*:)/g, '$2$3');
}

/** The reply copied as an escaped string: [{\"start\":\"00:12\"…}] */
function unescapeQuotes(t: string): string {
  return t.replace(/\\\\/g, '\u0000').replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\t/g, ' ').replace(/\u0000/g, '\\');
}

/** Describe JSON in the reply that isn't clips, e.g. "name", "age", "email". */
function otherJson(text: string): string | undefined {
  const i = text.search(/[[{]/);
  if (i < 0) return undefined;
  const v = loose(text.slice(i)).value;
  const o = Array.isArray(v) ? v.find((x) => x && typeof x === 'object' && !Array.isArray(x)) : v;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return undefined;
  const keys = Object.keys(o as Obj).filter(Boolean);
  if (keys.length < 2) return undefined;
  return keys.slice(0, 4).map((k) => `“${k}”`).join(', ') + (keys.length > 4 ? '…' : '');
}

interface Found { list: unknown[]; data: unknown; cut: boolean; strict: boolean }

function tryText(text: string): Found | undefined {
  const t = text.trim();
  if (!t) return undefined;
  try {
    const v = JSON.parse(t);
    const list = listOf(v);
    if (list) return { list, data: v, cut: false, strict: true };
  } catch { /* try the forgiving reader */ }
  return undefined;
}

function better(a: Found | undefined, b: Found | undefined): Found | undefined {
  if (!a) return b;
  if (!b) return a;
  const ca = a.list.filter(isClipLike).length, cb = b.list.filter(isClipLike).length;
  if (ca !== cb) return cb > ca ? b : a;
  if (a.cut !== b.cut) return a.cut ? b : a;
  return a.strict || !b.strict ? a : b;
}

/** Every list or object in the text, read with the forgiving reader. */
function scan(text: string): Found | undefined {
  let best: Found | undefined;
  const loneClips: unknown[] = [];
  let loneCut = false;
  let tries = 0;
  for (let i = 0; i < text.length && tries < 400; i++) {
    const c = text[i];
    if (c !== '[' && c !== '{') continue;
    tries++;
    const r = loose(text.slice(i));
    const list = listOf(r.value);
    if (list) {
      if (Array.isArray(r.value)) {
        best = better(best, { list, data: r.value, cut: r.cut, strict: false });
        i += Math.max(0, r.end - 1);
      } else if (isClipLike(r.value)) {
        loneClips.push(r.value);
        loneCut = loneCut || r.cut;
        i += Math.max(0, r.end - 1);
      } else {
        best = better(best, { list, data: r.value, cut: r.cut, strict: false });
        i += Math.max(0, r.end - 1);
      }
    }
  }
  if (loneClips.length) best = better(best, { list: loneClips, data: loneClips, cut: loneCut, strict: false });
  return best;
}

/** No JSON: read lines like "1. **00:12 – 01:05** The title" or a markdown table. */
function fromLines(text: string): Found | undefined {
  const clips: Obj[] = [];
  let lastHeading = '';
  for (const line of text.split('\n')) {
    const m = line.match(RANGE_RE);
    const plain = line.replace(/[*_`#>|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!m) {
      const h = plain.replace(/^(?:clip|short|moment)?\s*\d+\s*[:.)-]?\s*/i, '').replace(/^title\s*:\s*/i, '').trim();
      if (h && h.length <= 120 && !/^(?:reason|why|score|hook|payoff)\b/i.test(h)) lastHeading = h;
      continue;
    }
    const title = plain.replace(RANGE_RE, ' ').replace(/[[\]()]/g, ' ')
      .replace(/^(?:\s*(?:clip|short|moment)?\s*\d+\s*[:.)-]?)\s*/i, '')
      .replace(/^(?:time(?:stamps?)?|range)\s*:?\s*/i, '')
      .replace(/^[\s:–—-]+|[\s:–—-]+$/g, '').trim();
    clips.push({ start: normTime(m[1]), end: normTime(m[2]), title: title || lastHeading || `Clip ${clips.length + 1}` });
    lastHeading = '';
  }
  return clips.length ? { list: clips, data: clips, cut: false, strict: false } : undefined;
}

function fences(text: string): string[] {
  const out: string[] = [];
  const re = /```[^\n`]*\n?([\s\S]*?)(?:```|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) if (m[1].trim()) out.push(m[1]);
  return out;
}

/** Strict JSON first, then the forgiving reader, then plain lines. */
function findIn(text: string): Found | undefined {
  // 1) Strict JSON: the whole reply, each code block, then the outermost [ … ].
  let found: Found | undefined = tryText(text);
  if (!found) for (const f of fences(text)) found = better(found, tryText(f));
  if (!found) {
    const a = text.indexOf('['), b = text.lastIndexOf(']');
    if (a >= 0 && b > a) found = tryText(text.slice(a, b + 1));
  }
  // 2) The forgiving reader over everything.
  if (!found) {
    const noFences = text.replace(/```[^\n`]*\n?/g, '\n').replace(/^\s*(?:json|copy code|copy|edit)\s*$/gim, '');
    found = scan(noFences);
  }
  // 3) No JSON at all: lines with time ranges.
  if (!found) found = fromLines(text);

  return found;
}

export function sanitizeAndParseClipsJson(raw: string): ParseResult {
  if (!raw || !raw.trim()) {
    return { ok: false, error: 'Nothing pasted yet. Paste the chatbot’s whole reply here.' };
  }
  const text = clean(raw);

  let found = findIn(text);
  if (!found && text.includes('\\"')) found = findIn(unescapeQuotes(text));

  if (!found) {
    const looksCut = /[[{]/.test(text) && !/[\]}]\s*(?:```)?\s*$/.test(text.trim());
    const other = looksCut ? undefined : otherJson(text);
    if (other) {
      return { ok: false, error: `That reply has JSON, but not clips: it has ${other} and no start or end times. It may be answering a different question. Copy the OpenClip prompt again, paste it into a new chat, then paste that reply here.` };
    }
    return {
      ok: false,
      error: looksCut
        ? 'The reply looks cut off before the first clip finished. Ask the chatbot to “continue”, or to reply again with fewer clips, then paste the whole reply.'
        : 'No clips found in that reply. It needs start and end times for each clip. Ask the chatbot: “Reply with only the JSON list of clips”, then paste again.',
    };
  }

  const clips = found.list.filter(isClipLike).map((c) => normClip(c as Obj));
  if (!clips.length) {
    return { ok: false, error: 'The reply has a list, but no clip in it has start and end times. Ask the chatbot to include "start" and "end" for every clip.' };
  }
  return {
    ok: true,
    data: clips,
    ...(found.cut ? { warning: `The reply was cut off, so the ${clips.length} complete clip${clips.length === 1 ? ' was' : 's were'} kept. Ask the chatbot to “continue” for the rest.` } : {}),
  };
}
