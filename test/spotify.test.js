// Spotify in Player mode: the Web API's answers, the web player's (read by the extension), the tab's home,

const test = require('node:test');
const assert = require('node:assert');
const S = require('../lib/services/spotify');
const W = require('../lib/services/spotify-walk');

const ID = (n) => `${n}`.padEnd(22, 'A');

test('links, PKCE and the sign-in address', () => {
  assert.deepEqual(S.parseRef(`https://open.spotify.com/intl-de/playlist/${ID('p1')}?si=x`), { type: 'playlist', id: ID('p1') });
  assert.deepEqual(S.parseRef(`spotify:album:${ID('a1')}`), { type: 'album', id: ID('a1') });
  assert.deepEqual(S.parseRef('https://open.spotify.com/collection/tracks'), { type: 'liked' });
  assert.deepEqual(S.parseRef('spotify:user:bob:collection'), { type: 'liked' });
  assert.equal(S.parseRef('https://example.com/playlist/x'), null);
  assert.ok(S.isSpotifyMade('37i9dQZF1E39abc'));
  assert.ok(S.validClientId('0123456789abcdef0123456789ABCDEF'));
  assert.ok(!S.validClientId('nope'));
  const k = S.pkce();
  assert.match(k.verifier, /^[\w-]{43,128}$/);
  const u = new URL(S.authUrl('0123456789abcdef0123456789abcdef', k));
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:47816/callback');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('code_challenge'), k.challenge);
  assert.match(u.searchParams.get('scope'), /user-library-read/);
});

test('Web API answers → rows and tiles (the February 2026 names and the old ones)', () => {
  const track = { id: ID('t1'), name: 'Exit 47', duration_ms: 304400, artists: [{ name: 'Studio B' }, { name: 'Lumen' }], album: { name: 'Night Drive', images: [{ url: 'https://i.scdn.co/image/big', width: 1000 }, { url: 'https://i.scdn.co/image/mid', width: 640 }] } };
  const rows = S.playlistItems({ items: [{ item: track }, { track: { ...track, id: ID('t2') } }, { item: { type: 'episode', id: ID('e1') } }, { item: { ...track, is_local: true } }] });
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].url, rows[0].artist, rows[0].album, rows[0].thumbnail, rows[0].duration], [`https://open.spotify.com/track/${ID('t1')}`, 'Studio B, Lumen', 'Night Drive', 'https://i.scdn.co/image/mid', 304]);
  assert.deepEqual(rows[0].artistLinks, [{ name: 'Studio B' }, { name: 'Lumen' }]);
  const pls = S.apiPlaylists({ items: [{ id: ID('p1'), name: 'Mine', owner: { id: 'me' }, items: { total: 12 }, images: [] }, { id: '37i9dQZF1E3abcdefghij', name: 'Daily Mix 1', owner: { id: 'spotify', display_name: 'Spotify' }, tracks: { total: 50 } }] }, 'me');
  assert.deepEqual(pls.map((p) => [p.title, p.kind, p.tracks, p.note, p.mine]), [['Mine', 'Playlist', 12, '', true], ['Daily Mix 1', 'Mix', 50, 'Spotify', false]]);
  const als = S.apiAlbums({ items: [{ album: { id: ID('a1'), name: 'Night Drive', album_type: 'album', release_date: '2019-05-01', artists: [{ name: 'Studio B' }], images: [], tracks: { total: 1, items: [{ id: ID('t9'), name: 'Song', duration_ms: 1000, artists: [{ name: 'Studio B' }] }] } } }] });
  assert.deepEqual([als[0].year, als[0].songs.length, als[0].songs[0].album], [2019, 1, 'Night Drive']);
});

