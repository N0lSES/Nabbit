const test = require('node:test');
const assert = require('node:assert');
const Y = require('../downloader/ytmusic');
const S = require('../downloader/soundcloud');

const run = (text, browseId, pageType) => (browseId ? { text, navigationEndpoint: { browseEndpoint: { browseId,
  browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } } } : { text });
const thumb = (url) => ({ musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: url + '=w60-h60-l90-rj' }, { url: url + '=w120-h120-l90-rj' }] } } });
const col = (...runs) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs } } });

// Shaped like YouTube Music's browse answer for an artist page.
const page = {
  header: { musicImmersiveHeaderRenderer: {
    title: { runs: [{ text: 'Studio B' }] },
    description: { runs: [{ text: 'Night-time synth duo.' }] },
    thumbnail: thumb('https://lh3.googleusercontent.com/artist'),
    subscriptionButton: { subscribeButtonRenderer: { longSubscriberCountText: { runs: [{ text: '1.2M subscribers' }] } } },
    monthlyListenerCount: { runs: [{ text: '3.4M monthly audience' }] },
  } },
  contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
    { musicShelfRenderer: { title: { runs: [{ text: 'Top songs' }] }, contents: [
      { musicResponsiveListItemRenderer: {
        flexColumns: [col({ text: 'Night Drive' }), col(run('Studio B', 'UCaaaaaaaaaaaaaaaaaaaaaa', 'MUSIC_PAGE_TYPE_ARTIST')), col(run('Night Drive', 'MPREb_album1', 'MUSIC_PAGE_TYPE_ALBUM'))],
        playlistItemData: { videoId: 'abcdefghijk' }, thumbnail: thumb('https://lh3.googleusercontent.com/song') } },
    ] } },
    { musicCarouselShelfRenderer: { header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Albums' }] } } }, contents: [
      { musicTwoRowItemRenderer: { title: { runs: [{ text: 'Night Drive' }] }, subtitle: { runs: [{ text: 'Album' }, { text: ' • ' }, { text: '2024' }] },
        thumbnailRenderer: thumb('https://lh3.googleusercontent.com/alb'),
        navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_album1', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ALBUM' } } } } } },
    ] } },
    { musicCarouselShelfRenderer: { header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Videos' }] } } }, contents: [
      { musicTwoRowItemRenderer: { title: { runs: [{ text: 'Night Drive (Live)' }] }, subtitle: { runs: [{ text: '2.1M views' }] },
        thumbnailRenderer: thumb('https://i.ytimg.com/vid'), navigationEndpoint: { watchEndpoint: { videoId: 'zyxwvutsrqp' } } } },
    ] } },
    { musicCarouselShelfRenderer: { header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Fans might also like' }] } } }, contents: [
      { musicTwoRowItemRenderer: { title: { runs: [{ text: 'B Side' }] }, subtitle: { runs: [{ text: '210K subscribers' }] },
        thumbnailRenderer: thumb('https://lh3.googleusercontent.com/bside'),
        navigationEndpoint: { browseEndpoint: { browseId: 'UCbbbbbbbbbbbbbbbbbbbbbb', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' } } } } } },
    ] } },
  ] } } } }] } },
};

test('YouTube Music artist page: header, top songs, albums, videos, related artists', () => {
  const a = Y.parseArtist(page);
  assert.equal(a.name, 'Studio B');
  assert.equal(a.subs, '1.2M subscribers · 3.4M monthly audience');
  assert.equal(a.description, 'Night-time synth duo.');
  assert.match(a.thumbnail, /=w544-h544/);
  assert.deepEqual(a.sections.map((s) => [s.title, s.kind, s.items.length]),
    [['Top songs', 'songs', 1], ['Albums', 'tiles', 1], ['Videos', 'tiles', 1], ['Fans might also like', 'tiles', 1]]);
  const song = a.sections[0].items[0];
  assert.equal(song.url, 'https://music.youtube.com/watch?v=abcdefghijk');
  assert.equal(song.album, 'Night Drive');
  const album = a.sections[1].items[0];
  assert.deepEqual([album.type, album.kind, album.year, album.url], ['albums', 'Album', '2024', 'https://music.youtube.com/browse/MPREb_album1']);
  assert.equal(a.sections[2].items[0].url, 'https://music.youtube.com/watch?v=zyxwvutsrqp');
  const fan = a.sections[3].items[0];
  assert.deepEqual([fan.type, fan.url, fan.subs], ['artists', 'https://music.youtube.com/channel/UCbbbbbbbbbbbbbbbbbbbbbb', '210K subscribers']);
});

