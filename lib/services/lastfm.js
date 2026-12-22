// Last.fm for Player mode: "now playing" and scrobbles (and ♥ as Last.fm loves), with your own Last.fm
// API account (key + shared secret, from https://www.last.fm/api/account/create) and the desktop sign-in:
// Nabbit asks for a token, you approve it in the browser, Nabbit swaps it for a session key.
// Scrobbles wait in a file until Last.fm takes them (offline, or Last.fm down), up to 50 per request.
// Written for Nabbit against Last.fm's API 2.0 (https://www.last.fm/api).
'use strict';
const crypto = require('crypto');
const fs = require('fs');

const API = 'https://ws.audioscrobbler.com/2.0/';

/** api_sig: every parameter (but format / callback) as name + value, sorted by name, then the secret; MD5. */
function sign(params, secret) {
  const s = Object.keys(params).filter((k) => k !== 'format' && k !== 'callback').sort()
    .map((k) => `${k}${params[k]}`).join('');
  return crypto.createHash('md5').update(s + secret, 'utf8').digest('hex');
}

/** Scrobble parameters for up to 50 plays ({ artist, track, album, albumArtist, duration, timestamp }). */
function scrobbleParams(plays) {
  const p = {};
  plays.slice(0, 50).forEach((x, i) => {
    p[`artist[${i}]`] = x.artist;
    p[`track[${i}]`] = x.track;
    p[`timestamp[${i}]`] = String(Math.floor(x.timestamp));
    if (x.album) p[`album[${i}]`] = x.album;
    if (x.albumArtist && x.albumArtist !== x.artist) p[`albumArtist[${i}]`] = x.albumArtist;
    if (x.duration) p[`duration[${i}]`] = String(Math.round(x.duration));
  });
  return p;
}

/** A song's details as Last.fm wants them, or null if it has no artist or title. */
function playOf(t, timestamp) {
  const artist = String(t.artist || t.albumArtist || '').split(/\s*;\s*/)[0].trim();
  const track = String(t.title || '').trim();
  if (!artist || !track) return null;
  return { artist, track, album: String(t.album || '').trim(), albumArtist: String(t.albumArtist || '').trim(), duration: Number(t.duration) || 0, timestamp: Number(timestamp) || 0 };
}

/**
 * o: { fetch, getKeys() → { key, secret, sk, user }, setSession(sk, user), queueFile, openUrl(url) }
 */
