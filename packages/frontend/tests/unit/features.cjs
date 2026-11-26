// Run from the repository root: node --test packages/frontend/tests/unit/features.cjs
// Parsers and pure helpers behind the OpusClip-parity features.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadTs(file, dependencies = {}) {
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: file,
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports, console, TextEncoder, Float32Array,
    require(id) {
      assert.ok(Object.hasOwn(dependencies, id), `Unexpected dependency: ${id}`);
      return dependencies[id];
    },
  }, { filename: file });
  return exports;
}

const plain = (v) => JSON.parse(JSON.stringify(v));
const shared = path.resolve(__dirname, '../../../shared/src');
const front = path.resolve(__dirname, '../../src');
const srt = loadTs(path.join(shared, 'utils/srt.ts'));
const loader = loadTs(path.join(shared, 'utils/clip-loader.ts'), { './srt.js': srt });
const extras = loadTs(path.join(shared, 'rendering/captionExtras.ts'));

const entries = [
  { start: '00:00:10,000', end: '00:00:12,000', text: 'Money is a tool' },
  { start: '00:00:12,000', end: '00:00:14,500', text: 'compounding changes everything.' },
];

test('clip JSON keeps keywords, emoji and score breakdown, and tolerates junk', () => {
  const [clip] = loader.loadClipsFromJson([{
    start: '00:10', end: '00:15', score: 80,
    scores: { hook: 9, flow: 7, value: 8, trend: 6 },
    keywords: ['Money', 'compounding', 42, ''],
    emojis: [{ word: 'Money!', emoji: '💰' }, { word: 'bad', emoji: 'not an emoji' }],
  }], entries);
  assert.deepEqual(plain(clip.keywords), ['money', 'compounding']);
  assert.deepEqual(plain(clip.emojis), [{ word: 'money', emoji: '💰' }]);
  assert.deepEqual(plain(clip.scores), { hook: 90, flow: 70, value: 80, trend: 60 });

  const [bare] = loader.loadClipsFromJson([{ start: '00:10', end: '00:15', scores: 'high', keywords: null, emojis: 'x' }], entries);
  assert.equal(bare.keywords.length, 0);
  assert.equal(bare.emojis.length, 0);
  assert.equal(bare.scores, undefined);
});

test('keywords fall back to numbers and long uncommon words', () => {
  const set = extras.keywordSet(undefined, [{ start: '0', end: '1', text: 'We grew 300% because consistency compounds' }]);
  assert.ok(set.has('300'));
  const ai = extras.keywordSet(['Money tool'], entries);
  assert.ok(ai.has('money') && ai.has('tool'));
});

test('auto zoom eases between framings and stays 1 when off', () => {
  const keys = extras.keywordSet(['compounding'], entries);
  assert.equal(extras.autoZoomAt(entries, keys, 11, 0), 1);
  const settled = extras.autoZoomAt(entries, keys, 14);
  assert.ok(settled > 1.1, `keyword line should punch in, got ${settled}`);
  const mid = extras.autoZoomAt(entries, keys, 12.03);
  assert.ok(mid > 1 && mid < settled, 'switches ease in rather than jump');
});

test('translated sentences split back across the original lines', () => {
  const tr = loadTs(path.join(front, 'services/translationService.ts'), { './performanceProfile': { yieldToBrowser: async () => {} } });
  assert.deepEqual(plain(tr.splitAcross('El dinero es una herramienta poderosa', ['Money is', 'a powerful tool'])),
    ['El dinero', 'es una herramienta poderosa']);
  const parts = tr.splitAcross('Hola', ['one', 'two', 'three']);
  assert.equal(parts.length, 3);
  assert.equal(parts.join(' ').trim(), 'Hola');
});

