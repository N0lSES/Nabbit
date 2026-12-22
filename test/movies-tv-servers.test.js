// Movies & TV with media servers: stand-ins for today's Jellyfin (its older addresses gone, as in the official
// client @jellyfin/sdk 1.0), an older Jellyfin / Emby, and Plex (new and old agents), over real HTTP.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const M = require('../lib/video/movies-tv.js');

const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), Buffer.alloc(300, 7)]);
const MIN = 60 * 1e7; // a minute, in Jellyfin's ticks

function serve(t, answer) {
  return new Promise((resolve) => {
    const seen = [];
    const s = http.createServer((q, r) => {
      let body = '';
      q.on('data', (d) => { body += d; });
      q.on('end', () => {
        const u = new URL(q.url, 'http://x');
        seen.push(`${q.method} ${u.pathname}`);
        const a = answer({ method: q.method, path: u.pathname, q: u.searchParams, headers: q.headers, body });
        if (Buffer.isBuffer(a)) { r.writeHead(200, { 'Content-Type': 'image/jpeg' }); r.end(a); return; }
        if (typeof a === 'number' || a == null) { r.writeHead(a || 404); r.end(); return; }
        r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(a));
      });
    });
    s.listen(0, '127.0.0.1', () => { t.after(() => { s.closeAllConnections(); s.close(); }); resolve({ url: `http://127.0.0.1:${s.address().port}`, host: `127.0.0.1:${s.address().port}`, seen }); });
  });
}
function nabbit(t) {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'nabbit-srv-')), h = {};
  t.after(() => fs.rmSync(ud, { recursive: true, force: true }));
  const m = M.setup({ app: { getPath: () => ud, getLocale: () => 'en-US' }, ipcMain: { handle: (n, f) => { h[n] = f; } }, net: { fetch: (u, o) => fetch(u, o) }, enc: async (s) => `E(${s})`, dec: (b) => b.replace(/^E\((.*)\)$/, '$1') });
  return { ...m, call: (n, ...a) => h[n](null, ...a) };
}
// modern: only the addresses the newest Jellyfin has, and only its Authorization header.
const jellyfin = (modern) => ({ method, path: p, q, headers, body }) => {
  if (p === '/System/Info/Public') return { ServerName: 'Den' };
  const auth = headers.authorization || '';
  if (p === '/Users/AuthenticateByName' && method === 'POST') return /^MediaBrowser Client="Nabbit", Device="[^"]+", DeviceId="\w+", Version="[^"]+"$/.test(auth) && JSON.parse(body).Pw === '' ? { AccessToken: 'TOK', User: { Id: 'u1' }, ServerName: 'Den' } : 401;
  if (!(modern ? /, Token="TOK"$/.test(auth) : headers['x-emby-token'] === 'TOK')) return 401;
  const items = modern ? '/Items' : '/Users/u1/Items';
  if (modern && q.get('userId') !== 'u1' && /^\/(Items(\/\w+)?|UserPlayedItems\/\w+)$/.test(p)) return 400;
  if (p === items && method === 'GET') return { Items: [
    { Id: 'aa1', Type: 'Movie', Name: 'Rocky II', ProductionYear: 1979, ProviderIds: {} }, { Id: 'aa2', Type: 'Movie', Name: 'The Matrix', ProductionYear: 1999, ProviderIds: { Tmdb: '603' } }, { Id: 'bb1', Type: 'Series', Name: 'The Office (US)', ProductionYear: 2005, ProviderIds: { Imdb: 'tt1' } }] };
  if (p === `${items}/e2`) return { Id: 'e2', Type: 'Episode', SeriesName: 'The Office', ParentIndexNumber: 1, IndexNumber: 2, Name: 'Diversity Day', RunTimeTicks: 22 * MIN, UserData: { PlaybackPositionTicks: 5 * MIN }, ImageTags: { Primary: 'x' } };
  if (p === `${items}/aa2`) return { Id: 'aa2', Type: 'Movie', Name: 'The Matrix', ProductionYear: 1999, RunTimeTicks: 136 * MIN, UserData: { Played: true }, ImageTags: { Primary: 'p' }, BackdropImageTags: ['b'] };
  if (p === '/Shows/bb1/Episodes') return { Items: [{ Id: 'e1', ParentIndexNumber: 1, IndexNumber: 1, Name: 'Pilot', RunTimeTicks: 22 * MIN, UserData: { Played: true } }, { Id: 'e2', ParentIndexNumber: 1, IndexNumber: 2, Name: 'Diversity Day', RunTimeTicks: 22 * MIN, UserData: { PlaybackPositionTicks: 5 * MIN } }, { Id: 'e3', Name: 'No number' }] };
  if (/^\/Items\/(e2\/Images\/Primary|aa2\/Images\/Backdrop\/0)$/.test(p)) return JPG;
  if (p === (modern ? '/UserPlayedItems/e2' : '/Users/u1/PlayedItems/e2') && method === 'POST') return {};
  return 404;
};

