// Opening music, videos and playlists with Nabbit from Windows: which types, what a command line asks for,
// playlist files, and the registry entries that put Nabbit in "Open with" and in Windows' Default apps
// (current user only, HKCU: no admin rights). Pure functions; main.js does the reg import.
const path = require('path');

const TYPES = {
  audio: ['mp3', 'flac', 'm4a', 'm4b', 'aac', 'wav', 'ogg', 'oga', 'opus', 'wma', 'aif', 'aiff', 'ape', 'wv', 'alac'],
  video: ['mp4', 'm4v', 'mkv', 'webm', 'mov', 'avi', 'wmv', 'flv', 'ts', 'm2ts', 'mts', 'mpg', 'mpeg', 'ogv', '3gp'],
  playlist: ['m3u', 'm3u8', 'pls'],
};
const NAMES = { audio: 'Nabbit music', video: 'Nabbit video', playlist: 'Nabbit playlist' };
const ID = { audio: 'Nabbit.Audio', video: 'Nabbit.Video', playlist: 'Nabbit.Playlist' };
const extOf = (f) => path.extname(String(f)).slice(1).toLowerCase();
/** 'audio' | 'video' | 'playlist' | null */
const kindOf = (f) => { const e = extOf(f); return Object.keys(TYPES).find((k) => TYPES[k].includes(e)) || null; };

const FLAG = '--nabbit-file';
/**
 * A command line → { files, quit } when it's about opening files, else null.
 *   Nabbit.exe --nabbit-file "song.flac"   (what Windows runs)
 *   Nabbit.exe "song.flac"                 (dropped on Nabbit.exe, or picked with "Choose another app")
 *   Nabbit.exe --nabbit-file-quit          (an update is about to go in: close the small window)
 */
function parse(argv, isFile = () => true) {
  const args = (argv || []).slice(1).map(String);
  if (args.includes(`${FLAG}-quit`)) return { files: [], quit: true };
  const asked = args.includes(FLAG);
  if (!asked && args.some((a) => a.startsWith('--nabbit-'))) return null; // (the right-click menu's own)
  const files = args.filter((a) => !a.startsWith('--') && (asked ? /[\\/.]/.test(a) : kindOf(a)) && isFile(a));
  return files.length ? { files, quit: false } : null;
}

/** settings.json → { audio, video, playlist (types on), music, videos ('small' | 'full') } */
function prefs(s) {
  const o = (s && s.openFiles) || {};
  return { audio: o.audio !== false, video: o.video !== false, playlist: o.playlist !== false, music: o.music === 'full' ? 'full' : 'small', videos: o.videos === 'full' ? 'full' : 'small' };
}
function wantsSmall(s, files) {
  const p = prefs(s);
  return (kindOf(files[0]) === 'video' ? p.videos : p.music) !== 'full';
}

