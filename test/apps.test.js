// Nabbit's apps (apps.js): the list, GitHub's release and its checksum, the zip's file names, and installing,
// updating and removing one, with stand-ins for GitHub and for Windows' own programs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const A = require('../lib/system/apps.js');
const { pack } = require('../lib/system/theme-pack.js');

const CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'catalog.json'), 'utf8'));
const BUNDLE = 'Nabbit Streamtap.vst3';
const pluginZip = (v = '1.0.0', extra = []) => pack([
  { name: `${BUNDLE}/Contents/x86_64-win/${BUNDLE}`, data: Buffer.from(`dll ${v}`) },
  { name: `${BUNDLE}/Contents/Resources/moduleinfo.json`, data: Buffer.from(`{\n  "Name": "Nabbit Streamtap",\n  "Version": "${v}",\n  "Factory Info": { },\n}`) },
  { name: 'README.md', data: Buffer.from('read me') }, ...extra]);

test('apps: the list that ships is valid; others\' repositories, bad names and unknown kinds are left out', () => {
  const list = A.readCatalog(CATALOG);
  assert.deepStrictEqual(list.map((a) => a.id), CATALOG.apps.map((a) => a.id));
  assert.strictEqual(list[0].bundle, BUNDLE);
  const ok = CATALOG.apps[0];
  for (const bad of [{ repo: 'someone/Nabbit-Streamtap' }, { repo: 'N0lSES/../x' }, { bundle: '..\\..\\x.vst3' }, { bundle: 'x.dll' }, { asset: '../x.zip' }, { kind: 'driver' }, { id: 'Bad Id' }, { kind: 'portable', exe: 'a/b.exe' }]) assert.deepStrictEqual(A.readCatalog({ apps: [{ ...ok, ...bad }] }), [], JSON.stringify(bad));
  assert.strictEqual(A.readCatalog({ apps: [{ ...ok, picture: 'https://evil.example/x.png' }] })[0].picture, '');
  assert.deepStrictEqual(A.readCatalog(null), []);
});

test('apps: a release: its version, its zip from the app\'s own repository, GitHub\'s checksum', () => {
  const app = A.readCatalog(CATALOG)[0];
  const as = (o) => ({ tag_name: 'v1.2.0', assets: [{ name: app.asset, size: 5, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: `https://github.com/n0lses/nabbit-streamtap/releases/download/v1.2.0/${app.asset}`, ...o }] });
  const r = A.readRelease(as({}), app);
  assert.deepStrictEqual([r.version, r.sha256], ['1.2.0', 'a'.repeat(64)]);
  assert.strictEqual(A.readRelease(as({ digest: null }), app).sha256, '');
  assert.strictEqual(A.readRelease(as({ browser_download_url: 'https://github.com/evil/x/releases/download/v1/x.zip' }), app), null);
  assert.strictEqual(A.readRelease({ ...as({}), prerelease: true }, app), null);
  assert.strictEqual(A.readRelease({ tag_name: 'v1.0.0', assets: [] }, app), null);
});

