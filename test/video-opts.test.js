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

test('ticked for one download: only yes or no, only the three', () => {
  const o = vo.override({ sb: false, chapters: true, subs: false }, { sb: true, chapters: false, subs: 'yes', delay: true });
  assert.deepEqual([o.sb, o.chapters, o.subs, o.delay], [true, false, false, false]);
  assert.equal(vo.override({ subs: true }, null).subs, true);
});
test('only a part: its times, and a name of its own', () => {
  const s = vo.section({ from: 65, to: 90 });
  assert.deepEqual([s.length, s.name, s.args[1]], [25, ' (1.05 to 1.30)', '*65-90']);
  assert.equal(vo.section({ from: 3700, to: null }).args[1], '*3700-inf');
  for (const bad of [null, {}, { from: 0, to: null }, { from: 9, to: 3 }, { from: '1;x', to: 5 }, { from: -1, to: 4 }]) assert.equal(vo.section(bad), null);
});
