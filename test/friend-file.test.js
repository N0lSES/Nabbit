const test = require('node:test');
const assert = require('node:assert');
const F = require('../lib/social/friend-file');
const C = require('../src/friend-chat');
const { syncMsg, parseSync } = require('../lib/social/discord-bot');

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(500, 7)]);

test('a file opens for the friend it is for, and nobody else', () => {
  const me = F.newKey(), them = F.newKey(), other = F.newKey(), mid = 'abc123def';
  assert.ok(F.isPub(me.pub) && me.pub !== F.newKey().pub);
  const box = F.lock(png, me, them.pub, mid);
  assert.strictEqual(box.length, png.length + F.EXTRA);
  assert.ok(!box.includes(png.subarray(0, 40)));
  assert.deepStrictEqual(F.unlock(box, them, me.pub, mid), png);
  assert.throws(() => F.unlock(box, other, me.pub, mid));
  assert.throws(() => F.unlock(box, them, other.pub, mid));
  assert.throws(() => F.unlock(box, them, me.pub, 'another1'));
  const bent = Buffer.from(box); bent[40] ^= 1;
  assert.throws(() => F.unlock(bent, them, me.pub, mid));
  assert.throws(() => F.lock(png, me, 'x', mid));
  assert.throws(() => F.lock(png, me, 'A'.repeat(43), mid)); // (a key that would give nothing away: refused)
});

test('only pictures and videos, by what they are and not what they say', () => {
  const pad = (s) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.alloc(40)]);
  assert.deepStrictEqual(F.sniff(png), { ext: 'png', kind: 'image' });
  assert.strictEqual(F.sniff(pad('GIF89a')).ext, 'gif');
  assert.strictEqual(F.sniff(pad('RIFF\x10\0\0\0WEBPVP8L')).ext, 'webp');
  assert.strictEqual(F.sniff(pad('\xff\xd8\xff\xe0')).ext, 'jpg');
  assert.deepStrictEqual(F.sniff(pad('\0\0\0\x20ftypisom')), { ext: 'mp4', kind: 'video' });
  assert.strictEqual(F.sniff(pad('\x1a\x45\xdf\xa3\x01\0\0\0\0\0\0\x1f\x42\x82\x84webm')).ext, 'webm');
  for (const s of ['MZ\x90\0', 'PK\x03\x04', '<svg onload=x>', '%PDF-1.7', '#!/bin/sh']) assert.strictEqual(F.sniff(pad(s)), null);
  assert.strictEqual(F.sniff(Buffer.alloc(3)), null);
});

test('names can only be names', () => {
  assert.strictEqual(F.nameOf('Charts 2026-12-23 17.42.08.webp', 'webp'), 'Charts 2026-12-23 17.42.08.webp');
  assert.strictEqual(F.nameOf('..\\..\\Startup\\run.exe', 'png'), 'run.png');
  assert.strictEqual(F.nameOf('photo\u202egnp.exe', 'png'), 'photo gnp.png');
  assert.strictEqual(F.nameOf('CON', 'mp4'), 'From a friend.mp4');
  assert.strictEqual(F.nameOf('', 'gif'), 'From a friend.gif');
});

test('in the chat: a file message, never made up by a plain one', () => {
  const st = {}, file = { n: 'a.png', s: 508, k: 'image', e: 'png' };
  const m = C.addMine(st, 'f1', { file, text: 'look' });
  assert.deepStrictEqual(C.due(st, 'f1', m.at + 1, new Map()).map((x) => x.id), [m.id]);
  const got = C.addTheirs({}, 'me', { mid: m.id, at: m.at, text: 'look' }, m.at + 5, file);
  assert.deepStrictEqual([got.file, got.text], [file, 'look']);
  assert.deepStrictEqual(C.addTheirs({}, 'me', { mid: m.id, at: m.at }, m.at + 5, file).file, file); // (words are up to you)
  assert.strictEqual(C.body({ file }), null);
  assert.strictEqual(C.addTheirs({}, 'me', { mid: m.id, file }), null);
  assert.ok(C.failed(st, 'f1', m.id, 'They aren\'t taking files.'));
  assert.deepStrictEqual([st.f1.m[0].st, st.f1.m[0].why], ['failed', 'They aren\'t taking files.']);
  for (const v of ['fileask', 'filego', 'fileno', 'file']) assert.strictEqual(parseSync(syncMsg(v, { mid: m.id, pub: F.newKey().pub }, ['123456789012345678']).content).verb, v);
});
