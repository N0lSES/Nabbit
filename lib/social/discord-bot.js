'use strict';
// Discord bot: each person's own bot, run by their own Nabbit (Settings → Music → Sharing → Discord bot).
// You make the bot (an "application") in Discord's developer portal and copy its token; everything else
// Nabbit does itself with that token: names it "<you>'s Nabbit", gives it an avatar, switches on what it
// needs (reading messages in its sync channel, commands that work in DMs too), registers its slash
// commands and keeps it online while Nabbit runs. Commands that change your music only work for you
// (the bot's owner); the rest anyone in the server can use.
//
// No library: Discord's gateway (a WebSocket) and its REST API, spoken directly.
//   createRest({ fetch, token })                 → req(method, path, body)
//   createGateway({ WebSocket, token, intents })  → { connect, stop, presence, on }
//   createBot({ … })                             → { start, stop, status } (both, plus set-up and commands)

const API = 'https://discord.com/api/v10';
const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
const PORTAL = 'https://discord.com/developers/applications';
// The Nabbit server: everyone's Nabbits together (each let in by a mod: members can't add bots).
const NABBIT_SERVER = { invite: 'https://discord.gg/5psEb3Mesc', code: '5psEb3Mesc' };

// What the bot listens to: servers, their messages (its sync channel), DMs, and message text.
// (members: a server set up with /setup gives each newly let-in Nabbit its role)
const I = { GUILDS: 1 << 0, GUILD_MEMBERS: 1 << 1, GUILD_MESSAGES: 1 << 9, DIRECT_MESSAGES: 1 << 12, MESSAGE_CONTENT: 1 << 15 };
const INTENTS = I.GUILDS | I.GUILD_MEMBERS | I.GUILD_MESSAGES | I.DIRECT_MESSAGES | I.MESSAGE_CONTENT;
const PRIVILEGED = I.GUILD_MEMBERS | I.MESSAGE_CONTENT;
// The application's own switch for reading message text (a bot in under 100 servers can turn it on itself).
const FLAG_MESSAGE_CONTENT_LIMITED = 1 << 19;
const FLAG_MESSAGE_CONTENT = 1 << 18;
const FLAG_GUILD_MEMBERS_LIMITED = 1 << 15;
const FLAG_GUILD_MEMBERS = 1 << 14;
// What it asks for when added to a server: see channels, post, embeds, files, history, reactions,
// manage its own channels (#now-playing, #nabbit-sync) and messages (its cards), threads.
const P = { MANAGE_CHANNELS: 1n << 4n, ADD_REACTIONS: 1n << 6n, VIEW_CHANNEL: 1n << 10n, SEND_MESSAGES: 1n << 11n, MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n, ATTACH_FILES: 1n << 15n, READ_MESSAGE_HISTORY: 1n << 16n, USE_EXTERNAL_EMOJIS: 1n << 18n,
  CREATE_PUBLIC_THREADS: 1n << 35n, SEND_MESSAGES_IN_THREADS: 1n << 38n };
const PERMISSIONS = Object.values(P).reduce((a, b) => a | b, 0n).toString();

/** A bot token's shape (three dot-separated parts; the first is the bot's id in base64). */
function tokenLike(s) {
  s = String(s || '').trim().replace(/^Bot\s+/i, '');
  return /^[A-Za-z0-9_-]{23,30}\.[A-Za-z0-9_-]{5,8}\.[A-Za-z0-9_-]{27,45}$/.test(s) ? s : null;
}
/** The bot's id, from its token (its first part, base64). */
function idFromToken(token) {
  const t = tokenLike(token);
  if (!t) return null;
  try { const id = Buffer.from(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); return /^\d{15,22}$/.test(id) ? id : null; } catch { return null; }
}
/** Discord's own "add to server" page for the bot, with the permissions above. guildId: that server
 *  picked already, and no server-wide permissions (the Nabbit server: what it may do comes from the
 *  Nabbits role /setup made). */
function inviteUrl(appId, { guildId = null } = {}) {
  const id = encodeURIComponent(appId);
  if (guildId) return `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot&permissions=0&guild_id=${encodeURIComponent(guildId)}&disable_guild_select=true`;
  return `https://discord.com/oauth2/authorize?client_id=${id}&scope=bot%20applications.commands&permissions=${PERMISSIONS}`;
}
/** Its commands on your own account (they show only for you, in any server or DM). */
function accountInstallUrl(appId) { return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(appId)}&integration_type=1&scope=applications.commands`; }
/** "Matt" → "Matt's Nabbit" (2–32 characters, as Discord takes usernames). */
function botName(owner) {
  const o = String(owner || '').replace(/[@#:`]|discord/gi, '').trim().slice(0, 22); // (Discord won't take these in a name)
  return o ? `${o}${/s$/i.test(o) ? "'" : "'s"} Nabbit` : 'Nabbit';
}

