// Tests for the Music Downloader helpers (run: npm test)
const test = require('node:test');
const assert = require('node:assert');
const M = require('../downloader/music');

test('YouTube Music search URLs pick the section with the #fragment', () => {
  assert.strictEqual(M.searchUrl('rick astley', 'songs'), 'https://music.youtube.com/search?q=rick%20astley#songs');
  assert.strictEqual(M.searchUrl(' a&b ', 'albums'), 'https://music.youtube.com/search?q=a%26b#albums');
  assert.strictEqual(M.searchUrl('x', 'playlists'), 'https://music.youtube.com/search?q=x#community%20playlists');
});

test('search results and album info from flat yt-dlp JSON', () => {
  const rows = M.searchResults({ entries: [
    { id: 'dQw4w9WgXcQ', title: 'Never Gonna Give You Up', artists: ['Rick Astley'], duration: 213, thumbnails: [{ url: 'https://s/1.jpg' }, { url: 'https://s/2.jpg' }] },
    { id: 'abc', url: 'https://music.youtube.com/watch?v=abc', title: 'Other', uploader: 'Someone - Topic' },
  ] }, 'songs');
  assert.deepStrictEqual(rows.map((r) => [r.title, r.artist, r.url, r.thumbnail]), [
    ['Never Gonna Give You Up', 'Rick Astley', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://s/2.jpg'],
    ['Other', 'Someone', 'https://music.youtube.com/watch?v=abc', null],
  ]);
  const album = M.albumInfo({ title: 'Album - Whenever You Need Somebody', channel: 'Rick Astley - Topic',
    entries: [{ id: 'a', title: 'Never Gonna Give You Up', duration: 213 }, { id: 'b', title: 'Whenever You Need Somebody', duration: 234 }] });
  assert.strictEqual(album.title, 'Whenever You Need Somebody');
  assert.strictEqual(album.artist, 'Rick Astley');
  assert.deepStrictEqual(album.entries.map((t) => t.index), [1, 2]);
  assert.strictEqual(album.duration, 447);
  // Cover from the first track, not the playlist's (often placeholder) thumbnail
  const withIds = M.albumInfo({ title: 'X', thumbnails: [{ url: 'https://i.ytimg.com/placeholder.jpg' }], entries: [{ id: 'lYBUbBu4W08', title: 'A' }] });
  assert.strictEqual(withIds.thumbnail, 'https://i.ytimg.com/vi/lYBUbBu4W08/mqdefault.jpg');
});

test('album format choices', () => {
  assert.deepStrictEqual(M.albumFormat('orig:m4a'), { selector: 'ba[ext=m4a]/ba', post: null });
  assert.deepStrictEqual(M.albumFormat('orig:best'), { selector: 'download/ba', post: null });
  assert.equal(M.albumFormat('convert:mp3').selector, 'download/ba/b');
  assert.deepStrictEqual(M.albumFormat('remux:ogg').post, { type: 'remux', ext: 'ogg' });
  assert.deepStrictEqual(M.albumFormat('convert:flac').post, { type: 'convert', preset: 'To Flac', ext: 'flac' });
  assert.throws(() => M.albumFormat('convert:exe'));
});

test('track / disc numbering and the per-file report line', () => {
  const args = M.musicTagArgs({ album: true });
  assert.ok(args.includes('%(playlist_index|1)02d:%(meta_track)s'));
  assert.ok(args.includes('%(nabbit_none|01)s:%(meta_disc)s'));
  assert.ok(args.includes('%(album,playlist_title,title)s:%(meta_album)s'));
  assert.ok(args.includes('%(album_artist,artists.0,artist,creator,uploader,channel)s:%(meta_album_artist)s'));
  assert.ok(args.includes(':(?P<meta_comment>)'));
  assert.ok(args.includes('%(release_year,release_date>%Y,upload_date>%Y|)s:%(meta_date)s'));
  const one = M.musicTagArgs();
  assert.ok(one.includes('%(nabbit_none|01)s:%(meta_track)s'));
  // A song on its own: its album only when it's on one; no title fallback; singles get no album.
  assert.ok(one.includes('%(album|)s:%(meta_album)s'));
  assert.ok(!one.includes('%(album,title)s:%(meta_album)s'));
  assert.ok(one.includes(M.SINGLE_ALBUM_RULE));
  assert.ok(!args.includes(M.SINGLE_ALBUM_RULE));
  const [from, ...to] = M.SINGLE_ALBUM_RULE.split(':');
  assert.equal(from, '%(album|)s\t%(track,title)s');
  assert.match(to.join(':'), /^\(\?i\)\^\(\?P<meta_album>\)\(\?P<album>\)/);
  const r = M.parsePrintLine('dQw4w9WgXcQ\tRick Astley - Topic\tNever Gonna Give You Up\tNA\t213\tC:\\Music\\01 - Never.m4a');
  assert.deepStrictEqual(r, { id: 'dQw4w9WgXcQ', artist: 'Rick Astley', title: 'Never Gonna Give You Up', album: null, duration: 213, filepath: 'C:\\Music\\01 - Never.m4a' });
});

test('title clean-up for lyrics lookups', () => {
  assert.strictEqual(M.cleanTitle('Never Gonna Give You Up (Official Music Video) [4K]'), 'Never Gonna Give You Up');
  assert.strictEqual(M.cleanTitle('Song (Live at Wembley) (Lyrics)'), 'Song (Live at Wembley)');
  assert.deepStrictEqual(M.guessArtistTitle('RickAstleyVEVO', 'Rick Astley - Never Gonna Give You Up (Official Video)'),
    { artist: 'Rick Astley', title: 'Never Gonna Give You Up' });
  assert.deepStrictEqual(M.guessArtistTitle('Rick Astley', 'Never Gonna Give You Up'), { artist: 'Rick Astley', title: 'Never Gonna Give You Up' });
});

test('LRCLIB: exact match, then search fallback within 3 s', async () => {
  const calls = [];
  const fake = (responses) => async (url, opts) => {
    calls.push([url, opts.headers['User-Agent']]);
    const r = responses.shift();
    return { ok: r.status === 200, status: r.status, headers: { get: () => null }, json: async () => r.body };
  };
  const meta = { artist: 'Rick Astley', title: 'Never Gonna Give You Up (Official Video)', album: null, duration: 213 };
  let lyr = await M.findLyrics(fake([{ status: 200, body: { syncedLyrics: '[00:01.00] Never', plainLyrics: 'Never' } }]), meta, 'Nabbit/0.1');
  assert.deepStrictEqual(lyr, { synced: '[00:01.00] Never', plain: 'Never' });
  assert.match(calls[0][0], /\/api\/get\?artist_name=Rick\+Astley&track_name=Never\+Gonna\+Give\+You\+Up&duration=213/);
  assert.strictEqual(calls[0][1], 'Nabbit/0.1');
  lyr = await M.findLyrics(fake([{ status: 404, body: {} }, { status: 200, body: [
    { duration: 250, syncedLyrics: 'wrong length' }, { duration: 214, syncedLyrics: '[00:02.00] Right' }] }]), meta, 'UA');
  assert.strictEqual(lyr.synced, '[00:02.00] Right');
});

test('safe names and CRC32', () => {
  assert.strictEqual(M.safeName('AC/DC: Back in Black?'), 'ACDC Back in Black');
  assert.strictEqual(M.crc32(Buffer.from('hello')), 0x3610a686);
});

test('SoundCloud sets: full lookup when flat, track artwork over the uploader avatar', () => {
  const flat = { _type: 'playlist', title: 'Obey Me', entries: [{ id: '1', url: 'https://soundcloud.com/olswel/a' }] };
  assert.equal(M.needsFullListing(flat), true);
  assert.equal(M.needsFullListing({ entries: [{ id: 'lYBUbBu4W08', title: 'A' }] }), false);
  assert.ok(M.FULL_LISTING_ARGS.includes('soundcloud:formats=none'));
  const full = {
    _type: 'playlist', extractor: 'soundcloud:set', title: 'Obey Me', album_artists: ['Olswel'],
    thumbnails: [{ url: 'https://i1.sndcdn.com/avatars-abc-large.jpg' }, { url: 'https://i1.sndcdn.com/avatars-abc-original.jpg' }],
    entries: [
      { id: '111', title: 'Obey Me', uploader: 'Olswel', duration: 150,
        thumbnails: [{ url: 'https://i1.sndcdn.com/artworks-xyz-t500x500.jpg' }, { url: 'https://i1.sndcdn.com/artworks-xyz-original.png' }] },
      { id: '222', title: 'Second', uploader: 'Olswel', duration: 90, thumbnail: 'https://i1.sndcdn.com/avatars-abc-original.jpg' },
    ],
  };
  const a = M.albumInfo(full);
  assert.equal(a.thumbnail, 'https://i1.sndcdn.com/artworks-xyz-original.png');
  assert.deepEqual(a.entries.map((t) => t.title), ['Obey Me', 'Second']);
  assert.equal(a.artist, 'Olswel');
  assert.equal(a.duration, 240);
  // A set with its own artwork keeps it.
  const own = M.albumInfo({ ...full, thumbnails: [{ url: 'https://i1.sndcdn.com/artworks-set-original.jpg' }] });
  assert.equal(own.thumbnail, 'https://i1.sndcdn.com/artworks-set-original.jpg');
});

test('MP3 lyrics go into a real ID3 USLT frame, replacing old ones', () => {
  const m = require('../downloader/music');
  // A bare MPEG frame header after an ID3v2.3 tag holding a TIT2 title and ffmpeg's TXXX:USLT.
  const frame = (id, body) => { const h = Buffer.alloc(10); h.write(id, 0, 'latin1'); h.writeUInt32BE(body.length, 4); return Buffer.concat([h, body]); };
  const frames = Buffer.concat([frame('TIT2', Buffer.from('\u0000Song', 'latin1')), frame('TXXX', Buffer.from('\u0000USLT\u0000old', 'latin1'))]);
  const size = frames.length;
  const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f]);
  const audio = Buffer.from([0xff, 0xfb, 0x90, 0x64, 1, 2, 3]);
  const out = m.id3SetLyrics(Buffer.concat([head, frames, audio]), '[00:01.00]Hi');
  const s = out.toString('latin1');
  assert.ok(s.includes('TIT2'));
  assert.ok(!s.includes('TXXX'));
  assert.strictEqual(s.split('USLT').length - 1, 1);
  assert.ok(out.includes(Buffer.from('[00:01.00]Hi', 'utf16le')));
  assert.deepStrictEqual([...out.subarray(out.length - audio.length)], [...audio]);
  // No tag at all: one is added in front of the audio.
  const bare = m.id3SetLyrics(audio, 'x');
  assert.strictEqual(bare.toString('latin1', 0, 3), 'ID3');
  // ID3v2.4 is left alone (null: skipped).
  assert.strictEqual(m.id3SetLyrics(Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]), 'x'), null);
});

