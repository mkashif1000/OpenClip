// Run from the repository root: node --test packages/frontend/tests/unit/clipReply.cjs
// Pasted chatbot replies, the way they really arrive.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const code = ts.transpileModule(readFileSync(path.resolve(__dirname, '../../src/lib/clipJsonParse.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, require);
const { sanitizeAndParseClipsJson: parse } = mod.exports;

const ok = (reply, n) => {
  const r = parse(reply);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.data.length, n, JSON.stringify(r.data));
  return r;
};

test('clean JSON, fenced JSON, and a wrapper object all give a plain list', () => {
  ok('[{"start":"00:12","end":"01:05","title":"A"}]', 1);
  ok('Here are your clips:\n```json\n[{"start":"00:12","end":"01:05"},{"start":"02:00","end":"02:40"}]\n```\nLet me know!', 2);
  const r = ok('{"video":"talk","highlights":[{"start":12,"end":65}]}', 1);
  assert.ok(Array.isArray(r.data));
});

test('square brackets in the text before the list do not confuse it', () => {
  const reply = 'The strongest moment is at [04:12] where he says [laughs]. Here it is:\n\n[{"start":"04:12","end":"05:01","title":"Best"}]\n\nSources: [1]';
  const r = ok(reply, 1);
  assert.equal(r.data[0].title, 'Best');
});

test('text selected from the ChatGPT page: "json" and "Copy code" labels, no fences, non-breaking spaces', () => {
  const reply = 'Sure!\n\njson\nCopy code\n[\n  { "start": "00:10", "end": "00:50", "title": "One" }\n]\n';
  ok(reply, 1);
});

test('unescaped quotes inside a quoted line, raw line breaks and smart quotes', () => {
  const reply = `[{"start":"00:10","end":"00:40","hook_line":"He said "no" and walked out.","payoff":"Then she said "stop", then left.","reason":"Funny
and quotable"},
{“start”: “01:00”, “end”: “01:30”, “title”: “Two”}]`;
  const r = ok(reply, 2);
  assert.equal(r.data[0].hook_line, 'He said "no" and walked out.');
  assert.equal(r.data[0].payoff, 'Then she said "stop", then left.');
});

test('single quotes, keys without quotes, bare times, comments, trailing commas, Python values', () => {
  const reply = `[
  // first clip
  {start: 00:12, end: 01:05, title: 'Don\'t quit', viral: True, extra: None,},
  {'start': '1:02:03', 'end': '1:02:45', 'title': "It's fine"},
]`;
  const r = ok(reply, 2);
  assert.equal(r.data[0].start, '00:12');
  assert.equal(r.data[1].start, '1:02:03');
});

test('a reply that was cut off keeps the complete clips and says so', () => {
  const r = ok('[{"start":"00:10","end":"00:40","title":"A"},{"start":"01:00","end":"01:30","title":"B"},{"start":"02:00","end":"02:', 2);
  assert.match(r.warning, /cut off/);
});

test('objects without [ ], several code blocks, and a range in one field', () => {
  ok('{"start":"00:10","end":"00:40"}\n{"start":"01:00","end":"01:30"}', 2);
  const r = ok('Example format:\n```json\n[{"start":"MM:SS","end":"MM:SS"}]\n```\nYour clips:\n```json\n[{"timestamp":"00:12 – 01:05","title":"A"},{"time":"2:00-2:30","title":"B"}]\n```', 2);
  assert.equal(r.data[0].start, '00:12');
  assert.equal(r.data[1].end, '2:30');
});

test('times written as words or seconds are read', () => {
  const r = ok('[{"start":"72s","end":"1m 50s"},{"start":"[00:05]","end":"00:00:40,500"}]', 2);
  assert.equal(r.data[0].start, 72);
  assert.equal(r.data[0].end, 110);
  assert.equal(r.data[1].start, '00:05');
  assert.equal(r.data[1].end, '00:00:40.500');
});

test('no JSON at all: a numbered markdown list or a table still gives clips', () => {
  const list = `Here are the best moments:

1. **The founder quote** (00:12 – 01:05)
   Why: strong hook.
2. **01:30 - 02:10** Losing belief
| # | Time | Title |
|---|------|-------|
| 3 | 03:00 → 03:45 | The sponsor joke |`;
  const r = ok(list, 3);
  assert.equal(r.data[0].title, 'The founder quote');
  assert.equal(r.data[1].title, 'Losing belief');
  assert.equal(r.data[2].start, '03:00');
});

test('clear messages when there is nothing to load', () => {
  assert.match(parse('').error, /Nothing pasted/);
  assert.match(parse('I can’t access videos, sorry.').error, /No clips found/);
  assert.match(parse('[{"start":"00:1').error, /cut off/);
  assert.equal(parse('[]').ok, false);
});

test('ChatGPT "copy" of JSON shown in the chat: escaped \\[ \\] and \\_, all on one line', () => {
  const reply = String.raw`Here are your clips in JSON directly in the chat:

\[ { "start": "00:12", "end": "01:05", "title": "The founder quote", "hook\_line": "Nobody tells you this.", "keywords": \[ "startups", "money" \], "score": 82 }, { "start": "02:00", "end": "02:40", "title": "Second", "score": 70 } \]`;
  const r = ok(reply, 2);
  assert.equal(r.data[0].hook_line, 'Nobody tells you this.');
  assert.deepEqual(r.data[0].keywords, ['startups', 'money']);
  ok(String.raw`Here's the JSON: { "clips": \[ { "start": "00:12", "end": "01:05", "title": "A" } \] }`, 1);
});

test('escaped quotes, HTML entities and bold keys', () => {
  ok(String.raw`Here: [{\"start\":\"00:12\",\"end\":\"01:05\",\"title\":\"A\"}]`, 1);
  const r = ok('[{&quot;start&quot;:&quot;00:12&quot;,&quot;end&quot;:&quot;01:05&quot;,&quot;title&quot;:&quot;A &amp; B&quot;}]', 1);
  assert.equal(r.data[0].title, 'A & B');
  ok('[{ **"start"**: "00:12", **"end"**: "01:05", "title": "A" }]', 1);
});

test('JSON that is not clips gets a message that says so', () => {
  const reply = String.raw`Here's a sample JSON directly in the chat:

{ "name": "John Doe", "age": 25, "email": "john@example.com", "is_active": true, "city": "Sargodha", "country": "Pakistan", "skills": \[ "Python", "JavaScript", "JSON" \] }`;
  const r = parse(reply);
  assert.equal(r.ok, false);
  assert.match(r.error, /has JSON, but not clips/);
  assert.match(r.error, /“name”/);
});
