// Is this file (or this title on your server) that film or show? By name and year, for Movies & TV: used by the
// window (src/movies-tv.js) for your own files, and by movies-tv.js for what a server hasn't matched itself.
// "Rocky II (1979)" is "Rocky 2", "Amélie" is "Amelie", "Spider-Man" is "Spider Man", "The Office (US)" is "The Office".
(function (root) {
  const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
  const WORDS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', i: '1' };
  /** A title as it's compared: no case, accents, punctuation or leading article; numbers as digits. */
  function norm(s) {
    const t = String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFKC').toLowerCase().replace(/&/g, ' and ').replace(/['’`´]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
    const out = t.map((w, i) => { const part = /^(part|chapter|volume|vol|episode)$/.test(t[i - 1] || ''); return i && ROMAN[w] && (part || i === t.length - 1 || w.length > 1) ? ROMAN[w] : part && WORDS[w] ? WORDS[w] : w === 'vol' ? 'volume' : w === 'pt' ? 'part' : w; });
    if (out.length > 1 && /^(the|a|an)$/.test(out[0])) out.shift();
    return out.join(' ');
  }
  /** "The Office (US)", "Battlestar Galactica (2003)" → { title, year } without what's in the brackets at its end. */
  function split(s) {
    let title = String(s || '').trim(), year = 0;
    for (let m; (m = /^(.{2,}?)[\s._-]*[([]((?:19|20)\d\d|[A-Z]{2,3})[)\]]$/.exec(title));) { title = m[1]; if (/\d/.test(m[2])) year = Number(m[2]); }
    return { title, year };
  }
  // The part before a subtitle: "Dune: Part One" → "Dune".
  const main = (s) => String(s || '').split(/\s*[:–—]\s+|\s+-\s+/)[0];
  const near = (a, b) => !a || !b || Math.abs(a - b) <= 1;

  /** Things with a name and a year, ready to be looked through. items: [{ title, year, … }] */
  function index(items) {
    const exact = new Map(), byYear = new Map();
    for (const it of items) {
      const s = split(it.title), n = norm(s.title), e = { it, n, year: Number(it.year) || s.year || 0, main: norm(main(s.title)) };
      if (!n) continue;
      if (!exact.has(n)) exact.set(n, []);
      exact.get(n).push(e);
      if (e.year) { if (!byYear.has(e.year)) byYear.set(e.year, []); byYear.get(e.year).push(e); }
    }
    return { exact, byYear };
  }
  /** The one that's this title (names: its title, and its original one): the same name first, the nearest year of
   *  those; else, only from the very same year, one with or without its subtitle. Or null. */
  function find(ix, names, year) {
    year = Number(year) || 0;
    const want = [...new Set((Array.isArray(names) ? names : [names]).filter(Boolean))].map((x) => { const s = split(x); return { n: norm(s.title), main: norm(main(s.title)) }; }).filter((x) => x.n);
    for (const w of want) {
      const hit = (ix.exact.get(w.n) || []).filter((e) => near(e.year, year)).sort((a, b) => Math.abs((a.year || year) - year) - Math.abs((b.year || year) - year))[0];
      if (hit) return hit.it;
    }
    if (!year) return null;
    for (const w of want) {
      const hit = (ix.byYear.get(year) || []).find((e) => {
        const [s, l] = e.n.length < w.n.length ? [e.n, w.n] : [w.n, e.n];
        return s.length >= 4 && (l.startsWith(`${s} `) || (e.main === w.main && e.main.length >= 4 && (e.n === e.main || w.n === w.main)));
      });
      if (hit) return hit.it;
    }
    return null;
  }
  const api = { norm, split, index, find };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TitleMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