// ---------- REST ----------
class DiscordError extends Error {
  constructor(status, body) {
    super((body && body.message) || `Discord answered ${status}`);
    this.status = status; this.code = body && body.code; this.body = body;
  }
}
// A message with files: multipart/form-data, the JSON as payload_json and each file as files[n].
function multipart(payload, files) {
  const boundary = `nabbit${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
  const parts = [Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="payload_json"\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(payload)}\r\n`)];
  files.forEach((f, i) => {
    const name = String(f.name || `file${i}`).replace(/["\r\n]/g, '');
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files[${i}]"; filename="${name}"\r\nContent-Type: ${f.type || 'application/octet-stream'}\r\n\r\n`), Buffer.from(f.data), Buffer.from('\r\n'));
  });
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { type: `multipart/form-data; boundary=${boundary}`, body: Buffer.concat(parts) };
}
function createRest({ fetch, token, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  // files: [{ name, data (Buffer), type }] sent with it (multipart: the body as payload_json).
  async function req(method, path, body, { tries = 3, files = null } = {}) {
    const mp = files && files.length ? multipart(body || {}, files) : null;
    for (let k = 0; ; k++) {
      const res = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bot ${token}`, 'User-Agent': 'DiscordBot (https://github.com/N0lSES/nabbit, 1)', ...(mp ? { 'Content-Type': mp.type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        ...(mp ? { body: mp.body } : body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      if (res.status === 204) return null;
      let j = null;
      try { j = await res.json(); } catch { j = null; }
      // Rate limited: wait as long as Discord says, then again.
      if (res.status === 429 && k < tries) { await sleep(Math.min(30, Number(j && j.retry_after) || 1) * 1000 + 50); continue; }
      if (!res.ok) throw new DiscordError(res.status, j);
      return j;
    }
  }
  return { req };
}

// ---------- Gateway ----------
// Fatal close codes: the token's wrong (4004), or Discord won't take what it asked for (4010–4014).
const FATAL = { 4004: 'bad-token', 4010: 'bad-shard', 4011: 'needs-shards', 4012: 'bad-version', 4013: 'bad-intents', 4014: 'disallowed-intents' };
function createGateway({ WebSocket, token, intents = INTENTS, log = () => {}, timers = { setTimeout, clearTimeout, setInterval, clearInterval }, random = Math.random }) {
  const ev = new Map();
  const emit = (n, ...a) => { for (const f of ev.get(n) || []) { try { f(...a); } catch (e) { log(`gateway ${n}: ${e.message}`); } } };
  let ws = null, seq = null, session = null, resumeUrl = null, hb = 0, hbFirst = 0, acked = true, stopped = true, tries = 0, again = 0;
  let presenceNow = null;
  const send = (op, d) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ op, d })); };
  function beat() {
    if (!acked) { log('gateway: no heartbeat answer, reconnecting'); drop(4000); return; } // (a dead connection)
    acked = false;
    send(1, seq);
  }
  function stopBeat() { timers.clearTimeout(hbFirst); timers.clearInterval(hb); hb = hbFirst = 0; }
  function drop(code = 4000) { try { ws && ws.close(code); } catch { /* gone */ } }
  function connect(url) {
    stopped = false;
    timers.clearTimeout(again);
    const u = url || (session && resumeUrl ? `${resumeUrl}/?v=10&encoding=json` : GATEWAY);
    let w;
    try { w = new WebSocket(u); } catch (e) { emit('state', 'error', e.message); later(); return; }
    ws = w;
    emit('state', 'connecting');
    w.onmessage = (m) => {
      let p;
      try { p = JSON.parse(typeof m.data === 'string' ? m.data : Buffer.from(m.data).toString('utf8')); } catch { return; }
      if (p.s != null) seq = p.s;
      if (p.op === 10) {
        const iv = p.d.heartbeat_interval;
        acked = true;
        stopBeat();
        hbFirst = timers.setTimeout(() => { beat(); hb = timers.setInterval(beat, iv); }, Math.floor(iv * random()));
        if (session) send(6, { token, session_id: session, seq });
        else send(2, { token, intents, properties: { os: 'windows', browser: 'Nabbit', device: 'Nabbit' }, ...(presenceNow ? { presence: presenceNow } : {}) });
      } else if (p.op === 11) acked = true;
      else if (p.op === 1) send(1, seq);
      else if (p.op === 7) drop(4000); // Discord asks for a reconnect (resumed)
      else if (p.op === 9) {
        log(`gateway: invalid session (${p.d ? 'resumable' : 'starting over'})`);
        // Invalid session: resume if it says so, else start over (after 1–5 s, as Discord asks).
        if (!p.d) { session = null; seq = null; resumeUrl = null; }
        timers.setTimeout(() => drop(4000), 1000 + Math.floor(random() * 4000));
      } else if (p.op === 0) {
        if (p.t === 'READY') { session = p.d.session_id; resumeUrl = p.d.resume_gateway_url; tries = 0; emit('state', 'online'); }
        if (p.t === 'RESUMED') { tries = 0; emit('state', 'online'); }
        emit('dispatch', p.t, p.d);
      }
    };
    w.onclose = (e) => {
      if (ws !== w) return;
      ws = null;
      stopBeat();
      const code = e && e.code;
      if (!stopped) log(`gateway closed: ${code || '?'}${e && e.reason ? ` ${e.reason}` : ''}`);
      if (FATAL[code]) { stopped = true; session = null; emit('state', 'error', FATAL[code]); return; }
      if (stopped) { emit('state', 'off'); return; }
      emit('state', 'connecting');
      later();
    };
    w.onerror = () => { /* a close follows */ };
  }
  // Again after a moment (longer each time, up to a minute).
  function later() {
    if (stopped) return;
    tries++;
    timers.clearTimeout(again);
    again = timers.setTimeout(() => connect(), Math.min(60000, 1000 * 2 ** Math.min(6, tries - 1)) + Math.floor(random() * 1000));
  }
  function stop() {
    stopped = true;
    timers.clearTimeout(again);
    stopBeat();
    session = null; seq = null; resumeUrl = null;
    if (ws) { const w = ws; ws = null; try { w.close(1000); } catch { /* gone */ } }
    emit('state', 'off');
  }
  // What the bot's status shows: "Listening to …" (null: just online).
  // status: online (the green dot), idle (the moon), dnd; activity: what it's doing (one, or a list), or none.
  function presence(activity, status = 'online') {
    presenceNow = { since: null, afk: false, status, activities: Array.isArray(activity) ? activity.filter(Boolean) : activity ? [activity] : [] };
    log(`presence: ${status}${presenceNow.activities.map((x) => ` [${x.type}] ${x.type === 4 ? x.state : x.name}${x.type !== 4 && x.state ? ` / ${x.state}` : ''}`).join('')}${ws && ws.readyState === 1 ? '' : ' (not connected: sent when it is)'}`);
    send(3, presenceNow);
  }
  return { connect, stop, presence, on: (n, f) => { if (!ev.has(n)) ev.set(n, []); ev.get(n).push(f); }, get online() { return !!ws && !!session; } };
}

// ---------- Commands ----------
// type 1: a slash command. integration_types 0 (added to a server) and 1 (installed to your account:
// your commands in DMs and other servers too); contexts 0 server, 1 a DM with the bot, 2 other DMs.
// Your commands are on your own account (integration_types 1): they show only for you, so a server with
// a hundred Nabbits doesn't list a hundred of each. /setup is the server's (admins only).
const cmd = (name, description, extra = {}) => ({ type: 1, name, description, integration_types: [1], contexts: [0, 1, 2], ...extra });
const MANAGE_GUILD = String(1 << 5);
const COMMANDS = [
  cmd('nabbit', 'Whose Nabbit this is, and whether it\'s online'),
  cmd('np', 'What your Nabbit is playing right now'),
  cmd('recap', 'Your week in music: top artists, songs and time listened'),
  cmd('play', 'Play something, or carry on', { options: [{ type: 3, name: 'song', description: 'A song (searched in your files first, then YouTube Music). Empty: carry on', required: false, max_length: 200 }] }),
  cmd('pause', 'Pause your Nabbit'),
  cmd('song', 'The song playing, in detail: its file, and your plays'),
  cmd('join', 'Listen along with a friend\'s Nabbit (it plays the same songs from your own files or services)', { contexts: [0], options: [{ type: 6, name: 'host', description: 'Their Nabbit (the bot)', required: true }] }),
  cmd('leave', 'Stop listening along (or, as the host, end it for everyone)'),
  cmd('together', 'Who\'s listening along, or add a song to the shared queue', { options: [{ type: 3, name: 'add', description: 'A song for the host\'s queue (as a listener)', required: false, max_length: 150 }] }),
  cmd('voteskip', 'Vote to skip the song (listening along)'),
  cmd('album', 'The album playing, its tracklist'),
  cmd('playlist', 'Share one of your playlists', { options: [
    { type: 3, name: 'name', description: 'Which playlist', required: true, autocomplete: true, max_length: 100 },
    { type: 5, name: 'collab', description: 'Let others add songs to it (the Add a song button)', required: false },
  ] }),
  cmd('lyrics', 'The lyrics of the song playing (only you see them)'),
  cmd('whatsthis', 'Song ID: what\'s playing on your PC right now (a video, radio, a mix)'),
  cmd('similar', 'Songs like the one playing'),
  cmd('skip', 'Skip to the next song'),
  cmd('queue', 'What\'s up next', { options: [{ type: 3, name: 'add', description: 'Add a song to the end of the queue', required: false, max_length: 200 }] }),
  cmd('add-my-nabbit', 'Ask the mods to let your Nabbit into this server', { contexts: [0] }),
  { type: 1, name: 'setup', description: 'Set this server up for Nabbits: channels and a Nabbits role (admins)', integration_types: [0], contexts: [0], default_member_permissions: MANAGE_GUILD },
];

// An interaction (a slash command, a button) → what a handler gets: who, whether it's the owner, and replies.
function makeContext(rest, appId, it, ownerIds) {
  const user = (it.member && it.member.user) || it.user || {};
  let answered = false;
  const cb = (type, data) => rest.req('POST', `/interactions/${it.id}/${it.token}/callback`, { type, ...(data ? { data } : {}) });
  const msg = (x) => (typeof x === 'string' ? { content: x } : x);
  return {
    it, user, guildId: it.guild_id || null, channelId: it.channel_id || (it.channel && it.channel.id) || null,
    name: it.data && it.data.name, options: Object.fromEntries(((it.data && it.data.options) || []).map((o) => [o.name, o.value])),
    customId: it.data && it.data.custom_id,
    // A form's answers (a modal sent back): { field id: text }.
    fields: Object.fromEntries(((it.data && it.data.components) || []).flatMap((r) => (r.components || (r.component ? [r.component] : []))).map((c) => [c.custom_id, String(c.value || '')])),
    isOwner: ownerIds.includes(user.id),
    // What the person may do there (a server), as Discord says.
    perms: it.member && it.member.permissions ? BigInt(it.member.permissions) : 0n,
    // Answer (visible to all, or only to whoever asked: ephemeral).
    async reply(x, { ephemeral = false } = {}) {
      const data = { ...msg(x), ...(ephemeral ? { flags: 64 } : {}) };
      if (answered) return rest.req('POST', `/webhooks/${appId}/${it.token}`, data);
      answered = true;
      return cb(4, data);
    },
    // "Thinking…" (for answers that take more than Discord's 3 seconds), then edit().
    async defer({ ephemeral = false } = {}) { if (answered) return null; answered = true; return cb(5, ephemeral ? { flags: 64 } : null); },
    async edit(x) { return rest.req('PATCH', `/webhooks/${appId}/${it.token}/messages/@original`, msg(x)); },
    // A button pressed: noted, the message left as it is (the card changes by itself).
    async ack() { if (answered) return null; answered = true; return cb(6); },
    // Suggestions while typing (autocomplete): [{ name, value }] (25 at most).
    async choices(list) { answered = true; return cb(8, { choices: (list || []).slice(0, 25).map((c) => ({ name: String(c.name).slice(0, 100), value: String(c.value).slice(0, 100) })) }); },
    // What's typed in the option being filled in (autocomplete).
    get typing() { const o = ((it.data && it.data.options) || []).find((x) => x.focused); return o ? String(o.value || '') : ''; },
    // A form to fill in (a modal): { custom_id, title, components }.
    async modal(data) { if (answered) return null; answered = true; return cb(9, data); },
    // Its token, to edit the answer later (15 minutes): { appId, token }.
    get hook() { return { appId, token: it.token }; },
    get answered() { return answered; },
  };
}

// ---------- A server for Nabbits (/setup) ----------
// A Nabbits role (no server-wide permissions), and three channels:
//   #add-my-nabbit   where people ask for their Nabbit to be let in (outside apps' commands allowed)
//   #now-playing     Nabbits post their cards; everyone reads, only Nabbits post
//   #nabbit-sync     hidden: Nabbits talk to each other there
// Ones that are there already (by name) are kept, their permissions set again. → { roleId, channels }
const B = (...bits) => bits.reduce((a, b) => a | b, 0n).toString();
const PV = { VIEW: 1n << 10n, SEND: 1n << 11n, EMBED: 1n << 14n, FILES: 1n << 15n, HISTORY: 1n << 16n, REACT: 1n << 6n, APP_CMDS: 1n << 31n,
  THREADS: 1n << 35n, SEND_THREADS: 1n << 38n, EXTERNAL_APPS: 1n << 50n, MANAGE_MESSAGES: 1n << 13n };
async function setupServer(rest, guildId, botId) {
  const roles = await rest.req('GET', `/guilds/${guildId}/roles`);
  let role = (roles || []).find((r) => r.name === 'Nabbits' && !r.managed);
  if (!role) role = await rest.req('POST', `/guilds/${guildId}/roles`, { name: 'Nabbits', permissions: '0', color: 0xd93636, hoist: true, mentionable: false });
  const everyone = guildId; // (the @everyone role has the server's id)
  const nabbitsPost = B(PV.VIEW, PV.SEND, PV.EMBED, PV.FILES, PV.HISTORY, PV.REACT, PV.THREADS, PV.SEND_THREADS);
  const want = [
    { name: 'add-my-nabbit', topic: 'Type /add-my-nabbit here to ask for your Nabbit to be let in. Get Nabbit and set up your bot first: Settings → Music → Sharing → Discord bot.',
      overwrites: [{ id: everyone, type: 0, allow: B(PV.VIEW, PV.SEND, PV.HISTORY, PV.APP_CMDS, PV.EXTERNAL_APPS), deny: '0' }] },
    { name: 'now-playing', topic: 'What everyone\'s Nabbits are playing.',
      overwrites: [{ id: everyone, type: 0, allow: B(PV.VIEW, PV.HISTORY, PV.REACT), deny: B(PV.SEND, PV.THREADS) }, { id: role.id, type: 0, allow: nabbitsPost, deny: '0' }] },
    { name: 'nabbit-sync', topic: 'Where Nabbits talk to each other. Nothing to read here.',
      overwrites: [{ id: everyone, type: 0, allow: '0', deny: B(PV.VIEW) }, { id: role.id, type: 0, allow: B(PV.VIEW, PV.SEND, PV.HISTORY, PV.EMBED), deny: '0' }] },
  ];
  // This server's own Nabbit (the one running /setup) can always see and post in them.
  if (botId) for (const w of want) w.overwrites.push({ id: botId, type: 1, allow: B(PV.VIEW, PV.SEND, PV.EMBED, PV.HISTORY, PV.MANAGE_MESSAGES, PV.THREADS, PV.SEND_THREADS), deny: '0' });
  const have = (await rest.req('GET', `/guilds/${guildId}/channels`)) || [];
  const channels = {};
  for (const w of want) {
    const c = have.find((x) => x.type === 0 && x.name === w.name);
    const body = { name: w.name, type: 0, topic: w.topic, permission_overwrites: w.overwrites };
    const made = c ? await rest.req('PATCH', `/channels/${c.id}`, { topic: w.topic, permission_overwrites: w.overwrites }) : await rest.req('POST', `/guilds/${guildId}/channels`, body);
    channels[w.name] = (made && made.id) || (c && c.id);
  }
  return { roleId: role.id, channels };
}

// ---------- The bot ----------
// deps: fetch, WebSocket, token, owner (your Nabbit name), avatar (a data: URI), done (the setup already
// done for this bot: { id, v }), saveDone(x), handlers { [command]: async (ctx) }, log.
const SETUP_V = 1;
const DESCRIPTION = `A Nabbit: what its owner is playing, and their music, from Discord. Runs on their PC while Nabbit is open. Everyone's Nabbits hang out in the Nabbit server: ${NABBIT_SERVER.invite}`;
function createBot(deps) {
  const { fetch, WebSocket, token, log = () => {} } = deps;
  const rest = createRest({ fetch, token, sleep: deps.sleep });
  const st = { state: 'off', error: null, user: null, app: null, owners: [], guilds: new Map(), content: false, userInstall: false, commands: false, setupErrors: [], nabbitGuild: deps.nabbitGuild || null, onAccount: !!deps.onAccount };
  const tell = () => { if (deps.onStatus) deps.onStatus(status()); };
  let gw = null, contentOk = true;
  function status() {
    return {
      state: st.state, error: st.error,
      bot: st.user ? { id: st.user.id, name: st.user.global_name || st.user.username, avatar: st.user.avatar ? `https://cdn.discordapp.com/avatars/${st.user.id}/${st.user.avatar}.png?size=128` : null } : null,
      appId: st.app ? st.app.id : idFromToken(token), invite: inviteUrl(st.app ? st.app.id : idFromToken(token) || ''),
      guilds: [...st.guilds.values()].map((g) => ({ id: g.id, name: g.name })),
      setupErrors: st.setupErrors.slice(-6), appIcon: !!(st.app && st.app.icon),
      account: st.app ? accountInstallUrl(st.app.id) : null,
      nabbit: { invite: NABBIT_SERVER.invite, guildId: st.nabbitGuild, in: !!(st.nabbitGuild && st.guilds.has(st.nabbitGuild)) },
      checks: { onAccount: st.onAccount, inNabbit: !!(st.nabbitGuild && st.guilds.has(st.nabbitGuild)), token: !!st.user, connected: st.state === 'online', inServer: st.guilds.size > 0, content: st.content, userInstall: st.userInstall, commands: st.commands },
    };
  }
  // Once for each bot: its name, avatar, what it may read, and where its commands work.
  async function setUp() {
    const app = st.app;
    const want = { flags: (app.flags || 0) | FLAG_MESSAGE_CONTENT_LIMITED | FLAG_GUILD_MEMBERS_LIMITED };
    const already = !!(app.flags & (FLAG_MESSAGE_CONTENT_LIMITED | FLAG_MESSAGE_CONTENT)) && !!(app.flags & (FLAG_GUILD_MEMBERS_LIMITED | FLAG_GUILD_MEMBERS));
    const install = {
      0: { oauth2_install_params: { scopes: ['applications.commands', 'bot'], permissions: PERMISSIONS } },
      1: { oauth2_install_params: { scopes: ['applications.commands'], permissions: '0' } },
    };
    // One change at a time, so one Discord turns down doesn't take the others with it.
    // (asIs: Nabbit Bot, nabbit-bot/, looking after one that Nabbit has set up: left as it is)
    const tryPatch = async (what, body) => {
      if (deps.asIs) return false;
      try { st.app = { ...st.app, ...(await rest.req('PATCH', '/applications/@me', body)) }; return true; } catch (e) { log(`set-up (${what}): ${e.status || ''} ${e.message}${e.body && e.body.errors ? ` ${JSON.stringify(e.body.errors).slice(0, 400)}` : ''}`); st.setupErrors.push(`${what}: ${e.message}`); return false; }
    };
    await tryPatch('commands in DMs', { integration_types_config: install });
    if (!already) await tryPatch('reading messages', want);
    // The app's own icon (in the command list, its profile's App card, Add App): the Nabbit one when it has none.
    if (!st.app.icon && deps.avatar) await tryPatch('app icon', { icon: deps.avatar });
    // (Nabbit's own description, kept up to date; one you wrote yourself stays)
    if (!st.app.description || (/^A Nabbit:/.test(st.app.description) && st.app.description !== DESCRIPTION)) await tryPatch('description', { description: DESCRIPTION });
    st.content = !!(st.app.flags & (FLAG_MESSAGE_CONTENT_LIMITED | FLAG_MESSAGE_CONTENT));
    st.userInstall = !!(st.app.integration_types_config && st.app.integration_types_config[1]);
    // Its name and avatar (only if it isn't one you picked yourself: a new bot's default name, or "Nabbit…").
    const done = deps.done && deps.done.id === st.user.id ? deps.done : null;
    if (!deps.asIs && (!done || done.v < SETUP_V || (!st.user.avatar && deps.avatar))) {
      const name = botName(deps.owner);
      const u = {};
      if (!done && st.user.username !== name) u.username = name; // (once: a name you give it later stays)
      if (!st.user.avatar && deps.avatar) u.avatar = deps.avatar;
      if (Object.keys(u).length) {
        try { st.user = await rest.req('PATCH', '/users/@me', u); } catch (e) {
          log(`set-up (name / avatar): ${e.status || ''} ${e.message}`); st.setupErrors.push(`name / avatar: ${e.message}`);
          // A name that's taken or changed too often: the avatar on its own.
          if (u.avatar && u.username) { try { st.user = await rest.req('PATCH', '/users/@me', { avatar: u.avatar }); } catch { /* as it is */ } }
        }
      }
      if (deps.saveDone) deps.saveDone({ id: st.user.id, v: SETUP_V });
    }
  }
  async function registerCommands() {
    try { await rest.req('PUT', `/applications/${st.app.id}/commands`, deps.commands || COMMANDS); st.commands = true; } catch (e) { log(`commands: ${e.message}`); st.commands = false; }
  }
  async function onInteraction(it) {
    if (it.type !== 2 && it.type !== 3 && it.type !== 4 && it.type !== 5) return; // commands, buttons, typing in an option (autocomplete), forms
    const ctx = makeContext(rest, st.app.id, it, st.owners);
    // Typing in an option that suggests (autocomplete): handlers['auto:<command>'] → choices.
    if (it.type === 4) {
      const h = deps.handlers && deps.handlers[`auto:${ctx.name}`];
      let list = [];
      try { if (h) list = (await h(ctx)) || []; } catch (e) { log(`autocomplete ${ctx.name}: ${e.message}`); }
      try { await ctx.choices(list); } catch { /* too late */ }
      return;
    }
    // Used from your account: the commands are installed there (a step of the setup done).
    if (!st.onAccount && it.authorizing_integration_owners && it.authorizing_integration_owners['1'] && ctx.isOwner) { st.onAccount = true; if (deps.saveAccount) deps.saveAccount(true); tell(); }
    const key = it.type === 2 ? ctx.name : String(ctx.customId || '').split(':')[0]; // (a button's or form's id: 'name:…')
    const h = deps.handlers && deps.handlers[key];
    try {
      if (!h) { await ctx.reply('This Nabbit doesn\'t know that one yet (update Nabbit?).', { ephemeral: true }); return; }
      await h(ctx);
      if (!ctx.answered) await ctx.reply('Done.', { ephemeral: true });
    } catch (e) {
      log(`/${key}: ${e.message}`);
      try { if (ctx.answered) await ctx.edit(`Something went wrong: ${e.message}`); else await ctx.reply(`Something went wrong: ${e.message}`, { ephemeral: true }); } catch { /* gone */ }
    }
  }
  async function start() {
    st.state = 'connecting'; st.error = null; tell();
    try {
      st.user = await rest.req('GET', '/users/@me');
      st.app = await rest.req('GET', '/applications/@me');
    } catch (e) {
      st.state = 'error';
      st.error = e.status === 401 ? 'bad-token' : `Couldn't reach Discord (${e.message})`;
      tell();
      return status();
    }
    st.owners = st.app.team ? (st.app.team.members || []).map((m) => m.user && m.user.id).filter(Boolean) : [st.app.owner && st.app.owner.id].filter(Boolean);
    await setUp();
    await registerCommands();
    // The Nabbit server's id (from its invite link), to know when you're in it.
    if (!st.nabbitGuild) { try { const inv = await rest.req('GET', `/invites/${NABBIT_SERVER.code}`); st.nabbitGuild = (inv && inv.guild && inv.guild.id) || null; if (st.nabbitGuild && deps.saveNabbitGuild) deps.saveNabbitGuild(st.nabbitGuild); } catch (e) { log(`Nabbit server: ${e.message}`); } }
    tell();
    contentOk = st.content;
    connectGw();
    return status();
  }
  function connectGw() {
    gw = createGateway({ WebSocket, token, intents: contentOk ? INTENTS : INTENTS & ~PRIVILEGED, log, timers: deps.timers, random: deps.random });
    gw.on('state', (s, why) => {
      // Reading message text not allowed (yet): again without it.
      if (s === 'error' && why === 'disallowed-intents' && contentOk) { contentOk = false; st.content = false; connectGw(); return; }
      st.state = s; st.error = s === 'error' ? why || null : null;
      if (s !== 'online') st.guilds.clear();
      tell();
    });
    gw.on('dispatch', (t, d) => {
      if (t === 'READY') { st.user = d.user || st.user; for (const g of d.guilds || []) st.guilds.set(g.id, { id: g.id, name: g.name || '', channels: new Map() }); tell(); }
      else if (t === 'GUILD_CREATE' || t === 'GUILD_UPDATE') {
        // (its text channels by name, kept up to date below: where #now-playing is)
        const old = st.guilds.get(d.id), channels = Array.isArray(d.channels) ? new Map(d.channels.filter((c) => c.type === 0).map((c) => [c.id, c.name])) : (old && old.channels) || new Map();
        st.guilds.set(d.id, { id: d.id, name: d.name || '', channels });
        tell();
      } else if (t === 'CHANNEL_CREATE' || t === 'CHANNEL_UPDATE' || t === 'CHANNEL_DELETE') {
        const g = st.guilds.get(d.guild_id);
        if (g) { if (t === 'CHANNEL_DELETE' || d.type !== 0) g.channels.delete(d.id); else g.channels.set(d.id, d.name); }
      }
      else if (t === 'GUILD_DELETE') { if (!d.unavailable) st.guilds.delete(d.id); tell(); }
      else if (t === 'INTERACTION_CREATE') onInteraction(d);
      if (deps.onEvent) { try { deps.onEvent(t, d); } catch (e) { log(`event ${t}: ${e.message}`); } }
    });
    gw.connect();
  }
  function stop() { if (gw) { gw.stop(); gw = null; } st.state = 'off'; st.guilds.clear(); tell(); }
  // Taken away: its commands deleted (from every server and your account).
  async function removeCommands() { if (st.app) { try { await rest.req('PUT', `/applications/${st.app.id}/commands`, []); } catch (e) { log(`remove: ${e.message}`); } } }
  return { start, stop, status, rest, removeCommands, presence: (a, st) => gw && gw.presence(a, st), get app() { return st.app; }, get owners() { return st.owners; }, get id() { return st.user && st.user.id; }, get appId() { return st.app && st.app.id; }, inGuild: (g) => st.guilds.has(g),
    // The servers it's in with a text channel of that name: [{ guildId, channelId }].
    channelsNamed: (name) => [...st.guilds.values()].map((g) => { for (const [id, n] of g.channels || []) if (n === name) return { guildId: g.id, channelId: id }; return null; }).filter(Boolean),
    get avatarUrl() { const u = st.user; return u && u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${u.avatar.startsWith('a_') ? 'gif' : 'png'}?size=128` : null; },
  };
}

// ---------- The now-playing card (#now-playing, /np) ----------
// One per Nabbit per server, edited as the songs change:
//   🎵 **Artist**
//   Song
//   *Album*
//   ▶ started 2 minutes ago   (⏸ Paused / 💤 Offline)
const md = (x) => String(x || '').replace(/([\\*_`~|>#\-\[\]()])/g, '\\$1').replace(/\s+/g, ' ').trim();
const CARD_COL = { playing: 0xd93636, paused: 0x6b6475, offline: 0x2b2a3a, idle: 0x2b2a3a };
// o: { owner, avatarUrl, now: { title, artist, album }, state: playing|paused|idle|offline, since (ms), thumb (url) }
function cardEmbed(o = {}) {
  const n = o.now || {}, state = o.state || 'idle';
  const lines = [];
  if (o.hidden) lines.push('🔒 *Keeping what\'s playing to themselves*');
  else if (n.title) {
    if (n.artist) lines.push(`🎵 **${md(n.artist).slice(0, 200)}**`);
    lines.push(n.artist ? md(n.title).slice(0, 250) : `🎵 **${md(n.title).slice(0, 250)}**`);
    if (n.album) lines.push(`*${md(n.album).slice(0, 200)}*`);
  } else lines.push('*Nothing playing*');
  // Listening together: with whom.
  if (o.along && state !== 'offline') lines.push('', o.along);
  // Song of the day (yesterday's most played), under the song.
  if (o.sotd && o.sotd.title && state !== 'offline') lines.push('', `🌟 Song of the day: *${md(o.sotd.title).slice(0, 150)}*${o.sotd.artist ? ` — ${md(o.sotd.artist).slice(0, 100)}` : ''}`);
  const at = o.since ? Math.floor(o.since / 1000) : 0;
  const foot = state === 'playing' ? `▶ ${at ? `started <t:${at}:R>` : 'Playing'}` : state === 'paused' ? '⏸ Paused' : state === 'offline' ? `💤 Offline${at ? ` · since <t:${at}:R>` : ''}` : '';
  if (foot) lines.push('', foot);
  return {
    author: { name: botName(o.owner), ...(o.avatarUrl ? { icon_url: o.avatarUrl } : {}) },
    description: lines.join('\n').slice(0, 4000),
    color: CARD_COL[state] || CARD_COL.idle,
    ...(o.thumb && n.title && !o.hidden && state !== 'offline' ? { thumbnail: { url: o.thumb } } : {}),
  };
}

// Buttons under the card: listen to it yourself (a search on YouTube Music and Spotify: no link to the
// file itself, nothing streamed).
function listenRow(now) {
  if (!now || !now.title) return null;
  const q = [now.artist, now.title].filter(Boolean).join(' ').slice(0, 200);
  return { type: 1, components: [
    { type: 2, style: 5, label: 'YouTube Music', emoji: { name: '▶️' }, url: `https://music.youtube.com/search?q=${encodeURIComponent(q)}` },
    { type: 2, style: 5, label: 'Spotify', emoji: { name: '🎧' }, url: `https://open.spotify.com/search/${encodeURIComponent(q)}` },
  ] };
}

// The card's controls: ⏯ ⏭ ❤ (its owner's), and Request a song (anyone).
function controlRow(state, { requests = true } = {}) {
  if (state === 'offline' || state === 'idle') return null;
  const b = (id, emoji, style = 2, label) => ({ type: 2, style, custom_id: id, emoji: { name: emoji }, ...(label ? { label } : {}) });
  return { type: 1, components: [
    b('ctl:pp', state === 'playing' ? '⏸️' : '▶️'), b('ctl:next', '⏭️'), b('ctl:like', '❤️'),
    ...(requests ? [b('req', '🙋', 1, 'Request a song')] : []),
  ] };
}
// The form for a request (a modal).
const requestForm = () => ({
  custom_id: 'reqform', title: 'Request a song',
  components: [{ type: 1, components: [{ type: 4, custom_id: 'q', label: 'Song (and artist)', style: 1, min_length: 2, max_length: 150, required: true, placeholder: 'Creep Radiohead' }] }],
});

// ---------- Together: Nabbits talking in #nabbit-sync ----------
// A message mentions the Nabbits it's for (so they get it even without reading every message):
//   <@id> <@id> nabbit:<verb> {json}
// verbs: join (guest → host), welcome / no / bye / sync / crew / queue (host → guests), leave / add / vote (guest → host).
// join and welcome carry the sender's Nabbit as a picture (sheet.png); crew carries who's there (crew.json).
const SYNC_VERBS = ['join', 'welcome', 'no', 'bye', 'sync', 'leave', 'add', 'vote', 'crew', 'queue', 'ready',
  // Friends: friend (asking) / friendok / friendno / unfriend; ask (→ profile); plask (→ pl); pladd, req (→ reqd).
  'friend', 'friendok', 'friendno', 'unfriend', 'ask', 'profile', 'plask', 'pl', 'pladd', 'req', 'reqd',
  // Chat: msg (→ msgok: got it), msgre (a reaction).
  'msg', 'msgok', 'msgre',
  // A picture or clip in the chat (friend-file.js): fileask (→ filego, or fileno), file (→ msgok).
  'fileask', 'filego', 'fileno', 'file'];
function syncMsg(verb, data, to) {
  const ids = (to || []).filter((x) => /^\d{5,25}$/.test(x)).slice(0, 20);
  const json = JSON.stringify(data || {});
  return { content: `${ids.map((x) => `<@${x}>`).join(' ')} nabbit:${verb} ${json}`.slice(0, 2000), allowed_mentions: { users: ids } };
}
// A message → { verb, data } (or null: not one of these).
function parseSync(content) {
  const m = /(?:^|\s)nabbit:([a-z]+)\s*(\{[\s\S]*\})?\s*$/.exec(String(content || ''));
  if (!m || !SYNC_VERBS.includes(m[1])) return null;
  let data = {};
  if (m[2]) { try { data = JSON.parse(m[2]); } catch { return null; } }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  return { verb: m[1], data };
}
// The song a host is on, to send: { title, artist, album, pos (s), playing, sent (ms) }.
function syncState(now, at = Date.now()) {
  if (!now || !now.has || !now.title) return { title: '', playing: false, sent: at };
  const cut = (x, n) => String(x || '').slice(0, n);
  return { title: cut(now.title, 200), artist: cut(now.artist, 150), album: cut(now.album, 150), pos: Math.max(0, Math.round((Number(now.position) || 0) * 100) / 100), playing: !!now.playing, sent: at };
}

// ---------- Recaps (from the listening history: hopped.js lines { t, s, title, artist, album, key }) ----------
const firstArtist = (a) => String(a || '').split(/\s*(?:,|;|&| feat\.? | ft\.? | x )\s*/i)[0].trim();
// The plays between from and to (ms) → { secs, plays, songs, artists, topArtists, topSongs, topAlbum }.
function listenStats(entries, from, to) {
  const list = (entries || []).filter((e) => e && e.t >= from && e.t < to && e.s > 0);
  const add = (m, k, e, extra) => { if (!k) return; const x = m.get(k) || { plays: 0, secs: 0, ...extra }; x.plays++; x.secs += e.s; m.set(k, x); };
  const ar = new Map(), so = new Map(), al = new Map();
  let secs = 0;
  for (const e of list) {
    secs += e.s;
    const a = firstArtist(e.artist);
    add(ar, a.toLowerCase(), e, { name: a });
    add(so, `${(e.title || '').toLowerCase()}|${a.toLowerCase()}`, e, { title: e.title || 'Untitled', artist: a });
    if (e.album) add(al, `${e.album.toLowerCase()}|${a.toLowerCase()}`, e, { album: e.album, artist: a });
  }
  const top = (m, n) => [...m.values()].sort((x, y) => y.plays - x.plays || y.secs - x.secs).slice(0, n);
  return { secs, plays: list.length, songs: so.size, artists: ar.size, topArtists: top(ar, 5), topSongs: top(so, 5), topAlbum: top(al, 1)[0] || null };
}
// Yesterday's most played (two plays at least), for the card.
function songOfDay(entries, dayStart) {
  const st = listenStats(entries, dayStart, dayStart + 86400000);
  const s = st.topSongs[0];
  return s && s.plays >= 2 ? { title: s.title, artist: s.artist, plays: s.plays } : null;
}
const hm = (secs) => { const m = Math.round(secs / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; };
// The week in music, as an embed.
function recapEmbed(st, { owner, avatarUrl, from, to } = {}) {
  const n = (x) => x.toLocaleString('en-US');
  const fields = [];
  if (st.topArtists.length) fields.push({ name: '🔥 Top artists', value: st.topArtists.map((a, i) => `${i + 1}. **${md(a.name).slice(0, 80)}** · ${n(a.plays)} play${a.plays === 1 ? '' : 's'}`).join('\n').slice(0, 1024) });
  if (st.topSongs.length) fields.push({ name: '🎶 Top songs', value: st.topSongs.map((x, i) => `${i + 1}. *${md(x.title).slice(0, 80)}*${x.artist ? ` — ${md(x.artist).slice(0, 60)}` : ''} · ${n(x.plays)}`).join('\n').slice(0, 1024) });
  if (st.topAlbum) fields.push({ name: '💿 Top album', value: `*${md(st.topAlbum.album).slice(0, 150)}* — ${md(st.topAlbum.artist).slice(0, 80)} · ${n(st.topAlbum.plays)} plays`.slice(0, 1024) });
  const day = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return {
    author: { name: botName(owner), ...(avatarUrl ? { icon_url: avatarUrl } : {}) },
    title: '📊 The week in music',
    description: st.plays ? `⏱️ ${hm(st.secs)} listened · 🎵 ${n(st.plays)} plays · 🎤 ${n(st.artists)} artist${st.artists === 1 ? '' : 's'}` : '*Nothing played this week.*',
    fields, color: 0xd93636,
    ...(from && to ? { footer: { text: `${day(from)} – ${day(to - 1)}` } } : {}),
  };
}

// ---------- Its profile ----------
// The bot's bio is the app's description (400 characters at most): its owner's level, top artist this
// week, since when, and their files. Ours to rewrite: empty, Nabbit's own, or an earlier bio (it has
// the Nabbit server's link); one you wrote yourself stays.
const BIO_MAX = 400;
const ourBio = (d) => !d || /^A Nabbit:/.test(d) || d.includes(NABBIT_SERVER.invite);
// o: { owner, level, topArtist, since (ms), files: { albums, songs, bytes, secs }, fmtLong }
function bioText(o = {}) {
  const lines = [];
  const top = o.hidden ? '' : String(o.topArtist || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (o.level) lines.push(`⭐ Level ${o.level}`);
  if (top) lines.push(`🔥 Top artist this week: ${top}`);
  if (o.since && Number.isFinite(o.since)) lines.push(`🎧 Listening with Nabbit since ${new Date(o.since).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`);
  const f = o.files;
  if (f && f.songs) {
    const size = f.bytes >= 1e12 ? `${(f.bytes / 1e12).toFixed(2)} TB` : f.bytes >= 1e9 ? `${(f.bytes / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(f.bytes / 1e6))} MB`;
    lines.push(`💿 ${f.albums.toLocaleString('en-US')} album${f.albums === 1 ? '' : 's'} · 🎵 ${f.songs.toLocaleString('en-US')} song${f.songs === 1 ? '' : 's'}`);
    lines.push([`💾 ${size}`, o.fmtLong ? `⏱️ ${o.fmtLong(f.secs)}` : ''].filter(Boolean).join(' · '));
  }
  const tail = `🐰 ${botName(o.owner)} runs on their PC while Nabbit is open.\n🏠 The Nabbit server: ${NABBIT_SERVER.invite}`;
  let out = `${lines.join('\n')}${lines.length ? '\n\n' : ''}${tail}`;
  if (out.length > BIO_MAX) out = `${lines.join('\n').slice(0, BIO_MAX - tail.length - 3)}\n\n${tail}`;
  return out.slice(0, BIO_MAX);
}
// A pixel picture for a GIF (bot-look.js): { w, h, pal (≤ 63 colours), frames: [base64 w × h], delays }.
function lookCheck(o, max = {}) {
  const MW = max.w || 160, MH = max.h || 80, MF = max.frames || 16;
  if (!o || typeof o !== 'object') return null;
  const w = Number(o.w), h = Number(o.h);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 8 || h < 8 || w > MW || h > MH) return null;
  if (!Array.isArray(o.pal) || !o.pal.length || o.pal.length > 63 || !o.pal.every((c) => /^#[0-9a-f]{6}$/i.test(c))) return null;
  if (!Array.isArray(o.frames) || !o.frames.length || o.frames.length > MF || !Array.isArray(o.delays) || o.delays.length !== o.frames.length) return null;
  const frames = [];
  for (const f of o.frames) {
    if (typeof f !== 'string' || f.length > w * h * 2) return null;
    const px = Buffer.from(f, 'base64');
    if (px.length !== w * h || px.some((k) => k > o.pal.length)) return null;
    frames.push(px);
  }
  const bg = /^#[0-9a-f]{6}$/i.test(o.bg || '') ? o.bg : '#141218';
  return { w, h, pal: o.pal.map((c) => c.toLowerCase()), frames, delays: o.delays.map((d) => Math.max(2, Math.min(1000, Math.round(Number(d) || 10)))), bg };
}

module.exports = { md, syncMsg, parseSync, syncState, SYNC_VERBS, controlRow, requestForm, listenRow, listenStats, songOfDay, recapEmbed, firstArtist, cardEmbed, multipart, BIO_MAX, ourBio, bioText, lookCheck, API, GATEWAY, PORTAL, NABBIT_SERVER, DESCRIPTION, accountInstallUrl, setupServer, INTENTS, I, PERMISSIONS, COMMANDS, FLAG_MESSAGE_CONTENT_LIMITED, tokenLike, idFromToken, inviteUrl, botName, createRest, createGateway, createBot, makeContext, DiscordError };
