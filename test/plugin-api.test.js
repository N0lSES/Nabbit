// Plug-ins (extensions.js, src/plugin-host.js): the permissions, their settings, and that every request a
// plug-in can make is one the host knows.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ext = require('../lib/system/extensions.js');

test('plug-ins: every permission is described, and unknown ones are dropped', () => {
  for (const k of ['player', 'library', 'video', 'ui', 'style', 'audio', 'files', 'clipboard', 'links', 'notify', 'network', 'panel']) assert.ok(ext.PERMISSIONS[k], k);
  assert.deepStrictEqual(ext.pluginManifest({ id: 'a-b', permissions: ['ui', 'root', 'ui', 'style'] }).permissions, ['ui', 'style']);
});

test('plug-ins: their settings, checked (types, defaults, options; bad keys and empty selects dropped)', () => {
  const s = ext.pluginSettings([
    { key: 'speed', label: 'Speed', type: 'number', default: '2', min: 1, max: 'x' },
    { key: 'mode', type: 'select', options: ['a', { value: 'b', label: 'Bee' }], default: 'b' },
    { key: 'none', type: 'select', options: [] },
    { key: 'on', type: 'toggle', default: 'yes' },
    { key: 'tint', type: 'color', default: 'red' },
    { key: 'bad key!' },
    { key: 'speed', type: 'text' },
    { key: 'name', type: 'weird', default: 42 },
  ]);
  assert.deepStrictEqual(s.map((x) => [x.key, x.type, x.default]), [['speed', 'number', 2], ['mode', 'select', 'b'], ['on', 'toggle', false], ['tint', 'color', '#ff2a1f'], ['name', 'text', '42']]);
  assert.strictEqual(s[0].min, 1);
  assert.strictEqual(s[0].max, undefined);
  assert.deepStrictEqual(s[1].options, [{ value: 'a', label: 'a' }, { value: 'b', label: 'Bee' }]);
  assert.deepStrictEqual(ext.pluginSettings('nope'), []);
});

test('plug-ins: every request the worker side makes is answered by extensions-ui.js or the host', () => {
  const ui = fs.readFileSync(path.join(__dirname, '..', 'src', 'extensions-ui.js'), 'utf8');
  const host = fs.readFileSync(path.join(__dirname, '..', 'src', 'plugin-host.js'), 'utf8');
  const boot = ui.slice(ui.indexOf('const BOOT = `'), ui.indexOf('`;', ui.indexOf('const BOOT = `')));
  const asked = new Set([...boot.matchAll(/__call\('(\w+)'/g)].map((m) => m[1]));
  const known = new Set([...ui.matchAll(/case '(\w+)':/g)].map((m) => m[1]).concat([...host.matchAll(/^\s{4}(\w+): \['/gm)].map((m) => m[1])));
  const missing = [...asked].filter((op) => !known.has(op));
  assert.deepStrictEqual(missing, []);
  assert.ok(asked.size > 40, `${asked.size} requests`);
});

test('plug-ins: the example still parses, and documents the new parts', () => {
  const code = ext.EXAMPLE_PLUGIN['plugin.js'];
  assert.doesNotThrow(() => new Function(code));
  for (const k of ['nabbit.ui.window', 'nabbit.ui.canvas', 'nabbit.library.songs', 'nabbit.style.set', 'nabbit.audio.watch', 'nabbit.files.open', 'nabbit.bus.send']) assert.ok(code.includes(k), k);
});
