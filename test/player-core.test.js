const test = require('node:test');
const assert = require('node:assert');
const P = require('../lib/player/player-core');
const L = require('../lib/player/library');

test('times: short, long and days', () => {
  assert.strictEqual(P.fmtTime(187), '3:07');
  assert.strictEqual(P.fmtTime(3723), '1:02:03');
  assert.strictEqual(P.fmtLong(630 * 3600 + 10 * 60 + 21), '26 days 6:10:21');
  assert.strictEqual(P.fmtLong(86400 + 65), '1 day 0:01:05');
  assert.strictEqual(P.fmtLong(5000), '1:23:20');
});

test('waveform: relative to the loudest part, curved, then bars', () => {
  const s = P.waveShape([0.1, 0.2, 0.4]);
  assert.strictEqual(s[2], 1);
  assert.ok(s[0] < 0.15 && s[1] < 0.4); // quieter parts sink on the curve
  assert.strictEqual(P.waveShape([]), null);
  const bars = P.waveBars([0, 1, 0, 0.5], 2);
  assert.deepStrictEqual(bars, [1, 0.5]);
  assert.deepStrictEqual(P.waveBars(null, 3), [0.04, 0.04, 0.04]);
});

test('playlists: add without repeats, move, remove, rename, normalize', () => {
  let pl = P.newPlaylist('  Road  trip ', ['a', 'b', 'a'], 1);
  assert.deepStrictEqual([pl.name, pl.items], ['Road trip', ['a', 'b']]);
  pl = P.addTo(pl, ['b', 'c', 'd'], 2);
  assert.deepStrictEqual(pl.items, ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(P.moveItem(pl, 0, 3).items, ['b', 'c', 'a', 'd']); // dropped before d
  assert.deepStrictEqual(P.moveItem(pl, 3, 0).items, ['d', 'a', 'b', 'c']);
  assert.deepStrictEqual(P.removeAt(pl, 1).items, ['a', 'c', 'd']);
  assert.strictEqual(P.rename(pl, '').name, 'Playlist');
  const n = P.normalizePlaylists([pl, { ...pl, name: 'dup' }, null, { id: 'x', items: ['q', 5, 'q'] }]);
  assert.deepStrictEqual(n.map((p) => [p.id === pl.id ? 'pl' : p.id, p.items]), [['pl', ['a', 'b', 'c', 'd']], ['x', ['q']]]);
});

test('plugin delay: blocks line up, come back in place, late ones grow the delay once per half second', () => {
  const B = 4, d = new P.HostDelay(B, { startBlocks: 2, maxBlocks: 6, ringBlocks: 16 });
  const sent = [];
  const run = (vals, t) => { const L = Float32Array.from(vals), R = Float32Array.from(vals); d.process(L, R, vals.length, t, (seq, a) => sent.push([seq, Array.from(a)])); return Array.from(L); };
  run([1, 2, 3, 4, 5, 6, 7, 8], 0);
  assert.deepStrictEqual(sent, [[0, [1, 2, 3, 4]], [1, [5, 6, 7, 8]]]);
  // The host doubles them; they play 2 blocks (8 samples) late.
  d.receive(0, Float32Array.from([2, 4, 6, 8]), Float32Array.from([2, 4, 6, 8]));
  d.receive(1, Float32Array.from([10, 12, 14, 16]), Float32Array.from([10, 12, 14, 16]));
  assert.deepStrictEqual(run([9, 10, 11, 12, 13, 14, 15, 16], 0.1), [2, 4, 6, 8, 10, 12, 14, 16]);
  // Block 2 isn't back: it plays as it went in (dry), and the delay grows by 2 blocks.
  const out = run([17, 18, 19, 20], 0.2);
  assert.strictEqual(out[0], 9); // block 2 as it went in
  // (the delay just grew, so the next samples come from further back: one small jump, once)
  assert.strictEqual(d.delay, 4 * B);
  assert.strictEqual(d.st.late, 1);
  // Another late block within half a second doesn't grow it again.
  run([21, 22, 23, 24], 0.3);
  assert.strictEqual(d.delay, 4 * B);
});

test('gapless: only between your own files, without a video showing; due right at the end', () => {
  const a = { path: 'a.flac' }, b = { path: 'b.flac', playable: true };
  assert.ok(P.canGapless(a, b));
  assert.ok(!P.canGapless(a, { url: 'x', stream: true }));
  assert.ok(!P.canGapless(a, b, { videoShown: true }));
  assert.ok(!P.canGapless(a, { path: 'v.mkv', hasVideo: true }));
  assert.ok(P.handoverDue(199.97, 200) && !P.handoverDue(199.5, 200) && !P.handoverDue(0, NaN));
});

test('first artist for a video search', () => {
  assert.strictEqual(L.firstArtist('Zedd, Foxes'), 'Zedd');
  assert.strictEqual(L.firstArtist('Zedd feat. Foxes'), 'Zedd');
  assert.strictEqual(L.firstArtist('Simon & Garfunkel'), 'Simon & Garfunkel');
  assert.strictEqual(L.firstArtist('Lil Nas X'), 'Lil Nas X');
});

test('DJ: tempo match with halving / doubling, Camelot distance, scores', () => {
  assert.ok(Math.abs(P.tempoMatch({ bpm: 128 }, { bpm: 124 }).rate - 128 / 124) < 1e-9);
  assert.deepStrictEqual(P.tempoMatch({ bpm: 140 }, { bpm: 70 }), { rate: 1, mult: 2 });
  assert.strictEqual(P.tempoMatch({ bpm: 128 }, { bpm: 100 }), null);
  assert.strictEqual(P.tempoMatch({ bpm: 128, conf: 0.05 }, { bpm: 128 }), null);
  assert.strictEqual(P.camelotDist('8A', '8A'), 0);
  assert.strictEqual(P.camelotDist('8A', '9A'), 1);
  assert.strictEqual(P.camelotDist('12A', '1A'), 1);
  assert.strictEqual(P.camelotDist('8A', '8B'), 1);
  assert.strictEqual(P.camelotDist('8A', '2A'), 6);
  assert.strictEqual(P.camelotDist('?', '2A'), null);
  const a = { bpm: 124, camelot: '8A' };
  assert.ok(P.mixScore(a, { bpm: 124, camelot: '9A' }) < P.mixScore(a, { bpm: 124, camelot: '3B' }));
  assert.ok(P.mixScore(a, { bpm: 125, camelot: '8A' }) < P.mixScore(a, { bpm: 110, camelot: '8A' }));
  assert.strictEqual(P.pickNext(a, [{ bpm: 100, camelot: '3A' }, null, { bpm: 123, camelot: '8B' }]), 2);
  // Same key wins over a neighbouring key, even a closer tempo; ties within same key go by tempo.
  assert.strictEqual(P.pickNext(a, [{ bpm: 124, camelot: '9A' }, { bpm: 131, camelot: '8A' }, { bpm: 126, camelot: '8A' }]), 2);
  assert.strictEqual(P.pickNext(a, [{ bpm: 124, camelot: '9A' }, { bpm: 110, camelot: '3B' }]), 0);
});

test('DJ: the mix starts on a bar of the outgoing song and the first beat of the next', () => {
  const a = { bpm: 120, offset: 0.25, conf: 0.8, end: 200, duration: 201 }; // a bar is 2 s
  const b = { bpm: 120, offset: 0.1, conf: 0.8, start: 1.3, end: 180 };
  const p = P.mixPlan(a, b, { fade: 12 });
  assert.ok(p.matched);
  assert.ok(Math.abs(((p.outAt - 0.25) / 2) - Math.round((p.outAt - 0.25) / 2)) < 1e-9, 'on a bar');
  assert.ok(p.outAt <= 188 && p.outAt > 185);
  assert.ok(Math.abs(p.inAt - 1.6) < 1e-9, 'first beat at or after the sound starts');
  const plain = P.mixPlan(a, { start: 2, end: 100 }, { fade: 8 });
  assert.ok(!plain.matched && plain.rate === 1 && plain.outAt === 192 && plain.inAt === 2);
  assert.strictEqual(P.mixPlan({ end: 30 }, { end: 300 }, { fade: 20 }).len, 10); // at most a third of a song
});

test('DJ: beat phase error and equal-power gains', () => {
  const a = { bpm: 120, offset: 0 }, b = { bpm: 60, offset: 0 };
  assert.ok(Math.abs(P.beatPhaseError(a, 10, b, 4, 2)) < 1e-9);
  assert.ok(Math.abs(P.beatPhaseError(a, 10, { bpm: 120, offset: 0 }, 4.125) - 0.25) < 1e-9);
  assert.ok(Math.abs(P.beatPhaseError(a, 10, { bpm: 120, offset: 0 }, 4.375) + 0.25) < 1e-9);
  const [o, i] = P.fadeGains(0.5);
  assert.ok(Math.abs(o * o + i * i - 1) < 1e-9 && Math.abs(o - i) < 1e-9);
  assert.deepStrictEqual(P.fadeGains(0).map(Math.round), [1, 0]);
});

test('DJ: cut to the action: skip a long intro and outro, the next song\'s main part lands as the fade ends', () => {
  // 180 s: quiet intro to 32 s, loud to 150 s, quiet outro. 120 BPM (a bar is 2 s), first beat at 0.
  const env = [], low = [];
  for (let i = 0; i < 360; i++) { const t = i / 2, loud = t >= 32 && t < 150; env.push(loud ? -10 + Math.sin(i) : -28); low.push(loud ? -12 : -40); }
  const a = { bpm: 120, offset: 0, conf: 0.8, start: 0.5, end: 179, duration: 180, env, low };
  const act = P.actionSpan(a);
  assert.deepStrictEqual(act, { start: 32, end: 150 });
  const b = { ...a, env: env.slice(), low: low.slice(), action: undefined };
  const p = P.mixPlan(a, b, { fade: 8, cut: true });
  assert.ok(p.matched);
  assert.strictEqual(p.outAt + p.len, 150, 'a leaves as its main part ends');
  assert.strictEqual(p.inAt + p.len * p.rate, 32, "b's main part arrives as the fade ends");
  assert.ok(p.cutIn > 20 && p.cutOut > 25);
  // Without cut: as before.
  const q = P.mixPlan({ ...a, action: undefined }, { ...b, action: undefined }, { fade: 8 });
  assert.ok(q.inAt < 1 && q.outAt > 165);
  // Flat loudness (no clear intro / outro): nothing cut.
  const flat = { ...a, env: env.map(() => -10), low: low.map(() => -12), action: undefined };
  const r = P.mixPlan(flat, { ...flat, action: undefined }, { fade: 8, cut: true });
  assert.strictEqual(r.cutIn, 0);
  // Tempos too far apart to hold the beats: b comes in from its intro (a's outro is still skipped).
  const slow = { ...b, bpm: 100, action: undefined };
  const u = P.mixPlan(a, slow, { fade: 8, cut: true });
  assert.ok(!u.matched && u.cutIn === 0 && u.inAt < 1 && u.cutOut > 25);
});

test('DJ: shifting the next song into key by whole semitones (sample-rate style)', () => {
  assert.strictEqual(P.shiftCamelot('8A', 1), '3A'); // A minor → B♭ minor
  assert.strictEqual(P.shiftCamelot('8B', -2), '6B'); // C major → B♭ major
  assert.strictEqual(P.CAMELOT_KEYS[P.shiftCamelot('8B', 2)], 'D major');
  assert.strictEqual(P.shiftCamelot('5A', 12), '5A');
  // b is a semitone under a (E minor 9A vs F minor 4A) at a tempo a semitone slower: +1 fixes both.
  const a = { bpm: 128, camelot: '4A' }, b = { bpm: 128 / 2 ** (1 / 12), camelot: '9A' };
  const f = P.keyFit(a, 0, b);
  assert.strictEqual(f.k, 1);
  assert.strictEqual(f.kd, 0);
  assert.ok(f.matched && Math.abs(f.rel - 2 ** (1 / 12)) < 1e-6);
  // Already in key and tempo: no shift.
  assert.strictEqual(P.keyFit(a, 0, { bpm: 128, camelot: '4A' }).k, 0);
  // Within −5 … +8, and a's own shift counts.
  for (const c of ['1A', '6B', '11A']) { const g = P.keyFit(a, 3, { bpm: 100, camelot: c }); assert.ok(g.k >= -5 && g.k <= 8); }
  const g = P.keyFit({ bpm: 128, camelot: '8A' }, 2, { bpm: 128, camelot: '8A' });
  assert.strictEqual(g.k, 2); // a is up 2, so b goes up 2 to meet it
  // Not close in tempo: on key, beats not held, rel exactly the semitone ratio.
  const h = P.keyFit({ bpm: 128, camelot: '8A' }, 0, { bpm: 100, camelot: '3A' });
  assert.ok(!h.matched && Math.abs(h.rel - 2 ** (h.k / 12)) < 1e-9);
  const p = P.mixPlan({ bpm: 128, offset: 0, end: 200, duration: 200 }, { bpm: 100, offset: 0, end: 200 }, { fade: 10, fit: h });
  assert.ok(!p.matched && p.rate === h.rel && p.shift === h.k);
});

test('DJ: no shift needed and tempos within 8 %: the pitch-kept tempo match', () => {
  const f = P.keyFit({ bpm: 123, camelot: '8B' }, 0, { bpm: 126, camelot: '8B' });
  assert.ok(f.k === 0 && f.stretch && f.matched && Math.abs(f.rel - 123 / 126) < 1e-9);
  // A clash a shift fixes still wins over stretching.
  const g = P.keyFit({ bpm: 128, camelot: '4A' }, 0, { bpm: 128 / 2 ** (1 / 12), camelot: '9A' });
  assert.ok(g.k === 1 && !g.stretch);
});

test('DJ: the action from synced lyrics (first vocals, first chorus, the last line)', () => {
  // 120 BPM (a bar is 2 s), 200 s. Intro to 18.8 s; verse; chorus at 50.1 s, back at 120 s; last line 160 s.
  const a = { bpm: 120, offset: 0, conf: 0.9, start: 0.3, end: 199, duration: 200 };
  const lines = [
    { t: 0, text: '' }, { t: 18.8, text: 'Woke up in the city' }, { t: 26, text: 'Lights on the river' }, { t: 34, text: 'Nobody knows me' },
    { t: 50.1, text: 'Hold on, hold on!' }, { t: 56, text: "We're not done yet" }, { t: 62, text: 'Run till the morning' },
    { t: 90, text: 'Second verse here' }, { t: 120, text: 'Hold on hold on' }, { t: 126, text: 'We’re not done yet' }, { t: 160, text: 'Goodbye' }, { t: 175, text: '♪' },
  ];
  assert.strictEqual(P.chorusStart(lines.filter((l) => l.text)), 50.1);
  const v = P.lyricsSpan(lines, a);
  assert.strictEqual(v.start, 18, 'the bar the first line starts on (a pickup counts)');
  assert.ok(v.end >= 166 && v.end <= 170 && v.end % 2 === 0, `after the last line, on a bar: ${v.end}`);
  assert.strictEqual(P.lyricsSpan(lines, a, 'chorus').start, 50);
  // Too few lines, or the first one past halfway: nothing from the lyrics.
  assert.strictEqual(P.lyricsSpan(lines.slice(0, 3), a), null);
  assert.strictEqual(P.lyricsSpan([{ t: 150, text: 'a' }, { t: 152, text: 'b' }, { t: 154, text: 'c' }, { t: 156, text: 'd' }], a).start, null);
  // Used by the mix: the next song's vocals arrive as the crossfade ends.
  const b = { ...a, action: v };
  const p = P.mixPlan({ ...a, action: { start: 10, end: 180 } }, b, { fade: 8, cut: true });
  assert.ok(Math.abs(p.inAt + p.len * p.rate - 18) < 1e-6);
});

test('DJ key shift: no big shift that neither fits the key nor holds the beats', () => {
  // The case from the pop-up: D major (10B) heard at 101.6 BPM, next E major (12B) at 146.6.
  const a = { bpm: 107.6, camelot: '5B' }; // E♭ major played a semitone down (−1): 101.6 BPM, D major
  const f = P.keyFit(a, -1, { bpm: 146.6, camelot: '12B' });
  assert.strictEqual(f.camelot, '10B', 'into the same key');
  assert.strictEqual(f.k, -2);
  assert.ok(!f.matched);
  // Same key and close in tempo after a speed-up: no shift, tempo stretched (pitch kept), ratio of the songs' tempos.
  const g = P.keyFit({ bpm: 120, camelot: '8A' }, 2, { bpm: 132, camelot: '10A' });
  assert.ok(g.k === 0 && g.stretch && Math.abs(g.rel - 120 / 132) < 1e-9);
});

test('DJ key shift with the pitch shifter: the key decides the shift, the tempo is stretched', () => {
  // The case from the pop-up: D major heard at 101.6 BPM (E♭ major 107.6 down a semitone), next E major at 146.6:
  // −2 into D major, and 146.6 is within 8 % of double 73.3? No: 101.6 / 73.3 = 1.39; nor of 146.6 itself: no beat hold.
  const a = { bpm: 107.6, camelot: '5B' };
  const f = P.keyFit(a, -1, { bpm: 146.6, camelot: '12B' }, { shifter: true });
  assert.ok(f.shifter && f.k === -2 && f.camelot === '10B' && !f.matched);
  // Tempo within 8 %: held, and the shift still only for the key (+1 here, not the tempo's).
  const g = P.keyFit({ bpm: 128, camelot: '4A' }, 0, { bpm: 124, camelot: '9A' }, { shifter: true });
  assert.ok(g.k === 1 && g.kd === 0 && g.matched && Math.abs(g.rel - 128 / 124) < 1e-9);
  // Same key already: no shift, tempo stretched.
  const h = P.keyFit({ bpm: 120, camelot: '8A' }, 0, { bpm: 126, camelot: '8A' }, { shifter: true });
  assert.ok(h.k === 0 && h.matched);
  // Not held: rel puts the next song at its shift's speed (a plain sample-rate shift).
  assert.ok(Math.abs(f.rel - 2 ** (-2 / 12) / 2 ** (-1 / 12)) < 1e-9);
});

test('playlists keep streamed songs with their details', () => {
  const PC = require('../lib/player/player-core');
  let pl = PC.newPlaylist('Mix', ['C:\\\\Music\\\\a.flac']);
  pl = PC.addSongs(pl, [{ url: 'https://music.youtube.com/watch?v=abcdefghijk', title: 'Odo', artist: 'Ado', duration: 210.4, thumbnail: 'https://i.ytimg.com/x.jpg', artistLinks: [{ name: 'Ado', url: 'https://music.youtube.com/channel/x' }] }, { url: 'javascript:alert(1)', title: 'no' }]);
  assert.deepEqual(pl.items, ['C:\\\\Music\\\\a.flac', 'https://music.youtube.com/watch?v=abcdefghijk']);
  assert.equal(pl.songs['https://music.youtube.com/watch?v=abcdefghijk'].title, 'Odo');
  assert.equal(pl.songs['https://music.youtube.com/watch?v=abcdefghijk'].duration, 210);
  const [n] = PC.normalizePlaylists([PC.removeAt(pl, 1)]);
  assert.deepEqual(n.songs, {}); // taken out: its details go too
  const [k] = PC.normalizePlaylists([pl]);
  assert.equal(k.songs['https://music.youtube.com/watch?v=abcdefghijk'].artist, 'Ado');
  assert.equal(PC.isStreamItem('nabbit-server://song/1'), true);
  assert.equal(PC.isStreamItem('C:\\\\a.mp3'), false);
});

test('playlists: your own cover is kept, and can be taken off', () => {
  const PC = require('../lib/player/player-core');
  const pl = PC.setCover(PC.newPlaylist('Mix', []), 'c123');
  assert.equal(PC.normalizePlaylists([pl])[0].cover, 'c123');
  assert.equal('cover' in PC.normalizePlaylists([PC.setCover(pl, '')])[0], false);
  assert.equal('cover' in PC.normalizePlaylists([{ ...pl, cover: '../x' }])[0], false);
});

test('skipping: two skips in a row start the cooldown, three seconds of a song end it', () => {
  const PC = require('../lib/player/player-core');
  const c = PC.skipCooldown();
  assert.equal(c.begin(), false, 'the first song');
  assert.equal(c.heard(2), false);
  assert.equal(c.heard(3.1), true);
  assert.equal(c.heard(4), false, 'said once');
  assert.equal(c.begin(), false, 'one skip');
  assert.equal(c.begin(), true, 'two in a row');
  assert.equal(c.begin(), true, 'and on');
  assert.equal(c.heard(3), true);
  assert.equal(c.begin(), false, 'one skip again');
  c.heard(200);
  assert.equal(c.begin(), false, 'a song played through is no skip');
});
