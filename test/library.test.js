const test = require('node:test');
const assert = require('node:assert');
const L = require('../lib/player/library');

const probe = (tags, extra = {}) => ({
  streams: [{ codec_type: 'audio', codec_name: 'flac', sample_rate: '44100', channels: 2, bits_per_raw_sample: '16', ...extra.stream }],
  format: { duration: '200.5', bit_rate: '1055000', tags },
});

test('tags become a track; no tags: "Artist - Title" from the file name', () => {
  const t = L.trackFromProbe('C:\\Music\\a.flac', probe({ TITLE: 'Static Bloom', ARTIST: 'Hollow Arcade', ALBUM: 'Paper Planes', track: '2/10', DATE: '2006-03-01', LYRICS: '[00:01.00]x' }));
  assert.deepStrictEqual([t.title, t.artist, t.album, t.track, t.year, t.rate, t.bits, t.kbps, t.hasLyrics, t.playable], ['Static Bloom', 'Hollow Arcade', 'Paper Planes', 2, 2006, 44100, 16, 1055, true, true]);
  const u = L.trackFromProbe('C:\\Music\\Studio B - Neon Static.mp3', probe({}, { stream: { codec_name: 'mp3' } }));
  assert.deepStrictEqual([u.title, u.artist, u.bits], ['Neon Static', 'Studio B', 0]);
  assert.strictEqual(L.trackFromProbe('x.mp3', { streams: [{ codec_type: 'video' }] }), null);
  assert.ok(L.isAudio('a.FLAC') && !L.isAudio('cover.jpg'));
});

test('albums: grouped by album artist + album, sorted; untagged files group by folder', () => {
  const t = (album, n, extra = {}) => ({ path: `C:\\M\\${album || 'loose'}\\${n}.flac`, title: `T${n}`, artist: 'B', albumArtist: 'B', album, track: n, disc: 1, year: 2008, duration: 60, ext: 'flac', ...extra });
  const g = L.groupAlbums([t('Zed', 2), t('Zed', 1), t('Alpha', 1, { year: 2010 }), t('', 1), t('', 2), { ...t('Other', 1), albumArtist: 'A' }]);
  assert.deepStrictEqual(g.map((a) => a.album), ['Other', 'loose', 'Zed', 'Alpha']);
  assert.deepStrictEqual(g.find((a) => a.album === 'Zed').tracks.map((x) => x.track), [1, 2]);
  assert.strictEqual(g.find((a) => a.album === 'Zed').duration, 120);
});

test('synced lyrics parse; plain ones do not', () => {
  assert.deepStrictEqual(L.parseLrc('[00:01.00]Hi\n[01:02.5]There'), [{ t: 1, text: 'Hi' }, { t: 62.5, text: 'There' }]);
  assert.strictEqual(L.parseLrc('Just words\nmore words'), null);
});

test('word-timed lyrics (enhanced LRC) keep each word\'s time', () => {
  const r = L.parseLrc('[00:12.00] <00:12.00>Hello <00:12.48>big world <00:13.10>\n[00:14.00]<00:14.00>beau<00:14.30>ti<00:14.50>ful<00:15.00>');
  assert.strictEqual(r[0].text, 'Hello big world');
  assert.deepStrictEqual(r[0].words, [{ t: 12, text: 'Hello ' }, { t: 12.48, text: 'big world ' }]);
  assert.strictEqual(r[0].end, 13.1);
  assert.strictEqual(r[1].text, 'beautiful');
  assert.deepStrictEqual(r[1].words.map((w) => w.t), [14, 14.3, 14.5]);
});

test('Sort: Folder follows the folder tree, files by name', () => {
  const t = (p) => ({ path: p, title: p, ext: 'flac', duration: 60, artist: 'A', albumArtist: 'A' });
  const g = L.groupFolders([t('C:\\M\\B\\x 2.flac'), t('C:\\M\\B\\x 10.flac'), t('C:\\M\\A\\y.flac'), t('C:\\M\\a.flac')], ['C:\\M']);
  assert.deepStrictEqual(g.map((x) => x.path), ['M', 'M › A', 'M › B']);
  assert.deepStrictEqual(g.map((x) => x.album), ['M', 'A', 'B']);
  const h = L.groupFolders([{ ...t('C:\\M\\10 Years\\TAE\\1.flac'), album: 'The Autumn Effect', year: 2005 }], ['C:\\M']);
  assert.deepStrictEqual([h[0].album, h[0].year, h[0].path], ['The Autumn Effect', 2005, 'M › 10 Years › TAE']);
  assert.deepStrictEqual(g[2].tracks.map((x) => x.path.split('\\').pop()), ['x 2.flac', 'x 10.flac']);
});

