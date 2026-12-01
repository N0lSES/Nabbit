// Runs in the Spotify web player's own page (so it can see what the page loads): copies the answers the
// page gets for your home, your library and a playlist's songs over to spotify.js (the extension's side),
// which keeps only names and song lists. Your sign-in never leaves the page. Nothing is passed on until
// spotify.js says sync is on in Nabbit. When Nabbit opened this tab to sync a playlist, the rest of its
// songs are asked for the way the page itself asks for them as you scroll (a page at a time, slowly).
(() => {
  if (window.__nabbitSp) return;
  window.__nabbitSp = true;
  const PATH = /\/pathfinder\/v\d+\/query/;
  let on = false;
  const early = []; // answers from before spotify.js was ready (a few)
  const templates = new Map(); // request name → { url, init, vars, method } (to ask for more pages)
  const emit = (msg) => {
    if (!on) { if (early.length < 30) early.push(msg); return; }
    document.dispatchEvent(new CustomEvent('nabbit-sp-data', { detail: JSON.stringify(msg) }));
  };
  // A request's name and variables (GET: in the address; POST: in the body).
  function describe(url, init) {
    try {
      const u = new URL(url, location.href);
      if (!PATH.test(u.pathname)) return null;
      let op = u.searchParams.get('operationName') || '', vars = {};
      try { vars = JSON.parse(u.searchParams.get('variables') || '{}'); } catch { vars = {}; }
      if (init && typeof init.body === 'string') {
        try { const b = JSON.parse(init.body); op = b.operationName || op; vars = b.variables || vars; } catch { /* not JSON */ }
      }
      return { op, vars: vars && typeof vars === 'object' ? vars : {} };
    } catch { return null; }
  }
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input && input.url;
    const d = url ? describe(url, init) : null;
    const p = realFetch.apply(this, arguments);
    if (d) {
      if (typeof input === 'string' && 'offset' in d.vars) templates.set(d.op, { url, init: init || {}, vars: d.vars });
      p.then((res) => { if (res && res.ok) res.clone().json().then((json) => emit({ op: d.op, vars: d.vars, json })).catch(() => {}); }).catch(() => {});
    }
    return p;
  };
  // Asks for a list's next pages (op's own request with another offset) until it's all there.
  async function pageAll(target) {
    const fits = ([op, t]) => (target === 'liked' ? /tracks/i.test(op) && /librar/i.test(op)
      : target === 'library' ? /librar/i.test(op) && !/tracks|episodes/i.test(op) : t.vars.uri === target);
    const pick = [...templates.entries()].reverse().find(fits);
    if (!pick) return false;
    const [op, t] = pick;
    // 100 at a time; if that's refused, as many as the page itself asks for.
    const own = Math.max(10, Math.min(100, Number(t.vars.limit) || 25));
    let limit = 100, offset = 0, total = Infinity;
    for (let n = 0; n < 300 && offset < total; n++) {
      const vars = { ...t.vars, offset, limit };
      let url = t.url, init = { ...t.init };
      if (typeof init.body === 'string') { try { const b = JSON.parse(init.body); b.variables = vars; init.body = JSON.stringify(b); } catch { return false; } }
      else { const u = new URL(url, location.href); u.searchParams.set('variables', JSON.stringify(vars)); url = u.toString(); }
      let json;
      try {
        const res = await realFetch.call(window, url, init);
        if (!res.ok) { if (limit > own) { limit = own; continue; } break; }
        json = await res.json();
      } catch { break; }
      const tc = findTotal(json);
      if (tc != null) total = tc;
      emit({ op, vars, json, paged: true });
      const got = countItems(json);
      if (!got) break;
      offset += got;
      await new Promise((r) => setTimeout(r, 300));
    }
    return offset >= total || total === Infinity ? true : 'partial';
  }
  function findTotal(o, d = 0) {
    if (!o || typeof o !== 'object' || d > 12) return null;
    if (typeof o.totalCount === 'number' && Array.isArray(o.items)) return o.totalCount;
    for (const k of Object.keys(o)) { const r = findTotal(o[k], d + 1); if (r != null) return r; }
    return null;
  }
  function countItems(o, d = 0) {
    if (!o || typeof o !== 'object' || d > 12) return 0;
    if (typeof o.totalCount === 'number' && Array.isArray(o.items)) return o.items.length;
    for (const k of Object.keys(o)) { const r = countItems(o[k], d + 1); if (r) return r; }
    return 0;
  }
  document.addEventListener('nabbit-sp-cmd', async (e) => {
    let cmd = {};
    try { cmd = JSON.parse(e.detail || '{}'); } catch { return; }
    if (cmd.op === 'on') { on = true; for (const m of early.splice(0)) emit(m); }
    if (cmd.op === 'page-all' && on) {
      const target = String(cmd.target || '');
      // The page's first request for the list may not have gone yet: wait for it (up to 15 s).
      let ok = false;
      for (let i = 0; i < 30 && !ok; i++) { ok = await pageAll(target); if (!ok) await new Promise((r) => setTimeout(r, 500)); }
      ok = ok === true;
      document.dispatchEvent(new CustomEvent('nabbit-sp-data', { detail: JSON.stringify({ done: target, ok }) }));
    }
  });
})();
