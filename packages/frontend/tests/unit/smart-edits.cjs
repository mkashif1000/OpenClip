// Run from the repository root: node --test packages/frontend/tests/unit/smart-edits.cjs
// Punch-ins, automatic sound effects and the automatic B-roll crop.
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

const shared = path.resolve(__dirname, '../../../shared/src');
const front = path.resolve(__dirname, '../../src');
const srt = loadTs(path.join(shared, 'utils/srt.ts'));
const extras = loadTs(path.join(shared, 'rendering/captionExtras.ts'));
const camera = loadTs(path.join(front, 'lib/camera.ts'));
const punch = loadTs(path.join(front, 'lib/punchIns.ts'), {
  '@viral-clipper/shared/rendering/captionExtras': extras, '@viral-clipper/shared/utils': srt, '@/lib/camera': camera,
});
const hookOpts = loadTs(path.join(front, 'lib/hookOptions.ts'));
const hook = loadTs(path.join(shared, 'rendering/hook.ts'));
const packs = loadTs(path.join(front, 'lib/sfxPacks.ts'), { react: { useEffect() {}, useState: (v) => [v, () => {}] } });
const sfx = loadTs(path.join(front, 'lib/smartSfx.ts'), {
  '@viral-clipper/shared/rendering/captionExtras': extras, '@viral-clipper/shared/utils': srt, '@/lib/camera': camera, '@/lib/punchIns': punch,
  '@/lib/hookOptions': hookOpts, '@viral-clipper/shared/rendering/hook': hook, '@/lib/sfxPacks': packs,
});
const crop = loadTs(path.join(front, 'lib/smartCrop.ts'));
const names = loadTs(path.join(front, 'lib/shortName.ts'));
const segs = loadTs(path.join(front, 'lib/clipSegments.ts'), { '@viral-clipper/shared/utils': srt });

const line = (a, b, text) => ({ start: srt.secondsToSrtTime(a), end: srt.secondsToSrtTime(b), text });
const entries = [line(0, 2, 'so today we talk'), line(2, 4, 'how I made a million dollars'), line(4, 6, 'it was not easy'), line(6, 8, 'and here is the thing')];

test('punch-ins: the line with the point gets the closest shot', () => {
  const plan = extras.zoomPlan(entries, new Set(), { mode: 'punch', amount: 1.7 });
  assert.ok(plan.some((w) => w.start === 2 && w.amount === 1.7));
});

test('punch-ins: an edited list replaces the automatic plan everywhere', () => {
  const edited = [{ start: 4, end: 5, amount: 1.4 }];
  assert.equal(extras.autoZoomAt(entries, new Set(), 2.5, 1, { mode: 'punch' }, edited), 1);
  assert.equal(extras.autoZoomAt(entries, new Set(), 4.5, 1, { mode: 'punch' }, edited), 1.4);
  const clip = { start_time: 0, end_time: 8, entries, edits: { zooms: [{ id: 'a', ...edited[0] }] } };
  assert.deepEqual(punch.punchIns(clip, { auto_zoom: true }).map((w) => w.start), [4]);
});

test('punch-ins: overlapping edits are tidied, a new one covers the line being said', () => {
  const tidy = punch.tidyPunchIns([{ id: 'b', start: 3, end: 6, amount: 1.2 }, { id: 'a', start: 1, end: 4, amount: 1.2 }]);
  assert.deepEqual(tidy.map((z) => [z.start, z.end]), [[1, 4], [4, 6]]);
  const z = punch.punchInAt({ start_time: 0, end_time: 8, entries }, {}, 2.4);
  assert.equal(z.start, 2);
  assert.ok(z.end > z.start && z.end <= 4);
});

test('sound effects: picked from the words, sparse, never on a B-roll cut, yours kept', () => {
  const clip = { start_time: 0, end_time: 20, entries: [line(0, 2, 'hi there'), line(2, 4, 'we made money'), line(4, 6, 'a mistake'), line(9, 11, 'it finally worked')],
    edits: { brolls: [{ id: 'b', startSec: 9, endSec: 11 }], sfx: [{ id: 'mine', sound: 'pop', at: 1 }] } };
  const out = sfx.withSmartSfx(clip, {}).sfx;
  assert.ok(out.find((s) => s.id === 'mine'));
  const auto = out.filter((s) => s.auto);
  assert.ok(auto.some((s) => s.sound === 'money-register'));
  assert.ok(!auto.some((s) => s.sound === 'notification-error-soft'), 'a second word sound within 5 s is skipped');
  assert.ok(auto.every((s) => Math.abs(s.at - 9) >= 0.5 && Math.abs(s.at - 11) >= 0.5));
});

