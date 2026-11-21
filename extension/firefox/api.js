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

async function call(path, { method = 'GET', body, token } = {}) {
  let res;
  try {
    res = await fetch(NABBIT + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      credentials: 'omit',
    });
  } catch (e) {
    console.warn('Nabbit: request failed', path, e);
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
  const data = await call('/v1/status', { token: await getToken() });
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

// mode: 'video' | 'music'
async function nabbitOpen(url, mode) {
  const token = await getToken();
  if (!token) throw new NabbitError('unpaired', 'Not connected to Nabbit yet.');
  return call('/v1/open', { method: 'POST', body: { url, mode }, token });
}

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
