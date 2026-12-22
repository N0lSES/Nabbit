'use strict';
const test = require('node:test');
const assert = require('node:assert');
const U = require('../lib/system/updater');

test('updater: versions', () => {
  assert.ok(U.newer('0.3.0', '0.2.0'));
  assert.ok(U.newer('v0.2.1', '0.2.0'));
  assert.ok(U.newer('1.0.0', '0.9.9'));
  assert.ok(!U.newer('0.2.0', '0.2.0'));
  assert.ok(!U.newer('0.1.9', '0.2.0'));
  assert.ok(U.newer('0.3.0', '0.3.0-beta.2'));
  assert.ok(!U.newer('nonsense', '0.2.0'));
});
test('updater: a release', () => {
  const r = { tag_name: 'v0.3.0', name: 'Nabbit 0.3.0', body: 'Notes', html_url: 'https://github.com/N0lSES/Nabbit/releases/tag/v0.3.0',
    assets: [{ name: 'latest.yml', browser_download_url: 'https://github.com/x/latest.yml' }, { name: 'Nabbit Setup 0.3.0.exe', size: 90000000, browser_download_url: 'https://github.com/x/Nabbit-Setup-0.3.0.exe' }] };
  const u = U.fromRelease(r);
  assert.strictEqual(u.version, '0.3.0');
  assert.strictEqual(u.installer.name, 'Nabbit Setup 0.3.0.exe');
  assert.strictEqual(u.checksums, 'https://github.com/x/latest.yml');
  assert.strictEqual(U.fromRelease({ ...r, prerelease: true }), null);
  assert.strictEqual(U.fromRelease({ ...r, assets: [] }), null);
});
test('updater: the checksum electron-builder lists', () => {
  const yml = 'version: 0.3.0\nfiles:\n  - url: Nabbit-Setup-0.3.0.exe\n    sha512: AbC123==\n    size: 9\npath: Nabbit-Setup-0.3.0.exe\nsha512: AbC123==\n';
  assert.strictEqual(U.sha512For(yml, 'Nabbit Setup 0.3.0.exe'), 'AbC123==');
  assert.strictEqual(U.sha512For(yml, 'Other.exe'), null);
  assert.strictEqual(U.sha512For(yml, 'Nabbit.Setup.0.3.0.exe'), 'AbC123==');
});
test('updater: the small update, only for a Nabbit on the same base, and only when it can be checked', () => {
  const base = 'a'.repeat(32), sha512 = `${'A'.repeat(86)}==`, url = 'https://github.com/x/';
  const assets = [{ name: 'Nabbit.Setup.0.9.1.exe', size: 9e8, browser_download_url: `${url}s.exe` }, { name: 'Nabbit.Update.0.9.1.exe', size: 14, browser_download_url: `${url}u.exe` }, { name: 'update.json', browser_download_url: `${url}update.json` }];
  const u = U.fromRelease({ tag_name: 'v0.9.1', assets });
  assert.strictEqual(u.installer.name, 'Nabbit.Setup.0.9.1.exe', 'the Setup is still the installer');
  const json = { version: '0.9.1', base, size: 14, sha512 };
  assert.deepStrictEqual(U.smallFor(u, json, base), { name: 'Nabbit.Update.0.9.1.exe', url: `${url}u.exe`, size: 14, sha512 });
  for (const [j, b] of [[json, 'b'.repeat(32)], [json, ''], [{ ...json, version: '0.9.0' }, base], [{ ...json, sha512: '' }, base], [{ ...json, size: 15 }, base], [null, base]]) assert.strictEqual(U.smallFor(u, j, b), null);
  assert.strictEqual(U.fromRelease({ tag_name: 'v0.9.1', assets: assets.slice(0, 2) }).small, null);
  assert.strictEqual(U.smallFor(U.fromRelease({ tag_name: 'v0.9.1', assets: assets.slice(0, 1) }), json, base), null);
});