test('B-roll crop: the slot shape around the subject, nothing when it already fits, hand crops kept', () => {
  const c = crop.cropAround({ x: 0.8, y: 0.5, face: false }, 16 / 9, 9 / 16);
  assert.ok(c.x + c.w <= 1 && c.x > 0.5 && c.h === 1);
  assert.equal(crop.cropAround({ x: 0.5, y: 0.5, face: false }, 16 / 9, 16 / 9), null);
  assert.equal(crop.needsSmartCrop({ crop: { x: 0, y: 0, w: 1, h: 1 } }, 9 / 16), false);
  assert.equal(crop.needsSmartCrop({ crop: null, cropAuto: 'hand' }, 9 / 16), false);
  assert.equal(crop.needsSmartCrop({ crop: null }, 9 / 16), true);
  assert.equal(crop.needsSmartCrop({ crop: c, cropAuto: crop.cropKey(9 / 16) }, 9 / 16), false);
  assert.equal(crop.needsSmartCrop({ crop: c, cropAuto: crop.cropKey(9 / 16), placement: { x: 0, y: 0, w: 1, h: 0.5 } }, 9 / 16), true);
});

test('names end on a whole word', () => {
  assert.equal(names.projectTitle('Jesse on Scott Galloway is a two faced fraud, and if Elon Musk was a democrat, S'),
    'Jesse on Scott Galloway is a two faced fraud, and if Elon Musk was a democrat…');
  assert.equal(names.shortName('short name', 80), 'short name');
});

test('edited punch-ins follow stitched clips', () => {
  const out = segs.remapSpansToSegments([{ start: 12, end: 15, amount: 1.3 }], [{ start: 20, end: 22 }, { start: 10, end: 14 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), [{ start: 4, end: 6, amount: 1.3 }]);
});

test('one camera setting everywhere, and the opening card grow time is a setting', () => {
  // A kit's punch-ins read as punch-ins (not "off"), and setting them again changes nothing else.
  assert.equal(camera.cameraMode({ camera_style: 'punch' }), 'punch');
  assert.equal(camera.cameraMode({ auto_zoom: true }), 'subtle');
  assert.equal(camera.cameraMode({}), 'off');
  assert.deepEqual(camera.cameraPatch('punch', { punch_amount: 1.35 }), { auto_zoom: undefined, camera_style: 'punch', punch_amount: 1.35 });
  assert.equal(camera.zoomOn(camera.cameraPatch('punch', {})), true);
  assert.equal(camera.zoomOn(camera.cameraPatch('off', {})), false);
  assert.equal(camera.nearestZoomSize(1.7), '1.7');

  const hook = loadTs(path.join(shared, 'rendering/hook.ts'));
  const opts = { widthPct: 90, heightPct: 50, yPct: 20, radiusPct: 10 };
  // Default: grown 0.6 s after the end; a 2 s grow is still a card at 1 s.
  assert.equal(hook.hookRectAt(4.7, 4, 1080, 1920, opts), null);
  const slow = hook.hookRectAt(5, 4, 1080, 1920, { ...opts, growSec: 2 });
  assert.ok(slow && slow.p > 0 && slow.p < 1);
  assert.equal(hook.hookRectAt(6.1, 4, 1080, 1920, { ...opts, growSec: 2 }), null);
  // How it grows: a quarter of the way in, quick is furthest, smooth is behind steady.
  const at = (ease) => hook.hookRectAt(4.15, 4, 1080, 1920, { ...opts, ease }).p;
  assert.ok(at('quick') > at('steady') && at('steady') > at('smooth'));
  assert.ok(Math.abs(at('steady') - 0.25) < 1e-9);
  // The title: slides up and fades by default, fades in place, or stays.
  assert.deepEqual(hook.hookTitleMotion(0.5, 1000, {}), { offsetY: -150, alpha: 0.5 });
  assert.deepEqual(hook.hookTitleMotion(0.5, 1000, { titleExit: 'fade' }), { offsetY: 0, alpha: 0.5 });
  assert.deepEqual(hook.hookTitleMotion(0.5, 1000, { titleExit: 'stay' }), { offsetY: 0, alpha: 1 });
  // Captions in the card: 86 % of the card height by default, or where the kit says.
  const rect = { x: 0, y: 100, w: 500, h: 1000, radius: 0 };
  assert.equal(hook.hookCaptionCenter(rect, 0, 0), 960);
  assert.equal(hook.hookCaptionCenter(rect, 0, 0, { captionPct: 50 }), 600);
});