test('albums vs playlists: only a real album names its songs\' album', () => {
  const sc = (url, title, owner, artists) => M.albumInfo({ webpage_url: url, title, uploader: owner, entries: artists.map((a, i) => ({ id: String(i), url: `https://soundcloud.com/x/t${i}`, title: `T${i}`, uploader: a })) });
  assert.strictEqual(sc('https://soundcloud.com/matt/likes', 'matt (Likes)', 'matt', ['XXXTENTACION', 'dolly']).isAlbum, false);
  assert.strictEqual(sc('https://soundcloud.com/matt/sets/mix', 'mix', 'matt', ['XXXTENTACION', 'dolly', 'swerzie']).isAlbum, false);
  assert.strictEqual(sc('https://soundcloud.com/artist/sets/ep', 'EP', 'artist', ['artist', 'artist', 'artist']).isAlbum, true);
  assert.strictEqual(M.albumInfo({ id: 'OLAK5uy_abc', title: 'Album - X', entries: [{ id: 'a', title: 'A' }] }).isAlbum, true);
  assert.strictEqual(M.albumInfo({ id: 'PLabc', webpage_url: 'https://music.youtube.com/playlist?list=PLabc', title: 'My mix', entries: [{ id: 'a', title: 'A' }] }).isAlbum, false);
  // Each track keeps its own picture.
  const p = M.albumInfo({ id: 'PLx', title: 'P', entries: [{ id: 'lYBUbBu4W08', title: 'A' }, { id: 'z', title: 'B', thumbnails: [{ url: 'https://i1.sndcdn.com/artworks-b-t500x500.jpg' }] }] });
  assert.deepStrictEqual(p.entries.map((e) => e.thumbnail), ['https://i.ytimg.com/vi/lYBUbBu4W08/mqdefault.jpg', 'https://i1.sndcdn.com/artworks-b-t500x500.jpg']);
});

