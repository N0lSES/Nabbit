const test = require('node:test');
const assert = require('node:assert');
const { styleOf } = require('../lib/player/dance-style');

test('dance style from the genre', () => {
  assert.strictEqual(styleOf('Heavy Metal'), 'headbang');
  assert.strictEqual(styleOf('Alternative Rock'), 'headbang');
  assert.strictEqual(styleOf('Hip-Hop/Rap'), 'bounce');
  assert.strictEqual(styleOf('Trap'), 'bounce');
  assert.strictEqual(styleOf('Deep House'), 'twostep');
  assert.strictEqual(styleOf('Drum & Bass'), 'twostep');
  assert.strictEqual(styleOf('Lo-Fi'), 'sway');
  assert.strictEqual(styleOf('Jazz'), 'sway');
  assert.strictEqual(styleOf('Pop'), 'groove');
  assert.strictEqual(styleOf(''), 'groove');
  assert.strictEqual(styleOf(null), 'groove');
});

test('dance style from tags: the first that says something', () => {
  assert.strictEqual(styleOf(['seen live', 'female vocalists', 'chillhop', 'hip-hop']), 'sway');
  assert.strictEqual(styleOf(['2010s', 'electronic']), 'twostep');
  assert.strictEqual(styleOf([]), 'groove');
});
