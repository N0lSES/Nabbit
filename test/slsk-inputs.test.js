const test = require('node:test');
const assert = require('node:assert');
const I = require('../lib/services/slsk-inputs');

test('search strings: free text, Artist - Album, field lists', async () => {
  const one = (s, mode = 'albums') => I.resolveOne(s, mode, {});
  assert.deepStrictEqual((await one('Studio B - Night Drive'))[0].target, { artist: 'Studio B', title: 'Night Drive', album: 'Night Drive' });
  assert.deepStrictEqual((await one('night drive', 'songs'))[0], { mode: 'songs', target: { artist: '', title: 'night drive' }, label: 'night drive', prefs: {} });
  const f = (await one('title=Exit 47, artist=Studio B, length=3:35'))[0];
  assert.strictEqual(f.mode, 'songs');
  assert.deepStrictEqual(f.target, { title: 'Exit 47', artist: 'Studio B', length: 215 });
  assert.strictEqual((await one('album=Night Drive, artist=Studio B'))[0].mode, 'albums');
});

test('list lines: s: prefix, conditions, preferred conditions, comments', async () => {
  assert.strictEqual(I.parseListLine('# a comment'), null);
  const l = I.parseListLine('"Studio B - Night Drive" "strict-album=true; album-track-count>=6; format=flac" "format=flac"');
  assert.strictEqual(l.input, 'Studio B - Night Drive');
  assert.deepStrictEqual(l.prefs, { strictTitle: true, formats: ['flac'], prefFormat: 'flac' });
  assert.deepStrictEqual(l.tracks, { min: 6 });
  assert.strictEqual(I.parseListLine('s:"Studio B - Exit 47" "br >= 320"').mode, 'songs');
  assert.strictEqual(I.parseListLine('s:"Studio B - Exit 47" "br >= 320"').prefs.minBitrate, 320);
  const items = await I.resolveOne('"Studio B - Night Drive" "album-track-count=6"', 'albums', {});
  assert.deepStrictEqual([items[0].target.tracksMin, items[0].target.tracksMax], [6, 6]);
});

test('CSV: auto-detected columns, Exportify headers, albums vs songs', () => {
  const csv = 'Track Name,"Artist Name(s)",Album Name,Duration (ms)\n"Night Drive","Studio B, Lumen",Night Drive,211000\n,Studio B,Overpass Tapes,\n';
  const items = I.parseCsv(csv);
  assert.deepStrictEqual(items.map((x) => x.mode), ['songs', 'albums']);
  assert.deepStrictEqual(items[0].target, { artist: 'Studio B', title: 'Night Drive', album: 'Night Drive', length: 211, tracks: null });
  assert.strictEqual(items[1].target.title, 'Overpass Tapes');
  assert.throws(() => I.parseCsv('foo,bar\n1,2'), /no Title or Album/);
});

test('links: detection, slsk://, YouTube titles, Spotify / Bandcamp pages, MusicBrainz', () => {
  assert.strictEqual(I.detect('https://www.youtube.com/playlist?list=x'), 'youtube');
  assert.strictEqual(I.detect('https://open.spotify.com/playlist/abc'), 'spotify');
  assert.strictEqual(I.detect('https://studiob.bandcamp.com/album/night-drive'), 'bandcamp');
  assert.strictEqual(I.detect('https://musicbrainz.org/release/8a7b'), 'musicbrainz');
  assert.strictEqual(I.detect('C:\\lists\\wants.txt'), 'list');
  assert.deepStrictEqual(I.parseSlskLink('slsk://bob/@@music/Studio%20B/Night Drive/'), { user: 'bob', path: '@@music\\Studio B\\Night Drive', folder: true });
  assert.deepStrictEqual(I.artistTitle('Studio B - Exit 47 (Official Video)', 'StudioBVEVO'), { artist: 'Studio B', title: 'Exit 47' });
  assert.deepStrictEqual(I.artistTitle('Exit 47 [Lyrics]', 'Studio B - Topic'), { artist: 'Studio B', title: 'Exit 47' });
  const yt = I.parseYtDlp({ entries: [{ title: 'Studio B - Overpass', duration: 242 }, { title: '[Deleted video]' }, { title: 'x', track: 'Afterglow', artist: 'Studio B, Lumen', duration: 335 }] });
  assert.deepStrictEqual(yt.map((x) => x.target), [{ artist: 'Studio B', title: 'Overpass', length: 242 }, { artist: 'Studio B', title: 'Afterglow', length: 335 }]);
  const next = { props: { pageProps: { state: { data: { entity: { type: 'playlist', trackList: [{ title: 'Night Drive', subtitle: 'Studio B, Lumen', duration: 211000 }] } } } } } };
  const sp = I.parseSpotifyEmbed(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(next)}</script>`, 'playlist');
  assert.deepStrictEqual(sp[0].target, { artist: 'Studio B', title: 'Night Drive', length: 211 });
  const tralbum = JSON.stringify({ artist: 'Studio B', item_type: 'album', current: { title: 'Night Drive', type: 'album' }, trackinfo: [{ title: 'a' }, { title: 'b' }] }).replace(/"/g, '&quot;');
  assert.deepStrictEqual(I.parseBandcamp(`<div data-tralbum="${tralbum}"></div>`, 'https://x.bandcamp.com/album/y').items[0].target, { artist: 'Studio B', title: 'Night Drive', album: 'Night Drive', tracks: 2 });
  assert.deepStrictEqual(I.parseBandcamp('<a href="/album/one">1</a><a href="/album/two?x">2</a>', 'https://x.bandcamp.com/music').links, ['https://x.bandcamp.com/album/one', 'https://x.bandcamp.com/album/two']);
  const rel = (n) => ({ title: 'Night Drive', 'artist-credit': [{ name: 'Studio B' }], media: [{ 'track-count': n }] });
  assert.strictEqual(I.mbReleaseGroup([rel(6), rel(8), rel(6)]).target.tracks, 6);
});

test('resolveInputs collects errors per line', async () => {
  const r = await I.resolveInputs('Studio B - Night Drive\nslsk://nope\nhttps://example.com/x', 'albums', {});
  assert.strictEqual(r.items.length, 1);
  assert.strictEqual(r.errors.length, 2);
});