test('the web player\'s answers: home shelves, library and a playlist\'s songs, wherever they are', () => {
  const home = { data: { home: { sectionContainer: { sections: { items: [
    { data: { __typename: 'HomeGenericSectionData', title: { text: 'Made For Sam' } }, sectionItems: { items: [
      { content: { data: { __typename: 'Playlist', uri: 'spotify:playlist:37i9dQZF1E39aaaaaaaaaa', name: 'Daily Mix 1', images: { items: [{ sources: [{ url: 'https://i.scdn.co/image/dm1', width: 300 }] }] }, ownerV2: { data: { name: 'Spotify' } } } } },
      { content: { data: { __typename: 'Playlist', uri: 'spotify:playlist:37i9dQZEVXcbbbbbbbbbbb', name: 'Discover Weekly' } } },
    ] } },
    { data: { __typename: 'HomeGenericSectionData', title: { text: 'Jump back in' } }, sectionItems: { items: [{ content: { data: { uri: `spotify:album:${ID('a2')}`, name: 'Some Album', artists: { items: [{ profile: { name: 'Band' } }] } } } }] } },
  ] } } } } };
  const h = W.walk(home, 'home', {});
  assert.deepEqual(h.lists.map((l) => [l.title, l.shelf, l.type]), [['Daily Mix 1', 'Made For Sam', 'playlist'], ['Discover Weekly', 'Made For Sam', 'playlist'], ['Some Album', 'Jump back in', 'album']]);
  assert.equal(h.lists[0].thumbnail, 'https://i.scdn.co/image/dm1');
  // Newer answers: the shelf's name as transformedLabel; a nameless shelf on the home page.
  const h2 = W.walk({ data: { home: { sectionContainer: { sections: { items: [
    { data: { __typename: 'HomeGenericSectionData', title: { transformedLabel: 'Made For Sam' } }, sectionItems: { items: [{ content: { data: { uri: 'spotify:playlist:37i9dQZF1E39aaaaaaaaaa', name: 'Daily Mix 1' } } }] } },
    { data: { __typename: 'HomeShortsSectionData' }, sectionItems: { items: [{ content: { data: { uri: `spotify:playlist:${ID('p9')}`, name: 'Gym' } } }] } },
  ] } } } } }, 'home', {});
  assert.deepEqual(h2.lists.map((l) => l.shelf), ['Made For Sam', 'From your home']);
  assert.ok(S.isPersonalMix('37i9dQZEVXcabc') && !S.isPersonalMix('37i9dQZF1DXabc'));
  const lib = W.walk({ data: { me: { libraryV3: { totalCount: 1, items: [{ item: { data: { uri: `spotify:playlist:${ID('p5')}`, name: 'Road trip', ownerV2: { data: { name: 'Kim' } } } } }] } } } }, 'libraryV3', { offset: 0 });
  assert.deepEqual(lib.lists.map((l) => [l.title, l.library, l.owner]), [['Road trip', true, 'Kim']]);
  const song = (n) => ({ itemV2: { data: { __typename: 'Track', uri: `spotify:track:${ID(`t${n}`)}`, name: `Song ${n}`, trackDuration: { totalMilliseconds: 200000 },
    artists: { items: [{ profile: { name: 'Band' } }] }, albumOfTrack: { uri: `spotify:album:${ID('a3')}`, name: 'LP', coverArt: { sources: [{ url: 'https://i.scdn.co/image/lp', width: 300 }] } } } } });
  const pl = W.walk({ data: { playlistV2: { uri: `spotify:playlist:${ID('p5')}`, name: 'Road trip', content: { totalCount: 3, items: [song(1), song(2)] } } } }, 'fetchPlaylist', { uri: `spotify:playlist:${ID('p5')}`, offset: 0 });
  const box = pl.tracks[`spotify:playlist:${ID('p5')}`];
  assert.deepEqual([box.total, box.items.length, box.items[0].title, box.items[0].album, box.items[0].duration, box.items[0].artists], [3, 2, 'Song 1', 'LP', 200, ['Band']]);
  assert.ok(!pl.lists.some((l) => l.type === 'album'), "a song's album isn't one of your lists");
  // A later page: no playlist in the answer, so the request's own playlist.
  const more = W.walk({ data: { playlistV2: { content: { totalCount: 3, items: [song(3)] } } } }, 'fetchPlaylistContents', { uri: `spotify:playlist:${ID('p5')}`, offset: 2 });
  assert.equal(more.tracks[`spotify:playlist:${ID('p5')}`].items[0].title, 'Song 3');
  const liked = W.walk({ data: { me: { library: { tracks: { totalCount: 1, items: [{ track: { data: { uri: `spotify:track:${ID('t7')}`, name: 'Loved' } } }] } } } } }, 'fetchLibraryTracks', { offset: 0 });
  assert.deepEqual([liked.tracks.liked.total, liked.tracks.liked.items[0].title], [1, 'Loved']);
  assert.deepEqual(W.listPage({ data: { playlistV2: { content: { totalCount: 3, items: [1, 2] } } } }), { total: 3, count: 2 });
  assert.deepEqual(W.walk({ data: { me: { profile: { uri: 'spotify:user:sam', name: 'Sam' } } } }, 'profileAttributes').me, { name: 'Sam', avatar: null });
});

