// Right-click a streamed song (YouTube Music, SoundCloud: in Player mode's tabs, artist and album pages,
// Nabbit Home, Nabbit Holes, playlists): Play, Play next, Add to queue; Add to playlist; Download (straight away, in the format and folder
// used last); Download… (the song in the Music Downloader, with its download options); Find on Soulseek;
// Open the song's page (or copy its link);
// View artist and View album (in the YouTube Music / SoundCloud tab).
(() => {
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  const asItem = (t) => (typeof playItem === 'function' ? playItem(t) : t);
  const isSc = (u) => /soundcloud\.com/i.test(String(u || ''));
  const isSrv = (u) => String(u || '').startsWith('nabbit-server://');
  const where = (u) => (isSrv(u) ? 'your server' : isSc(u) ? 'SoundCloud' : 'YouTube Music');
  const tabOf = (u) => (isSrv(u) ? 'server' : isSc(u) ? 'soundcloud' : 'youtube');
  function close() { for (const m of document.querySelectorAll('.sm-ctx')) m.remove(); }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.sm-ctx')) close(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  addEventListener('blur', close);

  // The song's album page: its link, else YouTube Music's album of that name by that artist.
  async function viewAlbum(t) {
    if (window.SongLinks) { window.SongLinks.goAlbum(t, true); return 'youtube'; } // with the song picked out
    const v = isSc(t.url) ? 'soundcloud' : 'youtube';
    if (t.albumUrl) { window.Sources.openAlbum(tabOf(t.albumUrl), { type: 'albums', kind: 'Album', title: t.album || 'Album', artist: t.artist, artistLinks: t.artistLinks || [], url: t.albumUrl, thumbnail: t.thumbnail }); return; }
    let rows = [];
    try { rows = await window.api.musicSearch(`${String(t.artist || '').split(/,|&/)[0]} ${t.album}`.trim(), 'albums', 'ytmusic'); } catch { rows = []; }
    const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const hit = (rows || []).find((r) => r.url && norm(r.title) === norm(t.album)) || (rows || []).find((r) => r.url);
    if (hit) window.Sources.openAlbum('youtube', hit);
    else if (window.Player && window.Player.toast) window.Player.toast(`${t.album} wasn't found on ${where(t.url)}.`);
    return v;
  }
  function viewArtist(t, a) {
    if (a && a.url) window.Sources.openArtist(a.url, { title: a.name });
    else window.Sources.openArtistNamed(a ? a.name : String(t.artist || '').split(/\s*(?:,|&| x | feat\.?)\s*/i)[0]);
  }

  /** t: the song ({ url, title, artist, artistLinks, album, albumUrl, thumbnail, duration }); list: the songs around it (for Play). */
  function open(t, x, y, list = null) {
    close();
    if (!t || !t.url) return;
    const m = h('div', { className: 'lp-ctx sm-ctx', role: 'menu' });
    const item = (label, fn, { disabled = false, cls = '' } = {}) => {
      const b = h('button', { type: 'button', className: `lp-ctx-i ${cls}`, textContent: label, disabled });
      b.setAttribute('role', 'menuitem');
      b.onclick = () => { close(); fn(); };
      m.append(b);
      return b;
    };
    const sep = () => m.append(h('div', { className: 'lp-ctx-sep' }));
    m.append(h('div', { className: 'lp-ctx-h', textContent: t.title || 'Song' }));
    const one = asItem(t);
    item('Play', () => {
      const q = (list && list.length ? list : [t]).map(asItem);
      const i = Math.max(0, q.findIndex((s) => s.url === t.url));
      window.Player.play(q[i] || one, q, i);
    });
    item('Play next', () => window.Player.queueItems([one], true));
    item('Add to queue', () => window.Player.queueItems([one], false));
    if (window.SongInfo) item('Song info', () => window.SongInfo.open(one));
    // Add to playlist: one of yours, or a new one.
    if (window.Player && window.Player.addSongsToPlaylist) {
      sep();
      m.append(h('div', { className: 'lp-ctx-h', textContent: 'Add to playlist' }));
      const song = { url: t.url, title: t.title, artist: t.artist, album: t.album, albumUrl: t.albumUrl, thumbnail: t.thumbnail, duration: t.duration, artistLinks: t.artistLinks };
      for (const pl of (window.Player.playlistList || []).slice(0, 30)) item(pl.name, () => window.Player.addSongsToPlaylist(pl.id, [song]), { cls: 'sub' });
      item('+ New playlist', () => window.Player.addSongsToPlaylist(null, [song]), { cls: 'sub' });
    }
    sep();
    if (typeof window.quickDownloadSong === 'function') item('Download', () => window.quickDownloadSong(t)).title = 'Download the song now, in the format and folder you used last';
    if (!isSrv(t.url)) item('Download…', () => window.Player.toMusic(() => { if (typeof musicOpen === 'function') musicOpen(t.url, { ...t, type: 'songs' }, false); })).title = 'Open the song in the Music Downloader, to download it';
    item('Find on Soulseek', () => { if (window.FileActions) window.FileActions.soulseek(t); });
    sep();
    // Its artists (each one, when there are several) and its album.
    const links = (t.artistLinks || []).filter((a) => a && a.name);
    if (links.length > 1) { m.append(h('div', { className: 'lp-ctx-h', textContent: 'View artist' })); for (const a of links.slice(0, 6)) item(a.name, () => viewArtist(t, a), { cls: 'sub' }); }
    else item(`View artist${links[0] ? `: ${links[0].name}` : t.artist ? `: ${String(t.artist).split(/\s*(?:,|&)\s*/)[0]}` : ''}`, () => viewArtist(t, links[0]), { disabled: !links.length && !t.artist });
    item(`View album${t.album ? `: ${t.album}` : ''}`, () => viewAlbum(t), { disabled: !t.albumUrl && !t.album });
    sep();
    if (isSrv(t.url)) { document.body.append(m); place(m, x, y); return; }
    item(`Open on ${where(t.url)} ↗`, () => window.api.openExternal(t.url));
    item('Copy link', () => { try { navigator.clipboard.writeText(t.url); if (window.Player && window.Player.toast) window.Player.toast('Link copied'); } catch { /* not allowed */ } });
    document.body.append(m);
    place(m, x, y);
  }
  function place(m, x, y) {
    if (m.lastChild && m.lastChild.classList.contains('lp-ctx-sep')) m.lastChild.remove();
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 8))}px`;
    m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 8))}px`;
    const first = m.querySelector('button:not(:disabled)'); if (first) first.focus();
  }
  // A song row's own buttons, at its right: ♥ (love it: loves.js) and ⋮ (this menu, as a click).
  // Shown while the row's hovered or focused; a loved song's ♥ always.
  function acts(node, t, list) {
    if (!window.Loves || node.querySelector('.sm-acts')) return;
    const box = h('span', { className: 'sm-acts' });
    const love = h('button', { type: 'button', className: 'sm-heart', textContent: '♥' });
    love.dataset.love = window.Loves.keyOf(t);
    const paint = () => { const on = window.Loves.has(t); love.classList.toggle('on', on); love.setAttribute('aria-pressed', String(on)); love.title = on ? 'Loved (click to take it back)' : 'Love this song'; node.classList.toggle('sm-loved', on); };
    paint();
    love.setAttribute('aria-label', 'Love this song');
    const dots = h('button', { type: 'button', className: 'sm-dots', title: 'More…', innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="18.5" r="1.6"/></svg>' });
    dots.setAttribute('aria-label', 'More…'); dots.setAttribute('aria-haspopup', 'menu');
    const stop = (e) => e.stopPropagation();
    for (const b of [love, dots]) { b.addEventListener('dblclick', stop); b.addEventListener('keydown', stop); b.addEventListener('pointerdown', stop); }
    love.onclick = (e) => { e.stopPropagation(); window.Loves.toggle(t); };
    dots.onclick = (e) => { e.stopPropagation(); const r = dots.getBoundingClientRect(); open(t, r.left, r.bottom + 2, typeof list === 'function' ? list() : list); };
    box.append(love, dots);
    // Beside its length (inside that cell, so the row's columns stay as they are), else at the end.
    const cell = node.querySelector(':scope > .d, :scope > .r-dur, :scope > .rl-d');
    if (cell) { cell.classList.add('sm-dcell'); cell.prepend(box); } else { node.append(box); node.classList.add('sm-has'); }
    love._paint = paint;
  }
  // Loved or not, anywhere: every ♥ for that song follows.
  if (window.Loves) window.Loves.on((k) => { for (const b of document.querySelectorAll('.sm-heart')) if (b.dataset.love === k && b._paint) b._paint(); });
  // On a row or tile: right-click (or the menu key) opens it.
  // Each row's song, for anything that only has the row (the lists' badges, looking it up on hover).
  const items = window.SongItems || (window.SongItems = new WeakMap());
  function attach(node, t, list = null) {
    if (!node || !t || !t.url) return;
    items.set(node, t);
    node.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); open(t, e.clientX, e.clientY, typeof list === 'function' ? list() : list); });
    if (node.matches('li, .result') && !node.closest('.lp-alt-menu')) acts(node, t, list);
    // Its title and album as links (song-links.js).
    if (window.SongLinks) window.SongLinks.bind(node, t, list);
  }
  window.StreamMenu = { open, attach, close };
})();
