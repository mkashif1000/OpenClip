// Run from the repository root: node --test packages/frontend/tests/unit/captions-cut.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const file = path.resolve(__dirname, '../../../shared/src/rendering/wordTimes.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, require);
const { dropCutWords } = mod.exports;

test('a cut word leaves its caption line; the rest of the line stays in time', () => {
  const entries = [{ text: 'Then when asked for his name' }, { text: 'He looks like him.' }];
  const times = [[[28.9, 29.28], [29.28, 29.7], [29.7, 29.94], [29.94, 30.18], [30.18, 30.3], [30.3, 30.6]], [[31, 31.3], [31.3, 31.6], [31.6, 31.8], [31.8, 32]]];
  const keeps = [{ start: 20, end: 28.9 }, { start: 29.285, end: 40 }];
  const out = dropCutWords(entries, times, keeps);
  assert.equal(out.entries[0].text, 'when asked for his name');
  assert.equal(out.wordTimes[0].length, 5);
  assert.equal(out.entries[1].text, 'He looks like him.');
});

test('a line cut completely is dropped; lines without word timing are left alone', () => {
  const entries = [{ text: 'Not good.' }, { text: 'No timing here' }, { text: 'So we go' }];
  const times = [[[10, 10.4], [10.4, 10.8]], null, [[12, 12.2], [12.2, 12.4], [12.4, 12.6]]];
  const out = dropCutWords(entries, times, [{ start: 11, end: 20 }]);
  assert.deepEqual(out.entries.map((e) => e.text), ['No timing here', 'So we go']);
  assert.equal(out.wordTimes.length, 2);
});

test('no cuts: unchanged', () => {
  const entries = [{ text: 'a b' }];
  const times = [[[0, 1], [1, 2]]];
  assert.deepEqual(dropCutWords(entries, times, null).entries, entries);
});
