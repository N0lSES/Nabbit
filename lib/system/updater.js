// Updates from GitHub Releases (github.com/N0lSES/Nabbit/releases): the newest release's Windows
// installer, when its version is newer than this one. main.js checks, downloads and runs it (one
// click: it installs quietly and opens Nabbit again). Pure helpers here: no network, no files.

/** "v1.2.3" / "1.2.3-beta.1" → [1, 2, 3, pre] (pre: Infinity for a release, else its number). */
function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)(?:\.(\d+))?(?:-[a-z]*\.?(\d+)?)?/i);
  if (!m) return null;
  const pre = /-/.test(String(v)) ? Number(m[4] || 0) : Infinity;
  return [Number(m[1]), Number(m[2]), Number(m[3] || 0), pre];
}
/** a newer than b? */
function newer(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 4; i++) { if (x[i] !== y[i]) return x[i] > y[i]; }
  return false;
}
/**
 * A GitHub release (the API's JSON) → { version, name, notes, page, installer: { name, url, size },
 * checksums: url of latest.yml | null } or null (a draft, a pre-release, or no Windows installer).
 */
function fromRelease(r) {
  if (!r || r.draft || r.prerelease) return null;
  const version = String(r.tag_name || r.name || '').replace(/^v/i, '');
  if (!parseVersion(version)) return null;
  const assets = Array.isArray(r.assets) ? r.assets : [];
  const exe = assets.find((a) => /setup.*\.exe$/i.test(a.name)) || assets.find((a) => /\.exe$/i.test(a.name) && !/uninstall|portable/i.test(a.name));
  if (!exe || !/^https:\/\//.test(exe.browser_download_url || '')) return null;
  const yml = assets.find((a) => /^latest\.yml$/i.test(a.name));
  // The small update, when the release has one: its update.json says which base it fits (smallFor).
  const json = assets.find((a) => /^update\.json$/i.test(a.name));
  const small = assets.find((a) => /^nabbit.update.*\.exe$/i.test(a.name));
  return {
    version, name: String(r.name || `Nabbit ${version}`), notes: String(r.body || '').slice(0, 4000), page: String(r.html_url || ''),
    installer: { name: exe.name, url: exe.browser_download_url, size: Number(exe.size) || 0 },
    checksums: yml && /^https:\/\//.test(yml.browser_download_url || '') ? yml.browser_download_url : null,
    small: json && small && /^https:\/\//.test(json.browser_download_url || '') && /^https:\/\//.test(small.browser_download_url || '') ? { name: small.name, url: small.browser_download_url, size: Number(small.size) || 0, json: json.browser_download_url } : null,
  };
}
/** The small update for a Nabbit on this base (its resources/base.txt) → { name, url, size, sha512 }, or null:
 *  it doesn't fit (or can't be checked), so the full Setup. json: the release's update.json. */
function smallFor(info, json, base) {
  const s = info && info.small;
  if (!s || !json || !/^[0-9a-f]{32}$/.test(String(base || '')) || json.base !== base || json.version !== info.version) return null;
  if (!/^[A-Za-z0-9+/]{86}==$/.test(String(json.sha512 || '')) || (s.size && json.size !== s.size)) return null;
  return { name: s.name, url: s.url, size: s.size || json.size, sha512: json.sha512 };
}
/** electron-builder's latest.yml → the sha512 (base64) it lists for this file, or null. */
function sha512For(yml, fileName) {
  const text = String(yml || '');
  const norm = (s) => String(s).replace(/[\s.-]+/g, ' ').trim().toLowerCase(); // GitHub turns spaces into dots
  // files: - url: X  sha512: Y  (each entry), else the top-level path / sha512.
  const re = /-\s*url:\s*(.+)\r?\n\s*sha512:\s*([A-Za-z0-9+/=]+)/g;
  let m;
  while ((m = re.exec(text))) if (norm(m[1]) === norm(fileName)) return m[2];
  const p = text.match(/^path:\s*(.+)$/m), s = text.match(/^sha512:\s*([A-Za-z0-9+/=]+)$/m);
  return p && s && norm(p[1]) === norm(fileName) ? s[1] : null;
}

module.exports = { parseVersion, newer, fromRelease, smallFor, sha512For };
