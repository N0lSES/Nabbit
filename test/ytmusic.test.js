// Tests for the YouTube Music search parser (run: npm test). The fixture mirrors the shape of a real
// WEB_REMIX search response: shelves of musicResponsiveListItemRenderer rows.
const test = require('node:test');
const assert = require('node:assert');
const Y = require('../downloader/ytmusic');

const run = (text, pageType, browseId) => (pageType ? { text, navigationEndpoint: { browseEndpoint: { browseId,
  browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } } } : { text });
const row = (cols, extra) => ({ musicResponsiveListItemRenderer: {
  flexColumns: cols.map((runs) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs } } })),
  thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://lh3.googleusercontent.com/abc=w60-h60-l90-rj' }, { url: 'https://lh3.googleusercontent.com/abc=w120-h120-l90-rj' }] } } },
  ...extra } });
const response = (rows) => ({ contents: { tabbedSearchResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: {
  contents: [{ musicShelfRenderer: { contents: rows } }] } } } }] } } });

test('songs: title, artists, album, duration, artwork, link', () => {
  const res = Y.parseSearch(response([
    row([[run('Never Gonna Give You Up')], [run('Rick Astley', 'MUSIC_PAGE_TYPE_ARTIST', 'UCuAXFkgsw1L7xaCfnd5JJOw'), run(' • '),
      run('Whenever You Need Somebody', 'MUSIC_PAGE_TYPE_ALBUM', 'MPREb_1'), run(' • '), run('3:34')], [run('1.9B plays')]],
    { playlistItemData: { videoId: 'lYBUbBu4W08' } }),
    row([[run('Never Gonna Give You Up (feat. Jared Dines)')], [run('Artist A', 'MUSIC_PAGE_TYPE_ARTIST'), run(' & '),
      run('Jared Dines', 'MUSIC_PAGE_TYPE_ARTIST'), run(' • '), run('Covers', 'MUSIC_PAGE_TYPE_ALBUM'), run(' • '), run('1:02:05')]],
    { playlistItemData: { videoId: 'aaaaaaaaaaa' } }),
  ]), 'songs');
  assert.strictEqual(res.length, 2);
  assert.deepStrictEqual(res[0], {
    type: 'songs', kind: 'Song', title: 'Never Gonna Give You Up', artist: 'Rick Astley', album: 'Whenever You Need Somebody',
    artistLinks: [{ name: 'Rick Astley', url: 'https://music.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw' }],
    albumUrl: 'https://music.youtube.com/browse/MPREb_1',
    year: null, tracks: null, duration: 214, thumbnail: 'https://lh3.googleusercontent.com/abc=w544-h544-l90-rj',
    url: 'https://music.youtube.com/watch?v=lYBUbBu4W08',
  });
  assert.strictEqual(res[1].artist, 'Artist A, Jared Dines');
  assert.deepStrictEqual(res[1].artistLinks, []); // fixture runs without browse IDs → no links
  assert.strictEqual(res[1].duration, 3725);
});

test('albums and playlists: browse links, kind, year, track count', () => {
  const albums = Y.parseSearch(response([
    row([[run('Whenever You Need Somebody')], [run('Album'), run(' • '), run('Rick Astley', 'MUSIC_PAGE_TYPE_ARTIST'), run(' • '), run('1987')]],
      { navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_xyz' } } }),
    row([[run('Never Gonna Give You Up')], [run('Single'), run(' • '), run('Various Artists'), run(' • '), run('2022')]],
      { navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_abc' } } }),
  ]), 'albums');
  assert.deepStrictEqual(albums.map((a) => [a.kind, a.title, a.artist, a.year, a.url]), [
    ['Album', 'Whenever You Need Somebody', 'Rick Astley', '1987', 'https://music.youtube.com/browse/MPREb_xyz'],
    ['Single', 'Never Gonna Give You Up', 'Various Artists', '2022', 'https://music.youtube.com/browse/MPREb_abc'],
  ]);
  const lists = Y.parseSearch(response([
    row([[run('80s Hits')], [run('Playlist'), run(' • '), run('Someone', 'MUSIC_PAGE_TYPE_USER_CHANNEL'), run(' • '), run('120 songs')]],
      { navigationEndpoint: { browseEndpoint: { browseId: 'VLPLabc123' } } }),
  ]), 'playlists');
  assert.deepStrictEqual([lists[0].artist, lists[0].tracks, lists[0].url], ['Someone', 120, 'https://music.youtube.com/playlist?list=PLabc123']);
});

test('request uses the WEB_REMIX client and the section filter', () => {
  const r = Y.searchRequest(' never gonna ', 'albums');
  const body = JSON.parse(r.init.body);
  assert.strictEqual(body.query, 'never gonna');
  assert.strictEqual(body.params, Y.PARAMS.albums);
  assert.strictEqual(body.context.client.clientName, 'WEB_REMIX');
  assert.strictEqual(r.init.headers['X-YouTube-Client-Name'], '67');
});
