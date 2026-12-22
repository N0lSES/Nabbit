'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../lib/social/discord-bot');

// A fake gateway socket: records what Nabbit sends; the test plays Discord.
function fakeWs() {
  const made = [];
  class WS {
    constructor(url) { this.url = url; this.readyState = 1; this.sent = []; made.push(this); }
    send(x) { this.sent.push(JSON.parse(x)); }
    close(code) { this.readyState = 3; if (this.onclose) this.onclose({ code }); }
    feed(p) { this.onmessage({ data: JSON.stringify(p) }); }
  }
  return { WS, made };
}
// Timers you step by hand.
function fakeTimers() {
  let id = 0; const q = new Map();
  return {
    setTimeout: (f, ms) => { q.set(++id, { f, ms }); return id; }, clearTimeout: (i) => q.delete(i),
    setInterval: (f, ms) => { q.set(++id, { f, ms, every: true }); return id; }, clearInterval: (i) => q.delete(i),
    run: () => { for (const [i, t] of [...q]) { if (!t.every) q.delete(i); t.f(); } }, q,
  };
}

test('tokens, ids, names, invite', () => {
  const tok = `${Buffer.from('123456789012345678').toString('base64').replace(/=+$/, '')}.GaBcDe.${'x'.repeat(38)}`;
  assert.strictEqual(D.tokenLike(` Bot ${tok} `), tok);
  assert.strictEqual(D.tokenLike('hello world'), null);
  assert.strictEqual(D.idFromToken(tok), '123456789012345678');
  assert.strictEqual(D.botName('Matt'), "Matt's Nabbit");
  assert.strictEqual(D.botName('Chris'), "Chris' Nabbit");
  assert.strictEqual(D.botName(''), 'Nabbit');
  assert.strictEqual(D.botName('my@discord'), "my's Nabbit");
  assert.match(D.inviteUrl('42'), /client_id=42&scope=bot%20applications\.commands&permissions=\d+/);
});

test('REST: bot token, JSON, waits out a rate limit', async () => {
  const calls = [];
  let n = 0;
  const fetch = async (url, o) => {
    calls.push({ url, o });
    if (n++ === 0) return { status: 429, ok: false, json: async () => ({ retry_after: 0.01 }) };
    return { status: 200, ok: true, json: async () => ({ id: '1' }) };
  };
  const slept = [];
  const r = D.createRest({ fetch, token: 'T', sleep: async (ms) => { slept.push(ms); } });
  assert.deepStrictEqual(await r.req('PATCH', '/users/@me', { username: 'x' }), { id: '1' });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[0].o.headers.Authorization, 'Bot T');
  assert.strictEqual(calls[0].o.body, '{"username":"x"}');
  assert.ok(slept[0] >= 10);
  const bad = D.createRest({ fetch: async () => ({ status: 401, ok: false, json: async () => ({ message: '401: Unauthorized', code: 0 }) }), token: 'T' });
  await assert.rejects(bad.req('GET', '/users/@me'), (e) => e.status === 401);
});

test('gateway: identify, heartbeat, resume after a drop, fatal codes', () => {
  const { WS, made } = fakeWs();
  const t = fakeTimers();
  const states = [], events = [];
  const gw = D.createGateway({ WebSocket: WS, token: 'T', timers: t, random: () => 0 });
  gw.on('state', (s, w) => states.push(w ? `${s}:${w}` : s));
  gw.on('dispatch', (n) => events.push(n));
  gw.connect();
  const w = made[0];
  w.feed({ op: 10, d: { heartbeat_interval: 41250 } });
  assert.strictEqual(w.sent[0].op, 2);
  assert.strictEqual(w.sent[0].d.token, 'T');
  assert.strictEqual(w.sent[0].d.intents, D.INTENTS);
  t.run(); // first heartbeat
  assert.deepStrictEqual(w.sent[1], { op: 1, d: null });
  w.feed({ op: 11 });
  w.feed({ op: 0, s: 1, t: 'READY', d: { session_id: 'S', resume_gateway_url: 'wss://r.example', user: { id: '9' }, guilds: [] } });
  w.feed({ op: 0, s: 2, t: 'GUILD_CREATE', d: { id: 'g' } });
  assert.deepStrictEqual(events, ['READY', 'GUILD_CREATE']);
  assert.ok(gw.online);
  // Dropped: back on the resume address, resuming from the last event.
  w.close(1006);
  t.run();
  const w2 = made[1];
  assert.match(w2.url, /^wss:\/\/r\.example\/\?v=10/);
  w2.feed({ op: 10, d: { heartbeat_interval: 41250 } });
  assert.deepStrictEqual(w2.sent[0], { op: 6, d: { token: 'T', session_id: 'S', seq: 2 } });
  // A wrong token: stops, says so.
  w2.close(4004);
  assert.strictEqual(states[states.length - 1], 'error:bad-token');
  assert.strictEqual(made.length, 2);
  gw.presence({ name: 'x', type: 2 });
});

