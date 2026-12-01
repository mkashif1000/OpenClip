// Run from the repository root: node --test packages/frontend/tests/unit/auto-split.cjs
// Deterministic policy and pipeline tests; detector/decoder are isolated, not an accuracy benchmark.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const services = path.resolve(__dirname, '../../src/services');

function loadTs(name, dependencies = {}, globals = {}) {
  const filename = path.join(services, name);
  const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filename,
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports, Uint8ClampedArray, Uint8Array, Int32Array, console: { ...console, warn() {} }, ...globals,
    require(id) {
      assert.ok(Object.hasOwn(dependencies, id), `Unexpected dependency: ${id}`);
      return dependencies[id];
    },
  }, { filename });
  return exports;
}

const policy = loadTs('autoSplitPolicy.ts');
const screenPolicy = loadTs('screenSharePolicy.ts', { './autoSplitPolicy': policy });
const detection = (x, score = 0.96, side = 85) => ({
  boundingBox: { originX: x, originY: 115, width: side, height: side },
  categories: [{ score }],
});
const two = () => [detection(125), detection(540)];
const pair = () => policy.selectAutoSplitFaces(two(), 768, 432);

test('two-face selection ignores faint extras but rejects uncertain, tiny, overlapping or a confident third face', () => {
  assert.ok(pair());
  // A faint, tiny background report no longer cancels a clear two-shot.
  assert.ok(policy.selectAutoSplitFaces([...two(), detection(350, .41, 12)], 768, 432));
  for (const detections of [[], [detection(125)], [detection(125), detection(540, .5)],
    [detection(125), detection(540, .96, 10)], [detection(125), detection(130)],
    [detection(-40), detection(540)], [...two(), detection(330, .9)],
    [detection(125), { boundingBox: detection(540).boundingBox }],
    [detection(125), detection(540, NaN)]]) {
    assert.equal(policy.selectAutoSplitFaces(detections, 768, 432), null);
  }
});

test('close-up two-shots and small wide-shot faces both produce crops', () => {
  const close = policy.selectAutoSplitFaces([detection(90, .95, 170), detection(500, .95, 170)], 768, 432);
  assert.ok(close, 'large faces are accepted');
  const crops = policy.buildAutoSplitCrops(close, 1920, 1080, 1080, 1920);
  assert.ok(crops, 'crop is capped to the frame instead of rejected');
  crops.forEach((c) => assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9));
  const wide = policy.selectAutoSplitFaces([detection(200, .8, 30), detection(520, .8, 30)], 768, 432);
  assert.ok(wide && policy.buildAutoSplitCrops(wide, 1920, 1080, 1080, 1920), 'small faces in a wide shot split');
});

test('both crops stay bounded, match pane aspect and exclude the other face', () => {
  const faces = pair();
  const crops = policy.buildAutoSplitCrops(faces, 1920, 1080, 720, 1280);
  assert.ok(crops);
  crops.forEach((crop, i) => {
    assert.ok(crop.x >= 0 && crop.y >= 0 && crop.x + crop.w <= 1 && crop.y + crop.h <= 1);
    assert.ok(Math.abs(crop.w * 1920 / (crop.h * 1080) - 720 / 640) < 1e-10);
    assert.equal(policy.autoSplitRectsOverlap(crop, faces[1 - i]), false);
    assert.ok(policy.autoSplitRectsOverlap(crop, faces[i]));
  });
  assert.equal(policy.buildAutoSplitCrops(faces, 1920, 1080, 1280, 720), null);
});

test('presence never interpolates and short runs are removed with inward boundary guards', () => {
  assert.equal(policy.getAutoSplitRunWindow(0, 1, 30, 0), null);
  assert.equal(policy.getAutoSplitRunWindow(0, 13, 30, 400000), null);
  assert.equal(policy.getAutoSplitRunWindow(0, 30, 30, 0), null);
  const span = policy.getAutoSplitRunWindow(10, 40, 30, 966667);
  assert.equal(span.start, 12);
  assert.equal(span.end, 38);
});

