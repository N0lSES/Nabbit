// ImageMagick, fetched when first needed: the official portable Windows build (Q16-HDRI, x64) from
// ImageMagick's GitHub releases, checked against the SHA-256 GitHub publishes for it, unpacked with
// Windows' own tar into <userData>\imagemagick\<version>\. Used by the converter for images (as File
// Converter does, through Magick.NET) and by anything else in Nabbit that edits pictures.
// ImageMagick is under its own Apache-2.0-style licence: https://imagemagick.org/script/license.php
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Used when GitHub's release list can't be read (rate limit, offline API): a known release and its hash.
const PIN = { tag: '7.1.2-36', sha256: 'e7c705840e2d989eb9fdbd5c2ac87c5b7a9f95b97daee1a1e6e66aa152548ae5' };
const ASSET = (tag) => `ImageMagick-${tag}-portable-Q16-HDRI-x64.7z`;
const ASSET_RE = /^ImageMagick-[\d.-]+-portable-Q16-HDRI-x64\.7z$/;
const TAG_RE = /^\d+\.\d+\.\d+-\d+$/;
const CHECK_EVERY = 7 * 24 * 3600e3;

// The newest release's portable build and its hash, from a GitHub release (API answer).
function pickRelease(rel) {
  const tag = String((rel && rel.tag_name) || '');
  if (!TAG_RE.test(tag)) return null;
  const a = ((rel && rel.assets) || []).find((x) => x && ASSET_RE.test(String(x.name || '')));
  const sha = a && /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest || ''));
  if (!a || !sha) return null;
  return { tag, sha256: sha[1].toLowerCase(), url: String(a.browser_download_url || `https://github.com/ImageMagick/ImageMagick/releases/download/${tag}/${a.name}`) };
}

function createMagick({ root, fetch, execFile, tarExe, tmpDir, log = () => {} }) {
  const stateFile = path.join(root, 'current.json');
  const readState = () => { try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch { return {}; } };
  const writeState = (st) => { try { fs.mkdirSync(root, { recursive: true }); fs.writeFileSync(stateFile, JSON.stringify(st)); } catch { /* next time */ } };
  const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
  const run = (exe, args, timeout = 60000) => new Promise((ok, no) => execFile(exe, args, { windowsHide: true, timeout, maxBuffer: 8 << 20 }, (e, out, err) => (e ? no(Object.assign(e, { stderr: String(err || '') })) : ok(String(out || '')))));

  // magick.exe if it's been fetched (null until then).
  function exe() {
    const st = readState();
    if (!st.current || !TAG_RE.test(st.current)) return null;
    const p = path.join(root, st.current, 'magick.exe');
    return isFile(p) ? p : null;
  }
  const version = () => (exe() ? readState().current : null);

  let busy = null;
  const status = { phase: 'idle', percent: 0, error: '' };

  async function latest() {
    try {
      const r = await fetch('https://api.github.com/repos/ImageMagick/ImageMagick/releases/latest', { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Nabbit' }, signal: AbortSignal.timeout(20000) });
      const pick = r.ok ? pickRelease(await r.json()) : null;
      if (pick) return pick;
    } catch { /* the pinned one */ }
    return { ...PIN, url: `https://github.com/ImageMagick/ImageMagick/releases/download/${PIN.tag}/${ASSET(PIN.tag)}` };
  }

  async function download(url, onProgress) {
    const res = await fetch(url, { signal: AbortSignal.timeout(600000) });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const parts = [];
    let got = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(Buffer.from(value));
      got += value.length;
      if (total) onProgress(Math.min(99, Math.round((got / total) * 100)));
    }
    return Buffer.concat(parts);
  }

  // Fetches (or updates) ImageMagick. force: check for a newer one now.
  function ensure({ force = false } = {}) {
    if (busy) return busy;
    const st0 = readState();
    if (exe() && !force && st0.checkedAt && Date.now() - st0.checkedAt < CHECK_EVERY) return Promise.resolve(exe());
    busy = (async () => {
      const arc = path.join(tmpDir, `nabbit-magick-${process.pid}-${Date.now()}.7z`);
      let part = null;
      try {
        // Versions before the one in use: gone now (not while a conversion might still be using them).
        try { for (const n of fs.readdirSync(root)) if (n !== st0.current && n !== 'current.json') fs.rmSync(path.join(root, n), { recursive: true, force: true }); } catch { /* in use, or no folder yet */ }
        Object.assign(status, { phase: 'checking', percent: 0, error: '' });
        const rel = await latest();
        if (rel.tag === st0.current && exe()) { writeState({ ...st0, checkedAt: Date.now() }); return exe(); }
        Object.assign(status, { phase: 'downloading', tag: rel.tag });
        const buf = await download(rel.url, (p) => { status.percent = p; });
        if (crypto.createHash('sha256').update(buf).digest('hex') !== rel.sha256) throw new Error("The ImageMagick download didn't match its checksum.");
        fs.writeFileSync(arc, buf);
        Object.assign(status, { phase: 'unpacking', percent: 100 });
        const dest = path.join(root, rel.tag);
        part = `${dest}.part`;
        fs.rmSync(part, { recursive: true, force: true });
        fs.mkdirSync(part, { recursive: true });
        // Windows' tar reads .7z (Windows 11; older Windows 10 builds can't).
        try { await run(tarExe, ['-xf', arc, '-C', part], 180000); } catch (e) {
          throw new Error(`Windows couldn't unpack ImageMagick (${String(e.stderr || e.message).trim().split(/\r?\n/).pop()}). Windows 11 is needed for this.`);
        }
        let dir = part;
        if (!isFile(path.join(dir, 'magick.exe'))) {
          const sub = fs.readdirSync(part).map((n) => path.join(part, n)).find((d) => isFile(path.join(d, 'magick.exe')));
          if (sub) dir = sub;
        }
        if (!isFile(path.join(dir, 'magick.exe'))) throw new Error('No magick.exe in the ImageMagick download.');
        const v = await run(path.join(dir, 'magick.exe'), ['-version']).catch(() => '');
        if (!/ImageMagick/i.test(v)) throw new Error("The unpacked ImageMagick didn't start.");
        fs.rmSync(dest, { recursive: true, force: true });
        fs.renameSync(dir, dest);
        if (dir !== part) fs.rmSync(part, { recursive: true, force: true });
        part = null;
        writeState({ current: rel.tag, checkedAt: Date.now() });
        log(`ImageMagick: ${rel.tag}`);
        Object.assign(status, { phase: 'idle', percent: 0 });
        return exe();
      } catch (e) {
        Object.assign(status, { phase: 'idle', percent: 0, error: e.message });
        if (exe()) { writeState({ ...readState(), checkedAt: Date.now() - CHECK_EVERY + 6 * 3600e3 }); return exe(); } // (keeps the one it has)
        throw e;
      } finally {
        busy = null;
        fs.rm(arc, { force: true }, () => {});
        if (part) fs.rm(part, { recursive: true, force: true }, () => {});
      }
    })();
    return busy;
  }

  function remove() { fs.rmSync(root, { recursive: true, force: true }); }

  return { exe, version, ensure, remove, status: () => ({ ...status, installed: version() }) };
}

module.exports = { createMagick, pickRelease, PIN };
