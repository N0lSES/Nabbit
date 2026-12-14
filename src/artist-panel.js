// The artist panel (Player: click the artist under the song, beside the cover). It covers the cover,
// title and lyrics with who they are: their picture, listeners, tags, a short bio, their upcoming
// their top songs, what you have of theirs and similar artists. ✕ or Esc goes back.
// main.js finds it (artist-info: their YouTube Music / SoundCloud / server page and Last.fm).
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  const big = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const asItem = (t) => (typeof playItem === 'function' ? playItem(t) : t);
  const host = $('lp-now'), names = $('lp-np-artist');
  if (!host || !names) return;
  let panel = null, seq = 0;

  function close() { if (panel) { panel.remove(); panel = null; host.classList.remove('apn-open'); } seq++; }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel && !document.querySelector('.te-dlg, .lp-ctx')) { e.stopPropagation(); close(); } }, true);
  // An artist under the song (your file's, or a streamed song's linked one): this panel, not their page.
  names.addEventListener('click', (e) => {
    const b = e.target.closest('.lp-artist-link');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const link = b.dataset.url || '';
    open({ name: b.dataset.artist || b.textContent.trim(), url: link });
  }, true);

  async function open({ name, url = '' }) {
    if (!name && !url) return;
    close();
    // Back / forward: this panel is a place too (going elsewhere closes it).
    if (window.Nav) window.Nav.record(`apn:${url || name}`, () => open({ name, url }), { leave: close });
    const my = ++seq;
    panel = h('div', { className: 'apn', role: 'dialog' });
    panel.setAttribute('aria-label', `About ${name}`);
    const x = h('button', { type: 'button', className: 'apn-x', textContent: '✕', title: 'Back to the song (Esc)' });
    x.onclick = close;
    const body = h('div', { className: 'apn-body' }, h('div', { className: 'apn-hero apn-loading' }, h('div', { className: 'apn-name', textContent: name }), h('p', { className: 'hm-note', textContent: 'Looking them up…' })));
    panel.append(x, body);
    host.append(panel);
    host.classList.add('apn-open');
    let a;
    try { a = await window.api.artistInfo({ name, url: url || null }); } catch (e) { if (my === seq) { body.textContent = ''; body.append(h('div', { className: 'apn-hero' }, h('div', { className: 'apn-name', textContent: name }), h('p', { className: 'hm-note', textContent: errText(e) }))); } return; }
    if (my !== seq) return;
    paint(body, a, name, my);
  }

  function paint(body, a, asked, my) {
    body.textContent = '';
    const nm = a.name || asked;
    // ----- Who -----
    const pic = h('div', { className: 'apn-pic' });
    if (a.picture) { const img = h('img', { src: a.picture, alt: '' }); img.onerror = () => img.remove(); pic.append(img); }
    const facts = [a.listeners ? `${big(a.listeners)} listeners` : null, a.plays ? `${big(a.plays)} plays on Last.fm` : null, !a.listeners && a.subs ? a.subs : null].filter(Boolean).join(' · ');
    const page = h('button', { type: 'button', className: 'ghost small', textContent: 'Artist page' });
    page.onclick = () => { if (a.url && window.Sources) window.Sources.openArtist(a.url, { title: nm, thumbnail: a.picture }); else if (window.Sources) window.Sources.openArtistNamed(nm); };
    const hero = h('div', { className: 'apn-hero' }, pic,
      h('div', { className: 'apn-kind', textContent: 'Artist' }),
      h('div', { className: 'apn-name', textContent: nm }),
      facts ? h('div', { className: 'apn-facts', textContent: facts }) : null,
      a.tags && a.tags.length ? h('div', { className: 'apn-tags' }, ...a.tags.map((t) => h('span', { className: 'apn-tag', textContent: t }))) : null,
      h('div', { className: 'apn-acts' }, a.topSongs.length ? playBtn(a.topSongs, 'Play top songs', nm, a) : null, page, watchBtn(nm)));
    body.append(hero);
    // ----- About -----
    if (a.bio) {
      const p = h('p', { className: 'apn-bio', textContent: a.bio, title: 'Click for more' });
      p.onclick = () => p.classList.toggle('open');
      body.append(sec('About', p, a.bioFrom ? h('div', { className: 'apn-src', textContent: `From ${a.bioFrom}` }) : null));
    }
    // ----- Top songs -----
    if (a.topSongs.length) {
      const ol = h('ol', { className: 'apn-songs' });
      a.topSongs.forEach((t, i) => {
        const li = h('li', { className: 'apn-song', tabIndex: 0, title: `Play ${t.title}` }, h('span', { className: 'apn-n', textContent: String(i + 1) }),
          t.thumbnail ? h('img', { src: t.thumbnail, alt: '', loading: 'lazy' }) : h('span', { className: 'apn-ph' }),
          h('span', { className: 'apn-st' }, h('b', { textContent: t.title }), h('i', { textContent: [t.album, clock(t.duration)].filter(Boolean).join(' · ') })));
        const go = () => { const q = a.topSongs.map((s) => asItem({ ...s, artist: s.artist || nm })); window.Player.play(q[i], q, i); };
        li.onclick = go;
        li.onkeydown = (e) => { if (e.key === 'Enter') go(); };
        if (window.StreamMenu) window.StreamMenu.attach(li, { ...t, artist: t.artist || nm }, a.topSongs);
        ol.append(li);
      });
      body.append(sec('Top songs', ol));
    }
    // ----- Yours -----
    window.Player.library().then((lib) => {
      if (my !== seq) return;
      const want = norm(nm);
      const mine = (lib.tracks || []).filter((t) => t.playable && !t.hasVideo && (norm(t.albumArtist) === want || String(t.artist || '').split(/\s*(?:;|,|&| feat\.? )\s*/i).some((n) => norm(n) === want)));
      if (!mine.length) return;
      const albums = [...new Set(mine.map((t) => t.album).filter(Boolean))];
      const play = h('button', { type: 'button', className: 'ghost small', textContent: '▶ Play' });
      play.onclick = () => window.Player.playTracks(mine.slice().sort((x, y) => (x.year || 0) - (y.year || 0) || String(x.album).localeCompare(String(y.album)) || (x.disc || 0) - (y.disc || 0) || (x.track || 0) - (y.track || 0)), 0);
      const open = h('button', { type: 'button', className: 'link-btn', textContent: 'Show them' });
      open.onclick = () => { close(); window.Player.openView({ kind: 'all', artist: mine[0].albumArtist || nm }); };
      const node = sec('In your library', h('p', { className: 'apn-mine', textContent: `${mine.length} song${mine.length === 1 ? '' : 's'}${albums.length ? ` from ${albums.length} album${albums.length === 1 ? '' : 's'}` : ''}` }), h('div', { className: 'apn-acts' }, play, open));
      // (after their top songs, else right under who they are: this used to go after a Concerts section
      // that's gone, so it threw and never showed)
      const songs = body.querySelector('.apn-songs');
      (songs ? songs.closest('.apn-sec') : hero).after(node);
    }).catch(() => {});
    // ----- Similar -----
    if (a.similar && a.similar.length) {
      const row = h('div', { className: 'apn-similar' });
      for (const s of a.similar) {
        const b = h('button', { type: 'button', className: 'apn-chip', title: `About ${s.name}` }, s.thumbnail ? h('img', { src: s.thumbnail, alt: '' }) : null, h('span', { textContent: s.name }));
        b.onclick = () => open({ name: s.name, url: s.url || '' });
        row.append(b);
      }
      body.append(sec('You might also like', row));
    }
    if (a.lastfmUrl) {
      const l = h('button', { type: 'button', className: 'link-btn dim', textContent: 'On Last.fm ↗' });
      l.onclick = () => window.api.openExternal(a.lastfmUrl);
      body.append(h('div', { className: 'apn-foot' }, l));
    }
  }
  // Watch: a notification when they announce a release, and the day it's out (upcoming-ui.js).
  function watchBtn(nm) {
    if (!window.Upcoming) return null;
    const b = h('button', { type: 'button', className: 'ghost small apn-watch' });
    const paint = () => { const on = window.Upcoming.isWatched(nm); b.textContent = on ? '◉ Watching' : '○ Watch'; b.setAttribute('aria-pressed', String(on)); b.title = on ? `Stop watching ${nm}` : `Get told when ${nm} announces a release`; };
    b.onclick = () => window.Upcoming.toggle(nm).then(paint).catch(() => {});
    window.Upcoming.load().then(paint);
    paint();
    return b;
  }
  function sec(title, ...kids) { return h('section', { className: 'apn-sec' }, h('h4', { className: 'apn-h', textContent: title }), ...kids); }
  function playBtn(songs, label, nm) {
    const b = h('button', { type: 'button', className: 'primary small', textContent: label });
    b.onclick = () => { const q = songs.map((s) => asItem({ ...s, artist: s.artist || nm })); window.Player.play(q[0], q, 0); };
    return b;
  }
  window.ArtistPanel = { open, close };
})();