test('YouTube Music: artist links, browse request, artist search rows', () => {
  assert.equal(Y.artistId('https://music.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa'), 'UCaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(Y.artistId('https://music.youtube.com/browse/MPLAUCaaaaaaaaaa'), 'MPLAUCaaaaaaaaaa');
  assert.equal(Y.artistId('https://example.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa'), null);
  const req = Y.browseRequest('UCaaaaaaaaaaaaaaaaaaaaaa');
  assert.match(req.url, /\/youtubei\/v1\/browse/);
  const body = JSON.parse(req.init.body);
  assert.equal(body.browseId, 'UCaaaaaaaaaaaaaaaaaaaaaa');
  assert.equal(body.query, undefined);
  assert.equal(body.context.client.clientName, 'WEB_REMIX');
  const rows = Y.parseSearch({ contents: [{ musicResponsiveListItemRenderer: {
    flexColumns: [col({ text: 'Studio B' }), col({ text: 'Artist' }, { text: ' • ' }, { text: '1.2M subscribers' })],
    navigationEndpoint: { browseEndpoint: { browseId: 'UCaaaaaaaaaaaaaaaaaaaaaa' } }, thumbnail: thumb('https://lh3.googleusercontent.com/a') } }] }, 'artists');
  assert.deepEqual([rows[0].kind, rows[0].title, rows[0].subs, rows[0].url], ['Artist', 'Studio B', '1.2M subscribers', 'https://music.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa']);
  assert.equal(Y.PARAMS.artists, 'EgWKAQIgAWoKEAoQAxAEEAkQBQ==');
});

test('SoundCloud artist page: profile, popular, albums, latest (no repeats), playlists', () => {
  const t = (id, title) => ({ title, permalink_url: `https://soundcloud.com/studio-b/${id}`, duration: 200000, user: { username: 'Studio B', permalink_url: 'https://soundcloud.com/studio-b' } });
  const a = S.parseArtist(
    { kind: 'user', username: 'Studio B', followers_count: 12345, track_count: 40, city: 'Berlin', country_code: 'DE', description: 'Synths.', avatar_url: 'https://i1.sndcdn.com/avatars-x-large.jpg', permalink_url: 'https://soundcloud.com/studio-b' },
    {
      top: { collection: [t('a', 'One'), t('b', 'Two')] },
      tracks: { collection: [t('b', 'Two'), t('c', 'Three')] },
      albums: { collection: [{ title: 'Night Drive', set_type: 'album', track_count: 12, permalink_url: 'https://soundcloud.com/studio-b/sets/night-drive', release_date: '2024-03-01T00:00:00Z', user: {} }] },
      playlists: { collection: [] },
    });
  assert.equal(a.name, 'Studio B');
  assert.equal(a.subs, '12K followers · 40 tracks · Berlin, DE');
  assert.match(a.thumbnail, /-t500x500\.jpg$/);
  assert.deepEqual(a.sections.map((s) => [s.title, s.items.map((i) => i.title)]),
    [['Popular tracks', ['One', 'Two']], ['Albums', ['Night Drive']], ['Latest tracks', ['Three']]]);
  assert.equal(a.sections[1].kind, 'tiles');
  assert.equal(S.followers(1), '1 follower');
  assert.equal(S.followers(2500000), '2.5M followers');
  assert.ok(S.isProfileUrl('https://soundcloud.com/studio-b'));
  assert.ok(!S.isProfileUrl('https://soundcloud.com/studio-b/night-drive'));
  assert.ok(!S.isProfileUrl('https://soundcloud.com/discover'));
  assert.match(S.userSectionUrl(42, S.ARTIST_SECTIONS[0], 'cid'), /users\/42\/toptracks\?client_id=cid&limit=10/);
  assert.match(S.resolveUrl('https://soundcloud.com/studio-b', 'cid'), /resolve\?url=https%3A%2F%2Fsoundcloud\.com%2Fstudio-b&client_id=cid/);
  const users = S.parseSearch({ collection: [{ username: 'Studio B', followers_count: 999, permalink_url: 'https://soundcloud.com/studio-b', avatar_url: 'https://i1.sndcdn.com/avatars-y-large.jpg' }] }, 'artists');
  assert.deepEqual([users[0].kind, users[0].subs], ['Artist', '999 followers']);
});
