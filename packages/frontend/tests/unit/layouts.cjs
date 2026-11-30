// Run from the repository root: node --test packages/frontend/tests/unit/layouts.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const load = (rel, stubs = {}) => {
  const file = path.resolve(__dirname, '../../src', rel);
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => stubs[id] ?? require(id));
  return mod.exports;
};
const planner = load('services/layoutPlanner.ts');
const geometryFile = path.resolve(__dirname, '../../../shared/src/rendering/geometry.ts');
const geoCode = ts.transpileModule(readFileSync(geometryFile, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const geoMod = { exports: {} };
new Function('module', 'exports', 'require', geoCode)(geoMod, geoMod.exports, require);
const geometry = geoMod.exports;

const samples = (labels, step = 0.5, start = 0) => labels.map((l, i) => ({
  t: start + step / 2 + i * step, layout: l,
  ...(l === 'screen' ? { crops: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.02, y: 0.62 + (i % 3) * 0.001, w: 0.35, h: 0.34 }] } : {}),
}));

test('one person, then screen share: two segments that cover the clip exactly', () => {
  const segs = planner.buildLayoutSegments(samples([...Array(20).fill('fill'), ...Array(20).fill('screen')]), 0, 20);
  assert.deepEqual(segs.map((s) => [s.layout, +s.start.toFixed(2), +s.end.toFixed(2)]), [['fill', 0, 10], ['screen', 10, 20]]);
  assert.equal(segs[1].crops.length, 2);
  assert.equal(segs[1].crops[1].x, 0.02);
});

test('a single odd sample is ignored and short stretches join their neighbour', () => {
  const blip = planner.buildLayoutSegments(samples([...Array(8).fill('fill'), 'screen', ...Array(8).fill('fill')]), 0, 8.5);
  assert.deepEqual(blip.map((s) => s.layout), ['fill']);
  const short = planner.buildLayoutSegments(samples([...Array(8).fill('fill'), 'screen', 'screen', ...Array(8).fill('fill')]), 0, 9);
  assert.deepEqual(short.map((s) => s.layout), ['fill']);
});

test('switches can happen more than once in one clip', () => {
  const segs = planner.buildLayoutSegments(samples([...Array(6).fill('fill'), ...Array(6).fill('screen'), ...Array(6).fill('split-2h')]), 0, 9);
  assert.deepEqual(segs.map((s) => s.layout), ['fill', 'screen', 'split-2h']);
});

test('a small face near a corner counts as a camera box; a big centred face does not', () => {
  assert.ok(planner.cornerFace([{ x: 0.1, y: 0.72, w: 0.09, h: 0.16, confidence: 0.9 }]));
  assert.equal(planner.cornerFace([{ x: 0.38, y: 0.2, w: 0.25, h: 0.45, confidence: 0.95 }]), null);
  assert.equal(planner.cornerFace([{ x: 0.45, y: 0.7, w: 0.08, h: 0.14, confidence: 0.9 }]), null);
});

test('the camera box is found from its four straight edges', () => {
  const W = 320, H = 180;
  const gray = new Uint8Array(W * H).fill(230);
  // Busy "screen": a few short lines that must not be taken for box edges.
  for (let y = 10; y < 60; y += 7) for (let x = 120; x < 300; x++) gray[y * W + x] = 40;
  // Camera box bottom-left: x 6..118, y 112..174, darker inside.
  for (let y = 112; y < 174; y++) for (let x = 6; x < 118; x++) gray[y * W + x] = 90 + ((x * 7 + y * 3) % 30);
  const face = { x: 40 / W, y: 120 / H, w: 30 / W, h: 30 / H, confidence: 0.9 };
  const box = planner.findCameraBox(gray, W, H, face);
  assert.ok(box, 'box found');
  assert.ok(Math.abs(box.x * W - 6) <= 2 && Math.abs((box.x + box.w) * W - 118) <= 2, `x ${box.x * W}..${(box.x + box.w) * W}`);
  assert.ok(Math.abs(box.y * H - 112) <= 2 && Math.abs((box.y + box.h) * H - 174) <= 2, `y ${box.y * H}..${(box.y + box.h) * H}`);
  assert.ok(planner.boxEdgeScore(gray, W, H, box) >= 0.5);
  const plain = new Uint8Array(W * H).fill(120);
  assert.equal(planner.findCameraBox(plain, W, H, face), null);
  assert.ok(planner.boxEdgeScore(plain, W, H, box) < 0.2);
});

