// Run from the repository root: node --test packages/frontend/tests/unit/new-features.cjs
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
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => stubs[id] ?? require(id));
  return mod.exports;
};

const srt = loadTs(path.resolve(__dirname, '../../../shared/src/utils/srt.ts'));
const clipLoader = loadTs(path.resolve(__dirname, '../../../shared/src/utils/clip-loader.ts'), { './srt.js': srt });
const clipSegments = loadTs(path.resolve(__dirname, '../../src/lib/clipSegments.ts'), {
  '@viral-clipper/shared/utils': srt,
});
const planner = loadTs(path.resolve(__dirname, '../../src/services/layoutPlanner.ts'));
const geometry = loadTs(path.resolve(__dirname, '../../../shared/src/rendering/geometry.ts'));
const modelManager = loadTs(path.resolve(__dirname, '../../src/services/modelManager.ts'));

test('Auto Hook detects a stronger hook later when opening is weak, and skips when opening is already strong', () => {
  const weakOpen = {
    start_time: 10,
    end_time: 40,
    duration: 30,
    entries: [
      { start: '00:00:10,000', end: '00:00:14,000', text: 'So basically um today we are talking about routine.' },
      { start: '00:00:14,500', end: '00:00:19,000', text: 'I tried a few different schedules last month.' },
      { start: '00:00:22,000', end: '00:00:25,200', text: 'Why do 90% of people quit in the first 14 days?' },
      { start: '00:00:26,000', end: '00:00:38,000', text: 'Because nobody builds a tiny habit first.' },
    ],
  };
  const found = clipSegments.detectAutoHook(weakOpen);
  assert.ok(found, 'detected a stronger later hook');
  assert.equal(found.start, 22);
  assert.equal(found.end, 25.2);

  const strongOpen = {
    start_time: 10,
    end_time: 40,
    duration: 30,
    entries: [
      { start: '00:00:10,000', end: '00:00:13,500', text: 'Why do 90% of startups lose everything in year one?' },
      { start: '00:00:14,000', end: '00:00:24,000', text: 'Let us walk through the three biggest mistakes.' },
      { start: '00:00:25,000', end: '00:00:38,000', text: 'The first one is hiring too early.' },
    ],
  };
  assert.equal(clipSegments.detectAutoHook(strongOpen), null, 'strong opening stays untouched');
});

test('Multi-section narrative clips parse from JSON, remap captions to 0..duration, and split WebCodecs runs', () => {
  const allEntries = [
    { start: '00:01:00,000', end: '00:01:05,000', text: 'First core idea from minute one.' },
    { start: '00:01:06,000', end: '00:01:20,000', text: 'Lots of off-topic fluff we want removed.' },
    { start: '00:10:00,000', end: '00:10:06,000', text: 'Second punchy payoff from minute ten!' },
  ];
  const loaded = clipLoader.loadClipsFromJson([
    {
      title: 'Tight narrative',
      score: 92,
      segments: [
        { start: '01:00', end: '01:05' },
        { start: '10:00', end: '10:06' },
      ],
      hook_clip: { start: '10:00', end: '10:03' },
    },
  ], allEntries);

  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].duration, 11);
  assert.equal(loaded[0].segments.length, 2);
  assert.equal(loaded[0].entries.length, 2);
  assert.deepEqual(loaded[0].hookClip, { start: 600, end: 603, text: 'Second punchy payoff from minute ten!' });

  const clip = {
    clip_id: 'c1',
    index: 1,
    title: loaded[0].title,
    start_time: loaded[0].start,
    end_time: loaded[0].end,
    duration: loaded[0].duration,
    score: 92,
    preview_text: '',
    entries: loaded[0].entries,
    segments: loaded[0].segments,
    edits: { hookSegment: loaded[0].hookClip },
    status: 'pending',
    output_file: null,
  };

  assert.equal(clipSegments.isStitchedPlayback(clip, true), true);
  const segs = clipSegments.resolvePlaybackSegments(clip, true);
  assert.deepEqual(segs.map((s) => [s.role, s.start, s.end]), [
    ['hook', 600, 603],
    ['body', 60, 65],
    ['body', 600, 606],
  ]);

  const remapped = clipSegments.remapCaptionsToSegments(clip.entries, undefined, segs, { es: ['Uno', 'Dos'] });
  assert.equal(remapped.totalDuration, 14);
  assert.equal(remapped.entries.length, 3);
  assert.equal(srt.timeToSeconds(remapped.entries[0].start), 0);
  assert.equal(srt.timeToSeconds(remapped.entries[1].start), 3);
  assert.equal(srt.timeToSeconds(remapped.entries[2].start), 8);
  assert.deepEqual(remapped.translations.es, ['Dos', 'Uno', 'Dos']);

  // Build per-frame source times at 2 fps: backward jump after hook + 535s forward jump between sections.
  const times = [600, 600.5, 601, 601.5, 602, 602.5, 60, 60.5, 61, 600, 600.5];
  const runs = clipSegments.splitMonotonicRuns(times);
  assert.equal(runs.length, 3, 'splits on backward jump and large forward jump');
  assert.deepEqual(runs.map((r) => [r.startIdx, r.endIdx]), [[0, 6], [6, 9], [9, 11]]);
});