test('kept web-player lists: checked, merged, a full sync replacing your library, whole lists kept', () => {
  let st = S.mergeWeb({}, { library: true, lists: [
    { uri: 'spotify:playlist:37i9dQZF1E39aaaaaaaaaa', title: 'Daily Mix 1', shelf: 'Made For Sam', thumbnail: 'https://evil.example/x.jpg' },
    { uri: `spotify:playlist:${ID('p5')}`, title: 'Road trip', owner: 'Kim', library: true },
    { uri: 'javascript:alert(1)', title: 'bad' },
  ] }, 1000);
  assert.equal(Object.keys(st.lists).length, 2);
  assert.equal(st.lists['spotify:playlist:37i9dQZF1E39aaaaaaaaaa'].thumbnail, null, 'only Spotify\'s own pictures');
  st = S.mergeWeb(st, { tracks: { [`spotify:playlist:${ID('p5')}`]: { items: [{ uri: `spotify:track:${ID('t1')}`, title: 'Song 1', artists: ['Band'], duration: 200 }], total: 1, complete: true } } }, 2000);
  st = S.mergeWeb(st, { tracks: { [`spotify:playlist:${ID('p5')}`]: { items: [{ uri: `spotify:track:${ID('t9')}`, title: 'Other' }], total: 1, complete: false } } }, 3000);
  assert.equal(st.tracks[`spotify:playlist:${ID('p5')}`].items[0].title, 'Song 1', 'a first page doesn\'t replace a whole list');
  // Browsing (not a full sync) adds, a full sync replaces your mixes and library.
  st = S.mergeWeb(st, { lists: [{ uri: `spotify:playlist:${ID('p6')}`, title: 'Seen', shelf: 'Jump back in' }] }, 4000);
  assert.equal(Object.keys(st.lists).length, 3);
  st = S.mergeWeb(st, { library: true, lists: [{ uri: 'spotify:playlist:37i9dQZF1E39zzzzzzzzzz', title: 'Daily Mix 2', shelf: 'Made For Sam' }] }, 5000);
  assert.deepEqual(Object.values(st.lists).map((l) => l.title), ['Daily Mix 2']);
  assert.equal(st.libraryAt, 5000);
  const secs = S.homeSections({ connected: true, playlists: [], albums: [], liked: [] }, st);
  assert.deepEqual(secs.map((x) => x.title), ['Made for you', 'Your playlists']);
  assert.equal(secs[1].items[0].title, 'Liked Songs');
});

test('spotify: search answers → sections', () => {
  const j = {
    tracks: { items: [{ id: '4uLU6hMCjMI75M1A2tKUQC', name: 'Song', artists: [{ name: 'A' }], album: { name: 'Al', images: [{ url: 'https://i/x.jpg', width: 640 }] }, duration_ms: 200000 }, { type: 'episode', id: 'x' }] },
    albums: { items: [{ id: '1A2GTWGtFfWp7KSQTwWOyo', name: 'Al', album_type: 'album', artists: [{ name: 'A' }], images: [], release_date: '2020-01-01', total_tracks: 9 }] },
    playlists: { items: [null, { id: '37i9dQZF1DXcBWIGoYBM5M', name: 'Hits', owner: { id: 'spotify', display_name: 'Spotify' }, images: [], tracks: { total: 50 } }] },
  };
  const r = S.searchSections(j, 'me');
  assert.deepStrictEqual(r.sections.map((x) => [x.title, x.items.length]), [['Songs', 1], ['Albums', 1], ['Playlists', 1]]);
  assert.equal(r.sections[0].items[0].type, 'songs');
  assert.equal(r.sections[1].items[0].year, 2020);
  assert.equal(r.sections[1].items[0].tracks, 9);
  assert.deepStrictEqual(S.searchSections({}).sections, []);
});

test('spotify: Liked Songs from the web player are kept', () => {
  const st = S.mergeWeb({}, { tracks: { liked: { items: [{ uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', title: 'Song', artists: ['A'] }], total: 1, complete: true } } });
  assert.equal(st.tracks.liked.items.length, 1);
  assert.equal(st.tracks.liked.complete, true);
});
