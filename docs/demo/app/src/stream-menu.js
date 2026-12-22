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

  // An artist credit split into names ("A, B & C feat. D" → A, B, C, D).
  const splitNames = (s) => String(s || '').split(/\s*(?:,|;|&|\s(?:x|feat\.?|ft\.?|featuring|with)\s)\s*/i).map((x) => x.trim()).filter(Boolean);
  // The song's album link: its own, else YouTube Music's album of that name by that artist.
  async function albumLink(t) {
    if (t.albumUrl) return t.albumUrl;
    if (!t.album) return null;
    let rows = [];
    try { rows = await window.api.musicSearch(`${splitNames(t.artist)[0] || ''} ${t.album}`.trim(), 'albums', 'ytmusic'); } catch { rows = []; }
    const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const hit = (rows || []).find((r) => r.url && norm(r.title) === norm(t.album)) || (rows || []).find((r) => r.url);
    if (!hit && window.Player && window.Player.toast) window.Player.toast(`${t.album} wasn't found on YouTube Music.`);
    return hit ? hit.url : null;
  }
  // The Music Downloader's song or album, with "Soulseek · lossless FLAC" picked once its formats are there.
  async function pickSoulseek(selId) {
    for (let i = 0; i < 60; i++) {
      const sel = document.getElementById(selId);
      if (sel && !sel.closest('.hidden') && [...sel.options].some((o) => o.value === 'slsk:flac')) {
        if (sel.value !== 'slsk:flac') {
          sel.value = 'slsk:flac';
          try { if (selId === 'dl-afmt') audioTouched = true; } catch { /* (the page's own) */ }
          sel.dispatchEvent(new Event('change'));
        }
        return;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  const openAlbumInDownloader = (url, t) => (typeof musicOpen === 'function' ? musicOpen(url, { kind: 'Album', type: 'albums', title: t.album || 'Album', artist: t.artist, artistLinks: t.artistLinks || [], thumbnail: t.thumbnail, url }, false) : null);

  /** t: the song ({ url, title, artist, artistLinks, album, albumUrl, thumbnail, duration }); list: the songs around it (for Play). */
  function open(t, x, y, list = null) {
    close();
    if (!t || !t.url) return;
    const m = h('div', { className: 'lp-ctx sm-ctx', role: 'menu' });
    let flyout = null;
    const shut = () => { if (flyout) { flyout.remove(); flyout = null; } for (const b of m.querySelectorAll('.sm-more.open')) b.classList.remove('open'); };
    const item = (label, fn, { disabled = false, cls = '', host = m } = {}) => {
      const b = h('button', { type: 'button', className: `lp-ctx-i ${cls}`, textContent: label, disabled });
      b.setAttribute('role', 'menuitem');
      b.onclick = () => { close(); fn(); };
      if (host === m) b.addEventListener('pointerenter', shut);
      host.append(b);
      return b;
    };
    const sep = () => m.append(h('div', { className: 'lp-ctx-sep' }));
    const head = (text) => m.append(h('div', { className: 'lp-ctx-h sm-sec', textContent: text }));
    // A row that opens a list beside the menu (on hover, or a click / → key).
    const more = (label, build, { title = '' } = {}) => {
      const b = h('button', { type: 'button', className: 'lp-ctx-i sm-more', textContent: label });
      b.setAttribute('role', 'menuitem'); b.setAttribute('aria-haspopup', 'menu');
      if (title) b.title = title;
      const show = () => {
        if (flyout && flyout._from === b) return;
        shut();
        const f = h('div', { className: 'lp-ctx sm-ctx sm-fly', role: 'menu' });
        f._from = b;
        build(f);
        document.body.append(f);
        const r = b.getBoundingClientRect(), mr = m.getBoundingClientRect(), fr = f.getBoundingClientRect();
        const right = mr.right + fr.width + 6 < innerWidth;
        f.style.left = `${right ? mr.right - 2 : Math.max(4, mr.left - fr.width + 2)}px`;
        f.style.top = `${Math.max(4, Math.min(r.top - 5, innerHeight - fr.height - 8))}px`;
        flyout = f;
        b.classList.add('open');
      };
      b.addEventListener('pointerenter', show);
      b.onclick = () => { show(); const first = flyout && flyout.querySelector('input, button'); if (first) first.focus(); };
      b.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); b.onclick(); } });
      m.append(b);
      return b;
    };

    m.append(h('div', { className: 'lp-ctx-h', textContent: t.title || 'Song' }));
    const one = asItem(t);
    item('Play', () => {
      const q = (list && list.length ? list : [t]).map(asItem);
      const i = Math.max(0, q.findIndex((s) => s.url === t.url));
      window.Player.play(q[i] || one, q, i);
    });
    item('Play next', () => window.Player.queueItems([one], true));
    // Add to queue ▸ : the one playing, another of yours, or a new one.
    if (window.Player.addItemsToQueue) {
      more('Add to queue', (f) => {
        window.Player.queueList.forEach((q, k) => item(q.playing ? `${q.name} (playing)` : q.name, () => window.Player.addItemsToQueue(k, [one]), { host: f, cls: q.playing ? 'sm-cur' : '' }));
        if (window.Player.queueList.length < window.Player.queueMax) { f.append(h('div', { className: 'lp-ctx-sep' })); item('+ New queue', () => window.Player.addItemsToQueue(-1, [one]), { host: f, cls: 'sm-new' }); }
      });
    } else item('Add to queue', () => window.Player.queueItems([one], false));
    // Add to playlist ▸ : find one of yours, or make a new one.
    if (window.Player && window.Player.addSongsToPlaylist) {
      const song = { url: t.url, title: t.title, artist: t.artist, album: t.album, albumUrl: t.albumUrl, thumbnail: t.thumbnail, duration: t.duration, artistLinks: t.artistLinks };
      more('Add to playlist', (f) => {
        const find = h('input', { type: 'text', className: 'sm-find', placeholder: 'Find a playlist', spellcheck: false });
        find.setAttribute('aria-label', 'Find a playlist');
        f.append(find);
        item('+ New playlist', () => window.Player.addSongsToPlaylist(null, [song]), { host: f, cls: 'sm-new' });
        f.append(h('div', { className: 'lp-ctx-sep' }));
        const box = h('div', { className: 'sm-pls' });
        f.append(box);
        const paint = () => {
          box.innerHTML = '';
          const q = find.value.trim().toLowerCase();
          const pls = (window.Player.playlistList || []).filter((pl) => !q || String(pl.name).toLowerCase().includes(q));
          for (const pl of pls) item(pl.name, () => window.Player.addSongsToPlaylist(pl.id, [song]), { host: box });
          if (!pls.length) box.append(h('div', { className: 'sm-none', textContent: q ? 'No playlist by that name' : 'No playlists yet' }));
        };
        find.addEventListener('input', paint);
        find.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { const b = box.querySelector('button'); if (b) b.click(); }
          if (e.key === 'ArrowDown') { e.preventDefault(); const b = f.querySelector('.sm-new, .sm-pls button'); if (b) b.focus(); }
          e.stopPropagation();
        });
        paint();
      });
    }
    if (window.SongInfo) item('Song info', () => window.SongInfo.open(one));
    // 👎 the song, or block its artist (blocks.js).
    if (window.Blocks && window.Player && window.Player.dislikeSong) {
      const dis = window.Blocks.disliked(t);
      item(dis ? 'Remove dislike' : 'Dislike', () => window.Player.dislikeSong(one, !dis));
      const ai = window.AiTags && window.AiTags.of(t);
      if (ai) item(`Not AI (take the tag off ${ai.name})`, () => window.AiTags.notAi(ai.name, true));
      // Block artist ▸ : each artist on it (features too).
      const names = window.Blocks.menuNames(t);
      if (names.length) more('Block artist', (f) => {
        for (const who of names) { const bl = window.Blocks.artistBlocked(who); item(bl ? `Unblock ${who}` : `Block ${who}`, () => window.Player.blockArtist(who, !bl), { host: f }); }
      });
    }

    // ---------- Song ----------
    sep(); head('Song');
    if (typeof window.quickDownloadSong === 'function') {
      const fmt = typeof window.quickDownloadLabel === 'function' ? window.quickDownloadLabel(t) : '';
      item(fmt ? `Download ${fmt}` : 'Download', () => window.quickDownloadSong(t)).title = 'Download the song now, in this format, to the folder you used last';
    }
    if (!isSrv(t.url)) {
      item('Download with options…', () => window.Player.toMusic(() => { if (typeof musicOpen === 'function') musicOpen(t.url, { ...t, type: 'songs' }, false); })).title = 'Open the song in the Music Downloader: pick the format, quality and folder';
      // The song in the Music Downloader, "Soulseek · lossless FLAC" picked: the best copy on Soulseek,
      // else that FLAC from YouTube Music.
      item('Find on Soulseek (other people\'s copies)', () => window.Player.toMusic(async () => {
        if (typeof musicOpen !== 'function') { if (window.FileActions) window.FileActions.soulseek(t); return; }
        try { await musicOpen(t.url, { ...t, type: 'songs' }, false); } catch { /* the card says why */ }
        await pickSoulseek('dl-afmt');
      })).title = 'Open the song in the Music Downloader with "Soulseek · lossless FLAC" picked: the best copy on Soulseek, else the FLAC from YouTube Music';
    } else item('Find on Soulseek (other people\'s copies)', () => { if (window.FileActions) window.FileActions.soulseek(t); }).title = 'Search Soulseek for this song: other people\'s files, often lossless';

    // ---------- Album ----------
    if ((t.album || t.albumUrl) && !isSrv(t.url)) {
      sep(); head(t.album ? `Album · ${t.album}` : 'Album');
      item('View album', () => viewAlbum(t));
      if (t.albumUrl && window.Sources && window.Sources.addAlbumToNabbit) {
        const at = { type: 'albums', kind: 'Album', title: t.album || 'Album', artist: t.artist, artistLinks: t.artistLinks || [], url: t.albumUrl, thumbnail: t.thumbnail };
        item('Add album to Nabbit', () => window.Sources.addAlbumToNabbit(tabOf(t.albumUrl), at)).title = 'Keep the album as one of your Nabbit playlists (its songs stream)';
      }
      if (typeof window.quickDownloadAlbum === 'function') {
        item('Download album', async () => { const u = await albumLink(t); if (u) window.quickDownloadAlbum(u, t.album || t.title); }).title = 'Download the whole album now, in the format used last, into its Artist\\Album folder';
      }
      item('Download album with options…', () => window.Player.toMusic(async () => { const u = await albumLink(t); if (u) openAlbumInDownloader(u, t); })).title = 'Open the album in the Music Downloader: pick its tracks, format and quality';
      item('Find album on Soulseek', () => window.Player.toMusic(async () => {
        const u = await albumLink(t);
        if (!u) return;
        try { await openAlbumInDownloader(u, t); } catch { /* the page says why */ }
        await pickSoulseek('mu-afmt');
      })).title = 'Open the album in the Music Downloader with "Soulseek · lossless FLAC" picked: the best copy on Soulseek, else YouTube Music for what it can\'t send';
    }

    // ---------- Artist ----------
    const links = (t.artistLinks || []).filter((a) => a && a.name);
    const names = links.length ? links.map((a) => a.name) : splitNames(t.artist);
    if (names.length) {
      sep(); head('Artist');
      const main = links[0] || null;
      item(`View artist: ${names[0]}`, () => viewArtist(t, main || { name: names[0] }));
      const feats = names.slice(1, 8);
      const linkOf = (n) => links.find((a) => a.name === n) || { name: n };
      if (feats.length === 1) item(`View feature: ${feats[0]}`, () => viewArtist(t, linkOf(feats[0])));
      else if (feats.length > 1) more(`View features: ${feats.join('; ')}`, (f) => { for (const n of feats) item(n, () => viewArtist(t, linkOf(n)), { host: f }); });
    }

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
  if (window.Loves) window.Loves.on((k) => { for (const b of document.querySelectorAll('.sm-heart')) if ((k === '*' || b.dataset.love === k) && b._paint) b._paint(); });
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