test('what you changed by hand survives a new check', () => {
  const fresh = [{ start: 0, end: 10, layout: 'fill' }, { start: 10, end: 20, layout: 'screen', crops: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0.6, w: 0.3, h: 0.3 }] }];
  // Boxes moved on a screen-share stretch, and a stretch switched by hand to screen share.
  const old = [
    { start: 3, end: 6, layout: 'screen', crops: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.2, y: 0.5, w: 0.3, h: 0.3 }], edited: true },
    { start: 12, end: 20, layout: 'screen', crops: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.1, y: 0.5, w: 0.3, h: 0.3 }], edited: true },
  ];
  const merged = planner.keepEditedSegments(fresh, old);
  assert.deepEqual(merged.map((s) => [s.layout, s.start, s.end, !!s.edited]),
    [['fill', 0, 3, false], ['screen', 3, 6, true], ['fill', 6, 10, false], ['screen', 10, 12, false], ['screen', 12, 20, true]]);
  assert.equal(merged[4].crops[1].x, 0.1);
  assert.deepEqual(planner.keepEditedSegments(fresh, undefined), fresh);
});

test('the segment at a time, and the screen-share layout regions', () => {
  const segs = [{ start: 0, end: 10, layout: 'fill' }, { start: 10, end: 20, layout: 'screen' }];
  assert.equal(geometry.layoutSegmentAt(segs, 9.99).layout, 'fill');
  assert.equal(geometry.layoutSegmentAt(segs, 10).layout, 'screen');
  assert.equal(geometry.layoutSegmentAt(segs, 20), null);
  const regions = geometry.getSplitRegions('screen');
  assert.equal(regions.length, 2);
  assert.equal(regions[0].out.h + regions[1].out.h, 1);
  assert.equal(geometry.layoutSeam('screen'), geometry.SCREEN_PANE_H);
});

test('three people: one large on top, two side by side below, filling the frame', () => {
  const r = geometry.getSplitRegions('split-3');
  assert.deepEqual(r.map((x) => x.out), [{ x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }]);
  assert.equal(geometry.layoutSeam('split-3'), 0.5);
  const q = geometry.getSplitRegions('split-4').map((x) => x.out);
  assert.equal(q.length, 4); assert.ok(q.every((o) => o.w === 0.5 && o.h === 0.5), 'four equal boxes');
});

test('panes: same picture for preview and export, floating boxes, divider lines', () => {
  const W = 1080, H = 1920, A = 16 / 9;
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  // Three people with a divider: one line across, one down the bottom half.
  const s3 = geometry.segmentPanes({ start: 0, end: 5, layout: 'split-3' }, A, W, H, { divider: { color: '#fff', px: 6 } });
  assert.equal(s3.panes.length, 3);
  const across = s3.lines.filter((l) => near(l.y + l.h / 2, 960));
  assert.equal(across.reduce((n, l) => n + l.w, 0), 1080, 'line all the way across the middle');
  assert.ok(s3.lines.some((l) => near(l.x + l.w / 2, 540) && l.y === 960), 'line between the two below');
  // Gameplay, floating: the game fills the frame, the camera box sits where asked, drawn last.
  const g = geometry.segmentPanes({ start: 0, end: 5, layout: 'gameplay' }, A, W, H, { gameplayCam: 'float', camBox: { x: 24, y: 15, w: 40 } });
  assert.deepEqual(g.panes[0].out, { x: 0, y: 0, w: W, h: H });
  assert.ok(g.panes[1].float && near(g.panes[1].out.w, 432) && near(g.panes[1].out.x + g.panes[1].out.w / 2, 0.24 * W));
  assert.equal(g.seam, null);
  // Screen share, floating host: the whole screen fits the width, never zoomed.
  const sc = geometry.segmentPanes({ start: 0, end: 5, layout: 'screen', crops: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.02, y: 0.62, w: 0.35, h: 0.34 }] }, A, W, H, { screenCam: 'float' });
  assert.ok(near(sc.panes[0].out.w, W) && near(sc.panes[0].out.h, W / A));
  assert.deepEqual(sc.panes[0].src, { x: 0, y: 0, w: 1, h: 1 });
  // Screen share, host below with a third of the frame: screen pane is two thirds high.
  const third = geometry.segmentPanes({ start: 0, end: 5, layout: 'screen', crops: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.02, y: 0.62, w: 0.35, h: 0.34 }] }, A, W, H, { screenCamShare: 0.34 });
  assert.ok(Math.abs(third.seam - 0.62) < 0.05, `screen pane ~ two thirds (got ${third.seam})`);
  // Boxes moved by hand keep their own shape.
  const edited = geometry.segmentPanes({ start: 0, end: 5, layout: 'screen', edited: true, crops: [{ x: 0, y: 0, w: 1, h: 1 }, { x: 0.02, y: 0.62, w: 0.35, h: 0.34 }] }, A, W, H, { screenCamShare: 0.34 });
  assert.ok(Math.abs(edited.seam - 0.32) < 0.01);
});
