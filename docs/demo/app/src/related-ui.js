// Related (Player → beside the song, under Lyrics): YouTube Music's Related tab for whatever is playing —
// You might also like, Recommended playlists, Other performances, Similar artists, More from …, About
// the artist. Your files, SoundCloud and your server's songs are found on YouTube Music first (main.js:
// ytm-related). Lyrics and Related are drop-downs (their open / closed kept), as in Audio Tools.
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  const asItem = (t) => (typeof playItem === 'function' ? playItem(t) : t);
  const sec = $('lp-sec-related'), lyr = $('lp-sec-lyrics'), box = $('lp-related'), sub = $('lp-rel-sub');
  if (!sec || !box) return;
  // Open or closed, as you left them.
  const KEY = 'nabbit.lpSecs';
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); if ('lyrics' in v) lyr.open = !!v.lyrics; if ('related' in v) sec.open = !!v.related; } catch { /* defaults */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ lyrics: lyr.open, related: sec.open })); } catch { /* not kept */ } };
  lyr.addEventListener('toggle', keep);
  sec.addEventListener('toggle', () => { keep(); if (sec.open) load(); });

  let shownFor = '', seq = 0;
  async function load(force = false) {
    const P = window.Player;
    const id = (P && P.songId) || '';
    if (!sec.open) return;
    if (!id) { shownFor = ''; box.textContent = ''; box.append(h('p', { className: 'lp-nolyr', textContent: 'Play something to see what’s related.' })); return; }
    if (id === shownFor && !force) return;
    shownFor = id;
    // Data saver: only when you ask.
    if (!force && (window.NabbitLite && window.NabbitLite.dataSaver)) { ++seq; window.NabbitLite.waitNote(box, 'related music', () => load(true)); return; }
    const my = ++seq;
    const now = P.nowInfo || {};
    box.textContent = '';
    box.append(h('p', { className: 'lp-nolyr', textContent: 'Finding related music…' }));
    let r;
    try { r = await window.api.ytmRelated({ url: now.url || '', title: now.title || '', artist: String(now.artist || '').split(/\s*;\s*/)[0], duration: now.duration || 0 }); } catch (e) {
      if (my !== seq) return;
      box.textContent = '';
      const again = h('button', { type: 'button', className: 'link-btn', textContent: 'Try again' });
      again.onclick = () => load(true);
      box.append(h('p', { className: 'lp-nolyr' }, `${errText(e)} `, again));
      return;
    }
    if (my !== seq) return;
    paint(r, now);
  }
  function paint(r, now) {
    box.textContent = '';
    if (!r || r.notFound) { box.append(h('p', { className: 'lp-nolyr', textContent: `${now.title || 'This song'} isn’t on YouTube Music, so there’s nothing related.` })); return; }
    if (r.matched && (r.matched.title || '').toLowerCase() !== String(now.title || '').toLowerCase()) box.append(h('p', { className: 'rl-match', textContent: `As “${r.matched.title}”${r.matched.artist ? ` by ${r.matched.artist}` : ''} on YouTube Music` }));
    if (!r.sections.length) { box.append(h('p', { className: 'lp-nolyr', textContent: 'YouTube Music has nothing related for this one.' })); return; }
    for (const s of r.sections) box.append(section(s));
  }
  function section(s) {
    const wrap = h('section', { className: 'rl-sec' }, h('h4', { className: 'rl-h', textContent: s.title }));
    if (s.kind === 'about') {
      const p = h('p', { className: 'rl-about', textContent: s.text, title: 'Click for more' });
      p.onclick = () => p.classList.toggle('open');
      if (s.subtitle) wrap.append(h('div', { className: 'rl-sub', textContent: s.subtitle }));
      wrap.append(p);
      return wrap;
    }
    if (s.kind === 'songs') {
      const ol = h('ol', { className: 'rl-songs' });
      const items = window.Blocks ? s.items.filter((t) => !window.Blocks.hides(t)) : s.items; // (blocks.js)
      items.forEach((t, i) => {
        const pic = t.thumbnail ? h('img', { src: t.thumbnail, alt: '', loading: 'lazy' }) : h('span', { className: 'rl-ph' });
        const li = h('li', { className: `rl-song${i >= 5 ? ' rl-x hidden' : ''}`, tabIndex: 0, title: `Play ${t.title}` }, pic,
          h('span', { className: 'rl-st' }, (() => { const b = h('b', { textContent: t.title }); if (window.AiTags) window.AiTags.mark(b, t); return b; })(), h('i', { textContent: [t.artist, t.album].filter(Boolean).join(' · ') })),
          h('span', { className: 'rl-d', textContent: clock(t.duration) }));
        const go = () => { const q = items.map(asItem); window.Player.play(q[i], q, i); };
        li.onclick = go;
        li.onkeydown = (e) => { if (e.key === 'Enter') go(); };
        li.dataset.playUrl = t.url;
        if (window.StreamMenu) window.StreamMenu.attach(li, t, items);
        ol.append(li);
      });
      wrap.append(ol);
      if (items.length > 5) { const b = h('button', { type: 'button', className: 'link-btn rl-more', textContent: `+ ${items.length - 5} more` }); b.onclick = () => { for (const x of ol.querySelectorAll('.rl-x')) x.classList.remove('hidden'); b.remove(); }; wrap.append(b); }
      return wrap;
    }
    // Tiles: playlists, albums, videos (other performances), artists — a row to scroll.
    const row = h('div', { className: 'rl-tiles' });
    for (const t of s.items) {
      const art = t.type === 'artists';
      const tile = h('button', { type: 'button', className: `rl-tile${art ? ' artist' : ''}`, title: art ? `About ${t.title}` : t.type === 'songs' ? `Play ${t.title}` : `Open ${t.title}` },
        h('span', { className: 'rl-art' }, t.thumbnail ? h('img', { src: t.thumbnail, alt: '', loading: 'lazy' }) : null),
        h('span', { className: 'rl-tt', textContent: t.title }),
        h('span', { className: 'rl-ts', textContent: art ? (t.subs || 'Artist') : [t.kind, t.artist || t.note].filter(Boolean).join(' · ') }));
      tile.onclick = () => {
        if (art) { if (window.ArtistPanel) window.ArtistPanel.open({ name: t.title, url: t.url }); else if (window.Sources) window.Sources.openArtist(t.url, t); }
        else if (t.type === 'songs') { const songs = s.items.filter((x) => x.type === 'songs').map(asItem); const i = Math.max(0, songs.findIndex((x) => x.url === t.url)); window.Player.play(songs[i], songs, i); }
        else if (window.Sources) window.Sources.openAlbum('youtube', t);
      };
      if (t.type === 'songs' && window.StreamMenu) window.StreamMenu.attach(tile, t, s.items.filter((x) => x.type === 'songs'));
      row.append(tile);
    }
    wrap.append(row);
    return wrap;
  }
  // The song changes: Related follows (only while it's open).
  setInterval(() => { const id = (window.Player && window.Player.songId) || ''; if (sec.open && id !== shownFor) load(); }, 800);
  window.Related = { reload: () => load(true) };
})();
