const test = require('node:test');
const assert = require('node:assert');
const Q = require('../lib/services/slsk-search');

const f = (file, size, o = {}) => { const name = file.split('\\').pop(); return { file, name, size, ext: name.split('.').pop().toLowerCase(), ...o }; };

test('queries: artist split, feat removed, fallbacks', () => {
  assert.deepStrictEqual(Q.parseQuery('Studio B - Night Drive (Deluxe)'), { artist: 'Studio B', title: 'Night Drive (Deluxe)' });
  assert.deepStrictEqual(Q.parseQuery('night drive'), { artist: '', title: 'night drive' });
  const q = Q.buildQueries({ artist: 'Studio B & Lumen feat. Kay', title: 'Exit 47 (Radio Edit)' }, 'songs', 3);
  assert.deepStrictEqual(q, ['Studio B Lumen Exit 47 Radio Edit', 'Studio B Exit 47', 'Lumen Exit 47', 'Exit 47']);
  assert.deepStrictEqual(Q.buildQueries({ artist: '', title: 'night drive' }, 'albums', 0), ['night drive']);
  assert.strictEqual(Q.trackName('03 - Studio B - Overpass.flac'), 'Studio B - Overpass');
  assert.strictEqual(Q.trackName('1-04. Afterglow.mp3'), 'Afterglow');
  assert.strictEqual(Q.albumKeyName('Studio B - Night Drive (2024) [FLAC 24-96]'), Q.albumKeyName('Night Drive [16-44]'));
});

test('albums: coverage, grouping across users, ranking, failures', () => {
  const alb = (user, dir, ext, n, o = {}, u = {}) => ({ user, slotFree: true, speed: 2e6, queue: 0, ...u,
    files: [...Array(n)].map((_, i) => f(`@@m\\Studio B\\${dir}\\0${i + 1} Song ${i + 1}.${ext}`, 3e7, o)).concat([f(`@@m\\Studio B\\${dir}\\cover.jpg`, 1e5)]) });
  const answers = [
    alb('a', 'Night Drive (2024) [MP3 320]', 'mp3', 6, { bitrate: 320 }),
    alb('b', 'Night Drive [FLAC]', 'flac', 6, { bitDepth: 16, sampleRate: 44100 }),
    alb('c', 'Night Drive (FLAC)', 'flac', 6, { bitDepth: 16, sampleRate: 44100 }, { slotFree: false, queue: 20 }),
    alb('d', 'Something Else', 'flac', 6),
    { user: 'e', slotFree: true, speed: 1e6, queue: 0, files: [f('@@x\\Night Drive\\01.mp3', 1, { bitrate: 128 }), f('@@x\\Night Drive\\02.wma', 1), f('@@x\\Night Drive\\03.txt', 1)] },
  ];
  const view = Q.albumView(answers, { ...Q.DEFAULT_PREFS, formats: ['flac', 'mp3'] }, { artist: 'Studio B', title: 'Night Drive' });
  assert.strictEqual(view[0].name, 'Night Drive [FLAC]');
  assert.strictEqual(view[0].users, 3); // a, b and c share the same album (any format)
  assert.deepStrictEqual(view[0].sources.map((s) => s.user), ['b', 'c', 'a']); // FLAC first, free slot first
  assert.ok(!view.some((g) => g.sources.some((s) => s.user === 'e'))); // only 1 of 2 audio files allowed: < 70 %
  // b's downloads failed twice: ignored; once: below c
  assert.deepStrictEqual(Q.albumView(answers, Q.DEFAULT_PREFS, { artist: 'Studio B', title: 'Night Drive' }, new Map([['b', 1]]))[0].sources.map((s) => s.user), ['c', 'b', 'a']);
  assert.ok(!Q.albumView(answers, Q.DEFAULT_PREFS, {}, new Map([['b', 2]])).some((g) => g.sources.some((s) => s.user === 'b')));
});

