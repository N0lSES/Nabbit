// The small update (scripts/update-parts.js, build-update.js): the base's name changes with the engines, not with
// Nabbit's own code, and the installer script carries only Nabbit's parts.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { baseOf, PARTS } = require('../scripts/update-parts');
const { script } = require('../scripts/build-update');

test('small update: the base, and the script', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-base-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, s) => { const p = path.join(dir, ...f.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  put('Nabbit.exe', '1'); put('icudtl.dat', 'i'); put('resources/app.asar', 'a'); put('resources/vendor/engines/ffmpeg.exe', 'f'); put('resources/bin/yt-dlp.exe', 'y');
  put('resources/extension-chrome/manifest.json', '{}'); put('resources/app.asar.unpacked/converter/a.ps1', 'x');
  const base = baseOf(dir, ['electron 45']);
  assert.match(base, /^[0-9a-f]{32}$/);
  put('Nabbit.exe', '2'); put('resources/app.asar', 'b'); put('resources/bin/yt-dlp.exe', 'z'); put('resources/bin/nabbit-net.exe', 'n'); put('resources/extension-chrome/new.js', ''); put('resources/base.txt', base); put('resources/app-update.yml', 'x');
  assert.strictEqual(baseOf(dir, ['electron 45']), base);
  assert.notStrictEqual(baseOf(dir, ['electron 46']), base);
  const parts = PARTS.filter((p) => fs.existsSync(path.join(dir, 'resources', ...p.split('/'))));
  const s = script({ version: '0.9.1', base, guid: 'g', resources: path.join(dir, 'resources'), parts, icon: 'i.ico', out: 'o.exe' });
  assert.ok(s.includes(base) && s.includes('app.asar.unpacked\\converter') && s.includes('bin\\nabbit-net.exe'));
  assert.ok(!/ffmpeg|yt-dlp|vsthost/.test(s), 'only what is there, and only Nabbit\'s own');
  put('resources/vendor/engines/ffmpeg.exe', 'f2');
  assert.notStrictEqual(baseOf(dir, ['electron 45']), base);
});
