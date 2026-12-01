// One-time setup: fetches the engines Nabbit ships with (run: npm run setup)
//   bin/yt-dlp(.exe)       video downloader
//   bin/deno.exe           the JavaScript runtime yt-dlp needs for YouTube (found next to yt-dlp; Windows)
//   vendor/engines/        the converter's ffmpeg 8.0.1 and Ghostscript 10.02.1, the same builds
//                          File Converter 2.3 CustomVer ships (pinned to a commit of its repository)
// electron-builder copies bin/ and vendor/ into the packaged app (extraResources).
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const isWin = process.platform === 'win32';
const force = process.argv.includes('--force');

const FC_COMMIT = '026d553f5c89e6e4687faf8c74e96f2e297afe7a';
const FC_RAW = `https://github.com/Th3Nekit/FileConverter/raw/${FC_COMMIT}`;
const ENGINES = path.join(ROOT, 'vendor', 'engines');
const ENGINE_FILES = [
  ['Middleware/ffmpeg/ffmpeg.exe', 'ffmpeg.exe'],
  ['Middleware/ffmpeg/LICENSE', 'ffmpeg-LICENSE.txt'],
  ['Middleware/gs/gswin64c.exe', 'gswin64c.exe'],
  ['Middleware/gs/gsdll64.dll', 'gsdll64.dll'],
  ['LICENSE.md', 'FileConverter-LICENSE.md'],
];

function download(url, dest) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'nabbit-setup' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return download(new URL(res.headers.location, url).href, dest).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      const total = parseInt(res.headers['content-length'], 10) || 0;
      let got = 0;
      let last = 0;
      const tmp = dest + '.part';
      const file = fs.createWriteStream(tmp);
      res.on('data', (c) => {
        got += c.length;
        if (total && got - last > total / 20) {
          last = got;
          process.stdout.write(`\r  ${Math.round((got / total) * 100)}%`);
        }
      });
      res.pipe(file);
      file.on('finish', () => file.close(() => {
        if (total) process.stdout.write('\r  100%\n');
        fs.renameSync(tmp, dest);
        resolve();
      }));
      file.on('error', reject);
    }).on('error', reject);
  });
}

async function getYtDlp() {
  const asset = isWin ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp';
  const dest = path.join(ROOT, 'bin', isWin ? 'yt-dlp.exe' : 'yt-dlp');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  console.log('• Downloading yt-dlp…');
  await download(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, dest);
  if (!isWin) fs.chmodSync(dest, 0o755);
}

// Since yt-dlp 2025.11.12, YouTube needs an outside JavaScript runtime to solve its challenges; without
// one most videos come with few or no formats. yt-dlp looks for deno next to itself, so it goes in bin/.
async function getDeno() {
  if (!isWin) return console.log('• Skipping Deno (install it, or Node 22+, so yt-dlp can read YouTube).');
  const dest = path.join(ROOT, 'bin', 'deno.exe');
  if (fs.existsSync(dest) && !force) return console.log('• deno.exe already present');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const zip = path.join(ROOT, 'bin', 'deno.zip');
  console.log('• Downloading Deno (for yt-dlp and YouTube)…');
  await download('https://github.com/denoland/deno/releases/latest/download/deno-x86_64-pc-windows-msvc.zip', zip);
  try { execFileSync('tar', ['-xf', zip, '-C', path.dirname(dest)], { stdio: 'ignore' }); } catch {
    execFileSync('powershell', ['-NoProfile', '-Command', `Expand-Archive -Force -LiteralPath '${zip}' -DestinationPath '${path.dirname(dest)}'`], { stdio: 'ignore' });
  }
  fs.rmSync(zip, { force: true });
  if (!fs.existsSync(dest)) throw new Error("Couldn't unpack deno.exe.");
  try { await download('https://raw.githubusercontent.com/denoland/deno/main/LICENSE.md', path.join(ROOT, 'bin', 'deno-LICENSE.md')); } catch { /* the license is MIT; best effort */ }
}

async function getEngines() {
  if (!isWin) return console.log('• Skipping Windows converter engines (ffmpeg-static and Ghostscript on PATH are used instead).');
  fs.mkdirSync(ENGINES, { recursive: true });
  for (const [src, name] of ENGINE_FILES) {
    const dest = path.join(ENGINES, name);
    if (fs.existsSync(dest) && !force) {
      console.log(`• ${name} already present`);
      continue;
    }
    console.log(`• Downloading ${name}…`);
    await download(`${FC_RAW}/${src}`, dest);
  }
  fs.writeFileSync(path.join(ENGINES, 'SOURCES.txt'), [
    `ffmpeg 8.0.1 (gyan.dev essentials build), GPL-3.0: https://ffmpeg.org/download.html  (see ffmpeg-LICENSE.txt)`,
    `GPL Ghostscript 10.02.1, AGPL-3.0: https://ghostscript.com/releases/  (source: https://github.com/ArtifexSoftware/ghostpdl)`,
    `Both taken from File Converter, commit ${FC_COMMIT}: https://github.com/Th3Nekit/FileConverter`,
    '',
  ].join('\n'));
}

// Earlier Nabbit versions bundled the File Converter app and pointed its registry entry at it.
function cleanupOldBundle() {
  const old = path.join(ROOT, 'vendor', 'fileconverter');
  if (fs.existsSync(old)) {
    fs.rmSync(old, { recursive: true, force: true });
    console.log('• Removed old vendor/fileconverter');
  }
  if (!isWin) return;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Software\\FileConverter', '/v', 'Path'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const registered = (out.match(/Path\s+REG_\w+\s+(.+)/) || [])[1]?.trim();
    if (registered && registered.toLowerCase().startsWith(old.toLowerCase())) {
      execFileSync('reg', ['delete', 'HKCU\\Software\\FileConverter', '/f'], { stdio: 'ignore' });
      console.log('• Removed the registry entry left by the old bundled File Converter');
    }
  } catch { /* no entry */ }
}

(async () => {
  try {
    cleanupOldBundle();
    if (force || !fs.existsSync(path.join(ROOT, 'bin', isWin ? 'yt-dlp.exe' : 'yt-dlp'))) await getYtDlp();
    else console.log('• yt-dlp already present');
    await getDeno();
    await getEngines();
    console.log('\nSetup complete. Run: npm start');
  } catch (e) {
    console.error(`\nSetup failed: ${e.message}`);
    process.exit(1);
  }
})();
