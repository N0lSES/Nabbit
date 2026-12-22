const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const D = require('../lib/social/discord-rpc');

test('discord pipe: frames go out and come back whole, even split', () => {
  const f = D.encode(D.OP.FRAME, { cmd: 'SET_ACTIVITY', n: 'é' });
  assert.equal(f.readInt32LE(0), 1);
  assert.equal(f.readInt32LE(4), f.length - 8);
  const got = [];
  const feed = D.decoder((op, m) => got.push([op, m]));
  const two = Buffer.concat([f, D.encode(D.OP.PING, { x: 1 })]);
  feed(two.subarray(0, 5)); feed(two.subarray(5, 20)); feed(two.subarray(20));
  assert.deepStrictEqual(got, [[1, { cmd: 'SET_ACTIVITY', n: 'é' }], [3, { x: 1 }]]);
  assert.equal(D.pipePath(0, 'win32'), '\\\\?\\pipe\\discord-ipc-0');
  assert.equal(D.pipePath(2, 'linux', { XDG_RUNTIME_DIR: '/run/user/1000' }), '/run/user/1000/discord-ipc-2');
});

test('discord: the ready-made Nabbit closest to a colour', () => {
  assert.equal(D.presetFor('#ff2a1f'), 'nabbit_ff2a1f');
  assert.equal(D.presetFor('#3a80f0'), 'nabbit_3d8bff');
  assert.equal(D.presetFor('#a066ff'), 'nabbit_9b5cff');
  assert.equal(D.presetFor('nonsense'), 'nabbit_ff2a1f');
});

test('discord: a streamed song shows its cover with your Nabbit on it, a bar and a Play button', () => {
  const now = 1_000_000_000;
  const song = { title: 'Neon Static', artist: 'Studio B', album: 'Night Drive', year: 2024, duration: 221, position: 72, playing: true, rate: 1, stream: true,
    url: 'https://music.youtube.com/watch?v=abcdefghijk&list=x', art: 'https://i.ytimg.com/vi/abc/hq.jpg' };
  const a = D.activity(song, null, { mode: 'songs', avatar: 'https://pc.ts.net/nabbit/n/tok-1.png', now });
  assert.equal(a.type, 2);
  assert.deepStrictEqual([a.details, a.state, a.status_display_type], ['Neon Static', 'Studio B', 1]);
  assert.deepStrictEqual(a.assets, { large_image: song.art, large_text: 'Night Drive - 2024', small_image: 'https://pc.ts.net/nabbit/n/tok-1.png', small_text: 'Nabbit' });
  assert.deepStrictEqual(a.timestamps, { start: now - 72000, end: now - 72000 + 221000 });
  assert.deepStrictEqual(a.buttons, [{ label: 'Play on YouTube Music', url: 'https://music.youtube.com/watch?v=abcdefghijk' }]);
  // twice as fast: the bar runs at that speed
  const fast = D.activity({ ...song, rate: 2 }, null, { mode: 'songs', now });
  assert.equal(fast.timestamps.end - fast.timestamps.start, 110500);
});

test('discord: your own file with a public cover shows it, with your Nabbit on it (no Play button)', () => {
  const song = { title: 'Static Bloom', artist: 'Hollow Arcade', album: 'Paper Planes', year: 2006, duration: 187, position: 0, playing: true, stream: false, art: 'https://pc.ts.net/nabbit/n/tok-abc.jpg' };
  const a = D.activity(song, null, { mode: 'songs', preset: 'nabbit_3d8bff', now: 1 });
  assert.deepStrictEqual(a.assets, { large_image: song.art, large_text: 'Paper Planes - 2006', small_image: 'nabbit_3d8bff', small_text: 'Nabbit' });
  assert.equal(a.buttons, undefined);
});

test('discord: your own file with no public cover shows your Nabbit big; paused, then gone', () => {
  const now = 2_000_000_000;
  const song = { title: 'Static Bloom', artist: 'Hollow Arcade', album: 'Paper Planes', duration: 187, position: 10, playing: true, stream: false, art: 'data:image/png;base64,xx' };
  const a = D.activity(song, null, { mode: 'songs', preset: 'nabbit_3d8bff', now });
  assert.deepStrictEqual(a.assets, { large_image: 'nabbit_3d8bff', large_text: 'Paper Planes' });
  assert.equal(a.buttons, undefined);
  const noAlbum = D.activity(song, null, { mode: 'songs', preset: 'nabbit_3d8bff', album: false, now });
  assert.equal(noAlbum.assets.large_text, 'Nabbit');
  const paused = D.activity({ ...song, playing: false, pausedAt: now - 60000 }, null, { mode: 'songs', now });
  assert.equal(paused.timestamps, undefined);
  assert.equal(paused.state, 'Hollow Arcade'); // (no "(paused)": it just stops, then goes after 5 minutes)
  assert.equal(D.activity({ ...song, playing: false, pausedAt: now - 6 * 60000 }, null, { mode: 'songs', now }), null);
  assert.equal(D.activity(song, null, { mode: 'off', now }), null);
});

