// Movies & TV (movies-tv.js): TMDB's answers made into cards and title pages, your servers read, the
// stream address only from a key, and the token never shown to the page.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../lib/video/movies-tv.js');

test('movies & tv: cards from TMDB lists (films, shows, mixed), junk left out', () => {
  const c = M.cards([
    { id: 603, title: 'The Matrix', release_date: '1999-03-31', poster_path: '/m.jpg', backdrop_path: '/b.jpg', vote_average: 8.2, vote_count: 25000, media_type: 'movie' },
    { id: 1399, name: 'Game of Thrones', first_air_date: '2011-04-17', poster_path: '/g.jpg', media_type: 'tv' },
    { id: 5, name: 'Someone', media_type: 'person' },
    { id: 'x', title: 'Bad' },
    null,
  ]);
  assert.deepStrictEqual(c.map((x) => [x.kind, x.id, x.title, x.year]), [['movie', 603, 'The Matrix', 1999], ['tv', 1399, 'Game of Thrones', 2011]]);
  assert.strictEqual(c[0].poster, 'https://image.tmdb.org/t/p/w342/m.jpg');
  assert.strictEqual(c[0].rating, 8.2);
  assert.strictEqual(c[1].rating, null);
  // (a path that isn't one of TMDB's: no picture)
  assert.strictEqual(M.card({ id: 1, title: 'X', poster_path: 'https://evil/x.jpg' }, 'movie').poster, '');
});

test('movies & tv: a title page: cast, director, trailer, related (no repeats), where to stream, rating', () => {
  const d = {
    id: 603, title: 'The Matrix', release_date: '1999-03-31', runtime: 136, genres: [{ id: 28, name: 'Action' }], tagline: 'Free your mind',
    credits: { cast: [{ id: 1, name: 'Keanu Reeves', character: 'Neo', profile_path: '/k.jpg' }], crew: [{ name: 'Lana Wachowski', job: 'Director' }, { name: 'X', job: 'Editor' }] },
    videos: { results: [{ site: 'YouTube', key: 'teaser00001', type: 'Teaser' }, { site: 'YouTube', key: 'trailer0001', type: 'Trailer', official: true }, { site: 'Vimeo', key: 'v', type: 'Trailer' }] },
    recommendations: { results: [{ id: 604, title: 'Reloaded' }] },
    similar: { results: [{ id: 604, title: 'Reloaded' }, { id: 605, title: 'Revolutions' }] },
    'watch/providers': { results: { GB: { link: 'https://www.themoviedb.org/movie/603/watch', flatrate: [{ provider_id: 8, provider_name: 'Netflix', logo_path: '/n.jpg' }], rent: [{ provider_id: 2, provider_name: 'Apple TV', logo_path: '/a.jpg' }] } } },
    release_dates: { results: [{ iso_3166_1: 'GB', release_dates: [{ certification: '' }, { certification: '15' }] }] },
    external_ids: { imdb_id: 'tt0133093' },
  };
  const t = M.title(d, 'movie', 'GB');
  assert.deepStrictEqual(t.cast[0], { id: 1, name: 'Keanu Reeves', role: 'Neo', eps: null, photo: 'https://image.tmdb.org/t/p/w185/k.jpg' });
  assert.deepStrictEqual(t.by, ['Lana Wachowski']);
  assert.strictEqual(t.trailer.key, 'trailer0001');
  assert.deepStrictEqual(t.related.map((x) => x.id), [604, 605]);
  assert.deepStrictEqual(t.providers.stream.map((p) => p.name), ['Netflix']);
  assert.deepStrictEqual(t.providers.rent.map((p) => p.name), ['Apple TV']);
  assert.strictEqual(t.cert, '15');
  assert.strictEqual(t.imdb, 'tt0133093');
  assert.strictEqual(M.title(d, 'movie', 'US').providers, null);
});

