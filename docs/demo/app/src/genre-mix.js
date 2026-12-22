// Genre mixes (Nabbit Home → Genre mixes): your songs grouped by genre — the genre tags tidied into
// families ("Alt Rock", "Indie rock" and "Grunge" are all Rock; "Trap" and "Rap" are Hip-Hop) — one mix
// per genre you have enough of, plus decade mixes of them ("90s Hip-Hop") where a decade stands out.
// Each mix leans to what you love and play, shuffled fresh each day. Pure (tested in test/genre-mix.test.js).
(function (root) {
  // Families, checked in order (the first that matches wins): [name, words that mean it].
  const FAMILIES = [
    ['K-Pop', /\b(k-?pop|j-?pop|c-?pop)\b/],
    ['Lo-Fi', /\blo-?fi\b|\bchillhop\b/],
    ['Hip-Hop', /\bhip[\s-]?hop|\brap\b|\btrap\b|drill|grime|boom[\s-]?bap|phonk|g-?funk/],
    ['Metal', /\bmetal|metalcore|deathcore|djent|thrash|grindcore|doom\b/],
    ['Punk', /\bpunk|hardcore|emo\b|screamo|pop-punk/],
    ['Pop', /dance-?pop|synth-?pop|electro-?pop|teen pop/],
    ['R&B & Soul', /\br\s?&\s?b\b|\brnb\b|rhythm and blues|\bsoul\b|neo-?soul|motown/],
    ['Electronic', /electro|\bedm\b|house|techno|trance|dubstep|drum (and|&|n) bass|\bdnb\b|jungle|garage|breakbeat|bass music|future bass|hardstyle|synthwave|idm|dance\b/],
    ['Ambient & Chill', /\bambient|chill|downtempo|new age|meditation|sleep\b/],
    ['Jazz', /\bjazz|bebop|swing|big band|bossa\b/],
    ['Blues', /\bblues\b/],
    ['Classical', /classical|orchestra|symphon|baroque|opera|piano solo|chamber/],
    ['Soundtrack', /soundtrack|\bost\b|score|video game|game music|anime/],
    ['Country', /\bcountry|bluegrass|americana|honky/],
    ['Folk & Acoustic', /\bfolk|acoustic|singer[\s-]?songwriter/],
    ['Latin', /latin|reggaet[oó]n|salsa|bachata|cumbia|\bsamba|\bmpb\b|corrido|banda\b/],
    ['Reggae', /reggae|dancehall|\bska\b|\bdub\b/],
    ['Funk & Disco', /\bfunk\b|disco|boogie/],
    ['Indie & Alternative', /\bindie|alternative|\balt\b|shoegaze|dream pop|post-punk|new wave/],
    ['Rock', /\brock|grunge|britpop|garage rock|psychedelic/],
    ['Pop', /\bpop\b|dance-pop|synth-?pop|electropop|teen pop|\bkpop/],
  ];
  /** A song's genre tag → its family (or '' when it isn't one we know). */
  function family(tag) {
    const g = String(tag || '').toLowerCase().replace(/[_]/g, ' ');
    if (!g.trim()) return '';
    for (const [name, re] of FAMILIES) if (re.test(g)) return name;
    return '';
  }
  // A day number, so a mix stays the same all day and changes tomorrow.
  function seeded(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); }
  function shuffle(a, rnd) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const firstArtist = (s) => String(s || '').split(/\s*(?:,|;|\/|&|\+| x | feat\.?| ft\.?| with )\s*/i)[0].trim();
  const decadeOf = (y) => { y = Number(y) || 0; return y >= 1950 && y <= 2100 ? Math.floor(y / 10) * 10 : 0; };
  const decadeName = (d) => (d >= 2000 ? `${d}s` : `${String(d).slice(2)}s`);

  /**
   * songs: your library songs ({ genre, year, artist, albumArtist, loved, rating }); score(t): how much
   * you like it (plays etc.; 0 if not known). → [{ id, title, sub, list, genre, decade? }] biggest first.
   */
  function build(songs, score = () => 0, { day = Math.floor(Date.now() / 86400000), min = 6, max = 40, maxMixes = 12 } = {}) {
    const rnd = seeded(day * 2654435761);
    const groups = new Map();
    for (const t of songs || []) {
      // A song can carry several genres ("Rock; Alternative"): it joins the first family found.
      const tags = String(t.genre || '').split(/[;/,|]/).map((x) => x.trim()).filter(Boolean);
      let fam = '';
      for (const tag of tags) { fam = family(tag); if (fam) break; }
      if (!fam) continue;
      if (!groups.has(fam)) groups.set(fam, []);
      groups.get(fam).push(t);
    }
    // The songs you like most come first more often, but every one has a chance.
    const pick = (list) => {
      const weighted = list.map((t) => ({ t, w: (1 + Math.max(0, Number(score(t)) || 0) + (t.loved ? 4 : 0) + (Number(t.rating) || 0)) * (0.5 + rnd()) }));
      return weighted.sort((a, b) => b.w - a.w).slice(0, max).map((x) => x.t);
    };
    const artistsOf = (list) => { const c = new Map(); for (const t of list) { const a = firstArtist(t.albumArtist || t.artist); if (a) c.set(a, (c.get(a) || 0) + 1); } return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([a]) => a); };
    const mixes = [];
    for (const [fam, list] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
      if (list.length < min) continue;
      const top = artistsOf(list).slice(0, 3);
      mixes.push({ id: `g:${fam}`, genre: fam, title: `${fam} mix`, sub: top.length ? `${top.join(', ')}${list.length > top.length ? ' and more' : ''}` : `${list.length} songs`, list: shuffle(pick(list), rnd), count: list.length });
    }
    // Decades that stand out in a genre: at least min songs, and a good share of it.
    const decades = [];
    for (const [fam, list] of groups) {
      const byDec = new Map();
      for (const t of list) { const d = decadeOf(t.year); if (d) byDec.set(d, [...(byDec.get(d) || []), t]); }
      for (const [d, l] of byDec) if (l.length >= Math.max(min, 8) && l.length < list.length && l.length >= list.length * 0.25) {
        decades.push({ id: `g:${fam}:${d}`, genre: fam, decade: d, title: `${decadeName(d)} ${fam}`, sub: `${artistsOf(l).slice(0, 2).join(', ')} · ${l.length} songs`, list: shuffle(pick(l), rnd), count: l.length });
      }
    }
    decades.sort((a, b) => b.count - a.count);
    // The genres first, then up to 4 decade mixes, in between from the 3rd place on.
    const out = mixes.slice(0, maxMixes);
    decades.slice(0, 4).forEach((d, i) => out.splice(Math.min(out.length, 3 + i * 2), 0, d));
    return out.slice(0, maxMixes + 4);
  }

  const api = { FAMILIES, family, build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GenreMix = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
