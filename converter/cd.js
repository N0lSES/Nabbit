// Audio CD tracks (.cda): Windows shows each track of an audio CD as a small "TrackNN.cda" file; the
// sound itself is read from the drive (cd-audio.ps1), as File Converter's ConversionJob_ExtractCDA does.
// Nabbit also works out the disc's MusicBrainz ID from its table of contents, so tracks are named and
// tagged (title, artist, album, track number, cover) when MusicBrainz knows the CD.
const crypto = require('crypto');

// "D:\Track03.cda" → { drive: 'D', track: 3 } (the number at the end of the name, whatever the language).
function cdaTrack(file) {
  const m = /^([a-z]):[\\/](?:.*[\\/])?[^\\/]*?(\d+)\.cda$/i.exec(String(file || ''));
  return m ? { drive: m[1].toUpperCase(), track: parseInt(m[2], 10) } : null;
}

// The MusicBrainz disc ID: SHA-1 of the first and last track numbers and 100 sector offsets (lead-out
// first; each offset counts the 2-second lead-in, 150 sectors), in MusicBrainz's base64 alphabet.
// https://musicbrainz.org/doc/Disc_ID_Calculation
function discId(toc) {
  const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
  const offs = new Array(100).fill(0);
  offs[0] = toc.leadout + 150;
  for (const t of toc.tracks) if (t.n >= 1 && t.n <= 99) offs[t.n] = t.lba + 150;
  // (An Enhanced CD's data track isn't part of the ID: the last sound track ends 11400 sectors earlier.)
  let last = toc.last;
  const lastTrack = toc.tracks.find((t) => t.n === toc.last);
  if (lastTrack && lastTrack.audio === false && toc.tracks.length > 1) {
    offs[0] = lastTrack.lba + 150 - 11400;
    offs[toc.last] = 0;
    last = toc.last - 1;
  }
  const s = hex(toc.first, 2) + hex(last, 2) + offs.map((o) => hex(o, 8)).join('');
  return crypto.createHash('sha1').update(s, 'ascii').digest('base64').replace(/\+/g, '.').replace(/\//g, '_').replace(/=/g, '-');
}

// MusicBrainz's "toc" (first, last, lead-out and track offsets): finds releases with nearly the same
// track lengths when nobody has added this exact disc yet.
function tocParam(toc) {
  const audio = toc.tracks.filter((t) => t.audio !== false);
  const lead = audio.length < toc.tracks.length && audio.length ? toc.tracks[audio.length].lba + 150 - 11400 : toc.leadout + 150;
  return [toc.first, toc.first + audio.length - 1, lead, ...audio.map((t) => t.lba + 150)].join('+');
}

const credit = (ac) => (Array.isArray(ac) ? ac.map((a) => `${a.name || (a.artist && a.artist.name) || ''}${a.joinphrase || ''}`).join('').trim() : '');

// From MusicBrainz's answer (ws/2/discid/<id>?inc=artist-credits+recordings): the release and the
// medium that is this disc. Prefers a medium that has this exact disc ID, then one with as many tracks.
function pickRelease(json, id, trackCount) {
  const releases = (json && json.releases) || [];
  let best = null;
  for (const r of releases) {
    for (const m of r.media || []) {
      const exact = (m.discs || []).some((d) => d.id === id);
      const fits = Number(m['track-count'] || (m.tracks || []).length) === trackCount;
      const score = exact ? 2 : fits ? 1 : 0;
      if (score && (!best || score > best.score)) best = { score, r, m };
    }
  }
  if (!best) return null;
  const { r, m } = best;
  const albumArtist = credit(r['artist-credit']);
  return {
    releaseId: r.id,
    album: r.title || '',
    albumArtist,
    date: r.date || '',
    disc: Number(m.position) || 1,
    discs: (r.media || []).length || 1,
    total: (m.tracks || []).length,
    exact: best.score === 2,
    tracks: (m.tracks || []).map((t) => ({ n: Number(t.position) || 0, title: t.title || (t.recording && t.recording.title) || '', artist: credit(t['artist-credit']) || albumArtist })),
  };
}

// A file name Windows accepts.
const safeName = (s) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 150);

// What one track is called and tagged with (null: MusicBrainz doesn't know the disc).
function trackInfo(rel, n) {
  if (!rel) return null;
  const t = rel.tracks.find((x) => x.n === n);
  if (!t || !t.title) return null;
  return {
    name: safeName(`${String(n).padStart(2, '0')} ${t.title}`),
    tags: {
      title: t.title, artist: t.artist, album: rel.album, album_artist: rel.albumArtist,
      track: `${n}/${rel.total}`, ...(rel.discs > 1 ? { disc: `${rel.disc}/${rel.discs}` } : {}),
      ...(rel.date ? { date: rel.date } : {}), MUSICBRAINZ_ALBUMID: rel.releaseId,
    },
  };
}

module.exports = { cdaTrack, discId, tocParam, pickRelease, trackInfo, safeName };
