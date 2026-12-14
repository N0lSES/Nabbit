// Movies & TV (the Video section's Movies & TV page): a front end for films and shows. What they are
// (posters, backdrops, cast, seasons and episodes, related titles, trailers, where to stream them) comes
// from TMDB, through Nabbit's own server (workers/nabbit-tmdb, which holds Nabbit's TMDB key, so you
// don't need one; your own key can be used instead); what plays is yours: your own video files (matched by name in the
// renderer) and your own media server, Jellyfin, Emby or Plex, signed in with your own account.
// There are no stream sources here beyond those.
//
//   setup(ctx) → { resolve(key) }   key: 'srv:<server id>:<item id>' → the stream's address (with its token),
//                                   for video-main.js (the token never leaves the main process otherwise)
// Kept in userData: movies-tv.json { tmdb (encrypted key), region, servers: [{ id, kind, name, url, user,
// token (encrypted), userId }] }, tmdb-cache.json (TMDB's answers, for a while), mtv-list.json (your list).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = 'https://api.themoviedb.org/3';
// Nabbit's film and TV details server (workers/nabbit-tmdb): TMDB's answers with Nabbit's key.
const TMDB_SERVER = 'https://nabbit-tmdb.nabbit-look.workers.dev';
const IMG = 'https://image.tmdb.org/t/p/';
const KINDS = ['jellyfin', 'emby', 'plex'];
const DAY = 864e5;

