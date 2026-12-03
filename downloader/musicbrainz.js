// Samples (Player → Samples): what a song samples and what samples it, from MusicBrainz's open database
// ("samples material" relationships between recordings, or from a recording to a whole release).
// Written for Nabbit from MusicBrainz's public web service docs (https://musicbrainz.org/doc/MusicBrainz_API).
// Pure helpers here; main.js does the fetching (one request a second, as MusicBrainz asks).
'use strict';

const API = 'https://musicbrainz.org/ws/2';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const norm = (s) => String(s || '').toLowerCase()
  .replace(/\s*[([](?:feat|ft|with|prod)\.?[^)\]]*[)\]]/g, '')
  .replace(/\s*-\s*(?:remaster(?:ed)?|\d{4} remaster).*$/i, '')
  .replace(/\s*[([][^)\]]*(?:remaster|version|edit|mono|stereo)[^)\]]*[)\]]/gi, '')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, 'and').replace(/[^\p{L}\p{N}]+/gu, '');
// Lucene: quote the phrase, escape what would break it.
const phrase = (s) => `"${String(s || '').replace(/[\\"]/g, '\\$&').slice(0, 200)}"`;
const firstArtist = (a) => String(a || '').split(/\s*(?:;|,|&| x | feat\.?| ft\.?| with )\s*/i)[0].trim();

/** The search for a song by its title and artist. */
function searchUrl(artist, title) {
  const a = firstArtist(artist);
  const q = `recording:${phrase(title)}${a ? ` AND artist:${phrase(a)}` : ''}`;
  return `${API}/recording?query=${encodeURIComponent(q)}&fmt=json&limit=15`;
}
/** One recording with its relationships to other recordings and releases. */
function lookupUrl(id) {
  if (!UUID.test(String(id || ''))) throw new Error('Not a MusicBrainz ID');
  return `${API}/recording/${id}?inc=recording-rels+release-rels+artist-credits&fmt=json`;
}
/** A search for several recordings (rid) or releases (reid) by ID, for their artists. */
function idsUrl(kind, ids) {
  const k = kind === 'release' ? 'release' : 'recording', f = k === 'release' ? 'reid' : 'rid';
  const q = ids.filter((x) => UUID.test(x)).slice(0, 25).map((x) => `${f}:${x}`).join(' OR ');
  return `${API}/${k}?query=${encodeURIComponent(q)}&fmt=json&limit=25`;
}
const credit = (ac) => (Array.isArray(ac) ? ac.map((x) => `${x.name || (x.artist && x.artist.name) || ''}${x.joinphrase || ''}`).join('').trim() : '');

/** The recordings that are this song: same title and artist, nearest in length first (up to max).
 *  MusicBrainz often has the same song more than once (one per release), and a sample can be on any. */
function pickRecordings(json, want, max = 3) {
  const list = (json && Array.isArray(json.recordings) ? json.recordings : []);
  const t = norm(want.title), a = norm(firstArtist(want.artist));
  const dur = Number(want.duration) || 0;
  const ok = list.filter((r) => {
    if (Number(r.score) < 70) return false;
    if (norm(r.title) !== t) return false;
    if (a) { const ra = norm(credit(r['artist-credit'])); if (!ra.includes(a) && !a.includes(ra)) return false; }
    if (dur && r.length && Math.abs(r.length / 1000 - dur) > 20) return false;
    return true;
  });
  ok.sort((x, y) => (dur ? Math.abs((x.length || 0) / 1000 - dur) - Math.abs((y.length || 0) / 1000 - dur) : 0) || Number(y.score) - Number(x.score));
  return ok.slice(0, max).map((r) => ({ id: r.id, title: r.title, artist: credit(r['artist-credit']) }));
}

const year = (d) => (/^\d{4}/.test(String(d || '')) ? String(d).slice(0, 4) : '');
/** The samples in a recording's relationships: { samples, sampledBy } (each { kind, id, title, artist,
 *  year, length, parts }). parts: what was sampled, when MusicBrainz says (e.g. "vocals"). */
function sampleRels(json) {
  const out = { samples: [], sampledBy: [] };
  for (const r of (json && Array.isArray(json.relations) ? json.relations : [])) {
    if (String(r.type || '').toLowerCase() !== 'samples material') continue;
    const kind = r['target-type'] === 'release' ? 'release' : r['target-type'] === 'recording' ? 'recording' : null;
    const e = kind && r[kind];
    if (!e || !e.id) continue;
    const item = {
      kind, id: e.id, title: e.title || '', artist: credit(e['artist-credit']),
      year: year(e.date || (e['first-release-date'])), length: kind === 'recording' && e.length ? Math.round(e.length / 1000) : 0,
      parts: (Array.isArray(r.attributes) ? r.attributes : []).filter((x) => x && !/^(additional|guest)$/i.test(x)),
      note: e.disambiguation || '',
    };
    (r.direction === 'backward' ? out.sampledBy : out.samples).push(item);
  }
  return out;
}
/** Several recordings' samples as one list each, without repeats. */
function mergeRels(parts) {
  const out = { samples: [], sampledBy: [] };
  for (const k of ['samples', 'sampledBy']) {
    const seen = new Map();
    for (const p of parts) for (const x of p[k] || []) {
      const key = x.kind === 'recording' && norm(x.title) ? `${norm(x.title)}|${norm(x.artist)}` : x.id;
      const had = seen.get(key) || seen.get(x.id);
      if (had) { for (const q of x.parts) if (!had.parts.includes(q)) had.parts.push(q); if (!had.artist && x.artist) had.artist = x.artist; continue; }
      const c = { ...x, parts: [...x.parts] };
      seen.set(key, c); seen.set(x.id, c);
      out[k].push(c);
    }
  }
  return out;
}
/** Artists (and years) from an ID search (idsUrl) for the items that lack them. */
function fillFrom(items, json) {
  const list = json && (json.recordings || json.releases);
  if (!Array.isArray(list)) return items;
  const by = new Map(list.map((r) => [r.id, r]));
  for (const x of items) {
    const r = by.get(x.id);
    if (!r) continue;
    if (!x.artist) x.artist = credit(r['artist-credit']);
    if (!x.year) x.year = year(r['first-release-date'] || r.date);
    if (!x.length && r.length) x.length = Math.round(r.length / 1000);
  }
  return items;
}
/** A recording ID from a file's tags (Picard and others write it), or null. */
function idFromTags(tags) {
  for (const [k, v] of Object.entries(tags || {})) {
    if (/^musicbrainz[ _]?(track[ _]?id|recording[ _]?id)$/i.test(k) && UUID.test(String(v).trim())) return String(v).trim().toLowerCase();
  }
  return null;
}

module.exports = { API, UUID, norm, searchUrl, lookupUrl, idsUrl, credit, pickRecordings, sampleRels, mergeRels, fillFrom, idFromTags };
