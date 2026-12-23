const test = require('node:test');
const assert = require('node:assert');
const S = require('../lib/system/shellmenu');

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
  assert.ok(text.includes(`[${root}\\.mp4\\shell\\Nabbit\\shell\\c2compress\\shell\\c4\\command]`));
  assert.ok(text.includes('"CommandFlags"=dword:00000020'));
  // Images: compress (quality only, no sizes to fit) and convert; no trim or player items; .jpg doesn't get "To Mp3".
  assert.ok(text.includes(`.jpg\\shell\\Nabbit\\shell\\c2compress\\shell\\c2]`));
  assert.ok(!text.includes(`.jpg\\shell\\Nabbit\\shell\\c2compress\\shell\\c3]`), 'no Fit 10 MB on images');
  assert.ok(!text.includes(`.jpg\\shell\\Nabbit\\shell\\c1trim`));
  assert.ok(!text.includes(`.jpg\\shell\\Nabbit\\shell\\a1play`));
  assert.ok(text.includes(`.wav\\shell\\Nabbit\\shell\\c1trim`));
  assert.ok(text.includes(`.wav\\shell\\Nabbit\\shell\\c2compress]`), 'compress on audio');
  assert.ok(text.includes(`.mkv\\shell\\Nabbit\\shell\\c0share]`), 'Share link on videos');
  assert.ok(!text.includes(`.wav\\shell\\Nabbit\\shell\\c0share`), 'not on audio');
  // Songs and videos: Play, Play next, Add to queue, Add to playlist…, Separate stems, Search on Soulseek.
  for (const [k, arg] of [['a1play', 'play=now'], ['a2next', 'play=next'], ['a3queue', 'play=queue'], ['a4list', 'play=playlist'], ['b1stems', 'stems=split'], ['b2slsk', 'slsk=search']]) {
    for (const ext of ['flac', 'mp4']) assert.ok(text.includes(`.${ext}\\shell\\Nabbit\\shell\\${k}\\command]\r\n@=`) && text.includes(`--nabbit-${arg}`), `${k} on .${ext}`);
  }
  // Explorer sorts by key name: the player items, then stems / Soulseek, then share, trim, compress, convert.
  const keys = ['a1play', 'a2next', 'a3queue', 'a4list', 'b1stems', 'b2slsk', 'c0share', 'c1trim', 'c2compress', 'c3convert'];
  assert.deepStrictEqual([...keys].sort(), keys);
  assert.ok(text.includes('--nabbit-share=link'));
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
  assert.deepEqual(S.parseArgs(['Nabbit.exe', '--nabbit-share=link', 'C:\\v\\clip.mp4'], exists), { action: 'share', value: 'link', file: 'C:\\v\\clip.mp4' });
  assert.equal(S.parseArgs(['n', '--nabbit-share=all', 'x.mp4'], exists), null);
  assert.deepEqual(S.parseArgs(['Nabbit.exe', '--nabbit-play=next', 'C:\\m\\song.flac'], () => true), { action: 'play', value: 'next', file: 'C:\\m\\song.flac' });
  assert.equal(S.parseArgs(['n', '--nabbit-play=shuffle', 'x.mp3'], () => true), null);
  assert.deepEqual(S.parseArgs(['n', '--nabbit-stems=split', 'x.mp3'], () => true), { action: 'stems', value: 'split', file: 'x.mp3' });
  assert.deepEqual(S.parseArgs(['n', '--nabbit-slsk=search', 'x.mp3'], () => true), { action: 'slsk', value: 'search', file: 'x.mp3' });
  assert.deepEqual(S.parseArgs(['--nabbit-friend=send', 'n', 'x.webp'], (f) => f === 'x.webp'), { action: 'friend', value: 'send', file: 'x.webp' });
  assert.equal(S.parseArgs(['n', '--nabbit-friend=all', 'x.webp'], () => true), null);
  // Chromium puts switches first when handing the command line to the running app (dev: app folder too).
  assert.deepEqual(S.parseArgs(['electron.exe', '--nabbit-convert=To Mp3', 'F:\\Apps\\DL', 'C:\\m\\song.mp4'], exists).file, 'C:\\m\\song.mp4');
});
