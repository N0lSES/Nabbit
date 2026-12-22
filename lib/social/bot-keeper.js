'use strict';
// Nabbit Bot (nabbit-bot/, from Toolbox → Apps): a small program that keeps the Discord bot online while
// Nabbit is closed. This is Nabbit's end: while both run, Nabbit says hello every 15 seconds (so the other
// stays off Discord) and passes on what it needs; closing, it says bye and the other takes over.
// It's found by the link.json it writes while it runs, and spoken to on 127.0.0.1 only.
const fs = require('fs');
const path = require('path');

const EVERY = 15000;

/** link.json → { port, key }, or null (not running, or not a link). */
function readLink(file) {
  try {
    const l = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Number.isInteger(l.port) && l.port > 0 && l.port < 65536 && /^[0-9a-f]{48}$/.test(l.key) ? { port: l.port, key: l.key } : null;
  } catch { return null; }
}

// o: { dir, fetch, about() → what's said in a hello (or null: the bot's off), onAsked([{ user, q }]), onPlay({ q, hook }), ready() }
function createKeeper(o) {
  const link = () => readLink(path.join(o.dir, 'link.json'));
  let timer = 0, there = false, got = [], shown = new Set();
  async function post(what, body, wait = 3000) {
    const l = link();
    if (!l) { there = false; return null; }
    try {
      const r = await o.fetch(`http://127.0.0.1:${l.port}/api/${what}`, { method: 'POST', headers: { 'X-Nabbit-Bot': l.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(wait) });
      there = r.ok;
      return r.ok ? await r.json() : null;
    } catch { there = false; return null; }
  }
  async function hello() {
    if (!link()) { there = false; return; }
    const a = await o.about();
    if (!a) return;
    const sent = got, r = await post('hello', { ...a, ready: !!(o.ready && o.ready()), got: sent });
    if (!r) return;
    got = got.filter((x) => !sent.includes(x));
    const fresh = (Array.isArray(r.asked) ? r.asked : []).filter((x) => x && typeof x.q === 'string' && !shown.has(x.id));
    for (const x of fresh) { shown.add(x.id); got.push(x.id); }
    if (fresh.length) o.onAsked(fresh.map((x) => ({ user: String(x.user || 'Someone').slice(0, 60), q: x.q.slice(0, 150) })));
    if (r.play && typeof r.play.q === 'string') o.onPlay({ q: r.play.q.slice(0, 200), hook: r.play.hook || null });
  }
  return {
    hello,
    /** The bot's on: hello now, and from now on. */
    async start() { this.stop(); timer = setInterval(() => hello().catch(() => {}), EVERY); if (timer.unref) timer.unref(); await hello().catch(() => {}); },
    stop() { clearInterval(timer); timer = 0; },
    /** Nabbit is closing (or its own bot was turned off with nothing to take over: nothing is said). */
    async bye() { this.stop(); if (!there) return; const a = await o.about(true); if (a) await post('bye', { ...a, got }, 2000); },
    /** The bot taken away in Nabbit: its token is forgotten there too. */
    forget: () => post('set', { token: '' }),
    /** Closed, so its files can be replaced or removed. forget: it no longer starts with Windows. */
    async quit(forget = false) {
      const f = path.join(o.dir, 'link.json');
      if (!(await post('quit', { forget }))) return;
      for (let k = 0; k < 20 && fs.existsSync(f); k++) await new Promise((r) => setTimeout(r, 150));
      await new Promise((r) => setTimeout(r, 700));
    },
    running: () => !!link(),
    get there() { return there; },
  };
}

module.exports = { createKeeper, readLink, EVERY };
