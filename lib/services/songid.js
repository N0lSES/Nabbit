'use strict';
// Song identification ("what's this song?") through the user's own recognition service:
// AudD, ACRCloud or AudioTag. The renderer records a short clip (this PC's sound or the mic)
// and sends it here as a 16-bit mono WAV; it goes to the chosen service and nowhere else.
const crypto = require('crypto');

const SERVICES = ['audd', 'acr', 'audiotag'];

// multipart/form-data by hand (works with any fetch that takes a Buffer body).
function multipart(fields, file) {
  const b = `----nabbit${crypto.randomBytes(8).toString('hex')}`;
  const parts = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (file) {
    parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.name}"\r\nContent-Type: ${file.type || 'audio/wav'}\r\n\r\n`));
    parts.push(Buffer.from(file.data));
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${b}--\r\n`));
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${b}` };
}

const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 300);
const song = (o) => ({ title: clean(o.title), artist: clean(o.artist), album: clean(o.album), year: clean(o.year).slice(0, 4), isrc: clean(o.isrc), spotify: clean(o.spotify), youtube: clean(o.youtube), link: clean(o.link) });

// ---- AudD: POST api_token + file to https://api.audd.io/
function parseAudd(j) {
  if (!j || typeof j !== 'object') return { error: 'AudD gave no answer' };
  if (j.status === 'error') {
    const e = j.error || {};
    const code = Number(e.error_code);
    if (code === 900 || code === 901) return { error: 'AudD didn\'t accept the key', badKey: true };
    if (code === 902) return { error: 'Your AudD requests are used up', limit: true };
    return { error: `AudD: ${clean(e.error_message) || 'error'}` };
  }
  const r = j.result;
  if (!r) return { none: true };
  return { song: song({ title: r.title, artist: r.artist, album: r.album, year: r.release_date, link: r.song_link, spotify: r.spotify && r.spotify.id, isrc: r.spotify && r.spotify.external_ids && r.spotify.external_ids.isrc }) };
}

// ---- ACRCloud: signed POST to https://<host>/v1/identify
function acrSignature(key, secret, timestamp) {
  const s = ['POST', '/v1/identify', key, 'audio', '1', String(timestamp)].join('\n');
  return crypto.createHmac('sha1', secret).update(s).digest('base64');
}
function parseAcr(j) {
  const st = (j && j.status) || {};
  const code = Number(st.code);
  if (code === 1001) return { none: true };
  if (code === 3001 || code === 3014 || code === 2004) return { error: 'ACRCloud didn\'t accept the key or secret', badKey: true };
  if (code === 3003 || code === 3015) return { error: 'Your ACRCloud requests are used up', limit: true };
  if (code !== 0) return { error: `ACRCloud: ${clean(st.msg) || 'error'}` };
  const m = j.metadata && Array.isArray(j.metadata.music) && j.metadata.music[0];
  if (!m) return { none: true };
  const ex = m.external_metadata || {};
  const sp = ex.spotify && ex.spotify.track && ex.spotify.track.id;
  const yt = ex.youtube && ex.youtube.vid;
  return { song: song({ title: m.title, artist: (m.artists || []).map((a) => a && a.name).filter(Boolean).join(', '), album: m.album && m.album.name, year: m.release_date, isrc: m.external_ids && m.external_ids.isrc, spotify: sp, youtube: yt }) };
}

// ---- AudioTag: identify → token, then get_result until it isn't "wait".
function audiotagErr(e) {
  const s = clean(e);
  if (/api key/i.test(s)) return { error: 'AudioTag didn\'t accept the key', badKey: true };
  if (/credit balance/i.test(s)) return { error: 'Your AudioTag audio for this month is used up', limit: true };
  if (/too short/i.test(s)) return { error: 'The clip was too short for AudioTag' };
  return { error: `AudioTag: ${s || 'error'}` };
}
function parseAudioTag(j) {
  if (!j || typeof j !== 'object') return { error: 'AudioTag gave no answer' };
  if (!j.success) return audiotagErr(j.error);
  if (j.result === 'wait') return { wait: true };
  if (j.result === 'not found') return { none: true };
  if (j.result !== 'found') return { error: 'AudioTag gave an odd answer' };
  const best = (Array.isArray(j.data) ? j.data : []).slice().sort((a, b) => (Number(b && b.confidence) || 0) - (Number(a && a.confidence) || 0))[0];
  const t = best && Array.isArray(best.tracks) && best.tracks[0];
  if (!Array.isArray(t)) return { none: true };
  return { song: song({ title: t[0], artist: t[1], album: t[2], year: t[3] }) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function identify(o) {
  const { svc, fetch } = o;
  const wav = Buffer.from(o.wav);
  const json = async (r) => { try { return await r.json(); } catch { return null; } };
  if (svc === 'audd') {
    if (!o.key) return { error: 'Add your AudD key in Settings', badKey: true };
    const m = multipart({ api_token: o.key, return: 'spotify' }, { field: 'file', name: 'clip.wav', data: wav });
    const r = await fetch('https://api.audd.io/', { method: 'POST', headers: { 'content-type': m.type }, body: m.body });
    return parseAudd(await json(r));
  }
  if (svc === 'acr') {
    if (!o.key || !o.secret || !o.host) return { error: 'Add your ACRCloud host, key and secret in Settings', badKey: true };
    const ts = Math.floor(Date.now() / 1000);
    const m = multipart({ access_key: o.key, sample_bytes: String(wav.length), timestamp: String(ts), signature: acrSignature(o.key, o.secret, ts), data_type: 'audio', signature_version: '1' }, { field: 'sample', name: 'clip.wav', data: wav });
    const host = String(o.host).replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    const r = await fetch(`https://${host}/v1/identify`, { method: 'POST', headers: { 'content-type': m.type }, body: m.body });
    return parseAcr(await json(r));
  }
  if (svc === 'audiotag') {
    if (!o.key) return { error: 'Add your AudioTag key in Settings', badKey: true };
    const m = multipart({ apikey: o.key, action: 'identify' }, { field: 'file', name: 'clip.wav', data: wav });
    const r = await fetch('https://audiotag.info/api', { method: 'POST', headers: { 'content-type': m.type }, body: m.body });
    const j = await json(r);
    if (!j || !j.success) return audiotagErr(j && j.error);
    if (!j.token) return { error: 'AudioTag gave no job' };
    for (let i = 0; i < 60; i++) {
      await sleep(i < 4 ? 500 : 1000);
      const p = multipart({ apikey: o.key, action: 'get_result', token: j.token });
      const x = parseAudioTag(await json(await fetch('https://audiotag.info/api', { method: 'POST', headers: { 'content-type': p.type }, body: p.body })));
      if (!x.wait) return x;
    }
    return { error: 'AudioTag took too long' };
  }
  return { error: 'Pick a recognition service in Settings' };
}

module.exports = { SERVICES, identify, parseAudd, parseAcr, parseAudioTag, acrSignature, multipart };
