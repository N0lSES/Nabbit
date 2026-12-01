// Where Nabbit saves what it makes: its own folders inside your Music, Videos and Documents folders,
// by what the result is (a song, a video, anything else) and what made it.
//
//   Music\Nabbit\     Music (downloads) · Masters · Stems · Converted · Trimmed · Compressed · Pitch and Tempo
//   Videos\Nabbit\    Videos (downloads) · Converted · Trimmed · Compressed · Frames
//   Documents\Nabbit\ Misc (pictures, documents, data: everything else)
//
// Or one Nabbit folder you choose (Settings → Where results go), with the same folders inside:
//
//   <yours>\Nabbit\Music\   Downloads · Masters · Stems · Converted · Trimmed · Compressed · Pitch and Tempo
//   <yours>\Nabbit\Videos\  Downloads · Converted · Trimmed · Compressed · Frames
//   <yours>\Nabbit\Misc\
//
// Or "next to the original": beside the file it came from, no folder (downloads have no original,
// so they still go to Nabbit's folders). Pure functions; main.js passes the Windows folders and
// creates the ones it uses.
'use strict';
const path = require('path');

const VIDEO = ['3gp', '3gpp', 'avi', 'flv', 'm2ts', 'm4v', 'mkv', 'mov', 'mp4', 'mpeg', 'mpg', 'mts', 'ogv', 'ts', 'webm', 'wmv'];
const AUDIO = ['aac', 'ac3', 'aif', 'aiff', 'alac', 'ape', 'au', 'caf', 'eac3', 'flac', 'm4a', 'm4b', 'mid', 'midi', 'mka', 'mp2', 'mp3', 'oga', 'ogg', 'opus', 'tta', 'wav', 'wma', 'wv'];
/** 'audio' | 'video' | 'other', from a file name or an extension. */
function kindOf(fileOrExt) {
  const e = String(fileOrExt).toLowerCase().replace(/^.*\./, '');
  return VIDEO.includes(e) ? 'video' : AUDIO.includes(e) ? 'audio' : 'other';
}
// The folders, by kind and by what made the result.
const MUSIC = { download: 'Music', master: 'Masters', stems: 'Stems', convert: 'Converted', trim: 'Trimmed', compress: 'Compressed', pitch: 'Pitch and Tempo' };
const VIDEOS = { download: 'Videos', convert: 'Converted', trim: 'Trimmed', compress: 'Compressed', frame: 'Frames' };
/**
 * The folder for a result. homes: { music, videos, documents } (Windows' own folders).
 * kind: 'audio' | 'video' | 'other' (the result's); purpose: 'download' | 'convert' | 'trim' |
 * 'compress' | 'master' | 'stems' | 'pitch' | 'frame'.
 */
// root: the one folder you chose (its Nabbit folder holds Music, Videos and Misc), or none for
// Windows' own folders. In your folder, downloads are "Downloads" (not Music\Music).
function bases(homes, root) {
  if (root) {
    const n = path.join(root, 'Nabbit');
    return { music: path.join(n, 'Music'), videos: path.join(n, 'Videos'), misc: path.join(n, 'Misc'), groups: ['Music', 'Videos', 'Misc'], dl: 'Downloads' };
  }
  return { music: path.join(homes.music, 'Nabbit'), videos: path.join(homes.videos, 'Nabbit'), misc: path.join(homes.documents, 'Nabbit', 'Misc'), groups: ['Music', 'Videos', 'Documents'], dl: null };
}
const sub = (names, purpose, dl) => (purpose === 'download' && dl ? dl : names[purpose]);
function folderFor(homes, kind, purpose, root) {
  const b = bases(homes, root);
  if (kind === 'audio' || purpose === 'master' || purpose === 'stems' || purpose === 'pitch') {
    return path.join(b.music, sub(MUSIC, purpose, b.dl) || MUSIC.convert);
  }
  if (kind === 'video' || purpose === 'frame') return path.join(b.videos, sub(VIDEOS, purpose, b.dl) || VIDEOS.convert);
  return b.misc;
}
/** Every folder (for Settings and for making them): [{ group, label, dir }]. */
function all(homes, root) {
  const b = bases(homes, root);
  const list = (names, base, group) => Object.entries(names).map(([k, n]) => {
    const label = sub(names, k, b.dl);
    return { group, label, dir: path.join(base, label) };
  });
  return [
    ...list(MUSIC, b.music, b.groups[0]),
    ...list(VIDEOS, b.videos, b.groups[1]),
    { group: b.groups[2], label: 'Misc', dir: b.misc },
  ];
}
/** The three ways: Windows' folders ('nabbit'), one folder you chose ('folder'), next to the original ('beside'). */
const LAYOUTS = ['nabbit', 'folder', 'beside'];
/** The root that applies (only in 'folder', and only once one is chosen). */
const rootFor = (layout, root) => (layout === 'folder' && root ? root : '');
/**
 * Where a result goes: the Nabbit folders, your one folder, or the original's folder.
 * o: { homes, layout: 'nabbit' | 'folder' | 'beside', root (for 'folder'), input (the original),
 *      result (its file name or extension), purpose }
 */
function outDir({ homes, layout = 'nabbit', root, input, result, purpose }) {
  if (layout === 'beside' && input) return path.dirname(input);
  return folderFor(homes, kindOf(result || input || ''), purpose, rootFor(layout, root));
}
/** A converter preset's output template pointed at dir (only when it saves to the input's folder). */
function retarget(template, dir) {
  const t = String(template || '(p)(f)');
  if (!/^\((p|path)\)/.test(t)) return t; // your own folder: kept
  return t.replace(/^\((p|path)\)/, dir.endsWith(path.sep) ? dir : dir + path.sep);
}
module.exports = { kindOf, folderFor, all, outDir, retarget, rootFor, LAYOUTS, MUSIC, VIDEOS };
