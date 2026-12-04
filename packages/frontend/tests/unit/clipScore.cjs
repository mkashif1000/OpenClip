// Run from the repository root: node --test packages/frontend/tests/unit/clipScore.cjs
// Clip edges, the clip score, content-type prompts and the saved-type migration.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const loadTs = (absPath, stubs = {}) => {
  const code = ts.transpileModule(readFileSync(absPath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => {
    if (Object.hasOwn(stubs, id)) return stubs[id];
    return require(id);
  });
  return mod.exports;
};

// A tiny localStorage for the saved instructions.
const store = new Map();
global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
global.window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {} };
global.Event = class { constructor(t) { this.type = t; } };

const shared = path.resolve(__dirname, '../../../shared/src');
const front = path.resolve(__dirname, '../../src');
const srt = loadTs(path.join(shared, 'utils/srt.ts'));
const checkup = loadTs(path.join(front, 'lib/clipCheckup.ts'));
const types = loadTs(path.join(front, 'lib/contentTypes.ts'), { react: { useEffect() {}, useState: (v) => [v, () => {}] } });
const score = loadTs(path.join(front, 'lib/clipScore.ts'), { '@viral-clipper/shared/utils': srt, '@/lib/clipCheckup': checkup });
const prompt = loadTs(path.join(front, 'lib/clipPrompt.ts'), { '@/lib/contentTypes': types });
const prefsSrc = readFileSync(path.join(front, 'lib/clipFindPrefs.ts'), 'utf8');

const L = (a, b, text) => ({ start: srt.secondsToSrtTime(a), end: srt.secondsToSrtTime(b), text });
// A punctuated talk: one sentence runs over two lines (10–16 s), the payoff at 30 s.
const lines = [
  L(0, 4, 'Welcome back to the show everyone.'),
  L(4.2, 9.5, 'So today I want to tell you something.'),
  L(10, 13, 'Nobody tells you that most startups'),
  L(13.1, 16, 'die because the founders quit, not because they run out of money.'),
  L(16.3, 21, 'I saw it happen to three of my friends.'),
  L(21.2, 26, 'Each of them had at least a year of cash left'),
  L(26.1, 29.8, 'and still walked away.'),
  L(30, 34, 'The real killer is losing belief, not losing money.'),
  L(34.3, 38, 'Anyway, as I said earlier, our sponsor today is great.'),
];
const podcast = types.findType('podcast');

test('edges: a mid-sentence start moves back, the end runs to the end of its line and sentence', () => {
  // "13" names the line stamped [00:13], mid-sentence; "21" is the line stamped [00:21], mid-sentence too.
  const b = score.snapBounds(lines, 13, 21, { punctuated: true });
  assert.ok(Math.abs(b.start - 10) < 0.2, `start ${b.start}`);
  assert.ok(Math.abs(b.end - 29.95) < 0.2, `end ${b.end}`);
  assert.equal(b.moved.length, 2);
});

test('edges: the quoted payoff just after the end is pulled in', () => {
  const b = score.snapBounds(lines, 10, 16, { punctuated: true, payoff: 'The real killer is losing belief, not losing money.' });
  assert.ok(b.end > 33.9, `end ${b.end}`);
});

test('edges: a one-line clip (start and end on the same stamp) runs to the end of that line', () => {
  const b = score.snapBounds(lines, 30, 30, { punctuated: true });
  assert.ok(Math.abs(b.start - 29.95) < 0.2 && Math.abs(b.end - 34.15) < 0.2, `${b.start}-${b.end}`);
});

test('edges: no sentence moves when the transcript has no punctuation', () => {
  const bare = lines.map((l) => ({ ...l, text: l.text.replace(/[.,!?]/g, '') }));
  assert.equal(score.isPunctuated(bare), false);
  const b = score.snapBounds(bare, 13, 21, { punctuated: false });
  assert.ok(Math.abs(b.start - 13.05) < 0.2 && Math.abs(b.end - 26.15) < 0.2, `${b.start}-${b.end}`);
});

