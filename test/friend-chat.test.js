// Friends' chat rules (src/friend-chat.js).
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/friend-chat.js');
const { parseSync, syncMsg } = require('../lib/social/discord-bot.js');

test('a message body: text, a song, or an emote; nothing else', () => {
  assert.deepStrictEqual(C.body({ text: '  hi   there  ' }), { text: 'hi there' });
  assert.deepStrictEqual(C.body({ text: 'a\nb' }), { text: 'a\nb' });
  assert.strictEqual(C.body({ text: '   ' }), null);
  assert.strictEqual(C.body({ text: 'x'.repeat(900) }).text.length, C.TEXT_MAX);
  assert.deepStrictEqual(C.body({ emote: '🔥' }), { emote: '🔥' });
  assert.strictEqual(C.body({ emote: '💣' }), null);
  assert.deepStrictEqual(C.body({ song: { t: 'Creep', a: 'Radiohead', al: 'Pablo Honey' } }), { song: { t: 'Creep', a: 'Radiohead', al: 'Pablo Honey' } });
  assert.deepStrictEqual(C.body({ song: { t: 'Creep' }, text: 'this one' }), { song: { t: 'Creep', a: '', al: '' }, text: 'this one' });
  assert.strictEqual(C.body({ song: { a: 'no title' } }), null);
  assert.strictEqual(C.body(null), null);
});

test('yours: pending till they say they got it, sent again when due, failed when too old', () => {
  const st = {};
  const now = 1_000_000_000_000;
  const m = C.addMine(st, 'f1', { text: 'hey' }, now);
  assert.strictEqual(m.st, 'pending');
  const sentAt = new Map();
  assert.deepStrictEqual(C.due(st, 'f1', now, sentAt).map((x) => x.id), [m.id]);
  sentAt.set(m.id, now);
  assert.deepStrictEqual(C.due(st, 'f1', now + 5000, sentAt), []); // (just went)
  assert.strictEqual(C.due(st, 'f1', now + C.RETRY_AFTER, sentAt).length, 1);
  assert.ok(C.delivered(st, 'f1', m.id));
  assert.ok(!C.delivered(st, 'f1', m.id)); // (once)
  assert.deepStrictEqual(C.due(st, 'f1', now + 60000, sentAt), []);
  const old = C.addMine(st, 'f1', { text: 'lost' }, now);
  C.due(st, 'f1', now + C.FAIL_AFTER + 1, sentAt);
  assert.strictEqual(old.st, 'failed');
});

test('theirs: once each, counted unread, in order, capped', () => {
  const st = {};
  const now = 1_000_000_000_000;
  const a = C.addTheirs(st, 'f2', { mid: 'abc123', at: now - 1000, text: 'yo' }, now);
  assert.ok(a && !a.me && a.at === now - 1000);
  assert.strictEqual(C.addTheirs(st, 'f2', { mid: 'abc123', text: 'yo' }, now), null); // (a resend)
  assert.strictEqual(C.addTheirs(st, 'f2', { mid: 'bad id!', text: 'x' }, now), null);
  assert.strictEqual(C.addTheirs(st, 'f2', { mid: 'def456', at: now + 99999, emote: '👋' }, now).at, now); // (from the future: now)
  assert.strictEqual(st.f2.unread, 2);
  assert.deepStrictEqual(C.unreadOf(st), { f2: 2 });
  for (let i = 0; i < C.KEEP + 20; i++) C.addTheirs(st, 'f2', { mid: `m${String(i).padStart(6, '0')}`, text: String(i) }, now + i);
  assert.strictEqual(st.f2.m.length, C.KEEP);
});

test('reactions: set, changed, taken back; only the emotes', () => {
  const st = {};
  const m = C.addMine(st, 'f3', { text: 'hi' });
  assert.ok(C.react(st, 'f3', m.id, 'them', '❤️'));
  assert.ok(C.react(st, 'f3', m.id, 'me', '😂'));
  assert.deepStrictEqual(m.re, { them: '❤️', me: '😂' });
  assert.ok(C.react(st, 'f3', m.id, 'me', ''));
  assert.deepStrictEqual(m.re, { them: '❤️' });
  assert.ok(!C.react(st, 'f3', m.id, 'me', '💣'));
  assert.ok(!C.react(st, 'f3', 'nope', 'me', '👍'));
});

test('a message goes as nabbit:msg and comes back the same', () => {
  const st = {};
  const m = C.addMine(st, 'f4', { song: { t: 'Creep', a: 'Radiohead', al: '' }, text: 'listen "this"\nnow' });
  const out = syncMsg('msg', C.wire(m), ['123456789012345678']);
  const back = parseSync(out.content);
  assert.strictEqual(back.verb, 'msg');
  const got = C.addTheirs({}, 'me', back.data, m.at + 10);
  assert.deepStrictEqual({ song: got.song, text: got.text, id: got.id }, { song: m.song, text: m.text, id: m.id });
  assert.ok(parseSync(syncMsg('msgok', { mid: m.id }, ['123456789012345678']).content));
  assert.ok(parseSync(syncMsg('msgre', { mid: m.id, e: '🔥' }, ['123456789012345678']).content));
});