test('editor XML cuts the original video around transcript cuts', () => {
  const nle = loadTs(path.join(front, 'services/nleExport.ts'), { '@viral-clipper/shared/utils': srt, '@viral-clipper/shared/rendering/captionExtras': extras });
  const clip = { clip_id: 'a', index: 1, title: 'Money & you', start_time: 10, end_time: 20, duration: 10, score: 0, preview_text: '',
    entries, status: 'completed', output_file: null, edits: { cutRanges: [{ start: 12, end: 13 }] } };
  assert.deepEqual(plain(nle.keptRanges(clip)), [{ start: 10, end: 12 }, { start: 13, end: 20 }]);
  const xml = nle.buildXmeml({ project: { name: 'Ep 1', video_file: { filename: 'ep 1.mp4', fps: 30, width: 1920, height: 1080, duration: 60 } },
    clips: [clip], outputWidth: 1080, outputHeight: 1920 });
  assert.match(xml, /<in>300<\/in><out>360<\/out>/);
  assert.match(xml, /<in>390<\/in><out>600<\/out>/);
  assert.match(xml, /Money &amp; you/);
  assert.equal((xml.match(/<file id="file-1">/g) || []).length, 1, 'source file defined once');
  // NTSC source: frames counted at 29.97, timebase 30 + NTSC flag.
  const long = { ...clip, start_time: 2400, end_time: 2410, edits: {} };
  const ntsc = nle.buildXmeml({ project: { name: 'Ep', video_file: { filename: 'a.mp4', fps: 30000 / 1001, width: 1920, height: 1080, duration: 3000 } },
    clips: [long], outputWidth: 1080, outputHeight: 1920 });
  assert.match(ntsc, /<timebase>30<\/timebase><ntsc>TRUE<\/ntsc>/);
  assert.match(ntsc, /<in>71928<\/in>/, '40 min at 29.97 fps is frame 71928, not 72000');
  const srtText = nle.buildClipSrt(clip);
  assert.match(srtText, /00:00:00,000 --> 00:00:02,000\nMoney is a tool/);
});

test('hashtags and description parse leniently; censoring masks swear words only', () => {
  const [c] = loader.loadClipsFromJson([{ start: '00:10', end: '00:15', description: '  Start   early. ', hashtags: '#money investing, #money #Mind-set' }], entries);
  assert.equal(c.description, 'Start early.');
  assert.deepEqual(plain(c.hashtags), ['#money', '#investing', '#Mindset']);
  const [none] = loader.loadClipsFromJson([{ start: '00:10', end: '00:15', hashtags: 42 }], entries);
  assert.deepEqual(plain(none.hashtags), []);
  assert.equal(extras.censorText('Holy shit, this is fucking good, class!'), 'Holy s***, this is f****** good, class!');
  assert.equal(extras.censorWord('Hello'), 'Hello');
  assert.ok(!extras.isSwearWord('classic') && !extras.isSwearWord('assess') && extras.isSwearWord('Damn!'));
});

test('retakes: a restarted sentence is flagged, different sentences are not', () => {
  const { findRetakes } = loadTs(path.join(front, 'lib/retakes.ts'));
  const s = (text, t0) => text.split(' ').map((w, i) => ({ text: w, t0: t0 + i * 0.3, t1: t0 + i * 0.3 + 0.25 }));
  const found = findRetakes([
    s('So the thing is money', 0),
    s('So the main thing is money compounds', 2),
    s('Then we went to lunch together', 5),
  ]);
  assert.deepEqual(plain(found), [{ index: 0, repeatedBy: 1 }]);
  assert.deepEqual(plain(findRetakes([s('So the thing is', 0), s('So the thing is', 30)])), []);
});

test('word fixes replace whole words only, longest phrase first', () => {
  const { applyWordFixes } = loadTs(path.join(front, 'lib/wordFixes.ts'));
  const fixes = [{ from: 'open clip', to: 'OpenClip' }, { from: 'clip', to: 'CLIP' }];
  assert.equal(applyWordFixes('I use open  clip for every clip, not clipboard.', fixes), 'I use OpenClip for every CLIP, not clipboard.');
  assert.equal(applyWordFixes('Price is $5 (a.k.a. cheap)', [{ from: 'a.k.a.', to: 'aka' }]), 'Price is $5 (aka cheap)');
});

test('speakerAt follows the latest turn before t', () => {
  const turns = [{ t: 0, speaker: 0 }, { t: 5, speaker: 1 }, { t: 9, speaker: 0 }];
  assert.equal(extras.speakerAt(turns, 2), 0);
  assert.equal(extras.speakerAt(turns, 6), 1);
  assert.equal(extras.speakerAt(turns, 12), 0);
  assert.equal(extras.speakerAt([], 3), 0);
});