test('movies & tv: a show: seasons (empty ones left out), its creators, cast across episodes; a season\'s episodes', () => {
  const t = M.title({
    id: 1399, name: 'GoT', first_air_date: '2011-04-17', created_by: [{ name: 'D. B. Weiss' }], episode_run_time: [60],
    seasons: [{ season_number: 0, name: 'Specials', episode_count: 0 }, { season_number: 1, name: 'Season 1', episode_count: 10, air_date: '2011-04-17', poster_path: '/s1.jpg' }],
    aggregate_credits: { cast: [{ id: 2, name: 'Emilia Clarke', roles: [{ character: 'Daenerys' }], total_episode_count: 62 }] },
    next_episode_to_air: { season_number: 2, episode_number: 1, air_date: '2027-01-01' },
  }, 'tv', 'US');
  assert.deepStrictEqual(t.seasons.map((s) => [s.n, s.eps, s.year]), [[1, 10, 2011]]);
  assert.deepStrictEqual(t.by, ['D. B. Weiss']);
  assert.deepStrictEqual([t.cast[0].role, t.cast[0].eps, t.runtime], ['Daenerys', 62, 60]);
  assert.deepStrictEqual(t.next, { s: 2, e: 1, date: '2027-01-01' });
  const s = M.season({ season_number: 1, episodes: [{ episode_number: 1, name: 'Winter Is Coming', still_path: '/e1.jpg', runtime: 62, air_date: '2011-04-17' }, { episode_number: 2 }] });
  assert.deepStrictEqual(s.eps.map((e) => [e.n, e.name, e.still]), [[1, 'Winter Is Coming', 'https://image.tmdb.org/t/p/w300/e1.jpg'], [2, 'Episode 2', '']]);
});

test('movies & tv: Plex guids → TMDB id; server addresses tidied (only http and https)', () => {
  assert.strictEqual(M.tmdbOfGuids([{ id: 'imdb://tt1' }, { id: 'tmdb://603' }]), 603);
  assert.strictEqual(M.tmdbOfGuids([{ id: 'tvdb://1' }]), null);
  assert.strictEqual(M.cleanUrl(' http://192.168.1.20:8096/ '), 'http://192.168.1.20:8096');
  assert.strictEqual(M.cleanUrl('https://media.example.com/jellyfin//'), 'https://media.example.com/jellyfin');
  assert.strictEqual(M.cleanUrl('file:///C:/x'), '');
  assert.strictEqual(M.cleanUrl('nonsense'), '');
});

