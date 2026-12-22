const test = require('node:test');
const assert = require('node:assert');
const cf = require('../lib/player/cover-find');

test('query: first artist and the album, editions dropped', () => {
  assert.strictEqual(cf.query({ artist: 'Glass Harbor; Studio B', album: 'Tidewater (Deluxe Edition)' }), 'Glass Harbor Tidewater');
  assert.strictEqual(cf.query({ artist: 'X', title: 'Song' }), 'X Song');
});
test('sources become covers at their biggest', () => {
  const it = cf.fromItunes({ results: [{ collectionName: 'Tidewater', artistName: 'Glass Harbor', artworkUrl100: 'https://is1.mzstatic.com/a/100x100bb.jpg', releaseDate: '2019-05-01T00:00:00Z' }] });
  assert.deepStrictEqual([it[0].full, it[0].thumb, it[0].year], ['https://is1.mzstatic.com/a/3000x3000bb.jpg', 'https://is1.mzstatic.com/a/300x300bb.jpg', '2019']);
  const dz = cf.fromDeezer({ data: [{ title: 'T', artist: { name: 'A' }, cover_xl: 'xl', cover_medium: 'md' }] });
  assert.deepStrictEqual([dz[0].full, dz[0].thumb, dz[0].artist], ['xl', 'md', 'A']);
  const mb = cf.fromMusicBrainz({ 'release-groups': [{ id: 'abc', score: 100, title: 'T', 'artist-credit': [{ name: 'A' }] }, { id: 'low', score: 20 }] });
  assert.strictEqual(mb.length, 1);
  assert.match(mb[0].full, /release-group\/abc\/front$/);
  const yt = cf.fromYtm([{ title: 'T', artist: 'A', thumbnail: 'https://lh3.googleusercontent.com/x=w120-h120-l90-rj' }]);
  assert.strictEqual(yt[0].full, 'https://lh3.googleusercontent.com/x=w1200-h1200-l90-rj');
});
test('rank: matches first, no repeats', () => {
  const r = cf.rank([{ title: 'Other', artist: 'Z', full: '1' }, { title: 'Tidewater', artist: 'Glass Harbor', full: '2' }, { title: 'Tidewater', artist: 'Glass Harbor', full: '2' }], { album: 'Tidewater', artist: 'Glass Harbor' });
  assert.deepStrictEqual(r.map((x) => x.full), ['2', '1']);
});
test('embed args: keeps the rest, drops the old front cover, not for Ogg', () => {
  const a = cf.embedArgs('in.mp3', 'c.jpg', 'out.mp3', { keptPictures: 1, drop: [2] });
  assert.deepStrictEqual(a.slice(0, 10), ['-v', 'error', '-y', '-i', 'in.mp3', '-i', 'c.jpg', '-map', '0', '-map']);
  assert.ok(a.includes('-0:2'));
  assert.ok(a.includes('-metadata:s:v:1'));
  assert.ok(a.includes('-id3v2_version'));
  assert.strictEqual(cf.embedArgs('in.ogg', 'c.jpg', 'out.ogg'), null);
});

test('Google Images: thumbnail and picture pairs, big ones only', () => {
  const html = 'x["https://encrypted-tbn0.gstatic.com/images?q\\u003dtbn:A",225,225],["https://example.com/a.jpg?x\\u003d1",1200,1000],0,'
    + '["https://encrypted-tbn0.gstatic.com/images?q\\u003dtbn:B",100,100],["https://ex.org/s.jpg",200,200],'
    + '["https://encrypted-tbn1.gstatic.com/images?q\\u003dtbn:C",225,225],["https://example.com/a.jpg?x\\u003d1",1200,1000]';
  const g = cf.fromGoogle(html);
  assert.equal(g.length, 1);
  assert.equal(g[0].full, 'https://example.com/a.jpg?x=1');
  assert.equal(g[0].thumb, 'https://encrypted-tbn0.gstatic.com/images?q=tbn:A');
  assert.equal(g[0].title, 'example.com');
  assert.deepEqual(cf.fromGoogle(''), []);
});

test('SoundCloud: the original upload, the 500 px one as a fallback, no profile pictures', () => {
  const s = cf.fromSoundcloud([{ thumbnail: 'https://i1.sndcdn.com/artworks-abc-t500x500.jpg', title: 'T', artist: 'A', year: 2020 }, { thumbnail: 'https://i1.sndcdn.com/avatars-x-t500x500.jpg' }]);
  assert.equal(s.length, 1);
  assert.equal(s[0].full, 'https://i1.sndcdn.com/artworks-abc-original.jpg');
  assert.equal(s[0].alt, 'https://i1.sndcdn.com/artworks-abc-t500x500.jpg');
  assert.equal(s[0].year, '2020');
});

test('MusicBrainz free-text search leaves out its query syntax', () => {
  assert.ok(!/%22|%3A|\(/.test(cf.mbTextUrl('rick "astley" (deluxe): x').split('query=')[1].split('&')[0]));
});