test('bot: sets itself up, registers commands, owner-only check', async () => {
  const calls = [];
  const app = { id: 'A', flags: 0, owner: { id: 'OWNER' }, description: '' };
  const fetch = async (url, o) => {
    const path = url.replace(D.API, ''), body = o.body ? JSON.parse(o.body) : null;
    calls.push([o.method, path, body]);
    const ok = (j) => ({ status: 200, ok: true, json: async () => j });
    if (o.method === 'GET' && path === '/users/@me') return ok({ id: 'B', username: 'bot123', avatar: null });
    if (o.method === 'GET' && path === '/applications/@me') return ok(app);
    if (o.method === 'PATCH' && path === '/applications/@me') { Object.assign(app, body); return ok({ ...app }); }
    if (o.method === 'PATCH' && path === '/users/@me') return ok({ id: 'B', username: body.username || 'bot123', avatar: body.avatar ? 'h' : null });
    if (o.method === 'PUT') return ok([]);
    if (o.method === 'POST') return { status: 204, ok: true, json: async () => null };
    return ok({});
  };
  const { WS, made } = fakeWs();
  let done = null, last = null;
  const seen = [];
  const bot = D.createBot({ fetch, WebSocket: WS, token: 'T', owner: 'Matt', avatar: 'data:image/png;base64,AAA', saveDone: (x) => { done = x; }, onStatus: (s) => { last = s; },
    timers: fakeTimers(), random: () => 0,
    handlers: { nabbit: async (ctx) => { seen.push(ctx.isOwner); await ctx.reply('hi'); } } });
  await bot.start();
  const appPatch = Object.assign({}, ...calls.filter((c) => c[0] === 'PATCH' && c[1] === '/applications/@me').map((c) => c[2]));
  assert.strictEqual(appPatch.flags & D.FLAG_MESSAGE_CONTENT_LIMITED, D.FLAG_MESSAGE_CONTENT_LIMITED);
  assert.ok(appPatch.integration_types_config[1]);
  assert.ok(appPatch.icon.startsWith('data:image/png'));
  const userPatch = calls.find((c) => c[0] === 'PATCH' && c[1] === '/users/@me')[2];
  assert.strictEqual(userPatch.username, "Matt's Nabbit");
  assert.ok(userPatch.avatar.startsWith('data:image/png'));
  assert.deepStrictEqual(done, { id: 'B', v: 1 });
  const put = calls.find((c) => c[0] === 'PUT');
  assert.strictEqual(put[1], '/applications/A/commands');
  assert.ok(put[2].some((c) => c.name === 'nabbit'));
  assert.ok(last.checks.content && last.checks.userInstall && last.checks.commands && last.checks.token);
  // Online, then two people run /nabbit: the owner and someone else.
  const w = made[0];
  w.feed({ op: 10, d: { heartbeat_interval: 40000 } });
  w.feed({ op: 0, s: 1, t: 'READY', d: { session_id: 'S', resume_gateway_url: 'wss://r', user: { id: 'B', username: "Matt's Nabbit" }, guilds: [{ id: 'G' }] } });
  assert.ok(bot.status().checks.connected && bot.status().checks.inServer);
  for (const who of ['OWNER', 'SOMEONE']) w.feed({ op: 0, s: 2, t: 'INTERACTION_CREATE', d: { id: 'i', token: 'k', type: 2, data: { name: 'nabbit' }, member: { user: { id: who } } } });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepStrictEqual(seen, [true, false]);
  const reply = calls.find((c) => c[0] === 'POST' && c[1] === '/interactions/i/k/callback');
  assert.deepStrictEqual(reply[2], { type: 4, data: { content: 'hi' } });
  bot.stop();
  assert.strictEqual(bot.status().state, 'off');
});