test('score: a clean, complete clip beats the same moment cut badly', () => {
  const same = { ai: 80, scores: { hook: 80, flow: 80, value: 80, trend: 70 }, type: podcast, lines };
  const clean = score.scoreClip({ ...same, start: 10, end: 34.15, payoff: 'The real killer is losing belief, not losing money.' });
  const midStart = score.scoreClip({ ...same, start: 13, end: 34.15 });
  const midEnd = score.scoreClip({ ...same, start: 10, end: 26.1 });
  const filler = score.scoreClip({ ...same, start: 4.2, end: 16.1 });
  const context = score.scoreClip({ ...same, start: 30, end: 38.1 });
  const noPayoff = score.scoreClip({ ...same, start: 10, end: 16.1, payoff: 'The real killer is losing belief, not losing money.' });
  for (const [name, r] of Object.entries({ midStart, midEnd, filler, context, noPayoff })) {
    assert.ok(clean.score > r.score, `clean ${clean.score} should beat ${name} ${r.score} (${r.notes.join(' / ')})`);
  }
  assert.ok(midStart.notes.some((n) => /middle of a sentence/.test(n)));
  assert.ok(midEnd.notes.some((n) => /before the thought/.test(n)));
  assert.ok(filler.notes.some((n) => /filler/.test(n)));
  assert.ok(context.notes.some((n) => /earlier/.test(n)));
  assert.ok(noPayoff.notes.some((n) => /payoff/.test(n)));
  assert.ok(clean.score >= 1 && clean.score <= 99);
});

test('score: weights follow the kind of video, and a clip far too long for it loses points', () => {
  const s = { ai: 70, scores: { hook: 95, flow: 60, value: 60, trend: 60 }, lines, start: 10, end: 34.15 };
  const motivation = score.scoreClip({ ...s, type: types.findType('motivation') });
  const education = score.scoreClip({ ...s, type: types.findType('education') });
  assert.ok(motivation.score > education.score, 'a great hook counts more for motivation');
  const long = score.scoreClip({ ...s, end: 34.15 + 120, type: types.findType('motivation') });
  assert.ok(long.score < motivation.score);
});

test('keepBest keeps the top clips and drops near-duplicates', () => {
  const c = (s, e, sc) => ({ start_time: s, end_time: e, score: sc });
  const kept = score.keepBest([c(0, 30, 70), c(5, 32, 90), c(40, 60, 60), c(70, 90, 80)], 2);
  assert.deepEqual(kept.map((k) => k.score), [90, 80]);
});

test('prompts: each kind of video gets its own instructions; your version replaces them; the tail is fixed', () => {
  const base = { transcript: '[00:01] hi', numClips: 10, wantTitles: true, minLen: 20, maxLen: 60 };
  const a = prompt.buildClipPrompt({ ...base, typeId: 'interview' });
  const b = prompt.buildClipPrompt({ ...base, typeId: 'gaming' });
  assert.match(a, /starts AT the question/);
  assert.match(b, /Clutch plays/);
  assert.doesNotMatch(a, /Clutch plays/);
  assert.match(a, /up to 15 clips/); // asks for a few more than wanted
  assert.doesNotMatch(a, /Spread the picks/);
  types.saveInstructions('interview', 'ONLY PICK QUESTIONS ABOUT MONEY');
  const c = prompt.buildClipPrompt({ ...base, typeId: 'interview' });
  assert.match(c, /ONLY PICK QUESTIONS ABOUT MONEY/);
  assert.match(c, /"hook_line"/);
  assert.match(c, /Transcript:\n\[00:01\] hi$/);
  types.saveInstructions('interview', types.defaultInstructions(types.findType('interview')));
  assert.equal(types.isEdited('interview'), false);
  const own = types.createOwnType('Church', 'Find the altar calls.');
  assert.match(prompt.buildClipPrompt({ ...base, typeId: own.id }), /Find the altar calls\./);
  types.deleteOwnType(own.id);
  assert.equal(types.findType(own.id), undefined);
});

test('auto: the type guess reply is parsed, unknown ids are ignored', () => {
  assert.equal(prompt.parseTypeGuess('{ "type": "gaming" }'), 'gaming');
  assert.equal(prompt.parseTypeGuess('```json\n{"type":"nonsense"}\n```'), null);
});

test('old genres map onto the new types', () => {
  assert.match(prefsSrc, /migrateType\(v\.genre\)/);
  for (const [oldId, newId] of Object.entries(types.OLD_GENRES)) assert.ok(types.findType(newId), `${oldId} -> ${newId}`);
  assert.equal(types.OLD_GENRES.qa, 'interview');
});
