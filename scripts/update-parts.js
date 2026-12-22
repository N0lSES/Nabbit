// The small update (Nabbit Update x.y.z.exe): which of Nabbit's files it carries, and how it knows it fits.
//
// PARTS change with nearly every version: Nabbit's own code and its small helpers. Everything else (Electron,
// ffmpeg, Ghostscript, Deno, the stem splitter's engine) hardly ever does: that's the base, named by a hash of
// its files. The base's name is packed with the app (resources/base.txt, by scripts/after-pack.js), and a small
// update only goes onto a Nabbit with the same one; any other needs the full Setup.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Under resources\. A folder is swapped whole.
const PARTS = ['app.asar', 'app.asar.unpacked/converter', 'extension-chrome', 'bin/nabbit-net.exe', 'bin/nabbit-vsthost.exe'];
// Not in the base's name: what differs without mattering. Nabbit.exe only by the version stamped on it (its
// Electron and icon are counted below), yt-dlp because it updates itself, and what the installer adds.
const APART = [/^Nabbit\.exe$/i, /^resources\/base\.txt$/, /^resources\/app-update\.yml$/, /^resources\/elevate\.exe$/, /^resources\/bin\/yt-dlp/];

const isPart = (rel) => PARTS.some((p) => rel === `resources/${p}` || rel.startsWith(`resources/${p}/`));

function walk(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r)); else out.push(r);
  }
  return out;
}
const sha = (file) => {
  const h = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), buf = Buffer.allocUnsafe(4 << 20);
  try { for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n)); } finally { fs.closeSync(fd); }
  return h.digest('hex');
};

/** The base's name for a packed app folder. extra: what stands for Nabbit.exe (Electron's version, the icon). */
function baseOf(appDir, extra = []) {
  const files = walk(appDir).filter((r) => !isPart(r) && !APART.some((x) => x.test(r))).sort();
  const h = crypto.createHash('sha256');
  for (const e of extra) h.update(`${e}\n`);
  for (const f of files) h.update(`${f}\0${sha(path.join(appDir, ...f.split('/')))}\n`);
  return h.digest('hex').slice(0, 32);
}
module.exports = { PARTS, baseOf, isPart, sha };