test('Nabbit server: let-in link for one server, account install, commands only on your account', () => {
  const u = D.inviteUrl('42', { guildId: '777' });
  assert.match(u, /client_id=42&scope=bot&permissions=0&guild_id=777&disable_guild_select=true/);
  assert.match(D.accountInstallUrl('42'), /integration_type=1&scope=applications\.commands/);
  const by = Object.fromEntries(D.COMMANDS.map((c) => [c.name, c]));
  assert.deepStrictEqual(by.nabbit.integration_types, [1]);
  assert.deepStrictEqual(by['add-my-nabbit'].contexts, [0]);
  assert.deepStrictEqual(by.setup.integration_types, [0]);
  assert.strictEqual(by.setup.default_member_permissions, String(1 << 5));
  assert.match(D.DESCRIPTION, /discord\.gg\/5psEb3Mesc/);
});

test('/setup: a Nabbits role and the three channels (kept if there), sync hidden', async () => {
  const calls = [];
  const rest = { req: async (m, p, b) => {
    calls.push([m, p, b]);
    if (m === 'GET' && p.endsWith('/roles')) return [{ id: 'G', name: '@everyone' }];
    if (m === 'POST' && p.endsWith('/roles')) return { id: 'R', ...b };
    if (m === 'GET' && p.endsWith('/channels')) return [{ id: 'C1', type: 0, name: 'now-playing' }];
    if (m === 'POST' && p.endsWith('/channels')) return { id: `new-${b.name}` };
    if (m === 'PATCH') return { id: p.split('/').pop() };
    return null;
  } };
  const cfg = await D.setupServer(rest, 'G', 'ME');
  assert.strictEqual(cfg.roleId, 'R');
  assert.deepStrictEqual(cfg.channels, { 'add-my-nabbit': 'new-add-my-nabbit', 'now-playing': 'C1', 'nabbit-sync': 'new-nabbit-sync' });
  const sync = calls.find((c) => c[0] === 'POST' && c[2] && c[2].name === 'nabbit-sync')[2];
  const evr = sync.permission_overwrites.find((o) => o.id === 'G');
  assert.strictEqual(BigInt(evr.deny) & (1n << 10n), 1n << 10n); // @everyone can't see it
  assert.ok(sync.permission_overwrites.some((o) => o.id === 'R' && (BigInt(o.allow) & (1n << 11n))));
  assert.ok(sync.permission_overwrites.some((o) => o.id === 'ME' && o.type === 1));
  const add = calls.find((c) => c[0] === 'POST' && c[2] && c[2].name === 'add-my-nabbit')[2];
  assert.ok(BigInt(add.permission_overwrites[0].allow) & (1n << 50n)); // outside apps' commands allowed there
  assert.ok(calls.some((c) => c[0] === 'PATCH' && c[1] === '/channels/C1')); // the one there, kept
});

test('profile: the bio (level, top artist, since, files) and whose it is to rewrite', () => {
  const fmtLong = require('../lib/player/player-core').fmtLong;
  const bio = D.bioText({ owner: 'Chris', level: 12, topArtist: 'Radiohead', since: Date.UTC(2025, 2, 15), files: { albums: 1329, songs: 10775, bytes: 346.9e9, secs: 26 * 86400 + 9 * 3600 + 30 }, fmtLong });
  assert.match(bio, /^⭐ Level 12\n🔥 Top artist this week: Radiohead\n/);
  assert.match(bio, /🎧 Listening with Nabbit since March 2025/);
  assert.match(bio, /💿 1,329 albums · 🎵 10,775 songs\n💾 346\.9 GB · ⏱️ 26 days 9:00:30/);
  assert.ok(bio.includes(D.NABBIT_SERVER.invite) && bio.includes("Chris' Nabbit"));
  assert.ok(bio.length <= D.BIO_MAX);
  assert.ok(D.bioText({ topArtist: 'x'.repeat(900), files: { albums: 1, songs: 1, bytes: 5e6, secs: 60 } }).length <= D.BIO_MAX);
  assert.ok(D.ourBio('') && D.ourBio(D.DESCRIPTION) && D.ourBio(bio));
  assert.ok(!D.ourBio('My own words about my bot'));
});

