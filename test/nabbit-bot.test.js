// Nabbit Bot (nabbit-bot/): one of the two on Discord at a time, what it answers while Nabbit's closed, requests
// kept and handed over; and the program itself, run, with Nabbit's end (bot-keeper.js) talking to it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { createBrain, QUIET } = require('../nabbit-bot/brain.js');
const { createKeeper, readLink } = require('../lib/social/bot-keeper.js');
const D = require('../lib/social/discord-bot.js');

const TOKEN = `${Buffer.from('123456789012345678').toString('base64').replace(/=+$/, '')}.GaBcDe.${'x'.repeat(38)}`;
const HELLO = { token: TOKEN, owner: 'Matt', version: '1.0.0', requests: 'ask', last: { title: 'Ember *Road*', artist: 'The Hollow', album: 'A', at: 5000 }, exe: { file: '/x/Nabbit.exe', args: [] },
  cards: { G: { ch: '11', msg: '22' } }, servers: { G: { roleId: '7' } }, done: { id: 'B', v: 1 }, recap: { description: 'week' }, commands: [{ name: 'np' }] };
function rig(more = {}) {
  let t = 1e6, token = '', kept = {};
  const bots = [], opened = [], rests = [];
  const brain = createBrain({
    now: () => t, getToken: async () => token, setToken: async (x) => { token = x; }, store: { get: () => kept, set: (p) => { kept = { ...kept, ...p }; } },
    openNabbit: async (e) => { opened.push(e.file); return true; },
    createBot: (deps) => { const b = { deps, on: true, id: 'B', presence() {}, async start() { deps.onStatus({ state: 'online', bot: { name: 'Matt\'s Nabbit' }, guilds: [{}] }); }, stop() { b.on = false; }, rest: { req: async (...a) => { rests.push(a); } } }; bots.push(b); return b; }, ...more });
  const press = async (name, o = {}) => { const said = []; await brain.handlers[name]({ it: {}, user: { id: o.id || 'U', username: 'Sam' }, isOwner: !!o.owner, options: o.options || {}, fields: o.fields || {}, hook: { appId: 'A', token: 'T' }, reply: async (x) => { said.push(typeof x === 'string' ? x : x.embeds[0].description || ''); }, modal: async () => { said.push('form'); } }); return said[0]; };
  return { brain, bots, opened, rests, press, get kept() { return kept; }, get token() { return token; }, wait: (ms) => { t += ms; } };
}

test('nabbit bot: never both online: off while Nabbit says hello, on at its bye or its silence, off when turned off', async () => {
  const r = rig();
  await r.brain.tick();
  assert.strictEqual(r.bots.length, 0); // no token yet
  await r.brain.hello(HELLO);
  await r.brain.tick();
  assert.deepStrictEqual([r.bots.length, r.token], [0, TOKEN]);
  await r.brain.bye({}); await r.brain.settle();
  assert.strictEqual(r.bots.length, 1);
  assert.strictEqual(r.bots[0].deps.asIs, true); // (Nabbit set it up: left as it is)
  assert.strictEqual(r.bots[0].deps.commands[0].name, 'np');
  assert.strictEqual((await r.brain.state()).state, 'online');
  await r.brain.hello(HELLO);
  assert.strictEqual(r.bots[0].on, false);
  // Nabbit gone without a bye
  for (let k = 0; k * 5000 <= QUIET; k++) { r.wait(5000); await r.brain.tick(); }
  assert.strictEqual(r.bots.length, 2);
  // Off in Nabbit: off here too
  await r.brain.hello({ ...HELLO, off: true }); await r.brain.bye({}); await r.brain.settle();
  assert.strictEqual(r.bots.length, 2);
  assert.strictEqual(r.bots[1].on, false);
});

test('nabbit bot: after the PC slept, Nabbit gets time to say hello again', async () => {
  const r = rig();
  await r.brain.hello(HELLO); await r.brain.tick();
  r.wait(3600e3); await r.brain.tick();
  assert.strictEqual(r.bots.length, 0);
  for (let k = 0; k * 5000 <= QUIET; k++) { r.wait(5000); await r.brain.tick(); }
  assert.strictEqual(r.bots.length, 1);
});

test('nabbit bot: no internet at first: tried again after a minute; a wrong token is not', async () => {
  for (const [error, tries] of [['Couldn\'t reach Discord (x)', 2], ['bad-token', 1]]) {
    let n = 0;
    const r = rig({ createBot: (d) => { n++; return { async start() { d.onStatus({ state: 'error', error }); }, stop() {} }; } });
    await r.brain.setToken(TOKEN);
    r.wait(5000); await r.brain.tick();
    assert.strictEqual(n, 1);
    r.wait(61000); await r.brain.tick();
    assert.strictEqual(n, tries, error);
  }
});