test('songs: length tolerance, strict title, grouped by title', () => {
  const answers = [
    { user: 'a', slotFree: true, speed: 1e6, queue: 0, files: [f('@@m\\SB\\ND\\02 Night Drive.flac', 3e7, { duration: 211 }), f('@@m\\SB\\ND\\02 Night Drive (Live).flac', 3e7, { duration: 290 })] },
    { user: 'b', slotFree: true, speed: 1e6, queue: 0, files: [f('@@m\\SB\\Night Drive.mp3', 8e6, { duration: 212, bitrate: 320 })] },
    { user: 'c', slotFree: true, speed: 1e6, queue: 0, files: [f('@@m\\Other\\Overpass.mp3', 8e6, { duration: 211, bitrate: 320 })] },
  ];
  const v = Q.songView(answers, { ...Q.DEFAULT_PREFS, strictTitle: true }, { artist: 'SB', title: 'Night Drive', length: 211 });
  assert.strictEqual(v.length, 1); // the live version is 79 s too long, Overpass isn't the title
  assert.strictEqual(v[0].users, 2);
  assert.strictEqual(v[0].sources[0].ext, 'flac');
  assert.strictEqual(Q.songView(answers, { ...Q.DEFAULT_PREFS, prefFormat: 'mp3' }, { title: 'Night Drive', length: 211 })[0].sources[0].ext, 'mp3');
});

test('rate limiter: 2 per window', async () => {
  let t = 0;
  const r = new Q.RateLimiter(2, 1000, () => t);
  await r.wait(); await r.wait();
  assert.strictEqual(r.delay(), 1000);
  t = 600; assert.strictEqual(r.delay(), 400);
  t = 1000; assert.strictEqual(r.delay(), 0);
});

test('another source stands in for missing tracks by title, else position', () => {
  const src = { files: [{ name: '01 Intro.flac' }, { name: '02 Night Drive.flac' }, { name: '03 Overpass.flac' }] };
  const missing = [{ name: '02 - Night Drive.mp3', index: 1, total: 3 }, { name: 'track03.mp3', index: 2, total: 3 }, { name: 'x.mp3', index: 5, total: 9 }];
  assert.deepStrictEqual(Q.matchRemaining(missing, src).map((p) => p.f.name), ['02 Night Drive.flac', '03 Overpass.flac']);
});

test('slsk-search: what a match is on offer as, best first', () => {
  const o = Q.offers({ sources: [{ user: 'a', ext: 'mp3', bitrate: 320 }, { user: 'b', ext: 'flac', bitDepth: 16, sampleRate: 44100 }, { user: 'c', ext: 'flac', bitDepth: 24, sampleRate: 96000 }, { user: 'd', ext: 'flac', bitDepth: 16, sampleRate: 44100 }, { user: 'e', ext: 'flac' }] });
  assert.deepStrictEqual(o.map((x) => [x.text, x.users]), [['FLAC · 24-bit · 96 kHz', 1], ['FLAC · 16-bit · 44.1 kHz', 2], ['FLAC · lossless', 1], ['MP3 · 320 kbps', 1]]);
  assert.equal(Q.offerText({ ext: 'flac', bitDepth: 24, sampleRate: 96000 }), 'FLAC · 24-bit · 96 kHz');
  assert.deepStrictEqual(Q.offers({ sources: [{ user: 'a', formats: ['mp3'], lossless: false, bitrate: 256 }] }).map((x) => x.text), ['MP3 · 256 kbps']);
});

test('slsk-search: an album folder\'s files for the ticked tracks', () => {
  const files = [{ name: '01 - Intro.flac' }, { name: '02 - Song Two (feat. X).flac' }, { name: '03 - Track 3.flac' }];
  assert.deepStrictEqual(Q.pickTracks(files, ['Song Two', 'Something else'], [2, 3], 3).map((f) => f.name), ['02 - Song Two (feat. X).flac', '03 - Track 3.flac']);
  assert.deepStrictEqual(Q.pickTracks(files, ['Nope'], [3], 5), []);
});
