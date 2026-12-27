// Talks to the Nabbit app on this computer (a small server it runs on 127.0.0.1:47815).
// Shared by the popup and the background script.
const NABBIT = 'http://127.0.0.1:47815';
const ORIGINS = { origins: ['http://127.0.0.1/*'] }; // match patterns can't name a port

class NabbitError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; } // kind: offline | unpaired | denied | other
}

async function getToken() {
  return (await browser.storage.local.get('token')).token || null;
}

// quiet: whether Nabbit is there at all is being checked (it often isn't: nothing to write down).
// wait: the most it may take (something else on that port could take a call and never answer it).
async function call(path, { method = 'GET', body, token, quiet = false, wait = 0 } = {}) {
  let res;
  try {
    res = await fetch(NABBIT + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      signal: wait ? AbortSignal.timeout(wait) : undefined,
    });
  } catch (e) {
    if (!quiet) console.warn('Nabbit: request failed', path, e);
    throw new NabbitError('offline', "Nabbit isn't running. Open the app and try again.");
  }
  let data = {};
  try { data = await res.json(); } catch {}
  if (res.status === 401) throw new NabbitError('unpaired', data.error || 'Not connected to Nabbit.');
  if (res.status === 403 && path === '/v1/pair') throw new NabbitError('denied', data.error || 'Nabbit declined the connection.');
  if (!res.ok) throw new NabbitError('other', data.error || `Nabbit answered ${res.status}.`);
  return data;
}

// → { app, version, paired }
async function nabbitStatus() {
  // This extension's version along (Nabbit tells you when a newer one is out).
  const data = await call(`/v1/status?ext=${encodeURIComponent(browser.runtime.getManifest().version)}`, { token: await getToken(), quiet: true, wait: 5000 });
  if (data.app !== 'Nabbit') throw new NabbitError('offline', "Something else is using Nabbit's port.");
  return data;
}

function pairingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes (0/O, 1/I)
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

// Waits until the user clicks Allow (or Deny) in Nabbit.
async function nabbitPair(code) {
  const info = await browser.runtime.getBrowserInfo().catch(() => ({ name: 'Firefox' }));
  const { token } = await call('/v1/pair', { method: 'POST', body: { code, name: `${info.name} extension` } });
  await browser.storage.local.set({ token });
}

async function nabbitUnpair() {
  const token = await getToken();
  if (token) await call('/v1/unpair', { method: 'POST', body: {}, token }).catch(() => {});
  await browser.storage.local.remove('token');
}

// mode: 'video' | 'music' (looked up in the downloader), 'play' | 'queue' (in the player), 'convert' (a playlist)
async function nabbitOpen(url, mode, title = '') {
  const token = await getToken();
  if (!token) throw new NabbitError('unpaired', 'Not connected to Nabbit yet.');
  return call('/v1/open', { method: 'POST', body: { url, mode, title: String(title || '').slice(0, 150) }, token });
}

// Playlists on services Nabbit can't download from: it finds the same songs elsewhere.
const convertible = (url) => /^https?:\/\/(open\.spotify\.com\/(intl-[a-z-]+\/)?playlist\/|music\.apple\.com\/.*\/playlist\/|(www\.)?deezer\.com\/.*playlist\/|(listen\.)?tidal\.com\/.*playlist\/|music\.youtube\.com\/playlist\?|soundcloud\.com\/[^/]+\/sets\/)/i.test(url || '');
const sendable = (url) => /^https?:\/\//i.test(url || '');

// The download menu's choices (formats, qualities …), from the app.
async function nabbitOptions() {
  const token = await getToken();
  if (!token) throw new NabbitError('unpaired', 'Not connected to Nabbit yet.');
  return call('/v1/options', { token });
}

// Starts a download in the app with the menu's choices. → { ok, id }
async function nabbitDownload(url, mode, options, title) {
  const token = await getToken();
  if (!token) throw new NabbitError('unpaired', 'Not connected to Nabbit yet.');
  return call('/v1/download', { method: 'POST', body: { url, mode, options, title }, token });
}

// ---------- Signing Nabbit in (YouTube Music / SoundCloud) ----------
// Only while Nabbit is waiting for it (its status lists the service under "wants"), and only your
// sign-in for that one site, sent to the app on this computer.
const SIGNIN = {
  soundcloud: { domain: 'soundcloud.com', origins: ['https://soundcloud.com/*', 'https://*.soundcloud.com/*'], ready: (cs) => cs.some((c) => c.name === 'oauth_token' && c.value), name: 'SoundCloud', page: 'https://soundcloud.com/signin' },
  spotify: { domain: 'spotify.com', origins: ['https://*.spotify.com/*'], ready: (cs) => cs.some((c) => c.name === 'sp_dc' && c.value), name: 'Spotify', page: 'https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F' },
  youtube: { domain: 'youtube.com', origins: ['https://*.youtube.com/*'], ready: (cs) => cs.some((c) => (c.name === 'SAPISID' || c.name === '__Secure-3PAPISID') && c.value), name: 'YouTube Music', page: 'https://music.youtube.com/' },
};
// The site's cookies from the cookie store you're signed in to it in (the normal one first, then any
// container), without the big short-lived ones YouTube piles up (ST-…): only what a sign-in needs, small
// enough to send (a whole YouTube jar can be too big).
async function signinCookies(service) {
  const s = SIGNIN[service];
  const getAll = async (storeId) => {
    const q = { domain: s.domain, ...(storeId ? { storeId } : {}) };
    try { return await browser.cookies.getAll({ ...q, firstPartyDomain: null }); } catch { return browser.cookies.getAll(q).catch(() => []); }
  };
  let list = await getAll(null);
  if (!s.ready(list)) {
    let stores = [];
    try { stores = await browser.cookies.getAllCookieStores(); } catch { stores = []; }
    for (const st of stores) {
      if (!st || !st.id || st.id === 'firefox-default' || st.incognito) continue;
      const other = await getAll(st.id);
      if (s.ready(other)) { list = other; break; }
    }
  }
  return list.filter((c) => !c.partitionKey && !/^ST-/.test(c.name) && String(c.value).length <= 8192).slice(0, 300)
    .map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly, expirationDate: c.expirationDate, sameSite: c.sameSite }));
}
async function nabbitSession(service, cookies) {
  const token = await getToken();
  if (!token) throw new NabbitError('unpaired', 'Not connected to Nabbit yet.');
  return call('/v1/session', { method: 'POST', body: { service, cookies }, token });
}


// ---------- Your SoundCloud likes, reposts and comments from Nabbit ----------
// The ones you pressed in the app, waiting for this browser (Nabbit's status says how many: scJobs).
async function nabbitScTake() {
  const token = await getToken();
  if (!token) throw new NabbitError('unpaired', 'Not connected to Nabbit yet.');
  return call('/v1/sc-take', { method: 'POST', body: {}, token });
}
async function nabbitScDone(id, r) {
  const token = await getToken();
  if (!token) throw new NabbitError('unpaired', 'Not connected to Nabbit yet.');
  return call('/v1/sc-done', { method: 'POST', body: { id, status: r.status || 0, text: r.text || '', error: r.error || null }, token });
}

// ---------- Updates ----------
// Firefox updates the extension from Firefox Add-ons by itself (about once a day). Nabbit says when a
// newer one is out (extLatest); this opens it (Firefox asks to update).
const XPI_LATEST = 'https://addons.mozilla.org/firefox/downloads/latest/nabbit/latest.xpi';
function newerThanMe(v) {
  const x = String(v || '').split('.').map(Number), y = browser.runtime.getManifest().version.split('.').map(Number);
  if (!v || x.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