test('Rapid face-lock tracks fast head movement much tighter than smooth path while dampening stillness jitter', () => {
  const pts = [];
  // Stationary jitter around x=0.25 for 1s, then rapid turn to x=0.80 over 0.3s
  for (let i = 0; i < 10; i++) pts.push({ t: i * 0.1, x: 0.25 + (i % 2 ? 0.005 : -0.005), y: 0.4 });
  pts.push({ t: 1.0, x: 0.45, y: 0.4 }, { t: 1.1, x: 0.65, y: 0.4 }, { t: 1.2, x: 0.80, y: 0.4 }, { t: 1.3, x: 0.80, y: 0.4 });
  const rapid = planner.rapidFacePath(pts);
  const smooth = planner.smoothFacePath(pts);
  assert.equal(rapid.length, pts.length);
  // Rapid filter snaps close to 0.80 at t=1.2 while smooth lags far behind.
  const rapidAt12 = rapid[12][1];
  const smoothAt12 = smooth[12][1];
  assert.ok(rapidAt12 > 0.72, `rapid path locks quickly onto 0.80 (got ${rapidAt12})`);
  assert.ok(rapidAt12 > smoothAt12 + 0.1, `rapid (${rapidAt12}) reacts faster than smooth (${smoothAt12})`);
});

test('3-person layout segments split when the active speaker switches and manual pip honors host share + floating box', () => {
  const cA = [{ x: 0, y: 0, w: 0.3, h: 0.5 }, { x: 0.35, y: 0, w: 0.3, h: 0.5 }, { x: 0.7, y: 0, w: 0.3, h: 0.5 }];
  const cC = [{ x: 0.7, y: 0, w: 0.3, h: 0.5 }, { x: 0, y: 0, w: 0.3, h: 0.5 }, { x: 0.35, y: 0, w: 0.3, h: 0.5 }];
  const samples = [
    ...Array.from({ length: 6 }, (_, i) => ({ t: i * 0.5 + 0.25, layout: 'split-3', speakerIdx: 0, crops: cA })),
    ...Array.from({ length: 6 }, (_, i) => ({ t: (i + 6) * 0.5 + 0.25, layout: 'split-3', speakerIdx: 2, crops: cC })),
  ];
  const segs = planner.buildLayoutSegments(samples, 0, 6);
  assert.equal(segs.length, 2, 'speaker switch creates a second split-3 segment');
  assert.equal(segs[0].crops[0].x, 0);
  assert.equal(segs[1].crops[0].x, 0.7);

  // Manual PIP with host at 1/3 bottom + divider line
  const pipThird = geometry.segmentPanes({ layout: 'pip' }, 16 / 9, 1080, 1920, { screenCamShare: 1 / 3, divider: { color: '#ff0', px: 8 } });
  assert.equal(pipThird.panes.length, 2);
  assert.ok(Math.abs(pipThird.panes[1].out.h / 1920 - 1 / 3) < 0.01, 'host gets 1/3 of screen');
  assert.equal(pipThird.lines.length, 1, 'divider line drawn at join');

  // Manual PIP with floating host box
  const pipFloat = geometry.segmentPanes({ layout: 'pip' }, 16 / 9, 1080, 1920, { screenCam: 'float', camBox: { x: 20, y: 20, w: 35 }, divider: { color: '#fff', px: 6 } });
  assert.equal(pipFloat.panes[1].float, true);
  assert.equal(pipFloat.lines.length, 4, 'floating box gets 4-sided border');
});

test('Hardware tier classification and English-only model profiles recommend appropriately', () => {
  assert.equal(modelManager.classifyHardwareTier({ cores: 4, memoryGb: 4, hasWebGPU: false }), 'low');
  assert.equal(modelManager.classifyHardwareTier({ cores: 6, memoryGb: 8, hasWebGPU: false }), 'balanced');
  assert.equal(modelManager.classifyHardwareTier({ cores: 12, memoryGb: 16, hasWebGPU: true }), 'high');

  assert.equal(modelManager.recommendedProfileId({ tier: 'low' }), 'fast-en');
  assert.equal(modelManager.recommendedProfileId({ tier: 'balanced' }), 'balanced-en');
  assert.equal(modelManager.recommendedProfileId({ tier: 'high' }), 'accurate-en');

  const enModels = modelManager.SPEECH_MODELS.filter((m) => m.englishOnly);
  assert.ok(enModels.length >= 3, 'at least 3 English-only Whisper tiers (tiny/base/small)');
  for (const m of enModels) {
    assert.ok(m.repo.includes('.en_timestamped'), `${m.id} uses English-only timestamped repo`);
  }
  assert.ok(modelManager.SPEECH_MODELS.some((m) => m.id === 'whisper-large-v3-turbo' && !m.englishOnly));
});
