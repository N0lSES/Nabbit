// One search bar for everything, in the window's top strip (Ctrl+K). Words: songs from your library,
// then YouTube Music's songs, albums and artists, and the downloaders' own searches. A link: open it in
// the downloader it belongs to, or play it. Arrows move, Enter opens, Esc closes.
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  const box = $('gs-input');
  if (!api || !box) return;
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  const panel = h('div', { className: 'gs-panel hidden', id: 'gs-panel', role: 'listbox' });
  panel.setAttribute('aria-label', 'Search results');
  document.body.append(panel);
  box.setAttribute('aria-controls', 'gs-panel');

  let seq = 0, timer = null, rows = [], at = -1, lib = null, libAt = 0;
  const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const isLink = (v) => /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(v) && !/\s/.test(v) && /[./]/.test(v);
  const clock = (s) => { s = Math.round(s || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };

  // ---------- Where things go ----------
  const toolTab = (mode) => document.querySelector(`.tab[data-tool="download"][data-mode="${mode}"]`) || document.querySelector(`.tab[data-mode="${mode}"]`);
  function inDownloader(mode, text) {
    if (window.Player && window.Player.toToolbox) window.Player.toToolbox();
    const tab = toolTab(mode);
    if (tab && !tab.classList.contains('active')) tab.click();
    setTimeout(() => {
      const url = $('dl-url');
      if (!url) return;
      url.value = text;
      if (typeof dlSearch === 'function') dlSearch();
    }, 60);
  }
  // Where you are: a downloader (Toolbox), a Player tab that has its own search (YouTube Music,
  // SoundCloud, Spotify, your server), or elsewhere. The bar searches there first.
  function here() {
    const player = document.body.classList.contains('mode-player');
    if (!player) {
      const t = document.querySelector('.tab.active');
      if (t && t.dataset.tool === 'download' && /^(video|music)$/.test(t.dataset.mode || '')) return { kind: 'dl', mode: t.dataset.mode };
      return { kind: 'tool' };
    }
    const v = window.Sources && window.Sources.get ? window.Sources.get() : '';
    if (v && window.Sources.canSearch && window.Sources.canSearch(v)) return { kind: 'tab', v, name: window.Sources.nameOf(v) };
    return { kind: 'player' };
  }
  const toPlayer = () => { if (window.Player && window.Player.toPlayer) window.Player.toPlayer(); };
  const playItem = (r) => ({ url: r.url, title: r.title, artist: r.artist, artistLinks: r.artistLinks || [], album: r.album || null, albumUrl: r.albumUrl || null, thumbnail: r.thumbnail || null, duration: r.duration || 0, ...(r.explicit ? { explicit: true } : {}) });

  // ---------- Drawing ----------
  function close() { panel.classList.add('hidden'); box.setAttribute('aria-expanded', 'false'); at = -1; }
  function open() { panel.classList.remove('hidden'); box.setAttribute('aria-expanded', 'true'); place(); }
  function place() {
    const r = box.getBoundingClientRect();
    const w = Math.min(600, innerWidth - 24);
    panel.style.width = `${w}px`;
    panel.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12))}px`;
    panel.style.top = `${r.bottom + 6}px`;
  }
  function mark(i) {
    at = i;
    rows.forEach((el, j) => { el.classList.toggle('on', j === i); el.setAttribute('aria-selected', String(j === i)); });
    if (rows[i]) rows[i].scrollIntoView({ block: 'nearest' });
  }
  function section(title, note) {
    panel.append(h('div', { className: 'gs-h' }, h('span', { textContent: title }), note ? h('span', { className: 'gs-note', textContent: note }) : null));
  }
  const ICON = { go: '<path d="M5 12h14M13 6l6 6-6 6"/>', note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>' };
  function row({ pic, title, sub, right, act, item, kind, icon = 'go', ai = null }) {
    const el = h('button', { type: 'button', className: `gs-row${kind ? ` gs-${kind}` : ''}`, role: 'option' });
    el.append(pic === undefined ? h('span', { className: 'gs-ico', innerHTML: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[icon]}</svg>` })
      : pic ? h('img', { className: kind === 'artist' ? 'gs-pic round' : 'gs-pic', src: pic, alt: '', loading: 'lazy' }) : h('span', { className: 'gs-pic gs-blank' }));
    const tEl = h('span', { className: 'gs-title', textContent: title });
    if (ai && window.AiTags) window.AiTags.mark(tEl, ai); // (on the AI list: ai-tags.js)
    el.append(h('span', { className: 'gs-text' }, tEl, sub ? h('span', { className: 'gs-sub', textContent: sub }) : null));
    if (right) el.append(h('span', { className: 'gs-right', textContent: right }));
    el.addEventListener('mousedown', (e) => e.preventDefault()); // (the box keeps focus)
    el.addEventListener('mousemove', () => { const i = rows.indexOf(el); if (i !== at) mark(i); });
    el.onclick = () => { close(); box.blur(); act(); };
    if (item && window.StreamMenu) el.addEventListener('contextmenu', (e) => { e.preventDefault(); window.StreamMenu.open(item, e.clientX, e.clientY, [item]); });
    rows.push(el);
    panel.append(el);
    return el;
  }
  const busy = (text) => panel.append(h('div', { className: 'gs-wait' }, h('span', { className: 'spinner' }), h('span', { textContent: text })));

  // ---------- A link ----------
  function showLink(v) {
    const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
    const musicSite = /(music\.youtube\.com|soundcloud\.com|spotify\.com|bandcamp\.com|deezer\.com|tidal\.com|music\.apple\.com)/i.test(url);
    const playable = /(music\.youtube\.com\/watch|youtube\.com\/watch|youtu\.be\/|soundcloud\.com\/[^/]+\/[^/?#]+)/i.test(url) && !/\/sets\//i.test(url);
    const music = { title: 'Open in the Music Downloader', sub: 'The song, album or playlist, to save as music', act: () => inDownloader('music', url) };
    const video = { title: 'Open in the Video Downloader', sub: 'The video, to save as a video or its sound', act: () => inDownloader('video', url) };
    const play = { title: 'Play it', sub: 'Stream it in the player', act: () => { toPlayer(); window.Player.play({ url, title: url }); } };
    panel.innerHTML = '';
    rows = [];
    section('Link', url.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 60));
    const ctx = here();
    const order = ctx.kind === 'dl' ? (ctx.mode === 'music' ? [music, video, ...(playable ? [play] : [])] : [video, music, ...(playable ? [play] : [])])
      : musicSite ? [music, ...(playable ? [play] : []), video] : [video, music, ...(playable ? [play] : [])];
    for (const r of order) row(r);
    open();
    mark(0);
  }

  // ---------- Words ----------
  async function libraryHits(q) {
    if (!window.Player || !window.Player.libraryTracks) return [];
    if (!lib || Date.now() - libAt > 30000) { try { lib = await window.Player.libraryTracks(); libAt = Date.now(); } catch { lib = []; } }
    const words = norm(q).split(/\s+/).filter(Boolean);
    const hits = [];
    for (const t of lib || []) {
      if (!t || !t.playable) continue;
      const hay = norm(`${t.title} ${t.artist} ${t.albumArtist} ${t.album}`);
      if (words.every((w) => hay.includes(w))) { hits.push(t); if (hits.length >= 4) break; }
    }
    return hits;
  }
  async function showWords(q) {
    const my = ++seq;
    const local = await libraryHits(q);
    if (my !== seq) return;
    const ctx = here();
    const sc = ctx.kind === 'tab' && ctx.v === 'soundcloud';
    const where = sc ? 'SoundCloud' : 'YouTube Music';
    const draw = (ytm) => {
      panel.innerHTML = '';
      rows = [];
      // (Where you are first: Enter does that.)
      if (ctx.kind === 'dl') {
        section(ctx.mode === 'music' ? 'Music Downloader' : 'Video Downloader');
        row({ title: ctx.mode === 'music' ? `Search songs: “${q}”` : `Search YouTube videos: “${q}”`, sub: 'Here, to download', act: () => inDownloader(ctx.mode, q) });
      } else if (ctx.kind === 'tab') {
        section(ctx.name);
        row({ title: `Search ${ctx.name}: “${q}”`, sub: 'Songs, albums, artists and playlists', act: () => window.Sources.search(ctx.v, q) });
      }
      if (local.length) {
        section('Your library');
        for (const t of local) {
          const r = row({ icon: 'note', ai: t, title: t.title || t.path.split(/[\\/]/).pop(), sub: [t.artist, t.album].filter(Boolean).join(' · '), right: clock(t.duration), act: () => window.Player.playTracks([t], 0) });
          // The song's cover, once it's read (the note stays when it has none)
          const get = window.Player.coverOf || window.Player.cover;
          if (get && t.path) Promise.resolve(get(t.path)).then((url) => {
            if (!url || !r.isConnected) return;
            const ico = r.querySelector('.gs-ico');
            if (ico) ico.replaceWith(h('img', { className: 'gs-pic', src: url, alt: '' }));
          }).catch(() => {});
        }
      }
      if (!ytm) { section(where); busy('Searching…'); }
      else {
        if (ytm.songs.length) {
          section('Songs', where);
          for (const r of ytm.songs) { const it = playItem(r); row({ pic: r.thumbnail, title: r.title, sub: [r.artist, r.album].filter(Boolean).join(' · '), right: clock(r.duration), item: it, ai: r, act: () => window.Player.play(it, ytm.songs.map(playItem)) }); }
        }
        if (ytm.albums.length) {
          section('Albums');
          for (const r of ytm.albums) row({ pic: r.thumbnail, title: r.title, sub: [r.kind || 'Album', r.artist, r.year].filter(Boolean).join(' · '), act: () => { toPlayer(); window.Sources.openAlbum(sc ? 'soundcloud' : 'youtube', r); } });
        }
        if (ytm.artists.length) {
          section('Artists');
          for (const r of ytm.artists) row({ pic: r.thumbnail, kind: 'artist', title: r.title, sub: r.subs || 'Artist', ai: { ...r, type: 'artists' }, act: () => { toPlayer(); window.Sources.openArtist(r.url, { title: r.title }); } });
        }
        if (!ytm.songs.length && !ytm.albums.length && !ytm.artists.length) panel.append(h('div', { className: 'gs-wait', textContent: ytm.failed ? `${where} didn't answer.` : `Nothing on ${where}.` }));
      }
      section('More');
      if (!(ctx.kind === 'tab' && ctx.v === 'youtube') && window.Sources && window.Sources.search) row({ title: `Search YouTube Music: “${q}”`, sub: 'All results, in the Player', act: () => window.Sources.search('youtube', q) });
      if (!(ctx.kind === 'dl' && ctx.mode === 'music')) row({ title: `Download songs: “${q}”`, sub: 'Music Downloader', act: () => inDownloader('music', q) });
      if (!(ctx.kind === 'dl' && ctx.mode === 'video')) row({ title: `Search YouTube videos: “${q}”`, sub: 'Video Downloader', act: () => inDownloader('video', q) });
      open();
      mark(rows.length ? 0 : -1);
    };
    draw(null);
    // (Disliked songs and blocked artists left out: blocks.js)
    const ask = (type, n) => api.musicSearch(q, type, sc ? 'soundcloud' : 'ytmusic').then((l) => (l || []).filter((x) => !(window.Blocks && window.Blocks.hides({ ...x, type }))).slice(0, n));
    const got = await Promise.allSettled([ask('songs', 4), ask('albums', 3), ask('artists', 2)]);
    if (my !== seq) return;
    const val = (i) => (got[i].status === 'fulfilled' ? got[i].value : []);
    draw({ songs: val(0), albums: val(1), artists: val(2), failed: got.every((g) => g.status === 'rejected') });
  }

  // ---------- The box ----------
  box.addEventListener('input', () => {
    clearTimeout(timer);
    const v = box.value.trim();
    if (!v) { seq++; close(); return; }
    if (isLink(v)) { seq++; showLink(v); return; }
    timer = setTimeout(() => showWords(v), 300);
  });
  // A link pasted while you're in a downloader: looked up there at once (as the downloader's own box did).
  box.addEventListener('paste', (e) => {
    const text = ((e.clipboardData && e.clipboardData.getData('text')) || '').trim();
    const ctx = here();
    if (ctx.kind !== 'dl' || !/^https?:\/\/\S+$/i.test(text)) return;
    e.preventDefault();
    box.value = text;
    seq++; clearTimeout(timer); close(); box.blur();
    inDownloader(ctx.mode, text);
  });
  box.addEventListener('focus', () => { if (box.value.trim() && panel.childElementCount) open(); box.select(); });
  box.addEventListener('blur', () => setTimeout(close, 120));
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (panel.classList.contains('hidden') && box.value.trim()) { open(); return; }
      if (rows.length) mark((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const v = box.value.trim();
      if (!v) return;
      if (rows[at]) { rows[at].click(); return; }
      // (Before the results come: the songs search in the Music Downloader, or the link opened.)
      if (isLink(v)) { showLink(v); return; }
      close();
      const ctx = here();
      if (ctx.kind === 'dl') inDownloader(ctx.mode, v);
      else if (ctx.kind === 'tab') window.Sources.search(ctx.v, v);
      else if (window.Sources && window.Sources.search) window.Sources.search('youtube', v);
      else inDownloader('music', v);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (!panel.classList.contains('hidden')) close(); else box.blur();
    }
    e.stopPropagation(); // (typing here isn't a player shortcut)
  });
  addEventListener('resize', () => { if (!panel.classList.contains('hidden')) place(); });
  // Ctrl+K (or Ctrl+L, as in a browser): to the search bar from anywhere.
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K' || e.key === 'l' || e.key === 'L')) { e.preventDefault(); box.focus(); box.select(); }
  }, true);
  window.GlobalSearch = { focus: () => box.focus(), search: (q) => { box.value = q; box.dispatchEvent(new Event('input')); box.focus(); } };
})();
