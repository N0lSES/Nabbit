// Opening files from Windows (lib/system/open-files.js, open-window.js): the command line, playlists, the
// registry entries and the video window's size.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const F = require('../lib/system/open-files');
const shellmenu = require('../lib/system/shellmenu');
const all = { audio: true, video: true, playlist: true };

test('a command line: opening files, or something else', () => {
  const here = (f) => /\.\w+$/.test(f);
  assert.deepStrictEqual(F.parse(['Nabbit.exe', '--nabbit-file', 'C:\\a b\\x.FLAC'], here), { files: ['C:\\a b\\x.FLAC'], quit: false });
  assert.deepStrictEqual(F.parse(['Nabbit.exe', '--allow-file-access', '--nabbit-file', 'C:\\x.odd'], here).files, ['C:\\x.odd']);
  assert.deepStrictEqual(F.parse(['Nabbit.exe', 'C:\\x.mkv'], here).files, ['C:\\x.mkv']); // (dropped on Nabbit.exe)
  assert.strictEqual(F.parse(['Nabbit.exe', 'C:\\x.txt'], here), null);
  assert.strictEqual(F.parse(['electron.exe', 'F:\\Apps\\DL'], here), null);
  assert.strictEqual(F.parse(['Nabbit.exe', '--hidden'], here), null);
  assert.strictEqual(F.parse(['Nabbit.exe', '--nabbit-play=now', 'C:\\x.mp3'], here), null); // (the right-click menu's)
  assert.strictEqual(F.parse(['Nabbit.exe', '--nabbit-file', 'C:\\gone.mp3'], () => false), null);
  assert.deepStrictEqual(F.parse(['Nabbit.exe', '--nabbit-file-quit']), { files: [], quit: true });
});
test('the small window or the full app', () => {
  assert.strictEqual(F.wantsSmall({}, ['a.mp3']), true);
  assert.strictEqual(F.wantsSmall({ openFiles: { music: 'full' } }, ['a.mp3']), false);
  assert.strictEqual(F.wantsSmall({ openFiles: { music: 'full' } }, ['a.mp4']), true);
  assert.deepStrictEqual(shellmenu.parseArgs(['Nabbit.exe', '--nabbit-file', 'C:\\a.mp3']), { action: 'play', value: 'now', file: 'C:\\a.mp3' });
  assert.strictEqual(shellmenu.parseArgs(['Nabbit.exe', '--hidden']), null);
});
test('playlists: the files they list, not the web', () => {
  const d = path.resolve('/music');
  assert.deepStrictEqual(F.playlistFiles('\uFEFF#EXTM3U\r\n#EXTINF:1,x\r\na.mp3\r\n\r\nhttps://x.y/z.mp3\r\nsub/b.flac\r\n', d), [path.join(d, 'a.mp3'), path.join(d, 'sub', 'b.flac')]);
  assert.deepStrictEqual(F.playlistFiles('[playlist]\nFile1=a.mp3\nTitle1=A\nLength1=5\nNumberOfEntries=1\nVersion=2\n', d), [path.join(d, 'a.mp3')]);
});
test('the registry: what Nabbit opens', () => {
  const t = F.buildReg({ launch: ['C:\\Program Files\\Nabbit\\Nabbit.exe'], icon: 'C:\\Program Files\\Nabbit\\Nabbit.exe,0', on: { ...all, playlist: false } });
  assert.ok(t.startsWith('Windows Registry Editor Version 5.00\r\n'));
  assert.ok(t.includes('@="\\"C:\\\\Program Files\\\\Nabbit\\\\Nabbit.exe\\" \\"--nabbit-file\\"') || t.includes('@="\\"C:\\\\Program Files\\\\Nabbit\\\\Nabbit.exe\\" --nabbit-file \\"%1\\""'));
  assert.ok(t.includes('"TypeOverlay"="C:\\\\Program Files\\\\Nabbit\\\\Nabbit.exe,0"'));
  assert.ok(F.buildReg({ launch: ['e.exe'], icon: 'F:\\i.ico', on: all }).includes('"TypeOverlay"="F:\\\\i.ico,0"'));
  assert.ok(t.includes('".flac"="Nabbit.Audio"') && t.includes('".mkv"="Nabbit.Video"') && !t.includes('".m3u"='));
  assert.ok(t.includes('"Nabbit.Playlist"=-') && t.includes('[-HKEY_CURRENT_USER\\Software\\Classes\\Nabbit.Playlist]'));
  assert.ok(F.buildReg({ launch: ['x'], icon: 'x', on: { audio: false, video: false, playlist: false } }).includes('"Nabbit"=-'));
});
test('the types Windows opens with Nabbit now', () => {
  const k = 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\';
  const r = F.defaultsFrom([`${k}.mp3\\UserChoice`, '    ProgId    REG_SZ    Nabbit.Audio', '', `${k}.flac\\UserChoice`, '    ProgId    REG_SZ    VLC.flac', '', `${k}.mkv\\UserChoiceLatest\\ProgId`, '    ProgId    REG_SZ    Nabbit.Video'].join('\r\n'));
  assert.deepStrictEqual(r, { audio: ['mp3'], video: ['mkv'], playlist: [] });
});
test('the video window: the video\'s own size, or maximized when it doesn\'t fit', () => {
  const s = { scale: 1, area: { x: 0, y: 0, width: 1920, height: 1040 } }, o = { chrome: 122, min: { width: 560, height: 360 } };
  assert.deepStrictEqual(F.videoWindow({ width: 1280, height: 720 }, s, o), { maximize: false, bounds: { x: 320, y: 99, width: 1280, height: 842 } });
  const big = F.videoWindow({ width: 3840, height: 2160 }, s, o);
  assert.ok(big.maximize && big.bounds.width < 1920 && big.bounds.height <= 1040 * 0.8 + 1);
  assert.strictEqual(F.videoWindow({ width: 1920, height: 1080 }, s, o).maximize, true);
  // (a 150% screen: the video's pixels, not scaled up)
  assert.deepStrictEqual((({ width, height }) => [width, height])(F.videoWindow({ width: 1920, height: 1080 }, { scale: 1.5, area: { x: 0, y: 0, width: 2560, height: 1400 } }, o).bounds), [1280, 842]);
  // (a phone's, on its side; a DVD's pixel shape)
  assert.strictEqual(F.videoWindow({ width: 1280, height: 640, rotate: -90 }, { scale: 1, area: { x: 0, y: 0, width: 2560, height: 1600 } }, o).bounds.height, 1402);
  assert.strictEqual(F.videoWindow({ width: 720, height: 480, sar: '32:27' }, s, o).bounds.width, 853);
  // (its middle kept, but never off the screen)
  assert.deepStrictEqual(F.videoWindow({ width: 1280, height: 720 }, s, { ...o, at: { x: 1500, y: 700, width: 640, height: 400 } }).bounds, { x: 640, y: 198, width: 1280, height: 842 });
});
test('every channel the small window\'s page asks for is answered', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const pre = read('lib/system/open-preload.js'), main = read('lib/system/open-window.js') + read('lib/video/video-main.js');
  for (const m of pre.matchAll(/ipcRenderer\.(invoke|send)\('([^']+)'/g)) assert.ok(main.includes(`ipcMain.${m[1] === 'send' ? 'on' : 'handle'}('${m[2]}'`), m[2]);
  for (const m of pre.matchAll(/ on\('([^']+)'\)/g)) assert.ok(main.includes(`send('${m[1]}'`), m[1]);
  assert.strictEqual(require('../package.json').main, 'start.js');
});
// On Windows: put in for real, read back, and taken out again (names of its own, so a Nabbit here is left alone).
test('Windows takes the registry entries', { skip: process.platform !== 'win32' }, () => {
  const mine = (t) => t.replace(/Nabbit/g, 'NabbitTest').replace(/--NabbitTest/g, '--nabbit'), f = path.join(os.tmpdir(), `open-files-${process.pid}.reg`);
  const put = (on) => { fs.writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(mine(F.buildReg({ launch: ['C:\\Some Folder\\Nabbit.exe'], icon: 'C:\\Some Folder\\Nabbit.exe,0', on })), 'utf16le')])); execFileSync('reg', ['import', f], { stdio: 'pipe' }); };
  const get = (k, v) => { try { return execFileSync('reg', ['query', `HKCU\\Software\\${k}`, ...(v === '' ? ['/ve'] : ['/v', v])], { encoding: 'utf8', stdio: 'pipe' }); } catch { return ''; } };
  try {
    put(all);
    assert.match(get('Classes\\NabbitTest.Audio\\shell\\open\\command', ''), /"C:\\Some Folder\\NabbitTest\.exe" --nabbit-file "%1"/);
    assert.match(get('NabbitTest\\Capabilities\\FileAssociations', '.mkv'), /NabbitTest\.Video/);
    assert.match(get('RegisteredApplications', 'NabbitTest'), /Capabilities/);
    put({ audio: false, video: false, playlist: false });
    assert.strictEqual(get('Classes\\NabbitTest.Audio\\shell\\open\\command', ''), '');
    assert.strictEqual(get('RegisteredApplications', 'NabbitTest'), '');
    assert.strictEqual(get('Classes\\.mp3\\OpenWithProgids', 'NabbitTest.Audio'), '');
  } finally { fs.rmSync(f, { force: true }); }
});

