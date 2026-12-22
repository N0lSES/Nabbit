// Share links: a video on your PC at an unguessable https address (through Tailscale Funnel, see
// main.js), while Nabbit is open. Discord (and other apps) show it as a player: the link's page carries
// Open Graph tags pointing at the video file and a preview picture.
//
// Only what's listed here is served: /v/<token> (the page), /v/<token>/video.<ext> (the file, with
// range requests so players can seek) and /v/<token>/thumb.jpg. Nothing else on the PC can be reached,
// and the server only listens on 127.0.0.1 (Funnel is the only way in from outside).
'use strict';
const crypto = require('crypto');

/** 22 characters of base64url (128 bits): not guessable. */
const newToken = () => crypto.randomBytes(16).toString('base64url');

const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', gif: 'image/gif' };
/** Discord plays these inline (MP4, WebM, MOV). Others still open in a browser. */
const EMBEDS = new Set(['mp4', 'm4v', 'mov', 'webm']);
// File names whichever slash the path uses (Windows paths in tests on other systems too).
const baseName = (p) => String(p).split(/[\\/]/).pop();
const extOf = (p) => { const b = baseName(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : ''; };
const stem = (p) => { const b = baseName(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(0, i) : b; };
const typeOf = (p) => TYPES[extOf(p)] || 'application/octet-stream';
const embeds = (p) => EMBEDS.has(extOf(p));

// ---------- Will it play in Discord? ----------
// Discord's player (a browser) plays MP4 / MOV with H.264 video and AAC or MP3 sound, and WebM with
// VP8 / VP9 / AV1 and Opus or Vorbis. Anything else gets an MP4 copy for the link:
//   'ok'     share the file as it is
//   'remux'  same streams into an MP4 (seconds; nothing re-encoded)
//   'audio'  the H.264 video copied, the sound turned into AAC
//   'encode' the video re-encoded to H.264 (and the sound to AAC)
//   'skip'   not a video (audio files are shared as they are)
// info: probeMedia's { tracks: [{ type, codec, cover }] } (codec as "H.264", "H.265", "VP9", "AAC", …).
function discordFix(file, info, { moovLate = false } = {}) {
  const ext = extOf(file);
  const tracks = (info && info.tracks) || [];
  const v = tracks.find((t) => t.type === 'video' && !t.cover);
  if (!v) return 'skip';
  const a = tracks.filter((t) => t.type === 'audio');
  const vc = String(v.codec || '').toUpperCase(), acs = a.map((t) => String(t.codec || '').toUpperCase());
  const h264 = vc === 'H.264', mp4Audio = acs.every((c) => c === 'AAC' || c === 'MP3');
  // The index (moov) after the data: Discord can't measure it without reading the whole file, which a
  // big one won't manage in its 10 seconds; a copy with the index first plays.
  if (['mp4', 'm4v', 'mov'].includes(ext) && h264 && mp4Audio) return moovLate ? 'remux' : 'ok';
  if (ext === 'webm' && ['VP8', 'VP9', 'AV1'].includes(vc) && acs.every((c) => c === 'OPUS' || c === 'VORBIS')) return 'ok';
  if (h264) return mp4Audio ? 'remux' : 'audio';
  return 'encode';
}
/** Whether an MP4 / MOV keeps its index (moov) after its data (mdat): walks the top-level boxes.
 *  read(offset, length) → Buffer (shorter at the end of the file). */
function moovAfterData(read, size) {
  let at = 0;
  for (let n = 0; n < 64 && at + 8 <= size; n++) {
    const h = read(at, 16);
    if (h.length < 8) return false;
    let len = h.readUInt32BE(0);
    const type = h.toString('latin1', 4, 8);
    if (len === 1 && h.length >= 16) len = Number(h.readBigUInt64BE(8));
    else if (len === 0) len = size - at;
    if (type === 'moov') return false;
    if (type === 'mdat') return true;
    if (len < 8) return false;
    at += len;
  }
  return false;
}
// ---------- A lighter copy for Discord's player ----------
// Discord downloads the whole video (no ranges) and gives up after 10 seconds, page included; a file
// your upload can't send in about 5 s gets a copy sized to fit, for Discord only (browsers get the
// original).
// Discord fetches a link's video twice (share-log.txt shows both):
//   · Discordbot: the whole file, giving up after 10 s (page and picture included); if it doesn't get it
//     all, there's no player. → the lighter copy (embed), sized to come through in about 4 s.
//   · its media proxy (an old Firefox on macOS, as it says it is): the copy the player in Discord
//     actually plays, cached on Discord's side, with no 10 s rush, but it fails near 100 MB and then
//     remembers the failure for that address. → the original when it's under 80 MB, else the player
//     copy (made to fit 75 MB).
const isDiscordBot = (ua) => /Discordbot/i.test(String(ua || ''));
const isDiscordProxy = (ua) => /Macintosh; Intel Mac OS X 10\.10; rv:38\.0\) Gecko\/20100101 Firefox\/38\.0/.test(String(ua || ''));
const PROXY_LIMIT = 80e6;
const PLAYER_TARGET = 75e6;
/** How big Discordbot's copy may be: 4 s at your upload speed as Discord saw it (bytes / s; the slow end
 *  of recent ones, see slowSpeed), 2.5–40 MB. */
function embedTarget(bps) {
  const b = Number(bps) > 0 ? Number(bps) : 1e6; // not measured yet: a careful 1 MB/s (4 MB)
  return Math.round(Math.max(2.5e6, Math.min(40e6, b * 4)));
}
/** The speed to plan with from recent ones (newest last): the second slowest of the last 8 (one bad
 *  moment doesn't shrink every copy; a usual slow one does). */
function slowSpeed(samples) {
  const xs = (Array.isArray(samples) ? samples : []).map(Number).filter((x) => x > 0).slice(-8).sort((a, b) => a - b);
  return xs.length ? xs[Math.min(1, xs.length - 1)] : 0;
}
/** Which file a request for a link's video gets: Discordbot the lighter copy, Discord's media proxy the
 *  original if it can cache it (else the player copy, else the lighter one), anyone else the original.
 *  sizeOf(path) → bytes (0 if missing). */
function pickFile(s, ua, sizeOf) {
  const has = (p) => !!p && sizeOf(p) > 0;
  if (isDiscordBot(ua)) return has(s.embed) ? s.embed : has(s.player) ? s.player : s.path;
  if (isDiscordProxy(ua)) {
    if (has(s.player)) return s.player;
    if (sizeOf(s.path) <= PROXY_LIMIT) return s.path;
    return has(s.embed) ? s.embed : s.path;
  }
  return s.path;
}
/** Bitrates, channels and height for a copy of target bytes: { vKbps, aKbps, mono, height } (height never
 *  above the source), or null when even the lowest quality won't fit (a very long video). */
function embedPlan(duration, target, srcHeight = 1080) {
  const total = ((target * 8) / Math.max(1, duration) / 1000) * 0.92; // MP4 overhead
  const aKbps = total >= 700 ? 96 : total >= 300 ? 64 : total >= 120 ? 40 : 24;
  const vKbps = Math.round(total - aKbps);
  if (vKbps < 40) return null;
  const h = vKbps >= 3500 ? 1080 : vKbps >= 1600 ? 720 : vKbps >= 800 ? 540 : vKbps >= 400 ? 360 : vKbps >= 160 ? 240 : 144;
  return { vKbps, aKbps, mono: aKbps < 64, height: Math.min(h, srcHeight || h) };
}
/** The next try when a copy came out at size for target: the video bitrate scaled down to fit. */
function embedRetry(plan, size, target) {
  const vKbps = Math.floor(plan.vKbps * Math.min(0.95, (target / Math.max(1, size)) * 0.95));
  return vKbps < 40 ? null : { ...plan, vKbps };
}
/** ffmpeg arguments (after the input) to make the Discord copy. */
function fixArgs(kind, plan) {
  // The lighter copy, in two passes (pass 1: the video only, to a log; pass 2: the file) so it lands
  // on its size.
  if (kind === 'embed' && plan) {
    const v = ['-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${plan.vKbps}k`, '-maxrate', `${Math.round(plan.vKbps * 1.25)}k`, '-bufsize', `${plan.vKbps * 2}k`,
      '-pix_fmt', 'yuv420p', '-vf', `scale=-2:'min(${plan.height},ih)'`, '-passlogfile', plan.log || 'nabbit-pass'];
    if (plan.pass === 1) return ['-map', '0:v:0', ...v, '-pass', '1', '-an', '-f', 'null'];
    return ['-map', '0:v:0', '-map', '0:a:0?', ...v, ...(plan.pass === 2 ? ['-pass', '2'] : []), '-c:a', 'aac', '-b:a', `${plan.aKbps}k`, '-ac', plan.mono ? '1' : '2', '-movflags', '+faststart', '-f', 'mp4'];
  }
  const fast = ['-movflags', '+faststart', '-f', 'mp4'];
  const maps = ['-map', '0:v:0', '-map', '0:a:0?'];
  if (kind === 'remux') return [...maps, '-c', 'copy', ...fast];
  if (kind === 'audio') return [...maps, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', ...fast];
  return [...maps, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '192k', ...fast];
}

// ---------- The list of links ----------
/** Tidy a saved list: drop broken entries and links that ran out. */
function normalize(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  return list.filter((s) => s && typeof s.token === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(s.token) && typeof s.path === 'string' && s.path
    && !(s.expires && s.expires <= now))
    .map((s) => ({ token: s.token, path: s.path, title: String(s.title || stem(s.path)), created: Number(s.created) || now,
      expires: Number(s.expires) || 0, views: Number(s.views) || 0, width: Number(s.width) || 0, height: Number(s.height) || 0, duration: Number(s.duration) || 0,
      source: typeof s.source === 'string' ? s.source : '', fixed: !!s.fixed, embed: typeof s.embed === 'string' ? s.embed : '', player: typeof s.player === 'string' ? s.player : '' }));
}
/** A new link for a file; hours 0 = no end. */
// source: the original when path is a Discord copy (fixed).
function create(list, file, { hours = 24, title = '', now = Date.now(), token = newToken(), width = 0, height = 0, duration = 0, source = '' } = {}) {
  const s = { token, path: file, title: title || stem(source || file), created: now, expires: hours > 0 ? now + hours * 3600e3 : 0, views: 0, width, height, duration, source, fixed: !!source };
  return { list: [s, ...normalize(list, now)], share: s };
}
const revoke = (list, token, now = Date.now()) => normalize(list, now).filter((s) => s.token !== token);
const find = (list, token, now = Date.now()) => normalize(list, now).find((s) => s.token === token) || null;
/** A link's address: 'clean' (straight to the video: Discord shows just the player) or 'page' (title, picture,
 *  and the original for browsers). */
const linkOf = (s, base, style = 'clean') => (style === 'page' ? `${base}/v/${s.token}` : `${base}/v/${s.token}.${extOf(s.path) || 'mp4'}`);

// ---------- The page ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** The link's page: Open Graph tags for the embed, and a plain player for browsers. base: https://host[/prefix] */
function page(s, base) {
  const u = `${base}/v/${s.token}`, ext = extOf(s.path) || 'mp4';
  const vid = `${u}/video.${ext}`, img = `${u}/thumb.jpg`;
  const t = esc(s.title);
  const dims = s.width && s.height ? `\n<meta property="og:video:width" content="${s.width}">\n<meta property="og:video:height" content="${s.height}">` : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${t}</title>
<meta property="og:title" content="${t}">
<meta property="og:site_name" content="Nabbit">
<meta property="og:url" content="${esc(u)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:type" content="video.other">
<meta property="og:video" content="${esc(vid)}">
<meta property="og:video:secure_url" content="${esc(vid)}">
<meta property="og:video:type" content="${typeOf(s.path)}">${dims}
<meta name="twitter:card" content="player">
<meta name="theme-color" content="#ff2a1f">
<style>html,body{margin:0;height:100%;background:#0e0e0e;color:#e9e9e6;font:14px system-ui,sans-serif}main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;box-sizing:border-box}video{max-width:100%;max-height:80vh;background:#000}a{color:#ff2a1f}</style>
</head><body><main>
<video src="${esc(vid)}" poster="${esc(img)}" controls playsinline preload="metadata"></video>
<div>${t} · <a href="${esc(vid)}" download>Download</a></div>
</main></body></html>`;
}

// ---------- Range requests ----------
/** "bytes=a-b" against a file of size: { start, end } (inclusive), null for the whole file, or 'bad'. */
function parseRange(h, size) {
  if (!h) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h).trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'bad';
  let start, end;
  if (m[1] === '') { const n = Number(m[2]); if (!n) return 'bad'; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2])); }
  if (start > end || start >= size) return 'bad';
  return { start, end };
}

// ---------- The server's requests ----------
/** A request handler. opts: getList(), base() (the public address, or ''), fs, thumb(share) → Promise<path|null>,
 *  onView(token). Paths may carry the Funnel's mount (prefix). */
function handler({ getList, base, fs, thumb, onView, prefix = '' }) {
  const head = (res, code, h = {}) => res.writeHead(code, { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', ...h });
  const fail = (res, code, text) => { head(res, code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
  return async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (prefix && (p === prefix || p.startsWith(`${prefix}/`))) p = p.slice(prefix.length) || '/';
      // /v/<token> (the page), /v/<token>/video.<ext>, /v/<token>/thumb.jpg, or /v/<token>.<ext>: the clean
      // link, straight to the video (Discord then shows just the player).
      let m = /^\/v\/([A-Za-z0-9_-]{16,64})(?:\/(video\.[a-z0-9]{1,5}|thumb\.jpg))?\/?$/.exec(p);
      let direct = false;
      if (!m) {
        const d = /^\/v\/([A-Za-z0-9_-]{16,64})\.([a-z0-9]{1,5})$/.exec(p);
        if (d) { m = [p, d[1], `video.${d[2]}`]; direct = true; }
      }
      if (!m) return fail(res, 404, 'Not found');
      const s = find(getList(), m[1]);
      if (!s) return fail(res, 404, 'This link has ended or was taken back.');
      let st;
      try { st = fs.statSync(s.path); } catch { st = null; }
      if (!st || !st.isFile()) return fail(res, 410, 'The file is no longer on the computer that shared it.');
      if (!m[2]) {
        const b = base();
        if (!b) return fail(res, 503, 'Sharing is off.');
        if (req.method === 'GET' && onView) onView(s.token);
        head(res, 200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; media-src 'self'; img-src 'self'; style-src 'unsafe-inline'" });
        return res.end(req.method === 'HEAD' ? undefined : page(s, b));
      }
      if (m[2] === 'thumb.jpg') {
        const t = thumb ? await thumb(s).catch(() => null) : null;
        if (!t) return fail(res, 404, 'No picture');
        const ts = fs.statSync(t);
        head(res, 200, { 'Content-Type': 'image/jpeg', 'Content-Length': ts.size, 'Cache-Control': 'public, max-age=3600' });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(t).pipe(res);
      }
      if (m[2] !== `video.${extOf(s.path) || 'mp4'}`) return fail(res, 404, 'Not found');
      // Discord's two fetchers get the copies made for them (pickFile); browsers the original.
      const sizeOf = (p) => { try { const x = fs.statSync(p); return x.isFile() ? x.size : 0; } catch { return 0; } };
      const file = pickFile(s, req.headers['user-agent'], sizeOf);
      if (file !== s.path) st = fs.statSync(file);
      const r = parseRange(req.headers.range, st.size);
      if (r === 'bad') { head(res, 416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      const common = { 'Content-Type': typeOf(file), 'Accept-Ranges': 'bytes', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(baseName(s.path))}` };
      if (r) head(res, 206, { ...common, 'Content-Range': `bytes ${r.start}-${r.end}/${st.size}`, 'Content-Length': r.end - r.start + 1 });
      else head(res, 200, { ...common, 'Content-Length': st.size });
      if (req.method === 'HEAD') return res.end();
      if (direct && req.method === 'GET' && onView && !r) onView(s.token);
      const rs = fs.createReadStream(file, r ? { start: r.start, end: r.end } : {});
      rs.on('error', () => res.destroy());
      res.on('close', () => rs.destroy());
      rs.pipe(res);
    } catch {
      try { fail(res, 400, 'Bad request'); } catch { /* already sent */ }
    }
  };
}

// ---------- Tailscale ----------
/** From `tailscale status --json`: { state, host } (host without the trailing dot). */
function tailscaleState(json) {
  let j;
  try { j = typeof json === 'string' ? JSON.parse(json) : json; } catch { return { state: 'error', host: '' }; }
  const host = String((j && j.Self && j.Self.DNSName) || '').replace(/\.$/, '');
  return { state: String((j && j.BackendState) || 'unknown'), host };
}
/** A login.tailscale.com address in the CLI's output (it prints one when Funnel or HTTPS needs turning on). */
const enableUrl = (text) => { const m = /https:\/\/login\.tailscale\.com\/[^\s"']+/.exec(String(text || '')); return m ? m[0] : ''; };

module.exports = { linkOf, discordFix, fixArgs, moovAfterData, isDiscordBot, isDiscordProxy, pickFile, slowSpeed, PROXY_LIMIT, PLAYER_TARGET, embedTarget, embedPlan, embedRetry, newToken, normalize, create, revoke, find, page, parseRange, handler, tailscaleState, enableUrl, embeds, typeOf, extOf, EMBEDS };
