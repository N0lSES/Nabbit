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
writeZip(files, out);
console.log(`Packed ${files.length} files (v${version}) → ${out}`);
