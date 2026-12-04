// Run from the repository root: node --test packages/frontend/tests/unit/music.cjs
// Which background music a clip gets (lib/music.ts).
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
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (id) => (Object.hasOwn(stubs, id) ? stubs[id] : require(id)));
  return mod.exports;
};

const front = path.resolve(__dirname, '../../src');
const BED_IDS = ['ominous', 'airy', 'pulse'];
const beds = { MUSIC_BEDS: [{ id: 'ominous', name: 'Ominous' }, { id: 'airy', name: 'Airy' }, { id: 'pulse', name: 'Pulse' }], musicBedUrl: (id) => (BED_IDS.includes(id) ? `/music/${id}.mp3` : null) };
const music = loadTs(path.join(front, 'lib/music.ts'), {
  '@/services/playlists': { cachedPlaylists: () => [], usePlaylists: () => [] },
  '@/data/musicBeds': beds,
  '@/services/brollLibrary': { cachedLibrary: () => [{ fileId: 'lib_z', name: 'Zed.mp3' }] },
});

const playlists = [{ id: 'pl_calm', name: 'Calm', tracks: [{ fileId: 'lib_a', name: 'A.mp3' }, { fileId: 'lib_b', name: 'B.mp3' }], createdAt: 1 }];
const own = [{ path: 'lib_p', filename: 'Project.mp3', volume: 0.2, selected: true }];
const r = (exp, clip, tracks = own) => music.resolveMusic(exp, tracks, clip, { playlists });

test('music off: no music, but a clip of its own still plays', () => {
  assert.equal(r({ music_off: true, music_bed: 'ominous' }).kind, 'none');
  const t = r({ music_off: true }, 'lib_z', []);
  assert.equal(t.kind, 'track');
  assert.equal(t.track.filename, 'Zed.mp3');
});

test('a clip set to no music has none', () => {
  assert.equal(r({ music_source: 'builtin', music_bed: 'ominous' }, 'none').kind, 'none');
});

test('built-in: the mood, even when the project has tracks of its own', () => {
  const m = r({ music_source: 'builtin', music_bed: 'ominous', music_bed_volume: 0.1 });
  assert.deepEqual(m, { kind: 'builtin', id: 'ominous', url: '/music/ominous.mp3', volume: 0.1 });
});

test('playlist: its first track at the kit volume; the clip finder chooses between its tracks', () => {
  const exp = { music_source: 'playlist', music_playlist: 'pl_calm', music_bed_volume: 0.3 };
  const m = r(exp);
  assert.equal(m.kind, 'track');
  assert.equal(m.track.path, 'lib_a');
  assert.equal(m.volume, 0.3);
  assert.deepEqual(music.musicChoices(exp, own, playlists).map((t) => t.path), ['lib_a', 'lib_b']);
  assert.deepEqual(music.musicChoices({ ...exp, music_pick: 'one' }, own, playlists), []);
});

test('a deleted playlist plays nothing (not the built-in mood)', () => {
  assert.equal(r({ music_source: 'playlist', music_playlist: 'pl_gone', music_bed: 'ominous' }).kind, 'none');
});

test('older kits: their tracks if any are on, else the mood', () => {
  assert.equal(r({ music_bed: 'ominous' }).track.path, 'lib_p');
  assert.equal(r({ music_bed: 'ominous' }, undefined, []).kind, 'builtin');
  assert.equal(music.musicSourceOf({ music_bed: 'ominous' }, []), 'builtin');
  assert.equal(music.musicSourceOf({ music_bed: 'ominous' }, own), 'playlist');
  assert.equal(music.musicSourceOf({ music_off: true }, own), 'off');
});

test('kit summary names the music', () => {
  assert.equal(music.kitMusicName({ music_source: 'playlist', music_playlist: 'pl_calm' }, [], playlists), 'Playlist: Calm');
  assert.equal(music.kitMusicName({ music_source: 'builtin', music_bed: 'ominous' }, [], playlists), 'Ominous');
  assert.equal(music.kitMusicName({ music_off: true }, own, playlists), null);
});

test('several built-in moods: each clip keeps its own pick, and the clips spread over them', () => {
  const exp = { music_source: 'builtin', music_bed: 'ominous', music_beds: ['ominous', 'airy', 'pulse'] };
  const pick = (key) => music.resolveMusic(exp, [], undefined, { playlists, key });
  assert.equal(pick('clip_1').id, pick('clip_1').id);
  const ids = new Set(Array.from({ length: 30 }, (_, i) => pick(`clip_${i}`).id));
  assert.ok(ids.size > 1);
  for (const id of ids) assert.ok(exp.music_beds.includes(id));
  assert.equal(music.resolveMusic(exp, [], undefined, { playlists }).id, 'ominous');
  assert.equal(music.kitMusicName(exp, [], playlists), 'Ominous, Airy, Pulse (shuffled)');
});

test('playlist shuffled: each clip gets a track, the clip finder is skipped', () => {
  const exp = { music_source: 'playlist', music_playlist: 'pl_calm', music_pick: 'shuffle' };
  assert.deepEqual(music.musicChoices(exp, [], playlists), []);
  const paths = new Set(Array.from({ length: 30 }, (_, i) => music.resolveMusic(exp, [], undefined, { playlists, key: `c${i}` }).track.path));
  assert.equal(paths.size, 2);
});
