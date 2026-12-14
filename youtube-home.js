// YouTube in the Video section (src/video-player.js's home page and player):
//  - what Nabbit knows about each YouTube video it downloaded (yt-videos.json: its id, channel, upload
//    date, description), written as the download finishes (main.js's download tool);
//  - channels and playlists you follow: their public feed (youtube.com/feeds/videos.xml) checked a few
//    times a day, new uploads downloaded like any other video (your quality, the pauses in Settings →
//    Video Downloader), into Videos\Nabbit\Videos\Channels\<name>; each can keep only its newest N or
//    let watched ones go after a while;
//  - Watch later: links sent from the browser extension (or the home page) downloaded into
//    …\Watch later; watched ones can tidy themselves away;
//  - freeing space: watched YouTube downloads moved to the Recycle Bin after N days (off unless you
//    turn it on);
//  - SponsorBlock's marked parts of a downloaded video, for the player's seek bar and skip button;
//  - the video downloads running now (for the home page's "Downloading now").
//  - recommendations: from your YouTube account (your home feed, read with the YouTube sign-in Nabbit
//    already has for YouTube Music) a few times a day, and without it the newest from channels you
//    watch and a few "because you watched" picks (YouTube search); nothing downloads until you pick it;
//  - bringing in your YouTube subscriptions (to follow) and your YouTube Watch Later list.
// Files are only ever moved to the Recycle Bin (never deleted outright), and only ones Nabbit
// downloaded itself from YouTube.
// main.js calls it once with what it needs (ctx); it gives back what main.js uses.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- Pure helpers (tested in test/youtube-home.test.js) ----------
const isYt = (url) => /^https?:\/\/(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\//i.test(String(url || ''));
const videoIdOf = (url) => { const m = /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})(?![\w-])/.exec(String(url || '')); return m ? m[1] : null; };
// What a link to follow is: a channel (by its UC… id), a playlist (PL…), or something to look up first.
function followKind(url) {
  const u = String(url || '').trim();
  if (!isYt(u)) return null;
  let m = /[?&]list=((?:PL|UU|OL|FL|LL)[\w-]{10,})/.exec(u);
  if (m && (/\/playlist\?/.test(u) || !videoIdOf(u))) return { kind: 'playlist', id: m[1] };
  m = /\/channel\/(UC[\w-]{22})(?![\w-])/.exec(u);
  if (m) return { kind: 'channel', id: m[1] };
  return { kind: 'lookup' };
}
const unxml = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
// A channel's or playlist's feed → { title, author, entries: [{ id, title, published (ms), short }] }, newest first.
function parseFeed(xml) {
  const s = String(xml || '');
  const head = s.split('<entry>')[0];
  const tag = (t, x) => { const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(x); return m ? unxml(m[1]).trim() : ''; };
  const entries = [];
  for (const m of s.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const id = tag('yt:videoId', e);
    if (!/^[\w-]{11}$/.test(id)) continue;
    const link = (/<link[^>]*href="([^"]+)"/.exec(e) || [])[1] || '';
    entries.push({ id, title: tag('title', e), published: Date.parse(tag('published', e)) || 0, short: /\/shorts\//.test(link) });
  }
  entries.sort((a, b) => b.published - a.published);
  return { title: tag('title', head), author: tag('name', (/<author>([\s\S]*?)<\/author>/.exec(head) || [])[1] || ''), entries };
}
// Which videos of a follow to let go: past the newest `keep` (0: all kept), or watched `days` ago or more
// (0: never). files: [{ file, uploaded (YYYYMMDD or ''), at (ms) }]; watched: file → { done, at }.
function toLetGo(files, { keep = 0, days = 0 } = {}, watched = {}, now = Date.now()) {
  const order = files.slice().sort((a, b) => String(b.uploaded || '').localeCompare(String(a.uploaded || '')) || (b.at || 0) - (a.at || 0));
  const out = new Set();
  if (keep > 0) for (const f of order.slice(keep)) out.add(f.file);
  if (days > 0) for (const f of order) { const w = watched[f.file]; if (w && w.done && now - (w.at || 0) >= days * 864e5) out.add(f.file); }
  return [...out];
}
const safeName = (s, d = 'Channel') => String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80) || d;
// yt-dlp's --print-to-file template: one JSON line per finished video (a video's own details).
const META_PRINT = 'after_move:%(.{id,title,channel,channel_id,uploader,upload_date,description,duration,webpage_url,filepath})j';
// SponsorBlock's categories shown in the player (and the one that's a moment, not a stretch).
const SB_CATS = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'filler', 'music_offtopic', 'poi_highlight'];