test('several artists split on ";"', () => {
  assert.deepStrictEqual(L.splitArtists('Trippie Redd;Quavo; Ski Mask The Slump God;XXXTENTACION'), ['Trippie Redd', 'Quavo', 'Ski Mask The Slump God', 'XXXTENTACION']);
  assert.deepStrictEqual(L.splitArtists('AC/DC'), ['AC/DC']);
  assert.deepStrictEqual(L.splitArtists(''), []);
});

test('music video pick: official video wins; lyric / Topic uploads lose; length decides "synced"', () => {
  const e = [
    { id: 'a', title: 'Hollow Arcade - Static Bloom (Lyrics)', duration: 190, channel: 'Lyrics Hub' },
    { id: 'b', title: 'Hollow Arcade - Static Bloom (Official Music Video)', duration: 215, channel: 'HollowArcadeVEVO' },
    { id: 'c', title: 'Static Bloom', duration: 188, channel: 'Hollow Arcade - Topic' },
    { id: 'd', title: 'Another Song', duration: 188 },
  ];
  const s = { title: 'Static Bloom', artist: 'Hollow Arcade', duration: 188 };
  const r = L.pickMusicVideo(e, s);
  assert.deepStrictEqual([r.pick.id, r.synced], ['b', false]);
  assert.strictEqual(L.pickMusicVideo([{ ...e[1], duration: 192 }], s).synced, true);
  assert.strictEqual(L.pickMusicVideo(e, s, ['b']), null); // only lyric / Topic / other songs left
});

test('music video pick: (Official Music Video), then (Music Video), then (Video), whatever the channel or length', () => {
  const s = { title: 'Static Bloom', artist: 'Hollow Arcade', duration: 188 };
  const e = [
    { id: 'plain', title: 'Hollow Arcade - Static Bloom', duration: 188, channel: 'HollowArcadeVEVO' },
    { id: 'vid', title: 'Static Bloom (Video)', duration: 260, channel: 'someone' },
    { id: 'mv', title: 'Static Bloom (Music Video)', duration: 260, channel: 'someone' },
    { id: 'omv', title: 'Static Bloom (Official Music Video)', duration: 280, channel: 'someone' },
    { id: 'lyr', title: 'Hollow Arcade - Static Bloom (Official Lyric Video)', duration: 188, channel: 'HollowArcadeVEVO' },
  ];
  assert.strictEqual(L.pickMusicVideo(e, s).pick.id, 'omv');
  assert.strictEqual(L.pickMusicVideo(e, s, ['omv']).pick.id, 'mv');
  assert.strictEqual(L.pickMusicVideo(e, s, ['omv', 'mv']).pick.id, 'vid');
  assert.strictEqual(L.pickMusicVideo(e, s, ['omv', 'mv', 'vid']).pick.id, 'plain'); // a lyric video isn't a music video
});

test('album artist: shared artist, else the artist folder, else most songs\' first artist', () => {
  const t = (p, artist, extra = {}) => ({ path: p, title: p, ext: 'flac', duration: 60, album: 'Deluxe', artist, albumArtist: artist, disc: 1, ...extra });
  // "feat." songs, no album-artist tag: the folder above the album names the artist; all one album
  const a = L.groupAlbums([t('C:\\M\\10 Years\\Deluxe\\1.flac', '10 Years'), t('C:\\M\\10 Years\\Deluxe\\2.flac', '10 Years feat. Someone')], ['C:\\M']);
  assert.deepStrictEqual([a.length, a[0].artist], [1, '10 Years']);
  // disc folders are part of the album; the artist folder is the one above
  const b = L.groupFolders([t('C:\\M\\Zedd\\Clarity\\CD1\\1.flac', 'Zedd, Foxes'), t('C:\\M\\Zedd\\Clarity\\CD1\\2.flac', 'Zedd')], ['C:\\M']);
  assert.strictEqual(b[0].artist, 'Zedd');
  // album right in the library folder: the artist most songs start with
  const c = L.groupAlbums([t('C:\\M\\Deluxe\\1.flac', 'Zedd, Foxes'), t('C:\\M\\Deluxe\\2.flac', 'Zedd'), t('C:\\M\\Deluxe\\3.flac', 'Other')], ['C:\\M']);
  assert.strictEqual(c[0].artist, 'Zedd');
  // a real compilation stays "Various artists"
  const d = L.groupAlbums([t('C:\\M\\Compilations\\Hits\\1.flac', 'A'), t('C:\\M\\Compilations\\Hits\\2.flac', 'B'), t('C:\\M\\Compilations\\Hits\\3.flac', 'C')], ['C:\\M']);
  assert.strictEqual(d[0].artist, 'Various artists');
  // tagged "Various Artists" but filed under an artist's folder: the folder wins
  const e = L.groupAlbums([t('C:\\M\\Daft Punk\\Alive\\1.flac', 'Daft Punk', { albumArtist: 'Various Artists' })], ['C:\\M']);
  assert.strictEqual(e[0].artist, 'Daft Punk');
});

