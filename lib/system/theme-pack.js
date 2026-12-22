// Sharing themes: one file (.nabbittheme, a zip of the theme's folder) to send to a friend, and reading one
// back. Pure apart from Buffers: main.js does the files and dialogs. Reads plain (stored) and deflated zips,
// so a folder zipped with Windows' "Compressed (zipped) folder" imports too.
const zlib = require('zlib');
const { themeManifest, assetFile } = require('./extensions');

const LIMIT = { files: 200, each: 25 * 1024 * 1024, total: 60 * 1024 * 1024 };
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** The files a theme may carry: theme.json, its CSS file and its pictures and fonts. */
function allowed(name, cssName = 'theme.css') {
  const n = String(name || '').replace(/\\/g, '/');
  if (n === 'theme.json' || n === cssName) return n;
  return assetFile(n);
}

/** [{ name, data: Buffer }] → a zip (stored, not compressed: pictures and fonts are compressed already). */
function pack(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), size = f.data.length, crc = crc32(f.data);
    const data = f.deflate ? require('zlib').deflateRawSync(f.data, { level: 9 }) : f.data; // (deflate: made smaller)
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(size, 22); if (f.deflate) local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(size, 24); if (f.deflate) c.writeUInt16LE(8, 10); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([c, name]));
    parts.push(local, name, data);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

/** A zip → [{ name, data }] (throws when it isn't one, or is too big). limit, what: for zips other than themes
 *  (apps.js), whose files must all be readable. */
function unzip(buf, limit = LIMIT, what = 'theme') {
  let e = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error(`That isn’t ${what === 'app' ? 'an app' : `a ${what}`} file (not a zip).`);
  const count = buf.readUInt16LE(e + 10);
  if (count > limit.files) throw new Error(`That ${what} has too many files.`);
  let p = buf.readUInt32LE(e + 16), total = 0;
  const out = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error(`The ${what} file is damaged.`);
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), real = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8');
    p += 46 + nl + xl + cl;
    if (/[\\/]$/.test(name)) continue; // a folder
    if (real > limit.each || (total += real) > limit.total) throw new Error(`That ${what} is too big (${Math.round(limit.total / 1048576)} MB at most).`);
    if (buf.readUInt32LE(at) !== 0x04034b50) throw new Error(`The ${what} file is damaged.`);
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const raw = buf.slice(start, start + size);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: limit.each });
    else if (what !== 'theme') throw new Error(`That ${what} is packed in a way Nabbit can’t read.`);
    else continue; // some other packing: skipped
    out.push({ name, data });
  }
  return out;
}

/** A .nabbittheme's files → { manifest, files: [{ name, data }] } with only what a theme may carry. Files may
 *  sit inside one folder in the zip (as when you zip the folder itself). */
function readTheme(buf) {
  let files = unzip(buf).map((f) => ({ ...f, name: f.name.replace(/\\/g, '/').replace(/^\/+/, '') }));
  if (!files.some((f) => f.name === 'theme.json')) {
    const top = files.find((f) => /^[^/]+\/theme\.json$/.test(f.name));
    if (!top) throw new Error('There’s no theme.json in that file.');
    const pre = top.name.slice(0, -'theme.json'.length);
    files = files.filter((f) => f.name.startsWith(pre)).map((f) => ({ ...f, name: f.name.slice(pre.length) }));
  }
  let json;
  try { json = JSON.parse(files.find((f) => f.name === 'theme.json').data.toString('utf8')); } catch { throw new Error('Its theme.json isn’t valid JSON.'); }
  const manifest = themeManifest(json, 'imported');
  const kept = files.filter((f) => allowed(f.name, manifest.css) === f.name);
  return { manifest, json, files: kept };
}

/** A folder name for a theme called `name`, not one of `taken`. */
function folderFor(name, taken = []) {
  const base = String(name || 'theme').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'theme';
  const id = base.length < 2 ? `${base}-theme` : base;
  const set = new Set(taken.map((t) => String(t).toLowerCase()));
  let out = id;
  for (let n = 2; set.has(out); n++) out = `${id}-${n}`;
  return out;
}

module.exports = { pack, unzip, readTheme, folderFor, allowed, crc32 };
