// Hopped {year} (Player → Nabbit Home → Hopped): your year in music, from what you played in Nabbit (the
// history main.js keeps; hopped.js works it out). Your top songs, artists, albums and genres, when you
// listen, your busiest day and longest streak, where the music came from, and a playlist of your top songs.
(() => {
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString();
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const SRC = { local: 'Your files', youtube: 'YouTube Music', soundcloud: 'SoundCloud', server: 'My server' };
  const dateText = (iso) => { try { return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }); } catch { return iso; } };
  const shortDate = (iso) => { try { return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return iso; } };
  let seq = 0;

  function pic(url, cls = 'hp-pic') {
    const box = h('span', { className: cls });
    if (url) { const img = h('img', { src: url, alt: '', loading: 'lazy' }); img.onerror = () => img.remove(); box.append(img); }
    return box;
  }
  // Your own songs' covers come from the library (by path).
  function ownCover(box, key) {
    if (!key || !key.startsWith('p:') || box.querySelector('img') || !window.api.libCover) return;
    window.api.libCover(key.slice(2), 160).then((u) => { if (u) box.append(h('img', { src: u, alt: '' })); }).catch(() => {});
  }
  // Him, hopping, in your accent colour.
  function nabbit() {
    try {
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--red').trim() || '#ff2a1f';
      const c = window.NabbitArt.draw({ hd: -1, hy: -2, legs: 'together' }, 4, /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#ff2a1f');
      c.className = 'hp-nabbit';
      return c;
    } catch { return null; }
  }
  function bars(values, labels, { cls = '', peakNote = null } = {}) {
    const max = Math.max(1, ...values);
    const peak = values.indexOf(Math.max(...values));
    const box = h('div', { className: `hp-bars ${cls}` });
    values.forEach((v, i) => {
      const b = h('div', { className: `hp-bar${i === peak && v > 0 ? ' peak' : ''}`, title: `${labels[i]}: ${fmt(v)} min` },
        h('span', { className: 'hp-bar-fill', style: `height:${Math.max(v > 0 ? 3 : 0, (v / max) * 100)}%` }),
        h('span', { className: 'hp-bar-l', textContent: labels[i] }));
      box.append(b);
    });
    if (peakNote && values[peak] > 0) box.dataset.note = peakNote(peak);
    return box;
  }
  function card(title, ...kids) { return h('section', { className: 'hp-card' }, title ? h('h3', { className: 'ap-title' }, h('span', { textContent: title })) : null, ...kids); }

  async function show(box, year = null, source = 'nabbit') {
    // Back / forward: your Hopped (of that year, from Nabbit or Last.fm) is a place.
    if (window.Nav) {
      window.Nav.record(`hopped:${source}:${year || ''}`, () => {
        if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
        if (source === 'lastfm') { if (window.Sources && window.Sources.page) window.Sources.page('Last.fm stats', (b) => show(b, year, source), 'lastfm-hopped'); return; }
        if (window.Sources && window.Sources.get() !== 'home') window.Sources.set('home');
        setTimeout(() => { const b = box && box.isConnected ? box : document.getElementById('lp-home'); if (b) show(b, year, source); }, 50);
      });
    }
    const my = ++seq;
    const lf = source === 'lastfm';
    if (window.NabbitHome) window.NabbitHome.stop();
    box.textContent = '';
    box.append(h('p', { className: 'hm-note', textContent: 'Counting your hops…' }));
    let years = [];
    try { years = await window.api.histYears(lf ? 'lastfm' : undefined); } catch { years = []; }
    let lfHas = false;
    try { lfHas = !!(window.api.lfsInfo && (await window.api.lfsInfo()).scrobbles); } catch { lfHas = false; }
    const y = year || years[0] || new Date().getFullYear();
    let r = null;
    try { r = await window.api.histRecap(y, lf ? 'lastfm' : undefined); } catch { r = null; }
    if (my !== seq) return;
    box.textContent = '';
    box.scrollTop = 0;
    const back = h('button', { type: 'button', className: 'lp-txt hm-back', textContent: '← Nabbit Home' });
    back.onclick = () => { if (window.NabbitHome) window.NabbitHome.show(box); };
    const yrs = h('span', { className: 'hp-years' });
    for (const x of [...new Set([...years, y])].sort((a, b) => b - a)) {
      const b = h('button', { type: 'button', className: `chip${x === y ? ' active' : ''}`, textContent: String(x) });
      b.onclick = () => show(box, x, source);
      yrs.append(b);
    }
    // From what you play in Nabbit, or from your Last.fm scrobbles (Player → Last.fm stats).
    const srcs = h('span', { className: 'hp-years' });
    if (lfHas || lf) for (const [k, label] of [['nabbit', 'Nabbit'], ['lastfm', 'Last.fm']]) { const b = h('button', { type: 'button', className: `chip${k === source ? ' active' : ''}`, textContent: label }); b.onclick = () => show(box, null, k); srcs.append(b); }
    box.append(h('div', { className: 'hm-top' }, back, h('span', { className: 'lp-sp' }), srcs, yrs));
    const page = h('div', { className: 'hp' });
    box.append(page);
    if (!r || !r.plays) {
      page.append(h('div', { className: 'hp-hero' }, nabbit(),
        h('div', { className: 'hp-kicker', textContent: lf ? 'Your year on Last.fm' : 'Your year in music' }),
        h('h1', { className: 'hp-title', textContent: `Hopped ${y}` }),
        h('p', { className: 'hp-lede', textContent: lf ? 'No scrobbles that year. Fetch or sync your history in Player → Last.fm stats.' : 'Nothing yet. Play some music in Nabbit (any song you listen to for 30 seconds counts) and your Hopped fills up as you go.' })));
      return;
    }
    // ----- The big number -----
    const hours = r.minutes / 60;
    page.append(h('div', { className: 'hp-hero' }, nabbit(),
      h('div', { className: 'hp-kicker', textContent: `${lf ? `${r.user || 'Your'} year on Last.fm` : 'Your year in music'}${r.soFar ? ', so far' : ''}` }),
      h('h1', { className: 'hp-title', textContent: `Hopped ${y}` }),
      h('div', { className: 'hp-big' }, h('b', { textContent: fmt(r.minutes) }), h('span', { textContent: 'minutes of music' })),
      h('p', { className: 'hp-lede', textContent: `That's ${hours >= 48 ? `${fmt(hours / 24)} days` : `${fmt(hours)} hours`}: ${fmt(r.plays)} plays of ${fmt(r.songs)} songs by ${fmt(r.artists)} artists, on ${fmt(r.daysWithMusic)} days.${r.newArtists && r.newArtists < r.artists ? ` ${fmt(r.newArtists)} of those artists were new to you this year.` : ''}` }),
      r.seeded ? h('p', { className: 'hm-note small', textContent: 'Includes your plays from before Hopped was counting (their times of day aren\'t known).' }) : null,
      lf ? h('p', { className: 'hm-note small', textContent: 'From your Last.fm scrobbles. Last.fm doesn’t keep song lengths, so minutes are worked out from your library where the song is in it, and 3½ minutes a song otherwise.' }) : null));

    // ----- Top song and the rest -----
    const P = window.Player;
    let lib = null;
    const libraryMap = async () => { if (!lib) { try { lib = new Map(((await P.library()).tracks || []).map((t) => [t.path, t])); } catch { lib = new Map(); } } return lib; };
    const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const asTrack = async (s) => {
      if (s.key.startsWith('p:')) { const t = (await libraryMap()).get(s.key.slice(2)); return t && t.playable ? t : null; }
      // A scrobble: the song in your library, if it's there.
      if (s.key.startsWith('lf:')) { for (const t of (await libraryMap()).values()) if (t.playable && norm(t.title) === norm(s.title) && norm(t.artist).includes(norm(s.artist))) return t; return null; }
      const url = s.key.slice(2);
      return { url, title: s.title, artist: s.artist, album: s.album, thumbnail: s.thumb || null, stream: true, playable: true };
    };
    const playSongs = async (list, i = 0) => { const q = (await Promise.all(list.map(asTrack))).filter(Boolean); if (q.length) P.playTracks(q, Math.min(i, q.length - 1)); };
    const top = r.topSongs[0];
    if (top) {
      const art = pic(top.thumb, 'hp-pic hp-pic-xl');
      ownCover(art, top.key);
      const play = h('button', { type: 'button', className: 'primary', textContent: 'Play your top songs' });
      play.onclick = () => playSongs(r.topSongs);
      page.append(card('Your song of the year',
        h('div', { className: 'hp-top1' }, art,
          h('div', { className: 'hp-top1-m' },
            h('div', { className: 'hp-top1-t', textContent: top.title }),
            h('div', { className: 'hp-top1-a', textContent: [top.artist, top.album].filter(Boolean).join(' · ') }),
            h('div', { className: 'hp-stat', textContent: `${fmt(top.plays)} plays · ${fmt(top.minutes)} minutes` }),
            h('div', { className: 'hp-acts' }, play)))));
      const ol = h('ol', { className: 'hp-list' });
      r.topSongs.slice(1, 10).forEach((s, i) => {
        const p = pic(s.thumb);
        ownCover(p, s.key);
        const li = h('li', { className: 'hp-row', tabIndex: 0, title: `Play ${s.title}` }, h('span', { className: 'hp-n', textContent: String(i + 2).padStart(2, '0') }), p,
          h('span', { className: 'hp-rt' }, h('b', { textContent: s.title }), h('i', { textContent: s.artist })), h('span', { className: 'hp-rn', textContent: `${fmt(s.plays)} plays` }));
        li.onclick = () => playSongs(r.topSongs, i + 1);
        li.onkeydown = (e) => { if (e.key === 'Enter') playSongs(r.topSongs, i + 1); };
        ol.append(li);
      });
      if (ol.childNodes.length) page.append(card('Your top songs', ol));
    }

    // ----- Artists -----
    if (r.topArtists.length) {
      const a1 = r.topArtists[0];
      const max = a1.minutes || 1;
      const ol = h('ol', { className: 'hp-list' });
      r.topArtists.forEach((a, i) => {
        const li = h('li', { className: 'hp-row hp-artist', title: `Open ${a.name}` }, h('span', { className: 'hp-n', textContent: String(i + 1).padStart(2, '0') }), pic(a.thumb),
          h('span', { className: 'hp-rt' }, h('b', { textContent: a.name }), h('span', { className: 'hp-meter' }, h('span', { style: `width:${Math.max(3, (a.minutes / max) * 100)}%` }))),
          h('span', { className: 'hp-rn', textContent: `${fmt(a.minutes)} min` }));
        li.onclick = () => { if (window.Sources) window.Sources.openArtistNamed(a.name); };
        ol.append(li);
      });
      page.append(card('Your top artists', h('p', { className: 'hp-say', textContent: `${a1.name} was your artist of the year: ${fmt(a1.minutes)} minutes, ${fmt(a1.songs)} different songs.` }), ol));
    }

    // ----- Albums and genres -----
    const row2 = h('div', { className: 'hp-two' });
    if (r.topAlbums.length) {
      const ol = h('ol', { className: 'hp-list' });
      r.topAlbums.forEach((a, i) => ol.append(h('li', { className: 'hp-row' }, h('span', { className: 'hp-n', textContent: String(i + 1).padStart(2, '0') }), pic(a.thumb),
        h('span', { className: 'hp-rt' }, h('b', { textContent: a.title }), h('i', { textContent: a.artist })), h('span', { className: 'hp-rn', textContent: `${fmt(a.minutes)} min` }))));
      row2.append(card('Top albums', ol));
    }
    if (r.topGenres.length) {
      const max = r.topGenres[0].minutes || 1;
      const ol = h('ol', { className: 'hp-list' });
      r.topGenres.forEach((g, i) => ol.append(h('li', { className: 'hp-row' }, h('span', { className: 'hp-n', textContent: String(i + 1).padStart(2, '0') }),
        h('span', { className: 'hp-rt' }, h('b', { textContent: g.name }), h('span', { className: 'hp-meter' }, h('span', { style: `width:${Math.max(3, (g.minutes / max) * 100)}%` }))),
        h('span', { className: 'hp-rn', textContent: `${fmt(g.minutes)} min` }))));
      row2.append(card('Top genres', ol));
    }
    if (row2.childNodes.length) page.append(row2);

    // ----- When -----
    const peakMonth = r.months.indexOf(Math.max(...r.months));
    page.append(card('Your year, month by month',
      h('p', { className: 'hp-say', textContent: r.months[peakMonth] ? `${new Date(2000, peakMonth, 1).toLocaleDateString(undefined, { month: 'long' })} was your biggest month: ${fmt(r.months[peakMonth])} minutes.` : '' }),
      bars(r.months, MONTHS, { cls: 'hp-months' })));
    const timed = r.hours.reduce((a, b) => a + b, 0);
    if (timed > 0) {
      const day = r.weekdays.indexOf(Math.max(...r.weekdays));
      page.append(card('When you listen',
        r.persona ? h('div', { className: 'hp-persona' }, h('b', { textContent: r.persona.name }), h('span', { textContent: r.persona.note })) : null,
        bars(r.hours, r.hours.map((_, i) => (i % 6 === 0 ? `${String(i).padStart(2, '0')}h` : '')), { cls: 'hp-hours' }),
        h('p', { className: 'hp-say small', textContent: `${DAYS[day]} were your day for music.` })));
    }

    // ----- Facts -----
    const fact = (big, small) => h('div', { className: 'hp-fact' }, h('b', { textContent: big }), h('span', { textContent: small }));
    const facts = h('div', { className: 'hp-facts' },
      r.busiestDay ? fact(`${fmt(r.busiestDay.minutes)} min`, `on ${dateText(r.busiestDay.date)}, your busiest day`) : null,
      r.streak && r.streak.days > 1 ? fact(`${fmt(r.streak.days)} days`, `in a row with music, ${shortDate(r.streak.from)} to ${shortDate(r.streak.to)}`) : null,
      fact(fmt(r.songs), 'different songs'),
      fact(fmt(r.newArtists), r.newArtists === 1 ? 'artist new to you' : 'artists new to you'),
      r.first ? fact(r.first.title, `${r.first.artist ? `by ${r.first.artist}, ` : ''}your first song of ${y} (${shortDate(r.first.date)})`) : null);
    page.append(card('The numbers', facts));

    // ----- Where it came from -----
    const total = Object.values(r.sources).reduce((a, b) => a + b, 0) || 1;
    const srcBox = h('div', { className: 'hp-src' });
    for (const [k, v] of Object.entries(r.sources).sort((a, b) => b[1] - a[1])) {
      if (!v) continue;
      srcBox.append(h('div', { className: 'hp-src-row' }, h('span', { className: 'hp-src-l', textContent: SRC[k] || k }),
        h('span', { className: 'hp-meter' }, h('span', { style: `width:${Math.max(2, (v / total) * 100)}%` })), h('span', { className: 'hp-rn', textContent: `${Math.round((v / total) * 100)}%` })));
    }
    if (!lf) page.append(card('Where your music came from', srcBox));
    page.append(h('p', { className: 'hm-note small hp-foot', textContent: lf ? 'Worked out on this PC from your Last.fm scrobbles.' : 'Hopped is worked out on this PC from what you play in Nabbit. Nothing is sent anywhere.' }));
  }
  window.Hopped = { show };
})();