function setup(ctx) {
  const { app, ipcMain, net, shell, startJob, ytDlpJson, downloadDir, videoArgs, jobsNow, sbSettings } = ctx;
  const signedIn = ctx.signedIn || (() => false);
  const cookieFile = ctx.cookieFile || (async () => null);
  const W = ctx.win;
  const ud = (n) => path.join(app.getPath('userData'), n);
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeSoon = (() => { const t = new Map(); return (f, get) => { clearTimeout(t.get(f)); t.set(f, setTimeout(() => { try { fs.writeFileSync(f, JSON.stringify(get())); } catch { /* next time */ } }, 800)); }; })();
  const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  const tell = () => { const w = W(); if (w && !w.isDestroyed()) w.webContents.send('yt-home-changed'); };

  // ---------- What's known about each downloaded YouTube video ----------
  let idx = null;
  const idxFile = () => ud('yt-videos.json');
  const index = () => { if (!idx) { idx = readJson(idxFile(), {}); if (!idx || typeof idx !== 'object' || !idx.files) idx = { files: {} }; } return idx; };
  const saveIndex = () => writeSoon(idxFile(), index);
  // After a download: the details yt-dlp printed (metaFile) put with the file(s) it ended up as.
  // extra: { sub, later } (which follow it came from, or Watch later).
  function record(metaFile, outputs, extra = {}) {
    let lines = [];
    try { lines = fs.readFileSync(metaFile, 'utf8').split(/\r?\n/).filter(Boolean); } catch { return; } finally { fs.rm(metaFile, { force: true }, () => {}); }
    const metas = lines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((m) => m && /^[\w-]{11}$/.test(String(m.id || '')));
    if (!metas.length) return;
    const files = (outputs || []).filter((f) => typeof f === 'string' && isFile(f));
    const sb = sbSettings();
    for (const [i, m] of metas.entries()) {
      // (the file it became: by its name, else in the same order)
      const base = m.filepath ? path.parse(m.filepath).name.replace(/\.nabbit-part-[\w-]+$/, '') : '';
      const f = files.find((x) => base && path.parse(x).name === base) || files[i] || (m.filepath && isFile(m.filepath) ? m.filepath : null);
      if (!f) continue;
      index().files[f] = {
        id: m.id, title: String(m.title || ''), channel: String(m.channel || m.uploader || ''), channelId: String(m.channel_id || ''),
        uploaded: /^\d{8}$/.test(String(m.upload_date || '')) ? String(m.upload_date) : '', duration: Number(m.duration) || 0,
        url: String(m.webpage_url || `https://www.youtube.com/watch?v=${m.id}`), desc: String(m.description || '').slice(0, 8000),
        sbRemoved: !!(sb && sb.sb && sb.sbMode === 'remove'), at: Date.now(),
        ...(extra.sub ? { sub: extra.sub } : {}), ...(extra.later ? { later: true } : {}),
      };
    }
    saveIndex();
    tell();
  }
  // (files gone from the disk: let go of their details, now and then)
  function pruneIndex() {
    let n = 0;
    for (const f of Object.keys(index().files)) if (!isFile(f)) { delete index().files[f]; n++; }
    if (n) saveIndex();
  }

  // ---------- Follows ----------
  let subs = null;
  const subsFile = () => ud('yt-follows.json');
  const subsData = () => {
    if (!subs) subs = readJson(subsFile(), {});
    if (!subs || typeof subs !== 'object') subs = {};
    if (!Array.isArray(subs.list)) subs.list = [];
    if (!subs.prefs || typeof subs.prefs !== 'object') subs.prefs = {};
    subs.prefs = { laterDays: 0, cleanDays: 0, recs: 'account', hidden: [], ...subs.prefs };
    if (!Array.isArray(subs.prefs.hidden)) subs.prefs.hidden = [];
    return subs;
  };
  const saveSubs = () => writeSoon(subsFile(), subsData);
  const pub = (s) => ({ id: s.id, url: s.url, kind: s.kind, feedId: s.feedId, name: s.name, keep: s.keep, days: s.days, quality: s.quality, shorts: s.shorts, last: s.last, error: s.error || '', added: s.added, folder: subFolder(s) });
  const subFolder = (s) => path.join(downloadDir(), 'Channels', safeName(s.name));
  const laterDir = () => path.join(downloadDir(), 'Watch later');
  const feedUrl = (s) => `https://www.youtube.com/feeds/videos.xml?${s.kind === 'playlist' ? 'playlist_id' : 'channel_id'}=${encodeURIComponent(s.feedId)}`;
  async function feedOf(s) {
    const r = await net.fetch(feedUrl(s), { signal: AbortSignal.timeout(20000) });
    if (r.status === 404) throw new Error('YouTube says that channel or playlist isn\'t there any more.');
    if (!r.ok) throw new Error(`YouTube didn't answer (HTTP ${r.status}).`);
    return parseFeed(await r.text());
  }
  // One video of a follow downloaded (one at a time, like every download).
  const pending = new Set(); // video ids downloading now
  function fetchVideo(s, e) {
    if (pending.has(e.id)) return;
    pending.add(e.id);
    const outDir = subFolder(s);
    try { fs.mkdirSync(outDir, { recursive: true }); } catch { /* the download says so */ }
    startJob('download', { url: `https://www.youtube.com/watch?v=${e.id}`, outDir, ...videoArgs({ quality: s.quality || 'best', container: null }), batch: true, ytExtra: { sub: s.id } },
      `Following · ${s.name} · ${e.title || e.id}`, {
        onDone: (ok) => {
          pending.delete(e.id);
          const x = subsData().list.find((y) => y.id === s.id);
          if (!x) return;
          // (didn't download: tried again at the next check, up to 4 times; a premiere isn't out yet)
          if (!ok) { x.tries = x.tries || {}; x.tries[e.id] = (x.tries[e.id] || 0) + 1; if (x.tries[e.id] < 4) x.seen = x.seen.filter((v) => v !== e.id); }
          saveSubs();
          letGo().catch(() => {});
        },
      });
  }
  async function checkOne(s) {
    try {
      const feed = await feedOf(s);
      s.error = '';
      s.last = Date.now();
      if (!s.name && (feed.author || feed.title)) s.name = feed.author || feed.title;
      const seen = new Set(s.seen);
      let started = 0;
      for (const e of feed.entries.slice().reverse()) {
        if (seen.has(e.id)) continue;
        s.seen.push(e.id);
        if (e.short && !s.shorts) continue;
        // (only uploads from since you followed it: older ones in the feed were offered when you did)
        if (e.published && s.added && e.published < s.added - 864e5) continue;
        fetchVideo(s, e);
        started++;
      }
      if (s.seen.length > 600) s.seen = s.seen.slice(-600);
      saveSubs();
      return started;
    } catch (err) {
      s.error = String(err.message || err).slice(0, 200);
      s.last = Date.now();
      saveSubs();
      return 0;
    }
  }
  let checking = null;
  function checkAll() {
    if (checking) return checking;
    checking = (async () => {
      let started = 0;
      for (const s of subsData().list) started += await checkOne(s);
      tell();
      return started;
    })().finally(() => { checking = null; });
    return checking;
  }
  // Following: a channel (any link to it, or one of its videos) or a playlist. grab: its newest N now.
  async function follow(url, { grab = 3, quality = 'best' } = {}) {
    const k = followKind(url);
    if (!k) throw new Error('That isn\'t a YouTube link.');
    let kind = k.kind, feedId = k.id, name = '';
    if (kind === 'lookup') {
      const j = await ytDlpJson(String(url).trim(), ['--flat-playlist', '--playlist-items', '1'], 60000, { shared: false });
      const cid = String(j.channel_id || (j.entries && j.entries[0] && j.entries[0].channel_id) || '');
      if (!/^UC[\w-]{22}$/.test(cid)) throw new Error('Couldn\'t find which channel that is.');
      kind = 'channel'; feedId = cid; name = String(j.channel || j.uploader || '').replace(/ - Videos$/, '');
    }
    const d = subsData();
    const was = d.list.find((s) => s.feedId === feedId);
    if (was) return pub(was);
    const s = { id: crypto.randomBytes(6).toString('hex'), url: String(url).trim(), kind, feedId, name, added: Date.now(), last: 0, seen: [], keep: 0, days: 0, quality: ['best', '2160', '1440', '1080', '720', '480', '360'].includes(String(quality)) ? String(quality) : 'best', shorts: false };
    const feed = await feedOf(s);
    if (!s.name) s.name = kind === 'playlist' ? feed.title : feed.author || feed.title || 'Channel';
    // The feed's videos are seen now; the newest `grab` of them downloaded.
    const wanted = feed.entries.filter((e) => !e.short).slice(0, Math.max(0, Math.min(15, Number(grab) || 0)));
    s.seen = feed.entries.map((e) => e.id);
    s.last = Date.now();
    d.list.push(s);
    saveSubs();
    for (const e of wanted.reverse()) fetchVideo(s, e);
    tell();
    return pub(s);
  }

  // ---------- Letting watched / old ones go (to the Recycle Bin) ----------
  const watchedNow = () => readJson(ud('video-resume.json'), {}) || {};
  async function trash(file) {
    try { await shell.trashItem(file); } catch { return false; }
    // (its subtitles beside it too: "name.vtt", "name.en.vtt"…)
    let near = [];
    try { near = fs.readdirSync(path.dirname(file)); } catch { /* none */ }
    const stem = path.parse(file).name;
    for (const n of near.filter((x) => (x.startsWith(`${stem}.`)) && /\.(vtt|srt|ass)$/i.test(x))) { try { await shell.trashItem(path.join(path.dirname(file), n)); } catch { /* left */ } }
    delete index().files[file];
    return true;
  }
  let letting = null;
  function letGo() {
    if (letting) return letting;
    letting = (async () => {
      pruneIndex();
      const files = index().files, w = watchedNow(), d = subsData(), gone = new Set();
      const entries = Object.entries(files).filter(([f]) => isFile(f)).map(([file, m]) => ({ file, ...m }));
      for (const s of d.list) {
        if (!(s.keep > 0 || s.days > 0)) continue;
        for (const f of toLetGo(entries.filter((e) => e.sub === s.id), { keep: s.keep, days: s.days }, w)) gone.add(f);
      }
      if (d.prefs.laterDays > 0) for (const f of toLetGo(entries.filter((e) => e.later), { days: d.prefs.laterDays }, w)) gone.add(f);
      if (d.prefs.cleanDays > 0) for (const f of toLetGo(entries, { days: d.prefs.cleanDays }, w)) gone.add(f);
      let n = 0;
      for (const f of gone) if (await trash(f)) n++;
      if (n) { saveIndex(); tell(); }
      return n;
    })().finally(() => { letting = null; });
    return letting;
  }

  // ---------- Watch later ----------
  function later(url, title, fromBrowser = false) {
    if (!isYt(url) && !/^https?:\/\/\S+$/i.test(String(url || ''))) throw new Error('Only web links can be saved for later.');
    try { fs.mkdirSync(laterDir(), { recursive: true }); } catch { /* the download says so */ }
    return startJob('download', { url: String(url).trim(), outDir: laterDir(), ...videoArgs({ quality: 'best', container: null }), ytExtra: { later: true } },
      `Watch later · ${String(title || url).slice(0, 150)}`, { fromBrowser });
  }

  // ---------- SponsorBlock: a downloaded video's marked parts ----------
  const sbFile = () => ud('yt-sponsor-cache.json');
  let sbCache = null;
  const sbData = () => { if (!sbCache) sbCache = readJson(sbFile(), {}) || {}; return sbCache; };
  async function sponsorOf(id) {
    const c = sbData()[id];
    if (c && Date.now() - c.at < (c.segs.length ? 3 : 1) * 864e5) return c.segs;
    const pre = crypto.createHash('sha256').update(id).digest('hex').slice(0, 4);
    let segs = [];
    try {
      const r = await net.fetch(`https://sponsor.ajay.app/api/skipSegments/${pre}?categories=${encodeURIComponent(JSON.stringify(SB_CATS))}&actionTypes=${encodeURIComponent('["skip","poi"]')}`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const all = await r.json();
        const mine = (Array.isArray(all) ? all : []).find((v) => v && v.videoID === id);
        segs = ((mine && mine.segments) || []).filter((g) => g && SB_CATS.includes(g.category) && Array.isArray(g.segment))
          .map((g) => ({ a: Number(g.segment[0]), b: Number(g.segment[1]), cat: g.category, len: Number(g.videoDuration) || 0 }))
          .filter((g) => Number.isFinite(g.a) && Number.isFinite(g.b) && (g.cat === 'poi_highlight' || g.b - g.a >= 1))
          .sort((x, y) => x.a - y.a);
      } else if (r.status !== 404) return [];
    } catch { return []; }
    sbData()[id] = { at: Date.now(), segs };
    const keys = Object.keys(sbData());
    for (const k of keys.slice(0, Math.max(0, keys.length - 1500))) delete sbData()[k];
    writeSoon(sbFile(), sbData);
    return segs;
  }

  // ---------- Recommendations ----------
  // A video in a list (yt-dlp's flat entries, a feed's entry) → what a card shows.
  const card = (e, extra = {}) => {
    const id = String(e.id || '');
    const cid = String(e.channel_id || '') || ((/\/channel\/(UC[\w-]{22})/.exec(String(e.channel_url || e.uploader_url || '')) || [])[1] || '');
    return { id, title: String(e.title || ''), channel: String(e.channel || e.uploader || ''), channelId: cid, duration: Number(e.duration) || 0, views: Number(e.view_count) || 0, published: Number(e.published) || 0, short: /\/shorts\//.test(String(e.url || '')) || !!e.short, ...extra };
  };
  const okId = (x) => /^[\w-]{11}$/.test(x.id);
  const recFile = () => ud('yt-recs.json');
  let recs = null;
  const recData = () => { if (!recs) recs = readJson(recFile(), {}) || {}; recs.account = recs.account || { at: 0, items: [], later: [], error: '' }; recs.pub = recs.pub || { at: 0, groups: [] }; return recs; };
  const saveRecs = () => writeSoon(recFile(), recData);
  // A feed of your account (":ytrec" your home, ":ytwatchlater", ":ytsubs"), read as you: yt-dlp with
  // your YouTube cookies in a file of their own (deleted straight after).
  async function asYou(feed, items) {
    const f = await cookieFile();
    if (!f) throw new Error('Sign in to YouTube Music in Nabbit first (Settings → Accounts).');
    try {
      const j = await ytDlpJson(feed, ['--flat-playlist', '-I', `1:${items}`, '--cookies', f], 120000, { shared: false, bg: true });
      return (j.entries || []).filter(Boolean).map((e) => card(e)).filter(okId);
    } finally { fs.rm(f, { force: true }, () => {}); }
  }
  const STALE = 6 * 3600e3;
  async function refreshAccount() {
    const a = recData().account;
    try {
      a.items = (await asYou(':ytrec', 48)).filter((x) => !x.short);
      a.error = '';
    } catch (e) { a.error = String(e.message || e).slice(0, 200); }
    try { a.later = await asYou(':ytwatchlater', 200); } catch { /* the recommendations matter more */ }
    a.at = Date.now();
    saveRecs();
  }
  // Without signing in: the newest from channels you've downloaded from (and don't follow), and a few
  // like the YouTube videos you finished lately.
  async function refreshPublic() {
    const files = Object.entries(index().files).map(([file, m]) => ({ file, ...m }));
    const w = watchedNow();
    const followed = new Set(subsData().list.map((s) => s.feedId));
    const lastOf = (f) => Math.max((w[f.file] && w[f.file].at) || 0, f.at || 0);
    const chans = new Map();
    for (const f of files) {
      if (!/^UC[\w-]{22}$/.test(f.channelId || '') || followed.has(f.channelId)) continue;
      const c = chans.get(f.channelId) || { id: f.channelId, name: f.channel, last: 0 };
      c.last = Math.max(c.last, lastOf(f));
      chans.set(f.channelId, c);
    }
    const groups = [];
    const more = [];
    for (const c of [...chans.values()].sort((a, b) => b.last - a.last).slice(0, 6)) {
      try {
        const feed = await feedOf({ kind: 'channel', feedId: c.id });
        for (const e of feed.entries.filter((x) => !x.short && Date.now() - x.published < 60 * 864e5).slice(0, 3)) more.push(card({ ...e, channel: c.name || feed.author, channel_id: c.id }));
      } catch { /* that channel's feed another time */ }
    }
    if (more.length) groups.push({ key: 'more', title: 'More from channels you watch', items: more.sort((a, b) => b.published - a.published) });
    const done = files.filter((f) => w[f.file] && w[f.file].done && f.title).sort((a, b) => lastOf(b) - lastOf(a)).slice(0, 2);
    for (const f of done) {
      try {
        const j = await ytDlpJson(`ytsearch10:${f.title.slice(0, 90)}`, ['--flat-playlist'], 60000, { shared: false, bg: true });
        const items = (j.entries || []).filter(Boolean).map((e) => card(e)).filter((x) => okId(x) && x.id !== f.id && !x.short).slice(0, 8);
        if (items.length) groups.push({ key: `because:${f.id}`, title: `Because you watched “${f.title.slice(0, 60)}”`, items });
      } catch { /* another time */ }
    }
    recData().pub = { at: Date.now(), groups };
    saveRecs();
  }
  let recRun = null;
  function recsNow(force) {
    const p = subsData().prefs, r = recData();
    const useAccount = p.recs === 'account' && signedIn();
    const jobs = [];
    if (p.recs !== 'off') {
      if (useAccount && (force || Date.now() - r.account.at > STALE)) jobs.push(refreshAccount);
      if (force || Date.now() - r.pub.at > STALE) jobs.push(refreshPublic);
    }
    if (jobs.length && !recRun) recRun = (async () => { for (const j of jobs) await j(); })().finally(() => { recRun = null; tell(); });
    // (what's here now; a refresh tells the window when it's done)
    const have = new Set(Object.values(index().files).map((m) => m.id));
    const hidden = new Set(p.hidden);
    const seen = new Set();
    const keep = (xs) => xs.filter((x) => okId(x) && !have.has(x.id) && !hidden.has(x.id) && !seen.has(x.id) && seen.add(x.id));
    const groups = [];
    if (p.recs !== 'off') {
      if (useAccount) {
        groups.push({ key: 'rec', title: 'Recommended for you', items: keep(r.account.items) });
        const later = r.account.later.filter((x) => okId(x) && !have.has(x.id));
        if (later.length) groups.push({ key: 'ytlater', title: 'Your YouTube Watch Later', items: later });
      }
      for (const g of r.pub.groups) { const items = keep(g.items); if (items.length) groups.push({ ...g, items }); }
    }
    return { mode: p.recs, signedIn: signedIn(), groups, at: Math.max(r.account.at, r.pub.at), error: useAccount ? r.account.error : '', busy: !!recRun };
  }
  // A video from a card: downloaded (into Videos, or Watch later). → its job's number
  function getVideo(id, { later: toLater = false, title = '' } = {}) {
    if (!/^[\w-]{11}$/.test(String(id))) throw new Error('That isn\'t a YouTube video.');
    const url = `https://www.youtube.com/watch?v=${id}`;
    if (toLater) return later(url, title);
    return startJob('download', { url, outDir: downloadDir(), ...videoArgs({ quality: 'best', container: null }) }, `Video · ${String(title || id).slice(0, 150)}`);
  }
  // Your YouTube subscriptions: the channels in your subscriptions feed (its newest 400 videos: a
  // channel that hasn't uploaded in a long while may not be in it), most active first.
  async function subscriptions() {
    const vids = await asYou(':ytsubs', 400);
    const followed = new Set(subsData().list.map((s) => s.feedId));
    const by = new Map();
    for (const v of vids) {
      if (!/^UC[\w-]{22}$/.test(v.channelId)) continue;
      const c = by.get(v.channelId) || { channelId: v.channelId, name: v.channel, count: 0, followed: followed.has(v.channelId) };
      c.count++;
      by.set(v.channelId, c);
    }
    return [...by.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  // ---------- Talking to the window ----------
  const metaOf = (f) => { const m = index().files[f]; return m ? { id: m.id, title: m.title, channel: m.channel, channelId: m.channelId, uploaded: m.uploaded, sub: m.sub || null, later: !!m.later } : null; };
  ipcMain.handle('yt-home', () => {
    const d = subsData(), meta = {};
    for (const f of Object.keys(index().files)) meta[f] = metaOf(f);
    return { follows: d.list.map(pub), prefs: d.prefs, meta, laterDir: laterDir(), checking: !!checking };
  });
  // (a video's details for the player: from what was saved, else nothing)
  ipcMain.handle('yt-info', (_e, file) => { const m = typeof file === 'string' && index().files[file]; return m ? { ...m } : null; });
  ipcMain.handle('yt-follow', (_e, url, o) => follow(url, o || {}));
  ipcMain.handle('yt-unfollow', (_e, id) => { const d = subsData(); d.list = d.list.filter((s) => s.id !== id); saveSubs(); tell(); return true; });
  ipcMain.handle('yt-follow-set', (_e, id, p) => {
    const s = subsData().list.find((x) => x.id === id);
    if (!s || !p || typeof p !== 'object') return null;
    if ('keep' in p) s.keep = Math.max(0, Math.min(500, Math.round(Number(p.keep) || 0)));
    if ('days' in p) s.days = Math.max(0, Math.min(365, Math.round(Number(p.days) || 0)));
    if ('quality' in p && ['best', '2160', '1440', '1080', '720', '480', '360'].includes(String(p.quality))) s.quality = String(p.quality);
    if ('shorts' in p) s.shorts = !!p.shorts;
    saveSubs();
    if ('keep' in p || 'days' in p) letGo().catch(() => {});
    tell();
    return pub(s);
  });
  ipcMain.handle('yt-prefs', (_e, p) => {
    const d = subsData();
    if (p && typeof p === 'object') {
      if ('laterDays' in p) d.prefs.laterDays = Math.max(0, Math.min(365, Math.round(Number(p.laterDays) || 0)));
      if ('cleanDays' in p) d.prefs.cleanDays = Math.max(0, Math.min(365, Math.round(Number(p.cleanDays) || 0)));
      saveSubs();
      letGo().catch(() => {});
    }
    return d.prefs;
  });
  ipcMain.handle('yt-check', () => checkAll());
  ipcMain.handle('yt-later', (_e, url, title) => ({ id: later(url, title) }));
  ipcMain.handle('yt-sponsor', async (_e, file) => {
    const m = typeof file === 'string' && index().files[file];
    if (!m || m.sbRemoved || !/^[\w-]{11}$/.test(m.id)) return { segs: [] };
    return { segs: await sponsorOf(m.id), duration: m.duration };
  });
  ipcMain.handle('yt-downloads', () => jobsNow());
  ipcMain.handle('yt-recs', (_e, force) => recsNow(force === true));
  ipcMain.handle('yt-recs-mode', (_e, mode) => { if (['account', 'public', 'off'].includes(mode)) { subsData().prefs.recs = mode; saveSubs(); } return recsNow(false); });
  ipcMain.handle('yt-recs-hide', (_e, id) => { const p = subsData().prefs; if (/^[\w-]{11}$/.test(String(id)) && !p.hidden.includes(id)) { p.hidden.push(id); if (p.hidden.length > 800) p.hidden = p.hidden.slice(-800); saveSubs(); } return true; });
  ipcMain.handle('yt-get', (_e, id, o) => getVideo(id, o || {}));
  ipcMain.handle('yt-subs', () => subscriptions());
  // Several channels followed at once (only new uploads from now on).
  ipcMain.handle('yt-follow-many', async (_e, list) => {
    let n = 0;
    const errors = [];
    for (const c of (Array.isArray(list) ? list : []).slice(0, 300)) {
      if (!c || !/^UC[\w-]{22}$/.test(String(c.channelId))) continue;
      try { await follow(`https://www.youtube.com/channel/${c.channelId}`, { grab: 0 }); n++; } catch (e) { errors.push(`${c.name || c.channelId}: ${e.message}`); }
    }
    tell();
    return { followed: n, errors };
  });

  // A few times a day (and a little after Nabbit starts): the follows checked, old ones let go.
  setTimeout(() => { if (subsData().list.length) checkAll().catch(() => {}); letGo().catch(() => {}); }, 90e3);
  setInterval(() => { if (subsData().list.length) checkAll().catch(() => {}); letGo().catch(() => {}); }, 3 * 3600e3);

  return { record, later, isYt, META_PRINT };
}

module.exports = { setup, isYt, videoIdOf, followKind, parseFeed, toLetGo, safeName, META_PRINT, SB_CATS };
