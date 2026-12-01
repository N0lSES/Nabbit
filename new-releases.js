// New releases from your artists (Player → Nabbit Home): from their YouTube Music pages, the albums,
// EPs and singles out this year (and, early in the year, last year too), newest first.
// pick(pages, { year, month, max }) — pages: [{ name, weight, sections }] (an artist page each, as
// downloader/ytmusic.js parseArtist reads it, plus how much you listen to them) → [{ type: 'albums',
// kind, title, artist, artistLinks, year, url, thumbnail }].

/** The years that count as new: this one, and last year's too in January–March. */
function newYears(year, month) { return month < 3 ? [year, year - 1] : [year]; }

function pick(pages, { year = new Date().getFullYear(), month = new Date().getMonth(), max = 24 } = {}) {
  const want = new Set(newYears(year, month).map(String));
  const seen = new Set(), out = [];
  (pages || []).forEach((p, order) => {
    if (!p || !Array.isArray(p.sections)) return;
    for (const sec of p.sections) {
      if (sec.kind !== 'tiles') continue;
      for (const it of sec.items || []) {
        if (!it || it.type !== 'albums' || !it.url || !want.has(String(it.year || ''))) continue;
        if (seen.has(it.url)) continue;
        seen.add(it.url);
        out.push({
          type: 'albums', kind: it.kind || 'Album', title: it.title, artist: it.artist || p.name || '',
          artistLinks: it.artistLinks && it.artistLinks.length ? it.artistLinks : p.url ? [{ name: p.name, url: p.url }] : [],
          year: it.year, url: it.url, thumbnail: it.thumbnail || null, weight: Number(p.weight) || 0, order,
        });
      }
    }
  });
  // Newest year first; then the artists you play most; albums before singles at the same.
  const rank = (k) => (/album/i.test(k) ? 0 : /ep/i.test(k) ? 1 : 2);
  out.sort((a, b) => Number(b.year) - Number(a.year) || b.weight - a.weight || a.order - b.order || rank(a.kind) - rank(b.kind));
  return out.slice(0, max).map(({ weight, order, ...x }) => x);
}

module.exports = { pick, newYears };
