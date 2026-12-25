// Windows Explorer right-click menu ("Nabbit ▸ Open In Trimmer, Compress ▸ …, Convert to ▸ …"), like
// File Converter's. Registered per file type for the current user only (HKCU — no admin rights):
//   HKCU\Software\Classes\SystemFileAssociations\.<ext>\shell\Nabbit
// Each entry runs Nabbit with an action and the file; a running Nabbit picks it up (single instance)
// and runs it in the background with the jobs popup. Pure functions; main.js does the reg import.
// (Windows 11 shows these under "Show more options", like other classic menu entries.)

const chain = require('../../converter/chain');
const openFiles = require('./open-files');

const ROOT = 'HKEY_CURRENT_USER\\Software\\Classes\\SystemFileAssociations';
const VIDEO = ['3gp', '3gpp', 'avi', 'flv', 'm4v', 'mkv', 'mov', 'mp4', 'mpeg', 'mpg', 'ogv', 'ts', 'webm', 'wmv'];
const AUDIO = ['aac', 'aiff', 'ape', 'flac', 'm4a', 'm4b', 'mp3', 'oga', 'ogg', 'opus', 'wav', 'wma'];
const IMAGE = ['avif', 'bmp', 'heic', 'heif', 'jpeg', 'jpg', 'png', 'tif', 'tiff', 'webp'];

const SEPARATOR_ABOVE = 0x20; // CommandFlags: ECF_SEPARATORBEFORE
// Presets listed under Other ▸ (in their group) instead of with the common formats at the top.
const OTHER_PRESET = (p) => String(p.outputType || '').toLowerCase() === 'mid';
const OTHER_FLAT_MAX = 30;
// Preset outputs that count as audio (grouped under Audio ▸ for videos).
const AUDIO_OUT = new Set(['aac', 'aiff', 'flac', 'm4a', 'mid', 'mp3', 'ogg', 'opus', 'wav', 'wma']); // a longer "Other" list gets a submenu per group
const COMPRESS = [
  { arg: 'quality:high', label: 'High quality' },
  { arg: 'quality:medium', label: 'Balanced' },
  { arg: 'quality:low', label: 'Smallest file' },
  { arg: 'target:10', label: 'Fit 10 MB', separator: true },
  { arg: 'target:25', label: 'Fit 25 MB' },
  { arg: 'target:50', label: 'Fit 50 MB' },
  { arg: 'target:100', label: 'Fit 100 MB' },
];

// .reg string value: backslashes and quotes escaped.
const regStr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
// One command-line argument, quoted for Windows.
const q = (s) => `"${String(s).replace(/"/g, '')}"`;

/**
 * The .reg file text that (re)creates the menu.
 * @param {object} o
 * @param {string[]} o.launch   the program and any leading args, e.g. [electron.exe, appDir] in dev
 * @param {string} o.icon       icon for the menu ("C:\…\Nabbit.exe,0" or an .ico path)
 * @param {{name:string, inputTypes:string[]}[]} o.presets  converter presets
 * @param {string[]} [o.previous]  extensions registered before (cleared first)
 */
