const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/nabbit-talk');

test('nabbit talk: no year roll-calls, bait, links or timestamps', () => {
  for (const t of ['2025 anyone?', 'Anyone here in 2026?', "Who's still listening in 2026?", 'who else is here in 2024', '2026 and still listening',
    'Still listening to this in 2025', '2026?', 'Anyone else still listening?', 'Like if you agree', 'check out my channel pls',
    'Best part 2:31', 'https://youtu.be/x great', '@someone you are wrong', '😂😂😂😂😂😂😂😂', 'ok'])
    assert.equal(T.speakable({ text: t }), '', t);
  for (const t of ['This song never gets old.', 'Released in 2001 and it still hits hard.', 'The acoustic version is underrated'])
    assert.equal(T.speakable({ text: t }), t, t);
  assert.equal(T.speakable({ text: 'Line one\n\nline two  here' }), 'Line one line two here');
});

test('nabbit talk: best liked first', () => {
  const got = T.pick([{ text: 'quiet one here', author: '@a', likes: '3' }, { text: '2025 anyone?', author: '@b', likes: '90K' }, { text: 'loved by many', author: '@c', likes: '1.2K' }]);
  assert.deepEqual(got, [{ text: 'loved by many', by: '@c' }, { text: 'quiet one here', by: '@a' }]);
});

test('nabbit talk: SoundCloud moments kept', () => {
  assert.deepEqual(T.pick([{ text: 'the drop here is insane', author: 'dj', at: 62 }]), [{ text: 'the drop here is insane', by: 'dj', at: 62 }]);
});
