const test = require('node:test');
const assert = require('node:assert');
const S = require('../shellmenu');

const presets = [
  { name: 'To Mp3', outputType: 'mp3', inputTypes: ['mp4', 'wav'] },
  { name: 'To Png', outputType: 'png', inputTypes: ['jpg'] },
];

test('right-click menu registry entries', () => {
  const { text, exts } = S.buildReg({ launch: ['C:\\Apps\\Nabbit\\Nabbit.exe'], icon: 'C:\\Apps\\Nabbit\\Nabbit.exe,0', presets, previous: ['xyz'] });
  assert.ok(exts.includes('mp4') && exts.includes('jpg') && exts.includes('flac'));
  const root = 'HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations';
  assert.ok(text.startsWith('Windows Registry Editor Version 5.00'));
  assert.ok(text.includes(`[-${root}\\.xyz\\shell\\Nabbit]`)); // old entries cleared
  assert.ok(text.includes(`[${root}\\.mp4\\shell\\Nabbit]\r\n"MUIVerb"="Nabbit"`));
  assert.ok(text.includes('@="\\"C:\\\\Apps\\\\Nabbit\\\\Nabbit.exe\\" \\"--nabbit-convert=To Mp3\\" \\"%1\\""'));
  assert.ok(text.includes(`[${root}\\.mp4\\shell\\Nabbit\\shell\\2compress\\shell\\c4\\command]`));
  assert.ok(text.includes('"CommandFlags"=dword:00000020'));
  // Images: convert only (no compress / trim); .jpg doesn't get "To Mp3".
  assert.ok(!text.includes(`.jpg\\shell\\Nabbit\\shell\\2compress`));
  assert.ok(!text.includes(`.jpg\\shell\\Nabbit\\shell\\1trim`));
  assert.ok(text.includes(`.wav\\shell\\Nabbit\\shell\\1trim`));
  assert.ok(S.removeReg(['mp4']).includes(`[-${root}\\.mp4\\shell\\Nabbit]`));
});

test('right-click menu command lines', () => {
  const exists = (f) => f.endsWith('.mp4');
  assert.deepEqual(S.parseArgs(['Nabbit.exe', '--nabbit-convert=To Mp3', 'C:\\v\\a b.mp4'], exists), { action: 'convert', value: 'To Mp3', file: 'C:\\v\\a b.mp4' });
  assert.deepEqual(S.parseArgs(['electron.exe', 'F:\\Apps\\DL', '--nabbit-compress=target:25', 'x.mp4'], exists), { action: 'compress', file: 'x.mp4', options: { targetMB: 25 } });
  assert.deepEqual(S.parseArgs(['n', '--nabbit-compress=quality:low', 'x.mp4'], exists).options, { quality: 'low' });
  assert.equal(S.parseArgs(['n', '--nabbit-compress=quality:ultra', 'x.mp4'], exists), null);
  assert.equal(S.parseArgs(['n', '--nabbit-open=format-c', 'x.mp4'], exists), null);
  assert.equal(S.parseArgs(['n', '--nabbit-convert=To Mp3', 'missing.txt'], exists), null);
  assert.equal(S.parseArgs(['n', '--hidden'], exists), null);
  // Chromium puts switches first when handing the command line to the running app (dev: app folder too).
  assert.deepEqual(S.parseArgs(['electron.exe', '--nabbit-convert=To Mp3', 'F:\\Apps\\DL', 'C:\\m\\song.mp4'], exists).file, 'C:\\m\\song.mp4');
});