function buildReg({ launch, icon, presets, previous = [] }) {
  const exts = extensions(presets);
  const lines = ['Windows Registry Editor Version 5.00', ''];
  // Clear the old menu first, so removed presets / file types don't linger (NabbitTrim: an earlier
  // top-level "Open Trimmer" entry).
  for (const ext of new Set([...previous, ...exts])) lines.push(`[-${ROOT}\\.${ext}\\shell\\Nabbit]`, `[-${ROOT}\\.${ext}\\shell\\NabbitTrim]`);
  lines.push('');
  const cmd = (...args) => [...launch.map(q), ...args.map(q), '"%1"'].join(' ');
  const key = (pathParts, values) => {
    lines.push(`[${ROOT}\\${pathParts.join('\\')}]`);
    for (const [k, v] of Object.entries(values)) {
      lines.push(`${k === '' ? '@' : regStr(k)}=${typeof v === 'number' ? `dword:${v.toString(16).padStart(8, '0')}` : regStr(v)}`);
    }
    lines.push('');
  };
  // The "Other" formats: one list split by lines into groups, or a submenu per group when it's long.
  const otherList = (parent, items) => {
    const cats = chain.CATEGORIES.filter((c) => items.some((r) => r.category === c));
    const nested = cats.length > 1 && items.length > OTHER_FLAT_MAX;
    let n = 0;
    cats.forEach((cat, ci) => {
      const list = items.filter((r) => r.category === cat).sort((x, y) => x.label.localeCompare(y.label, 'en', { sensitivity: 'base' }));
      let at = parent;
      if (nested) {
        at = [...parent, 'shell', `g${ci}`];
        key(at, { MUIVerb: cat, SubCommands: '' });
      }
      list.forEach((r, i) => {
        // Flat list: a line before each new group.
        const k = [...at, 'shell', `a${String(nested ? i : n++).padStart(3, '0')}`];
        key(k, { MUIVerb: r.label, ...(!nested && ci > 0 && i === 0 ? { CommandFlags: SEPARATOR_ABOVE } : {}) });
        key([...k, 'command'], { '': cmd(r.arg) });
      });
    });
  };
  for (const ext of exts) {
    const base = [`.${ext}`, 'shell', 'Nabbit'];
    key(base, { MUIVerb: 'Nabbit', Icon: icon, SubCommands: '', MultiSelectModel: 'Player' });
    // Convert to ▸ — the presets that fit this file (the common formats), then "Other ▸" with every other
    // format a chain of presets can reach (converter/chain.js) and the MIDI presets, then "Open in Converter…". Formats a preset
    // already makes aren't repeated under Other. Other is one list split by lines into Video, Audio, Image,
    // Document, Text, Data and Visualise; when that's long, each group gets its own submenu instead.
    // Explorer orders a submenu by key name, so the keys are p### (presets, Audio ▸), q (Other), zopen.
    const forExt = presets.filter((p) => p.inputTypes.includes(ext));
    const made = new Set(forExt.map((p) => String(p.outputType || '').toLowerCase()));
    // Other: chained formats, plus the presets kept out of the top list (MIDI), each as a menu item.
    const asItem = (r) => ({ category: r.category, label: chain.label(r), arg: `--nabbit-chain=${r.id}` });
    const presetItem = (p) => ({ category: 'Audio', label: p.name.replace(/^To /, ''), arg: `--nabbit-convert=${p.name}` });
    const reach = [...chain.routes(presets, ext).filter((r) => !made.has(r.to)).map(asItem), ...forExt.filter(OTHER_PRESET).map(presetItem)];
    const common = forExt.filter((p) => !OTHER_PRESET(p));
    // Videos: the audio formats get their own "Audio ▸" (common ones, then Other ▸ with the rest), in
    // place of the first audio preset, so the top list stays about video.
    const isVideo = VIDEO.includes(ext);
    const isAudioPreset = (p) => AUDIO_OUT.has(String(p.outputType || '').toLowerCase());
    const audioCommon = isVideo ? common.filter(isAudioPreset) : [];
    const audioOther = isVideo ? reach.filter((r) => r.category === 'Audio') : [];
    // Videos: no still-image / document formats under Other (a frame is better saved from the Trimmer,
    // or as a contact sheet / frames ZIP under Visualise). Explorer stops showing a static menu after
    // roughly a hundred entries, and a video's menu was over that.
    const mainOther = isVideo ? reach.filter((r) => !['Audio', 'Image', 'Document'].includes(r.category)) : reach;
    const preset = (parent, p, i) => {
      const k = [...parent, 'shell', `p${String(i).padStart(3, '0')}`];
      key(k, { MUIVerb: p.name.replace(/^To /, '') });
      key([...k, 'command'], { '': cmd(`--nabbit-convert=${p.name}`) });
    };
    if (common.length || reach.length) {
      const conv = [...base, 'shell', 'c3convert'];
      key(conv, { MUIVerb: 'Convert to', SubCommands: '' });
      let i = 0;
      let audioDone = false;
      for (const p of common) {
        if (!audioCommon.includes(p)) { preset(conv, p, i++); continue; }
        if (audioDone) continue;
        audioDone = true;
        const audio = [...conv, 'shell', `p${String(i++).padStart(3, '0')}`];
        key(audio, { MUIVerb: 'Audio', SubCommands: '' });
        audioCommon.forEach((ap, ai) => preset(audio, ap, ai));
        if (audioOther.length) {
          const ao = [...audio, 'shell', 'q'];
          key(ao, { MUIVerb: 'Other', SubCommands: '', CommandFlags: SEPARATOR_ABOVE });
          otherList(ao, audioOther);
        }
      }
      if (mainOther.length) {
        // With no presets for this file there's nothing "common", so the formats go straight in Convert to.
        const other = common.length ? [...conv, 'shell', 'q'] : conv;
        if (common.length) key(other, { MUIVerb: 'Other', SubCommands: '', CommandFlags: SEPARATOR_ABOVE });
        otherList(other, mainOther);
      }
      const more = [...conv, 'shell', 'zopen'];
      key(more, { MUIVerb: 'Open in Converter…', CommandFlags: SEPARATOR_ABOVE });
      key([...more, 'command'], { '': cmd('--nabbit-open=convert') });
    }
    const isAV = VIDEO.includes(ext) || AUDIO.includes(ext);
    // Compress ▸: videos, audio and images (sizes to fit are for videos).
    if (isAV || IMAGE.includes(ext)) {
      const comp = [...base, 'shell', 'c2compress'];
      key(comp, { MUIVerb: 'Compress', SubCommands: '' });
      COMPRESS.filter((c) => VIDEO.includes(ext) || !c.arg.startsWith('target:')).forEach((c, i) => {
        const k = [...comp, 'shell', `c${i}`];
        key(k, { MUIVerb: c.label, ...(c.separator ? { CommandFlags: SEPARATOR_ABOVE } : {}) });
        key([...k, 'command'], { '': cmd(`--nabbit-compress=${c.arg}`) });
      });
      const more = [...comp, 'shell', 'zopen'];
      key(more, { MUIVerb: 'Open in Compressor…', CommandFlags: SEPARATOR_ABOVE });
      key([...more, 'command'], { '': cmd('--nabbit-open=compress') });
    }
    // Order (Explorer sorts a submenu by key name): the player's Play / Play next / Add to queue / Add to
    // playlist…; Separate stems, Search on Soulseek; then Share link, Open In Trimmer, Compress ▸,
    // Convert to ▸. The quick actions come first so the long Convert list can never push them out.
    if (isAV) {
      const one = (k, label, arg, sepAbove) => {
        const at = [...base, 'shell', k];
        key(at, { MUIVerb: label, ...(sepAbove ? { CommandFlags: SEPARATOR_ABOVE } : {}) });
        key([...at, 'command'], { '': cmd(arg) });
      };
      one('a1play', 'Play', '--nabbit-play=now');
      one('a2next', 'Play next', '--nabbit-play=next');
      one('a3queue', 'Add to queue', '--nabbit-play=queue');
      one('a4list', 'Add to playlist…', '--nabbit-play=playlist');
      one('b1stems', 'Separate stems', '--nabbit-stems=split', true);
      one('b2slsk', 'Search on Soulseek', '--nabbit-slsk=search');
    }
    // Share link (copy): for videos (Settings → Share links in Nabbit).
    if (VIDEO.includes(ext)) {
      const sh = [...base, 'shell', 'c0share'];
      key(sh, { MUIVerb: 'Share link (copy)', CommandFlags: SEPARATOR_ABOVE });
      key([...sh, 'command'], { '': cmd('--nabbit-share=link') });
    }
    if (isAV) {
      const trim = [...base, 'shell', 'c1trim'];
      key(trim, { MUIVerb: 'Open In Trimmer', ...(VIDEO.includes(ext) ? {} : { CommandFlags: SEPARATOR_ABOVE }) });
      key([...trim, 'command'], { '': cmd('--nabbit-open=trim') });
    }
  }
  return { text: lines.join('\r\n'), exts };
}

