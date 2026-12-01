const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const S = require('../downloader/subsonic');

test('server: addresses', () => {
  assert.equal(S.normalizeBase('music.lan:4533'), 'http://music.lan:4533');
  assert.equal(S.normalizeBase('https://x.example.com/navidrome/rest/'), 'https://x.example.com/navidrome');
  assert.equal(S.normalizeBase(' https://x.example.com/app/#/login '), 'https://x.example.com');
  assert.throws(() => S.normalizeBase(''), /address/);
  assert.throws(() => S.normalizeBase('ftp://x'), /http/);
  assert.deepStrictEqual(S.parseServerUrl(S.serverUrl('album', 'al-1 2')), { type: 'album', id: 'al-1 2' });
  assert.equal(S.parseServerUrl('https://music.youtube.com/x'), null);
  assert.equal(S.isServerUrl('nabbit-server://song/9'), true);
  assert.equal(S.coverUrl('c1', 600), 'nbcover://art/c1?size=600');
});

test('server: sign-in never sends the password', () => {
  const acc = { base: 'http://m', user: 'me', password: 'sesame' };
  const u = new URL(S.restUrl(acc, 'ping', { size: 5, skip: null }, 'abc'));
  assert.equal(u.pathname, '/rest/ping');
  assert.equal(u.searchParams.get('u'), 'me');
  assert.equal(u.searchParams.get('s'), 'abc');
  assert.equal(u.searchParams.get('t'), crypto.createHash('md5').update('sesameabc').digest('hex'));
  assert.equal(u.searchParams.get('p'), null);
  assert.equal(u.searchParams.get('f'), 'json');
  assert.equal(u.searchParams.get('size'), '5');
  assert.equal(u.searchParams.has('skip'), false);
  const plain = new URL(S.restUrl({ ...acc, plain: true }, 'ping'));
  assert.equal(plain.searchParams.get('p'), `enc:${Buffer.from('sesame').toString('hex')}`);
  const key = new URL(S.restUrl({ base: 'http://m', apiKey: 'K' }, 'ping'));
  assert.equal(key.searchParams.get('apiKey'), 'K');
  assert.equal(key.searchParams.get('u'), null);
});

test('server: answers', () => {
  assert.equal(S.body({ 'subsonic-response': { status: 'ok', version: '1.16.1' } }).version, '1.16.1');
  assert.throws(() => S.body({ 'subsonic-response': { status: 'failed', error: { code: 40 } } }), /Wrong user name or password/);
  assert.throws(() => S.body({}), /Subsonic/);
  const s = S.song({ id: 's1', title: 'Neon Static', artist: 'Studio B', artistId: 'a1', album: 'Night Drive', albumId: 'al1', coverArt: 'al1', duration: 273, suffix: 'flac', bitDepth: 24, samplingRate: 96000, year: 2019, track: 3 });
  assert.equal(s.url, 'nabbit-server://song/s1');
  assert.equal(s.albumUrl, 'nabbit-server://album/al1');
  assert.deepStrictEqual(s.artistLinks, [{ name: 'Studio B', url: 'nabbit-server://artist/a1' }]);
  assert.equal(s.lossless, true);
  assert.equal(s.thumbnail, 'nbcover://art/al1?size=300');
  assert.equal(S.song({ id: 'v', isVideo: true }), null);
  assert.equal(S.albums([{ id: 'al1', name: 'Night Drive', songCount: 9 }, null])[0].tracks, 9);
});

test('server: lossless streams as it is, other formats converted', () => {
  assert.deepStrictEqual(S.streamParams({ suffix: 'flac' }, 'normal'), { format: 'raw' });
  assert.deepStrictEqual(S.streamParams({ suffix: 'flac' }, 'low'), { format: 'mp3', maxBitRate: 128 });
  assert.deepStrictEqual(S.streamParams({ suffix: 'm4a', contentType: 'audio/mp4; codecs=alac' }, 'high'), { format: 'mp3', maxBitRate: 320 });
  assert.deepStrictEqual(S.streamParams({ suffix: 'dsf' }, 'high'), { format: 'mp3', maxBitRate: 320 });
});