test('cuts, geometry jumps, stale frames and edited time jumps break continuity', () => {
  assert.equal(policy.isAutoSplitPairContinuous(pair(), pair()), true);
  const shifted = pair().map(face => ({ ...face, x: face.x + .1 }));
  assert.equal(policy.isAutoSplitPairContinuous(pair(), shifted), false);
  assert.equal(policy.isAutoSplitSourceFrameFresh(1, 1000000), true);
  assert.equal(policy.isAutoSplitSourceFrameFresh(1.2, 1000000), false);
  assert.equal(policy.isAutoSplitSourceFrameFresh(1, 1033333), false);
  assert.equal(policy.isAutoSplitSourceContinuous(1, 1 + 1 / 30, 1000000, 1033333, 30), true);
  assert.equal(policy.isAutoSplitSourceContinuous(1, 2, 1000000, 2000000, 30), false);
  assert.equal(policy.isAutoSplitHardCut(new Uint8Array(16), new Uint8Array(16)), false);
  assert.equal(policy.isAutoSplitHardCut(new Uint8Array(16), new Uint8Array(16).fill(255)), true);
});

async function analyze({ count = 60, times, facesAt = () => two(), cutAt = Infinity,
  failAt = Infinity, timestampAt, abortAt = Infinity, dropLast = false,
  autoSplitFaces = true, autoSplitScreenShare = false, screenAt = () => null } = {}) {
  const frameSrcTimes = times ?? Float64Array.from({ length: count }, (_, i) => i / 30);
  let current = -1;
  const controller = new AbortController();
  const progress = [];
  const { buildAutoSplitFrames } = loadTs('autoSplitAnalyzer.ts', {
    './autoSplitPolicy': policy,
    './screenSharePolicy': { ...screenPolicy, analyzeScreenShareFrame: () => screenAt(current) },
    './screenShareDetector': { detectScreenShareFaces: (_d, _s, _w, _h, _c, faces) => faces },
    './faceTracker': { getFaceDetector: async () => ({ detect: () => ({ detections: facesAt(current) }) }) },
    './mp4Decoder': { decodeClipFrames: async job => {
      assert.equal(job.frameTimes.total, frameSrcTimes.length);
      for (let i = 0; i < frameSrcTimes.length - Number(dropLast); i++) {
        current = i;
        assert.equal(job.frameTimes.at(i), frameSrcTimes[i]);
        if (i === failAt) throw new Error('Decode failed midway');
        if (i === abortAt) controller.abort();
        job.onFrame({ timestamp: timestampAt ? timestampAt(i) : Math.round(frameSrcTimes[i] * 1e6),
          displayWidth: 1920, displayHeight: 1080 }, i);
      }
      return frameSrcTimes.length - Number(dropLast);
    } },
  }, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({
    drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(32 * 18 * 4).fill(current >= cutAt ? 255 : 0) }),
  }) }) } });
  const frames = await buildAutoSplitFrames({ file: {}, frameSrcTimes, fps: 30,
    outputWidth: 720, outputHeight: 1280, autoSplitFaces, autoSplitScreenShare,
    signal: controller.signal, onProgress: n => progress.push(n) });
  return { frames, progress };
}

test('exact-frame analyzer splits a sustained shot edge to edge, never single-face or one-frame flashes', async () => {
  const { frames, progress } = await analyze();
  // The clip starts and ends on shot boundaries, so no guard frames are trimmed.
  assert.ok(frames.every(Boolean));
  assert.equal(frames[20].sourceTimestampUs, Math.round(20 / 30 * 1e6));
  assert.equal(progress.at(-1), 60);
  const single = await analyze({ facesAt: () => [detection(125)] });
  const flash = await analyze({ facesAt: i => i === 30 ? two() : [detection(125)] });
  assert.ok(single.frames.every(frame => frame === null));
  assert.ok(flash.frames.every(frame => frame === null));
});

