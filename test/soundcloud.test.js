const test = require('node:test');
const assert = require('node:assert');
const SC = require('../downloader/soundcloud');

test('SoundCloud client_id from the page scripts', () => {
  const html = '<script crossorigin src="https://a-v2.sndcdn.com/assets/0-abc.js"></script><script crossorigin src="https://a-v2.sndcdn.com/assets/49-def.js"></script>';
  assert.deepEqual(SC.scriptUrls(html), ['https://a-v2.sndcdn.com/assets/0-abc.js', 'https://a-v2.sndcdn.com/assets/49-def.js']);
  assert.equal(SC.clientIdFrom('...{client_id:"AbCdEfGhIjKlMnOpQrStUvWxYz012345",env:"production"}'), 'AbCdEfGhIjKlMnOpQrStUvWxYz012345');
  assert.equal(SC.clientIdFrom('nothing here'), null);
  const u = new URL(SC.searchUrl(' obey me ', 'albums', 'ID'));
  assert.equal(u.pathname, '/search/albums');
  assert.equal(u.searchParams.get('q'), 'obey me');
  assert.equal(new URL(SC.searchUrl('x', 'playlists', 'ID')).pathname, '/search/playlists_without_albums');
  assert.equal(new URL(SC.searchUrl('x', 'songs', 'ID')).pathname, '/search/tracks');
});

test('SoundCloud search rows', () => {
  const user = { username: 'Olswel', permalink_url: 'https://soundcloud.com/olswel', avatar_url: 'https://i1.sndcdn.com/avatars-a-large.jpg' };
  const [song] = SC.parseSearch({ collection: [{
    kind: 'track', title: 'Obey Me', permalink_url: 'https://soundcloud.com/olswel/obey-me', full_duration: 129500, duration: 129500,
    artwork_url: 'https://i1.sndcdn.com/artworks-x-large.jpg', display_date: '2024-05-01T00:00:00Z', user,
    publisher_metadata: { album_title: 'Obey Me' },
  }] }, 'songs');
  assert.equal(song.provider, 'soundcloud');
  assert.equal(song.thumbnail, 'https://i1.sndcdn.com/artworks-x-t500x500.jpg');
  assert.equal(song.duration, 130);
  assert.equal(song.year, '2024');
  assert.equal(song.album, 'Obey Me');
  assert.deepEqual(song.artistLinks, [{ name: 'Olswel', url: 'https://soundcloud.com/olswel' }]);

  const [album, noArt] = SC.parseSearch({ collection: [
    { kind: 'playlist', set_type: 'ep', title: 'Obey Me', permalink_url: 'https://soundcloud.com/olswel/sets/obey-me', track_count: 2,
      artwork_url: null, release_date: '2024-05-01T00:00:00Z', user, tracks: [{ artwork_url: 'https://i1.sndcdn.com/artworks-t1-large.jpg' }] },
    { kind: 'playlist', title: 'Mix', permalink_url: 'https://soundcloud.com/olswel/sets/mix', track_count: 9, artwork_url: null, user, tracks: [{ id: 1 }] },
    { kind: 'playlist', title: 'Bad link', permalink_url: 'javascript:alert(1)', user },
  ] }, 'albums');
  assert.equal(album.kind, 'EP');
  assert.equal(album.tracks, 2);
  assert.equal(album.year, '2024');
  assert.equal(album.thumbnail, 'https://i1.sndcdn.com/artworks-t1-t500x500.jpg');
  assert.equal(noArt.thumbnail, null); // never the uploader's avatar for a set
  assert.equal(noArt.kind, 'Album');
});