test('profile: pixel pictures for the GIFs are checked', () => {
  const px = Buffer.alloc(16 * 8, 1).toString('base64');
  const ok = D.lookCheck({ w: 16, h: 8, pal: ['#FF0000'], frames: [px, px], delays: [10, 1] });
  assert.ok(ok && ok.frames[0].length === 128 && ok.delays[1] === 2 && ok.pal[0] === '#ff0000' && ok.bg === '#141218');
  assert.strictEqual(D.lookCheck({ w: 16, h: 8, pal: ['#ff0000'], frames: [Buffer.alloc(128, 2).toString('base64')], delays: [10] }), null); // a colour it hasn't got
  assert.strictEqual(D.lookCheck({ w: 400, h: 8, pal: ['#ff0000'], frames: [px], delays: [10] }), null);
  assert.strictEqual(D.lookCheck({ w: 16, h: 8, pal: ['#ff0000'], frames: [px], delays: [] }), null);
  // And the GIF it makes is one (64 colours: 6-bit codes).
  const pal = Array.from({ length: 63 }, (_, i) => `#${(i * 4).toString(16).padStart(2, '0')}2040`);
  const f = Buffer.from(Array.from({ length: 64 * 32 }, (_, i) => i % 64));
  const gif = require('../lib/social/badge-gif').encode({ w: 64, h: 32, pal, frames: [f, f], delays: [10, 10], scale: 2 });
  assert.strictEqual(gif.slice(0, 6).toString(), 'GIF89a');
  assert.strictEqual(gif.readUInt16LE(6), 128);
});

test('gateway: idle when paused', () => {
  const { WS, made } = fakeWs();
  const gw = D.createGateway({ WebSocket: WS, token: 'T', intents: 1, timers: { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} }, random: () => 0.5 });
  gw.connect('wss://g.example');
  made[0].feed({ op: 10, d: { heartbeat_interval: 41250 } });
  gw.presence({ name: 'Song', type: 2, state: 'Artist · Album' }, 'idle');
  const p = made[0].sent.find((m) => m.op === 3);
  assert.ok(p && p.d.status === 'idle' && p.d.afk === false && p.d.activities[0].state === 'Artist · Album');
});

test('now-playing card: stacked, escaped, its state', () => {
  const now = { title: 'Creep', artist: 'Radiohead', album: 'Pablo Honey' };
  const e = D.cardEmbed({ owner: 'Chris', avatarUrl: 'https://cdn.discordapp.com/a.png', now, state: 'playing', since: 1700000000000, thumb: 'attachment://cover.jpg' });
  assert.strictEqual(e.description, '🎵 **Radiohead**\nCreep\n*Pablo Honey*\n\n▶ started <t:1700000000:R>');
  assert.strictEqual(e.author.name, "Chris' Nabbit");
  assert.strictEqual(e.thumbnail.url, 'attachment://cover.jpg');
  const p = D.cardEmbed({ now: { title: 'a*b_c', artist: '' }, state: 'paused' });
  assert.match(p.description, /^🎵 \*\*a\\\*b\\_c\*\*\n\n⏸ Paused$/);
  const off = D.cardEmbed({ now, state: 'offline', since: 1700000000000, thumb: 'x' });
  assert.ok(/💤 Offline/.test(off.description) && !off.thumbnail);
  assert.match(D.cardEmbed({ state: 'idle' }).description, /Nothing playing/);
});

