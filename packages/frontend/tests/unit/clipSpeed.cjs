'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const loadTs = (absPath, stubs = {}) => {
  const code = ts.transpileModule(readFileSync(absPath, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => (Object.hasOwn(stubs, id) ? stubs[id] : require(id)));
  return mod.exports;
};
const front = path.join(__dirname, '..', '..', 'src');
const sp = loadTs(path.join(front, 'lib/clipSpeed.ts'));
const { stretchStereo } = loadTs(path.join(front, 'services/timeStretch.ts'));
const near = (a, b, tol = 0.02) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('a steady 2x halves the clip, and source and output times map both ways', () => {
  const clip = { start_time: 10, end_time: 20, edits: { speed: { rate: 2 } } };
  const f = sp.speedFn(clip);
  const map = sp.makeOutMap([{ start: 10, end: 20 }], f);
  near(map.duration, 5);
  near(map.srcAt(2.5), 15);
  near(map.outAt(15), 2.5);
  assert.equal(sp.speedFn({ ...clip, edits: { speed: { rate: 1 } } }), null);
});

test('cuts and speed together: the cut is skipped, the rest plays at speed', () => {
  const map = sp.makeOutMap([{ start: 0, end: 4 }, { start: 6, end: 10 }], () => 0.5);
  near(map.duration, 16);
  assert.equal(map.outAt(5), null);
  near(map.outAtClamped(5), 8);
  near(map.srcAt(9), 6.5);
});

test('a curve: speeds between points, kept within 0.25x to 4x', () => {
  const curve = [{ x: 0, y: 1 }, { x: 1, y: 4 }];
  near(sp.curveAt(curve, 0.5), 2);
  near(sp.curveAt([{ x: 0, y: 10 }], 0.5), 4);
  const d = sp.spedDuration({ start_time: 0, end_time: 10, edits: { speed: { curve } } });
  assert.ok(d > 2.5 && d < 10);
  const map = sp.makeOutMap([{ start: 0, end: 8 }, { start: 8, end: 10 }], () => 2);
  near(sp.retimeJoined([{ start: 0, end: 8 }, { start: 8, end: 10 }], map)(9), 4.5);
});

test('time stretch: 2x gives half the audio, 0.5x twice, the pitch window is kept', () => {
  const sr = 8000, n = sr * 2;
  const pcm = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const v = Math.sin((2 * Math.PI * 440 * i) / sr) * 0.5; pcm[i * 2] = v; pcm[i * 2 + 1] = v; }
  near(stretchStereo(pcm, sr, 0, () => 2).length / 2 / sr, 1, 0.01);
  near(stretchStereo(pcm, sr, 0, () => 0.5).length / 2 / sr, 4, 0.01);
  // Same tone: count zero crossings in the middle second of the slowed audio.
  const slow = stretchStereo(pcm, sr, 0, () => 0.5);
  let z = 0;
  for (let i = sr + 1; i < sr * 2; i++) if ((slow[i * 2 - 2] < 0) !== (slow[i * 2] < 0)) z++;
  near(z / 2, 440, 25);
});
