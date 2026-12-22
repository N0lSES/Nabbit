'use strict';
// Nabbit Bot's thinking: whose turn it is to be online (Nabbit's, or this program's), and what the bot
// answers while Nabbit is closed. main.js gives it Discord, the clock and the files.
//
// The same bot can't be answered for twice, so only one of the two is ever connected:
//   Nabbit open    it says hello every 15 seconds → this program stays off Discord
//   Nabbit closed  it says bye, or its hellos stop for 45 seconds → this program connects
const lib = require('../lib/social/discord-bot');

const QUIET = 45000, TICK = 5000, KEEP = 10; // requests kept while Nabbit's closed
const RED = 0xd93636;
const text = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const songLine = (x) => `**${lib.md(text(x.title, 120))}**${x.artist ? ` — ${lib.md(text(x.artist, 80))}` : ''}`;

/** What Nabbit says about itself (its hello) → only the parts used here, each the kind it should be. */
function readHello(o) {
  if (!o || typeof o !== 'object') return null;
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  const last = obj(o.last), exe = obj(o.exe);
  return {
    owner: text(o.owner, 40), version: text(o.version, 20), hidden: !!o.hidden, off: !!o.off, requests: o.requests !== 'off',
    last: last && last.title ? { title: text(last.title, 250), artist: text(last.artist, 200), album: text(last.album, 200), at: Number(last.at) || 0 } : null,
    recap: obj(o.recap), servers: obj(o.servers) || {}, cards: obj(o.cards) || {}, done: obj(o.done), nabbitGuild: o.nabbitGuild ? String(o.nabbitGuild) : null,
    commands: Array.isArray(o.commands) && o.commands.length ? o.commands : null,
    exe: exe && typeof exe.file === 'string' ? { file: exe.file, args: (Array.isArray(exe.args) ? exe.args : []).map(String).slice(0, 4) } : null,
  };
}

