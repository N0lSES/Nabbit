'use strict';
// The built Nabbit Bot.exe, tried on Windows (GitHub, after building it): starts with no window, takes a token and
// has Windows encrypt it, starts with Windows, a second one leaves the first alone, and it closes.
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawn, spawnSync, execFileSync } = require('child_process');

const exe = path.join(__dirname, '..', 'dist-bot', 'Nabbit Bot.exe'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-'));
const env = { ...process.env, NABBIT_BOT_DIR: dir, NABBIT_BOT_NO_PAGE: '1' };
const TOKEN = `${Buffer.from('123456789012345678').toString('base64')}.GaBcDe.${'x'.repeat(38)}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const start = async () => {
  const p = spawn(exe, ['--quiet'], { env, stdio: 'ignore' });
  for (let k = 0; k < 100 && !fs.existsSync(path.join(dir, 'link.json')); k++) await wait(200);
  const l = JSON.parse(fs.readFileSync(path.join(dir, 'link.json'), 'utf8'));
  return { p, l, closed: new Promise((r) => p.on('close', r)), api: async (what, body = {}) => (await fetch(`http://127.0.0.1:${l.port}/api/${what}`, { method: 'POST', headers: { 'X-Nabbit-Bot': l.key }, body: JSON.stringify(body) })).json() };
};
(async () => {
  let a = await start();
  assert.match(await (await fetch(`http://127.0.0.1:${a.l.port}/`)).text(), /Nabbit Bot/);
  let s = await a.api('set', { on: false, token: TOKEN, autostart: true });
  assert.deepStrictEqual([s.hasToken, s.autostart, s.windows], [true, true, true]);
  assert.ok(execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'Nabbit Bot']).toString().includes(`"${exe}" --quiet`));
  const kept = fs.readFileSync(path.join(dir, 'token.bin'), 'utf8');
  assert.ok(kept.length > 100 && !kept.includes(TOKEN) && !Buffer.from(kept, 'base64').includes(TOKEN));
  assert.strictEqual(spawnSync(exe, ['--quiet'], { env, timeout: 20000 }).status, 0); // (a second one: closes by itself)
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'link.json'), 'utf8')).pid, a.l.pid);
  await a.api('quit'); await a.closed;
  // Started again: the token's still there, and can be read
  a = await start();
  s = await a.api('state');
  assert.deepStrictEqual([s.hasToken, s.on], [true, false]);
  await a.api('quit', { forget: true }); await a.closed;
  assert.strictEqual(spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'Nabbit Bot']).status, 1);
  console.log('Nabbit Bot.exe works.\n' + fs.readFileSync(path.join(dir, 'log.txt'), 'utf8'));
  process.exit(0);
})().catch((e) => { console.error(e); try { console.error(fs.readFileSync(path.join(dir, 'log.txt'), 'utf8')); } catch { /* none */ } process.exit(1); });