test('music video pick: the title in another writing', () => {
  const s = { title: 'うっせぇわ', artist: 'Ado', duration: 205 };
  const e = [
    { id: 'en', title: 'Ado - Usseewa (Official Music Video)', duration: 206, channel: 'Ado' },
    { id: 'other', title: 'Ado - Odo (Official Music Video)', duration: 180, channel: 'Ado' },
  ];
  // same artist, official, same length: the one in English letters counts
  assert.strictEqual(L.pickMusicVideo(e, s).pick.id, 'en');
  // but not another length (another of their songs), and not someone else's
  assert.strictEqual(L.pickMusicVideo([{ ...e[0], duration: 240 }], s), null);
  assert.strictEqual(L.pickMusicVideo([{ ...e[0], channel: 'fan', title: 'Usseewa (Official Music Video)' }], s), null);
  // two titles in the same writing never match loosely
  assert.strictEqual(L.pickMusicVideo([{ id: 'x', title: 'Ado - Odo (Official Music Video)', duration: 205, channel: 'Ado' }], { title: 'Show', artist: 'Ado', duration: 205 }), null);
  // YouTube Music's name for the song counts like the song's own
  assert.strictEqual(L.pickMusicVideo([{ id: 'jp', title: 'うっせぇわ / Ado (MV)', duration: 300, channel: 'someone' }], { title: 'Usseewa', artist: 'Ado', duration: 205, titles: ['うっせぇわ'] }).pick.id, 'jp');
});

test('explicit songs: iTunes advisory tag, or (Explicit) in the title', () => {
  const probe = (tags) => ({ streams: [{ codec_type: 'audio', codec_name: 'aac' }], format: { duration: '100', tags } });
  assert.strictEqual(L.trackFromProbe('a.m4a', probe({ title: 'A', ITUNESADVISORY: '1' })).explicit, true);
  assert.strictEqual(L.trackFromProbe('a.m4a', probe({ title: 'A', ITUNESADVISORY: '2' })).explicit, false);
  assert.strictEqual(L.trackFromProbe('a.mp3', probe({ title: 'Song (Explicit)' })).explicit, true);
  assert.strictEqual(L.trackFromProbe('a.mp3', probe({ title: 'Song' })).explicit, false);
});

test('no tags: names from the file, without its track number', () => {
  const L = require('../lib/player/library.js');
  const f = (n, tags = {}) => { const t = L.trackFromProbe(`C:\\Music\\${n}.mp3`, { streams: [{ codec_type: 'audio' }], format: { tags } }); return [t.track, t.artist, t.title]; };
  assert.deepStrictEqual(f('04 Some Band - A Loose One'), [4, 'Some Band', 'A Loose One']);
  assert.deepStrictEqual(f('12 - Song'), [12, '', 'Song']);
  assert.deepStrictEqual(f('3. Song'), [3, '', 'Song']);
  assert.deepStrictEqual(f('01-Song'), [1, '', 'Song']);
  assert.deepStrictEqual(f('50 Cent - In Da Club'), [0, '50 Cent', 'In Da Club']);
  assert.deepStrictEqual(f('10 Years - Wasteland'), [0, '10 Years', 'Wasteland']);
  assert.deepStrictEqual(f('311 - Down'), [0, '311', 'Down']);
  assert.deepStrictEqual(f('04 Some Band - X', { title: 'Real', artist: 'Name', track: '7/9' }), [7, 'Name', 'Real']);
});
