// Player → Nabbit Home: a home page made from your own music, like the YouTube Music and SoundCloud
// homes but from what's on this PC and what you play in Nabbit. Listen again, On repeat (your most
// played, last 30 days), mixes made from your artists and genres, new in your library, favourites you
// haven't played in a while, your playlists, and the top of your YouTube Music / SoundCloud homes when
// you're signed in there. Customize hides the parts you don't want (kept on this PC).
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  const DAY = 86400000;
  const today = () => Math.floor(Date.now() / DAY);

  const PARTS = [
    ['picks', 'Quick picks'], ['hole', 'Down the hole'], ['again', 'Listen again'], ['releases', 'New releases'], ['upcoming', 'Coming soon'], ['repeat', 'On repeat'], ['mixes', 'Your mixes'], ['genres', 'Genre mixes'], ['fresh', 'New in your library'],
    ['forgotten', 'Forgotten favourites'], ['playlists', 'Your playlists'], ['elsewhere', 'From your other homes'],
  ];
  const KEY = 'nabbit.home';
  let hidden = new Set();
  try { hidden = new Set(JSON.parse(localStorage.getItem(KEY) || '{}').hidden || []); } catch { /* all shown */ }
  const saveHidden = () => { try { localStorage.setItem(KEY, JSON.stringify({ hidden: [...hidden] })); } catch { /* not kept */ } };

  let root = null, seq = 0;

  // ---------- Covers, as they come into view ----------
  let io = null;
  function coverImg(path) {
    const img = h('img', { alt: '' });
    img.dataset.cover = path;
    if (io) io.observe(img);
    return img;
  }
  function watch(box) {
    if (io) io.disconnect();
    io = new IntersectionObserver((ens) => {
      for (const en of ens) {
        if (!en.isIntersecting) continue;
        const img = en.target;
        io.unobserve(img);
        window.Player.cover(img.dataset.cover).then((u) => { if (u) img.src = u; else img.remove(); }).catch(() => img.remove());
      }
    }, { root: box, rootMargin: '300px' });
  }
  const picOf = (t) => (t.stream ? (t.thumbnail ? h('img', { alt: '', src: t.thumbnail, loading: 'lazy', onerror() { this.remove(); } }) : null) : (t.hasCover ? coverImg(t.path) : null));

  // ---------- The pieces ----------
  const shuffled = (a) => { a = a.slice(); for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
  const firstArtist = (s) => String(s || '').split(/\s*(?:,|;|\/|&|\+| x | feat\.?| ft\.?| with )\s*/i)[0].trim();
  const keyOf = (t) => (t.stream ? `u:${t.url}` : `p:${t.path}`);
  const aiMark = (el, t) => { if (window.AiTags) window.AiTags.mark(el, t); return el; }; // (ai-tags.js)

  // Plays a list that may mix your files and streamed songs: from list[i], with the ones of the same kind as the queue.
  function playIn(list, i) {
    const t = list[i];
    const same = list.filter((x) => !!x.stream === !!t.stream);
    const k = same.indexOf(t);
    if (t.stream) window.Player.play(t, same, k);
    else window.Player.playTracks(same, k);
  }

  function part(id, title, count, ...kids) {
    const box = h('section', { className: 'ap-sec hm-sec nh-sec' });
    box.dataset.part = id;
    box.append(h('h3', { className: 'ap-title' }, h('span', { textContent: title }), count != null ? h('span', { className: 'ap-count', textContent: String(count).padStart(2, '0') }) : null), ...kids);
    return box;
  }
  function more(box, list, n, max) {
    if (n <= max) return;
    const b = h('button', { type: 'button', className: 'link-btn ap-more', textContent: `+ ${n - max} more` });
    b.onclick = () => { list.classList.add('all'); b.remove(); };
    box.append(b);
  }
  function songs(id, title, list, { max = 8, sub = null } = {}) {
    const ol = h('ol', { className: 'ap-songs' });
    list.forEach((t, i) => {
      const play = () => playIn(list, i);
      const row = h('li', { className: 'ap-song' + (i >= max ? ' extra' : ''), tabIndex: 0, title: `Play ${t.title}` },
        typeof playButton === 'function' ? playButton(play, `Play ${t.title}`, i + 1) : h('span', { className: 'n', textContent: String(i + 1) }),
        h('span', { className: 'nh-pic' }, picOf(t)),
        h('span', { className: 'ap-st' }, aiMark(h('span', { className: 'ap-t', textContent: t.title }), t),
          h('span', { className: 'ap-s', textContent: sub ? sub(t) : [t.artist, t.album].filter(Boolean).join(' · ') })),
        h('span', { className: 'd', textContent: clock(t.duration) }));
      row.ondblclick = play;
      if (t.stream && window.StreamMenu) window.StreamMenu.attach(row, t, list.filter((x) => x.stream));
      else if (window.SongLinks) window.SongLinks.bind(row, t, list, { menu: true }); // your files: their title, album and menu
      row.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); play(); } };
      ol.append(row);
    });
    const box = part(id, title, list.length, ol);
    more(box, ol, list.length, max);
    return box;
  }
  // A tile: pics (1, or up to 4 as a mosaic), a title, a line under it; click plays.
  function tile(pics, title, sub, onClick, cls = '') {
    pics = pics.filter(Boolean);
    const art = h('span', { className: 'ap-art' });
    if (pics.length >= 4) art.append(h('span', { className: 'nh-mos' }, ...pics.slice(0, 4)));
    else if (pics[0]) art.append(pics[0]);
    else art.append(h('span', { className: 'nh-blank', textContent: title.slice(0, 1).toUpperCase() }));
    const b = h('button', { type: 'button', className: 'ap-tile ' + cls, title: `Play ${title}` }, art, h('span', { className: 'ap-t', textContent: title }), h('span', { className: 'ap-s', textContent: sub }));
    b.onclick = onClick;
    return b;
  }
  function grid(id, title, tiles, max = 12) {
    const g = h('div', { className: 'ap-grid' });
    tiles.forEach((t, i) => { if (i >= max) t.classList.add('extra'); g.append(t); });
    const box = part(id, title, tiles.length, g);
    more(box, g, tiles.length, max);
    return box;
  }
  const mosaic = (list) => { const seen = new Set(), out = []; for (const t of list) { const k = t.stream ? t.thumbnail : `${t.albumArtist}|${t.album}`; if (seen.has(k) || !(t.stream ? t.thumbnail : t.hasCover)) continue; seen.add(k); out.push(picOf(t)); if (out.length === 4) break; } return out; };

  // ---------- Quick picks (and Down the hole) ----------
  // Songs for right now, built on this PC from how you listen: your plays here, loves, stars and Last.fm,
  // the artists those lead to (Nabbit Holes' neighbours, YouTube Music and Last.fm), and a lean between
  // the songs you know and new ones. Mood chips keep it to a genre of yours. Disliked songs and blocked
  // artists never show. The new artists also make "Down the hole": a tap opens them in Nabbit Holes.
  const PICKS = 'nabbit.picks';
  let pk = { lean: 35, mood: '' };
  try { pk = { ...pk, ...(JSON.parse(localStorage.getItem(PICKS) || '{}') || {}) }; } catch { /* defaults */ }
  const savePk = () => { try { localStorage.setItem(PICKS, JSON.stringify(pk)); } catch { /* not kept */ } };
  const normA = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const hides = (t) => !!((window.Blocks && window.Blocks.hides(t)) || (window.AiTags && window.AiTags.skips(t)));
  const genreOf = (t) => String(t.genre || '').split(/[;/,]/)[0].trim();
  let lfTop = null, lfTopAt = 0;
  const lastfmTop = () => {
    if (lfTop && Date.now() - lfTopAt < 30 * 60e3) return Promise.resolve(lfTop);
    if (!window.api.discLastfm) return Promise.resolve([]);
    return window.api.discLastfm('3month').then((r) => { lfTop = (r && r.on && r.top) || []; lfTopAt = Date.now(); return lfTop; }).catch(() => []);
  };
  function quickPicks(own, plays, byPath, recentN) {
    const box = part('picks', 'Quick picks', null);
    const hole = part('hole', 'Down the hole', null);
    const holeG = h('div', { className: 'ap-grid nh-hole' });
    hole.append(h('p', { className: 'hm-note small', textContent: 'Artists one or two steps out from the ones you play: tap one to dig in on Nabbit Holes.' }), holeG);
    hole.classList.add('nh-pending');
    const ol = h('ol', { className: 'ap-songs nh-picks' });
    const note = h('p', { className: 'hm-note small', textContent: 'Picking…' });
    // The artists you lean on: plays (recent ones count more), loves, stars; streamed songs too.
    const w = new Map();
    const add = (name, x) => { const n = firstArtist(name); if (!n || /^(unknown|various artists?)$/i.test(n) || (window.Blocks && window.Blocks.artistBlocked(n))) return; const k = normA(n); const o = w.get(k) || { name: n, w: 0 }; o.w += x; w.set(k, o); };
    for (const [k, o] of Object.entries(plays)) { const t = k.startsWith('p:') ? byPath.get(k.slice(2)) : o.item; if (t) add(t.albumArtist || t.artist, 1 + o.n * 0.5 + recentN(o, 30) * 2); }
    for (const t of own) add(t.albumArtist || t.artist, (t.loved ? 5 : 0) + (t.rating >= 4 ? 3 : 0) + 0.2);
    if (window.Loves) for (const t of window.Loves.list()) add(t.artist, 4);
    if (window.StreamRatings) for (const t of window.StreamRatings.list()) if (t.rating >= 4) add(t.artist, 3);
    // Mood chips: your top genres (from your files' tags).
    const gc = new Map();
    for (const t of own) { const g = genreOf(t); if (g) gc.set(g.toLowerCase(), (gc.get(g.toLowerCase()) || 0) + 1 + (t.loved ? 2 : 0)); }
    const moods = [...gc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([g]) => g);
    if (pk.mood && !moods.includes(pk.mood)) pk.mood = '';
    const chips = h('div', { className: 'nh-chips nh-moods' });
    const paintChips = () => { for (const c of chips.children) c.classList.toggle('on', c.dataset.mood === pk.mood); };
    for (const g of ['', ...moods]) {
      const c = h('button', { type: 'button', className: 'chip nh-chip', textContent: g ? g.replace(/\b\w/g, (m) => m.toUpperCase()) : 'Any mood' });
      c.dataset.mood = g;
      c.onclick = () => { pk.mood = g; savePk(); paintChips(); build(); };
      chips.append(c);
    }
    paintChips();
    // Familiar ↔ New.
    const lean = h('input', { type: 'range', min: 0, max: 100, step: 5, value: String(pk.lean), className: 'nh-lean-r' });
    lean.setAttribute('aria-label', 'Familiar or new');
    const leanV = h('span', { className: 'nh-lean-v' });
    const paintLean = () => { const v = Number(lean.value); leanV.textContent = v <= 10 ? 'All familiar' : v >= 90 ? 'All new' : `${100 - v}% familiar · ${v}% new`; };
    paintLean();
    lean.oninput = paintLean;
    lean.onchange = () => { pk.lean = Number(lean.value); savePk(); build(); };
    const again = h('button', { type: 'button', className: 'lp-txt dim', textContent: '↻ New picks' });
    again.onclick = () => build(true);
    const playAll = h('button', { type: 'button', className: 'lp-txt', textContent: 'Play' });
    box.append(chips, h('div', { className: 'nh-lean' }, h('span', { className: 'nh-lean-l', textContent: 'Familiar' }), lean, h('span', { className: 'nh-lean-l', textContent: 'New' }), leanV, h('span', { className: 'lp-sp' }), playAll, again), note, ol);
    let picks = [], run = 0;
    playAll.onclick = () => { if (picks.length) window.Player.playTracks(picks, 0); };
    const newCache = new Map(); // artist → their top songs (this page)
    async function build(fresh = false) {
      const my = ++run;
      const mood = pk.mood;
      const N = 20, nNew = Math.round((N * pk.lean) / 100), nOld = N - nNew;
      const moodOk = (t) => !mood || genreOf(t).toLowerCase() === mood;
      // Seeds: your artists, heaviest first, a few shuffled in from further down so it isn't always the same.
      let seeds = [...w.values()].sort((a, b) => b.w - a.w);
      if (mood) { const inMood = new Set(own.filter(moodOk).map((t) => normA(firstArtist(t.albumArtist || t.artist)))); seeds = seeds.filter((x) => inMood.has(normA(x.name))); }
      const top = seeds.slice(0, 8), rest = shuffled(seeds.slice(8, 40)).slice(0, 4);
      const mine = new Set(seeds.map((x) => normA(x.name)));
      // Familiar: your songs by them (and ones like them), not played in the last two days.
      const recent = (t) => { const o = plays[keyOf(t)]; return o && o.last > Date.now() - 2 * DAY; };
      const pool = [];
      const seedSet = new Set([...top, ...rest].map((x) => normA(x.name)));
      for (const t of own) {
        if (!moodOk(t) || hides(t) || recent(t)) continue;
        const a = normA(firstArtist(t.albumArtist || t.artist));
        const o = plays[keyOf(t)];
        let score = (seedSet.has(a) ? 3 : mine.has(a) ? 1 : 0) + (t.loved ? 3 : 0) + (t.rating >= 4 ? 2 : 0) + (o ? Math.min(3, o.n * 0.3) : 0);
        if (score <= 0) continue;
        pool.push({ t, score: score + Math.random() * 3 });
      }
      if (!mood && window.Loves) for (const x of window.Loves.list()) if (x.url && !hides(x)) pool.push({ t: { ...x, stream: true, playable: true }, score: 4 + Math.random() * 3 });
      const familiar = [];
      const perArtist = new Map();
      for (const { t } of pool.sort((a, b) => b.score - a.score)) {
        const a = normA(firstArtist(t.albumArtist || t.artist));
        if ((perArtist.get(a) || 0) >= 2) continue;
        perArtist.set(a, (perArtist.get(a) || 0) + 1);
        familiar.push(t);
        if (familiar.length >= nOld) break;
      }
      // Show the familiar ones straight away; the new ones join as they're found.
      const paintList = (news) => {
        if (my !== run) return;
        picks = [];
        const a = familiar.slice(), b = news.slice();
        while (a.length || b.length) { if (b.length && (!a.length || Math.random() < pk.lean / 100)) picks.push(b.shift()); else picks.push(a.shift()); }
        ol.textContent = '';
        picks.forEach((t, i) => {
          const play = () => window.Player.playTracks(picks, i);
          const isNew = !!t.pickNew;
          const deeper = isNew && window.Discovery ? h('button', { type: 'button', className: 'link-btn nh-deeper', textContent: 'Go deeper', title: `Open ${t.artist} on Nabbit Holes` }) : null;
          if (deeper) deeper.onclick = (e) => { e.stopPropagation(); window.Discovery.goTo({ name: firstArtist(t.artist), url: t.pickArtistUrl || null }); };
          const row = h('li', { className: `ap-song${isNew ? ' nh-new' : ''}`, tabIndex: 0, title: `Play ${t.title}` },
            typeof playButton === 'function' ? playButton(play, `Play ${t.title}`, i + 1, t.url) : h('span', { className: 'n', textContent: String(i + 1) }),
            h('span', { className: 'nh-pic' }, picOf(t)),
            h('span', { className: 'ap-st' }, aiMark(h('span', { className: 'ap-t', textContent: t.title }), t),
              h('span', { className: 'ap-s' }, [t.artist, isNew ? `new · like ${t.pickVia}` : t.album].filter(Boolean).join(' · '), deeper)),
            h('span', { className: 'd', textContent: clock(t.duration) }));
          row.ondblclick = play;
          row.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); play(); } };
          if (t.stream && window.StreamMenu) window.StreamMenu.attach(row, t, picks.filter((x) => x.stream));
          else if (window.SongLinks) window.SongLinks.bind(row, t, picks, { menu: true });
          ol.append(row);
        });
        box.querySelector('.ap-title .ap-count') || box.querySelector('.ap-title').append(h('span', { className: 'ap-count' }));
        box.querySelector('.ap-title .ap-count').textContent = String(picks.length).padStart(2, '0');
      };
      paintList([]);
      if (!nNew || (window.NabbitLite && window.NabbitLite.dataSaver) || !window.api.discArtist) {
        note.textContent = !nNew ? '' : 'New picks wait while Data saver is on.';
        hole.classList.add('hidden');
        return;
      }
      note.textContent = 'Finding new music from your artists’ neighbours…';
      // Last.fm's top artists join the seeds (when it's set up).
      const lf = await lastfmTop();
      if (my !== run) return;
      if (!mood) for (const a of (lf || []).slice(0, 10)) { const k = normA(a.name); if (!mine.has(k) && !(window.Blocks && window.Blocks.artistBlocked(a.name))) { mine.add(k); top.push({ name: a.name, w: 1 }); } }
      // Down the hole: for a few of your artists, neighbours you don't play; their top songs.
      const from = shuffled(top.slice(0, 6)).slice(0, 4).concat(rest.slice(0, 1));
      const holes = [], news = [];
      const perNew = Math.max(1, Math.ceil(nNew / Math.max(1, from.length * 2)));
      for (const sd of from) {
        if (my !== run) return;
        let info = null;
        try { info = await window.api.discArtist({ name: sd.name }); } catch { info = null; }
        if (my !== run) return;
        const rel = ((info && info.related) || []).filter((r) => r && r.name && !mine.has(normA(r.name)) && !(window.Blocks && window.Blocks.artistBlocked(r.name)) && !holes.some((x) => normA(x.name) === normA(r.name)));
        for (const r of shuffled(rel.slice(0, 8)).slice(0, 2)) {
          let ri = newCache.get(normA(r.name));
          if (!ri || fresh) { try { ri = await window.api.discArtist({ name: r.name, url: r.url || null }); } catch { ri = null; } newCache.set(normA(r.name), ri); }
          if (my !== run) return;
          holes.push({ name: (ri && ri.name) || r.name, url: (ri && ri.url) || r.url || null, thumbnail: (ri && ri.thumbnail) || r.thumbnail || null, via: sd.name });
          const songsOf = ((ri && ri.songs) || []).filter((x) => x && x.url && !hides(x));
          for (const x of shuffled(songsOf.slice(0, 5)).slice(0, perNew)) news.push({ ...x, stream: true, playable: true, pickNew: true, pickVia: sd.name, pickArtistUrl: (ri && ri.url) || r.url || null });
          paintList(news.slice(0, nNew));
          if (news.length >= nNew) break;
        }
        if (news.length >= nNew) break;
      }
      if (my !== run) return;
      note.textContent = news.length ? '' : 'No new music found just now: try another mood, or ↻.';
      // Down the hole's tiles.
      holeG.textContent = '';
      hole.classList.toggle('hidden', !holes.length || hidden.has('hole'));
      for (const a of holes) {
        const img = a.thumbnail ? h('img', { src: a.thumbnail, alt: '', loading: 'lazy' }) : null;
        const t = tile([img], a.name, `Like ${a.via}`, () => window.Discovery && window.Discovery.goTo(a), 'nh-holet');
        t.title = `Go deeper: ${a.name} on Nabbit Holes`;
        holeG.append(t);
      }
    }
    build();
    return [box, hole];
  }

  // ---------- The page ----------
  async function show(box) {
    root = box;
    const my = ++seq;
    box.textContent = '';
    box.append(h('p', { className: 'hm-note', textContent: 'Loading your home…' }));
    let lib;
    try { lib = await window.Player.library(); } catch { lib = { tracks: [], playlists: [] }; }
    if (my !== seq || root !== box) return;
    paint(box, lib);
  }

  function paint(box, { tracks, playlists }) {
    box.textContent = '';
    watch(box);
    const P = window.Player;
    const plays = P.plays || {};
    const own = tracks.filter((t) => t.playable && !t.hasVideo);
    const byPath = new Map(own.map((t) => [t.path, t]));
    const playOf = (t) => plays[keyOf(t)] || null;
    const recentN = (o, days) => (o && o.hits ? o.hits.filter((d) => d > today() - days).length : 0);

    // Header: a greeting, your numbers, Shuffle everything, Customize.
    const hr = new Date().getHours();
    const hello = hr < 5 ? 'Up late' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    const hours = Math.round(own.reduce((s, t) => s + (t.duration || 0), 0) / 3600);
    const artists = new Set(own.map((t) => firstArtist(t.albumArtist || t.artist).toLowerCase()).filter(Boolean)).size;
    const week = Object.values(plays).reduce((s, o) => s + recentN(o, 7), 0);
    $('lp-pstats').textContent = '';
    const numbers = own.length ? `${own.length.toLocaleString()} songs · ${hours.toLocaleString()} h · ${artists.toLocaleString()} artists` : '';
    const shuffleAll = h('button', { type: 'button', className: 'lp-txt', textContent: '⤮ Shuffle everything' });
    shuffleAll.onclick = () => P.playTracks(shuffled(own), 0);
    const custom = h('button', { type: 'button', className: 'lp-txt dim', textContent: 'Customize' });
    box.append(h('div', { className: 'nh-top' },
      h('div', { className: 'nh-hello' }, h('span', { className: 'nh-hi', textContent: hello }),
        h('span', { className: 'nh-sub', textContent: [numbers, week ? `${week} played this week` : ''].filter(Boolean).join(' · ') || 'Your music, in one place' })),
      h('span', { className: 'lp-sp' }), own.length ? shuffleAll : null, custom));

    // Customize: which parts show.
    const panel = h('div', { className: 'nh-custom hidden' });
    for (const [id, label] of PARTS) {
      const cb = h('input', { type: 'checkbox', checked: !hidden.has(id) });
      cb.onchange = () => { if (cb.checked) hidden.delete(id); else hidden.add(id); saveHidden(); for (const s of box.querySelectorAll(`[data-part="${id}"]`)) s.classList.toggle('hidden', !cb.checked); };
      panel.append(h('label', { className: 'nh-opt' }, cb, h('span', { textContent: label })));
    }
    custom.onclick = () => panel.classList.toggle('hidden');
    box.append(panel);

    // Hopped {year}: your year in music (hopped-ui.js).
    if (window.Hopped) {
      const y = new Date().getFullYear();
      const late = new Date().getMonth() >= 10; // November on: the year's nearly done
      const go = h('button', { type: 'button', className: 'nh-hopped', title: `Your year in music: top songs, artists, minutes and more` },
        h('span', { className: 'nh-hopped-k', textContent: late ? 'Your year in music is ready' : 'Your year in music, so far' }),
        h('span', { className: 'nh-hopped-t', textContent: `Hopped ${y}` }),
        h('span', { className: 'nh-hopped-go', textContent: 'See it ▸▸' }));
      go.onclick = () => window.Hopped.show(box);
      box.append(go);
    }

    if (!own.length) {
      box.append(h('div', { className: 'hm-card' },
        h('div', { className: 'album-kind', textContent: 'Nabbit Home' }),
        h('h2', { className: 'ap-name', textContent: 'Nothing here yet' }),
        h('p', { textContent: 'Your home is made from the music in your library folders and what you play. Add a music folder in Settings → Music library, or download some songs in the Music Downloader.' })));
    }

    // Quick links into the library.
    const chip = (label, n, fn) => { const b = h('button', { type: 'button', className: 'chip nh-chip' }, h('span', { textContent: label }), n != null ? h('em', { textContent: n.toLocaleString() }) : null); b.onclick = fn; return b; };
    const loved = own.filter((t) => t.loved), rated = own.filter((t) => t.rating >= 4), added = own.filter((t) => t.mtime > Date.now() - 30 * DAY);
    if (own.length) box.append(h('div', { className: 'nh-chips' },
      chip('Loved', loved.length, () => P.openView({ kind: 'loved' })),
      chip('4 stars and up', rated.length, () => P.openView({ kind: 'rated' })),
      chip('Recently added', added.length, () => P.openView({ kind: 'recent' })),
      chip('All songs', own.length, () => P.openView({ kind: 'all' })),
      window.Charts ? chip('Charts', null, () => window.Charts.open()) : null));

    const parts = [];

    // Quick picks, and Down the hole under it.
    if (own.length || (window.Loves && window.Loves.list().length) || Object.keys(plays).length) parts.push(...quickPicks(own, plays, byPath, recentN));

    // Listen again: what you played last, newest first (your files and streamed songs).
    const again = Object.entries(plays).sort((a, b) => b[1].last - a[1].last).map(([k, o]) => {
      if (k.startsWith('p:')) return byPath.get(k.slice(2)) || null;
      return o.item && o.item.url ? { ...o.item, stream: true, playable: true } : null;
    }).filter(Boolean).slice(0, 24);
    if (again.length) parts.push(grid('again', 'Listen again', again.map((t, i) => { const b = tile([picOf(t)], t.title, t.artist || '', () => playIn(again, i)); if (t.stream && window.StreamMenu) window.StreamMenu.attach(b, t, again.filter((x) => x.stream)); return b; })))

    // New releases from your artists: the ones you play most (the last 90 days) and love, looked up
    // on YouTube Music (main.js; new-releases.js); this year's albums, EPs and singles, newest first.
    if (!(window.NabbitLite && window.NabbitLite.dataSaver)) {
      const weight = new Map();
      const add = (name, w) => { const n = firstArtist(name); if (!n || /^unknown/i.test(n)) return; const k = n.toLowerCase(); const o = weight.get(k) || { name: n, w: 0 }; o.w += w; weight.set(k, o); };
      for (const [k, o] of Object.entries(plays)) {
        const t = k.startsWith('p:') ? byPath.get(k.slice(2)) : o.item;
        if (t) add(t.albumArtist || t.artist, 1 + recentN(o, 90));
      }
      for (const t of own) if (t.loved || t.rating >= 4) add(t.albumArtist || t.artist, 3);
      if (window.Loves) for (const t of window.Loves.list()) add(t.artist, 3);
      const top = [...weight.values()].sort((a, b) => b.w - a.w).slice(0, 24).map((o) => ({ name: o.name, weight: o.w }));
      if (top.length && window.api.newReleases) {
        const g = h('div', { className: 'ap-grid' });
        const box2 = part('releases', 'New releases from your artists', null, h('p', { className: 'hm-note small', textContent: 'Looking up your artists’ latest…' }), g);
        parts.push(box2);
        const mine = seq;
        window.api.newReleases(top).then((rel) => {
          if (mine !== seq || !box2.isConnected) return;
          box2.querySelector('.hm-note').remove();
          if (!rel || !rel.length) { box2.classList.add('hidden'); return; }
          rel.forEach((a, i) => {
            const img = a.thumbnail ? h('img', { src: a.thumbnail, alt: '', loading: 'lazy' }) : null;
            const t = tile([img], a.title, `${a.artist} · ${a.kind} · ${a.year}`, () => { if (window.Sources) window.Sources.openAlbum('youtube', a); });
            t.title = `Open ${a.title}`;
            if (i >= 12) t.classList.add('extra');
            g.append(t);
          });
          box2.querySelector('.ap-title').append(h('span', { className: 'ap-count', textContent: String(rel.length).padStart(2, '0') }));
          more(box2, g, rel.length, 12);
          if (hidden.has('releases')) box2.classList.add('hidden');
        }).catch(() => { if (box2.isConnected) box2.classList.add('hidden'); });
      }
      // Coming soon: announced releases (dated ahead) by the artists you watch and your top ones, from
      // MusicBrainz (main.js: upcoming; upcoming-ui.js). The ones just out show too, marked.
      if (window.Upcoming && window.api.upcoming) {
        const U = window.Upcoming;
        const g = h('div', { className: 'ap-grid' });
        const note = h('p', { className: 'hm-note small', textContent: 'Looking for announced releases…' });
        const wl = h('button', { type: 'button', className: 'link-btn up-wl', textContent: 'Watch list' });
        const box3 = part('upcoming', 'Coming soon', null, note, g);
        box3.querySelector('.ap-title > span').after(wl);
        const topNames = top.map((o) => o.name);
        wl.onclick = () => U.openPanel(topNames);
        const paintWl = () => { const n = U.list().length; wl.textContent = n ? `Watch list · ${n}` : 'Watch list'; };
        paintWl();
        const off = U.onChange(() => { if (!box3.isConnected) { off(); return; } paintWl(); });
        parts.push(box3);
        const mine = seq;
        U.load().then(() => window.api.upcoming([...new Map([...U.list(), ...topNames].map((n) => [n.toLowerCase(), n])).values()])).then((r) => {
          if (mine !== seq || !box3.isConnected) return;
          const items = (r && r.items) || [];
          if (!items.length) { note.textContent = r && r.found ? 'Nothing announced by your artists right now. Add artists to your watch list and Nabbit tells you when they announce something.' : 'Your artists aren’t on MusicBrainz yet, so there’s nothing to show.'; return; }
          note.remove();
          items.forEach((it, i) => {
            const t = tile([U.cover(it)], it.title, `${it.artist} · ${it.kind}`, () => U.openItem(it), 'up-tile');
            U.decorate(t, it);
            if (i >= 12) t.classList.add('extra');
            g.append(t);
          });
          box3.querySelector('.ap-title').append(h('span', { className: 'ap-count', textContent: String(items.length).padStart(2, '0') }));
          more(box3, g, items.length, 12);
        }).catch((e) => { if (box3.isConnected) note.textContent = `Couldn’t look up what’s coming: ${String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^Dagnabbit! /, '')}`; });
        if (hidden.has('upcoming')) box3.classList.add('hidden');
      }
    }

    // On repeat: most played in the last 30 days.
    const repN = new Map();
    const rep = Object.entries(plays).map(([k, o]) => [k, o, recentN(o, 30)]).filter((x) => x[2] >= 2).sort((a, b) => b[2] - a[2] || b[1].last - a[1].last)
      .map(([k, o, n]) => { const t = k.startsWith('p:') ? byPath.get(k.slice(2)) : (o.item && o.item.url ? { ...o.item, stream: true, playable: true } : null); if (t) repN.set(t, n); return t; })
      .filter(Boolean).slice(0, 20);
    if (rep.length) parts.push(songs('repeat', 'On repeat', rep, { sub: (t) => `${t.artist || ''} · ${repN.get(t)} plays this month` }));

    // Your mixes: your top artists (by plays, else by how many of their songs you have) with songs like
    // theirs (same genre), your top genres, and songs you've never played in Nabbit.
    const mixes = [];
    const artistScore = new Map(), artistName = new Map();
    for (const t of own) {
      const a = firstArtist(t.albumArtist || t.artist); if (!a) continue;
      const k = a.toLowerCase();
      artistName.set(k, a);
      const o = playOf(t);
      artistScore.set(k, (artistScore.get(k) || 0) + 1 + (o ? 4 * o.n + 10 * recentN(o, 30) : 0) + (t.loved ? 6 : 0) + (t.rating || 0));
    }
    const genreOf = (t) => String(t.genre || '').split(/[;/,]/)[0].trim();
    const topArtists = [...artistScore.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
    for (const k of topArtists) {
      const mine = own.filter((t) => firstArtist(t.albumArtist || t.artist).toLowerCase() === k);
      if (mine.length < 3) continue;
      const genres = new Set(mine.map(genreOf).filter(Boolean).map((g) => g.toLowerCase()));
      const like = shuffled(own.filter((t) => !mine.includes(t) && genres.has(genreOf(t).toLowerCase()))).slice(0, 20);
      const list = shuffled([...shuffled(mine).slice(0, 15), ...like]).slice(0, 30);
      mixes.push({ title: `${artistName.get(k)} mix`, sub: like.length ? `With ${[...new Set(like.map((t) => firstArtist(t.artist)))].slice(0, 2).join(', ')} and more` : `${mine.length} songs`, list });
    }
    const never = own.filter((t) => !playOf(t));
    if (never.length >= 8 && Object.keys(plays).length) mixes.push({ title: 'Never played', sub: `${never.length.toLocaleString()} songs you haven't played in Nabbit`, list: shuffled(never).slice(0, 40) });
    if (loved.length >= 5) mixes.push({ title: 'Loved mix', sub: `${loved.length} songs`, list: shuffled(loved).slice(0, 50) });
    if (mixes.length) parts.push(grid('mixes', 'Your mixes', mixes.map((m) => tile(mosaic(m.list), m.title, m.sub, () => P.playTracks(shuffled(m.list), 0), 'nh-mix')), 8));

    // Genre mixes (genre-mix.js): one per genre you have enough of (the tags tidied into families),
    // and decade mixes where a decade stands out ("90s Hip-Hop"). New each day; the ones you love first.
    if (window.GenreMix) {
      const score = (t) => { const o = playOf(t); return o ? o.n + 3 * recentN(o, 30) : 0; };
      const gm = window.GenreMix.build(own, score);
      if (gm.length) parts.push(grid('genres', 'Genre mixes', gm.map((m) => {
        const b = tile(mosaic(m.list), m.title, m.sub, () => P.playTracks(m.list, 0), `nh-mix nh-genre${m.decade ? ' dec' : ''}`);
        b.dataset.genre = m.genre;
        b.title = `Play ${m.title} · ${m.count} songs`;
        return b;
      }), 12));
      else if (own.length >= 20) parts.push(part('genres', 'Genre mixes', null, h('p', { className: 'hm-note small', textContent: 'Your songs have no genre tags yet. Give them genres (right-click a song → Edit details) and genre mixes appear here.' })));
    }

    // New in your library: albums with songs added in the last 30 days, newest first.
    const albums = new Map();
    for (const t of added) {
      const k = `${(t.albumArtist || t.artist || '').toLowerCase()}|${(t.album || t.title).toLowerCase()}`;
      const a = albums.get(k) || { list: [], at: 0, title: t.album || t.title, artist: t.albumArtist || t.artist || '' };
      a.list.push(t); a.at = Math.max(a.at, t.mtime);
      albums.set(k, a);
    }
    const fresh = [...albums.values()].sort((a, b) => b.at - a.at).slice(0, 24);
    for (const a of fresh) a.list.sort((x, y) => (x.disc - y.disc) || (x.track - y.track) || String(x.path).localeCompare(String(y.path)));
    if (fresh.length) parts.push(grid('fresh', 'New in your library', fresh.map((a) => tile([picOf(a.list.find((t) => t.hasCover) || a.list[0])], a.title,
      [a.artist, a.list.length > 1 ? `${a.list.length} songs` : 'Single'].filter(Boolean).join(' · '), () => P.playTracks(a.list, 0)))));

    // Forgotten favourites: loved or 4 stars and up, not played in 60 days (or not in Nabbit).
    const forgot = shuffled(own.filter((t) => (t.loved || t.rating >= 4) && !(playOf(t) && playOf(t).last > Date.now() - 60 * DAY))).slice(0, 16);
    if (forgot.length) parts.push(songs('forgotten', 'Forgotten favourites', forgot, { sub: (t) => { const o = playOf(t); return `${t.artist || ''} · ${o ? `last played ${Math.round((Date.now() - o.last) / DAY)} days ago` : 'not played in Nabbit yet'}`; } }));

    // Your playlists.
    const pls = (playlists || []).filter((p) => p.items && p.items.length);
    if (pls.length) parts.push(grid('playlists', 'Your playlists', pls.map((pl) => {
      const list = (P.playlistTracks && P.playlistTracks(pl.id)) || pl.items.map((p) => byPath.get(p)).filter(Boolean);
      const t = tile(mosaic(list), pl.name, `${pl.items.length} songs`, () => P.playTracks(list, 0));
      t.title = `Play ${pl.name}`;
      t.oncontextmenu = (e) => { e.preventDefault(); P.openView({ kind: 'playlist', id: pl.id }); };
      return t;
    })));

    // From your other homes: the first songs of your YouTube Music / SoundCloud homes (once loaded there).
    const S = window.Sources;
    for (const [v, name] of [['youtube', 'YouTube Music'], ['soundcloud', 'SoundCloud']]) {
      const data = S && S.peek ? S.peek(v) : null;
      const sec = data && (data.sections || []).find((x) => x.kind === 'songs' && x.items.length);
      if (!sec) continue;
      const list = sec.items.slice(0, 12).map((t) => ({ ...t, stream: true, playable: true }));
      const box2 = songs('elsewhere', `${sec.title} · ${name}`, list, { max: 6 });
      const go = h('button', { type: 'button', className: 'link-btn ap-more', textContent: `Open your ${name} home ▸` });
      go.onclick = () => S.set(v);
      box2.append(go);
      parts.push(box2);
    }

    for (const p of parts) { if (hidden.has(p.dataset.part)) p.classList.add('hidden'); box.append(p); }
    if (own.length && !Object.keys(plays).length) box.append(h('p', { className: 'hm-note small nh-hint', textContent: 'Listen again and On repeat fill in as you play songs (a song counts once half of it has played).' }));
    box.scrollTop = 0;
  }

  function stop() { seq++; root = null; if (io) { io.disconnect(); io = null; } }
  window.NabbitHome = { show, stop };
})();
