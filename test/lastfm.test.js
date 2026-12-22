const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const LF = require('../lib/services/lastfm');
const P = require('../lib/player/player-core');

test('signature: name+value sorted, format left out, secret on the end, MD5', () => {
  const sig = LF.sign({ method: 'auth.getSession', token: 'abc', api_key: 'k', format: 'json' }, 'sec');
  assert.strictEqual(sig, crypto.createHash('md5').update('api_keykmethodauth.getSessiontokenabcsec').digest('hex'));
});

test('scrobble parameters: indexed, album artist only when different, at most 50', () => {
  const p = LF.scrobbleParams([{ artist: 'A', track: 'T', album: 'Al', albumArtist: 'A', duration: 187.4, timestamp: 1700000000.9 }]);
  assert.deepStrictEqual(p, { 'artist[0]': 'A', 'track[0]': 'T', 'timestamp[0]': '1700000000', 'album[0]': 'Al', 'duration[0]': '187' });
  assert.strictEqual(Object.keys(LF.scrobbleParams(Array.from({ length: 60 }, () => ({ artist: 'a', track: 't', timestamp: 1 })))).filter((k) => k.startsWith('artist')).length, 50);
});

test('a play needs an artist and a title; the first of "A; B" is the artist', () => {
  assert.strictEqual(LF.playOf({ title: 'x' }, 1), null);
  assert.strictEqual(LF.playOf({ artist: 'Glass Harbor; Studio B', title: 'Salt' }, 5).artist, 'Glass Harbor');
});

test('scrobble rule: over 30 s, after half or 4 minutes', () => {
  assert.ok(!P.scrobbleDue(100, 25));
  assert.ok(!P.scrobbleDue(89, 180) && P.scrobbleDue(90, 180));
  assert.ok(P.scrobbleDue(240, 1200) && !P.scrobbleDue(239, 1200));
});

test('queue: kept until Last.fm takes it; a lost session keeps it for later', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-')), 'q.json');
  let keys = { key: 'k', secret: 's', sk: 'sess' }, calls = [];
  const answer = { ok: { scrobbles: {} } };
  let mode = 'ok';
  const lf = LF.createLastfm({
    fetch: async (url, o) => { calls.push(new URLSearchParams(o.body).get('method')); return { status: 200, json: async () => (mode === 'ok' ? answer.ok : { error: 9, message: 'Invalid session key' }) }; },
    getKeys: () => keys, setSession: (sk) => { keys = { ...keys, sk }; }, queueFile: file, openUrl: () => {},
  });
  mode = 'bad';
  lf.scrobble({ artist: 'A', title: 'T' }, 100);
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(lf.pendingCount(), 1); // signed out: still waiting
  assert.strictEqual(keys.sk, '');
  keys.sk = 'new'; mode = 'ok';
  await lf.flush();
  assert.strictEqual(lf.pendingCount(), 0);
  assert.deepStrictEqual(calls, ['track.scrobble', 'track.scrobble']);
});

test('Discovery reads your listening: top artists, you, similar artists, an artist\'s numbers with yours', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const asked = [];
  const answers = {
    'user.getTopArtists': { topartists: { artist: [{ name: 'Olswel', playcount: '812', url: 'https://www.last.fm/music/Olswel' }, { name: '', playcount: '1' }] } },
    'user.getInfo': { user: { name: 'matt', playcount: '48213', artist_count: '2310', registered: { unixtime: '1546300800' } } },
    'artist.getSimilar': { similarartists: { artist: [{ name: 'A', match: '0.92' }, { name: 'B', match: '0.4' }] } },
    'artist.getInfo': { artist: { name: 'Olswel', stats: { listeners: '1200', playcount: '90000', userplaycount: '812' }, tags: { tag: [{ name: 'cloud rap' }] } } },
  };
  const lf = LF.createLastfm({
    fetch: async (url) => { const q = new URL(url).searchParams; asked.push([q.get('method'), q.get('user') || q.get('artist'), q.get('period'), q.get('username')]); return { status: 200, json: async () => answers[q.get('method')] }; },
    getKeys: () => ({ key: 'k', secret: '', sk: '', user: 'matt' }), setSession: () => {}, queueFile: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lf-')), 'q.json'), openUrl: () => {},
  });
  assert.ok(lf.canRead());
  assert.deepStrictEqual(await lf.topArtists('1month', 10), [{ name: 'Olswel', plays: 812, url: 'https://www.last.fm/music/Olswel' }]);
  assert.deepStrictEqual(asked[0], ['user.getTopArtists', 'matt', '1month', null]);
  const me = await lf.userInfo();
  assert.strictEqual(me.scrobbles, 48213); assert.strictEqual(me.since, 1546300800); assert.strictEqual(me.artists, 2310);
  assert.deepStrictEqual(await lf.similar('Olswel'), [{ name: 'A', match: 0.92 }, { name: 'B', match: 0.4 }]);
  const st = await lf.artistStats('Olswel');
  assert.deepStrictEqual(st, { name: 'Olswel', listeners: 1200, plays: 90000, yourPlays: 812, tags: ['cloud rap'], url: null });
  assert.strictEqual(asked[3][3], 'matt'); // your plays asked for
});