test('movies & tv: signing in to Jellyfin, finding a show\'s episodes on it, and its stream only from a key', async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-mtv-'));
  const handlers = {};
  const calls = [];
  const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const net = {
    fetch: async (url, opt = {}) => {
      calls.push([url, opt]);
      if (url.startsWith('https://api.themoviedb.org/3/configuration')) return res(200, {});
      if (url.endsWith('/Users/AuthenticateByName')) return JSON.parse(opt.body).Pw === 'pw' ? res(200, { AccessToken: 'TOKEN123', User: { Id: 'u1' }, ServerName: 'Home' }) : res(401, {});
      if (url.includes('/Users/u1/Items?')) return res(200, { Items: [{ Id: 'ser1', Type: 'Series', Name: 'GoT', ProviderIds: { Tmdb: '1399' } }, { Id: 'mov1', Type: 'Movie', Name: 'The Matrix', ProviderIds: { Tmdb: '603' } }] });
      if (url.includes('/Shows/ser1/Episodes')) return res(200, { Items: [{ Id: 'ep1', ParentIndexNumber: 1, IndexNumber: 1, Name: 'Winter' }, { Id: 'ep2', ParentIndexNumber: 1, IndexNumber: 2, Name: 'Kingsroad' }] });
      if (url.endsWith('/Users/u1/Items/ep2')) return res(200, { Type: 'Episode', SeriesName: 'GoT', ParentIndexNumber: 1, IndexNumber: 2, Name: 'Kingsroad' });
      return res(404, {});
    },
  };
  const mtv = M.setup({ app: { getPath: () => ud, getLocale: () => 'en-GB' }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, net, enc: async (s) => `E(${s})`, dec: (b) => b.replace(/^E\((.*)\)$/, '$1') });
  assert.strictEqual((await handlers['mtv-config']()).region, 'GB');
  await assert.rejects(handlers['mtv-server-add'](null, { kind: 'jellyfin', url: 'http://nas:8096', user: 'matt', password: 'nope' }), /didn't take/);
  const list = await handlers['mtv-server-add'](null, { kind: 'jellyfin', url: 'http://nas:8096/', user: 'matt', password: 'pw' });
  assert.deepStrictEqual(list.map((s) => [s.kind, s.name, s.url, s.ok]), [['jellyfin', 'Home', 'http://nas:8096', true]]);
  assert.ok(!JSON.stringify(list).includes('TOKEN123'), 'the token stays in the main process');
  assert.ok(!fs.readFileSync(path.join(ud, 'movies-tv.json'), 'utf8').includes('"pw"'), 'the password isn\'t kept');
  await handlers['mtv-reindex']();
  const movie = await handlers['mtv-where'](null, 'movie', 603);
  assert.strictEqual(movie.length, 1);
  const eps = await handlers['mtv-where'](null, 'tv', 1399);
  assert.deepStrictEqual(Object.keys(eps), ['1:1', '1:2']);
  assert.ok(!JSON.stringify(eps).includes('TOKEN123'));
  const r = await mtv.resolve(eps['1:2'][0].key);
  assert.strictEqual(r.url, 'http://nas:8096/Videos/ep2/stream?static=true&api_key=TOKEN123');
  assert.strictEqual(r.name, 'GoT · S1E2 · Kingsroad');
  assert.strictEqual(await mtv.resolve('srv:000000000000:ep2'), null);
  assert.strictEqual(await mtv.resolve('http://evil/x'), null);
  // Your list
  await handlers['mtv-list-set'](null, { kind: 'movie', id: 603, title: 'The Matrix', poster: 'https://evil/x.jpg' }, true);
  const l = await handlers['mtv-list-set'](null, { kind: 'tv', id: 1399, title: 'GoT' }, true);
  assert.deepStrictEqual(l.map((x) => [x.kind, x.id, x.poster]), [['tv', 1399, ''], ['movie', 603, '']]);
  assert.strictEqual((await handlers['mtv-list-set'](null, { kind: 'tv', id: 1399 }, false)).length, 1);
  fs.rmSync(ud, { recursive: true, force: true });
});

test('movies & tv: no key of your own: Nabbit\'s details server; your own key straight to TMDB (v4 token as a bearer, v3 key in the address)', async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-mtv-'));
  const handlers = {};
  const seen = [];
  const net = { fetch: async (url, opt = {}) => { seen.push([url, (opt.headers || {}).Authorization || '']); return { ok: true, status: 200, json: async () => ({ results: [{ id: 1, title: 'A', media_type: 'movie' }] }) }; } };
  M.setup({ app: { getPath: () => ud }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, net, enc: async (s) => s, dec: (b) => b });
  assert.strictEqual((await handlers['mtv-config']()).ownKey, false);
  const r = await handlers['mtv-search'](null, 'matrix');
  assert.strictEqual(r.titles[0].title, 'A');
  assert.ok(seen[0][0].startsWith(`${M.TMDB_SERVER}/3/search/multi?`), seen[0][0]);
  assert.ok(!seen[0][0].includes('api_key'));
  await handlers['mtv-key'](null, 'a'.repeat(32));
  await handlers['mtv-search'](null, 'other');
  assert.ok(seen[seen.length - 1][0].startsWith('https://api.themoviedb.org/3/search/multi?'));
  assert.ok(seen[seen.length - 1][0].includes(`api_key=${'a'.repeat(32)}`));
  await handlers['mtv-key'](null, `eyJ${'b'.repeat(200)}`);
  await handlers['mtv-search'](null, 'third');
  assert.ok(!seen[seen.length - 1][0].includes('api_key='));
  assert.ok(seen[seen.length - 1][1].startsWith('Bearer eyJ'));
  // (asked again: from what was kept)
  const n = seen.length;
  await handlers['mtv-search'](null, 'third');
  assert.strictEqual(seen.length, n);
  fs.rmSync(ud, { recursive: true, force: true });
});