test('a short detection dropout inside one shot is bridged with interpolated crops', async () => {
  const { frames } = await analyze({ facesAt: i => i === 30 ? [detection(125)] : two() });
  for (let i = 25; i <= 35; i++) assert.ok(frames[i], `bridged at ${i}`);
  assert.equal(frames[30].sourceTimestampUs, Math.round(30 / 30 * 1e6));
  // A long gap (> 0.4 s) is not bridged.
  const long = await analyze({ facesAt: i => i >= 20 && i < 40 ? [detection(125)] : two() });
  for (let i = 20; i < 40; i++) assert.equal(long.frames[i], null);
});

test('scene cuts and silence cuts switch on the exact frame', async () => {
  const scene = await analyze({ cutAt: 30, facesAt: i => i < 30 ? two() : [detection(125)] });
  assert.ok(scene.frames[29], 'split holds through the last frame before the cut');
  assert.equal(scene.frames[30], null, 'and ends exactly on the cut');
  const times = Float64Array.from({ length: 60 }, (_, i) => i / 30 + (i >= 30 ? 4 : 0));
  const edited = await analyze({ times });
  assert.ok(edited.frames[29] && edited.frames[30]);
  assert.equal(edited.frames[32].sourceTimestampUs, Math.round(times[32] * 1e6));
});

test('decoder failure/incomplete passes fail closed and cancellation propagates', async () => {
  assert.ok((await analyze({ failAt: 40 })).frames.every(frame => frame === null));
  assert.ok((await analyze({ dropLast: true })).frames.every(frame => frame === null));
  assert.ok((await analyze({ timestampAt: () => 0 })).frames.every(frame => frame === null));
  await assert.rejects(analyze({ abortAt: 35 }), { name: 'AbortError' });
});

function renderer() {
  const images = [], subtitles = [], fills = [];
  const geometry = { SPLIT_LAYOUTS: new Set(), getSplitRegions: () => [],
    getBoxRect: (w, h) => ({ x: 0, y: 0, w, h, radius: 0 }), roundRect() {},
    layoutSegmentAt: () => null, layoutSeam: () => null, screenLayoutPanes: () => null, screenSplitOf: () => 0.32, fillFocusAt: () => null,
    segmentPanes: () => ({ panes: [], lines: [], seam: null }) };
  const { renderFrame } = loadTs('canvasRenderer.ts', {
    '@viral-clipper/shared/rendering/subtitleConfig': { subtitleStyleFromConfig: style => ({ ...style }) },
    '@viral-clipper/shared/rendering/titleConfig': { titleStyleFromConfig: style => style },
    '@viral-clipper/shared/rendering/overlays': {
      drawTitleOverlay() {}, drawLogoOverlay() {},
      drawSubtitleOverlay: (_ctx, _entries, _time, _start, style) => subtitles.push(style),
    },
    '@viral-clipper/shared/rendering/geometry': geometry,
    '@/lib/layoutLook': { layoutLookFrom: () => ({}) },
    '@viral-clipper/shared/rendering/scale': { scaleSubtitleConfig: style => style, scaleTitleConfig: style => style },
    '@viral-clipper/shared/rendering/frames': { drawPostFrame() {}, drawPostMediaBorder() {}, frameBackground: () => '#000', isPostFrame: () => false },
    '@viral-clipper/shared/rendering/captionExtras': { autoZoomAt: () => 1, keywordSet: () => new Set(), censorText: (t) => t },
    '@/lib/clipExtras': { buildClipExtras: () => null },
    '@/lib/hookOptions': { hookOptionsFrom: () => null },
    '@/lib/camera': { cameraFrom: () => undefined, zoomOn: () => false },
    '@viral-clipper/shared/rendering/hook': { hookCaptionCenter: () => 0, hookEndSec: () => 4, hookRectAt: () => null },
    '@viral-clipper/shared/rendering/brollFx': { drawGlowBg() {}, drawHud() {}, gradeFilter: () => 'none' },
    '@viral-clipper/shared/rendering/videoGrade': { drawVignette() {}, videoGradeFilter: () => 'none', videoVignette: () => 0 },
    '@viral-clipper/shared/rendering/cards': { drawClipExtras() {}, hasClipExtras: () => false },
    '@/lib/captionEntries': { captionEntries: (clip) => clip.entries || [], isTranslated: () => false, entrySpeakers: () => [] },
  });
  const ctx = new Proxy({ drawImage: (...args) => images.push(args), fillRect: (...args) => fills.push(args) }, {
    get: (target, key) => target[key] ?? (() => {}),
  });
  const styleConfig = { export: { auto_split_faces: true, auto_split_center_captions: true },
    subtitle: { margin_v: 120, enabled: true }, title: {} };
  const source = { timestamp: 1000000, displayWidth: 1920, displayHeight: 1080 };
  const candidate = { sourceTimestampUs: 1000000,
    crops: policy.buildAutoSplitCrops(pair(), 1920, 1080, 720, 1280) };
  const base = { video: source, canvas: { getContext: () => ctx },
    currentTimeSec: 1, clipStartSec: 0, clip: { title: '', entries: [{}] },
    styleConfig, width: 720, height: 1280, layoutType: 'standard', autoSplitFrame: candidate };
  return { draw: changes => renderFrame({ ...base, ...changes }), images, subtitles, fills, base, candidate };
}