// ---------- TMDB's answers → what the page shows ----------
const year = (d) => (/^\d{4}/.test(String(d || '')) ? Number(String(d).slice(0, 4)) : null);
const img = (p, size) => (typeof p === 'string' && /^\/[\w.-]+$/.test(p) ? `${IMG}${size}${p}` : '');
// A film or show in a list: { kind: 'movie' | 'tv', id, title, year, poster, backdrop, rating, overview }
function card(x, kind) {
  if (!x || typeof x !== 'object') return null;
  if (!kind && x.media_type && x.media_type !== 'movie' && x.media_type !== 'tv') return null; // (a person)
  const k = kind || (x.media_type === 'tv' || x.media_type === 'movie' ? x.media_type : x.first_air_date != null || x.name != null ? 'tv' : 'movie');
  if (k !== 'movie' && k !== 'tv') return null;
  const id = Number(x.id);
  if (!Number.isFinite(id) || id <= 0) return null;
  return {
    kind: k, id,
    title: String((k === 'tv' ? x.name || x.original_name : x.title || x.original_title) || ''),
    year: year(k === 'tv' ? x.first_air_date : x.release_date),
    poster: img(x.poster_path, 'w342'), backdrop: img(x.backdrop_path, 'w780'),
    rating: Number.isFinite(x.vote_average) && x.vote_count > 20 ? Math.round(x.vote_average * 10) / 10 : null,
    overview: String(x.overview || '').slice(0, 600),
  };
}
const cards = (list, kind) => (Array.isArray(list) ? list.map((x) => card(x, kind)).filter((c) => c && c.title) : []);
// A whole title, from details with credits, recommendations, similar, videos, watch providers and ratings.
function title(d, kind, region) {
  const c = card(d, kind);
  if (!c) return null;
  const cr = d.aggregate_credits || d.credits || {};
  const cast = (cr.cast || []).slice(0, 24).map((p) => ({
    id: p.id, name: p.name,
    role: (p.roles ? p.roles.map((r) => r.character).filter(Boolean).slice(0, 2).join(' / ') : p.character) || '',
    eps: p.total_episode_count || null, photo: img(p.profile_path, 'w185'),
  }));
  const crew = (cr.crew || []);
  const by = kind === 'tv'
    ? (d.created_by || []).map((p) => p.name)
    : crew.filter((p) => p.job === 'Director').map((p) => p.name);
  const vids = ((d.videos && d.videos.results) || []).filter((v) => v.site === 'YouTube' && /^[\w-]{11}$/.test(v.key));
  const trailer = vids.find((v) => v.type === 'Trailer' && v.official) || vids.find((v) => v.type === 'Trailer') || vids.find((v) => v.type === 'Teaser') || null;
  const wp = ((d['watch/providers'] && d['watch/providers'].results) || {})[region] || null;
  const prov = (list) => (list || []).slice(0, 8).map((p) => ({ id: p.provider_id, name: p.provider_name, logo: img(p.logo_path, 'w92') }));
  let cert = '';
  if (kind === 'tv') cert = (((d.content_ratings || {}).results || []).find((r) => r.iso_3166_1 === region) || {}).rating || '';
  else cert = ((((d.release_dates || {}).results || []).find((r) => r.iso_3166_1 === region) || {}).release_dates || []).map((r) => r.certification).find(Boolean) || '';
  const rel = cards((d.recommendations && d.recommendations.results) || [], kind);
  const sim = cards((d.similar && d.similar.results) || [], kind);
  const seen = new Set(rel.map((x) => x.id));
  return {
    ...c,
    backdrop: img(d.backdrop_path, 'w1280'), tagline: String(d.tagline || ''), overview: String(d.overview || ''),
    genres: (d.genres || []).map((g) => g.name), runtime: kind === 'tv' ? (d.episode_run_time || [])[0] || null : d.runtime || null,
    status: d.status || '', cert, by,
    seasons: kind === 'tv' ? (d.seasons || []).filter((s) => s.episode_count > 0).map((s) => ({ n: s.season_number, name: s.name, eps: s.episode_count, year: year(s.air_date), poster: img(s.poster_path, 'w185') })) : [],
    next: kind === 'tv' && d.next_episode_to_air ? { s: d.next_episode_to_air.season_number, e: d.next_episode_to_air.episode_number, date: d.next_episode_to_air.air_date } : null,
    cast, trailer: trailer ? { key: trailer.key, name: trailer.name } : null,
    related: rel.concat(sim.filter((x) => !seen.has(x.id))).slice(0, 20),
    providers: wp ? { link: typeof wp.link === 'string' && /^https:\/\/www\.themoviedb\.org\//.test(wp.link) ? wp.link : '', stream: prov(wp.flatrate), free: prov((wp.free || []).concat(wp.ads || [])), rent: prov(wp.rent), buy: prov(wp.buy) } : null,
    imdb: (d.external_ids && /^tt\d+$/.test(d.external_ids.imdb_id || '') && d.external_ids.imdb_id) || (/^tt\d+$/.test(d.imdb_id || '') ? d.imdb_id : ''),
  };
}
function season(d) {
  return {
    n: d.season_number, name: d.name || '', overview: d.overview || '', poster: img(d.poster_path, 'w342'),
    eps: (d.episodes || []).map((e) => ({ n: e.episode_number, name: e.name || `Episode ${e.episode_number}`, overview: String(e.overview || '').slice(0, 500), date: e.air_date || '', runtime: e.runtime || null, still: img(e.still_path, 'w300'), rating: e.vote_count > 5 ? Math.round(e.vote_average * 10) / 10 : null })),
  };
}
function person(d) {
  const credits = ((d.combined_credits && d.combined_credits.cast) || []).filter((x) => x.media_type === 'movie' || x.media_type === 'tv');
  // (best known first: by votes, each title once)
  const seen = new Set();
  const known = credits.sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).filter((x) => { const k = `${x.media_type}${x.id}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { id: d.id, name: d.name, photo: img(d.profile_path, 'h632'), bio: String(d.biography || '').slice(0, 1500), born: d.birthday || '', place: d.place_of_birth || '', known: cards(known.slice(0, 40)) };
}

// ---------- Your media servers ----------
// Plex: its guids ("tmdb://1234") → the TMDB id.
function tmdbOfGuids(guids) {
  for (const g of Array.isArray(guids) ? guids : []) { const m = /^tmdb:\/\/(\d+)$/.exec((g && g.id) || ''); if (m) return Number(m[1]); }
  return null;
}
const cleanUrl = (u) => {
  let x;
  try { x = new URL(String(u || '').trim()); } catch { return ''; }
  if (x.protocol !== 'http:' && x.protocol !== 'https:') return '';
  return `${x.origin}${x.pathname.replace(/\/+$/, '')}`;
};
// Jellyfin / Emby: the header that says who's asking.
const embyAuth = (deviceId, token) => `MediaBrowser Client="Nabbit", Device="Windows", DeviceId="${deviceId}", Version="1.0"${token ? `, Token="${token}"` : ''}`;

function setup(ctx) {
  const { app, ipcMain, net, enc } = ctx;
  // (saved secrets opened as they're needed: the key, the servers' tokens)
  const dec = async (b) => (b ? (ctx.open ? ctx.open(b) : ctx.dec(b)) : '');
  const ud = (f) => path.join(app.getPath('userData'), f);
  const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(ud(f), 'utf8')) || d; } catch { return d; } };
  const writeJ = (f, v) => { try { fs.writeFileSync(ud(f), JSON.stringify(v)); } catch { /* next time */ } };
  let conf = readJ('movies-tv.json', {});
  if (!Array.isArray(conf.servers)) conf.servers = [];
  if (!conf.device) { conf.device = crypto.randomBytes(8).toString('hex'); writeJ('movies-tv.json', conf); }
  const save = () => writeJ('movies-tv.json', conf);
  const region = () => (/^[A-Z]{2}$/.test(conf.region || '') ? conf.region : ((String(app.getLocale ? app.getLocale() : '').split('-')[1] || 'US').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) || 'US'));
  const key = () => dec(conf.tmdb || '');

  // ---- TMDB, with answers kept a while (lists 6 h, titles 3 days) ----
  let cache = readJ('tmdb-cache.json', {});
  let cacheT = 0;
  const keep = () => { clearTimeout(cacheT); cacheT = setTimeout(() => {
    const ks = Object.keys(cache);
    if (ks.length > 1500) for (const k of ks.sort((a, b) => cache[a].at - cache[b].at).slice(0, ks.length - 1200)) delete cache[k];
    writeJ('tmdb-cache.json', cache);
  }, 2000); };
  async function tmdb(p, params = {}, ttl = 6 * 3600e3) {
    const k = await key();
    const q = new URLSearchParams({ language: 'en-US', ...params });
    const ck = `${p}?${q}`;
    const hit = cache[ck];
    if (hit && Date.now() - hit.at < ttl) return hit.v;
    let r;
    try {
      if (k) {
        // (your own key, straight to TMDB: a v4 read token is long, a JWT, sent as a bearer; a v3 key goes in the address)
        const bearer = k.length > 60;
        if (!bearer) q.set('api_key', k);
        r = await net.fetch(`${API}${p}?${q}`, { headers: { Accept: 'application/json', ...(bearer ? { Authorization: `Bearer ${k}` } : {}) } });
      } else r = await net.fetch(`${TMDB_SERVER}/3${p}?${q}`, { headers: { Accept: 'application/json' } });
    } catch (e) {
      if (hit) return hit.v;
      throw new Error('Movies & TV can\'t reach its details right now. Are you online?');
    }
    if (r.status === 401) throw new Error(k ? 'TMDB didn\'t take your API key. Check it in Movies & TV → ⚙, or forget it to use Nabbit\'s.' : 'Nabbit\'s film and TV details server isn\'t working right now.');
    if (r.status === 404) throw new Error('TMDB doesn\'t have that.');
    if (r.status === 503 && !k) throw new Error('Nabbit\'s film and TV details server isn\'t set up yet (workers/nabbit-tmdb).');
    if (!r.ok) { if (hit) return hit.v; throw new Error(r.status === 429 ? 'Busy: try again in a moment.' : `The details server answered ${r.status}.`); }
    const v = await r.json();
    cache[ck] = { at: Date.now(), v };
    keep();
    return v;
  }

  // ---- Servers ----
  const pub = (s) => ({ id: s.id, kind: s.kind, name: s.name, url: s.url, user: s.user || '', ok: !!s.token, error: s.error || '' });
  const srvFetch = async (s, p, opt = {}) => {
    const tok = await dec(s.token || '');
    const headers = s.kind === 'plex'
      ? { Accept: 'application/json', 'X-Plex-Token': tok, 'X-Plex-Client-Identifier': conf.device, 'X-Plex-Product': 'Nabbit' }
      : { Accept: 'application/json', 'X-Emby-Authorization': embyAuth(conf.device, tok), ...(tok ? { 'X-Emby-Token': tok } : {}) };
    const r = await net.fetch(`${s.url}${p}`, { ...opt, headers: { ...headers, ...(opt.headers || {}) } });
    if (r.status === 401 || r.status === 403) throw new Error(`${s.name} wants you to sign in again.`);
    if (!r.ok) throw new Error(`${s.name} answered ${r.status}.`);
    return r.json();
  };
  // index: { at, movie: { tmdb id: [{ srv, item, name }] }, tv: { tmdb id: [{ srv, item, name }] } }
  let index = { at: 0, movie: {}, tv: {} };
  let indexing = null;
  async function indexServer(s, out) {
    const add = (kind, id, it) => { if (!id) return; (out[kind][id] = out[kind][id] || []).push({ srv: s.id, item: String(it.item), name: it.name }); };
    if (s.kind === 'plex') {
      const secs = await srvFetch(s, '/library/sections');
      for (const sec of ((secs.MediaContainer || {}).Directory || [])) {
        if (sec.type !== 'movie' && sec.type !== 'show') continue;
        const all = await srvFetch(s, `/library/sections/${encodeURIComponent(sec.key)}/all?includeGuids=1`);
        for (const m of ((all.MediaContainer || {}).Metadata || [])) add(sec.type === 'movie' ? 'movie' : 'tv', tmdbOfGuids(m.Guid), { item: m.ratingKey, name: m.title });
      }
    } else {
      const items = await srvFetch(s, `/Users/${encodeURIComponent(s.userId)}/Items?Recursive=true&IncludeItemTypes=Movie,Series&Fields=ProviderIds&EnableImages=false&Limit=20000`);
      for (const it of (items.Items || [])) {
        const id = Number((it.ProviderIds || {}).Tmdb || (it.ProviderIds || {}).tmdb);
        add(it.Type === 'Series' ? 'tv' : 'movie', Number.isFinite(id) ? id : null, { item: it.Id, name: it.Name });
      }
    }
  }
  function reindex(force) {
    if (indexing) return indexing;
    if (!force && Date.now() - index.at < 30 * 60e3) return Promise.resolve(index);
    indexing = (async () => {
      const out = { at: Date.now(), movie: {}, tv: {} };
      for (const s of conf.servers) {
        if (!s.token) continue;
        try { await indexServer(s, out); s.error = ''; } catch (e) { s.error = e.message || 'Couldn\'t read it.'; }
      }
      index = out;
      return index;
    })().finally(() => { indexing = null; });
    return indexing;
  }
  const srvOf = (id) => conf.servers.find((s) => s.id === id);
  // A show's episodes on a server: [{ s, e, key, name }]
  async function serverEpisodes(s, item) {
    if (s.kind === 'plex') {
      const j = await srvFetch(s, `/library/metadata/${encodeURIComponent(item)}/allLeaves`);
      return ((j.MediaContainer || {}).Metadata || []).map((m) => ({ s: m.parentIndex, e: m.index, key: `srv:${s.id}:${m.ratingKey}`, name: m.title }));
    }
    const j = await srvFetch(s, `/Shows/${encodeURIComponent(item)}/Episodes?UserId=${encodeURIComponent(s.userId)}&EnableImages=false`);
    return (j.Items || []).map((m) => ({ s: m.ParentIndexNumber, e: m.IndexNumber, key: `srv:${s.id}:${m.Id}`, name: m.Name }));
  }
  // Where a title is on your servers: { movie: [{ key, server }] } or { tv: { 'S:E': [{ key, server }] } }
  async function onServers(kind, id) {
    await reindex(false).catch(() => {});
    const hits = (index[kind] || {})[id] || [];
    if (kind === 'movie') return hits.map((h) => { const s = srvOf(h.srv); return s ? { key: `srv:${s.id}:${h.item}`, server: s.name } : null; }).filter(Boolean);
    const eps = {};
    for (const h of hits) {
      const s = srvOf(h.srv);
      if (!s) continue;
      try { for (const e of await serverEpisodes(s, h.item)) { if (e.s == null || e.e == null) continue; (eps[`${e.s}:${e.e}`] = eps[`${e.s}:${e.e}`] || []).push({ key: e.key, server: s.name }); } } catch { /* that server's off */ }
    }
    return eps;
  }
  // video-main.js: the stream's address for a key (and a name for it), or null.
  async function resolve(k) {
    const m = /^srv:([0-9a-f]{12}):([\w-]{1,64})$/.exec(String(k || ''));
    const s = m && srvOf(m[1]);
    if (!s || !s.token) return null;
    const tok = await dec(s.token);
    if (s.kind === 'plex') {
      const j = await srvFetch(s, `/library/metadata/${encodeURIComponent(m[2])}`);
      const it = ((j.MediaContainer || {}).Metadata || [])[0];
      const part = it && it.Media && it.Media[0] && it.Media[0].Part && it.Media[0].Part[0];
      if (!part || !/^\/library\/parts\//.test(part.key || '')) return null;
      const name = it.type === 'episode' ? `${it.grandparentTitle} · S${it.parentIndex}E${it.index} · ${it.title}` : `${it.title}${it.year ? ` (${it.year})` : ''}`;
      return { url: `${s.url}${part.key}?X-Plex-Token=${encodeURIComponent(tok)}`, name, server: s.name };
    }
    const it = await srvFetch(s, `/Users/${encodeURIComponent(s.userId)}/Items/${encodeURIComponent(m[2])}`);
    const name = it.Type === 'Episode' ? `${it.SeriesName} · S${it.ParentIndexNumber}E${it.IndexNumber} · ${it.Name}` : `${it.Name}${it.ProductionYear ? ` (${it.ProductionYear})` : ''}`;
    return { url: `${s.url}/Videos/${encodeURIComponent(m[2])}/stream?static=true&api_key=${encodeURIComponent(tok)}`, name, server: s.name };
  }
  // Finished watching (from video-main.js): marked played on the server too.
  async function played(k) {
    const m = /^srv:([0-9a-f]{12}):([\w-]{1,64})$/.exec(String(k || ''));
    const s = m && srvOf(m[1]);
    if (!s || !s.token) return;
    try {
      const tok = await dec(s.token);
      if (s.kind === 'plex') await net.fetch(`${s.url}/:/scrobble?identifier=com.plexapp.plugins.library&key=${encodeURIComponent(m[2])}`, { headers: { 'X-Plex-Token': tok } });
      else await net.fetch(`${s.url}/Users/${encodeURIComponent(s.userId)}/PlayedItems/${encodeURIComponent(m[2])}`, { method: 'POST', headers: { 'X-Emby-Token': tok, 'X-Emby-Authorization': embyAuth(conf.device, tok) } });
    } catch { /* not marked: fine */ }
  }

  // ---- What the page asks ----
  ipcMain.handle('mtv-config', () => ({ ownKey: !!conf.tmdb, region: region(), servers: conf.servers.map(pub) }));
  ipcMain.handle('mtv-key', async (_e, k) => {
    k = String(k || '').trim();
    if (!k) { conf.tmdb = ''; save(); cache = {}; writeJ('tmdb-cache.json', cache); return true; }
    if (!/^[\w.-]{20,400}$/.test(k)) throw new Error('That doesn\'t look like a TMDB API key or read token.');
    const old = conf.tmdb;
    conf.tmdb = await enc(k);
    try { await tmdb('/configuration', {}, 0); } catch (e) { conf.tmdb = old; throw e; }
    save();
    return true;
  });
  ipcMain.handle('mtv-region', (_e, r) => { r = String(r || '').toUpperCase(); conf.region = /^[A-Z]{2}$/.test(r) ? r : ''; save(); return region(); });
  ipcMain.handle('mtv-home', async () => {
    const lists = [
      ['trend', 'Trending this week', '/trending/all/week'],
      ['popm', 'Popular films', '/movie/popular', 'movie'],
      ['popt', 'Popular shows', '/tv/popular', 'tv'],
      ['now', 'In cinemas', '/movie/now_playing', 'movie', { region: region() }],
      ['air', 'On TV this week', '/tv/on_the_air', 'tv'],
      ['topm', 'Top rated films', '/movie/top_rated', 'movie'],
      ['topt', 'Top rated shows', '/tv/top_rated', 'tv'],
    ];
    const out = await Promise.all(lists.map(async ([k, name, p, kind, extra]) => {
      try { return { key: k, title: name, items: cards((await tmdb(p, extra || {})).results, kind) }; } catch (e) { if (/API key/.test(e.message)) throw e; return { key: k, title: name, items: [], error: e.message }; }
    }));
    return out;
  });
  ipcMain.handle('mtv-search', async (_e, q) => {
    q = String(q || '').trim().slice(0, 120);
    if (!q) return { titles: [], people: [] };
    const j = await tmdb('/search/multi', { query: q, include_adult: 'false' }, 3600e3);
    const res = j.results || [];
    return { titles: cards(res.filter((x) => x.media_type === 'movie' || x.media_type === 'tv')), people: res.filter((x) => x.media_type === 'person').slice(0, 8).map((p) => ({ id: p.id, name: p.name, photo: img(p.profile_path, 'w185'), dept: p.known_for_department || '' })) };
  });
  ipcMain.handle('mtv-genre', async (_e, kind, id) => {
    kind = kind === 'tv' ? 'tv' : 'movie';
    const j = await tmdb(`/discover/${kind}`, { with_genres: String(Number(id) || 0), sort_by: 'popularity.desc', 'vote_count.gte': '100' });
    return cards(j.results, kind);
  });
  ipcMain.handle('mtv-title', async (_e, kind, id) => {
    kind = kind === 'tv' ? 'tv' : 'movie';
    id = Number(id);
    if (!Number.isFinite(id) || id <= 0) throw new Error('No such title.');
    const append = kind === 'tv' ? 'aggregate_credits,recommendations,similar,videos,watch/providers,external_ids,content_ratings' : 'credits,recommendations,similar,videos,watch/providers,external_ids,release_dates';
    const d = await tmdb(`/${kind}/${id}`, { append_to_response: append }, 3 * DAY);
    const t = title(d, kind, region());
    t.genreIds = (d.genres || []).map((g) => ({ id: g.id, name: g.name }));
    return t;
  });
  ipcMain.handle('mtv-season', async (_e, id, n) => season(await tmdb(`/tv/${Number(id)}/season/${Number(n)}`, {}, DAY)));
  ipcMain.handle('mtv-person', async (_e, id) => person(await tmdb(`/person/${Number(id)}`, { append_to_response: 'combined_credits' }, 3 * DAY)));
  ipcMain.handle('mtv-where', async (_e, kind, id) => onServers(kind === 'tv' ? 'tv' : 'movie', Number(id)));
  // Which titles are on your servers (TMDB ids), for the badges on cards.
  ipcMain.handle('mtv-have', async () => { await reindex(false).catch(() => {}); return { movie: Object.keys(index.movie).map(Number), tv: Object.keys(index.tv).map(Number) }; });
  ipcMain.handle('mtv-reindex', async () => { await reindex(true); return conf.servers.map(pub); });

  // Servers: add (sign in), remove.
  ipcMain.handle('mtv-server-add', async (_e, o) => {
    o = o || {};
    const kind = KINDS.includes(o.kind) ? o.kind : '';
    const url = cleanUrl(o.url);
    if (!kind) throw new Error('Pick Jellyfin, Emby or Plex.');
    if (!url) throw new Error('That address doesn\'t look right (like http://192.168.1.20:8096).');
    const s = { id: crypto.randomBytes(6).toString('hex'), kind, url, name: '', user: '', token: '', userId: '' };
    if (kind === 'plex') {
      const tok = String(o.token || '').trim();
      if (!/^[\w-]{8,64}$/.test(tok)) throw new Error('Paste your Plex token (X-Plex-Token).');
      s.token = await enc(tok);
      const j = await srvFetch({ ...s, name: 'Plex' }, '/');
      s.name = ((j.MediaContainer || {}).friendlyName) || 'Plex';
    } else {
      const user = String(o.user || '').trim();
      if (!user) throw new Error('Your user name on the server, please.');
      let r;
      try {
        r = await net.fetch(`${url}/Users/AuthenticateByName`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Emby-Authorization': embyAuth(conf.device) }, body: JSON.stringify({ Username: user, Pw: String(o.password || '') }) });
      } catch { throw new Error('Couldn\'t reach the server at that address.'); }
      if (r.status === 401) throw new Error('The server didn\'t take that user name and password.');
      if (!r.ok) throw new Error(`The server answered ${r.status}.`);
      const j = await r.json();
      if (!j.AccessToken || !j.User) throw new Error('The server didn\'t sign you in.');
      s.token = await enc(j.AccessToken);
      s.userId = String(j.User.Id || '');
      s.user = user;
      s.name = (j.ServerName || (kind === 'emby' ? 'Emby' : 'Jellyfin')).slice(0, 60);
      // (the password itself is not kept: only the server's sign-in token)
    }
    conf.servers.push(s);
    save();
    reindex(true).catch(() => {});
    return conf.servers.map(pub);
  });
  ipcMain.handle('mtv-server-remove', async (_e, id) => {
    const s = srvOf(id);
    if (s && s.kind !== 'plex' && s.token) { try { const tok = await dec(s.token); await net.fetch(`${s.url}/Sessions/Logout`, { method: 'POST', headers: { 'X-Emby-Token': tok, 'X-Emby-Authorization': embyAuth(conf.device, tok) } }); } catch { /* gone anyway */ } }
    conf.servers = conf.servers.filter((x) => x.id !== id);
    save();
    reindex(true).catch(() => {});
    return conf.servers.map(pub);
  });

  // Your list (films and shows to watch), kept here: [{ kind, id, title, year, poster, at }]
  let list = readJ('mtv-list.json', []);
  if (!Array.isArray(list)) list = [];
  ipcMain.handle('mtv-list', () => list);
  ipcMain.handle('mtv-list-set', (_e, c, on) => {
    if (!c || (c.kind !== 'movie' && c.kind !== 'tv') || !Number.isFinite(Number(c.id))) return list;
    list = list.filter((x) => !(x.kind === c.kind && x.id === Number(c.id)));
    if (on) list.unshift({ kind: c.kind, id: Number(c.id), title: String(c.title || '').slice(0, 200), year: c.year || null, poster: /^https:\/\/image\.tmdb\.org\//.test(c.poster || '') ? c.poster : '', at: Date.now() });
    writeJ('mtv-list.json', list.slice(0, 500));
    return list;
  });

  return { resolve, played };
}

module.exports = { TMDB_SERVER, setup, card, cards, title, season, person, tmdbOfGuids, cleanUrl, embyAuth };