test('song details are looked up by the song\'s name only (no feat. / prod. / brackets)', () => {
  assert.strictEqual(M.searchTitle('Massive1 (Feat. 64+ Presets) [olswel.net]'), 'Massive1');
  assert.strictEqual(M.searchTitle('pretty g1rls do percs [prod. by x]'), 'pretty g1rls do percs');
  assert.strictEqual(M.searchTitle('GTA *SPED UP* (PROD. OG ABI)'), 'GTA');
  assert.strictEqual(M.searchTitle('DOOKIE BRICKS - (PROD, MASON)'), 'DOOKIE BRICKS');
  assert.strictEqual(M.searchTitle('Song ft. Drake'), 'Song');
  assert.strictEqual(M.searchTitle('Song (Remix (Extended))'), 'Song');
  assert.strictEqual(M.searchTitle('Hands up, push down'), 'Hands up, push down');
  assert.strictEqual(M.searchTitle('(Intro)'), '(Intro)'); // nothing left: as it was
});

test('lyrics: looser LRCLIB searches when the exact one misses, matching the artist however it\'s written', async () => {
  const calls = [];
  const fake = (responses) => async (url) => {
    calls.push(url);
    const r = responses.shift() || { status: 200, body: [] };
    return { ok: r.status === 200, status: r.status, headers: { get: () => null }, json: async () => r.body };
  };
  // Exact and artist+title search miss; the free-text search finds it under "dolly, swerzie".
  const meta = { artist: 'dolly + swerzie', title: 'iknowyouarebutwhatami (prod. x)', duration: 93 };
  let lyr = await M.findLyrics(fake([{ status: 404, body: {} }, { status: 200, body: [] }, { status: 200, body: [
    { artistName: 'someone else', trackName: 'iknowyouarebutwhatami', duration: 93, plainLyrics: 'wrong artist' },
    { artistName: 'dolly, swerzie', trackName: 'iknowyouarebutwhatami', duration: 94, plainLyrics: 'plain', syncedLyrics: '[00:01.00] synced' }] }]), meta, 'UA');
  assert.deepStrictEqual(lyr, { synced: '[00:01.00] synced', plain: 'plain' });
  assert.match(calls[2], /\/search\?q=dolly\+%2B\+swerzie\+iknowyouarebutwhatami$/);
  // An uploader that isn't the artist, "Artist - Song" in the title: searched by that.
  calls.length = 0;
  lyr = await M.findLyrics(fake([{ status: 404, body: {} }, { status: 200, body: [] }, { status: 200, body: [] }, { status: 200, body: [
    { artistName: 'Real Artist', trackName: 'Song', duration: 120, plainLyrics: 'yes' }] }]),
  { artist: 'reposter49', title: 'Real Artist - Song [prod. y]', duration: 121 }, 'UA');
  assert.strictEqual(lyr.plain, 'yes');
  assert.match(calls[3], /\/search\?q=Real\+Artist\+Song$/);
  // Title only: the artist must match.
  lyr = await M.findLyrics(fake([{ status: 404, body: {} }, { status: 200, body: [] }, { status: 200, body: [] }, { status: 200, body: [
    { artistName: 'Nobody', trackName: 'Help', duration: 100, plainLyrics: 'no' }] }]), { artist: 'Somebody', title: 'Help', duration: 100 }, 'UA');
  assert.strictEqual(lyr, null);
});