test('rendering uses different aspect-correct crops and centers only actual split captions', () => {
  const r = renderer();
  r.draw();
  assert.equal(r.images.length, 2);
  assert.equal(r.images[0].length, 9);
  assert.deepEqual(r.images[0].slice(5), [0, 0, 720, 640]);
  assert.deepEqual(r.images[1].slice(5), [0, 640, 720, 640]);
  assert.notEqual(r.images[0][1], r.images[1][1]);
  assert.equal(r.subtitles[0].visualCenterY, 640);
  assert.equal(r.subtitles[0].positionX, 50);
  assert.equal(r.subtitles[0].textAlign, 'center');
  assert.equal(r.base.styleConfig.subtitle.visualCenterY, undefined);
  r.draw({ autoSplitFrame: null });
  assert.equal(r.images.length, 3);
  assert.equal(r.subtitles[1].visualCenterY, undefined);
  assert.equal(r.subtitles[1].margin_v, 120);
});

test('timestamp mismatch, unverified seeking, bad crops and disabled parent all stay unsplit', () => {
  const cases = [r => ({ video: { ...r.base.video, timestamp: 1000001 } }),
    r => ({ video: { ...r.base.video, videoWidth: 1920, videoHeight: 1080 } }),
    r => ({ video: { displayWidth: 1920, displayHeight: 1080 } }),
    r => ({ autoSplitFrame: { ...r.candidate, crops: [{ x: -1, y: 0, w: 1, h: 1 }, r.candidate.crops[1]] } }),
    r => ({ autoSplitFrame: { ...r.candidate, crops: [r.candidate.crops[0], r.candidate.crops[0]] } }),
    r => ({ styleConfig: { ...r.base.styleConfig, export: { auto_split_faces: false, auto_split_center_captions: true } } }),
    () => ({ width: 1280, height: 720 }), () => ({ layoutType: 'boxed' })];
  for (const change of cases) {
    const r = renderer(); r.draw(change(r));
    assert.equal(r.images.length, 1);
    assert.equal(r.subtitles[0].visualCenterY, undefined);
  }
});

test('caption preference is independent, preserves disabled captions and never mutates stored style', () => {
  for (const enabled of [true, false]) {
    const r = renderer();
    const styleConfig = { ...r.base.styleConfig, subtitle: { enabled, margin_v: 77 },
      export: { auto_split_faces: true, auto_split_center_captions: false } };
    r.draw({ styleConfig });
    assert.equal(r.images.length, 2);
    assert.equal(r.subtitles[0].visualCenterY, undefined);
    assert.equal(r.subtitles[0].enabled, enabled);
    assert.deepEqual(styleConfig.subtitle, { enabled, margin_v: 77 });
  }
});

