// Run from the repository root: node --test packages/frontend/tests/unit/names.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const file = path.resolve(__dirname, '../../src/lib/namedEntities.ts');
const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, require);
const { spokenNames } = mod.exports;

const words = (text) => { let t = 0; return text.split(' ').map((w) => ({ text: w, t0: t, t1: (t += 0.3) - 0.05 })); };

test('names said in a sentence are found once each, with when they are said', () => {
  const w = words('So I was talking to my friend and Elon Musk said Tesla, Apple and Google are racing. Then we flew to New York with Bank of America people. Yeah, Monday was fine. Elon Musk again.');
  const found = spokenNames(w);
  assert.deepEqual(found.map((n) => n.name), ['Elon Musk', 'Tesla', 'Apple', 'Google', 'New York', 'Bank of America']);
  assert.equal(found[0].t0, w.find((x) => x.text === 'Elon').t0);
});

test('sentence starts, "I", days and plain words are not names', () => {
  assert.deepEqual(spokenNames(words('Money is great. I think Monday is fine. So we went home.')).map((n) => n.name), []);
});

test('only names inside the clip range count', () => {
  const w = words('We met Elon Musk and later Jeff Bezos too');
  const bezos = w.find((x) => x.text === 'Jeff').t0;
  assert.deepEqual(spokenNames(w, bezos - 0.01).map((n) => n.name), ['Jeff Bezos']);
});
