const test = require('node:test');
const assert = require('node:assert');
const R = require('../scripts/release');

test('release: the notes for one version from CHANGELOG.md', () => {
  const md = '# Changelog\n\nIntro\n\n## 0.3.3\n\n### Fixes\n- one\n- two\n\n## 0.3.2\n\n- older\n';
  assert.equal(R.notesFor(md, '0.3.3'), '### Fixes\n- one\n- two');
  assert.equal(R.notesFor(md, '0.3.2'), '- older');
  assert.equal(R.notesFor('## Nabbit 1.0.0\nhi\n## [0.9.0]\nx', '1.0.0'), 'hi');
  assert.equal(R.notesFor('## [0.9.0] - 2026-01-01\nx', '0.9.0'), 'x');
  assert.equal(R.notesFor(md, '0.3.33'), '');
  assert.equal(R.notesFor(md, '9.9.9'), '');
});

test('release: the files to attach', () => {
  const files = ['dist/Nabbit Setup 0.3.3.exe', 'dist/Nabbit Setup 0.3.3.exe.blockmap', 'dist/Nabbit Setup 0.3.2.exe', 'dist/latest.yml', 'dist/nabbit-firefox.xpi', 'dist/nabbit-chrome.zip', 'dist/builder-debug.yml'];
  assert.deepStrictEqual(R.assetsFor(files, '0.3.3').map((f) => f.split('/').pop()),
    ['Nabbit Setup 0.3.3.exe', 'Nabbit Setup 0.3.3.exe.blockmap', 'latest.yml', 'nabbit-firefox.xpi', 'nabbit-chrome.zip']);
  const small = [...files, 'dist/Nabbit Update 0.3.3.exe', 'dist/Nabbit Update 0.3.2.exe', 'dist/update.json'];
  assert.deepStrictEqual(R.assetsFor(small, '0.3.3').map((f) => f.split('/').pop()).filter((f) => /update/i.test(f)), ['Nabbit Update 0.3.3.exe', 'update.json']);
  assert.ok(!R.assetsFor(small.filter((f) => !/0\.3\.3\.exe$/.test(f) || /Setup/.test(f)), '0.3.3').some((f) => /update/i.test(f)), 'both or neither');
  assert.throws(() => R.assetsFor(files, '0.4.0'), /build it first/);
});