// deps: { fetch, WebSocket, getToken() , setToken(t), store { get(), set(patch) }, openNabbit(exe) → bool, log, now, onChange }
function createBrain(deps) {
  const now = deps.now || Date.now, log = deps.log || (() => {});
  const make = deps.createBot || lib.createBot;
  const get = () => deps.store.get(), set = (p) => deps.store.set(p);
  let tried = 0; // when it last tried to connect
  let bot = null, st = { state: 'off', error: null }, heard = 0, ticked = now(), play = null, making = null;
  const lastAsk = new Map(); // who asked for a song, when
  const about = () => get().about || {};
  const owner = () => about().owner || 'its owner';
  const wanted = () => get().on !== false && !about().off; // (off: turned off in Nabbit)
  const nabbitOpen = () => !!heard && now() - heard < QUIET;
  const changed = () => { if (deps.onChange) deps.onChange(); };

  const closed = (ctx) => ctx.reply(`💤 Nabbit is closed right now.${ctx.isOwner && about().exe && get().canOpen !== false ? ' `/play` opens it.' : ''}`, { ephemeral: true });
  const onlyOwner = (ctx) => ctx.reply(`Only ${owner()} can use that.`, { ephemeral: true });
  const who = (ctx) => text((ctx.it.member && ctx.it.member.nick) || ctx.user.global_name || ctx.user.username || 'Someone', 60);

  const handlers = {
    async nabbit(ctx) {
      const a = about(), l = !a.hidden && a.last;
      await ctx.reply({ embeds: [{ title: lib.botName(a.owner), color: RED, footer: { text: 'Nabbit Bot' },
        description: `💤 Nabbit is closed.${l ? `\n\nLast played: ${songLine(l)}${l.at ? ` · <t:${Math.floor(l.at / 1000)}:R>` : ''}` : ''}` }], allowed_mentions: { parse: [] } }, { ephemeral: !ctx.guildId });
    },
    async np(ctx) {
      if (!ctx.isOwner) { await onlyOwner(ctx); return; }
      const a = about();
      if (a.hidden) { await ctx.reply('🔒 You\'re not sharing what you play (Settings → Discord: Off).', { ephemeral: true }); return; }
      if (!a.last) { await closed(ctx); return; }
      await ctx.reply({ embeds: [lib.cardEmbed({ owner: a.owner, avatarUrl: bot && bot.avatarUrl, now: a.last, state: 'offline', since: a.last.at })], allowed_mentions: { parse: [] } });
    },
    async recap(ctx) {
      if (!ctx.isOwner) { await onlyOwner(ctx); return; }
      const r = about().recap;
      if (!r) { await closed(ctx); return; }
      await ctx.reply({ embeds: [r], allowed_mentions: { parse: [] } });
    },
    // Opens Nabbit on this PC (its owner only), and the song plays once it's up.
    async play(ctx) {
      if (!ctx.isOwner) { await onlyOwner(ctx); return; }
      const a = about(), q = text(ctx.options.song, 200);
      if (!a.exe || get().canOpen === false) { await ctx.reply('💤 Nabbit is closed, and opening it from here is turned off (Nabbit Bot on your PC).', { ephemeral: true }); return; }
      if (!(await deps.openNabbit(a.exe))) { await ctx.reply('💤 Nabbit is closed, and it couldn\'t be opened.', { ephemeral: true }); return; }
      play = q ? { q, hook: ctx.hook, at: now() } : null;
      await ctx.reply(q ? `🐇 Opening Nabbit to play “${lib.md(q)}”…` : '🐇 Opening Nabbit…', { ephemeral: !ctx.guildId });
    },
    // 🙋 Request a song: kept, and shown in Nabbit the next time it's open.
    async req(ctx) {
      if (!about().requests) { await ctx.reply('Requests are off for this Nabbit.', { ephemeral: true }); return; }
      if ((get().asked || []).length >= KEEP) { await ctx.reply(`${owner()} has a lot of requests waiting already: try again another time.`, { ephemeral: true }); return; }
      if (now() - (lastAsk.get(ctx.user.id) || -Infinity) < 60000) { await ctx.reply('One request a minute, please.', { ephemeral: true }); return; }
      await ctx.modal(lib.requestForm());
    },
    async reqform(ctx) {
      const q = text(ctx.fields.q, 150), had = get().asked || [];
      if (!q) { await ctx.reply('Type a song to ask for.', { ephemeral: true }); return; }
      if (!about().requests || had.length >= KEEP) { await ctx.reply('That one couldn\'t be kept. Try again another time.', { ephemeral: true }); return; }
      lastAsk.set(ctx.user.id, now());
      set({ asked: [...had, { id: `${now().toString(36)}-${had.length}`, user: who(ctx), q, at: now() }] });
      await ctx.reply(`🙋 Kept “${lib.md(q)}” for ${owner()}: Nabbit is closed, so they'll see it when it's open again.`, { ephemeral: true });
      changed();
    },
    async 'add-my-nabbit'(ctx) { await ctx.reply('💤 Open Nabbit first, then ask again.', { ephemeral: true }); },
    async setup(ctx) { await ctx.reply('💤 Open Nabbit first, then run `/setup` again.', { ephemeral: true }); },
    async 'auto:playlist'() { return []; },
  };
  // Everything else needs the player: said so (not "I don't know that one").
  const all = new Proxy(handlers, { get: (t, k) => (Object.hasOwn(t, k) ? t[k] : typeof k !== 'string' || k.startsWith('auto:') ? undefined : async (ctx) => { await (ctx.isOwner ? closed(ctx) : onlyOwner(ctx)); }) });

  // The "Offline" cards Nabbit left in #now-playing get their Request a song button back.
  async function cards(b) {
    const a = about();
    if (!a.requests || a.hidden) return;
    const row = { type: 1, components: [{ type: 2, style: 1, custom_id: 'req', emoji: { name: '🙋' }, label: 'Request a song' }] };
    for (const c of Object.values(a.cards || {})) {
      if (!c || !/^\d+$/.test(String(c.ch)) || !/^\d+$/.test(String(c.msg)) || bot !== b) continue;
      try { await b.rest.req('PATCH', `/channels/${c.ch}/messages/${c.msg}`, { components: [row] }); } catch (e) { log(`card: ${e.status || ''} ${e.message}`); }
    }
  }
  function leave() { if (!bot) return; const b = bot; bot = null; st = { state: 'off', error: null }; b.stop(); log('off: Nabbit has it'); }
  async function connect() {
    const token = await deps.getToken();
    // (looked at again: Nabbit may have opened, or it may have been turned off, meanwhile)
    if (!token || bot || nabbitOpen() || !wanted()) return;
    const a = about();
    const me = make({
      fetch: deps.fetch, WebSocket: deps.WebSocket, token, log, handlers: all, owner: a.owner, asIs: !!a.done, done: a.done, commands: a.commands || undefined, nabbitGuild: a.nabbitGuild,
      saveDone: (x) => set({ about: { ...about(), done: x } }), saveNabbitGuild: (g) => set({ about: { ...about(), nabbitGuild: g } }),
      onStatus: (s) => {
        if (bot !== me) return;
        const was = st.state;
        st = s;
        if (s.state === 'online' && was !== 'online') { me.presence(null, 'idle'); setTimeout(() => cards(me), 1500).unref?.(); }
        changed();
      },
      // A server set up with /setup: each newly let-in Nabbit still gets the Nabbits role.
      onEvent: (t, d) => {
        if (t !== 'GUILD_MEMBER_ADD' || !d || !d.user || !d.user.bot || d.user.id === me.id) return;
        const cfg = (about().servers || {})[d.guild_id];
        if (cfg && cfg.roleId) me.rest.req('PUT', `/guilds/${d.guild_id}/members/${d.user.id}/roles/${cfg.roleId}`).catch((e) => log(`role: ${e.message}`));
      },
    });
    tried = now();
    bot = me; st = { state: 'connecting', error: null };
    log('connecting: Nabbit is closed');
    await me.start();
    if (bot !== me) me.stop(); // (Nabbit opened while it was starting)
  }
  // Whoever's turn it is.
  function settle() {
    if (nabbitOpen() || !wanted()) { leave(); return Promise.resolve(); }
    // (no internet yet when Windows starts: again every minute; a wrong token waits for a new one)
    if (bot && st.state === 'error' && /^Couldn't reach/.test(st.error || '') && now() - tried > 60000) { bot.stop(); bot = null; }
    if (bot) return Promise.resolve();
    if (!making) making = connect().catch((e) => log(`start: ${e.message}`)).finally(() => { making = null; });
    return making;
  }
  function tick() {
    const t = now();
    if (heard && t - ticked > 4 * TICK) heard = t; // the PC was asleep: Nabbit gets time to say hello again
    ticked = t;
    if (play && t - play.at > 10 * 60000) play = null;
    return settle();
  }
  return {
    settle, tick, handlers: all, leave,
    /** Nabbit is open: what it says is kept; → what happened meanwhile. */
    async hello(o) {
      const a = readHello(o);
      if (!a) throw new Error('Not a hello.');
      heard = now();
      leave();
      if (o.token && lib.tokenLike(o.token)) await deps.setToken(lib.tokenLike(o.token));
      const got = new Set(Array.isArray(o.got) ? o.got.map(String) : []);
      const s = get();
      set({ about: { ...a, recap: a.recap || (s.about || {}).recap || null }, asked: (s.asked || []).filter((x) => !got.has(x.id)) });
      const out = { ok: true, asked: o.ready ? get().asked || [] : [], play: o.ready ? play : null };
      if (o.ready) play = null;
      changed();
      return out;
    },
    /** Nabbit is closing: taken over right away. */
    async bye(o) { if (o && o.owner !== undefined) await this.hello(o); heard = 0; settle(); return { ok: true }; },
    async setToken(t) {
      const ok = t ? lib.tokenLike(t) : '';
      if (t && !ok) throw new Error('That doesn\'t look like a bot token (Bot → Reset Token → Copy).');
      if (bot) { const b = bot; bot = null; st = { state: 'off', error: null }; b.stop(); }
      await deps.setToken(ok);
      if (!ok) set({ about: {}, asked: [] }); else set({ about: { ...about(), done: null, off: false } }); // (maybe another bot: looked at afresh)
      return settle();
    },
    async state() {
      const s = get(), a = about();
      return { on: s.on !== false, canOpen: s.canOpen !== false, hasToken: !!(await deps.getToken()), nabbitOpen: nabbitOpen(), linked: !!a.version, offInNabbit: !!a.off, owner: a.owner || '', state: st.state, error: st.error || null,
        name: st.bot ? st.bot.name : a.owner ? lib.botName(a.owner) : '', guilds: (st.guilds || []).length, invite: st.bot ? st.invite : null, asked: (s.asked || []).map((x) => ({ user: x.user, q: x.q, at: x.at })) };
    },
  };
}

module.exports = { createBrain, readHello, QUIET, TICK };
