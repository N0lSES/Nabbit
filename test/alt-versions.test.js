const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/alt-versions');

const song = (title, artist, v, extra = {}) => ({ type: 'songs', title, artist, url: `https://music.youtube.com/watch?v=${v}`, ...extra });

test('alt versions: tags from the words after the name', () => {
  assert.equal(A.tagOf('Bodies (Acoustic)'), 'Acoustic');
  assert.equal(A.tagOf('Bodies - Live at Ozzfest 2001'), 'Live');
  assert.equal(A.tagOf('Bodies [Remix]'), 'Remix');
  assert.equal(A.tagOf('Bodies (Radio Edit)'), 'Radio edit');
  assert.equal(A.tagOf('Bodies (Remastered 2021)'), '');
  assert.equal(A.tagOf('Bodies (Official Video)'), '');
  assert.equal(A.tagOf('Live Wire'), ''); // in the name itself
  assert.equal(A.base('Bodies (feat. X) - Live'), 'bodies');
});

test('alt versions: same song, same artist, another version only', () => {
  const sections = [
    { title: 'You might also like', kind: 'songs', items: [song('Bodies (Acoustic)', 'Drowning Pool', 'aaaaaaaaaaa'), song('Bodies (Acoustic)', 'Someone Else', 'bbbbbbbbbbb'), song('Tear Away', 'Drowning Pool', 'ccccccccccc')] },
    { title: 'Other performances', kind: 'tiles', items: [song('Bodies (Live)', null, 'ddddddddddd', { note: 'Drowning Pool · 2M views' }), song('Bodies (Official Video)', 'Drowning Pool', 'eeeeeeeeeee'), song('Bodies', 'Drowning Pool', 'nownownow00')] },
  ];
  const got = A.findVersions(sections, { title: 'Bodies', artist: 'Drowning Pool' }, 'nownownow00');
  assert.deepEqual(got.map((x) => x.tag), ['Live', 'Acoustic']); // Other performances first
  assert.equal(A.label(got), 'Acoustic version +1');
  assert.equal(A.label(got.slice(0, 1)), 'Live version');
  // Playing the acoustic one: the original is offered.
  const back = A.findVersions([{ title: 'x', items: [song('Bodies', 'Drowning Pool; Guest', 'fffffffffff')] }], { title: 'Bodies (Acoustic)', artist: 'Drowning Pool' }, '');
  assert.deepEqual(back.map((x) => x.tag), ['Original']);
  assert.equal(A.findVersions(sections, { title: 'Bodies', artist: '' }, '').length, 0);
});

test('alt versions: the way back to the original', () => {
  const now = { title: 'Bodies (Acoustic)', artist: 'Drowning Pool' };
  assert.equal(A.plain('Bodies (Acoustic) - Live'), 'Bodies');
  assert.equal(A.isOriginal(song('Bodies', 'Drowning Pool', 'aaaaaaaaaaa'), now), true);
  assert.equal(A.isOriginal(song('Bodies (Official Video)', 'Drowning Pool', 'aaaaaaaaaaa'), now), true);
  assert.equal(A.isOriginal(song('Bodies (Live)', 'Drowning Pool', 'aaaaaaaaaaa'), now), false);
  assert.equal(A.isOriginal(song('Bodies', 'Cover Band', 'aaaaaaaaaaa'), now), false);
  assert.equal(A.isOriginal(null, now), false);
});
