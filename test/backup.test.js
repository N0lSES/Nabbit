'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const B = require('../lib/system/backup');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nbk-'));

test('backup and restore: files, window data, saved keys kept out', () => {
  const a = tmp();
  fs.writeFileSync(path.join(a, 'settings.json'), JSON.stringify({ theme: 'dark', lastfmSk: 'SECRET', sidKey_audd: 'K', lastfmKey: 'public' }));
  fs.writeFileSync(path.join(a, 'playlists.json'), JSON.stringify([{ id: 'p1', name: 'One', items: [] }, { id: 'p2', name: 'Two', items: [] }]));
  fs.writeFileSync(path.join(a, 'library.json'), JSON.stringify({ user: { 'C:\\a.mp3': { rating: 5 }, 'C:\\b.mp3': { plays: 3 } } }));
  fs.mkdirSync(path.join(a, 'history'));
  fs.writeFileSync(path.join(a, 'history', '2026.jsonl'), '{"a":1}\n{"a":2}\n');
  fs.mkdirSync(path.join(a, 'playlist-covers'));
  fs.writeFileSync(path.join(a, 'playlist-covers', 'p1.jpg'), Buffer.from([1, 2, 3]));
  fs.writeFileSync(path.join(a, 'accounts.json'), '{"secret":true}');
  fs.mkdirSync(path.join(a, 'stream-cache'));
  fs.writeFileSync(path.join(a, 'stream-cache', 'x'), 'big');
  const { buf, counts } = B.make(a, { 'nabbit.queues': '[]', 'nabbit.lovedAt': '{"u1":1,"u2":2}', n: 5 }, { version: '0.5.1' });
  assert.strictEqual(counts.files, 5);
  const doc = B.read(buf);
  assert.ok(!doc.files['accounts.json'] && !doc.files['stream-cache/x']);
  const st = JSON.parse(Buffer.from(doc.files['settings.json'], 'base64').toString());
  assert.deepStrictEqual(st, { theme: 'dark', lastfmKey: 'public' });
  assert.deepStrictEqual(doc.local, { 'nabbit.queues': '[]', 'nabbit.lovedAt': '{"u1":1,"u2":2}' });
  const s = B.summary(doc);
  assert.strictEqual(s.playlists, 2);
  assert.strictEqual(s.rated, 1);
  assert.strictEqual(s.played, 2);
  assert.strictEqual(s.loved, 2);
  assert.strictEqual(s.version, '0.5.1');
  assert.deepStrictEqual(s.has.sort(), ['history', 'library', 'playlists', 'settings', 'window']);
  // Only some parts back: just the playlists.
  const c = tmp();
  B.restore(doc, c, ['playlists']);
  assert.deepStrictEqual(fs.readdirSync(c).sort(), ['playlist-covers', 'playlists.json']);

  // Restoring on a PC with its own saved keys: they stay.
  const b = tmp();
  fs.writeFileSync(path.join(b, 'settings.json'), JSON.stringify({ theme: 'light', lastfmSk: 'MINE' }));
  const n = B.restore(doc, b);
  assert.strictEqual(n, 5);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(b, 'settings.json'), 'utf8')), { theme: 'dark', lastfmKey: 'public', lastfmSk: 'MINE' });
  assert.deepStrictEqual([...fs.readFileSync(path.join(b, 'playlist-covers', 'p1.jpg'))], [1, 2, 3]);
});

test('backup: only its own files are written, and odd files refused', () => {
  assert.ok(B.allowed('history/2026.jsonl'));
  assert.ok(B.allowed('themes/x/theme.json'));
  assert.ok(!B.allowed('../evil.js'));
  assert.ok(!B.allowed('history/../../evil'));
  assert.ok(!B.allowed('accounts.json'));
  assert.ok(!B.allowed('C:/Windows/x'));
  const d = tmp();
  B.restore({ files: { '../x.txt': 'aGk=', 'main.js': 'aGk=', 'xp.json': 'e30=' } }, d);
  assert.deepStrictEqual(fs.readdirSync(d), ['xp.json']);
  assert.throws(() => B.read(Buffer.from('nope')), /isn't a Nabbit backup/);
  assert.throws(() => B.read(require('zlib').gzipSync(Buffer.from('{"nabbit":"backup","v":9,"files":{}}'))), /newer Nabbit/);
});

test('backup: automatic ones pruned to the newest few', () => {
  const d = tmp();
  for (const x of ['2026-01-01 0101', '2026-01-02 0101', '2026-01-03 0101']) fs.writeFileSync(path.join(d, `Nabbit backup ${x} (auto).nabbit-backup`), '');
  fs.writeFileSync(path.join(d, 'Nabbit backup 2025-01-01 0101.nabbit-backup'), '');
  B.prune(d, 2);
  assert.deepStrictEqual(fs.readdirSync(d).sort(), ['Nabbit backup 2025-01-01 0101.nabbit-backup', 'Nabbit backup 2026-01-02 0101 (auto).nabbit-backup', 'Nabbit backup 2026-01-03 0101 (auto).nabbit-backup']);
  assert.match(B.autoName(new Date(2026, 11, 8, 5, 7)), /^Nabbit backup 2026-12-08 0507\.nabbit-backup$/);
});
