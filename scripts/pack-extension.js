// Packs the Firefox extension into dist/nabbit-firefox.xpi (a zip with manifest.json at the root).
// Firefox only installs signed .xpi files permanently: see README → Browser extension.
const fs = require('fs');
const path = require('path');
const { writeZip } = require('../downloader/music');

const root = path.join(__dirname, '..', 'extension', 'firefox');
const files = [];
(function walk(dir, rel) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    const r = rel ? `${rel}/${name}` : name;
    if (fs.statSync(full).isDirectory()) walk(full, r);
    else files.push({ path: full, name: r });
  }
})(root, '');

const version = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;
const outDir = path.join(__dirname, '..', 'dist');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'nabbit-firefox.xpi');
// Written beside it first, then put in its place: the old one can be held open for a moment (Firefox,
// an antivirus scan, the release just uploading it), and Windows won't let it be opened for writing.
const tmp = `${out}.${process.pid}.tmp`;
writeZip(files, tmp);
let moved = false;
for (let i = 0; i < 10 && !moved; i++) {
  try { fs.rmSync(out, { force: true }); fs.renameSync(tmp, out); moved = true; } catch { const until = Date.now() + 500; while (Date.now() < until) { /* wait */ } }
}
if (!moved) { fs.rmSync(tmp, { force: true }); throw new Error(`${out} is in use (open in Firefox?): close it and pack again.`); }
console.log(`Packed ${files.length} files (v${version}) → ${out}`);