test('apps: only the plug-in\'s folder is taken from the zip; a name that leads elsewhere stops it', () => {
  const app = A.readCatalog(CATALOG)[0];
  assert.deepStrictEqual(A.filesFrom(pluginZip(), app).map((f) => f.name), [`Contents/x86_64-win/${BUNDLE}`, 'Contents/Resources/moduleinfo.json']);
  for (const n of [`${BUNDLE}/../../evil.dll`, '/abs.txt', 'C:/x.txt', `${BUNDLE}\\..\\x`]) assert.throws(() => A.filesFrom(pluginZip('1.0.0', [{ name: n, data: Buffer.from('x') }]), app), /isn't allowed/, n);
  assert.throws(() => A.filesFrom(pack([{ name: 'README.md', data: Buffer.from('x') }]), app), /isn't in the download/);
});

test('apps: Streamtap\'s device.txt: read, changed with its notes kept, back to automatic', () => {
  const t = '\uFEFF# notes\r\n#   Voicemeeter AUX Input\r\n\r\n  CABLE Input  \r\n';
  assert.strictEqual(A.deviceIn(t), 'CABLE Input');
  const u = A.withDevice(t, 'Speakers (Realtek)\nx');
  assert.strictEqual(u, '# notes\r\n#   Voicemeeter AUX Input\r\nSpeakers (Realtek) x\r\n');
  assert.strictEqual(A.deviceIn(A.withDevice(u, '')), '');
  assert.strictEqual(A.deviceIn(A.withDevice('', 'default')), 'default');
  assert.ok(A.withDevice('', 'default').startsWith('#'));
  assert.throws(() => A.withDevice('', '# x'));
});

test('apps: which programs have it open; running something as administrator, quoted', () => {
  assert.deepStrictEqual(A.programsIn('"FL64.exe","1234","Nabbit Streamtap.vst3"\r\n"FL64.exe","99","x"\r\n"Ableton Live.exe","5","x"\r\n'), ['FL64.exe', 'Ableton Live.exe']);
  assert.deepStrictEqual(A.programsIn('INFO: No tasks are running which match the specified criteria.'), []);
  const a = A.elevated('C:\\W\\robocopy.exe', '"C:\\Users\\O\'Neil\\a" "C:\\P F\\b" /MIR');
  const s = Buffer.from(a[a.length - 1], 'base64').toString('utf16le');
  assert.ok(s.includes("-ArgumentList '\"C:\\Users\\O''Neil\\a\" \"C:\\P F\\b\" /MIR' -Verb RunAs"), s);
});

// A pretend PC: GitHub's answers, and tasklist / PowerShell (what it would run as administrator is done here).
function pc(t, { zip = pluginZip(), digest, catalog = CATALOG, version = '1.0.0' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-apps-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const w = { zip, version, digest, open: [], refuse: false, ran: [], said: [], dir, handlers: {}, offline: false };
  for (const d of ['ud', 'tmp', 'common', 'local', 'roaming']) fs.mkdirSync(path.join(dir, d));
  const body = async function* () { yield w.zip.subarray(0, 40); yield w.zip.subarray(40); };
  w.load = () => A.setup({
    platform: 'win32', env: { SystemRoot: 'C:\\Windows', CommonProgramW6432: path.join(dir, 'common'), LOCALAPPDATA: path.join(dir, 'local'), APPDATA: path.join(dir, 'roaming') },
    app: { getPath: (n) => path.join(dir, n === 'temp' ? 'tmp' : 'ud'), getVersion: () => '0.9.0' }, shell: { openPath: async (p) => { w.opened = p; return ''; } },
    ipcMain: { handle: (n, f) => { w.handlers[n] = f; } }, send: (_c, d) => w.said.push(d.text),
    net: { fetch: async (url) => {
      if (w.offline) throw new Error('offline');
      if (url.includes('raw.githubusercontent')) return { ok: true, json: async () => catalog };
      if (url.includes('api.github.com')) { const a = catalog.apps[0]; return { ok: true, json: async () => ({ tag_name: `v${w.version}`, assets: [{ name: a.asset, size: w.zip.length, digest: w.digest === undefined ? `sha256:${crypto.createHash('sha256').update(w.zip).digest('hex')}` : w.digest, browser_download_url: `https://github.com/${a.repo}/releases/download/v${w.version}/${a.asset}` }] }) }; }
      return { ok: true, body: body() };
    } },
    execFile: (file, args, _o, cb) => {
      if (/tasklist/.test(file)) return cb(null, w.open.map((n) => `"${n}","1","x"`).join('\r\n'));
      const s = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
      w.ran.push(s);
      if (w.refuse) return cb(Object.assign(new Error('x'), { code: 1223 }), '');
      const q = [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      if (/robocopy/.test(s)) { fs.rmSync(q[1], { recursive: true, force: true }); fs.cpSync(q[0], q[1], { recursive: true }); return cb(Object.assign(new Error('copied'), { code: 1 }), ''); }
      fs.rmSync(q[0], { recursive: true, force: true });
      return cb(null, '');
    },
  });
  w.load();
  w.call = (n, ...a) => w.handlers[n](null, ...a);
  return w;
}

test('apps: install, notice an update, update, remove', async (t) => {
  const w = pc(t);
  let [a] = await w.call('apps-list');
  assert.deepStrictEqual([a.installed, a.latest, a.update], [false, '1.0.0', false]);
  a = await w.call('apps-install', 'streamtap');
  assert.deepStrictEqual([a.installed, a.version, a.update, a.busy], [true, '1.0.0', false, '']);
  const home = path.join(w.dir, 'common', 'VST3', BUNDLE);
  assert.strictEqual(fs.readFileSync(path.join(home, 'Contents', 'x86_64-win', BUNDLE), 'utf8'), 'dll 1.0.0');
  assert.deepStrictEqual(fs.readdirSync(path.join(w.dir, 'tmp')), [], 'nothing left in temp');
  assert.ok(w.said.some((s) => /permission/.test(s)));
  w.version = '1.1.0'; w.zip = pluginZip('1.1.0');
  [a] = await w.call('apps-list', { force: true });
  assert.deepStrictEqual([a.version, a.latest, a.update], ['1.0.0', '1.1.0', true]);
  a = await w.call('apps-install', 'streamtap');
  assert.deepStrictEqual([a.version, a.update], ['1.1.0', false]);
  // (after a restart, too)
  w.load();
  assert.strictEqual((await w.call('apps-list'))[0].version, '1.1.0');
  a = await w.call('apps-remove', 'streamtap');
  assert.strictEqual(a.installed, false);
  assert.ok(!fs.existsSync(home));
});

test('apps: nothing is installed when the DAW is open, you say no, or the checksum is wrong or missing', async (t) => {
  const w = pc(t);
  const home = path.join(w.dir, 'common', 'VST3', BUNDLE);
  w.open = ['FL64.exe'];
  await assert.rejects(w.call('apps-install', 'streamtap'), /FL64\.exe is using Nabbit Streamtap/);
  w.open = []; w.refuse = true;
  await assert.rejects(w.call('apps-install', 'streamtap'), /needs your permission/);
  w.refuse = false; w.digest = `sha256:${'0'.repeat(64)}`;
  await assert.rejects(w.call('apps-install', 'streamtap'), /doesn't match/);
  w.digest = null;
  await assert.rejects(w.call('apps-install', 'streamtap'), /checksum/);
  await assert.rejects(w.call('apps-install', 'other'), /isn't in the list/);
  assert.ok(!fs.existsSync(home));
  assert.strictEqual((await w.call('apps-list'))[0].busy, '');
});

test('apps: offline, the list that came with Nabbit; one copied in by hand is recognised', async (t) => {
  const w = pc(t);
  w.offline = true;
  const r = path.join(w.dir, 'common', 'VST3', BUNDLE, 'Contents', 'Resources');
  fs.mkdirSync(r, { recursive: true });
  fs.writeFileSync(path.join(r, 'moduleinfo.json'), '{ "Version": "0.9.0", }');
  const [a] = await w.call('apps-list');
  assert.deepStrictEqual([a.id, a.installed, a.version, a.latest], ['streamtap', true, '0.9.0', '']);
  assert.match(a.error, /can't be reached/);
});

test('apps: a portable one installs without permission, opens, and is removed', async (t) => {
  const cat = { apps: [{ id: 'thing', name: 'Thing', repo: 'N0lSES/Nabbit-Thing', kind: 'portable', asset: 'thing.zip', exe: 'Thing.exe' }] };
  const w = pc(t, { catalog: cat, zip: pack([{ name: 'Thing.exe', data: Buffer.from('x') }, { name: 'data/a.txt', data: Buffer.from('y') }]) });
  const a = await w.call('apps-install', 'thing');
  assert.deepStrictEqual([a.installed, a.canOpen, w.ran.length], [true, true, 0]);
  await w.call('apps-open', 'thing');
  assert.strictEqual(w.opened, path.join(w.dir, 'local', 'Nabbit Apps', 'thing', 'Thing.exe'));
  assert.strictEqual((await w.call('apps-remove', 'thing')).installed, false);
});

test('apps: Streamtap\'s panel: its status only counts while a DAW has it open', async (t) => {
  const w = pc(t);
  await w.call('apps-install', 'streamtap');
  await w.call('apps-streamtap-device', 'CABLE Input (VB-Audio Virtual Cable)');
  fs.writeFileSync(path.join(w.dir, 'roaming', 'Nabbit', 'Streamtap', 'status.txt'), 'Playing to: CABLE Input (48000 Hz, about 40 ms delay)\r\n');
  assert.deepStrictEqual(await w.call('apps-streamtap'), { device: 'CABLE Input (VB-Audio Virtual Cable)', hosts: [], status: '' });
  w.open = ['FL64.exe'];
  assert.match((await w.call('apps-streamtap')).status, /^Playing to/);
});

test('apps: one with its own itch.io page: only matt_404\'s pages, shown without asking GitHub, never installed from here', async (t) => {
  const link = CATALOG.apps.find((a) => a.kind === 'link');
  for (const page of ['https://evil.example/x', 'https://someone.itch.io/x', 'http://matt-404.itch.io/x', 'https://matt-404.itch.io.evil.example/x', 'javascript:alert(1)', '']) assert.deepStrictEqual(A.readCatalog({ apps: [{ ...link, page }] }), [], page);
  const w = pc(t);
  const a = (await w.call('apps-list')).find((x) => x.id === link.id);
  assert.deepStrictEqual([a.page, a.installed, a.update, a.error, a.supported], [link.page, false, false, '', true]);
  assert.ok(a.picture);
  await assert.rejects(w.call('apps-install', link.id), /own page/);
  await assert.rejects(w.call('apps-remove', link.id), /own page/);
});

test('apps: a program kept in Nabbit\'s own repository: its own release, by tag', () => {
  const a = A.readCatalog(CATALOG).find((x) => x.id === 'nabbit-bot');
  assert.strictEqual(a.kind, 'program');
  const as = { tag_name: a.release, assets: [{ name: a.asset, size: 5, digest: `sha256:${'a'.repeat(64)}`, browser_download_url: `https://github.com/N0lSES/Nabbit/releases/download/${a.release}/${a.asset}` }] };
  assert.strictEqual(A.readRelease(as, a).version, a.release.replace('bot-v', ''));
  assert.strictEqual(A.readRelease({ ...as, tag_name: 'v0.9.0' }, a), null); // (Nabbit itself)
  assert.strictEqual(require('../nabbit-bot/package.json').version, a.release.replace('bot-v', ''));
  assert.deepStrictEqual(A.readCatalog({ apps: [{ ...CATALOG.apps.find((x) => x.id === 'nabbit-bot'), release: '../x' }] }), []);
  // zipped smaller, it unpacks the same
  const files = A.filesFrom(pack([{ name: a.exe, data: Buffer.alloc(9000, 'MZ'), deflate: true }]), a);
  assert.strictEqual(files[0].data.length, 9000);
});
