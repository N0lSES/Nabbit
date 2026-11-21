// Turns yt-dlp's JSON (yt-dlp -J) plus optional Return YouTube Dislike votes into the fields
// the Downloader card shows. Pure functions, so they can be unit-tested without a network.

const { parseFormats } = require('./formats');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// YouTube video ID from yt-dlp's JSON (only for YouTube, which is all Return YouTube Dislike covers).
function youtubeId(json) {
  if (!json || !/^youtube$/i.test(json.extractor_key || '')) return null;
  return /^[A-Za-z0-9_-]{11}$/.test(json.id || '') ? json.id : null;
}

// 1234 -> "1.2K", 1234567 -> "1.2M"
function compactNumber(n) {
  if (n == null || !Number.isFinite(Number(n))) return null;
  n = Number(n);
  const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [v, s] of units) {
    if (Math.abs(n) >= v) return `${(n / v).toFixed(n / v < 10 ? 1 : 0).replace(/\.0$/, '')}${s}`;
  }
  return String(Math.round(n));
}

// 3725 -> "1:02:05", 65 -> "1:05"
function formatDuration(sec) {
  if (sec == null || !Number.isFinite(Number(sec))) return null;
  sec = Math.round(Number(sec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// Upload date as "Mon DD, YYYY", e.g. "Nov 17, 2026". Uses upload_date (YYYYMMDD), then timestamp.
function formatDate(json) {
  let y;
  let mo;
  let d;
  const ud = String(json.upload_date || json.release_date || '');
  if (/^\d{8}$/.test(ud)) {
    [y, mo, d] = [ud.slice(0, 4), parseInt(ud.slice(4, 6), 10) - 1, ud.slice(6, 8)];
  } else {
    const ts = json.timestamp || json.release_timestamp;
    if (!ts) return null;
    const date = new Date(ts * 1000);
    [y, mo, d] = [date.getUTCFullYear(), date.getUTCMonth(), String(date.getUTCDate()).padStart(2, '0')];
  }
  return `${MONTHS[mo]} ${d}, ${y}`;
}

// kbps -> "4.5 Mbps" / "320 kbps"
function formatBitrate(kbps) {
  if (!kbps || !Number.isFinite(Number(kbps))) return null;
  kbps = Number(kbps);
  return kbps >= 1000 ? `${(kbps / 1000).toFixed(1).replace(/\.0$/, '')} Mbps` : `${Math.round(kbps)} kbps`;
}

// Picks the video stream yt-dlp selected (top level, or the video part of a merged download).
function videoStream(json) {
  const parts = json.requested_formats || [];
  const video = parts.find((f) => f.vcodec && f.vcodec !== 'none') || {};
  return {
    width: json.width || video.width,
    height: json.height || video.height,
    fps: json.fps || video.fps,
    // Total bitrate: top-level tbr, else the sum of the merged parts.
    tbr: json.tbr || parts.reduce((sum, f) => sum + (f.tbr || 0), 0) || null,
  };
}

// The best thumbnail: yt-dlp's own pick, else the widest https one.
function bestThumbnail(json) {
  const list = (json.thumbnails || []).filter((t) => /^https:\/\//.test(t.url || ''));
  const widest = list.slice().sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0) || (b.preference || 0) - (a.preference || 0))[0];
  if (/^https:\/\//.test(json.thumbnail || '')) return json.thumbnail;
  return widest ? widest.url : null;
}

// Thumbnail sizes offered for download: unique size + format, largest first, max 8.
function thumbnailOptions(json) {
  const seen = new Set();
  const list = [];
  for (const t of json.thumbnails || []) {
    if (!/^https:\/\//.test(t.url || '')) continue;
    let { width, height } = t;
    if ((!width || !height) && /^\d+x\d+$/.test(t.resolution || '')) [width, height] = t.resolution.split('x').map(Number);
    if (!width || !height) continue;
    const ext = (t.url.split('?')[0].match(/\.(jpe?g|webp|png|avif)$/i) || [, 'jpg'])[1].toLowerCase().replace('jpeg', 'jpg');
    const key = `${width}x${height}.${ext}`;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ url: t.url, width, height, ext, pref: t.preference || 0 });
  }
  list.sort((a, b) => b.width * b.height - a.width * a.height || (a.ext === 'jpg' ? -1 : 1) - (b.ext === 'jpg' ? -1 : 1) || b.pref - a.pref);
  const options = list.slice(0, 8).map(({ url, width, height, ext }) => ({ url, width, height, ext, label: `${width}x${height}` }));
  // Sites that don't report sizes: offer the main thumbnail as "Original".
  if (!options.length) {
    const best = bestThumbnail(json);
    if (best) options.push({ url: best, width: null, height: null, ext: null, label: 'Original' });
  }
  return options;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function buildInfo(json, votes = null) {
  const v = videoStream(json);
  const webpageUrl = /^https?:\/\//.test(json.webpage_url || '') ? json.webpage_url : json.original_url;
  return {
    title: json.title || json.fulltitle || 'Untitled',
    uploader: json.uploader || json.channel || json.creator || null,
    // Music fields (sites like YouTube Music / SoundCloud / Bandcamp provide these)
    artist: json.artist || (Array.isArray(json.artists) ? json.artists.join(', ') : null) || json.creator || null,
    album: json.album || null,
    track: json.track || null,
    uploaderUrl: /^https?:\/\//.test(json.uploader_url || json.channel_url || '') ? (json.uploader_url || json.channel_url) : null,
    thumbnail: bestThumbnail(json),
    thumbnails: thumbnailOptions(json),
    formats: parseFormats(json),
    isLive: !!json.is_live,
    duration: formatDuration(json.duration),
    views: compactNumber(json.view_count ?? votes?.viewCount),
    viewsExact: json.view_count ?? votes?.viewCount ?? null,
    likes: compactNumber(json.like_count ?? votes?.likes),
    likesExact: json.like_count ?? votes?.likes ?? null,
    dislikes: votes ? compactNumber(votes.dislikes) : compactNumber(json.dislike_count),
    dislikesExact: votes ? votes.dislikes : json.dislike_count ?? null,
    dislikesFromRyd: !!votes,
    date: formatDate(json),
    resolution: v.width && v.height ? `${v.width}x${v.height}` : null,
    fps: v.fps ? `${Math.round(v.fps * 100) / 100} fps` : null,
    bitrate: formatBitrate(v.tbr),
    site: json.extractor_key || json.extractor || null,
    domain: json.webpage_url_domain || hostOf(webpageUrl),
    webpageUrl,
  };
}

module.exports = { buildInfo, thumbnailOptions, youtubeId, compactNumber, formatDuration, formatDate, formatBitrate };