test('voice track maps source time through silence cuts and mixes speech in', () => {
  const vt = loadTs(path.join(front, 'lib/voiceTrack.ts'));
  const clip = { start_time: 10 };
  const keeps = [{ start: 10, end: 12 }, { start: 15, end: 20 }];
  const toOut = vt.makeSrcToOut(clip, keeps);
  assert.equal(toOut(11), 1);
  assert.equal(toOut(13), null);
  assert.equal(toOut(16), 3);
  assert.equal(vt.makeSrcToOut(clip, null)(14), 4);
  const track = new Float32Array(44100 * 2 * 2); // 2 s stereo
  vt.placeSpeech(track, new Float32Array(22050).fill(0.5), 22050, 0.5, { maxSec: 0.5 });
  assert.equal(track[0], 0);
  assert.ok(Math.abs(track[Math.floor(0.6 * 44100) * 2] - 0.5) < 1e-6);
  assert.equal(track[Math.floor(1.2 * 44100) * 2], 0, 'stops at maxSec');
});

test('clip goals add a focus section but keep the JSON format rules', () => {
  const { buildClipPrompt } = loadTs(path.join(front, 'lib/clipPrompt.ts'));
  const base = { transcript: '[00:01] hello', numClips: 3, wantTitles: true, minLen: 20, maxLen: 60 };
  const plain = buildClipPrompt(base);
  const qa = buildClipPrompt({ ...base, goal: 'qa', extra: 'Skip the sponsor read.' });
  assert.ok(!plain.includes('What to look for'));
  assert.ok(qa.includes('What to look for:') && qa.includes('question being asked AND the full answer'));
  assert.ok(qa.includes('Skip the sponsor read.'));
  assert.ok(qa.indexOf('What to look for') < qa.indexOf('Output format'), 'focus comes before the format rules');
  assert.ok(qa.includes('Reply with ONLY a raw JSON array'));
});

test('hook check flags a filler opening and finds a stronger line; takes offer real alternatives', () => {
  const cc = loadTs(path.join(front, 'lib/clipCheckup.ts'));
  let t = 10;
  const w = (s) => s.split(' ').map((x) => { const o = { text: x, t0: t, t1: t + 0.3 }; t += 0.35; return o; });
  const words = [
    ...w('So um I was thinking about stuff and things today.'),
    ...w('Why do most people never get rich?'),
    ...w('Because they stop too early and the money never compounds for them at all.'),
    ...w('That is the whole secret really.'),
    ...w('Anyway next topic.'),
  ];
  const start = 9.9, end = words[words.length - 7].t1 + 0.1;
  const r = cc.checkHook(words, start, end);
  assert.ok(r.score < 80, `score ${r.score}`);
  assert.ok(r.issues.some((i) => i.includes('Opens with')));
  assert.ok(r.betterStart && r.betterStart.text.startsWith('Why do most people'));
  const takes = cc.takesFor(words, start, end, 100);
  const ids = takes.map((x) => x.id);
  assert.equal(ids[0], 'current');
  assert.ok(ids.includes('tight') && ids.includes('hook') && ids.includes('longer'), ids.join(','));
});

test('topics parse leniently and filter the transcript; taste note needs enough signal', () => {
  const ca = loadTs(path.join(front, 'lib/clipAssist.ts'));
  const topics = ca.parseTopics('Sure! ```json\n[{"start":"00:00","end":"02:00","title":"Intro"},{"start":"02:00","end":"05:30","title":"Money"},{"start":"x","end":"1","title":"bad"}]\n```');
  assert.deepEqual(plain(topics), [{ start: 0, end: 120, title: 'Intro' }, { start: 120, end: 330, title: 'Money' }]);
  const tr = '[00:30] hello\n[02:10] money talk\n[05:40] outro';
  assert.equal(ca.filterTranscript(tr, [topics[1]]), '[02:10] money talk');
  assert.equal(ca.tasteNote(ca.EMPTY_TASTE), '');
  const note = ca.tasteNote({ ...ca.EMPTY_TASTE, kept: 4, keptSec: 140, trims: 3, trimDeltaSec: -18, deleted: 2, deletedEarly: 2 });
  assert.ok(note.includes('about 35 seconds') && note.includes('shorten') && note.includes('intros'), note);
  assert.ok(ca.buildRetryMessage(['Shorter']).includes('ONLY the full JSON array'));
});