function screenPixels({ document = true, webcam = true, mirrorX = false, mirrorY = false } = {}) {
  const width = 768, height = 432;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const put = (x, y, rgb) => {
    x = mirrorX ? width - x - 1 : x; y = mirrorY ? height - y - 1 : y;
    pixels.set([...rgb, 255], (y * width + x) * 4);
  };
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) put(x, y, [0, 0, 0]);
  if (webcam) for (let y = 270; y < 414; y++) for (let x = 24; x < 280; x++) {
    const variation = (x * 7 + y * 11) % 70;
    put(x, y, [110 + variation, 35 + variation, 45 + variation]);
  }
  if (document) {
    for (let y = 130; y < 250; y++) for (let x = 330; x < 555; x++) put(x, y, [245, 245, 245]);
    for (let y = 143; y < 239; y += 9) for (let x = 342; x < 541; x += 9) {
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) put(x + dx, y + dy, [20, 20, 20]);
    }
  }
  const x = 105, y = 301, w = 59, h = 61;
  const face = { boundingBox: { originX: mirrorX ? width - x - w : x,
    originY: mirrorY ? height - y - h : y, width: w, height: h }, categories: [{ score: .97 }] };
  return { pixels, width, height, sourceWidth: width, sourceHeight: height,
    outputWidth: 720, outputHeight: 1280, detections: [face] };
}

test('screen-share requires both rectangular inset proof and external text proof', () => {
  const image = screenPixels();
  const result = screenPolicy.analyzeScreenShareFrame(image);
  assert.ok(result, 'verified textured inset plus document should be accepted');
  assert.equal(result.splitRatio, .6);
  assert.ok(Math.abs(result.webcam.x - 24 / 768) < .005);
  assert.ok(result.crops[0].x > .4 && result.crops[0].w < .35, 'isolated document is enlarged');
  assert.equal(screenPolicy.analyzeScreenShareFrame(screenPixels({ document: false })), null);
  assert.equal(screenPolicy.analyzeScreenShareFrame(screenPixels({ webcam: false })), null);
  assert.equal(screenPolicy.analyzeScreenShareFrame({ ...image, detections: [...image.detections, detection(400)] }), null);
  assert.equal(screenPolicy.analyzeScreenShareFrame({ ...image, pixels: new Uint8ClampedArray(4) }), null);
  assert.equal(screenPolicy.analyzeScreenShareFrame({ ...image, detections: [{ ...image.detections[0], categories: [{ score: .84 }] }] }), null);
});

test('verified inset geometry supports all four corners', () => {
  for (const mirrorX of [false, true]) for (const mirrorY of [false, true]) {
    const result = screenPolicy.analyzeScreenShareFrame(screenPixels({ mirrorX, mirrorY }));
    assert.ok(result, `corner x=${mirrorX} y=${mirrorY}`);
    assert.equal(result.webcam.x > .5, mirrorX);
    assert.equal(result.webcam.y < .5, mirrorY);
  }
});

test('screen-share runs, mid-shot mode switches are guarded, one-frame misses are bridged', async () => {
  const candidate = screenPolicy.analyzeScreenShareFrame(screenPixels());
  assert.ok(candidate);
  const only = await analyze({ autoSplitFaces: false, autoSplitScreenShare: true,
    screenAt: () => candidate, facesAt: () => [] });
  assert.equal(only.frames[15].kind, 'screen-share');
  assert.equal(only.frames[15].splitRatio, .6);
  const disabled = await analyze({ autoSplitFaces: false, screenAt: () => candidate });
  assert.ok(disabled.frames.every(frame => frame === null));
  const changed = await analyze({ autoSplitScreenShare: true, screenAt: i => i < 30 ? candidate : null });
  for (let i = 28; i < 32; i++) assert.equal(changed.frames[i], null);
  assert.equal(changed.frames[27].kind, 'screen-share');
  assert.equal(changed.frames[32].kind, undefined);
  const miss = await analyze({ autoSplitFaces: false, autoSplitScreenShare: true,
    screenAt: i => i === 30 ? null : candidate });
  for (let i = 28; i < 33; i++) assert.equal(miss.frames[i].kind, 'screen-share');
});