test('REST: files go as multipart with payload_json', async () => {
  let got;
  const rest = D.createRest({ token: 'T', fetch: async (url, o) => { got = o; return { status: 200, ok: true, json: async () => ({ id: 'M' }) }; } });
  await rest.req('POST', '/channels/C/messages', { content: 'hi' }, { files: [{ name: 'cover.jpg', data: Buffer.from('JPEG'), type: 'image/jpeg' }] });
  assert.match(got.headers['Content-Type'], /^multipart\/form-data; boundary=/);
  const text = got.body.toString();
  assert.ok(text.includes('name="payload_json"') && text.includes('{"content":"hi"}'));
  assert.ok(text.includes('name="files[0]"; filename="cover.jpg"') && text.includes('JPEG'));
});

test('bot: knows which servers have a #now-playing', async () => {
  const { WS, made } = fakeWs();
  const app = { id: 'A', flags: 0, owner: { id: 'O' }, description: 'mine' };
  const fetch = async (url, o) => {
    const p = url.replace(D.API, ''), ok = (j) => ({ status: 200, ok: true, json: async () => j });
    if (p === '/users/@me' && o.method === 'GET') return ok({ id: 'B', username: "Chris' Nabbit", avatar: 'a_ff' });
    if (p === '/applications/@me' && o.method === 'GET') return ok(app);
    if (p.startsWith('/invites/')) return ok({ guild: { id: 'NG' } });
    return ok({});
  };
  const t = { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} };
  const bot = D.createBot({ fetch, WebSocket: WS, token: 'T', owner: 'Chris', done: { id: 'B', v: 99 }, timers: t, random: () => 0.5 });
  await bot.start();
  const w = made[made.length - 1];
  w.feed({ op: 10, d: { heartbeat_interval: 41250 } });
  w.feed({ op: 0, s: 1, t: 'READY', d: { session_id: 'S', resume_gateway_url: 'wss://r', user: { id: 'B', avatar: 'a_ff' }, guilds: [{ id: 'G1' }, { id: 'G2' }] } });
  w.feed({ op: 0, s: 2, t: 'GUILD_CREATE', d: { id: 'G1', name: 'Nabbit', channels: [{ id: 'C1', type: 0, name: 'now-playing' }, { id: 'C0', type: 2, name: 'now-playing' }] } });
  w.feed({ op: 0, s: 3, t: 'GUILD_CREATE', d: { id: 'G2', name: 'Other', channels: [{ id: 'C2', type: 0, name: 'general' }] } });
  assert.deepStrictEqual(bot.channelsNamed('now-playing'), [{ guildId: 'G1', channelId: 'C1' }]);
  w.feed({ op: 0, s: 4, t: 'CHANNEL_CREATE', d: { id: 'C3', guild_id: 'G2', type: 0, name: 'now-playing' } });
  w.feed({ op: 0, s: 5, t: 'CHANNEL_DELETE', d: { id: 'C1', guild_id: 'G1', type: 0, name: 'now-playing' } });
  assert.deepStrictEqual(bot.channelsNamed('now-playing'), [{ guildId: 'G2', channelId: 'C3' }]);
  assert.match(bot.avatarUrl, /avatars\/B\/a_ff\.gif/);
  assert.ok(D.COMMANDS.some((c) => c.name === 'np' && c.integration_types[0] === 1));
  bot.stop();
});

test('gateway: a custom status and a Listening card at once', () => {
  const { WS, made } = fakeWs();
  const gw = D.createGateway({ WebSocket: WS, token: 'T', intents: 1, timers: { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} }, random: () => 0.5 });
  gw.connect('wss://g.example');
  made[0].feed({ op: 10, d: { heartbeat_interval: 41250 } });
  gw.presence([{ name: 'Custom Status', type: 4, state: '🎵 Radiohead' }, null, { name: 'Creep', type: 2, state: 'Radiohead — Pablo Honey' }], 'online');
  const p = made[0].sent.find((m) => m.op === 3);
  assert.deepStrictEqual(p.d.activities.map((a) => a.type), [4, 2]);
});