for (const modern of [true, false]) test(`media servers: Jellyfin ${modern ? 'today' : 'and Emby, older'}: signed in with a pasted address, matched by id or by name, where you were, its picture, marked played`, async (t) => {
  const s = await serve(t, jellyfin(modern)), n = nabbit(t);
  const [srv] = await n.call('mtv-server-add', { kind: modern ? 'jellyfin' : 'emby', url: modern ? `${s.host}` : `${s.url}/web/index.html#!/home`, user: 'matt', password: '' });
  assert.deepStrictEqual([srv.name, srv.url, srv.ok], ['Den', s.url, true]);
  const [after] = await n.call('mtv-reindex');
  assert.strictEqual(after.error, '');
  const have = await n.call('mtv-have');
  assert.deepStrictEqual([have.movie, have.tv, have.named.movie, have.named.tv], [[603], [], [{ title: 'Rocky II', year: 1979 }], [{ title: 'The Office (US)', year: 2005 }]]);
  assert.strictEqual((await n.call('mtv-where', 'movie', 603, ['The Matrix'], 1999)).length, 1);
  assert.strictEqual((await n.call('mtv-where', 'movie', 1367, ['Rocky 2'], 1979)).length, 1, 'by its name and year');
  assert.strictEqual((await n.call('mtv-where', 'movie', 9, ['Rocky 2'], 2015)).length, 0, 'another year: another film');
  const eps = await n.call('mtv-where', 'tv', 2316, ['The Office'], 2005);
  assert.deepStrictEqual(Object.keys(eps), ['1:1', '1:2']);
  assert.deepStrictEqual([eps['1:1'][0].seen.done, eps['1:2'][0].seen], [true, { t: 300, d: 1320, done: false }]);
  const r = await n.resolve(eps['1:2'][0].key);
  assert.strictEqual(r.url, `${s.url}/Videos/e2/stream?static=true&${modern ? 'ApiKey' : 'api_key'}=TOK`);
  assert.deepStrictEqual([r.name, r.seen.t], ['The Office · S1E2 · Diversity Day', 300]);
  const pic = await n.picture(eps['1:2'][0].key);
  assert.ok(pic && pic.ext === '.jpg' && pic.data.equals(JPG), 'the episode\'s own picture');
  assert.ok(await n.picture((await n.call('mtv-where', 'movie', 603))[0].key), 'a film\'s backdrop');
  await n.played(eps['1:2'][0].key);
  assert.ok(s.seen.includes(modern ? 'POST /UserPlayedItems/e2' : 'POST /Users/u1/PlayedItems/e2'), s.seen.join('\n'));
});

