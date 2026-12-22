// youtube-home.js's pure parts (following, the feed, what to let go) and video-player.js's movieOf.
const test = require('node:test');
const assert = require('node:assert');
const Y = require('../lib/video/youtube-home.js');
const { movieOf } = require('../lib/video/video-player.js');

test('what a link to follow is', () => {
  assert.deepStrictEqual(Y.followKind('https://www.youtube.com/channel/UC1234567890123456789012'), { kind: 'channel', id: 'UC1234567890123456789012' });
  assert.deepStrictEqual(Y.followKind('https://www.youtube.com/playlist?list=PLabcdefghijklmnop'), { kind: 'playlist', id: 'PLabcdefghijklmnop' });
  // (a video in a playlist: its channel, looked up; a handle too)
  assert.deepStrictEqual(Y.followKind('https://www.youtube.com/watch?v=abcdefghijk&list=PLabcdefghijklmnop'), { kind: 'lookup' });
  assert.deepStrictEqual(Y.followKind('https://www.youtube.com/@SomeOne'), { kind: 'lookup' });
  assert.strictEqual(Y.followKind('https://vimeo.com/123'), null);
  assert.strictEqual(Y.videoIdOf('https://youtu.be/abcdefghijk?t=3'), 'abcdefghijk');
  assert.strictEqual(Y.videoIdOf('https://www.youtube.com/shorts/abcdefghijk'), 'abcdefghijk');
});

test('a channel feed read, newest first, shorts told apart', () => {
  const xml = `<?xml version="1.0"?><feed><title>Some &amp; Channel</title><author><name>Some &amp; Channel</name></author>
<entry><yt:videoId>aaaaaaaaaaa</yt:videoId><title>First &quot;one&quot;</title><link rel="alternate" href="https://www.youtube.com/watch?v=aaaaaaaaaaa"/><published>2026-01-01T10:00:00+00:00</published></entry>
<entry><yt:videoId>bbbbbbbbbbb</yt:videoId><title>A short</title><link rel="alternate" href="https://www.youtube.com/shorts/bbbbbbbbbbb"/><published>2026-01-03T10:00:00+00:00</published></entry>
<entry><yt:videoId>ccccccccccc</yt:videoId><title>Second</title><link rel="alternate" href="https://www.youtube.com/watch?v=ccccccccccc"/><published>2026-01-02T10:00:00+00:00</published></entry></feed>`;
  const f = Y.parseFeed(xml);
  assert.strictEqual(f.author, 'Some & Channel');
  assert.deepStrictEqual(f.entries.map((e) => [e.id, e.short]), [['bbbbbbbbbbb', true], ['ccccccccccc', false], ['aaaaaaaaaaa', false]]);
  assert.strictEqual(f.entries[2].title, 'First "one"');
});

test('which videos of a follow go: past the newest N, or watched a while ago', () => {
  const now = Date.parse('2026-02-01');
  const files = [{ file: 'a', uploaded: '20260101' }, { file: 'b', uploaded: '20260110' }, { file: 'c', uploaded: '20260120' }];
  assert.deepStrictEqual(Y.toLetGo(files, { keep: 2 }, {}, now), ['a']);
  assert.deepStrictEqual(Y.toLetGo(files, { keep: 0 }, {}, now), []);
  const w = { b: { done: true, at: now - 8 * 864e5 }, c: { done: true, at: now - 864e5 }, a: { done: false, at: 0 } };
  assert.deepStrictEqual(Y.toLetGo(files, { days: 7 }, w, now), ['b']);
  assert.deepStrictEqual(Y.toLetGo(files, { keep: 2, days: 7 }, w, now).sort(), ['a', 'b']);
  assert.strictEqual(Y.safeName('a/b: c?'), 'a b c');
});

test('films found by their names', () => {
  const t = (n) => JSON.stringify(movieOf(n));
  assert.strictEqual(t('Some Movie (2010).mp4'), '{"title":"Some Movie","year":2010}');
  assert.strictEqual(t('The.Matrix.1999.1080p.BluRay.x264-GRP.mkv'), '{"title":"The Matrix","year":1999}');
  assert.strictEqual(t('Blade Runner 2049 (2017).mkv'), '{"title":"Blade Runner 2049","year":2017}');
  assert.strictEqual(t('1917 (2019).mkv'), '{"title":"1917","year":2019}');
  for (const n of ['Vlog 2023 day 4 at the beach.mp4', 'My trip 2015.mp4', 'Show A S01E02.mkv', '2019.mp4', 'Cool Video (2010) - Official Music Video.mp4']) assert.strictEqual(movieOf(n), null, n);
});
