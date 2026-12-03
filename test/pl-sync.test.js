const test = require('node:test');
const assert = require('node:assert');
const plc = require('../downloader/playlist-convert');

test('sync plan: new songs to add, gone ones to take off, misses wait a week', () => {
  const now = 10 * 864e5;
  const link = { items: { a: 'A1', b: 'B1', gone: 'G1' }, miss: { m: now - 864e5, old: now - 8 * 864e5 } };
  const tracks = [{ key: 'a' }, { key: 'b' }, { key: 'new' }, { key: 'm' }, { key: 'old' }, { key: 'new' }];
  const r = plc.syncPlan(tracks, link, now);
  assert.deepStrictEqual(r.add.map((t) => t.key), ['new', 'old']);
  assert.deepStrictEqual(r.remove, [{ key: 'gone', id: 'G1' }]);
  assert.strictEqual(r.keep, 2);
});
test('setVideoIds from a playlist page', () => {
  const page = { contents: [{ x: { playlistItemData: { videoId: 'v1', playlistSetVideoId: 's1' } } }, { y: [{ playlistItemData: { videoId: 'v1', playlistSetVideoId: 's2' } }, { playlistItemData: { videoId: 'v2', playlistSetVideoId: 's3' } }] }] };
  const m = plc.ytmSetIds([page]);
  assert.deepStrictEqual(m.get('v1'), ['s1', 's2']);
  assert.deepStrictEqual(m.get('v2'), ['s3']);
});
test('remove request', () => {
  const base = { url: 'x', init: { method: 'POST', body: JSON.stringify({ context: {}, browseId: 'x' }) } };
  const r = plc.ytmRemoveRequest(base, 'VLPL123', [{ videoId: 'v1', setVideoId: 's1' }]);
  const body = JSON.parse(r.init.body);
  assert.strictEqual(body.playlistId, 'PL123');
  assert.deepStrictEqual(body.actions, [{ action: 'ACTION_REMOVE_VIDEO', removedVideoId: 'v1', setVideoId: 's1' }]);
  assert.ok(!('browseId' in body));
});