test('nabbit bot: what it answers while Nabbit is closed', async () => {
  const r = rig();
  await r.brain.hello(HELLO); await r.brain.bye({}); await r.brain.settle();
  assert.match(await r.press('nabbit'), /closed\.\n\nLast played: \*\*Ember \\\*Road\\\*\*\* — The Hollow/);
  assert.match(await r.press('np', { owner: true }), /Ember/);
  assert.strictEqual(await r.press('recap', { owner: true }), 'week');
  for (const c of ['skip', 'queue', 'lyrics', 'ctl', 'plplay']) { assert.match(await r.press(c, { owner: true }), /closed right now/, c); assert.match(await r.press(c), /^Only Matt/, c); }
  // /play opens Nabbit, for its owner only
  assert.match(await r.press('play', { options: { song: 'x' } }), /^Only Matt/);
  assert.deepStrictEqual(r.opened, []);
  assert.match(await r.press('play', { owner: true, options: { song: 'Creep' } }), /Opening Nabbit to play “Creep”/);
  assert.deepStrictEqual(r.opened, ['/x/Nabbit.exe']);
  assert.strictEqual((await r.brain.hello({ ...HELLO, ready: false })).play, null); // (still starting)
  assert.strictEqual((await r.brain.hello({ ...HELLO, ready: true })).play.q, 'Creep');
  assert.strictEqual((await r.brain.hello({ ...HELLO, ready: true })).play, null); // once
  // Not sharing what you play: not said
  await r.brain.hello({ ...HELLO, hidden: true });
  assert.doesNotMatch(await r.press('nabbit'), /Ember/);
  // A newly let-in Nabbit still gets its role
  r.bots[0].deps.onEvent('GUILD_MEMBER_ADD', { guild_id: 'G', user: { id: 'N', bot: true } });
  assert.deepStrictEqual(r.rests.at(-1), ['PUT', '/guilds/G/members/N/roles/7']);
});

test('nabbit bot: song requests: one a minute each, ten at most, kept until Nabbit has them', async () => {
  const r = rig();
  await r.brain.hello(HELLO); await r.brain.bye({});
  assert.strictEqual(await r.press('req'), 'form');
  assert.match(await r.press('reqform', { fields: { q: '  Creep  ' } }), /Kept “Creep”/);
  assert.match(await r.press('req'), /One request a minute/);
  for (let k = 0; k < 12; k++) await r.press('reqform', { id: `U${k}`, fields: { q: `Song ${k}` } });
  assert.strictEqual(r.kept.asked.length, 10);
  assert.match(await r.press('req', { id: 'Z' }), /a lot of requests/);
  const { asked } = await r.brain.hello({ ...HELLO, ready: true });
  assert.strictEqual(asked.length, 10);
  assert.strictEqual((await r.brain.hello({ ...HELLO, ready: true, got: asked.map((x) => x.id) })).asked.length, 0);
  await r.brain.hello({ ...HELLO, requests: 'off' });
  assert.match(await r.press('req', { id: 'Z' }), /Requests are off/);
});

test('discord bot: asIs leaves a bot as Nabbit set it up', async () => {
  const calls = [];
  const bot = D.createBot({ token: 'T', asIs: true, owner: 'X', WebSocket: class { close() {} }, handlers: {}, nabbitGuild: 'N',
    fetch: async (u, o) => { calls.push([(o && o.method) || 'GET', String(u).replace(D.API, '')]); return { ok: true, status: 200, headers: new Map(), json: async () => ({ id: 'B', flags: 0, owner: { id: 'U' } }), text: async () => '{"id":"B","flags":0,"owner":{"id":"U"}}' }; } });
  await bot.start(); bot.stop();
  assert.deepStrictEqual(calls.filter((c) => c[0] === 'PATCH'), []);
});

test('nabbit bot: the program: Nabbit\'s end finds it, hands over, is let in with its key only, and closes it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-'));
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'nabbit-bot', 'main.js'), '--quiet'], { env: { ...process.env, NABBIT_BOT_DIR: dir, NABBIT_BOT_NO_PAGE: '1', NABBIT_BOT_WAIT: '60000' }, stdio: 'ignore' });
  const closed = new Promise((r) => p.on('close', r));
  try {
    let l = null;
    for (let k = 0; k < 100 && !l; k++) { await new Promise((r) => setTimeout(r, 100)); l = readLink(path.join(dir, 'link.json')); }
    assert.ok(l, 'it says where it is');
    const url = `http://127.0.0.1:${l.port}`;
    assert.match(await (await fetch(url)).text(), /Nabbit Bot/);
    assert.strictEqual((await fetch(`${url}/icon.png`)).headers.get('content-type'), 'image/png');
    assert.strictEqual((await fetch(`${url}/api/state`, { method: 'POST' })).status, 403);
    assert.strictEqual((await fetch(`http://localhost:${l.port}/`).catch(() => ({ status: 403 }))).status, 403); // (only by its address)
    const asked = [];
    const k = createKeeper({ dir, fetch, ready: () => true, about: async () => (process.platform === 'win32' ? { ...HELLO, token: '' } : HELLO), onAsked: (x) => asked.push(...x), onPlay() {} });
    await k.hello();
    assert.strictEqual(k.there, true);
    const state = async () => (await fetch(`${url}/api/state`, { method: 'POST', headers: { 'X-Nabbit-Bot': l.key } })).json();
    const s = await state();
    assert.deepStrictEqual([s.nabbitOpen, s.owner, s.state], [true, 'Matt', 'off']);
    assert.ok(!JSON.stringify(s).includes(TOKEN)); // (never shown)
    await k.quit(true);
    await closed;
    assert.strictEqual(fs.existsSync(path.join(dir, 'link.json')), false);
    assert.strictEqual(k.running(), false);
    await k.hello(); // (nothing there: nothing happens)
    assert.ok(!fs.readFileSync(path.join(dir, 'log.txt'), 'utf8').includes(TOKEN));
  } finally { p.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('nabbit bot: packed as one script that runs by itself, with no console window', () => {
  const { bundle, noConsole } = require('../nabbit-bot/build.js');
  const s = bundle();
  assert.ok(!/require\('\./.test(s));
  assert.doesNotThrow(() => new Function('require', 'process', s)); // eslint-disable-line no-new-func
  const b = Buffer.alloc(512); b.writeUInt32LE(128, 0x3c); b.write('PE\0\0', 128, 'latin1'); b.writeUInt16LE(3, 128 + 92);
  assert.strictEqual(noConsole(b).readUInt16LE(128 + 92), 2);
  assert.throws(() => noConsole(Buffer.alloc(512)));
});
