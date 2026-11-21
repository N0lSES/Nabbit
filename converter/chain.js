// "Convert to anything": when no single converter turns a file into the format you want, chain several
// (e.g. DOCX → PDF → PNG, PNG → GIF → WMV, MKV → MP3 → MIDI, CSV → JSON → YAML). The same idea as
// p2r3/convert (find a path through the available converters), built only on Nabbit's own converters:
// the converter presets plus the extra handlers in converter/extra.js (the unusual formats).
// Pure functions; main.js runs the steps.
const extra = require('./extra');

const OFFICE = ['doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp'];
const IMAGE_OUT = ['png', 'jpg', 'webp', 'avif', 'ico'];
const AUDIO_OUT = ['mp3', 'aac', 'ogg', 'flac', 'wav', 'mid', 'm4a', 'opus', 'aiff', 'caf', 'au', 'wv', 'tta', 'ac3', 'eac3', 'mp2', 'mka', 'wma'];
// Formats that carry sound. A video made from a picture has none, so no chain through a picture ends in audio.
const SOUND = new Set([...extra.SOUND_IN, ...AUDIO_OUT.filter((x) => x !== 'mid'), 'flv', 'ts', 'm4v', '3gp', 'mpg', 'wmv']);

const CATEGORY_OF = [
  ['Video', ['mp4', 'mkv', 'mov', 'webm', 'avi', 'ogv', 'flv', 'ts', 'm4v', '3gp', 'mpg', 'wmv', 'gif']],
  ['Audio', AUDIO_OUT],
  ['Image', ['png', 'jpg', 'webp', 'avif', 'ico', 'bmp', 'tiff', 'tga', 'ppm', 'pgm', 'pam', 'pcx', 'sgi', 'ras', 'xwd', 'qoi', 'jp2', 'hdr']],
  ['Document', ['pdf', 'html', 'txt']],
  ['Text', ['srt', 'vtt', 'ass']],
  ['Data', ['json', 'csv', 'tsv', 'yaml', 'xml']],
];
const CATEGORIES = ['Video', 'Audio', 'Image', 'Document', 'Text', 'Data', 'Visualise', 'Other'];
const categoryOf = (ext) => (CATEGORY_OF.find(([, list]) => list.includes(ext)) || ['Other'])[0];

// Edges between formats: one preset per "from → to" (the plain "To Png" over "To Png (paged)"; folder
// presets like "Scale 75%/…" aren't format changes), then extra handlers for pairs no preset covers.
function edges(presets) {
  const best = new Map(); // `${from}>${to}` → edge
  const rank = (p) => (p.name.includes('(') ? 1 : 0);
  for (const p of presets) {
    if (p.name.includes('/')) continue;
    for (const from of p.inputTypes) {
      const key = `${from}>${p.outputType}`;
      const cur = best.get(key);
      if (!cur || rank(p) < cur.rank) best.set(key, { from, to: p.outputType, step: { preset: p.name }, rank: rank(p) });
    }
  }
  for (const h of extra.handlers) {
    if (h.terminal) continue;
    for (const from of h.from) {
      const key = `${from}>${h.to}`;
      if (!best.has(key)) best.set(key, { from, to: h.to, step: { extra: h.id }, needsSound: !!h.needsSound });
    }
  }
  const out = new Map(); // from → [edge]
  for (const e of best.values()) {
    // Documents → images make one file per page: fine as the last step, not to convert further.
    e.multi = (e.from === 'pdf' || OFFICE.includes(e.from)) && IMAGE_OUT.includes(e.to) && !!e.step.preset;
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from).push(e);
  }
  return out;
}

/**
 * Everything `ext` can become, with the shortest chain for each:
 * [{ id, to, label, category, steps: [{ preset } | { extra }], via: [ext…] }], grouped and ordered.
 */
function routes(presets, ext, maxSteps = 3) {
  const graph = edges(presets);
  const reached = new Map([[ext, { path: [], sound: SOUND.has(ext) }]]);
  let frontier = [ext];
  for (let depth = 0; depth < maxSteps && frontier.length; depth++) {
    const next = [];
    for (const node of frontier) {
      const { path, sound } = reached.get(node);
      if (path.length && path[path.length - 1].multi) continue; // can't go on from a step that made several files
      for (const e of graph.get(node) || []) {
        if (reached.has(e.to)) continue;
        if ((AUDIO_OUT.includes(e.to) || e.needsSound) && !sound) continue;
        reached.set(e.to, { path: [...path, e], sound: sound && SOUND.has(e.to) });
        next.push(e.to);
      }
    }
    frontier = next;
  }
  const found = new Map();
  for (const [node, { path }] of reached) {
    if (node !== ext) found.set(node, { id: node, to: node, path, label: labelFor(node) });
  }
  // Special outputs (spectrogram, ASCII art, frames ZIP…): the last step, from any format reached.
  for (const h of extra.handlers.filter((x) => x.terminal)) {
    let bestPath = null;
    for (const [node, { path, sound }] of reached) {
      if (!h.from.includes(node) || (h.needsSound && !sound) || path.length >= maxSteps || (h.direct && node !== ext)) continue;
      if (path.length && path[path.length - 1].multi) continue;
      if (!bestPath || path.length < bestPath.length) bestPath = path;
    }
    if (bestPath) found.set(h.id, { id: h.id, to: h.to, path: [...bestPath, { to: h.to, step: { extra: h.id } }], label: h.label, category: h.category });
  }
  const order = (r) => CATEGORIES.indexOf(r.category);
  return [...found.values()].map((r) => ({
    id: r.id,
    to: r.to,
    label: r.label,
    category: r.category || categoryOf(r.to),
    steps: r.path.map((e) => e.step),
    via: r.path.slice(0, -1).map((e) => e.to),
  })).sort((a, b) => order(a) - order(b) || a.label.localeCompare(b.label));
}

// Extension → its label: an extra handler's ("WavPack"), else the extension ("MP3").
function labelFor(ext) {
  const h = extra.byId.get(ext);
  return h && h.to === ext ? h.label : ext.toUpperCase();
}

const route = (presets, ext, id) => routes(presets, ext).find((r) => r.id === id) || null;

// Menu label: "PNG", or "MP4 (via GIF)" for a chain.
const label = (r) => `${r.label}${r.via.length ? ` (via ${r.via.map((v) => v.toUpperCase()).join(' → ')})` : ''}`;

module.exports = { edges, routes, route, label, categoryOf, CATEGORIES };
