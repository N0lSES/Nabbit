// Settings → Video Downloader: SponsorBlock, chapters and pauses between downloads, turned into
// yt-dlp options for every video download (one link, Batch, the browser extension's quick downloads).
// https://github.com/yt-dlp/yt-dlp#sponsorblock-options and #workarounds (--sleep-*)

// SponsorBlock's categories (yt-dlp's names), in the order they're shown.
const SB_CATS = [
  ['sponsor', 'Sponsor'], ['intro', 'Intro'], ['outro', 'Outro'], ['interaction', 'Like/subscribe reminder'],
  ['selfpromo', 'Self-promotion'], ['music_offtopic', 'Non-music part (music videos)'], ['preview', 'Preview/recap'],
  ['filler', 'Filler/tangent'], ['hook', 'Hook/greeting'], ['poi_highlight', 'Highlight'], ['chapter', 'Chapter titles'],
];
// (A highlight is a moment and chapter titles are names: they can be marked, never cut.)
const SB_MARK_ONLY = ['poi_highlight', 'chapter'];

const DEFAULTS = {
  preferVideo: true, // a link to a video in a playlist: the video (else, in Batch, the whole playlist)
  chapters: true, // the video's chapters in the file
  sb: false, sbMode: 'remove', sbSet: 'default', sbCats: ['sponsor', 'selfpromo', 'interaction'],
  delay: false, delayBatchOnly: true, delayMin: 10, delayMax: 20, delayReq: 1,
  clipboard: 'suggest', // a link copied elsewhere: offered in the Video Downloader (off | suggest | paste)
  subs: false, subsLangs: 'en', subsAuto: true, // the video's subtitles put in the file (and YouTube's own captions when it has none)
};

// Subtitle languages as typed ("en, es", "all"): yt-dlp's --sub-langs ("en.*,es.*", "all").
function langs(v) {
  const a = String(v == null ? 'en' : v).toLowerCase().split(/[\s,;]+/).map((x) => x.replace(/[^a-z-]/g, '')).filter(Boolean);
  return a.includes('all') ? 'all' : [...new Set(a)].slice(0, 8).join(', ') || 'en';
}
const subLangsArg = (l) => (l === 'all' ? 'all,-live_chat' : l.split(', ').map((x) => `${x}.*`).join(','));
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

// What's saved in settings.json (videoDl), cleaned.
function normalize(s = {}) {
  const o = { ...DEFAULTS, ...(s && typeof s === 'object' ? s : {}) };
  const sbMode = o.sbMode === 'mark' ? 'mark' : 'remove';
  const known = SB_CATS.map(([k]) => k);
  const cats = [...new Set((Array.isArray(o.sbCats) ? o.sbCats : []).filter((c) => known.includes(c)))];
  const delayMin = int(o.delayMin, 1, 3600, DEFAULTS.delayMin);
  return {
    preferVideo: o.preferVideo !== false,
    chapters: o.chapters !== false,
    sb: o.sb === true, sbMode, sbSet: ['default', 'all', 'custom'].includes(o.sbSet) ? o.sbSet : 'default', sbCats: cats,
    delay: o.delay === true, delayBatchOnly: o.delayBatchOnly !== false,
    delayMin, delayMax: Math.max(delayMin, int(o.delayMax, 1, 3600, DEFAULTS.delayMax)), delayReq: int(o.delayReq, 0, 60, DEFAULTS.delayReq),
    clipboard: ['off', 'suggest', 'paste'].includes(o.clipboard) ? o.clipboard : 'suggest',
    subs: o.subs === true, subsLangs: langs(o.subsLangs), subsAuto: o.subsAuto !== false,
  };
}

// What was ticked for this one download, over the settings: only these three, only yes or no.
function override(settings, over) {
  const o = { ...normalize(settings) };
  for (const k of ['subs', 'chapters', 'sb']) if (over && typeof over[k] === 'boolean') o[k] = over[k];
  return o;
}

// "Only a part": { from, to } in seconds (to: null for the end), or null when it isn't one.
function section(s) {
  if (!s || typeof s !== 'object') return null;
  const from = Number(s.from), to = s.to == null ? null : Number(s.to);
  if (!Number.isFinite(from) || from < 0 || from > 1e6 || (to !== null && (!Number.isFinite(to) || to > 1e6 || to - from < 0.5))) return null;
  if (!from && to === null) return null;
  const clock = (t) => { const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = String(Math.floor(t % 60)).padStart(2, '0'); return h ? `${h}.${String(m).padStart(2, '0')}.${x}` : `${m}.${x}`; };
  return {
    from, to, length: to === null ? 0 : to - from,
    name: ` (${clock(from)} to ${to === null ? 'end' : clock(to)})`, // (its own file: never mistaken for the whole video)
    args: ['--download-sections', `*${from}-${to === null ? 'inf' : to}`, '--force-keyframes-at-cuts'],
  };
}

// yt-dlp options for one video download. batch: part of a Batch (or a playlist).
function args(settings, { batch = false } = {}) {
  const o = normalize(settings);
  const out = [];
  if (o.sb) {
    let cats = o.sbSet === 'custom' ? o.sbCats : [o.sbSet];
    if (o.sbMode === 'remove' && o.sbSet === 'custom') cats = cats.filter((c) => !SB_MARK_ONLY.includes(c));
    if (cats.length) out.push(o.sbMode === 'remove' ? '--sponsorblock-remove' : '--sponsorblock-mark', cats.join(','));
  }
  // Marked segments are chapters: they need chapters in the file.
  if (o.chapters || (o.sb && o.sbMode === 'mark')) out.push('--embed-chapters');
  // Subtitles: the ones the video has, in your languages (YouTube's automatic captions when it has none
  // of them), put into the file; ones that don't fit its container are left beside it.
  if (o.subs) {
    out.push('--write-subs', '--sub-langs', subLangsArg(o.subsLangs), '--embed-subs', '--convert-subs', 'srt');
    if (o.subsAuto) out.push('--write-auto-subs');
  }
  if (o.delay && (batch || !o.delayBatchOnly)) {
    out.push('--sleep-interval', String(o.delayMin), '--max-sleep-interval', String(o.delayMax));
    if (o.delayReq > 0) out.push('--sleep-requests', String(o.delayReq));
  }
  return out;
}

// A YouTube link to a video that's also in a playlist ("watch?v=…&list=…").
const videoInPlaylist = (url) => /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/watch\?|youtu\.be\/)/i.test(String(url)) && /[?&]list=[\w-]+/.test(String(url)) && /(?:[?&]v=|youtu\.be\/)[\w-]{6,}/.test(String(url));

module.exports = { SB_CATS, SB_MARK_ONLY, DEFAULTS, normalize, args, override, section, videoInPlaylist, langs };
