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

test('your SoundCloud home: picks for you, feed, history, likes, playlists', () => {
  const S = require('../downloader/soundcloud');
  const tr = (id, title) => ({ id, title, permalink_url: `https://soundcloud.com/a/${id}`, user: { username: 'A', permalink_url: 'https://soundcloud.com/a' }, duration: 120000, artwork_url: 'https://i1.sndcdn.com/artworks-x-large.jpg' });
  const home = S.parseHome({
    selections: { collection: [{ title: 'Made for you', items: { collection: [
      { kind: 'system-playlist', urn: 'soundcloud:system-playlists:weekly:1', title: 'Weekly Wave', permalink_url: 'https://soundcloud.com/discover/sets/weekly::me', tracks: [{ id: 1 }, { id: 2 }] }] } }] },
    stream: { collection: [{ type: 'track', track: tr(1, 'One') }, { type: 'track-repost', track: tr(2, 'Two') }, { type: 'track', track: tr(1, 'One') },
      { type: 'playlist', playlist: { id: 9, title: 'Set', permalink_url: 'https://soundcloud.com/a/sets/set', set_type: 'album', track_count: 3 } }] },
    history: { collection: [{ track: tr(3, 'Three') }] },
    likes: { collection: [{ track: tr(4, 'Four') }] },
    library: { collection: [{ type: 'playlist-like', playlist: { id: 10, title: 'Mine', permalink_url: 'https://soundcloud.com/a/sets/mine', track_count: 5 } }] },
  });
  assert.deepEqual(home.sections.map((s) => [s.title, s.kind, s.items.length]), [
    ['Made for you', 'tiles', 1], ['From your feed', 'songs', 2], ['New sets in your feed', 'tiles', 1], ['Recently played', 'songs', 1], ['Your likes', 'songs', 1], ['Your playlists and albums', 'tiles', 1]]);
  const mix = home.sections[0].items[0];
  assert.equal(mix.kind, 'Mix'); assert.equal(mix.urn, 'soundcloud:system-playlists:weekly:1'); assert.equal(mix.tracks, 2);
  assert.equal(home.sections[2].items[0].kind, 'Album');
  // The SoundCloud tab's pages: the feed keeps who posted or reposted, Library splits albums from playlists.
  assert.deepEqual(home.tabs.feed.map((p) => [p.item.title, p.repost]), [['One', false], ['Two', true], ['One', false], ['Set', false]]);
  assert.equal(home.tabs.feed[0].by.name, 'A');
  assert.equal(home.tabs.home.picks.length, 1);
  assert.equal(home.tabs.library.likes.length, 1);
  assert.equal(home.tabs.library.playlists.length, 1);
  assert.equal(home.tabs.library.albums.length, 0);
  assert.equal(home.sections[1].items[0].thumbnail, 'https://i1.sndcdn.com/artworks-x-t500x500.jpg');
  // A set's tracks: the whole ones, and the ids to look up.
  assert.deepEqual(S.setTracks({ tracks: [tr(1, 'a'), { id: 2 }, { id: 3 }] }).missing, [2, 3]);
  assert.match(S.apiUrl('me/play-history/tracks', 'CID', { limit: 30 }), /^https:\/\/api-v2\.soundcloud\.com\/me\/play-history\/tracks\?client_id=CID&linked_partitioning=1&app_locale=en&limit=30$/);
});

test('SoundCloud picks: artists and tracks among the sets, mixes\' made-up artwork, art to fall back on', () => {
  const S = require('../downloader/soundcloud');
  const user = S.rowFromSet({ kind: 'user', username: 'Olswel', permalink_url: 'https://soundcloud.com/olswel', avatar_url: 'https://i1.sndcdn.com/avatars-a-large.jpg', followers_count: 1200 });
  assert.equal(user.type, 'artists'); assert.equal(user.title, 'Olswel'); assert.equal(user.thumbnail, 'https://i1.sndcdn.com/avatars-a-t500x500.jpg');
  const mix = S.rowFromSet({ kind: 'system-playlist', urn: 'soundcloud:system-playlists:mix:1', title: 'Your Mix 1', permalink_url: 'https://soundcloud.com/discover/sets/mix:1',
    calculated_artwork_url: 'https://i1.sndcdn.com/artworks-m-{size}.jpg', tracks: [{ id: 1, artwork_url: 'https://i1.sndcdn.com/artworks-t1-large.jpg' }] });
  assert.equal(mix.thumbnail, 'https://i1.sndcdn.com/artworks-m-t500x500.jpg');
  assert.ok(mix.arts.includes('https://i1.sndcdn.com/artworks-t1-t500x500.jpg'));
  // A set without its own artwork takes its first track's.
  const set = S.rowFromSet({ kind: 'playlist', id: 5, title: 'Mine', permalink_url: 'https://soundcloud.com/a/sets/mine', tracks: [{ id: 2, artwork_url: 'https://i1.sndcdn.com/artworks-t2-large.jpg' }] });
  assert.equal(set.thumbnail, 'https://i1.sndcdn.com/artworks-t2-t500x500.jpg');
  assert.equal(S.rowFromSet({ kind: 'playlist' }), null); // nothing to show
});

test('soundcloud: comments, read only', () => {
  const SC = require('../downloader/soundcloud');
  assert.match(SC.commentsUrl(123, 'CID'), /^https:\/\/api-v2\.soundcloud\.com\/tracks\/123\/comments\?client_id=CID/);
  const now = Date.parse('2026-11-27T12:00:00Z');
  const p = SC.parseComments({ collection: [
    { id: 1, body: 'this drop!!', timestamp: 61500, created_at: '2026-11-20T12:00:00Z', user: { username: 'dj', avatar_url: 'https://i1.sndcdn.com/avatars-x-large.jpg', permalink_url: 'https://soundcloud.com/dj' } },
    { id: 2, body: '', user: {} }, { id: 3, body: 'old one', timestamp: null, created_at: '2024/11/27 12:00:00 +0000', user: { username: 'b' } }],
    next_href: 'https://api-v2.soundcloud.com/tracks/123/comments?offset=x&limit=50' }, now);
  assert.equal(p.comments.length, 2);
  assert.equal(p.comments[0].at, 62); assert.equal(p.comments[0].time, '1 week ago'); assert.match(p.comments[0].avatar, /t200x200/);
  assert.equal(p.comments[1].at, null); assert.equal(p.comments[1].time, '2 years ago');
  assert.equal(p.next, 'sc:https://api-v2.soundcloud.com/tracks/123/comments?offset=x&limit=50');
  assert.match(SC.nextCommentsUrl(p.next.slice(3), 'CID'), /client_id=CID/);
  assert.equal(SC.nextCommentsUrl('https://evil.example/tracks/1/comments', 'CID'), null);
  assert.equal(SC.nextCommentsUrl('https://api-v2.soundcloud.com/me', 'CID'), null);
});
