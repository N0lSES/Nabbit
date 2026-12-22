const test = require('node:test');
const assert = require('node:assert');
const X = require('../lib/system/extensions');

test('extensions: plug-in manifests', () => {
  const m = X.pluginManifest({ id: 'Sleep-Timer', name: 'Sleep timer', permissions: ['player', 'sources', 'filesystem', 'player'] }, 'x');
  assert.equal(m.id, 'sleep-timer');
  assert.equal(m.main, 'plugin.js');
  assert.deepStrictEqual(m.permissions, ['player', 'sources']);
  assert.throws(() => X.pluginManifest({ id: '../evil' }), /id/);
  assert.throws(() => X.pluginManifest({ id: 'ok', main: '../../main.js' }), /main/);
  const ex = X.pluginManifest(JSON.parse(X.EXAMPLE_PLUGIN['plugin.json']), 'sleep-timer');
  assert.deepStrictEqual(ex.permissions, ['player', 'notify', 'panel']);
});

test('extensions: themes keep to colours, and their CSS fetches nothing', () => {
  const t = X.themeManifest({ name: 'Ink', base: 'dark', vars: { '--bg': '#000', '--red': 'url(https://x/y.png)', 'color': 'red', '--text': 'red; } body { display:none' } }, 'ink');
  assert.deepStrictEqual(t.vars, { '--bg': '#000' });
  assert.equal(t.base, 'dark');
  assert.throws(() => X.themeManifest({}, 'Bad Name!'), /folder/);
  const css = X.cleanCss('@import url(x.css); body { background: url("https://t/x.png"); } a { background: url(data:image/png;base64,AA) }');
  assert.ok(!/@import/.test(css));
  assert.ok(!/https:/.test(css));
  assert.ok(/data:image/.test(css));
  assert.ok(Object.keys(JSON.parse(X.exampleTheme({ '--bg': '#111' })['theme.json']).vars).includes('--bg'));
});

test('themes: their own pictures and fonts', () => {
  const t = X.themeManifest({ vars: { '--a': 'url(img/bg.png)', '--b': 'url(https://e/x.png)', '--c': 'url(../x.png)', '--d': 'url(data:image/png;base64,AA)' }, fonts: { 'My Font': 'f/a.woff2', Bad: 'a.png', Up: '../a.ttf' }, background: { image: 'bg.jpg', dim: 3 } }, 'ink');
  assert.deepStrictEqual(Object.keys(t.vars), ['--a']);
  assert.deepStrictEqual(t.fonts.map((f) => f.family), ['My Font']);
  assert.deepStrictEqual(t.background, { image: 'bg.jpg', dim: 1, blur: 0 });
  const css = X.themeSheet(t, 'a { background: url("x/y.png") } b { background: url(http://e/x) } c { src: url(../../etc.png) } d { src: url(C:/Windows/a.png) }');
  assert.match(css, /@font-face \{ font-family: "My Font"; src: url\("nbtheme:\/\/ink\/f\/a\.woff2"\)/);
  assert.match(css, /--a: url\("nbtheme:\/\/ink\/img\/bg\.png"\)/);
  assert.match(css, /url\("nbtheme:\/\/ink\/bg\.jpg"\)/);
  assert.match(css, /a \{ background: url\("nbtheme:\/\/ink\/x\/y\.png"\) \}/);
  assert.match(css, /b \{ background: none \}/);
  assert.match(css, /c \{ src: none \}/);
  assert.match(css, /d \{ src: none \}/);
  assert.strictEqual(X.assetFile('a/b/c/d.png'), '');
  assert.strictEqual(X.assetFile('x.exe'), '');
});

test('themes: Reduce effects / Performance mode still hold', () => {
  const t = X.themeManifest({ background: { image: 'bg.jpg', blur: 12 } }, 'ink');
  const css = X.themeSheet(t, '#x { animation: spin 1s infinite !important; }');
  assert.match(css, /html:not\(\.lite-fx\)::before \{[^}]*filter: blur\(12px\)/);
  assert.doesNotMatch(css, /no-repeat fixed/);
  assert.match(css, /@layer nabbit-lite \{ html\.lite-fx[^{]*\{ animation-duration: 0s !important;[^}]*backdrop-filter: none !important; \} \}$/);
});