test('screen-share renderer accepts the tight document and centers captions on its actual 60/40 seam', () => {
  const r = renderer();
  const candidate = { ...screenPolicy.analyzeScreenShareFrame(screenPixels()), kind: 'screen-share', sourceTimestampUs: 1000000 };
  r.draw({ autoSplitFrame: candidate, styleConfig: { ...r.base.styleConfig,
    export: { auto_split_screen_share: true, auto_split_faces: false, auto_split_center_captions: true } } });
  assert.equal(r.images.length, 2);
  const [screen, speaker] = r.images;
  assert.ok(screen[6] > 0, 'content has letterboxing rather than being cropped to fill');
  assert.ok(Math.abs(screen[3] / screen[4] - screen[7] / screen[8]) < 1e-10);
  assert.deepEqual(speaker.slice(5), [0, 768, 720, 512]);
  assert.equal(r.subtitles[0].visualCenterY, 768);
});

test('screen-share full-screen fallback masks original inset and preserves screen aspect', () => {
  const r = renderer();
  const screen = screenPolicy.analyzeScreenShareFrame(screenPixels());
  const candidate = { ...screen, crops: [{ x: 0, y: 0, w: 1, h: 1 }, screen.crops[1]],
    kind: 'screen-share', sourceTimestampUs: 1000000 };
  r.draw({ autoSplitFrame: candidate, styleConfig: { ...r.base.styleConfig,
    export: { auto_split_screen_share: true, auto_split_center_captions: false } } });
  assert.equal(r.images.length, 2);
  assert.equal(r.fills.length, 2, 'black canvas and mask only');
  assert.ok(r.fills[1][1] + r.fills[1][3] <= 768, 'webcam mask never crosses the seam');
  assert.equal(r.subtitles[0].visualCenterY, undefined);
});

test('wrong mode, invalid inset/ratio, disabled screen switch and stale timestamps fail closed', () => {
  const screen = screenPolicy.analyzeScreenShareFrame(screenPixels());
  const base = { ...screen, kind: 'screen-share', sourceTimestampUs: 1000000 };
  for (const candidate of [{ ...base, kind: 'unknown' }, { ...base, splitRatio: .5 },
    { ...base, webcam: { x: 0, y: 0, w: 1, h: 1 } },
    { ...base, crops: [screen.webcam, screen.crops[1]] },
    { ...base, sourceTimestampUs: 1000001 }]) {
    const r = renderer();
    r.draw({ autoSplitFrame: candidate, styleConfig: { ...r.base.styleConfig,
      export: { auto_split_screen_share: true, auto_split_faces: true, auto_split_center_captions: true } } });
    assert.equal(r.images.length, 1);
    assert.equal(r.subtitles[0].visualCenterY, undefined);
  }
  const r = renderer(); r.draw({ autoSplitFrame: base });
  assert.equal(r.images.length, 1, 'two-face preference does not enable screen-share');
});

test('corner detector maps coordinates, deduplicates only same-face reports and preserves inputs', () => {
  const { detectScreenShareFaces } = loadTs('screenShareDetector.ts');
  const full = [{ boundingBox: { originX: 100, originY: 280, width: 50, height: 60 }, categories: [{ score: .86 }] }];
  const original = JSON.stringify(full);
  const quad = (x, y, w, h, score) => ({ boundingBox: { originX: x, originY: y, width: w, height: h }, categories: [{ score }] });
  const reports = [[], [quad(150, 60, 80, 90, .7)], [quad(200, 128, 100, 120, .96)],
    [quad(0, 0, 50, 50, .99)]];
  let i = 0;
  const scratch = { width: 768, height: 432, getContext: () => ({ setTransform() {}, clearRect() {}, drawImage() {} }) };
  const faces = detectScreenShareFaces({ detect: () => ({ detections: reports[i++] }) }, {}, 768, 432, scratch, full);
  assert.equal(i, 4);
  assert.equal(faces.length, 2, 'one same-face duplicate merged, another ambiguous face retained');
  assert.equal(faces[0].boundingBox.originY, 280);
  assert.equal(faces[0].categories[0].score, .96);
  assert.equal(faces[1].boundingBox.originX, 459);
  assert.equal(JSON.stringify(full), original);
});

// ─── Three and four people ────────────────────────────────────────────────
const three = () => [detection(80, .95, 70), detection(345, .95, 70), detection(610, .95, 70)];
const four = () => [detection(40, .95, 60), detection(230, .95, 60), detection(430, .95, 60), detection(630, .95, 60)];

