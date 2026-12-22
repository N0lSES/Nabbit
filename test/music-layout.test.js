const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const ml = require('../lib/player/music-layout');

const R = path.join('C:', 'Users', 'me', 'Music', 'Nabbit', 'Music');

test('an album song: Artist\\Album (Year)', () => {
  assert.strictEqual(ml.dirFor(R, { artist: '3 Doors Down', album: 'The Better Life', date: '2000-02-08', title: 'Kryptonite' }, '01 - Kryptonite.flac'),
    path.join(R, '3 Doors Down', 'The Better Life (2000)'));
  // The album artist wins over the song's artists; a year already in the name isn't added twice.
  assert.strictEqual(ml.dirFor(R, { album_artist: 'Various Artists', artist: 'X', album: 'Hits 2001', date: '2001' }, 'a.mp3'), path.join(R, 'Various Artists', 'Hits 2001'));
  assert.strictEqual(ml.dirFor(R, { albumartist: 'Nirvana - Topic', album: 'Nevermind' }, 'a.flac'), path.join(R, 'Nirvana', 'Nevermind'));
});

test('a single, or no album: straight in the artist folder, the first artist only', () => {
  assert.strictEqual(ml.dirFor(R, { artist: 'Playboi Carti, Lil Uzi Vert', album: 'wokeuplikethis*', title: 'wokeuplikethis*' }, 'x.flac'), path.join(R, 'Playboi Carti'));
  assert.strictEqual(ml.dirFor(R, { artist: 'Cobra Starship feat. Leighton Meester', title: 'Good Girls Go Bad' }, 'x.flac'), path.join(R, 'Cobra Starship'));
  assert.strictEqual(ml.dirFor(R, { artist: 'Simon & Garfunkel' }, 'x.mp3'), path.join(R, 'Simon & Garfunkel'));
  assert.strictEqual(ml.dirFor(R, { title: 'No artist' }, 'x.mp3'), null);
});

test('folder names Windows accepts', () => {
  assert.strictEqual(ml.folderName('AC/DC: Live?'), 'AC DC Live');
  assert.strictEqual(ml.folderName('Name...  '), 'Name');
  assert.strictEqual(ml.folderName('CON'), 'CON_');
});

test('only songs in the folder, not its Playlists', () => {
  assert.ok(ml.inside(R, path.join(R, 'x.flac')));
  assert.ok(!ml.inside(R, path.join(R, 'Playlists', 'x.flac')));
  assert.ok(!ml.inside(R, path.join('D:', 'x.flac')));
  assert.ok(ml.isAudio('a.FLAC') && !ml.isAudio('cover.jpg'));
});

test('a playlist list with paths relative to Playlists', () => {
  const list = path.join(R, 'Playlists', 'Mix.m3u8');
  const out = ml.m3u8(list, [{ path: path.join(R, 'A', 'B (2000)', '01 - S.flac'), artist: 'A', title: 'S', duration: 201.4 }]);
  assert.strictEqual(out, `#EXTM3U\r\n#EXTINF:201,A - S\r\n${path.join('..', 'A', 'B (2000)', '01 - S.flac')}\r\n`);
});

test('the album artist, in any spelling, whole', () => {
  const at = (tags) => ml.dirFor(R, { album: 'Igor', title: 'x', ...tags }, 'x.flac');
  assert.strictEqual(at({ albumartist: 'Tyler, The Creator', artist: 'Tyler, The Creator, Playboi Carti' }), path.join(R, 'Tyler, The Creator', 'Igor'));
  assert.strictEqual(at({ 'album artist': 'Earth, Wind & Fire' }), path.join(R, 'Earth, Wind & Fire', 'Igor'));
  assert.strictEqual(at({ 'wm/albumartist': 'A', artist: 'B' }), path.join(R, 'A', 'Igor'));
  assert.strictEqual(at({ album_artist: 'X; Y', artist: 'Z' }), path.join(R, 'X', 'Igor'));
  // No album artist: the song's first artist, a name with a comma kept whole.
  assert.strictEqual(at({ artist: 'Tyler, The Creator' }), path.join(R, 'Tyler, The Creator', 'Igor'));
  assert.strictEqual(at({ artist: 'Drake, Future' }), path.join(R, 'Drake', 'Igor'));
});

test("an album's songs share the album artist one of them has", () => {
  const d = path.join(R, 'Old');
  const items = [
    { file: path.join(d, '01.flac'), tags: { album: 'Mixtape', album_artist: 'DJ Host', artist: 'Rapper A' } },
    { file: path.join(d, '02.flac'), tags: { album: 'Mixtape', artist: 'Rapper B feat. C' } },
    { file: path.join(d, '03.flac'), tags: { album: 'Other', artist: 'Rapper D' } },
  ];
  const shared = ml.sharedAlbumArtists(items);
  assert.strictEqual(shared.get(items[1].file), 'DJ Host');
  assert.strictEqual(shared.has(items[2].file), false);
  assert.strictEqual(ml.dirFor(R, items[1].tags, '02.flac', shared.get(items[1].file)), path.join(R, 'DJ Host', 'Mixtape'));
});

test('"Release" (an auto-made channel) is no album artist', () => {
  assert.strictEqual(ml.dirFor(R, { album_artist: 'Release', artist: 'David Bell', album: 'Wah Wah', date: '2010', title: 'x' }, 'x.mp3'), path.join(R, 'David Bell', 'Wah Wah (2010)'));
  assert.strictEqual(ml.dirFor(R, { album_artist: 'Release - Topic', artist: 'David Bell' }, 'x.mp3'), path.join(R, 'David Bell'));
});

test("a compilation's album artist is Various Artists; one artist's album keeps theirs", () => {
  const music = require('../downloader/music');
  const e = (id, artist) => ({ id: id.padEnd(11, 'x'), title: id, channel: `${artist} - Topic` });
  assert.strictEqual(music.albumInfo({ title: 'Wah', uploader: 'Release', entries: [e('a', 'David Bell'), e('b', 'Hans Ehrlinger')] }).artist, 'Various Artists');
  assert.strictEqual(music.albumInfo({ title: 'Hybrid', uploader: 'Release', entries: [e('a', 'Linkin Park'), { id: 'bxxxxxxxxxx', title: 'b', artist: 'Linkin Park, Jay-Z' }] }).artist, 'Linkin Park');
  assert.strictEqual(music.albumInfo({ title: 'X', uploader: 'Nirvana - Topic', entries: [e('a', 'Nirvana')] }).artist, 'Nirvana');
});