/** An M3U / M3U8 / PLS file's text → the files it lists (streams on the web left out). */
function playlistFiles(text, dir) {
  const out = [];
  for (let l of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    l = l.trim();
    const pls = /^File\d+\s*=\s*(.+)$/i.exec(l);
    if (pls) l = pls[1].trim();
    else if (!l || l.startsWith('#') || /^(\[playlist\]|\w+\d*\s*=)/i.test(l)) continue;
    if (/^file:\/\//i.test(l)) { try { l = require('url').fileURLToPath(l); } catch { continue; } }
    if (/^[a-z][a-z\d+.-]+:\/\//i.test(l)) continue;
    out.push(path.resolve(dir, l));
  }
  return out;
}

// ---------- The registry ----------
const CLASSES = 'HKEY_CURRENT_USER\\Software\\Classes';
const CAPS = 'HKEY_CURRENT_USER\\Software\\Nabbit\\Capabilities';
const str = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const quoted = (s) => `"${String(s).replace(/"/g, '')}"`;
function reg() {
  const lines = ['Windows Registry Editor Version 5.00', ''];
  return {
    key: (k, values = {}) => { lines.push(`[${k}]`, ...Object.entries(values).map(([n, v]) => `${n === '' ? '@' : str(n)}=${v === null ? '-' : str(v)}`), ''); },
    drop: (k) => lines.push(`[-${k}]`, ''),
    text: () => lines.join('\r\n'),
  };
}
/**
 * The .reg text that says what Nabbit opens.
 * @param {{ launch: string[], icon: string, on: { audio: boolean, video: boolean, playlist: boolean } }} o
 */
function buildReg({ launch, icon, on }) {
  const r = reg(), cmd = [...launch.map(quoted), FLAG, '"%1"'].join(' ');
  r.drop(CAPS); // (types switched off go)
  const assoc = {};
  for (const kind of Object.keys(TYPES)) {
    const id = ID[kind];
    if (!on[kind]) {
      r.drop(`${CLASSES}\\${id}`);
      for (const e of TYPES[kind]) r.key(`${CLASSES}\\.${e}\\OpenWithProgids`, { [id]: null });
      continue;
    }
    r.key(`${CLASSES}\\${id}`, { '': NAMES[kind], FriendlyTypeName: NAMES[kind] });
    r.key(`${CLASSES}\\${id}\\DefaultIcon`, { '': icon });
    r.key(`${CLASSES}\\${id}\\Application`, { ApplicationName: 'Nabbit', ApplicationIcon: icon });
    // (Player: every selected file is opened, not only the first 15)
    r.key(`${CLASSES}\\${id}\\shell\\open`, { MultiSelectModel: 'Player', FriendlyAppName: 'Nabbit', Icon: icon });
    r.key(`${CLASSES}\\${id}\\shell\\open\\command`, { '': cmd });
    for (const e of TYPES[kind]) { r.key(`${CLASSES}\\.${e}\\OpenWithProgids`, { [id]: '' }); assoc[`.${e}`] = id; }
  }
  if (Object.keys(assoc).length) {
    r.key(CAPS, { ApplicationName: 'Nabbit', ApplicationDescription: 'Plays music and videos.', ApplicationIcon: icon });
    r.key(`${CAPS}\\FileAssociations`, assoc);
    r.key('HKEY_CURRENT_USER\\Software\\RegisteredApplications', { Nabbit: 'Software\\Nabbit\\Capabilities' });
  } else r.key('HKEY_CURRENT_USER\\Software\\RegisteredApplications', { Nabbit: null });
  return r.text();
}
/** `reg query …\Explorer\FileExts /s /v ProgId` → the types Windows opens with Nabbit now. */
function defaultsFrom(text) {
  const mine = new Set();
  let ext = '';
  for (const l of String(text || '').split(/\r?\n/)) {
    const k = /\\FileExts\\\.([^\\]+)\\UserChoice/i.exec(l);
    if (/^HKEY_/i.test(l)) { ext = k ? k[1].toLowerCase() : ''; continue; }
    if (ext && /\bProgId\s+REG_SZ\s+Nabbit\.(Audio|Video|Playlist)\s*$/i.test(l)) mine.add(ext);
  }
  return Object.fromEntries(Object.keys(TYPES).map((kind) => [kind, TYPES[kind].filter((e) => mine.has(e))]));
}

// ---------- The small window's size for a video ----------
/**
 * As big as the video's own pixels; full (maximize) when that's more than the screen has room for.
 * v: { width, height, sar, rotate } · screen: { scale, area: { x, y, width, height } } · chrome: the height of the
 * title bar and controls · min: the smallest window · at: the window's place now (its middle is kept), or null.
 * → { bounds, maximize } (bounds: what it goes back to when it's maximized)
 */
function videoWindow(v, { scale = 1, area }, { chrome, min, at = null }) {
  const [sn, sd] = String((v && v.sar) || '1:1').split(':').map(Number);
  let w = ((v && v.width) || 1280) * (sn > 0 && sd > 0 ? sn / sd : 1), h = (v && v.height) || 720;
  if (v && Math.abs(v.rotate || 0) % 180 === 90) [w, h] = [h, w];
  w /= scale; h /= scale;
  const maximize = Math.round(w) > area.width || Math.round(h + chrome) > area.height;
  if (maximize) { const k = Math.min((area.width * 0.8) / w, (area.height * 0.8 - chrome) / h); w *= k; h *= k; }
  const width = Math.min(area.width, Math.max(min.width, Math.round(w))), height = Math.min(area.height, Math.max(min.height, Math.round(h + chrome)));
  const cx = at ? at.x + at.width / 2 : area.x + area.width / 2, cy = at ? at.y + at.height / 2 : area.y + area.height / 2;
  const keep = (p, lo, room) => Math.round(Math.max(lo, Math.min(p, lo + room)));
  return { maximize, bounds: { x: keep(cx - width / 2, area.x, area.width - width), y: keep(cy - height / 2, area.y, area.height - height), width, height } };
}

module.exports = { TYPES, FLAG, extOf, kindOf, parse, prefs, wantsSmall, playlistFiles, buildReg, defaultsFrom, videoWindow };