test('media servers: Plex: new and old agents, where you were, its picture, marked played; the token stays here', async (t) => {
  const s = await serve(t, ({ path: p, q, headers }) => {
    if (p === '/identity') return { MediaContainer: {} };
    if (headers['x-plex-token'] !== 'plextoken1') return 401;
    if (p === '/') return { MediaContainer: { friendlyName: 'Shelf' } };
    if (p === '/library/sections') return { MediaContainer: { Directory: [{ key: '1', type: 'movie' }, { key: '2', type: 'show' }, { key: '3', type: 'artist' }] } };
    if (p === '/library/sections/1/all') return { MediaContainer: { Metadata: [{ ratingKey: '10', title: 'The Matrix', year: 1999, guid: 'plex://movie/5d', Guid: [{ id: 'imdb://tt0133093' }, { id: 'tmdb://603' }] }, { ratingKey: '11', title: 'Alien', year: 1979, guid: 'com.plexapp.agents.themoviedb://348?lang=en' }, { ratingKey: '12', title: 'Home video', year: 2020, guid: 'local://1' }] } };
    if (p === '/library/sections/2/all') return { MediaContainer: { Metadata: [{ ratingKey: '20', title: 'Dark', year: 2017, Guid: [{ id: 'tmdb://70523' }] }] } };
    if (p === '/library/metadata/20/allLeaves') return { MediaContainer: { Metadata: [{ ratingKey: '21', parentIndex: 1, index: 1, title: 'Secrets', duration: 3e6, viewCount: 1 }, { ratingKey: '22', parentIndex: 1, index: 2, title: 'Lies', duration: 3e6, viewOffset: 6e5 }] } };
    if (p === '/library/metadata/22') return { MediaContainer: { Metadata: [{ ratingKey: '22', type: 'episode', grandparentTitle: 'Dark', parentIndex: 1, index: 2, title: 'Lies', duration: 3e6, viewOffset: 6e5, thumb: '/library/metadata/22/thumb/1', Media: [{ Part: [{ key: '/library/parts/22/1/file.mkv' }] }] }] } };
    if (p === '/photo/:/transcode' && q.get('url') === '/library/metadata/22/thumb/1') return JPG;
    if (p === '/:/scrobble' && q.get('key') === '22') return {};
    return 404;
  }), n = nabbit(t);
  await assert.rejects(n.call('mtv-server-add', { kind: 'plex', url: s.url, token: 'wrongtoken' }), /sign in/);
  await n.call('mtv-server-add', { kind: 'plex', url: `${s.host}/web/index.html#!/`, token: 'plextoken1' });
  await n.call('mtv-reindex');
  const have = await n.call('mtv-have');
  assert.deepStrictEqual([have.movie, have.tv, have.named.movie], [[348, 603], [70523], [{ title: 'Home video', year: 2020 }]]);
  const eps = await n.call('mtv-where', 'tv', 70523, ['Dark'], 2017);
  assert.deepStrictEqual([eps['1:1'][0].seen.done, eps['1:2'][0].seen], [true, { t: 600, d: 3000, done: false }]);
  assert.ok(!JSON.stringify([eps, have]).includes('plextoken1'));
  const r = await n.resolve(eps['1:2'][0].key);
  assert.deepStrictEqual([r.url, r.name], [`${s.url}/library/parts/22/1/file.mkv?X-Plex-Token=plextoken1`, 'Dark · S1E2 · Lies']);
  assert.ok((await n.picture(eps['1:2'][0].key)).data.equals(JPG));
  await n.played(eps['1:2'][0].key);
  assert.ok(s.seen.includes('GET /:/scrobble'));
});

test('media servers: one that\'s off says so, and the others still work', async (t) => {
  const s = await serve(t, jellyfin(true)), off = await serve(t, jellyfin(true)), n = nabbit(t);
  await n.call('mtv-server-add', { kind: 'jellyfin', url: s.url, user: 'a', password: '' });
  await n.call('mtv-server-add', { kind: 'jellyfin', url: off.url, user: 'b', password: '' });
  await n.call('mtv-reindex');
  const was = global.fetch;
  global.fetch = (u, o) => (String(u).startsWith(off.url) ? Promise.reject(new Error('refused')) : was(u, o));
  t.after(() => { global.fetch = was; });
  const list = await n.call('mtv-reindex');
  assert.deepStrictEqual(list.map((x) => x.error), ['', 'Den can\'t be reached. Is it on?']);
  assert.deepStrictEqual((await n.call('mtv-have')).movie, [603]);
});

test('media servers: addresses as people type them', () => {
  assert.strictEqual(M.cleanUrl('http://nas:8096/web/index.html#!/home.html'), 'http://nas:8096');
  assert.strictEqual(M.cleanUrl('https://me.example.com/jellyfin/web/#/home'), 'https://me.example.com/jellyfin');
  assert.strictEqual(M.cleanUrl('http://plex:32400/web'), 'http://plex:32400');
  assert.deepStrictEqual(M.addresses('192.168.1.20:8096'), ['http://192.168.1.20:8096', 'https://192.168.1.20:8096']);
  assert.deepStrictEqual(M.addresses('nas.local:8096')[0], 'http://nas.local:8096');
  assert.deepStrictEqual(M.addresses('jelly.example.com')[0], 'https://jelly.example.com');
  assert.deepStrictEqual([M.addresses('ftp://x'), M.addresses('two words'), M.addresses('')], [[], [], []]);
});