test('an artist from Last.fm (the artist panel)', () => {
  const r = LF.parseLastfmArtist({ artist: { name: 'Studio B', url: 'https://last.fm/x', stats: { listeners: '1234', playcount: '99' }, tags: { tag: [{ name: 'synthwave' }, { name: 'seen live' }] },
    similar: { artist: [{ name: 'Glass Harbor' }] }, bio: { summary: 'Studio B is a duo. <a href="x">Read more on Last.fm</a>' } } });
  assert.deepStrictEqual(r, { name: 'Studio B', listeners: 1234, plays: 99, tags: ['synthwave'], bio: 'Studio B is a duo.', similar: ['Glass Harbor'], url: 'https://last.fm/x' });
  assert.equal(LF.parseLastfmArtist({ error: 6 }), null);
});

test('track.getInfo: description, tags, counts, your plays and love', () => {
  const { parseLastfmTrack } = require('../lib/services/lastfm');
  const t = parseLastfmTrack({ track: { name: 'Song', artist: { name: 'Band' }, album: { title: 'LP' }, listeners: '1234', playcount: '99999', userplaycount: '42', userloved: '1', duration: '215000',
    toptags: { tag: [{ name: 'house' }, { name: 'seen live' }, { name: 'deep' }] }, wiki: { summary: 'A <b>great</b> song. <a href="https://www.last.fm/x">Read more on Last.fm</a>.' }, url: 'https://www.last.fm/music/Band/_/Song' } });
  assert.deepStrictEqual(t, { title: 'Song', artist: 'Band', album: 'LP', listeners: 1234, plays: 99999, yourPlays: 42, loved: true, tags: ['house', 'deep'], about: 'A great song.', duration: 215, url: 'https://www.last.fm/music/Band/_/Song' });
  const bare = parseLastfmTrack({ track: { name: 'X', artist: { name: 'Y' } } });
  assert.strictEqual(bare.yourPlays, null); assert.strictEqual(bare.loved, null); assert.strictEqual(bare.about, null);
  assert.strictEqual(parseLastfmTrack({ error: 6 }), null);
});

test('Last.fm wants Pro (error 33): said plainly, not asked again; scrobbling carries on', async () => {
  const L = require('../lib/services/lastfm'), os = require('os'), path = require('path'), fs = require('fs');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-lf-')), 'q.json'), asked = [];
  const lf = L.createLastfm({ queueFile: f, openUrl() {}, setSession() {}, getKeys: () => ({ key: 'k', secret: 's', sk: 'x', user: 'me' }),
    fetch: async (url, o) => { const m = new URLSearchParams(o.body || url.split('?')[1]).get('method'); asked.push(m); return { status: 200, json: async () => (m === 'track.scrobble' ? { scrobbles: {} } : { error: 33, message: 'Pro Required' }) }; } });
  await assert.rejects(lf.topArtists('7day'), (e) => e.code === 33 && /Scrobbling still works/.test(e.message));
  await assert.rejects(lf.similar('X'), /Last\.fm Pro/);
  assert.strictEqual(await lf.love({ artist: 'A', title: 'B', duration: 200 }, true), false);
  assert.deepStrictEqual(asked, ['user.getTopArtists'], 'asked once');
  lf.scrobble({ artist: 'A', title: 'B', duration: 200 }, 1700000000);
  await lf.flush();
  assert.deepStrictEqual([asked.at(-1), lf.pendingCount()], ['track.scrobble', 0]);
});
