// Builds the interface demo into docs/demo/ for GitHub Pages: the real UI (src/) running on the fake
// backend in demo/demo.js with sample data and media. Run with `npm run demo` after changing the UI.
//   docs/demo/index.html          the desktop page (demo/index.html) with the app window in a frame
//   docs/demo/app/src/…           a copy of src/, plus demo.js, demo-data.js and demo/ (sample media)
//   docs/demo/app/*.js, app/downloader/formats.js   the shared modules src/index.html loads (from lib/)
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
// The modules it shares with the main process (lib/), side by side in app/: the ones src/index.html loads,
// and the rules the demo ranks its sample Soulseek answers with.
const html = fs.readFileSync(r('src', 'index.html'), 'utf8');
const shared = [...html.matchAll(/src="\.\.\/(lib\/[\w/-]+\.js)"/g)].map((m) => m[1]);
for (const f of [...shared, 'lib/services/slsk-search.js', 'lib/services/slsk-inputs.js']) fs.copyFileSync(r(...f.split('/')), path.join(app, path.basename(f)));
fs.writeFileSync(path.join(app, 'src', 'index.html'), html.replace(/src="\.\.\/lib\/[\w-]+\//g, 'src="../'));
fs.copyFileSync(r('downloader', 'formats.js'), path.join(app, 'downloader', 'formats.js'));
// The fake backend, its data and the sample media.
fs.copyFileSync(r('demo', 'demo.js'), path.join(app, 'src', 'demo.js'));
fs.copyFileSync(r('demo', 'demo-data.js'), path.join(app, 'src', 'demo-data.js'));
// (with this version's number, and the Apps page's own words from its list)
const words = JSON.parse(fs.readFileSync(r('apps', 'catalog.json'), 'utf8')).apps.map((a) => ({ id: a.id, description: a.description, after: a.after }));
fs.writeFileSync(path.join(app, 'src', 'demo-video.js'), `window.DEMO_VERSION = ${JSON.stringify(require('../package.json').version)};\nwindow.DEMO_APPS = ${JSON.stringify(words)};\n${fs.readFileSync(r('demo', 'demo-video.js'), 'utf8')}`);
copyDir(r('demo', 'media'), path.join(app, 'src', 'demo'));
fs.copyFileSync(r('demo', 'index.html'), path.join(out, 'index.html'));
// Load the fake backend before the UI, and let the Trimmer play the sample clip from the site.
patch(path.join(app, 'src', 'index.html'), '<script src="renderer.js"></script>',
  '<script src="../slsk-search.js"></script>\n<script src="../slsk-inputs.js"></script>\n<script src="demo-data.js"></script>\n<script src="demo-video.js"></script>\n<script src="demo-people.js"></script>\n<script src="demo-tags.js"></script>\n<script src="demo-library.js"></script>\n<script src="demo.js"></script>\n<script src="renderer.js"></script>');
patch(path.join(app, 'src', 'trim.js'), "const fileUrl = (p) => 'file:///'", "const fileUrl = (p) => /^demo\\//.test(p) ? p : 'file:///'");
// Your own music in the demo: read, played and drawn from addresses the browser makes for it (blob:).
for (const f of ['demo-tags.js', 'demo-library.js']) fs.copyFileSync(r('demo', f), path.join(app, 'src', f));
patch(path.join(app, 'src', 'index.html'), "img-src 'self' https:", "img-src 'self' blob: https:");
patch(path.join(app, 'src', 'player-mode.js'), 'if (window.PlayerFx && window.PlayerFx.routed()) {\n      const url', 'if (window.PlayerFx) {\n      const url');
// The demo's friends and listening history, with Nabbit's own counting for Hopped and the Charts.
const lib = (f, deps = '') => `(() => { const module = { exports: {} }; ${deps}\n${fs.readFileSync(r(...f.split('/')), 'utf8')}\nreturn module.exports; })()`;
fs.writeFileSync(path.join(app, 'src', 'demo-people.js'), `window.DemoLib = {};\nwindow.DemoLib.hopped = ${lib('lib/player/hopped.js')};\nwindow.DemoLib.charts = ${lib('lib/player/charts.js', 'const require = () => window.DemoLib.hopped;')};\n${fs.readFileSync(r('demo', 'demo-people.js'), 'utf8')}`);
// YouTube's pictures for made-up videos: the demo's own.
patch(path.join(app, 'src', 'video-player.js'), 'img.src = `https://i.ytimg.com/vi/${x.id}/mqdefault.jpg`', 'img.src = `demo/${x.id.replace("demo-", "")}.png`');
// GitHub Pages: serve the files as they are (no Jekyll).
fs.writeFileSync(path.join(root, 'docs', '.nojekyll'), '');

let n = 0;
(function count(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? count(path.join(d, e.name)) : n++; })(out);
console.log(`Demo built: docs/demo (${n} files). Open docs/demo/index.html through a web server, or push and enable GitHub Pages.`);
