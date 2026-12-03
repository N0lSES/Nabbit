const test = require('node:test');
const assert = require('node:assert');
const mb = require('../downloader/musicbrainz');

const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222', C = '33333333-3333-3333-3333-333333333333';
const ac = (n) => [{ name: n, joinphrase: '', artist: { name: n } }];

test('search url quotes title and first artist', () => {
  const u = decodeURIComponent(mb.searchUrl('Kanye West; Daft Punk', 'Say "Hi"'));
  assert.match(u, /recording:"Say \\"Hi\\"" AND artist:"Kanye West"/);
  assert.match(u, /fmt=json/);
});
test('lookup url needs an id', () => {
  assert.throws(() => mb.lookupUrl('../x'));
  assert.match(mb.lookupUrl(A), /recording-rels\+release-rels\+artist-credits/);
});
test('ids url', () => {
  assert.match(decodeURIComponent(mb.idsUrl('recording', [A, 'bad', B])), new RegExp(`rid:${A} OR rid:${B}&`));
  assert.match(decodeURIComponent(mb.idsUrl('release', [A])), /\/release\?query=reid:/);
});
test('picks matching recordings nearest in length', () => {
  const json = { recordings: [
    { id: A, score: 100, title: 'Stronger', length: 400000, 'artist-credit': ac('Kanye West') },
    { id: B, score: 98, title: 'Stronger', length: 312000, 'artist-credit': ac('Kanye West') },
    { id: C, score: 95, title: 'Stronger', length: 311000, 'artist-credit': ac('Britney Spears') },
    { id: C, score: 60, title: 'Stronger', length: 311000, 'artist-credit': ac('Kanye West') },
  ] };
  const r = mb.pickRecordings(json, { artist: 'Kanye West', title: 'Stronger (Remastered)', duration: 311 });
  assert.deepStrictEqual(r.map((x) => x.id), [B]);
});
test('sample relationships by direction', () => {
  const json = { relations: [
    { type: 'samples material', direction: 'forward', 'target-type': 'recording', attributes: ['vocals'], recording: { id: A, title: 'Harder, Better, Faster, Stronger', length: 224000, 'artist-credit': ac('Daft Punk') } },
    { type: 'samples material', direction: 'backward', 'target-type': 'recording', attributes: [], recording: { id: B, title: 'Later Song' } },
    { type: 'samples material', direction: 'forward', 'target-type': 'release', attributes: [], release: { id: C, title: 'An LP', date: '1979-05-01' } },
    { type: 'remix', direction: 'forward', 'target-type': 'recording', recording: { id: C, title: 'x' } },
  ] };
  const r = mb.sampleRels(json);
  assert.strictEqual(r.samples.length, 2);
  assert.deepStrictEqual([r.samples[0].artist, r.samples[0].length, r.samples[0].parts], ['Daft Punk', 224, ['vocals']]);
  assert.deepStrictEqual([r.samples[1].kind, r.samples[1].year], ['release', '1979']);
  assert.deepStrictEqual(r.sampledBy.map((x) => x.id), [B]);
});
test('merge drops repeats and fills', () => {
  const p1 = { samples: [{ kind: 'recording', id: A, title: 'X', artist: '', parts: ['drums'] }], sampledBy: [] };
  const p2 = { samples: [{ kind: 'recording', id: B, title: 'X', artist: '', parts: ['vocals'] }, { kind: 'recording', id: A, title: 'X', artist: 'Y', parts: [] }], sampledBy: [] };
  const m = mb.mergeRels([p1, p2]);
  assert.strictEqual(m.samples.length, 1);
  assert.deepStrictEqual(m.samples[0].parts, ['drums', 'vocals']);
  assert.strictEqual(m.samples[0].artist, 'Y');
  const items = [{ id: B, artist: '', year: '' }];
  mb.fillFrom(items, { recordings: [{ id: B, 'artist-credit': ac('Z'), 'first-release-date': '2001-01-01' }] });
  assert.deepStrictEqual([items[0].artist, items[0].year], ['Z', '2001']);
});
test('id from tags', () => {
  assert.strictEqual(mb.idFromTags({ MUSICBRAINZ_TRACKID: A.toUpperCase() }), A);
  assert.strictEqual(mb.idFromTags({ 'MusicBrainz Track Id': A }), A);
  assert.strictEqual(mb.idFromTags({ musicbrainz_trackid: 'nope' }), null);
});
