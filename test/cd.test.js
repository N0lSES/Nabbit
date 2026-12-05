const test = require('node:test');
const assert = require('node:assert');
const cd = require('../converter/cd');

// MusicBrainz's own example: https://musicbrainz.org/doc/Disc_ID_Calculation
const offs = [150, 15363, 32314, 46592, 63414, 80489];
const toc = { first: 1, last: 6, leadout: 95462 - 150, tracks: offs.map((o, i) => ({ n: i + 1, lba: o - 150, audio: true })) };

test('disc ID and TOC match MusicBrainz', () => {
  assert.strictEqual(cd.discId(toc), '49HHV7Eb8UKF3aQiNmu1GR8vKTY-');
  assert.strictEqual(cd.tocParam(toc), '1+6+95462+150+15363+32314+46592+63414+80489');
});

test('an Enhanced CD leaves its data track out of the ID', () => {
  const enh = { ...toc, last: 7, leadout: 120000, tracks: [...toc.tracks, { n: 7, lba: 95462 - 150 + 11400, audio: false }] };
  assert.strictEqual(cd.discId(enh), cd.discId(toc));
  assert.strictEqual(cd.tocParam(enh), cd.tocParam(toc));
});

test('track number and drive from a .cda path', () => {
  assert.deepStrictEqual(cd.cdaTrack('D:\\Track03.cda'), { drive: 'D', track: 3 });
  assert.deepStrictEqual(cd.cdaTrack('e:/Piste12.cda'), { drive: 'E', track: 12 });
  assert.strictEqual(cd.cdaTrack('C:\\music\\a.mp3'), null);
});

test('picks the medium with this disc, names and tags the track', () => {
  const json = { releases: [
    { id: 'r1', title: 'Other', media: [{ position: 1, 'track-count': 9, discs: [], tracks: [] }] },
    { id: 'r2', title: 'Album: Live?', date: '1999-03-01', 'artist-credit': [{ name: 'A', joinphrase: ' & ' }, { name: 'B' }],
      media: [{ position: 1, 'track-count': 2, discs: [{ id: 'x' }], tracks: [] },
        { position: 2, 'track-count': 6, discs: [{ id: 'ID' }], tracks: [{ position: 3, title: 'Song / Three', 'artist-credit': [{ name: 'C' }] }] }] },
  ] };
  const rel = cd.pickRelease(json, 'ID', 6);
  assert.strictEqual(rel.releaseId, 'r2');
  assert.strictEqual(rel.disc, 2);
  assert.strictEqual(rel.albumArtist, 'A & B');
  const t = cd.trackInfo(rel, 3);
  assert.strictEqual(t.name, '03 Song Three');
  assert.strictEqual(t.tags.artist, 'C');
  assert.strictEqual(t.tags.disc, '2/2');
  assert.strictEqual(cd.trackInfo(rel, 4), null);
  assert.strictEqual(cd.pickRelease({ releases: [] }, 'ID', 6), null);
});
