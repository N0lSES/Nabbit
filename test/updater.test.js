'use strict';
const test = require('node:test');
const assert = require('node:assert');
const U = require('../updater');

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