// Since December 2026 Last.fm answers everything but scrobbling, now playing and signing in with error 33, unless the
// key's owner (you: it's your own key) has Last.fm Pro.
const PRO = 'Last.fm now only shares your history and loves with apps when your account has Last.fm Pro. Scrobbling still works, and Nabbit counts what you play here itself.';
function createLastfm(o) {
  let proUntil = 0; // (refused: not asked again for a day)
  const proError = () => Object.assign(new Error(PRO), { code: 33 });
  let queue = [];
  try { queue = JSON.parse(fs.readFileSync(o.queueFile, 'utf8')); if (!Array.isArray(queue)) queue = []; } catch { queue = []; }
  const saveQueue = () => { try { fs.writeFileSync(o.queueFile, JSON.stringify(queue.slice(-5000))); } catch { /* kept in memory */ } };

  async function call(method, params, { signed = true, post = true } = {}) {
    const k = o.getKeys();
    if (!k.key || (signed && !k.secret)) throw new Error('Add your Last.fm API key and secret first.');
    const p = { ...params, method, api_key: k.key };
    if (signed) p.api_sig = sign(p, k.secret);
    p.format = 'json';
    const body = new URLSearchParams(p).toString();
    const res = await o.fetch(post ? API : `${API}?${body}`, post
      ? { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Nabbit' }, body }
      : { headers: { 'User-Agent': 'Nabbit' } });
    let j;
    try { j = await res.json(); } catch { throw Object.assign(new Error(`Last.fm answered ${res.status}.`), { retry: true }); }
    if (j && j.error) {
      if (j.error === 33) { proUntil = Date.now() + 864e5; throw proError(); }
      const e = new Error(j.message || `Last.fm error ${j.error}`);
      e.code = j.error;
      e.retry = [11, 16, 29].includes(j.error); // offline, temporary error, rate limit
      if (j.error === 9) o.setSession('', ''); // the session ended: sign in again
      throw e;
    }
    return j;
  }

  // ---------- Sign-in ----------
  let pending = null; // { token, timer }
  /** Opens Last.fm's approval page; resolves with the user name once you've approved it (or rejects). */
  function connect() {
    if (pending) { clearInterval(pending.timer); pending = null; }
    return new Promise((resolve, reject) => {
      call('auth.getToken', {}, { signed: true, post: false }).then(({ token }) => {
        if (!token) throw new Error('Last.fm gave no sign-in token.');
        o.openUrl(`https://www.last.fm/api/auth/?api_key=${encodeURIComponent(o.getKeys().key)}&token=${encodeURIComponent(token)}`);
        const started = Date.now();
        const me = { token, timer: null };
        pending = me;
        // Waits for you to approve in the browser (Last.fm answers 14, "not authorised yet", until then).
        me.timer = setInterval(async () => {
          if (pending !== me) { clearInterval(me.timer); return; }
          if (Date.now() - started > 5 * 60000) { clearInterval(me.timer); pending = null; reject(new Error('Sign-in timed out. Try again.')); return; }
          try {
            const j = await call('auth.getSession', { token }, { signed: true, post: false });
            clearInterval(me.timer);
            pending = null;
            o.setSession(j.session.key, j.session.name);
            resolve(j.session.name);
            flush();
          } catch (e) {
            if (e.code === 14) return; // not approved yet
            if (e.code === 15 || e.code === 4) { clearInterval(me.timer); pending = null; reject(new Error('That sign-in expired. Try again.')); }
          }
        }, 3000);
      }).catch(reject);
    });
  }
  function cancelConnect() { if (pending) { clearInterval(pending.timer); pending = null; } }

  // ---------- Playing ----------
  const ready = () => { const k = o.getKeys(); return !!(k.key && k.secret && k.sk); };
  async function nowPlaying(t) {
    const play = playOf(t, 0);
    if (!ready() || !play) return false;
    const p = { artist: play.artist, track: play.track, sk: o.getKeys().sk };
    if (play.album) p.album = play.album;
    if (play.duration) p.duration = String(Math.round(play.duration));
    try { await call('track.updateNowPlaying', p); return true; } catch { return false; }
  }
  /** Queues a play (timestamp: when it started, in seconds) and sends what's waiting. */
  function scrobble(t, timestamp) {
    const play = playOf(t, timestamp);
    if (!play || !play.timestamp) return false;
    queue.push(play);
    saveQueue();
    flush();
    return true;
  }
  let flushing = null, retryTimer = 0;
  function flush() {
    if (flushing || !ready() || !queue.length) return flushing;
    flushing = (async () => {
      try {
        while (queue.length && ready()) {
          const batch = queue.slice(0, 50);
          try {
            await call('track.scrobble', { ...scrobbleParams(batch), sk: o.getKeys().sk });
            queue.splice(0, batch.length);
            saveQueue();
          } catch (e) {
            // Offline / Last.fm down: try again in a few minutes. Anything else: those plays can't go.
            if (e.retry || !e.code) { clearTimeout(retryTimer); retryTimer = setTimeout(flush, 5 * 60000); break; }
            if (e.code === 9) break; // signed out: kept for after you sign in again
            queue.splice(0, batch.length);
            saveQueue();
          }
        }
      } finally { flushing = null; }
    })();
    return flushing;
  }
  async function love(t, on) {
    const play = playOf(t, 0);
    if (!ready() || !play || Date.now() < proUntil) return false;
    try { await call(on ? 'track.love' : 'track.unlove', { artist: play.artist, track: play.track, sk: o.getKeys().sk }); return true; } catch { return false; }
  }
  // ---------- Your listening (Player → Discovery) ----------
  // Read-only calls (just the API key, and your user name).
  const read = async (method, params) => { if (Date.now() < proUntil) throw proError(); return call(method, params, { signed: false, post: false }); };
  const me = () => o.getKeys().user || '';
  const num = (x) => Number(x) || 0;
  const bestImage = (imgs) => { const l = (Array.isArray(imgs) ? imgs : []).map((i) => i && i['#text']).filter(Boolean); return l.length ? l[l.length - 1] : null; };
  /** Your top artists over a period (overall | 12month | 6month | 3month | 1month | 7day) → [{ name, plays, url }]. */
  async function topArtists(period = '6month', limit = 50) {
    if (!me()) throw new Error('Sign in to Last.fm first.');
    const j = await read('user.getTopArtists', { user: me(), period, limit: String(limit) });
    return ((j.topartists && j.topartists.artist) || []).map((a) => ({ name: a.name, plays: num(a.playcount), url: a.url || null })).filter((a) => a.name);
  }
  /** You on Last.fm → { user, scrobbles, artists, since (unix s), url }. */
  async function userInfo() {
    if (!me()) throw new Error('Sign in to Last.fm first.');
    const u = (await read('user.getInfo', { user: me() })).user || {};
    return { user: u.name || me(), scrobbles: num(u.playcount), artists: num(u.artist_count), since: num(u.registered && (u.registered.unixtime || u.registered['#text'])), url: u.url || null, image: bestImage(u.image) };
  }
  /** Artists like this one (Last.fm's listeners) → [{ name, match (0–1) }]. */
  async function similar(artist, limit = 12) {
    const j = await read('artist.getSimilar', { artist, limit: String(limit), autocorrect: '1' });
    return ((j.similarartists && j.similarartists.artist) || []).map((a) => ({ name: a.name, match: Number(a.match) || 0 })).filter((a) => a.name);
  }
  /** An artist's numbers, and yours with them → { listeners, plays, yourPlays, tags }. */
  async function artistStats(artist) {
    const a = (await read('artist.getInfo', { artist, autocorrect: '1', ...(me() ? { username: me() } : {}) })).artist || {};
    const st = a.stats || {};
    return { name: a.name || artist, listeners: num(st.listeners), plays: num(st.playcount), yourPlays: num(st.userplaycount), tags: ((a.tags && a.tags.tag) || []).map((t) => t.name).filter(Boolean).slice(0, 5), url: a.url || null };
  }
  const canRead = () => !!o.getKeys().key;
  return { connect, cancelConnect, nowPlaying, scrobble, flush, love, pendingCount: () => queue.length, connecting: () => !!pending,
    needsPro: (yes) => { if (yes) proUntil = Date.now() + 864e5; return Date.now() < proUntil; }, topArtists, userInfo, similar, artistStats, canRead, user: me };
}

/** Last.fm artist.getinfo → { name, listeners, plays, tags, bio, similar, url } (null when not found). */
function parseLastfmArtist(json) {
  const a = json && json.artist;
  if (!a || !a.name) return null;
  const tags = ((a.tags && a.tags.tag) || []).map((t) => t.name).filter((t) => t && !/seen live/i.test(t)).slice(0, 5);
  const similar = ((a.similar && a.similar.artist) || []).map((x) => x.name).filter(Boolean).slice(0, 8);
  let bio = String((a.bio && (a.bio.summary || a.bio.content)) || '').replace(/<a [^>]*>.*?<\/a>\.?/gi, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (/^\s*$/.test(bio) || /^There (is|are) (more than one|several) artists? with this name/i.test(bio)) bio = '';
  return { name: a.name, listeners: Number(a.stats && a.stats.listeners) || null, plays: Number(a.stats && a.stats.playcount) || null, tags, bio: bio || null, similar, url: a.url || null };
}

// track.getInfo → { title, artist, album, listeners, plays, yourPlays, loved, tags, about, duration (s), url }, or null.
function parseLastfmTrack(json) {
  const t = json && json.track;
  if (!t || !t.name) return null;
  const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const tags = ((t.toptags && t.toptags.tag) || []).map((x) => x && x.name).filter((x) => x && !/seen live/i.test(x)).slice(0, 6);
  let about = String((t.wiki && (t.wiki.summary || t.wiki.content)) || '').replace(/<a [^>]*>.*?<\/a>\.?/gi, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (!about) about = null;
  const dur = num(t.duration);
  return {
    title: t.name, artist: (t.artist && (t.artist.name || t.artist['#text'])) || '', album: (t.album && (t.album.title || t.album['#text'])) || '',
    listeners: num(t.listeners), plays: num(t.playcount), yourPlays: num(t.userplaycount), loved: t.userloved === '1' || t.userloved === 1 ? true : t.userloved != null ? false : null,
    tags, about, duration: dur ? Math.round(dur / 1000) : null, url: t.url || null,
  };
}

module.exports = { PRO, createLastfm, sign, scrobbleParams, playOf, parseLastfmArtist, parseLastfmTrack };