test('recaps: the week, song of the day, listen buttons', () => {
  const day = Date.UTC(2026, 11, 7);
  const E = (h, title, artist, album, s = 200) => ({ t: day + h * 3600000, s, title, artist, album, key: title });
  const list = [E(1, 'Creep', 'Radiohead', 'Pablo Honey'), E(2, 'Creep', 'Radiohead', 'Pablo Honey'), E(3, 'Karma Police', 'Radiohead', 'OK Computer'),
    E(4, 'Bangarang', 'Skrillex feat. Sirah', 'Bangarang'), E(30, 'Later', 'X', '')];
  const st = D.listenStats(list, day, day + 86400000);
  assert.strictEqual(st.plays, 4);
  assert.strictEqual(st.artists, 2);
  assert.deepStrictEqual(st.topArtists.map((a) => [a.name, a.plays]), [['Radiohead', 3], ['Skrillex', 1]]);
  assert.strictEqual(st.topSongs[0].title, 'Creep');
  assert.strictEqual(st.topAlbum.album, 'Pablo Honey');
  assert.deepStrictEqual(D.songOfDay(list, day), { title: 'Creep', artist: 'Radiohead', plays: 2 });
  assert.strictEqual(D.songOfDay(list.slice(2), day), null); // one play each: no pick
  const e = D.recapEmbed(st, { owner: 'matt', from: day, to: day + 7 * 86400000 });
  assert.match(e.description, /13 min listened · 🎵 4 plays · 🎤 2 artists/);
  assert.match(e.fields[0].value, /1\. \*\*Radiohead\*\* · 3 plays/);
  assert.match(D.recapEmbed(D.listenStats([], 0, 1), {}).description, /Nothing played/);
  const card = D.cardEmbed({ now: { title: 'X', artist: 'Y' }, state: 'playing', sotd: { title: 'Creep', artist: 'Radiohead' } });
  assert.match(card.description, /🌟 Song of the day: \*Creep\* — Radiohead/);
  const row = D.listenRow({ title: 'Creep', artist: 'Radiohead' });
  assert.strictEqual(row.components[0].url, 'https://music.youtube.com/search?q=Radiohead%20Creep');
  assert.ok(row.components.every((b) => b.style === 5));
  assert.strictEqual(D.listenRow(null), null);
});

test('control: card buttons, the request form, and forms reaching their handler', async () => {
  const row = D.controlRow('playing');
  assert.deepStrictEqual(row.components.map((b) => b.custom_id), ['ctl:pp', 'ctl:next', 'ctl:like', 'req']);
  assert.strictEqual(row.components[0].emoji.name, '⏸️');
  assert.strictEqual(D.controlRow('paused').components[0].emoji.name, '▶️');
  assert.strictEqual(D.controlRow('paused', { requests: false }).components.length, 3);
  assert.strictEqual(D.controlRow('offline'), null);
  const f = D.requestForm();
  assert.strictEqual(f.custom_id, 'reqform');
  assert.strictEqual(f.components[0].components[0].type, 4);
  for (const n of ['play', 'pause', 'skip', 'queue']) assert.ok(D.COMMANDS.some((c) => c.name === n), n);
  // A modal sent back: its fields, ack (6) and modal (9) callbacks.
  const calls = [];
  const rest = { req: async (m, p, b) => { calls.push([m, p, b]); return null; } };
  const it = { id: 'I', token: 'TK', type: 5, user: { id: 'U' }, data: { custom_id: 'reqform', components: [{ type: 1, components: [{ type: 4, custom_id: 'q', value: 'Creep' }] }] } };
  const ctx = D.makeContext(rest, 'APP', it, ['O']);
  assert.deepStrictEqual(ctx.fields, { q: 'Creep' });
  assert.deepStrictEqual(ctx.hook, { appId: 'APP', token: 'TK' });
  await ctx.ack();
  assert.deepStrictEqual(calls[0], ['POST', '/interactions/I/TK/callback', { type: 6 }]);
  const ctx2 = D.makeContext(rest, 'APP', { ...it, type: 3, data: { custom_id: 'req' } }, ['O']);
  await ctx2.modal(f);
  assert.strictEqual(calls[1][2].type, 9);
  assert.strictEqual(calls[1][2].data.custom_id, 'reqform');
});

test('lookups: the commands are there, each on your account', () => {
  for (const n of ['song', 'lyrics', 'whatsthis', 'similar']) {
    const c = D.COMMANDS.find((x) => x.name === n);
    assert.ok(c && c.integration_types[0] === 1 && c.description.length <= 100, n);
  }
  assert.ok(D.COMMANDS.length <= 100);
  for (const c of D.COMMANDS) assert.match(c.name, /^[a-z-]{1,32}$/);
});