test('discord: the Toolbox, only when asked for, and never file names', () => {
  const t = D.toolsText(['convert', 'convert', 'convert', 'download']);
  assert.deepStrictEqual(t, { text: 'Converting 3 files', sub: 'Downloading 1 file' });
  assert.equal(D.toolsText([]), null);
  assert.equal(D.activity(null, t, { mode: 'songs' }), null);
  const a = D.activity(null, { ...t, since: 5000 }, { mode: 'tools', preset: 'nabbit_ff2a1f' });
  assert.deepStrictEqual([a.type, a.details, a.state, a.timestamps.start], [0, 'Converting 3 files', 'Downloading 1 file', 5000]);
});

test('discord: connects through the first pipe that answers, sends the newest activity once, retries later', () => {
  const socks = [];
  const fake = (p) => {
    const s = new EventEmitter();
    s.path = p; s.out = []; s.write = (b) => s.out.push(b); s.destroy = () => s.emit('close');
    socks.push(s);
    setImmediate(() => (p.endsWith('-0') ? s.emit('close') : s.emit('connect')));
    return s;
  };
  const pr = new D.Presence({ connect: fake });
  pr.setApp('123456789012345678');
  pr.set({ type: 2, details: 'A' });
  pr.set({ type: 2, details: 'B' });
  // (waits for the second pipe to have answered: a fixed wait can run first on a busy PC)
  const until = (ok, then, t0 = Date.now()) => (ok() || Date.now() - t0 > 3000 ? then() : setTimeout(() => until(ok, then, t0), 5));
  return new Promise((done) => until(() => socks[1] && socks[1].out.length > 0, () => {
    const s = socks[1];
    assert.ok(s, 'the second pipe was tried');
    assert.ok(s.path.endsWith('discord-ipc-1'));
    const out = [];
    const feed = D.decoder((op, m) => out.push([op, m]));
    s.out.forEach(feed);
    assert.deepStrictEqual(out[0], [0, { v: 1, client_id: '123456789012345678' }]);
    s.emit('data', D.encode(1, { cmd: 'DISPATCH', evt: 'READY' }));
    s.emit('data', D.encode(3, { p: 1 }));
    const out2 = [];
    const feed2 = D.decoder((op, m) => out2.push([op, m]));
    s.out.forEach(feed2);
    const frames = out2.filter(([op]) => op === 1);
    assert.equal(frames.length, 1);
    assert.equal(frames[0][1].args.activity.details, 'B');
    assert.ok(out2.some(([op]) => op === 4)); // pong
    pr.set({ type: 2, details: 'B' }); // the same again: not resent
    assert.equal(s.out.length, out2.length);
    pr.close();
    done();
  }));
});

test('discord: updates paced (Discord drops a burst), the newest sent; times a moment off are no change', () => {
  const socks = [];
  const fake = () => { const s = new EventEmitter(); s.out = []; s.write = (b) => s.out.push(b); s.destroy = () => s.emit('close'); socks.push(s); setImmediate(() => s.emit('connect')); return s; };
  const gap = D.Presence.GAP;
  D.Presence.GAP = 60;
  const pr = new D.Presence({ connect: fake });
  pr.setApp('123456789012345678');
  pr.set({ type: 2, details: 'A', timestamps: { start: 1000, end: 9000 } });
  const sent = () => { const out = []; const f = D.decoder((op, m) => { if (op === 1) out.push(m.args.activity && m.args.activity.details); }); socks[0].out.forEach(f); return out; };
  return new Promise((done) => setTimeout(() => {
    socks[0].emit('data', D.encode(1, { cmd: 'DISPATCH', evt: 'READY' }));
    assert.deepStrictEqual(sent(), ['A']);
    pr.set({ type: 2, details: 'A', timestamps: { start: 1500, end: 9500 } }); // the same song, its times a moment off
    pr.set({ type: 2, details: 'B' });
    pr.set({ type: 2, details: 'C' });
    assert.deepStrictEqual(sent(), ['A']); // held: too soon
    setTimeout(() => {
      assert.deepStrictEqual(sent(), ['A', 'C']); // the newest, once the gap is up
      pr.close();
      D.Presence.GAP = gap;
      done();
    }, 120);
  }, 30));
});

test('the Speed slider\'s pitch after the title, in semitones', () => {
  assert.equal(D.stLabel(1), '');
  assert.equal(D.stLabel(2), ' (+12.0 st)');
  assert.equal(D.stLabel(2 ** (-3 / 12)), ' (−3.0 st)');
  assert.equal(D.stLabel(1.05), ' (+0.8 st)');
  assert.equal(D.activity({ title: 'Exit 47', artist: 'Studio B', playing: true, duration: 200, position: 0, speed: 2 ** (2 / 12) }, null, { mode: 'songs' }).details, 'Exit 47 (+2.0 st)');
});
