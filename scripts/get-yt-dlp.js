// Downloads the latest yt-dlp binary into ./bin (run: npm run setup)
const https = require('https');
const fs = require('fs');
const path = require('path');

const isWin = process.platform === 'win32';
const asset = isWin ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp';
const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
const dest = path.join(__dirname, '..', 'bin', isWin ? 'yt-dlp.exe' : 'yt-dlp');

fs.mkdirSync(path.dirname(dest), { recursive: true });

function get(u) {
  https.get(u, { headers: { 'User-Agent': 'clipsmith-setup' } }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return get(res.headers.location);
    if (res.statusCode !== 200) {
      console.error(`Download failed: HTTP ${res.statusCode}`);
      process.exit(1);
    }
    const file = fs.createWriteStream(dest);
    res.pipe(file);
    file.on('finish', () => {
      file.close();
      if (!isWin) fs.chmodSync(dest, 0o755);
      console.log(`yt-dlp saved to ${dest}`);
    });
  }).on('error', (e) => {
    console.error(e.message);
    process.exit(1);
  });
}
console.log(`Fetching ${url}`);
get(url);