test('three and four people split only when allowed, left to right, and each pane shows exactly one person', () => {
  // The old two-person rule still holds by default: a confident third face cancels.
  assert.equal(policy.selectAutoSplitFaces(three(), 768, 432), null);
  for (const [faces, n] of [[three(), 3], [four(), 4]]) {
    const picked = policy.selectAutoSplitFaces(faces, 768, 432, 4);
    assert.ok(picked && picked.length === n, `${n} people are picked`);
    for (let i = 1; i < n; i++) assert.ok(picked[i].x > picked[i - 1].x, 'sorted left to right');
    const crops = policy.buildAutoSplitCrops(picked, 1920, 1080, 1080, 1920);
    assert.ok(crops && crops.length === n, `${n} crops`);
    // Crops come in pane order; three people: the middle one on top, then left and right below.
    const faceOf = (i) => (n === 3 ? [1, 0, 2][i] : i);
    crops.forEach((c, i) => {
      const pane = policy.autoSplitPane(n, i);
      assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1 + 1e-9 && c.y + c.h <= 1 + 1e-9, 'inside the frame');
      assert.ok(Math.abs((c.w * 1920) / (c.h * 1080) - (1080 * pane.w) / (1920 * pane.h)) < 1e-6, 'pane aspect');
      assert.ok(policy.autoSplitRectsOverlap(c, picked[faceOf(i)]), 'own face in the pane');
      picked.forEach((f, j) => { if (j !== faceOf(i)) assert.equal(policy.autoSplitRectsOverlap(c, { x: f.x + f.w * 0.2, y: f.y + f.h * 0.2, w: f.w * 0.6, h: f.h * 0.6 }), false, 'no other face'); });
    });
  }
  // Four allowed, but a fifth confident face (a crowd) cancels the split.
  assert.equal(policy.selectAutoSplitFaces([...four(), detection(700, .95, 50)], 768, 432, 4), null);
  // Only up to the chosen number: three people with "up to 2" stays unsplit.
  assert.equal(policy.selectAutoSplitFaces(three(), 768, 432, 2), null);
});

test('a run keeps its number of people: 2 → 3 people is a new layout, not a continuation', () => {
  const p2 = policy.selectAutoSplitFaces(two(), 768, 432, 4);
  const p3 = policy.selectAutoSplitFaces(three(), 768, 432, 4);
  assert.equal(policy.isAutoSplitPairContinuous(p2, p3), false);
  assert.ok(policy.isAutoSplitPairContinuous(p3, p3));
});

test('renderer draws three (speaker on top, two below) and a 2×2 grid for four', () => {
  for (const [faces, n, panes] of [[three(), 3, [[0, 0, 720, 640], [0, 640, 360, 640], [360, 640, 360, 640]]],
    [four(), 4, [[0, 0, 360, 640], [360, 0, 360, 640], [0, 640, 360, 640], [360, 640, 360, 640]]]]) {
    const r = renderer();
    const crops = policy.buildAutoSplitCrops(policy.selectAutoSplitFaces(faces, 768, 432, 4), 1920, 1080, 720, 1280);
    r.draw({ autoSplitFrame: { sourceTimestampUs: 1000000, crops } });
    assert.equal(r.images.length, n);
    r.images.forEach((img, i) => panes[i].forEach((v, k) => assert.ok(Math.abs(img[5 + k] - v) < 1e-6)));
  }
  // Active speaker on top: speakerIdx 0 puts left person in pane 0, speakerIdx 2 puts right person in pane 0.
  const picked = policy.selectAutoSplitFaces(three(), 768, 432, 4);
  for (const speakerIdx of [0, 1, 2]) {
    const crops = policy.buildAutoSplitCrops(picked, 1920, 1080, 720, 1280, speakerIdx);
    assert.ok(crops && crops.length === 3);
    assert.ok(policy.autoSplitRectsOverlap(crops[0], picked[speakerIdx]), `speaker ${speakerIdx} is in top pane`);
  }
});
