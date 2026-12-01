const test = require('node:test');
const assert = require('node:assert');
const D = require('../downloader/drm');

test('DRM services: which, and what a link is', () => {
  assert.strictEqual(D.siteName('https://open.spotify.com/track/abc'), 'Spotify');
  assert.strictEqual(D.siteName('https://music.apple.com/us/album/x/123?i=456'), 'Apple Music');
  assert.strictEqual(D.siteName('https://www.youtube.com/watch?v=x'), null);
  assert.strictEqual(D.kindFromUrl('https://music.apple.com/us/album/x/123?i=456'), 'track');
  assert.strictEqual(D.kindFromUrl('https://tidal.com/browse/album/1'), 'album');
  assert.strictEqual(D.isoSeconds('PT3M15S'), 195);
});

test('pages: Spotify embed, Deezer API, JSON-LD, Open Graph', () => {
  const next = { props: { pageProps: { state: { data: { entity: { name: 'Night Drive', subtitle: 'Studio B', trackList: [{ title: 'Exit 47', subtitle: 'Studio B, Lumen', duration: 304000 }] } } } } } };
  const sp = D.parseSpotify(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(next)}</script>`, 'album');
  assert.deepStrictEqual([sp.kind, sp.title, sp.artist, sp.tracks[0].artist, sp.tracks[0].duration], ['album', 'Night Drive', 'Studio B', 'Studio B', 304]);
  const dz = D.parseDeezer({ title: 'Mix', tracks: { data: [{ title: 'Overpass', artist: { name: 'Studio B' }, duration: 242 }] } }, 'playlist');
  assert.deepStrictEqual([dz.kind, dz.tracks[0].title], ['playlist', 'Overpass']);
  const ld = { '@type': 'MusicRecording', name: 'Waking Up', byArtist: [{ name: '10 Years' }], duration: 'PT3M15S' };
  assert.deepStrictEqual(D.parsePage(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`, 'https://music.apple.com/us/album/x/1?i=2'),
    { kind: 'track', title: 'Waking Up', artist: '10 Years', duration: 195, thumbnail: null });
  const og = D.parsePage('<meta property="og:title" content="Waking Up by 10 Years on TIDAL"><meta property="og:type" content="music.song">', 'https://tidal.com/browse/track/1');
  assert.deepStrictEqual([og.kind, og.title, og.artist], ['track', 'Waking Up', '10 Years']);
});
