// Movies & TV (the Video section's home page → Movies & TV): films and shows to browse, with posters,
// backdrops, cast, seasons and episodes, related titles, trailers and where to stream them (TMDB's,
// through Nabbit's own server, so no key is needed: movies-tv.js). What plays is yours: your own files (matched here by name and year,
// or show name and episode) and your own Jellyfin, Emby or Plex server (matched there by TMDB id).
// video-player.js gives it its page (window.MoviesTv.show(el)) and plays what it asks (VideoPlayer.open).
(() => {
  const api = window.api;
  if (!api || !api.mtvConfig) return;
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const clean = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const btn = (cls, label, fn, title) => { const b = h('button', cls, label); b.type = 'button'; if (title) b.title = title; b.onclick = fn; return b; };
  const ext = (url) => api.openExternal(url);
  const play = (key) => { if (window.VideoPlayer) window.VideoPlayer.open(key); };
  const hasPluginSources = () => !!(window.NabbitPlugins && window.NabbitPlugins.hasSources && window.NabbitPlugins.hasSources());
  async function playPlugin(query, triggerEl) {
    if (!window.NabbitPlugins || !window.NabbitPlugins.querySources || !api.extStreamRegister) return;
    const prev = triggerEl ? triggerEl.textContent : '';
    if (triggerEl) { triggerEl.disabled = true; triggerEl.textContent = 'Finding…'; }
    try {
      const items = await window.NabbitPlugins.querySources(query);
      if (!items.length) {
        if (window.Player && window.Player.toast) window.Player.toast('No plugin streams found for this title.');
        return;
      }
      const best = items[0];
      const key = await api.extStreamRegister(best);
      play(key);
    } catch (err) {
      if (window.Player && window.Player.toast) window.Player.toast(clean(err) || 'Could not load stream.');
    } finally {
      if (triggerEl) { triggerEl.disabled = false; triggerEl.textContent = prev; }
    }
  }
  async function pickPluginSource(query, triggerEl, hostEl) {
    if (!window.NabbitPlugins || !window.NabbitPlugins.querySources || !api.extStreamRegister || !hostEl) return;
    const old = hostEl.querySelector('.mtv-src-menu');
    if (old) { old.remove(); return; }
    const prev = triggerEl ? triggerEl.textContent : '';
    if (triggerEl) { triggerEl.disabled = true; triggerEl.textContent = 'Finding…'; }
    try {
      const items = await window.NabbitPlugins.querySources({ ...query, all: true });
      const existing = hostEl.querySelector('.mtv-src-menu');
      if (existing) existing.remove();
      const box = h('div', 'mtv-src-menu');
      if (!items.length) {
        box.append(h('span', 'mtv-sub', 'No working sources found.'));
      } else {
        for (const item of items) {
          const b = btn('ghost small', `▶ ${item.label || item.provider}`, async () => {
            b.disabled = true;
            try { const key = await api.extStreamRegister(item); box.remove(); play(key); } catch (err) {
              if (window.Player && window.Player.toast) window.Player.toast(clean(err) || 'Could not open stream.');
              b.disabled = false;
            }
          });
          box.append(b);
        }
      }
      box.append(btn('ghost small', '✕', () => box.remove(), 'Close'));
      hostEl.append(box);
    } catch (err) {
      if (window.Player && window.Player.toast) window.Player.toast(clean(err) || 'Could not find sources.');
    } finally {
      if (triggerEl) { triggerEl.disabled = false; triggerEl.textContent = prev; }
    }
  }

  let root = null, body = null, bar = null, chips = null, kind = '', backBtn = null;
  let conf = null, list = [], have = { movie: new Set(), tv: new Set(), named: {} }, local = null, localAt = 0;
  const stack = []; // views: { v: 'browse' | 'title' | 'person' | 'genre' | 'setup', … , scroll, from: the page it was opened from }
  const viewNow = () => stack[stack.length - 1];

  // ---------- Your own files, matched by name ----------
  const TM = window.TitleMatch;
  async function loadLocal(force) {
    if (!force && local && Date.now() - localAt < 120e3) return local;
    try {
      const sh = await api.vpShows(false);
      const movies = [], shows = [];
      for (const f of (sh && sh.rest) || []) if (f.movie) movies.push({ title: f.movie.title, year: f.movie.year, file: f.file, seen: f.seen });
      for (const s of (sh && sh.shows) || []) {
        const eps = new Map();
        for (const se of s.seasons) for (const e of se.eps) eps.set(`${e.season}:${e.ep}`, { file: e.file, seen: e.seen });
        shows.push({ title: s.name, name: s.name, eps, upNext: s.upNext });
      }
      local = { movies: TM.index(movies), shows: TM.index(shows) };
      localAt = Date.now();
    } catch { local = local || { movies: TM.index([]), shows: TM.index([]) }; }
    return local;
  }
  const localMovie = (t) => (local ? TM.find(local.movies, [t.title, t.original], t.year) : null);
  const localShow = (t) => (local ? TM.find(local.shows, [t.title, t.original], t.year) : null);
  const onPc = (c) => (c.kind === 'movie' ? !!localMovie(c) : !!localShow(c));

  // ---------- Pieces ----------
  // A poster card: the picture (2:3), its title and year; badges for what you have.
  function poster(c) {
    const el = h('button', 'mtv-card');
    el.type = 'button';
    el.dataset.k = `${c.kind}${c.id}`;
    const pic = h('span', 'mtv-pic');
    if (c.poster) { const i = h('img'); i.loading = 'lazy'; i.alt = ''; i.src = c.poster; i.onload = () => i.classList.add('in'); pic.append(i); } else pic.append(h('span', 'mtv-noimg', c.title));
    if (c.rating) pic.append(h('span', 'mtv-rate', `★ ${c.rating.toFixed(1)}`));
    const badges = h('span', 'mtv-badges');
    if (onPc(c)) badges.append(h('i', 'mtv-b pc', 'On this PC'));
    if ((have[c.kind] && have[c.kind].has(c.id)) || (have.named[c.kind] && TM.find(have.named[c.kind], [c.title, c.original], c.year))) badges.append(h('i', 'mtv-b srv', 'On your server'));
    if (badges.childNodes.length) pic.append(badges);
    el.append(pic, h('b', null, c.title), h('span', 'mtv-sub', [c.year, c.kind === 'tv' ? 'Show' : 'Film'].filter(Boolean).join(' · ')));
    el.onclick = () => go({ v: 'title', kind: c.kind, id: c.id });
    return el;
  }
  // A row that scrolls sideways, with ‹ › on its ends.
  function row(titleText, items, more) {
    const sec = h('section', 'mtv-row');
    const hd = h('div', 'mtv-h');
    hd.append(h('b', null, titleText));
    if (more) hd.append(btn('mtv-more', 'See all ›', more));
    const strip = h('div', 'mtv-strip');
    for (const c of items) strip.append(c.nodeType ? c : poster(c));
    const nav = (d) => btn(`mtv-nav ${d < 0 ? 'l' : 'r'}`, d < 0 ? '‹' : '›', () => strip.scrollBy({ left: d * strip.clientWidth * 0.85, behavior: 'smooth' }), d < 0 ? 'Back' : 'More');
    const wrap = h('div', 'mtv-strip-w');
    wrap.append(nav(-1), strip, nav(1));
    sec.append(hd, wrap);
    return sec;
  }
  function grid(items) { const g = h('div', 'mtv-grid'); for (const c of items) g.append(poster(c)); return g; }
  function note(text, ...extra) { const p = h('div', 'mtv-note'); p.append(h('p', null, text), ...extra); return p; }
  const spin = () => h('div', 'mtv-load', 'Loading…');

  // ---------- Getting about ----------
  // (from a card on another page, the search's or My list's: over to this one; Back goes back there)
  function go(v, replace) {
    const from = !replace && window.MoviesTv.visit ? window.MoviesTv.visit() : null;
    if (from) v.from = from; else if (viewNow()) viewNow().scroll = root.scrollTop;
    if (replace) stack.pop();
    stack.push(v);
    paint(true);
  }
  function back() {
    if (stack.length < 2) return;
    const v = stack.pop();
    if (v.from && window.MoviesTv.leave) { window.MoviesTv.leave(v.from); return; }
    paint(false);
  }

  function makeBar() {
    bar = h('div', 'mtv-bar');
    backBtn = btn('mtv-back', '‹ Back', back, 'Back (Backspace)');
    chips = h('div', 'mtv-chips');
    for (const [k, label] of [['', 'All'], ['movie', 'Films'], ['tv', 'Shows']]) {
      const b = btn('', label, () => { kind = k; paint(true); });
      b.dataset.kind = k;
      chips.append(b);
    }
    bar.append(backBtn, h('h2', null, 'Movies & TV'), chips, h('span', 'vp-gap'),
      btn('mtv-tool mtv-gear', 'Settings', () => { if (viewNow().v !== 'setup') go({ v: 'setup' }); }, 'TMDB key, your country, your media servers'));
  }

  async function paint(fresh) {
    if (!body) return;
    const v = viewNow();
    backBtn.classList.toggle('hidden', stack.length < 2);
    chips.classList.toggle('hidden', v.v !== 'browse');
    bar.querySelector('h2').classList.toggle('hidden', v.v !== 'browse');
    for (const b of chips.children) { const on = b.dataset.kind === kind; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    body.textContent = '';
    body.append(spin());
    const my = v;
    try {
      if (!conf) conf = await api.mtvConfig();
      const el = h('div', 'mtv-view');
      if (v.v === 'browse') await paintBrowse(el);
      else if (v.v === 'title') await paintTitle(el, v);
      else if (v.v === 'person') await paintPerson(el, v.id);
      else if (v.v === 'genre') el.append(h('h2', 'mtv-page-h', `${v.name} ${v.kind === 'tv' ? 'shows' : 'films'}`), grid(await api.mtvGenre(v.kind, v.id)));
      else if (v.v === 'setup') await paintSetup(el);
      if (my !== viewNow()) return;
      body.textContent = '';
      body.append(el);
      root.scrollTop = fresh ? 0 : v.scroll || 0;
    } catch (e) {
      if (my !== viewNow()) return;
      body.textContent = '';
      body.append(note(clean(e), btn('ghost', 'Try again', () => paint(false)), btn('ghost', 'Settings', () => go({ v: 'setup' }))));
    }
  }

  // ---------- Home: a big pick, your list, then TMDB's lists ----------
  async function paintBrowse(el) {
    const [all] = await Promise.all([api.mtvHome(), loadLocal(), refreshHave(), refreshList()]);
    const rows = all.map((r) => ({ ...r, items: r.items.filter((x) => !kind || x.kind === kind) })).filter((r) => r.items.length);
    const pick = (rows[0] && rows[0].items.find((x) => x.backdrop)) || null;
    if (pick) el.append(hero(pick));
    for (const r of rows) {
      if (!r.items.length) continue;
      el.append(row(r.title, pick && r === rows[0] ? r.items.filter((x) => x !== pick) : r.items));
    }
    el.append(h('p', 'mtv-credit', 'Pictures and details: TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.'));
  }
  function hero(c) {
    const el = h('div', 'mtv-hero');
    const img = h('img', 'mtv-hero-img');
    img.alt = ''; img.src = c.backdrop.replace('/w780/', '/w1280/');
    img.onload = () => img.classList.add('in');
    const txt = h('div', 'mtv-hero-t');
    txt.append(h('span', 'mtv-kick', 'Trending'), h('h2', null, c.title), h('p', 'mtv-sub', [c.year, c.kind === 'tv' ? 'Show' : 'Film', c.rating ? `★ ${c.rating.toFixed(1)}` : ''].filter(Boolean).join(' · ')), h('p', 'mtv-ov', c.overview));
    const acts = h('div', 'mtv-acts');
    acts.append(btn('primary', 'More about it', () => go({ v: 'title', kind: c.kind, id: c.id })), listBtn(c));
    txt.append(acts);
    el.append(img, txt);
    return el;
  }

  // ---------- Search ----------
  async function results(q) {
    await loadLocal();
    const r = await api.mtvSearch(q), out = [];
    if (r.titles.length) { const s = h('section', 'mtv-row'), hd = h('div', 'mtv-h'); hd.append(h('b', null, 'Movies & TV')); s.append(hd, grid(r.titles)); out.push(s); }
    if (r.people.length) out.push(row('People', r.people.map(personCard)));
    return out;
  }
  function personCard(p) {
    const el = h('button', 'mtv-person');
    el.type = 'button';
    const ph = h('span', 'mtv-face');
    if (p.photo) { const i = h('img'); i.loading = 'lazy'; i.alt = ''; i.src = p.photo; ph.append(i); } else ph.append(h('span', null, (p.name || '?').slice(0, 1)));
    el.append(ph, h('b', null, p.name), h('span', 'mtv-sub', p.role || p.dept || (p.eps ? `${p.eps} episodes` : '')));
    if (p.role && p.eps) el.lastChild.textContent = `${p.role} · ${p.eps} ep.`;
    el.onclick = () => go({ v: 'person', id: p.id });
    return el;
  }

  // ---------- A title ----------
  function listBtn(c) {
    const on = () => list.some((x) => x.kind === c.kind && x.id === c.id);
    const b = btn('ghost mtv-listbtn', '', async () => { list = await api.mtvListSet(c, !on()); paintB(); });
    const paintB = () => { b.textContent = on() ? '✓ In my list' : '+ My list'; b.setAttribute('aria-pressed', String(on())); };
    paintB();
    return b;
  }
  async function paintTitle(el, v) {
    const [t] = await Promise.all([api.mtvTitle(v.kind, v.id), loadLocal(), refreshList()]);
    const where = await api.mtvWhere(v.kind, v.id, [t.title, t.original], t.year).catch(() => (v.kind === 'tv' ? {} : []));
    t.original = '';
    const lm = v.kind === 'movie' ? localMovie(t) : null;
    const ls = v.kind === 'tv' ? localShow(t) : null;
    // The top: backdrop, poster, what it is
    const top = h('div', 'mtv-top');
    if (t.backdrop) { const b = h('img', 'mtv-top-bg'); b.alt = ''; b.src = t.backdrop; b.onload = () => b.classList.add('in'); top.append(b); }
    const inner = h('div', 'mtv-top-in');
    const pp = h('div', 'mtv-top-poster');
    if (t.poster) { const i = h('img'); i.alt = ''; i.src = t.poster; pp.append(i); }
    const info = h('div', 'mtv-top-info');
    info.append(h('h1', null, t.title));
    const facts = [t.year, t.cert, t.runtime ? (v.kind === 'tv' ? `${t.runtime} min episodes` : `${Math.floor(t.runtime / 60) ? `${Math.floor(t.runtime / 60)} h ` : ''}${t.runtime % 60} min`) : '', v.kind === 'tv' && t.seasons.length ? `${t.seasons.filter((s) => s.n > 0).length} season${t.seasons.filter((s) => s.n > 0).length === 1 ? '' : 's'}` : '', t.rating ? `★ ${t.rating.toFixed(1)}` : ''].filter(Boolean);
    info.append(h('p', 'mtv-facts', facts.join(' · ')));
    const gl = h('div', 'mtv-genres');
    for (const g of t.genreIds || []) gl.append(btn('mtv-genre', g.name, () => go({ v: 'genre', kind: v.kind, id: g.id, name: g.name })));
    info.append(gl);
    if (t.tagline) info.append(h('p', 'mtv-tagline', t.tagline));
    info.append(h('p', 'mtv-ov', t.overview || 'No overview yet.'));
    if (t.by.length) info.append(h('p', 'mtv-by', `${v.kind === 'tv' ? 'Created by' : 'Directed by'} ${t.by.join(', ')}`));
    if (t.next) info.append(h('p', 'mtv-by', `Next episode: S${t.next.s} E${t.next.e}${t.next.date ? `, ${new Date(t.next.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`));
    const acts = h('div', 'mtv-acts');
    // ▶: a film from this PC or your server; a show: where you are in it (its next episode you have)
    if (v.kind === 'movie') {
      if (lm) acts.append(btn('primary', lm.seen && lm.seen.t > 10 && !lm.seen.done ? '▶ Carry on' : '▶ Play', () => play(lm.file), 'From this PC'));
      for (const w of where) acts.append(btn(lm ? 'ghost' : 'primary', `▶ Play from ${w.server}`, () => play(w.key)));
      if (hasPluginSources()) {
        const mq = { kind: 'movie', tmdbId: t.id, imdbId: t.imdb, title: t.title, year: t.year };
        const sb = btn(lm || where.length ? 'ghost' : 'primary', '▶ Stream', () => playPlugin(mq, sb), 'Best source from enabled plug-ins');
        const pb = btn('ghost', 'Sources ▾', () => pickPluginSource(mq, pb, info), 'Choose a specific provider');
        acts.append(sb, pb);
      }
    } else {
      const next = nextEpisode(t, ls, where);
      if (next) acts.append(btn('primary', `▶ ${next.label}`, () => play(next.key)));
      else if (hasPluginSources() && t.seasons.length) {
        const s0 = t.seasons.find((s) => s.n > 0) || t.seasons[0];
        const eq = { kind: 'tv', tmdbId: t.id, imdbId: t.imdb, title: t.title, year: t.year, season: s0.n, episode: 1 };
        const sb = btn('primary', `▶ Stream: S${s0.n} E1`, () => playPlugin(eq, sb), 'Best source from enabled plug-ins');
        const pb = btn('ghost', 'Sources ▾', () => pickPluginSource(eq, pb, info), 'Choose a specific provider');
        acts.append(sb, pb);
      }
    }
    if (t.trailer) acts.append(btn('ghost', '▶ Trailer ↗', () => ext(`https://www.youtube.com/watch?v=${t.trailer.key}`), `${t.trailer.name} (on YouTube)`));
    acts.append(listBtn(t));
    if (t.imdb) acts.append(btn('ghost', 'IMDb ↗', () => ext(`https://www.imdb.com/title/${t.imdb}/`)));
    info.append(acts);
    // Where to watch (when you don't have it): the services that carry it where you are
    if (t.providers && (t.providers.stream.length || t.providers.free.length || t.providers.rent.length || t.providers.buy.length)) {
      const pv = h('div', 'mtv-prov');
      const group = (label, ps) => {
        if (!ps.length) return;
        const g = h('div', 'mtv-prov-g');
        g.append(h('span', null, label));
        for (const p of ps) { const i = h('img'); i.src = p.logo; i.alt = p.name; i.title = p.name; g.append(i); }
        pv.append(g);
      };
      group('Stream', t.providers.stream); group('Free', t.providers.free); group('Rent', t.providers.rent); group('Buy', t.providers.buy);
      if (t.providers.link) pv.append(btn('mtv-more', 'Where to watch ↗', () => ext(t.providers.link), 'TMDB\'s page, with JustWatch\'s links'));
      info.append(pv);
    }
    inner.append(pp, info);
    top.append(inner);
    el.append(top);
    // Seasons and episodes
    if (v.kind === 'tv' && t.seasons.length) el.append(await seasonsBox(t, v, ls, where));
    if (t.cast.length) el.append(row(v.kind === 'tv' ? 'Cast' : 'Cast', t.cast.map(personCard)));
    if (t.related.length) el.append(row('More like this', t.related));
  }
  // A show's next episode you can play: after the last you finished (your files' or your server's).
  function nextEpisode(t, ls, where) {
    const order = [];
    for (const s of t.seasons.filter((x) => x.n > 0)) for (let e = 1; e <= s.eps; e++) order.push([s.n, e]);
    const keyOf = (s, e) => { const lf = ls && ls.eps.get(`${s}:${e}`); if (lf) return { key: lf.file, seen: lf.seen }; const w = where[`${s}:${e}`]; return w && w.length ? { key: w[0].key, seen: w[0].seen || null } : null; };
    let last = -1;
    order.forEach(([s, e], i) => { const k = keyOf(s, e); if (k && k.seen && (k.seen.done || k.seen.t > 10)) last = k.seen.done ? i + 1 : i; });
    for (let i = Math.max(0, last); i < order.length; i++) { const k = keyOf(...order[i]); if (k) return { key: k.key, label: `${last > 0 ? 'Carry on' : 'Play'}: S${order[i][0]} E${order[i][1]}` }; }
    return null;
  }
  async function seasonsBox(t, v, ls, where) {
    const box = h('section', 'mtv-seasons');
    const tabs = h('div', 'mtv-stabs');
    tabs.setAttribute('role', 'tablist');
    const list2 = h('div', 'mtv-eps');
    const firstReal = (t.seasons.find((s) => s.n > 0) || t.seasons[0]).n;
    let sel = v.season != null && t.seasons.some((s) => s.n === v.season) ? v.season : firstReal;
    const show = async (n) => {
      sel = n; v.season = n;
      for (const b of tabs.children) b.setAttribute('aria-selected', String(Number(b.dataset.n) === n));
      list2.textContent = '';
      list2.append(spin());
      let s;
      try { s = await api.mtvSeason(t.id, n); } catch (e) { list2.textContent = ''; list2.append(note(clean(e))); return; }
      if (sel !== n) return;
      list2.textContent = '';
      for (const e of s.eps) list2.append(episode(t, n, e, ls, where));
      if (!s.eps.length) list2.append(note('No episodes listed yet.'));
    };
    for (const s of t.seasons) {
      const b = btn('mtv-stab', s.n === 0 ? 'Specials' : `Season ${s.n}`, () => show(s.n));
      b.dataset.n = s.n;
      b.setAttribute('role', 'tab');
      // (how many of its episodes you have)
      let got = 0;
      for (let e = 1; e <= s.eps; e++) if ((ls && ls.eps.has(`${s.n}:${e}`)) || where[`${s.n}:${e}`]) got++;
      if (got) b.append(h('i', 'mtv-got', got === s.eps ? '✓' : `${got}/${s.eps}`));
      tabs.append(b);
    }
    box.append(h('div', 'mtv-h', null), tabs, list2);
    box.firstChild.append(h('b', null, 'Episodes'));
    await show(sel);
    return box;
  }
  function episode(t, sn, e, ls, where) {
    const lf = ls && ls.eps.get(`${sn}:${e.n}`);
    const srv = where[`${sn}:${e.n}`] || [];
    const can = lf ? lf.file : srv.length ? srv[0].key : null;
    const plg = hasPluginSources();
    const epQuery = { kind: 'tv', tmdbId: t.id, imdbId: t.imdb, title: t.title, year: t.year, season: sn, episode: e.n, episodeTitle: e.name };
    const el = h('div', `mtv-ep${can || plg ? ' can' : ''}`);
    const pic = h(can || plg ? 'button' : 'span', 'mtv-ep-pic');
    if (can) { pic.type = 'button'; pic.title = `Play S${sn} E${e.n}${lf ? '' : ` from ${srv[0].server}`}`; pic.onclick = () => play(can); }
    else if (plg) { pic.type = 'button'; pic.title = `Stream S${sn} E${e.n}`; pic.onclick = () => playPlugin(epQuery, pic); }
    if (e.still) { const i = h('img'); i.loading = 'lazy'; i.alt = ''; i.src = e.still; i.onload = () => i.classList.add('in'); pic.append(i); }
    if (can || plg) pic.append(h('span', 'mtv-ep-play', '▶'));
    const seen = (lf && lf.seen) || (srv[0] && srv[0].seen);
    if (seen) {
      if (seen.done) pic.append(h('span', 'mtv-ep-seen', '✓ Watched'));
      else if (seen.d && seen.t > 10) { const b = h('i', 'mtv-ep-bar'); b.style.width = `${Math.min(100, (seen.t / seen.d) * 100)}%`; pic.append(b); }
    }
    const txt = h('div', 'mtv-ep-t');
    const hd = h('div', 'mtv-ep-h');
    hd.append(h('b', null, `${e.n}. ${e.name}`), h('span', 'mtv-sub', [e.runtime ? `${e.runtime} min` : '', e.date ? new Date(e.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' · ')));
    txt.append(hd, h('p', null, e.overview || ''));
    const where2 = h('div', 'mtv-badges in');
    if (lf) where2.append(h('i', 'mtv-b pc', 'On this PC'));
    for (const s of srv) where2.append(h('i', 'mtv-b srv', s.server));
    if (plg) {
      const sb = btn('mtv-b', '▶ Stream', () => playPlugin(epQuery, sb), 'Stream from enabled plug-ins');
      const pb = btn('mtv-b', 'Sources ▾', () => pickPluginSource(epQuery, pb, txt), 'Choose a specific provider');
      where2.append(sb, pb);
    }
    if (!lf && !srv.length && !plg && e.date && new Date(e.date) > new Date()) where2.append(h('i', 'mtv-b soon', 'Coming'));
    if (where2.childNodes.length) txt.append(where2);
    el.append(pic, txt);
    return el;
  }

  // ---------- A person ----------
  async function paintPerson(el, id) {
    const [p] = await Promise.all([api.mtvPerson(id), loadLocal()]);
    const top = h('div', 'mtv-ptop');
    const ph = h('div', 'mtv-pphoto');
    if (p.photo) { const i = h('img'); i.alt = ''; i.src = p.photo; ph.append(i); }
    const info = h('div', 'mtv-top-info');
    info.append(h('h1', null, p.name));
    const born = [p.born ? `Born ${new Date(p.born).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : '', p.place].filter(Boolean).join(' · ');
    if (born) info.append(h('p', 'mtv-facts', born));
    if (p.bio) {
      const bio = h('p', 'mtv-ov mtv-clamp', p.bio);
      info.append(bio);
      if (p.bio.length > 400) info.append(btn('mtv-more', 'More', (e) => { bio.classList.toggle('mtv-clamp'); e.target.textContent = bio.classList.contains('mtv-clamp') ? 'More' : 'Less'; }));
    }
    top.append(ph, info);
    el.append(top, h('h2', 'mtv-page-h', 'Known for'), grid(p.known));
  }

  // ---------- Settings: TMDB key, country, your media servers ----------
  async function paintSetup(el) {
    conf = await api.mtvConfig();
    el.append(h('h2', 'mtv-page-h', 'Movies & TV settings'));
    const s1 = h('section', 'mtv-set');
    s1.append(h('h3', null, 'Film and TV details'), h('p', 'mtv-sub', conf.ownKey ? 'From TMDB with your own API key.' : 'From TMDB, through Nabbit\'s own server: nothing to set up. If you have a TMDB API key of your own, you can use it instead (optional).'));
    const kf = h('form', 'mtv-keyform');
    const k = h('input');
    k.placeholder = conf.ownKey ? 'Your key is saved (paste a new one to change it)' : 'Your own TMDB API key (optional)';
    k.setAttribute('aria-label', 'TMDB API key');
    const ok = h('button', 'primary', 'Save'); ok.type = 'submit';
    const msg = h('span', 'mtv-msg');
    kf.append(k, ok);
    if (conf.ownKey) kf.append(btn('ghost', 'Forget it (use Nabbit\'s)', async () => { await api.mtvKey(''); conf = null; stack.length = 0; go({ v: 'browse' }); }));
    kf.append(btn('ghost', 'Get a key ↗', () => ext('https://www.themoviedb.org/settings/api')), msg);
    kf.onsubmit = async (e) => { e.preventDefault(); ok.disabled = true; msg.textContent = 'Checking…'; try { await api.mtvKey(k.value); k.value = ''; msg.textContent = 'Saved.'; conf = null; } catch (err) { msg.textContent = clean(err); } ok.disabled = false; };
    const rg = h('label', 'mtv-field');
    const ri = h('input'); ri.value = conf.region; ri.maxLength = 2; ri.size = 3;
    ri.onchange = async () => { ri.value = await api.mtvRegion(ri.value); };
    rg.append(h('span', null, 'Your country (for where to stream, and ratings), as two letters:'), ri);
    s1.append(kf, rg);
    // Servers
    const s2 = h('section', 'mtv-set');
    s2.append(h('h3', null, 'Your media servers'), h('p', 'mtv-sub', 'Jellyfin, Emby or Plex: what\'s on them shows up here (by TMDB id, as your server matched it) and plays in Nabbit\'s player, from the server. Your password isn\'t kept: only the server\'s sign-in.'));
    const sl = h('div', 'mtv-servers');
    const paintServers = (servers) => {
      sl.textContent = '';
      for (const s of servers) {
        const r = h('div', 'mtv-server');
        r.append(h('b', null, s.name), h('span', 'mtv-sub', `${s.kind[0].toUpperCase()}${s.kind.slice(1)} · ${s.url}${s.user ? ` · ${s.user}` : ''}`));
        if (s.error) r.append(h('span', 'mtv-err', s.error));
        r.append(btn('ghost', 'Remove', async () => paintServers(await api.mtvServerRemove(s.id))));
        sl.append(r);
      }
      if (!servers.length) sl.append(h('p', 'mtv-sub', 'None yet.'));
    };
    paintServers(conf.servers);
    const af = h('form', 'mtv-addsrv');
    const kind = h('select');
    for (const [v2, t2] of [['jellyfin', 'Jellyfin'], ['emby', 'Emby'], ['plex', 'Plex']]) { const o = h('option', null, t2); o.value = v2; kind.append(o); }
    const url = h('input'); url.placeholder = 'Address, like http://192.168.1.20:8096'; url.setAttribute('aria-label', 'Server address');
    const user = h('input'); user.placeholder = 'User name'; user.setAttribute('aria-label', 'User name'); user.autocomplete = 'off';
    const pw = h('input'); pw.type = 'password'; pw.placeholder = 'Password'; pw.setAttribute('aria-label', 'Password'); pw.autocomplete = 'off';
    const tok = h('input'); tok.type = 'password'; tok.placeholder = 'Plex token (X-Plex-Token)'; tok.setAttribute('aria-label', 'Plex token'); tok.autocomplete = 'off';
    const add = h('button', 'primary', 'Add server'); add.type = 'submit';
    const amsg = h('span', 'mtv-msg');
    const help = h('p', 'mtv-sub');
    const shape = () => {
      const plex = kind.value === 'plex';
      user.classList.toggle('hidden', plex); pw.classList.toggle('hidden', plex); tok.classList.toggle('hidden', !plex);
      url.placeholder = plex ? 'Address, like http://192.168.1.20:32400' : 'Address, like http://192.168.1.20:8096';
      help.textContent = plex ? 'Your Plex token: in Plex Web, open any item → ⋯ → Get Info → View XML; it\'s the X-Plex-Token at the end of that address.' : '';
    };
    kind.onchange = shape; shape();
    af.append(kind, url, user, pw, tok, add, amsg, help);
    af.onsubmit = async (e) => {
      e.preventDefault();
      add.disabled = true; amsg.textContent = 'Signing in…';
      try {
        paintServers(await api.mtvServerAdd({ kind: kind.value, url: url.value, user: user.value, password: pw.value, token: tok.value }));
        pw.value = ''; tok.value = ''; amsg.textContent = 'Added. Reading what\'s on it…';
        await api.mtvReindex(); await refreshHave(true); amsg.textContent = 'Added.';
      } catch (err) { amsg.textContent = clean(err); }
      pw.value = '';
      add.disabled = false;
    };
    s2.append(sl, af, btn('ghost', 'Read the servers again', async () => { amsg.textContent = 'Reading…'; paintServers(await api.mtvReindex()); await refreshHave(true); amsg.textContent = 'Done.'; }));
    // Stream plug-ins (providers, priority order, cache)
    const s3 = h('section', 'mtv-set');
    s3.append(h('h3', null, 'Stream plug-ins'), h('p', 'mtv-sub', 'Configure enabled video source plug-ins, toggle individual providers, or change their priority order.'));
    const pbox = h('div', 'mtv-plug-box');
    const mountedAny = window.NabbitPlugins && window.NabbitPlugins.mountSourcePanels && window.NabbitPlugins.mountSourcePanels(pbox);
    if (!mountedAny) {
      pbox.append(h('p', 'mtv-sub', 'No video source plug-in is currently enabled.'), btn('ghost', 'Open Plug-ins & themes…', () => {
        const t = document.querySelector('.tab[data-tool="settings"]');
        if (t) t.click();
        setTimeout(() => { const g = document.getElementById('st-px'); if (g) g.scrollIntoView({ block: 'start' }); }, 250);
      }));
    }
    s3.append(pbox);
    el.append(s1, s2, s3, h('p', 'mtv-credit', 'This product uses the TMDB API but is not endorsed or certified by TMDB.'));
  }

  // ---------- What you have ----------
  let haveAt = 0;
  async function refreshHave(force) {
    if (!force && Date.now() - haveAt < 60e3) return;
    try { const r = await api.mtvHave(); have = { movie: new Set(r.movie), tv: new Set(r.tv), named: r.named ? { movie: TM.index(r.named.movie), tv: TM.index(r.named.tv) } : {} }; haveAt = Date.now(); } catch { /* none */ }
  }
  async function refreshList() { try { list = await api.mtvList(); } catch { /* none */ } }

  // ---------- The page ----------
  window.MoviesTv = {
    // Its page into el (the home page's scroller is scrollEl); kept as it was when shown again.
    show(el, scrollEl) {
      if (root !== scrollEl || !el.contains(bar)) {
        root = scrollEl;
        el.textContent = '';
        makeBar();
        body = h('div', 'mtv-body');
        el.append(bar, body);
        stack.length = 0;
        stack.push({ v: 'browse' });
        paint(true);
        return;
      }
      // (back again: what you have may have changed)
      loadLocal(true).then(() => { if (['title', 'browse'].includes(viewNow().v)) paint(false); });
    },
    home() { if (!bar) return; stack.length = 0; stack.push({ v: 'browse' }); paint(true); },
    // For the other pages (video-player.js): the search's finds, your saved ones, a show of yours looked up
    results,
    grid: (items) => grid(items.map((x) => ({ ...x, rating: null }))),
    async list() { await Promise.all([refreshList(), loadLocal()]); return list; },
    async about(name) {
      const r = await api.mtvSearch(name);
      const t = TM.find(TM.index(r.titles.filter((x) => x.kind === 'tv')), [name]);
      return t ? { id: t.id, poster: t.poster, backdrop: t.backdrop, overview: t.overview, year: t.year } : null;
    },
    open(kind, id) { go({ v: 'title', kind, id }); },
    // The pages' keys, while this is showing: Backspace back.
    key(e) {
      if (!bar) return false;
      if (e.key === 'Backspace' && stack.length > 1) { back(); return true; }
      return false;
    },
  };
})();
