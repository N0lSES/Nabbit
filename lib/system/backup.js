'use strict';
// Backup / restore (Settings → Backup): what you've made in Nabbit, in one file. A .nabbit-backup is
// gzipped JSON: { nabbit: 'backup', v, made, version, files: { 'rel/path': base64 }, local: { key: value } }.
// files are from Nabbit's data folder (only the ones listed in PARTS); local is the window's own
// saved data (queues, loved streams, quick picks, dislikes…). Saved passwords and keys are never in
// it: they're locked to this PC and this Windows account anyway.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// What's in a backup: files and folders of the data folder.
const PARTS = [
  { rel: 'settings.json', what: 'settings' },
  { rel: 'library.json', what: 'library' },          // your ratings, loves and play counts (and the index)
  { rel: 'playlists.json', what: 'playlists' },
  { rel: 'playlist-covers', what: 'playlists', dir: true },
  { rel: 'playlist-notes', what: 'playlists', dir: true },
  { rel: 'pl-sync.json', what: 'playlists' },
  { rel: 'history', what: 'history', dir: true },    // songs you listened to (Hopped)
  { rel: 'lastfm-queue.json', what: 'history' },
  { rel: 'xp.json', what: 'other' },
  { rel: 'song-picks.json', what: 'other' },
  { rel: 'spotify-matches.json', what: 'other' },
  { rel: 'watch-seen.json', what: 'other' },
  { rel: 'recent.json', what: 'other' },
  { rel: 'presets.json', what: 'other' },
  { rel: 'presets-seen.json', what: 'other' },
  { rel: 'themes', what: 'themes', dir: true },
  { rel: 'plugins', what: 'themes', dir: true },
];
// Settings that are saved passwords / keys (encrypted for this PC): left out, and kept as they are on restore.
const SECRET = /^(lastfmSecret|lastfmSk|slskPass|lyrTrKey|sidKey_\w+|sidSecret)$/;
const MAX_FILE = 64 * 1024 * 1024;