test('what opens each type: yours, another\'s, nothing; and what Nabbit may take', () => {
  const o = F.ownersFrom(['mp3|VLC.mp3||VLC.mp3|C:\\VLC\\vlc.exe|VLC media player', 'm4b|Nabbit.Audio||Nabbit.Audio|C:\\N\\Nabbit.exe|Nabbit', 'm4v|||||', 'mpeg||||C:\\Windows\\system32\\OpenWith.exe|Pick an app', 'ts|||||',
    'ogv||Nabbit.Video|Nabbit.Video|C:\\N\\Nabbit.exe|Nabbit', 'avi|Gone.avi||||', 'wav|||WMP.wav|C:\\wmplayer.exe|Windows Media Player', 'flv|||Nabbit.Video|C:\\N\\Nabbit.exe|Nabbit', 'pls|||||', 'wma|||AppXabc123||', 'ape|||Removed.ape||', 'noise'].join('\r\n'));
  assert.deepStrictEqual(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.state])), { mp3: 'other', m4b: 'mine', m4v: 'free', mpeg: 'free', ts: 'free', ogv: 'mine', avi: 'other', wav: 'other', flv: 'free', pls: 'free', wma: 'other', ape: 'free' });
  assert.strictEqual(o.mp3.app, 'VLC media player');
  assert.deepStrictEqual(F.claimable(o, { ...all, playlist: false }), ['ape', 'm4v', 'flv', 'mpeg']); // (.ts is code too)
  assert.ok(F.buildClaim(['m4v']).includes('[HKEY_CURRENT_USER\\Software\\Classes\\.m4v]\r\n@="Nabbit.Video"'));
  assert.ok(F.buildReg({ launch: ['x'], icon: 'x', on: { ...all, video: false }, claimed: ['ogv', 'mp3'] }).includes('\\.ogv]\r\n@=-'));
  assert.ok(F.COMMON.every((e) => F.kindOf(`x.${e}`)));
});
// On Windows: a type nothing opens is taken, Windows agrees, and it's given back. (On GitHub's machine only: these are the real names.)
test('Windows: a type nothing opens, taken and given back', { skip: process.platform !== 'win32' || !process.env.CI, timeout: 120000 }, () => {
  const f = path.join(os.tmpdir(), `open-claim-${process.pid}.reg`), exe = process.execPath;
  const put = (t) => { fs.writeFileSync(f, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')])); execFileSync('reg', ['import', f], { stdio: 'pipe' }); };
  const ask = (tell = '') => { const t = Date.now(), out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', F.ASK], { encoding: 'utf8', env: { ...process.env, NABBIT_EXTS: Object.values(F.TYPES).flat().join(','), NABBIT_TELL: tell } }); console.log(`asked in ${Date.now() - t} ms`); return [F.ownersFrom(out), out]; };
  try {
    console.log(`before: ${ask()[1].split(/\r?\n/).join(' ; ')}`);
    put(F.buildReg({ launch: [exe], icon: exe, on: all }));
    const [o, raw] = ask(), free = F.claimable(o, all);
    console.log(`registered: ${raw.split(/\r?\n/).join(' ; ')}`);
    assert.strictEqual(Object.keys(o).length, Object.values(F.TYPES).flat().length);
    assert.ok(free.length, 'something free');
    if (/^mp3\|WMP11/m.test(raw)) { assert.match(o.mp3.app, /Media Player/i); assert.strictEqual(o.aiff.state, 'other'); }
    put(F.buildClaim(free));
    const [now, raw2] = ask('1');
    console.log(`taken: ${free.join(' ')}`);
    for (const e of free) { assert.strictEqual(now[e].state, 'mine', e); assert.ok(raw2.toLowerCase().includes(`${e}||nabbit.${F.kindOf(`x.${e}`)}|nabbit.${F.kindOf(`x.${e}`)}|${exe.toLowerCase()}|`), `${e}: Windows opens it with it`); }
    put(F.buildReg({ launch: [exe], icon: exe, on: { audio: false, video: false, playlist: false }, claimed: free }));
    const [after] = ask('1');
    for (const e of free) assert.notStrictEqual(after[e].state, 'mine', e);
  } finally { fs.rmSync(f, { force: true }); }
});
// On Windows: the window itself, with real files (a song, others in its place, a small and a huge video).
test('the small window opens, swaps files and closes', { skip: process.platform !== 'win32' && !process.env.NABBIT_TEST_WINDOW, timeout: 120000 }, async () => {
  const { spawn } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit open ')), ff = require('ffmpeg-static'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const make = (name, ...args) => { const f = path.join(dir, name); execFileSync(ff, ['-v', 'error', '-y', ...args, f]); return f; };
  const tone = ['-f', 'lavfi', '-i', 'sine=d=30'], pic = (s) => ['-f', 'lavfi', '-i', `testsrc2=s=${s}:r=10:d=8`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
  const a = make('1 söng.flac', ...tone), b = make('2 two.mp3', ...tone), v = make('small.mp4', ...pic('480x270')), big = make('big.mkv', ...pic('3840x2160'));
  const args = [path.join(__dirname, '..'), `--user-data-dir=${path.join(dir, 'data')}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
  const go = (...x) => spawn(require('electron'), [...args, ...x], { env: { ...process.env, NABBIT_OPEN_TRACE: '1' }, stdio: 'ignore' });
  const logFile = path.join(dir, 'data', 'open-window', 'log.txt'), lines = () => { try { return fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\[[^\]]*\] /, '')); } catch { return []; } };
  const until = async (re, from = 0) => { for (let i = 0; i < 300; i++) { const l = lines().slice(from).find((x) => re.test(x)); if (l) return l; await wait(100); } throw new Error(`never: ${re}\n${lines().join('\n')}`); };
  const first = go('--nabbit-file', a);
  const ended = new Promise((r) => first.on('exit', r));
  try {
    console.log(await until(/^shown audio 1 söng\.flac .*list 1/));
    console.log(await until(/^sound through the effects/)); // (the meter, the oscilloscope, the effects)
    await wait(1200);
    go('--nabbit-file', b); console.log(await until(/^shown audio 2 two\.mp3 .*list 1/)); await wait(1200);
    go('--nabbit-file', v); console.log(await until(/^shown video small\.mp4 (?!.*maximized)/)); await wait(1200);
    go('--nabbit-file', big); console.log(await until(/^shown video big\.mkv .*maximized/)); await wait(1200);
    let n = lines().length;
    go('--nabbit-file', v); console.log(await until(/^shown video small\.mp4 .*maximized/, n)); await wait(1200); // (stays maximized)
    n = lines().length;
    go('--nabbit-file', a); console.log(await until(/^shown audio 1 söng\.flac (?!.*maximized)/, n));
    assert.deepStrictEqual(lines().filter((l) => !/^(shown|sound through|plays) /.test(l)), []);
  } finally {
    go('--nabbit-file-quit');
    const code = await Promise.race([ended, wait(8000).then(() => 'still open')]);
    if (code === 'still open') first.kill();
    await wait(500);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* let go of later */ }
    assert.strictEqual(code, 0);
  }
});
// On Windows: one of each kind of file really plays there (its own player and its own ffmpeg).
test('every kind of file plays in the small window', { skip: process.platform !== 'win32' && !process.env.NABBIT_TEST_WINDOW, timeout: 240000 }, async () => {
  const { spawn } = require('child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit kinds ')), ff = require('ffmpeg-static'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const snd = ['-f', 'lavfi', '-i', 'sine=d=6'], pic = ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=15:d=6', ...snd, '-pix_fmt', 'yuv420p'], x264 = ['-c:v', 'libx264', '-preset', 'ultrafast'];
  const kinds = {
    'a.mp3': snd, 'a.flac': snd, 'a.wav': snd, 'a.ogg': [...snd, '-c:a', 'libvorbis'], 'a.opus': [...snd, '-c:a', 'libopus'], 'aac.m4a': [...snd, '-c:a', 'aac'], 'a.aac': [...snd, '-c:a', 'aac'],
    'alac.m4a': [...snd, '-c:a', 'alac'], 'a.aiff': snd, 'a.wv': [...snd, '-c:a', 'wavpack'], 'a.wma': [...snd, '-c:a', 'wmav2'], '#1 100% sure & (it\'s) 日本.mp3': snd,
    'v.mp4': [...pic, ...x264], 'v.mkv': [...pic, ...x264, '-c:a', 'ac3'], 'v.webm': [...pic, '-c:v', 'libvpx', '-deadline', 'realtime', '-c:a', 'libvorbis'], 'v.mov': [...pic, ...x264], 'v.avi': [...pic, '-c:v', 'mpeg4', '-c:a', 'mp3'],
    'v.wmv': [...pic, '-c:v', 'wmv2', '-c:a', 'wmav2'], 'v.flv': [...pic, ...x264, '-c:a', 'aac'], 'v.mpg': [...pic, '-r', '25', '-c:v', 'mpeg2video', '-c:a', 'mp2'], ...(process.platform === 'win32' ? { 'v.ts': [...pic, ...x264, '-c:a', 'aac'] } : {}), // (Linux's ffmpeg-static crashes on .ts)
  };
  for (const [n, a] of Object.entries(kinds)) execFileSync(ff, ['-v', 'error', '-y', ...a, path.join(dir, n)]);
  const args = [path.join(__dirname, '..'), `--user-data-dir=${path.join(dir, 'data')}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
  const go = (...x) => spawn(require('electron'), [...args, ...x], { env: { ...process.env, NABBIT_OPEN_TRACE: '1' }, stdio: 'ignore' });
  const lines = () => { try { return fs.readFileSync(path.join(dir, 'data', 'open-window', 'log.txt'), 'utf8').split('\n').map((l) => l.replace(/^\[[^\]]*\] /, '')); } catch { return []; } };
  const bad = [];
  const first = go('--nabbit-file', path.join(dir, 'a.mp3')), ended = new Promise((r) => first.on('exit', r));
  try {
    for (const n of Object.keys(kinds)) {
      if (n !== 'a.mp3') { await wait(700); go('--nabbit-file', path.join(dir, n)); }
      let l = null;
      for (let i = 0; i < 100 && !l; i++) { await wait(100); l = lines().find((x) => x.startsWith(`plays ${n} `) || x.startsWith(`fails ${n} `)); }
      if (!l || l.startsWith('fails')) { bad.push(l || `nothing from ${n}`); console.log(lines().slice(-12).join('\n')); try { console.log(fs.readFileSync(path.join(dir, 'data', 'open-window', 'video-player-log.txt'), 'utf8').split('\n').slice(-6).join('\n')); } catch { /* none */ } }
      console.log(l || `nothing from ${n}`);
    }
    assert.deepStrictEqual(bad, []);
  } finally {
    go('--nabbit-file-quit');
    await Promise.race([ended, wait(8000).then(() => first.kill())]);
    await wait(500);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* let go of later */ }
  }
});
