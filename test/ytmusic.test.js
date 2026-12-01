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

test('your YouTube Music: signed-in header, home sections, playlist / album ids', () => {
  const Y = require('../downloader/ytmusic');
  const hd = Y.authHeaders('SAPI', 1700000000000);
  assert.equal(hd.Authorization, `SAPISIDHASH 1700000000_${require('crypto').createHash('sha1').update('1700000000 SAPI https://music.youtube.com').digest('hex')}`);
  assert.equal(hd['X-Goog-AuthUser'], '0');
  const h3 = Y.authHeaders({ sapisid: 'S', p1: 'P1', p3: 'P3' }, 1700000000000).Authorization;
  assert.match(h3, /^SAPISIDHASH 1700000000_\w{40} SAPISID1PHASH 1700000000_\w{40} SAPISID3PHASH 1700000000_\w{40}$/);
  const tracked = (v) => ({ responseContext: { serviceTrackingParams: [{ service: 'GFEEDBACK', params: [{ key: 'logged_in', value: v }] }] } });
  assert.deepStrictEqual([Y.loggedIn(tracked('1')), Y.loggedIn(tracked('0')), Y.loggedIn({})], [true, false, null]);
  assert.equal(Y.browseIdOf('https://music.youtube.com/playlist?list=PLabc'), 'VLPLabc');
  assert.equal(Y.browseIdOf('https://music.youtube.com/browse/MPREb_x1'), 'MPREb_x1');
  const tile = (title, browseId) => ({ musicTwoRowItemRenderer: { title: { runs: [{ text: title }] }, navigationEndpoint: { browseEndpoint: { browseId } }, subtitle: { runs: [{ text: 'Playlist' }] } } });
  const home = { contents: { musicCarouselShelfRenderer: { header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: 'Mixed for you' }] } } }, contents: [tile('My Supermix', 'VLRDTMAK5uy_x')] } } };
  const playlists = { contents: { gridRenderer: { items: [tile('Road trip', 'VLPLroad')] } } };
  const r = Y.parseHome({ home, playlists });
  assert.deepEqual(r.sections.map((s) => [s.title, s.kind, s.items[0].title]), [['Mixed for you', 'tiles', 'My Supermix'], ['Your playlists', 'tiles', 'Road trip']]);
  assert.equal(Y.parseAccount({ x: { activeAccountHeaderRenderer: { accountName: { runs: [{ text: 'Me' }] }, accountPhoto: { thumbnails: [{ url: 'a' }, { url: 'b' }] } } } }).name, 'Me');
});

test('YouTube Music player answer: a music video (OMV / UGC) or the album track (ATV)', () => {
  const Y = require('../downloader/ytmusic');
  const r = Y.playerRequest('abcdefghijk');
  assert.equal(JSON.parse(r.init.body).videoId, 'abcdefghijk');
  assert.match(r.url, /\/player\?/);
  const v = (type, author = 'Studio B') => ({ videoDetails: { musicVideoType: type, title: 'Neon Static (Official Video)', author, lengthSeconds: '262' } });
  assert.deepStrictEqual(Y.parsePlayer(v('MUSIC_VIDEO_TYPE_OMV', 'StudioBVEVO')), { type: 'MUSIC_VIDEO_TYPE_OMV', video: true, title: 'Neon Static (Official Video)', artist: 'StudioB', duration: 262 });
  assert.equal(Y.parsePlayer(v('MUSIC_VIDEO_TYPE_UGC')).video, true);
  assert.equal(Y.parsePlayer(v('MUSIC_VIDEO_TYPE_ATV', 'Studio B - Topic')).video, false);
  assert.equal(Y.parsePlayer(v('MUSIC_VIDEO_TYPE_ATV', 'Studio B - Topic')).artist, 'Studio B');
  assert.equal(Y.parsePlayer({}), null);
});

test('playlists past 100 songs: the continuation at the end of the playlist shelf, not the suggestions', () => {
  const song = (n) => row([[run(`Song ${n}`)], [run('Artist'), run(' • '), run('3:00')]], { playlistItemData: { videoId: `vid${String(n).padStart(8, '0')}` } });
  const cont = (token) => ({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } } });
  const first = { contents: { twoColumnBrowseResultsRenderer: { secondaryContents: { sectionListRenderer: {
    contents: [{ musicPlaylistShelfRenderer: { contents: [song(1), song(2), cont('PAGE2')] } }, { musicShelfRenderer: { title: { runs: [{ text: 'Suggestions' }] }, contents: [song(99)] } }],
    continuations: [{ nextContinuationData: { continuation: 'SECTIONS' } }] } } } } };
  const second = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [song(3), song(2), cont('PAGE3')] } }] };
  const last = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [song(4)] } }] };
  assert.equal(Y.setContinuation(first), 'PAGE2');
  assert.equal(Y.setContinuation(second), 'PAGE3');
  assert.equal(Y.setContinuation(last), null);
  const rows = Y.parseSetPage(first, [second, last]);
  assert.deepEqual(rows.map((r) => r.title), ['Song 1', 'Song 2', 'Song 3', 'Song 4']); // no suggestion, no repeat
  // the older form: the shelf's own continuation
  assert.equal(Y.setContinuation({ continuationContents: { musicPlaylistShelfContinuation: { contents: [], continuations: [{ nextContinuationData: { continuation: 'OLD' } }] } } }), 'OLD');
  const req = Y.continuationRequest('PAGE2');
  assert.equal(JSON.parse(req.init.body).continuation, 'PAGE2');
  assert.ok(!('browseId' in JSON.parse(req.init.body)));
  assert.match(Y.continuationRequest('A=B', true).url, /ctoken=A%3DB&continuation=A%3DB&type=next/);
});

test('ytmusic: a long playlist\'s next part, wherever YouTube puts the token; its song count', () => {
  const wrap = (item) => ({ contents: { twoColumnBrowseResultsRenderer: { secondaryContents: { sectionListRenderer: { contents: [{ musicPlaylistShelfRenderer: { contents: [item] } }] } } } } });
  assert.equal(Y.setContinuation(wrap({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'A' } } } })), 'A');
  assert.equal(Y.setContinuation(wrap({ continuationItemRenderer: { continuationEndpoint: { commandExecutorCommand: { commands: [{ x: 1 }, { continuationCommand: { token: 'B' } }] } } } })), 'B');
  assert.equal(Y.setContinuation(wrap({ continuationItemRenderer: { button: { buttonRenderer: { command: { continuationCommand: { token: 'C' } } } } } })), 'C');
  assert.equal(Y.setContinuation(wrap({})), null);
  assert.equal(Y.setCount({ header: { musicResponsiveHeaderRenderer: { secondSubtitle: { runs: [{ text: '1,234 songs' }, { text: ' • 80+ hours' }] } } } }), 1234);
  assert.equal(Y.setCount({}), null);
});
