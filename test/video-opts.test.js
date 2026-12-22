const test = require('node:test');
const assert = require('node:assert');
const vo = require('../lib/video/video-opts');

test('defaults: chapters only', () => {
  assert.deepStrictEqual(vo.args({}), ['--embed-chapters']);
  assert.deepStrictEqual(vo.args({ chapters: false }), []);
});

test('SponsorBlock: remove or mark, default / all / chosen categories', () => {
  assert.deepStrictEqual(vo.args({ chapters: false, sb: true }), ['--sponsorblock-remove', 'default']);
  assert.deepStrictEqual(vo.args({ chapters: false, sb: true, sbSet: 'all' }), ['--sponsorblock-remove', 'all']);
  // Highlights and chapter titles can't be cut: left out when removing.
  assert.deepStrictEqual(vo.args({ chapters: false, sb: true, sbSet: 'custom', sbCats: ['sponsor', 'chapter', 'poi_highlight', 'bogus'] }), ['--sponsorblock-remove', 'sponsor']);
  // Marking makes chapters, so chapters go in even when turned off.
  assert.deepStrictEqual(vo.args({ chapters: false, sb: true, sbMode: 'mark', sbSet: 'custom', sbCats: ['intro', 'chapter'] }), ['--sponsorblock-mark', 'intro,chapter', '--embed-chapters']);
  assert.deepStrictEqual(vo.args({ chapters: false, sb: true, sbSet: 'custom', sbCats: [] }), []);
});

test('pauses: batches only by default, clamped', () => {
  const on = { chapters: false, delay: true };
  assert.deepStrictEqual(vo.args(on), []);
  assert.deepStrictEqual(vo.args(on, { batch: true }), ['--sleep-interval', '10', '--max-sleep-interval', '20', '--sleep-requests', '1']);
  assert.deepStrictEqual(vo.args({ ...on, delayBatchOnly: false, delayMin: 30, delayMax: 5, delayReq: 0 }), ['--sleep-interval', '30', '--max-sleep-interval', '30']);
  assert.strictEqual(vo.normalize({ delayMin: 99999 }).delayMin, 3600);
});

test('a video in a playlist', () => {
  assert.ok(vo.videoInPlaylist('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123abc'));
  assert.ok(vo.videoInPlaylist('https://youtu.be/dQw4w9WgXcQ?list=PL123abc'));
  assert.ok(!vo.videoInPlaylist('https://www.youtube.com/watch?v=dQw4w9WgXcQ'));
  assert.ok(!vo.videoInPlaylist('https://www.youtube.com/playlist?list=PL123abc'));
  assert.strictEqual(vo.normalize({ clipboard: 'x' }).clipboard, 'suggest');
});