test('free models rank by known quality first, skip non-text models and explain trade-offs', () => {
  const { rankModels } = loadTs(path.join(front, 'lib/modelRanking.ts'));
  const base = { maxOutput: 65536, created: 1, json: true, reasoning: false, textOnly: true, images: false };
  const ranked = rankModels([
    { ...base, id: 'nvidia/nemotron-3-ultra-550b-a55b:free', name: 'Nemotron Ultra', context: 1000000, json: false, reasoning: true },
    { ...base, id: 'inclusionai/ling-3.2-flash:free', name: 'Ling 3.2 Flash', context: 1048576, images: true, created: 2 },
    { ...base, id: 'liquid/lfm-3-1.7b:free', name: 'LFM 1.7B', context: 262144 },
    { ...base, id: 'google/lyria-3-pro-preview', name: 'Lyria', context: 1048576, textOnly: false },
  ]);
  assert.deepEqual(ranked.map((m) => m.id), ['inclusionai/ling-3.2-flash:free', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'liquid/lfm-3-1.7b:free']);
  assert.equal(ranked[0].tag, 'Best pick');
  assert.equal(ranked[0].index, 30);
  assert.ok(ranked[0].pros.some((p) => p.includes('up to 200 per request')));
  assert.ok(ranked[1].cons.some((c) => c.includes('No structured replies')));
  assert.ok(ranked[2].cons.some((c) => c.startsWith('Small model')));
});

test('a clip that starts mid-sentence is flagged and offered the whole sentence', () => {
  const cc = loadTs(path.join(front, 'lib/clipCheckup.ts'));
  let t = 0;
  const w = (s) => s.split(' ').map((x) => { const o = { text: x, t0: t, t1: t + 0.3 }; t += 0.35; return o; });
  const words = [...w('I think the best time to invest was ten years ago.'), ...w('The second best time is today.')];
  const start = words[2].t0; // "the best time…"
  const r = cc.checkHook(words, start, words[words.length - 1].t1);
  assert.ok(r.issues.includes('Starts in the middle of a sentence.'));
  const take = cc.takesFor(words, start, words[words.length - 1].t1, 60).find((x) => x.id === 'sentence');
  assert.ok(take && Math.abs(take.start - (words[0].t0 - 0.1)) < 0.11 || take.start === 0);
});

test('long transcripts split into parts at line boundaries with their time ranges', () => {
  const ca = loadTs(path.join(front, 'lib/clipAssist.ts'));
  const lines = Array.from({ length: 300 }, (_, i) => `[${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}] ${'word '.repeat(40).trim()}`);
  const parts = ca.splitTranscript(lines.join('\n'), 4000);
  assert.equal(parts.length, 4); // 300 lines × 41 words = 12,300 words
  assert.equal(parts.reduce((s, p) => s + p.text.split('\n').length, 0), 300);
  assert.ok(parts.every((p) => p.words <= 4000 + 41));
  assert.equal(parts[1].start, parts[0].end + 30);
});

test('library matching: names match, generic look-alikes do not', () => {
  const lib = loadTs(path.join(__dirname, '../../src/services/brollLibrary.ts'), { './opfs': {} });
  const trump = { name: 'IMG_2041.jpg', tags: ['donald trump', 'man', 'suit', 'crowd', 'rally', 'podium', 'red tie'], description: 'Donald Trump speaking at a rally podium.' };
  assert.equal(lib.libraryFits(trump, 'trump rally'), true);
  assert.equal(lib.libraryFits(trump, 'trump speech'), true);
  assert.equal(lib.libraryFits(trump, 'man in suit office'), false);
  assert.equal(lib.libraryFits(trump, 'crowd cheering stadium'), false);
  assert.equal(lib.libraryFits(trump, 'man suit'), true); // every word covered
  assert.equal(JSON.stringify(lib.tagsFromName('Elon_Musk-Tesla factory 2024 final.mp4')), JSON.stringify(['elon', 'musk', 'tesla', 'factory']));
});