test('lists: /playlist suggests names as you type; /album is there', async () => {
  const pl = D.COMMANDS.find((c) => c.name === 'playlist');
  assert.ok(pl.options[0].autocomplete && pl.options[1].type === 5);
  assert.ok(D.COMMANDS.some((c) => c.name === 'album'));
  const calls = [];
  const rest = { req: async (m, p, b) => { calls.push(b); return null; } };
  const ctx = D.makeContext(rest, 'APP', { id: 'I', token: 'T', type: 4, user: { id: 'U' }, data: { name: 'playlist', options: [{ name: 'name', value: 'chi', focused: true }] } }, ['U']);
  assert.strictEqual(ctx.typing, 'chi');
  await ctx.choices(Array.from({ length: 30 }, (_, i) => ({ name: `Chill ${i}`, value: `id${i}` })));
  assert.strictEqual(calls[0].type, 8);
  assert.strictEqual(calls[0].data.choices.length, 25);
});

test('together: messages between Nabbits, and what a host sends', () => {
  const m = D.syncMsg('sync', { title: 'Creep', artist: 'Radiohead', pos: 61.2, playing: true }, ['111111111111', 'bad', '222222222222']);
  assert.strictEqual(m.content.startsWith('<@111111111111> <@222222222222> nabbit:sync {'), true);
  assert.deepStrictEqual(m.allowed_mentions, { users: ['111111111111', '222222222222'] });
  assert.deepStrictEqual(D.parseSync(m.content), { verb: 'sync', data: { title: 'Creep', artist: 'Radiohead', pos: 61.2, playing: true } });
  assert.deepStrictEqual(D.parseSync('<@1> nabbit:leave'), { verb: 'leave', data: {} });
  assert.strictEqual(D.parseSync('<@1> nabbit:hack {}'), null);
  assert.strictEqual(D.parseSync('<@1> nabbit:sync {not json'), null);
  assert.strictEqual(D.parseSync('<@1> nabbit:sync [1,2]'), null);
  assert.strictEqual(D.parseSync('hello there'), null);
  const st = D.syncState({ has: true, title: 'Creep', artist: 'Radiohead', album: 'Pablo Honey', position: 12.345, playing: false }, 5);
  assert.deepStrictEqual(st, { title: 'Creep', artist: 'Radiohead', album: 'Pablo Honey', pos: 12.35, playing: false, sent: 5 });
  assert.ok(D.SYNC_VERBS.includes('queue'));
  assert.deepStrictEqual(D.syncState(null, 5), { title: '', playing: false, sent: 5 });
  for (const n of ['join', 'leave', 'together', 'voteskip']) assert.ok(D.COMMANDS.some((c) => c.name === n), n);
  assert.strictEqual(D.COMMANDS.find((c) => c.name === 'join').options[0].type, 6);
  assert.match(D.cardEmbed({ now: { title: 'x' }, state: 'playing', along: '👥 2 listening along' }).description, /👥 2 listening along/);
});

test('together: hiding what you play, and crew messages', () => {
  const e = D.cardEmbed({ now: { title: 'Creep', artist: 'Radiohead' }, state: 'playing', hidden: true, thumb: 'x' });
  assert.match(e.description, /Keeping what's playing to themselves/);
  assert.ok(!/Creep/.test(e.description) && !e.thumbnail);
  assert.ok(!/Top artist/.test(D.bioText({ level: 3, topArtist: 'Radiohead', hidden: true })));
  assert.deepStrictEqual(D.parseSync('<@1> nabbit:crew {}'), { verb: 'crew', data: {} });
});

test('friends and waiting for listeners: their messages are known', () => {
  for (const v of ['ready', 'friend', 'friendok', 'friendno', 'unfriend', 'ask', 'profile', 'plask', 'pl', 'pladd', 'req', 'reqd']) {
    assert.ok(D.SYNC_VERBS.includes(v), v);
    assert.strictEqual(D.parseSync(D.syncMsg(v, { x: 1 }, ['123456789012345']).content).verb, v);
  }
});
