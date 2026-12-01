// Song info (right-click a song → Song info): a page about one song, in Player mode's main area.
//   the song     its cover, title, artist and album (links), year, length; Play / Play next / Add to queue
//   you          how often you've played it in Nabbit (your history, every year), first and last time;
//                your Last.fm scrobbles of it; loved, your rating
//   about        Last.fm's description and tags, its listeners and plays worldwide (your own Last.fm
//                API key, Settings → Last.fm)
//   sound        key and tempo (the DJ analysis: your files, or a streamed song once it's been fetched
//                whole); your file's format (codec, sample rate, bit depth, bitrate, channels, size)
(() => {
  const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); for (const k of kids.flat()) if (k != null && k !== false) e.append(k); return e; };
  const isLocal = (t) => !!(t && t.path && !t.stream && !t.url);
  const fmtTime = (s) => { s = Math.round(Number(s) || 0); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; };
  const fmtLong = (s) => { s = Math.round(Number(s) || 0); const hrs = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return hrs ? `${hrs} h ${m} min` : `${m} min`; };
  const big = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n.toLocaleString());
  const day = (ms) => (ms ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');
  const firstArtist = (t) => String(t.artist || '').split(/\s*(?:,|&| x | feat\.?| ft\.?)\s*/i)[0];

  function card(title, ...kids) { return h('section', { className: 'si-card' }, h('h3', { className: 'ap-title' }, h('span', { textContent: title })), ...kids); }
  function facts(rows) {
    const dl = h('dl', { className: 'si-facts' });
    for (const [k, v] of rows) if (v != null && v !== '') dl.append(h('dt', { textContent: k }), h('dd', {}, v));
    return dl;
  }
  const btn = (label, fn, cls = 'ghost small') => { const b = h('button', { type: 'button', className: cls, textContent: label }); b.onclick = fn; return b; };

  function open(t0) {
    if (!t0 || !window.Sources || !window.Sources.page) return;
    // A file of yours: its full library entry (format, plays, loved, rating).
    const t = isLocal(t0) && window.Player && window.Player.trackOf ? (window.Player.trackOf(t0.path) || t0) : t0;
    const key = `song:${isLocal(t) ? t.path : t.url}`;
    if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
    window.Sources.page('Song info', (box) => fill(box, t), key);
  }

  async function fill(box, t) {
    const local = isLocal(t);
    // ---------- The song ----------
    const pic = h('div', { className: 'si-pic' });
    const setPic = (u) => { if (u) { pic.style.backgroundImage = `url("${u}")`; pic.classList.add('on'); } };
    if (local) { if (window.Player && window.Player.coverOf) window.Player.coverOf(t.path).then(setPic).catch(() => {}); }
    else setPic([t.thumbnail, t.art].find((u) => typeof u === 'string' && /^(https:|nbcover:|data:image\/)/.test(u)));
    const who = h('div', { className: 'si-who' });
    const links = (t.artistLinks && t.artistLinks.length) ? t.artistLinks : String(t.artist || '').split(/\s*(?:,|&| x | feat\.?| ft\.?)\s*/i).filter(Boolean).map((name) => ({ name }));
    links.forEach((a, i) => {
      if (i) who.append(', ');
      const b = h('button', { type: 'button', className: 'link-btn artist-link', textContent: a.name });
      b.onclick = () => { if (window.SongLinks) window.SongLinks.openArtist(a.name, a.url); };
      who.append(b);
    });
    const alb = h('div', { className: 'si-alb' });
    if (t.album) {
      const b = h('button', { type: 'button', className: 'link-btn', textContent: t.album });
      b.onclick = () => { if (window.SongLinks) window.SongLinks.goAlbum(t, true); };
      alb.append(b);
    }
    const bits = [t.year ? String(t.year) : '', t.duration ? fmtTime(t.duration) : '', t.genre || ''].filter(Boolean).join(' · ');
    if (bits) alb.append(h('span', { className: 'si-dim', textContent: `${t.album ? ' · ' : ''}${bits}` }));
    const acts = h('div', { className: 'si-acts' });
    const P = window.Player;
    if (local) {
      acts.append(btn('Play', () => P.playFiles([t.path], 0), 'primary small'), btn('Play next', () => P.queueFiles([t.path], true)), btn('Add to queue', () => P.queueFiles([t.path], false)));
      acts.append(btn('Show in folder', () => window.api.showItem(t.path)));
      if (window.TagEditor) acts.append(btn('Edit details…', () => window.TagEditor.open([t.path])));
    } else {
      const one = { url: t.url, title: t.title, artist: t.artist, artistLinks: t.artistLinks, album: t.album, albumUrl: t.albumUrl, thumbnail: t.thumbnail, duration: t.duration };
      acts.append(btn('Play', () => P.play(one), 'primary small'), btn('Play next', () => P.queueItems([one], true)), btn('Add to queue', () => P.queueItems([one], false)));
    }
    box.append(h('div', { className: 'si-hero' }, pic,
      h('div', { className: 'si-head' }, h('div', { className: 'apn-kind', textContent: 'Song' }), h('div', { className: 'si-title', textContent: t.title || 'Untitled' }), who, alt(alb), acts)));
    function alt(x) { return x.childNodes.length ? x : null; }

    const grid = h('div', { className: 'si-grid' });
    box.append(grid);
    const you = card('You'), about = card('About'), sound = card('Sound');
    you.append(h('p', { className: 'hm-note', textContent: 'Counting…' }));
    about.append(h('p', { className: 'hm-note', textContent: 'Looking it up…' }));
    sound.append(h('p', { className: 'hm-note', textContent: 'Reading the song…' }));
    grid.append(you, about, sound);

    // ---------- You, and about (Last.fm) ----------
    window.api.songInfo({ artist: firstArtist(t) || t.artist || '', title: t.title || '' }).then((r) => {
      const lf = r && r.lf, hist = (r && r.hist) || {};
      you.textContent = ''; you.append(h('h3', { className: 'ap-title' }, h('span', { textContent: 'You' })));
      const stars = local && t.rating ? '★'.repeat(t.rating) + '☆'.repeat(Math.max(0, 5 - t.rating)) : '';
      const scrobbles = lf && lf.yourPlays != null ? lf.yourPlays : local && t.lfPlays ? t.lfPlays : null;
      you.append(facts([
        ['Played in Nabbit', hist.plays ? `${hist.plays.toLocaleString()} time${hist.plays === 1 ? '' : 's'} · ${fmtLong(hist.secs)}` : 'Not yet'],
        ['First heard', hist.first ? day(hist.first) : ''],
        ['Last played', hist.last ? day(hist.last) : local && t.lfLast ? day(t.lfLast) : ''],
        ['Last.fm scrobbles', scrobbles != null ? scrobbles.toLocaleString() : ''],
        ['Loved', (local && t.loved) || (lf && lf.loved) ? '♥ Yes' : ''],
        ['Your rating', stars],
      ]));
      about.textContent = ''; about.append(h('h3', { className: 'ap-title' }, h('span', { textContent: 'About' })));
      if (!lf) {
        about.append(h('p', { className: 'hm-note', textContent: r && r.lastfmKey ? 'Last.fm has nothing about this song.' : 'Add your free Last.fm API key (Settings → Last.fm) for its description, tags and how many people listen to it.' }));
        return;
      }
      if (lf.about) about.append(h('p', { className: 'si-about', textContent: lf.about }));
      if (lf.tags.length) about.append(h('div', { className: 'si-tags' }, lf.tags.map((x) => h('span', { className: 'si-tag', textContent: x }))));
      about.append(facts([['Listeners', big(lf.listeners)], ['Plays worldwide', big(lf.plays)]]));
      if (lf.url) { const a = btn('On Last.fm ↗', () => window.api.openExternal(lf.url), 'linkish'); about.append(a); }
    }).catch(() => {
      you.textContent = ''; you.append(h('h3', { className: 'ap-title' }, h('span', { textContent: 'You' })), h('p', { className: 'hm-note', textContent: 'Couldn’t read your history just now.' }));
      about.lastChild.textContent = 'Couldn’t reach Last.fm just now.';
    });

    // ---------- Sound ----------
    const fmt = local ? [t.codec, t.rate ? `${(t.rate / 1000).toFixed(t.rate % 1000 ? 1 : 0)} kHz` : '', t.bits ? `${t.bits}-bit` : '', t.kbps ? `${t.kbps} kbps` : '', t.channels === 1 ? 'mono' : t.channels === 2 ? 'stereo' : t.channels ? `${t.channels} channels` : ''].filter(Boolean).join(' · ') : '';
    const an = P && P.analysisOf ? await Promise.race([P.analysisOf(t), new Promise((r) => setTimeout(() => r(undefined), 20000))]).catch(() => null) : null;
    if (!box.isConnected) return;
    sound.textContent = ''; sound.append(h('h3', { className: 'ap-title' }, h('span', { textContent: 'Sound' })));
    const keyName = an && an.key ? `${an.key}${an.camelot ? ` (${an.camelot})` : ''}` : '';
    sound.append(facts([
      ['Key', keyName || (an === undefined ? 'Still working it out…' : '')],
      ['Tempo', an && an.bpm ? `${Math.round(an.bpm * 10) / 10} BPM` : ''],
      ['Drops', an && Array.isArray(an.drops) ? (an.drops.length ? an.drops.map((d) => fmtTime(d.t)).join(', ') : 'None') : ''],
      ['Format', fmt],
      ['Size', local && t.size ? `${(t.size / 1048576).toFixed(1)} MB` : ''],
      ['File', local ? t.path : ''],
    ]));
    if (!an && !local) sound.append(h('p', { className: 'hm-note', textContent: 'Its key and tempo are worked out once it’s been played (or downloaded whole).' }));
  }

  window.SongInfo = { open };
})();
