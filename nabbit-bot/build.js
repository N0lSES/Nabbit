'use strict';
// Nabbit Bot → dist-bot\Nabbit Bot.exe (Node with the program inside: a "single executable application") and
// Nabbit-Bot-win64.zip. Run on Windows with Node 22:  node nabbit-bot/build.js   (GitHub does: .github/workflows/bot.yml)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pack } = require('../lib/system/theme-pack');

const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'dist-bot'), EXE = path.join(OUT, 'Nabbit Bot.exe');
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

/** main.js and what it requires (only files of ours), as one script. */
function bundle() {
  const mods = new Map();
  const id = (f) => path.relative(ROOT, f).replace(/\\/g, '/');
  (function add(f) {
    if (mods.has(id(f))) return;
    mods.set(id(f), '');
    const src = f.endsWith('.json') ? `module.exports = ${fs.readFileSync(f, 'utf8')};` : fs.readFileSync(f, 'utf8');
    mods.set(id(f), src.replace(/require\('(\.[^']+)'\)/g, (_m, r) => { const t = require.resolve(path.join(path.dirname(f), r)); add(t); return `__req('${id(t)}')`; }));
  })(path.join(__dirname, 'main.js'));
  return `'use strict';\nconst __mods = {\n${[...mods].map(([n, src]) => `${JSON.stringify(n)}(module, exports, __req, __dirname) {\n${src}\n}`).join(',\n')}\n};\nconst __done = {};\nfunction __req(n) { if (!__done[n]) { __done[n] = { exports: {} }; __mods[n](__done[n], __done[n].exports, __req, ''); } return __done[n].exports; }\n__req('nabbit-bot/main.js');\n`;
}

/** A program without a console window: its "subsystem" set to Windows' own (2). */
function noConsole(buf) {
  const pe = buf.readUInt32LE(0x3c);
  if (buf.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('Not a Windows program.');
  buf.writeUInt16LE(2, pe + 24 + 68);
  return buf;
}

function build() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT);
  const o = (n) => path.join(OUT, n);
  fs.writeFileSync(o('bot.js'), bundle());
  fs.writeFileSync(o('sea.json'), JSON.stringify({ main: o('bot.js'), output: o('bot.blob'), disableExperimentalSEAWarning: true, assets: { 'page.html': path.join(__dirname, 'page.html'), 'icon.png': path.join(ROOT, 'src', 'assets', 'icon.png') } }));
  execFileSync(process.execPath, ['--experimental-sea-config', o('sea.json')], { stdio: 'inherit' });
  fs.copyFileSync(process.execPath, EXE);
  if (process.platform === 'win32') {
    const version = require('./package.json').version, npx = (args) => execFileSync('npx', ['--yes', ...args.map((a) => `"${a}"`)], { stdio: 'inherit', shell: true });
    npx(['resedit-cli@2.0.0', '--in', EXE, '--out', EXE, '--ignore-signed', '--icon', `1,${path.join(ROOT, 'src', 'assets', 'icon.ico')}`, '--product-name', 'Nabbit Bot', '--file-description', 'Nabbit Bot', '--product-version', `${version}.0`, '--file-version', `${version}.0`, '--original-filename', 'Nabbit Bot.exe', '--internal-name', 'Nabbit Bot']);
    fs.writeFileSync(EXE, noConsole(fs.readFileSync(EXE)));
  }
  execFileSync('npx', ['--yes', 'postject@1.0.0-alpha.6', process.platform === 'win32' ? `"${EXE}"` : EXE, 'NODE_SEA_BLOB', process.platform === 'win32' ? `"${o('bot.blob')}"` : o('bot.blob'), '--sentinel-fuse', FUSE], { stdio: 'inherit', shell: process.platform === 'win32' });
  const zip = pack([{ name: 'Nabbit Bot.exe', data: fs.readFileSync(EXE), deflate: true }, { name: 'LICENSE.txt', data: fs.readFileSync(path.join(ROOT, 'LICENSE')) }, { name: 'README.md', data: fs.readFileSync(path.join(__dirname, 'README.md')) }]);
  fs.writeFileSync(o('Nabbit-Bot-win64.zip'), zip);
  console.log(`Nabbit Bot.exe ${(fs.statSync(EXE).size / 1e6).toFixed(1)} MB, zip ${(zip.length / 1e6).toFixed(1)} MB`);
}
if (require.main === module) build();
module.exports = { bundle, noConsole };
