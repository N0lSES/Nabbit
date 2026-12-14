// Nabbit's film and TV details server (a Cloudflare Worker): Movies & TV's pictures and details from
// TMDB, with Nabbit's own TMDB key, so nobody using Nabbit needs one. The key stays here (a secret,
// TMDB_TOKEN: the "API Read Access Token" or the "API Key"); Nabbit asks this instead of TMDB.
//
//   GET /3/<path>?<params>  → TMDB's answer for the same (only what Movies & TV asks: ALLOWED below),
//                             kept at Cloudflare's edge a while (lists 6 h, titles a day), so most asks
//                             never reach TMDB at all.
//
// Nothing about whoever asks is kept. Pictures don't come through here (they're TMDB's own image.tmdb.org).

const API = 'https://api.themoviedb.org/3';
// What Movies & TV asks (movies-tv.js), and nothing else.
const ALLOWED = [
  /^\/configuration$/,
  /^\/trending\/(all|movie|tv)\/(day|week)$/,
  /^\/movie\/(popular|top_rated|now_playing|upcoming)$/,
  /^\/tv\/(popular|top_rated|on_the_air|airing_today)$/,
  /^\/search\/(multi|movie|tv|person)$/,
  /^\/discover\/(movie|tv)$/,
  /^\/(movie|tv)\/\d{1,9}$/,
  /^\/tv\/\d{1,9}\/season\/\d{1,3}$/,
  /^\/person\/\d{1,9}$/,
];
const PARAMS = new Set(['language', 'region', 'page', 'query', 'include_adult', 'append_to_response', 'with_genres', 'sort_by', 'vote_count.gte']);
const APPEND = /^[a-z_/,]{0,200}$/;

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...extra } });

/** An ask → the TMDB path and its tidied parameters, or null (not one Movies & TV makes). */
export function checkAsk(url) {
  const m = /^\/3(\/[\w/]+)$/.exec(url.pathname);
  if (!m || !ALLOWED.some((r) => r.test(m[1]))) return null;
  const q = new URLSearchParams();
  for (const [k, v] of [...url.searchParams].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!PARAMS.has(k) || v.length > 200) continue;
    if (k === 'append_to_response' && !APPEND.test(v)) return null;
    if (k === 'page' && !/^\d{1,3}$/.test(v)) continue;
    q.set(k, v);
  }
  return { path: m[1], query: q };
}
// How long an answer is kept: titles, seasons and people a day; lists and searches 6 hours.
export const ttlOf = (p) => (/^\/(movie|tv|person)\/\d/.test(p) ? 86400 : /^\/configuration$/.test(p) ? 7 * 86400 : 21600);

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET', 'access-control-allow-headers': 'content-type' } });
    if (url.pathname === '/') return new Response('Nabbit film and TV details: TMDB\'s, for Nabbit\'s Movies & TV.\nThis product uses the TMDB API but is not endorsed or certified by TMDB.\n', { headers: { 'content-type': 'text/plain' } });
    if (req.method !== 'GET') return json({ error: 'Only GET.' }, 405);
    const ask = checkAsk(url);
    if (!ask) return json({ error: 'Not something Nabbit asks.' }, 404);
    const key = String(env.TMDB_TOKEN || '');
    if (!key) return json({ error: 'This server has no TMDB key yet.' }, 503);
    // (the same ask, the same answer: kept at the edge under the tidied address)
    const cacheKey = new Request(`https://nabbit-tmdb.cache/3${ask.path}?${ask.query}`);
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    if (cache) { const hit = await cache.match(cacheKey); if (hit) return hit; }
    const q = new URLSearchParams(ask.query);
    const bearer = key.length > 60;
    if (!bearer) q.set('api_key', key);
    let r;
    try { r = await fetch(`${API}${ask.path}?${q}`, { headers: { accept: 'application/json', ...(bearer ? { authorization: `Bearer ${key}` } : {}) } }); } catch { return json({ error: 'TMDB can\'t be reached right now.' }, 502); }
    if (r.status === 404) return json({ error: 'TMDB doesn\'t have that.' }, 404, { 'cache-control': 'public, max-age=3600' });
    if (r.status === 429) return json({ error: 'Busy: try again in a moment.' }, 429, { 'retry-after': '5' });
    if (!r.ok) return json({ error: `TMDB answered ${r.status}.` }, 502);
    const body = await r.text();
    const res = new Response(body, { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': `public, max-age=${ttlOf(ask.path)}` } });
    if (cache) { const put = cache.put(cacheKey, res.clone()); if (ctx && ctx.waitUntil) ctx.waitUntil(put); else await put; }
    return res;
  },
};
