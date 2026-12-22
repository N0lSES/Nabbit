const test = require('node:test');
const assert = require('node:assert');
const P = require('../downloader/playlist-convert');

test('playlist converter: pasted lists in the usual shapes', () => {
  const t = P.parseTextList('1. Studio B - Neon Static\nStatic Bloom by Hollow Arcade\nHigh Tide\tGlass Harbor\n• Low Orbit\nhttps://example.com/x\n');
  assert.deepStrictEqual(t, [
    { artist: 'Studio B', title: 'Neon Static' },
    { title: 'Static Bloom', artist: 'Hollow Arcade' },
    { title: 'High Tide', artist: 'Glass Harbor' },
    { title: 'Low Orbit', artist: '' },
  ]);
});

test('playlist converter: a CSV export with a header (Exportify-style)', () => {
  const t = P.parseTextList('Track Name,Artist Name(s),Album Name,Duration (ms)\n"Neon Static","Studio B, Guest","Night Drive",273000\n"Say ""Hi""",Hollow Arcade,,1000');
  assert.deepStrictEqual(t, [{ title: 'Neon Static', artist: 'Studio B', album: 'Night Drive' }, { title: 'Say "Hi"', artist: 'Hollow Arcade', album: '' }]);
});

test('playlist converter: links, video ids and YouTube Music requests', () => {
  assert.equal(P.isLink(' https://open.spotify.com/playlist/abc '), true);
  assert.equal(P.isLink('Artist - Title'), false);
  assert.equal(P.videoIdOf('https://music.youtube.com/watch?v=abcdefghijk&list=x'), 'abcdefghijk');
  assert.equal(P.videoIdOf('https://soundcloud.com/a/b'), null);
  const base = { url: 'x', init: { method: 'POST', headers: {}, body: JSON.stringify({ context: { client: {} }, browseId: 'x' }) } };
  const ids = Array.from({ length: 250 }, (_, i) => `id${String(i).padStart(9, '0')}`);
  const c = P.ytmCreateRequest(base, 'Late Night', ids, 'NOPE');
  const body = JSON.parse(c.init.body);
  assert.match(c.url, /playlist\/create/);
  assert.equal(body.browseId, undefined);
  assert.equal(body.privacyStatus, 'PRIVATE');
  assert.equal(body.videoIds.length, 200);
  const a = JSON.parse(P.ytmAddRequest(base, 'VLPL123', ids.slice(200)).init.body);
  assert.equal(a.playlistId, 'PL123');
  assert.equal(a.actions.length, 50);
  assert.deepStrictEqual(a.actions[0], { action: 'ACTION_ADD_VIDEO', addedVideoId: ids[200], dedupeOption: 'DEDUPE_OPTION_SKIP' });
  assert.equal(P.ytmPlaylistUrl('VLPL123'), 'https://music.youtube.com/playlist?list=PL123');
  assert.deepStrictEqual(P.scCreateBody('X', [1, '2', 0, 'a'], 'public').playlist.tracks, [1, 2]);
});

test('playlist converter: files', () => {
  const rows = [{ title: 'Neon Static', artist: 'Studio B', album: 'Night, Drive', duration: 273, url: 'https://music.youtube.com/watch?v=abcdefghijk' }, { title: 'Local', artist: '', path: 'C:\\Music\\a.flac', duration: 61 }];
  assert.equal(P.toM3U('Mix\nX', rows), '#EXTM3U\r\n#PLAYLIST:Mix X\r\n#EXTINF:273,Studio B - Neon Static\r\nhttps://music.youtube.com/watch?v=abcdefghijk\r\n#EXTINF:61,Local\r\nC:\\Music\\a.flac\r\n');
  assert.equal(P.toCSV(rows).split('\r\n')[1], 'Neon Static,Studio B,"Night, Drive",4:33,https://music.youtube.com/watch?v=abcdefghijk');
  assert.equal(P.toText(rows), 'Studio B - Neon Static\r\nLocal\r\n');
});

test('playlist converter: your own files', () => {
  const lib = [
    { path: 'a', title: 'Neon Static (2019 Remaster)', artist: 'Studio B', duration: 274 },
    { path: 'b', title: 'Neon Static', artist: 'Someone Else', duration: 273 },
    { path: 'c', title: 'Neon Static (Live)', artist: 'Studio B', duration: 400 },
  ];
  assert.equal(P.matchLocal({ title: 'Neon Static', artist: 'Studio B', duration: 273 }, lib).path, 'a');
  assert.equal(P.matchLocal({ title: 'Neon Static', artist: 'Nobody' }, lib), null);
  assert.equal(P.matchLocal({ title: 'Neon Static', artist: '' }, lib).path, 'a');
});

test('nearLocal: your songs most like it, for picking by hand', () => {
  const plc = require('../downloader/playlist-convert');
  const lib = [{ path: 'a', title: 'Midnight City (Remix)', artist: 'M83', duration: 300 }, { path: 'b', title: 'City Lights', artist: 'X' }, { path: 'c', title: 'Nope', artist: 'M83' }, { title: 'Midnight City' }];
  assert.deepStrictEqual(plc.nearLocal({ title: 'Midnight City', artist: 'M83', duration: 240 }, lib).map((x) => x.path), ['a', 'b']);
  assert.deepStrictEqual(plc.nearLocal({}, lib, 8, 'm83 nope').map((x) => x.path)[0], 'c');
  assert.deepStrictEqual(plc.nearLocal({ title: '' }, lib), []);
});
test('playlist converter: a song\'s own YouTube Music / SoundCloud link is used, not looked for', () => {
  const { ownRow } = require('../downloader/playlist-convert');
  const y = { title: 'Song', artist: 'A', duration: 200, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1' };
  const s = { title: 'Track', artist: 'B', id: 123, url: 'https://soundcloud.com/some-artist/some-track?in=x/sets/y' };
  assert.strictEqual(ownRow('stream', y).url, 'https://music.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.strictEqual(ownRow('stream', s).url, 'https://soundcloud.com/some-artist/some-track');
  assert.ok(ownRow('nabbit', y) && ownRow('ytmusic', y) && ownRow('soundcloud', s));
  assert.strictEqual(ownRow('soundcloud', y), null, 'another site\'s account: looked for');
  assert.strictEqual(ownRow('ytmusic', s), null);
  assert.strictEqual(ownRow('soundcloud', { ...s, id: null }), null, 'its number is needed to add it');
  assert.strictEqual(ownRow('stream', { ...s, snip: true }), null, 'a 30-second preview');
  for (const url of ['https://soundcloud.com/a/sets/b', 'https://soundcloud.com/a', 'https://soundcloud.com/a/likes', 'https://open.spotify.com/track/1', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ', '', null]) assert.strictEqual(ownRow('stream', { title: 'x', url }), null, String(url));
});