// The .reg file text that removes the menu.
function removeReg(exts) {
  return ['Windows Registry Editor Version 5.00', '', ...exts.flatMap((ext) => [`[-${ROOT}\\.${ext}\\shell\\Nabbit]`, `[-${ROOT}\\.${ext}\\shell\\NabbitTrim]`]), ''].join('\r\n');
}

// File types that get the menu: everything a preset converts, plus video / audio (compress, trim).
function extensions(presets) {
  const set = new Set([...VIDEO, ...AUDIO, ...IMAGE, ...require('../../converter/extra').inputs()]);
  for (const p of presets) for (const t of p.inputTypes || []) if (/^[a-z0-9]{1,10}$/.test(t)) set.add(t);
  return [...set].sort();
}

// Reads an action from a command line: { action, value, file } or null.
//   --nabbit-convert=<preset> | --nabbit-compress=quality:high|target:25 | --nabbit-open=trim|compress|convert | --nabbit-share=link
//   | --nabbit-play=now|next|queue|playlist | --nabbit-stems=split | --nabbit-slsk=search
//   | --nabbit-friend=send (Nabbshot's Send to a friend)
// isFile(path) → true only for files (not folders).
function parseArgs(argv, isFile = () => true) {
  const exists = isFile;
  const flag = argv.find((a) => /^--nabbit-(convert|compress|open|chain|share|play|stems|slsk|friend)=/.test(a));
  // (a file opened with Nabbit, when Settings → Opening files says the full app: start.js)
  if (!flag) { const o = openFiles.parse(argv, exists); return o && o.files.length ? { action: 'play', value: 'now', file: o.files[0] } : null; }
  const [, action, value] = /^--nabbit-(convert|compress|open|chain|share|play|stems|slsk|friend)=(.*)$/.exec(flag);
  // The file: the last argument that is an existing file. (Not "the one after the flag": Chromium
  // moves switches to the front when it passes a command line to the running Nabbit, and in dev the
  // app folder is an argument too — so only real files count.)
  const file = [...argv].reverse().find((a) => !a.startsWith('-') && exists(a));
  if (!file) return null;
  if (action === 'compress') {
    const m = /^(quality):(high|medium|low)$|^(target):(\d{1,5})$/.exec(value);
    if (!m) return null;
    return { action, file, options: m[1] ? { quality: m[2] } : { targetMB: Number(m[4]) } };
  }
  if (action === 'open' && !['trim', 'compress', 'convert'].includes(value)) return null;
  if (action === 'chain' && !/^[a-z0-9]{1,16}$/.test(value)) return null;
  if (action === 'share' && value !== 'link') return null;
  if (action === 'play' && !['now', 'next', 'queue', 'playlist'].includes(value)) return null;
  if (action === 'stems' && value !== 'split') return null;
  if (action === 'slsk' && value !== 'search') return null;
  if (action === 'friend' && value !== 'send') return null;
  return { action, value, file };
}

module.exports = { IMAGE, buildReg, removeReg, extensions, parseArgs, COMPRESS, VIDEO, AUDIO };