const norm = (rel) => rel.split(/[\\/]+/).join('/');
/** The part a file belongs to (PARTS' what), or null. */
function partOf(rel) {
  rel = norm(String(rel || ''));
  const p = PARTS.find((x) => (x.dir ? rel.startsWith(`${x.rel}/`) : rel === x.rel));
  return p ? p.what : null;
}
function allowed(rel) {
  rel = norm(String(rel || ''));
  if (!rel || rel.startsWith('/') || rel.split('/').some((x) => x === '..' || x === '.' || !x) || /[:*?"<>|]/.test(rel)) return false;
  return PARTS.some((p) => (p.dir ? rel.startsWith(`${p.rel}/`) : rel === p.rel));
}

function stripSecrets(settings) {
  const o = {};
  for (const [k, v] of Object.entries(settings || {})) if (!SECRET.test(k)) o[k] = v;
  return o;
}

function walk(dir, base, out, depth = 0) {
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of names) {
    const full = path.join(dir, d.name), rel = `${base}/${d.name}`;
    if (d.isDirectory()) { if (depth < 6) walk(full, rel, out, depth + 1); } else if (d.isFile()) out.push({ full, rel });
  }
}

/** Gathers dataDir's files and local into one gzipped buffer. → { buf, counts } */
function make(dataDir, local, meta = {}) {
  const files = {};
  const counts = { files: 0, bytes: 0 };
  for (const p of PARTS) {
    const list = [];
    if (p.dir) walk(path.join(dataDir, p.rel), p.rel, list);
    else list.push({ full: path.join(dataDir, p.rel), rel: p.rel });
    for (const f of list) {
      let b;
      try { const st = fs.statSync(f.full); if (!st.isFile() || st.size > MAX_FILE) continue; b = fs.readFileSync(f.full); } catch { continue; }
      if (f.rel === 'settings.json') { try { b = Buffer.from(JSON.stringify(stripSecrets(JSON.parse(b.toString('utf8'))), null, 2)); } catch { continue; } }
      files[f.rel] = b.toString('base64');
      counts.files++; counts.bytes += b.length;
    }
  }
  const loc = {};
  for (const [k, v] of Object.entries(local || {})) if (typeof v === 'string') loc[k] = v;
  const doc = { nabbit: 'backup', v: 1, made: meta.made || Date.now(), version: meta.version || '', pc: meta.pc || '', files, local: loc };
  return { buf: zlib.gzipSync(Buffer.from(JSON.stringify(doc)), { level: 6 }), counts };
}

/** Reads a backup (buffer). Throws if it isn't one. → the document */
function read(buf) {
  let doc;
  try { doc = JSON.parse(zlib.gunzipSync(buf, { maxOutputLength: 1024 * 1024 * 1024 }).toString('utf8')); } catch { throw new Error('This isn\'t a Nabbit backup (or it\'s damaged).'); }
  if (!doc || doc.nabbit !== 'backup' || typeof doc.files !== 'object' || !doc.files) throw new Error('This isn\'t a Nabbit backup.');
  if (Number(doc.v) > 1) throw new Error('This backup is from a newer Nabbit. Update Nabbit first.');
  return doc;
}

/** What a backup holds, for showing before restoring. */
function summary(doc) {
  const f = doc.files || {};
  const json = (rel) => { try { return JSON.parse(Buffer.from(f[rel], 'base64').toString('utf8')); } catch { return null; } };
  const pls = json('playlists.json');
  const lib = json('library.json');
  const users = lib && lib.user && typeof lib.user === 'object' ? Object.values(lib.user) : [];
  const histLines = Object.keys(f).filter((k) => k.startsWith('history/')).reduce((n, k) => n + (Buffer.from(f[k], 'base64').toString('utf8').match(/\n/g) || []).length, 0);
  const local = doc.local || {};
  let loved = 0;
  try { loved = Object.keys(JSON.parse(local['nabbit.lovedAt'] || '{}')).length; } catch { loved = 0; }
  return {
    made: Number(doc.made) || 0,
    version: String(doc.version || ''),
    pc: String(doc.pc || ''),
    files: Object.keys(f).length,
    settings: !!f['settings.json'],
    playlists: Array.isArray(pls) ? pls.length : (pls && Array.isArray(pls.list) ? pls.list.length : 0),
    rated: users.filter((u) => u && (u.rating || u.loved)).length,
    played: histLines,
    loved,
    themes: Object.keys(f).filter((k) => /^(themes|plugins)\//.test(k) && /(^|\/)(theme|plugin|manifest)\.json$/i.test(k)).length,
    localKeys: Object.keys(local).length,
    // which parts it has (for picking what to put back)
    has: [...new Set(Object.keys(f).map(partOf).filter(Boolean)), ...(Object.keys(local).length ? ['window'] : [])],
  };
}

/** Writes a backup's files into dataDir (settings merged with this PC's saved keys). → files written */
// parts: which of PARTS' what to put back (null: all).
function restore(doc, dataDir, parts = null) {
  let n = 0;
  for (const [rel0, b64] of Object.entries(doc.files || {})) {
    if (!allowed(rel0) || typeof b64 !== 'string') continue;
    if (parts && !parts.includes(partOf(rel0))) continue;
    const rel = norm(rel0);
    let buf = Buffer.from(b64, 'base64');
    const to = path.join(dataDir, ...rel.split('/'));
    if (rel === 'settings.json') {
      let mine = {}, theirs = {};
      try { mine = JSON.parse(fs.readFileSync(to, 'utf8')) || {}; } catch { mine = {}; }
      try { theirs = stripSecrets(JSON.parse(buf.toString('utf8'))); } catch { continue; }
      const keep = {};
      for (const [k, v] of Object.entries(mine)) if (SECRET.test(k)) keep[k] = v;
      buf = Buffer.from(JSON.stringify({ ...theirs, ...keep }, null, 2));
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const tmp = `${to}.restoring`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, to);
    n++;
  }
  return n;
}

const autoName = (d = new Date()) => `Nabbit backup ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.nabbit-backup`;
/** Keeps the newest `keep` automatic backups in dir (named "Nabbit backup … (auto).nabbit-backup"). */
function prune(dir, keep = 5) {
  let names = [];
  try { names = fs.readdirSync(dir).filter((x) => /^Nabbit backup .* \(auto\)\.nabbit-backup$/.test(x)).sort(); } catch { return; }
  for (const x of names.slice(0, Math.max(0, names.length - keep))) { try { fs.unlinkSync(path.join(dir, x)); } catch { /* in use */ } }
}

module.exports = { PARTS, SECRET, allowed, partOf, stripSecrets, make, read, summary, restore, autoName, prune };
