// Mistakes that JavaScript lets through quietly: two functions with the same name in one file (the
// later one silently replaces the first everywhere: moveFile and walkAudio in main.js were like that,
// and the library scan ran the wrong walker), and two methods with one name in window.Player.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = [
  ...fs.readdirSync(root).filter((f) => f.endsWith('.js')),
  ...['downloader', 'converter', 'src', ...fs.readdirSync(path.join(root, 'lib')).map((d) => `lib/${d}`)].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`)),
];

test('no file declares the same top-level function twice', () => {
  const twice = [];
  for (const f of files) {
    const s = fs.readFileSync(path.join(root, f), 'utf8');
    const names = [...s.matchAll(/^(?:async\s+)?function\*?\s*([A-Za-z_$][\w$]*)\s*\(/gm)].map((m) => m[1]);
    for (const n of new Set(names.filter((x, i) => names.indexOf(x) !== i))) twice.push(`${f}: ${n}`);
  }
  assert.deepStrictEqual(twice, []);
});

test('window.Player has each method once', () => {
  const s = fs.readFileSync(path.join(root, 'src', 'player-mode.js'), 'utf8');
  const start = s.indexOf('window.Player = {');
  assert.ok(start > 0);
  // the object's own members: 4 spaces in, up to its closing line
  const body = s.slice(start, s.indexOf('\n  };', start));
  const names = [...body.matchAll(/^ {4}(?:async\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*(?:\(|:)/gm)].map((m) => m[1]);
  assert.ok(names.length > 20, `found the methods (${names.length})`);
  assert.deepStrictEqual(names.filter((x, i) => names.indexOf(x) !== i), []);
});
