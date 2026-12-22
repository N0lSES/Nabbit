// A playlist's cover taken from its album / playlist page keeps where it came from; your own doesn't.
const test = require('node:test');
const assert = require('node:assert');
const PC = require('../lib/player/player-core');

test('setCover keeps coverFrom only for a picture from the page, and normalize keeps it', () => {
  const pl = PC.newPlaylist('X', []);
  const a = PC.setCover(pl, 'c1', 1, 'https://i1.sndcdn.com/a.jpg');
  assert.equal(a.coverFrom, 'https://i1.sndcdn.com/a.jpg');
  const [n] = PC.normalizePlaylists([{ ...a, source: 'https://soundcloud.com/x/sets/y' }]);
  assert.equal(n.coverFrom, 'https://i1.sndcdn.com/a.jpg');
  assert.equal(n.source, 'https://soundcloud.com/x/sets/y');
  const mine = PC.setCover(a, 'c2', 2);
  assert.equal(mine.coverFrom, undefined);
  assert.equal(PC.setCover(a, '', 3).cover, undefined);
  const [bad] = PC.normalizePlaylists([{ ...a, coverFrom: 'javascript:x', source: 'file:///c' }]);
  assert.equal(bad.coverFrom, undefined);
  assert.equal(bad.source, undefined);
});
