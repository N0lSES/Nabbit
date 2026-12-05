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
};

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
  if (o.delay && (batch || !o.delayBatchOnly)) {
    out.push('--sleep-interval', String(o.delayMin), '--max-sleep-interval', String(o.delayMax));
    if (o.delayReq > 0) out.push('--sleep-requests', String(o.delayReq));
  }
  return out;
}

// A YouTube link to a video that's also in a playlist ("watch?v=…&list=…").
const videoInPlaylist = (url) => /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/watch\?|youtu\.be\/)/i.test(String(url)) && /[?&]list=[\w-]+/.test(String(url)) && /(?:[?&]v=|youtu\.be\/)[\w-]{6,}/.test(String(url));

module.exports = { SB_CATS, SB_MARK_ONLY, DEFAULTS, normalize, args, videoInPlaylist };
