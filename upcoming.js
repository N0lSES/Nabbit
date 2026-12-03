// Upcoming releases and the watch list (Player → Nabbit Home → Coming soon; main.js: upcoming,
// watch-*). Announced albums, EPs and singles with a release date still ahead, from MusicBrainz's open
// database (https://musicbrainz.org/doc/MusicBrainz_API/Search); and, for the artists you watch, a
// notification when one is announced and again the day it's out.
// Pure helpers here; main.js fetches (MusicBrainz: one request a second).
'use strict';

const API = 'https://musicbrainz.org/ws/2';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');
const phrase = (s) => `"${String(s || '').replace(/[\\"]/g, '\\$&').slice(0, 120)}"`;
const pad = (n) => String(n).padStart(2, '0');
/** A date as MusicBrainz writes it: 2026-12-02. */
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** One search for several artists by name (up to 8). */
function artistSearchUrl(names) {
  const q = names.slice(0, 8).map((n) => `artist:${phrase(n)}`).join(' OR ');
  return `${API}/artist?query=${encodeURIComponent(q)}&fmt=json&limit=100`;
}
/** Each name's artist in a search's answer: the best-scored with that exact name (or an alias of it).
 *  → Map(norm(name) → { id, name }) for the names found. */
function matchArtists(json, names) {
  const out = new Map();
  const list = (json && Array.isArray(json.artists) ? json.artists : []).filter((a) => a && UUID.test(a.id || ''));
  for (const n of names) {
    const k = norm(n);
    if (!k) continue;
    const hits = list.filter((a) => norm(a.name) === k || norm(a['sort-name']) === k || (Array.isArray(a.aliases) && a.aliases.some((x) => norm(x.name) === k)));
    hits.sort((a, b) => (norm(b.name) === k) - (norm(a.name) === k) || Number(b.score || 0) - Number(a.score || 0));
    if (hits[0] && Number(hits[0].score || 0) >= 60) out.set(k, { id: hits[0].id, name: hits[0].name });
  }
  return out;
}
/** Releases by these artists (up to 20 IDs) dated from `from` on (a day, 2026-11-11). */
function releasesUrl(ids, from) {
  const a = ids.filter((x) => UUID.test(x)).slice(0, 20).map((x) => `arid:${x}`).join(' OR ');
  const q = `(${a}) AND date:[${from} TO 2099-12-31] AND NOT status:bootleg`;
  return `${API}/release?query=${encodeURIComponent(q)}&fmt=json&limit=100`;
}
const credit = (ac) => (Array.isArray(ac) ? ac.map((x) => `${x.name || (x.artist && x.artist.name) || ''}${x.joinphrase || ''}`).join('').trim() : '');
/** A MusicBrainz date's day to compare by: 2027 → 2027-12-31 (some day that year), 2027-03 → 2027-03-31. */
function lastDay(d) {
  const s = String(d || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-31`;
  if (/^\d{4}$/.test(s)) return `${s}-12-31`;
  return '';
}
/** What a release-group is: Album, EP, Single (… · Live, · Remix). */
function kindOf(rg) {
  const p = (rg && rg['primary-type']) || 'Release';
  const sec = (rg && Array.isArray(rg['secondary-types']) ? rg['secondary-types'] : []).filter((x) => !/^compilation$/i.test(x));
  return [p, ...sec].join(' · ');
}
/** The releases in a search's answer, one per release group (its earliest date in range), without
 *  compilations and anything dated before `from`. → [{ id, rg, title, artist, artistIds, kind, date,
 *  out, cover }]: out = already released by `today`; soonest first, out ones last-released first. */
function pickReleases(json, { today, from }) {
  const by = new Map();
  for (const r of (json && Array.isArray(json.releases) ? json.releases : [])) {
    const rg = r['release-group'] || {};
    const date = String(r.date || '');
    const day = lastDay(date);
    if (!day || day < from || !r.id) continue;
    if ((rg['secondary-types'] || []).some((x) => /^(compilation|dj-mix)$/i.test(x))) continue;
    const key = rg.id || r.id;
    const had = by.get(key);
    if (had && had.day <= day) continue;
    by.set(key, {
      id: r.id, rg: rg.id || null, title: r.title || rg.title || '', artist: credit(r['artist-credit']),
      artistIds: (r['artist-credit'] || []).map((x) => x.artist && x.artist.id).filter(Boolean),
      kind: kindOf(rg), date, day,
    });
  }
  const out = [...by.values()].map((x) => ({ ...x, out: x.day <= today && /^\d{4}-\d{2}-\d{2}$/.test(x.date) ? true : x.day < today }));
  out.sort((a, b) => (a.out - b.out) || (a.out ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)));
  return out.map(({ day, ...x }) => ({ ...x, cover: x.rg ? `https://coverartarchive.org/release-group/${x.rg}/front-250` : `https://coverartarchive.org/release/${x.id}/front-250` }));
}
/** What's new for the watch list since last time: announced (first seen, not out yet) and out (first
 *  seen out). seen: Set of `${rg|id}:a` and `:o`. → { news: [{ kind: 'announced'|'out', item }], seen } */
function watchNews(items, seen) {
  const next = new Set(seen), news = [];
  for (const it of items) {
    const k = it.rg || it.id;
    if (it.out) {
      if (!next.has(`${k}:o`)) { news.push({ kind: 'out', item: it }); next.add(`${k}:o`); next.add(`${k}:a`); }
    } else if (!next.has(`${k}:a`)) { news.push({ kind: 'announced', item: it }); next.add(`${k}:a`); }
  }
  return { news, seen: next };
}
/** "in 12 days", "tomorrow", "today", "March 2027", "2027" (a date without its day). */
function when(date, today) {
  const s = String(date || '');
  const M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  if (/^\d{4}$/.test(s)) return s;
  if (/^\d{4}-\d{2}$/.test(s)) return `${M[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
  const d = Math.round((Date.parse(`${s}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
  if (!Number.isFinite(d)) return '';
  if (d < 0) return d === -1 ? 'out yesterday' : `out ${-d} days ago`;
  if (d === 0) return 'out today';
  if (d === 1) return 'tomorrow';
  if (d < 14) return `in ${d} days`;
  if (d < 60) return `in ${Math.round(d / 7)} weeks`;
  return `${M[Number(s.slice(5, 7)) - 1].slice(0, 3)} ${Number(s.slice(8, 10))}, ${s.slice(0, 4)}`;
}

module.exports = { API, UUID, norm, isoDay, artistSearchUrl, matchArtists, releasesUrl, lastDay, kindOf, pickReleases, watchNews, when };
