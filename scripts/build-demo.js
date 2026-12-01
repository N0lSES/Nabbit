// Builds the interface demo into docs/demo/ for GitHub Pages: the real UI (src/) running on the fake
// backend in demo/demo.js with sample data and media. Run with `npm run demo` after changing the UI.
//   docs/demo/index.html          the desktop page (demo/index.html) with the app window in a frame
//   docs/demo/app/src/…           a copy of src/, plus demo.js, demo-data.js and demo/ (sample media)
//   docs/demo/app/compressor.js, app/downloader/formats.js   the shared modules src/index.html loads
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'docs', 'demo');
const r = (...p) => path.join(root, ...p);

function copyDir(from, to, skip = () => false) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (skip(e.name)) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, skip);
    else fs.copyFileSync(a, b);
  }
}
function patch(file, from, to) {
  const s = fs.readFileSync(file, 'utf8');
  if (!s.includes(from)) throw new Error(`build-demo: couldn't find ${JSON.stringify(from)} in ${path.relative(root, file)}; update scripts/build-demo.js`);
  fs.writeFileSync(file, s.replace(from, to));
}

fs.rmSync(out, { recursive: true, force: true }); // only ever the generated docs/demo folder
const app = path.join(out, 'app');
// The UI, without desktop-only files the browser can't use.
copyDir(r('src'), path.join(app, 'src'), (n) => /\.ico$|^tray|^jobs\./.test(n));
fs.mkdirSync(path.join(app, 'downloader'), { recursive: true });
fs.copyFileSync(r('compressor.js'), path.join(app, 'compressor.js'));
fs.copyFileSync(r('slsk-search.js'), path.join(app, 'slsk-search.js'));
fs.copyFileSync(r('slsk-inputs.js'), path.join(app, 'slsk-inputs.js'));
fs.copyFileSync(r('mastering.js'), path.join(app, 'mastering.js'));
fs.copyFileSync(r('pitch.js'), path.join(app, 'pitch.js')); // DJ mode's pitch shifter (in the effects worklet)
fs.copyFileSync(r('library.js'), path.join(app, 'library.js'));
fs.copyFileSync(r('player-core.js'), path.join(app, 'player-core.js')); // Player mode's plain logic (times, waveform, playlists, plugin delay) // Player mode's library helpers // the Audio Tools' mastering chain (live preview)
fs.copyFileSync(r('analyzer.js'), path.join(app, 'analyzer.js')); // the Audio Tools' key & BPM finder // the demo ranks its sample Soulseek answers with the real rules
fs.copyFileSync(r('downloader', 'formats.js'), path.join(app, 'downloader', 'formats.js'));
// The fake backend, its data and the sample media.
fs.copyFileSync(r('demo', 'demo.js'), path.join(app, 'src', 'demo.js'));
fs.copyFileSync(r('demo', 'demo-data.js'), path.join(app, 'src', 'demo-data.js'));
copyDir(r('demo', 'media'), path.join(app, 'src', 'demo'));
fs.copyFileSync(r('demo', 'index.html'), path.join(out, 'index.html'));
// Load the fake backend before the UI, and let the Trimmer play the sample clip from the site.
patch(path.join(app, 'src', 'index.html'), '<script src="renderer.js"></script>',
  '<script src="../slsk-search.js"></script>\n<script src="../slsk-inputs.js"></script>\n<script src="demo-data.js"></script>\n<script src="demo.js"></script>\n<script src="renderer.js"></script>');
patch(path.join(app, 'src', 'trim.js'), "const fileUrl = (p) => 'file:///'", "const fileUrl = (p) => /^demo\\//.test(p) ? p : 'file:///'");
// GitHub Pages: serve the files as they are (no Jekyll).
fs.writeFileSync(path.join(root, 'docs', '.nojekyll'), '');

let n = 0;
(function count(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? count(path.join(d, e.name)) : n++; })(out);
console.log(`Demo built: docs/demo (${n} files). Open docs/demo/index.html through a web server, or push and enable GitHub Pages.`);