test('ask your video: time ranges in answers become clips', () => {
  const src = require('node:fs').readFileSync(path.join(__dirname, '../../src/components/import/AskVideo.tsx'), 'utf8');
  const fn = src.slice(src.indexOf('const RANGE'), src.indexOf('const SUGGESTED'));
  const assist = loadTs(path.join(__dirname, '../../src/lib/clipAssist.ts'));
  const code = ts.transpileModule(fn.replace('export function', 'function') + '\nexports.rangesIn = rangesIn;', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exp = {};
  vm.runInNewContext(code, { exports: exp, stampToSec: assist.stampToSec });
  const r = exp.rangesIn('They argue about rent [12:05–13:40], then again at 1:02:10 - 1:03:00. Not 5:00–4:00.');
  assert.equal(JSON.stringify(r.map((x) => [x.start, x.end])), JSON.stringify([[725, 820], [3730, 3780]]));
});

test('transcript editing: fillers, repeats, pauses, cut ranges and replace', () => {
  const t = loadTs(path.join(__dirname, '../../src/lib/transcriptEdit.ts'));
  const w = (text, t0, t1) => ({ text, t0, t1 });
  const words = [w('So', 0, 0.3), w('um,', 0.4, 0.7), w('the', 0.8, 1.0), w('the', 1.05, 1.2), w('plan', 1.3, 1.6), w('you', 2.8, 2.9), w('know', 2.9, 3.1), w('works.', 3.2, 3.6)];
  const f = t.findFillers(words);
  assert.equal(JSON.stringify(f.map((x) => [x.label, x.sure])), JSON.stringify([['so', false], ['um', true], ['you know', false]]));
  assert.equal(JSON.stringify(t.findRepeats(words).map((x) => x.indexes)), JSON.stringify([[2]]));
  const gaps = t.findGaps(words);
  assert.equal(gaps.length, 1); assert.equal(gaps[0].after, 4);
  const r = t.wordsRange(words, 1, 1, { start: 0, end: 4 });
  assert.ok(r.start >= 0.3 && r.end <= 0.8 && r.start < 0.4 && r.end > 0.7);
  const cuts = t.addCuts([], [r, { start: 0.75, end: 0.79 }]);
  assert.equal(cuts.length, 1);
  assert.equal(t.isCut(words[1], cuts), true); assert.equal(t.isCut(words[2], cuts), false);
  assert.equal(t.removeCuts(cuts, [r]).length, 1); // the extra bit stays cut
  assert.equal(t.removeCuts(cuts, [{ start: 0, end: 4 }]).length, 0);
  assert.equal(t.replaceWords('open clip is great, Open Clip!', 'open clip', 'OpenClip'), 'OpenClip is great, OpenClip!');
  assert.equal(t.replaceWords('scope cope', 'cope', 'hope'), 'scope hope');
});

test('b-roll pieces never overlap: a new piece trims or replaces what it covers', () => {
  const { insertBroll } = loadTs(path.join(__dirname, '../../src/lib/brollTimeline.ts'));
  const list = [{ id: 'a', startSec: 0, endSec: 4 }, { id: 'b', startSec: 5, endSec: 8 }, { id: 'c', startSec: 9, endSec: 9.3 }];
  const out = insertBroll(list, { id: 'n', startSec: 3, endSec: 9.5 });
  assert.equal(JSON.stringify(out.map((x) => [x.id, x.startSec, x.endSec])), JSON.stringify([['a', 0, 3], ['n', 3, 9.5]]));
  for (let i = 1; i < out.length; i++) assert.ok(out[i].startSec >= out[i - 1].endSec);
});

test('b-roll rows: lowest free row, gaps, and export flattening (top row wins)', () => {
  const t = loadTs(path.join(__dirname, '../../src/lib/brollTimeline.ts'));
  let list = [];
  list = t.placeBroll(list, { id: 'a', startSec: 0, endSec: 4 });
  list = t.placeBroll(list, { id: 'b', startSec: 2, endSec: 6 });
  list = t.placeBroll(list, { id: 'c', startSec: 5, endSec: 7 });
  assert.equal(JSON.stringify(list.map((x) => [x.id, x.track])), JSON.stringify([['a', 0], ['b', 1], ['c', 0]]));
  assert.equal(t.nearestGap(list, 'x', 0, 3, 1, 0, 10), 4);
  assert.equal(t.nearestGap(list, 'x', 0, 8, 1, 0, 10), 8);
  const flat = t.flattenForExport(list);
  const plain = JSON.stringify(flat.map((x) => [x.id.split('@')[0], +x.startSec.toFixed(2), +x.endSec.toFixed(2), +(x.mediaOffsetSec ?? 0).toFixed(2)]));
  assert.equal(plain, JSON.stringify([['a', 0, 2, 0], ['b', 2, 6, 0], ['c', 6, 7, 1]]));
  const legacy = t.assignTracks([{ id: 'p', startSec: 0, endSec: 5 }, { id: 'q', startSec: 1, endSec: 3 }]);
  assert.equal(JSON.stringify(legacy.map((x) => x.track)), JSON.stringify([0, 1]));
});
