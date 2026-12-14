// Nabbit's film and TV details server (workers/nabbit-tmdb): only Movies & TV's asks, with Nabbit's key
// added there (never from the ask), answers kept at the edge.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

const load = () => import(pathToFileURL(path.join(__dirname, '..', 'workers', 'nabbit-tmdb', 'worker.js')).href);

test('tmdb server: only the asks Movies & TV makes, parameters tidied', async () => {
  const W = await load();
  const ask = (u) => W.checkAsk(new URL(u, 'https://x.example'));
  assert.deepStrictEqual(ask('/3/movie/603?append_to_response=credits,videos,watch/providers&language=en-US&api_key=stolen&foo=1').path, '/movie/603');
  assert.strictEqual(String(ask('/3/movie/603?append_to_response=credits&api_key=stolen&language=en-US').query), 'append_to_response=credits&language=en-US');
  assert.ok(ask('/3/tv/1399/season/2'));
  assert.ok(ask('/3/trending/all/week'));
  assert.ok(ask('/3/search/multi?query=matrix'));
  for (const bad of ['/3/account', '/3/authentication/token/new', '/3/movie/603/rating', '/3/list/1', '/4/list/1', '/3/movie/603?append_to_response=%3Cscript%3E', '/3/../movie/1', '/movie/603']) assert.strictEqual(ask(bad), null, bad);
  assert.strictEqual(W.ttlOf('/movie/603'), 86400);
  assert.strictEqual(W.ttlOf('/trending/all/week'), 21600);
});

test('tmdb server: Nabbit\'s key added (a read token as a bearer), answers passed on, kept at the edge', async () => {
  const W = (await load()).default;
  const store = new Map();
  globalThis.caches = { default: { match: async (r) => store.get(r.url) || null, put: async (r, res) => { store.set(r.url, res); } } };
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opt) => { calls.push([url, opt.headers.authorization || '']); return new Response(JSON.stringify({ id: 603, title: 'The Matrix' }), { status: 200 }); };
  try {
    const env = { TMDB_TOKEN: `eyJ${'x'.repeat(200)}` };
    const get = (u) => W.fetch(new Request(`https://nabbit-tmdb.example${u}`), env, { waitUntil: () => {} });
    const r = await get('/3/movie/603?language=en-US&api_key=theirs');
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await r.json()).title, 'The Matrix');
    assert.strictEqual(r.headers.get('cache-control'), 'public, max-age=86400');
    assert.ok(calls[0][0].startsWith('https://api.themoviedb.org/3/movie/603?language=en-US'));
    assert.ok(!calls[0][0].includes('api_key'), 'a token goes as a bearer, and theirs is dropped');
    assert.ok(calls[0][1].startsWith('Bearer eyJ'));
    await new Promise((res) => setTimeout(res, 5));
    await get('/3/movie/603?api_key=other&language=en-US');
    assert.strictEqual(calls.length, 1, 'the second ask from the edge');
    assert.strictEqual((await get('/3/account')).status, 404);
    assert.strictEqual((await W.fetch(new Request('https://nabbit-tmdb.example/3/movie/1'), {}, {})).status, 503);
    // (a v3 key goes in the address)
    store.clear();
    await W.fetch(new Request('https://nabbit-tmdb.example/3/movie/5'), { TMDB_TOKEN: 'k'.repeat(32) }, {});
    assert.ok(calls[calls.length - 1][0].includes(`api_key=${'k'.repeat(32)}`));
  } finally { globalThis.fetch = real; delete globalThis.caches; }
});
