// Songs everywhere are links: a song's title takes you to its album with the song picked out, its album
// takes you to the album, and right-clicking a song opens its menu (your files' menu, or the streamed
// songs' one: stream-menu.js). Rows register their song with SongLinks.bind (stream-menu.js's attach
// does it for every streamed row); their title and album are then marked as links. A few listeners on
// the page do the rest, so rows carry none of their own.
(() => {
  const bound = new WeakMap(); // a row (or a title on its own) → { t, list }
  const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const isLocal = (t) => !!(t && t.path && !t.stream);
  const isSc = (u) => /soundcloud\.com/i.test(String(u || ''));
  const isSrv = (u) => String(u || '').startsWith('nabbit-server://');
  const toast = (m) => { if (window.Player && window.Player.toast) window.Player.toast(m); };
  const firstArtist = (t) => String((t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || t.artist || '').split(/\s*(?:,|;|&| x | feat\.?)\s*/i)[0];

  /** The song's menu at x, y: your file's (Player), else the streamed songs' (StreamMenu). */
  function menu(t, x, y, list = null) {
    if (!t) return;
    if (isLocal(t) && window.Player && window.Player.songMenu) window.Player.songMenu(t, x, y);
    else if (t.url && window.StreamMenu) window.StreamMenu.open(t, x, y, typeof list === 'function' ? list() : list);
  }

  /** The song's album: your file's in the library, a streamed song's page in its tab (its link, else
   *  YouTube Music's album of that name, else the album YouTube Music has the song on). focus: with
   *  the song picked out. */
  let going = 0;
  async function goAlbum(t, focus = true) {
    if (!t) return;
    if (isLocal(t)) { if (window.Player && window.Player.goToAlbum) window.Player.goToAlbum(t, focus); return; }
    const my = ++going;
    let url = t.albumUrl || null, title = t.album || null;
    if (!url && title && window.api.musicSearch && !isSrv(t.url)) {
      let rows = [];
      try { rows = await window.api.musicSearch(`${firstArtist(t)} ${title}`.trim(), 'albums', 'ytmusic'); } catch { rows = []; }
      const hit = (rows || []).find((r) => r.url && norm(r.title) === norm(title));
      if (hit) url = hit.url;
    }
    if (!url && t.title && window.api.musicFindYtm && !isSrv(t.url)) {
      const row = await window.api.musicFindYtm({ kind: 'track', title: t.title, artist: firstArtist(t), duration: t.duration, ytmOnly: true }).catch(() => null);
      if (row && row.albumUrl) url = row.albumUrl;
    }
    if (my !== going) return;
    if (!url) { toast(`Couldn't find the album of “${t.title || 'this song'}”.`); return; }
    if (!window.Sources || !window.Sources.openAlbum) return;
    window.Sources.openAlbum(isSrv(url) ? 'server' : isSc(url) ? 'soundcloud' : 'youtube', {
      type: 'albums', kind: 'Album', title: title || null, artist: t.artist, artistLinks: t.artistLinks || [], url,
      thumbnail: title ? t.thumbnail || null : null, focus: focus ? { url: t.url, title: t.title } : null,
    });
  }

  // A name inside a row's line ("Artist · Album · 2019"), outside the links already made: wrapped as one.
  function wrap(sub, text, cls, tip, data) {
    if (!sub || !text) return null;
    const walker = document.createTreeWalker(sub, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement && n.parentElement.closest('.sl-a, .sl-r')) continue;
      const i = n.nodeValue.indexOf(text);
      if (i < 0) continue;
      const mid = n.splitText(i);
      mid.splitText(text.length);
      const a = document.createElement('span');
      a.className = cls;
      a.title = tip;
      if (data) Object.assign(a.dataset, data);
      mid.replaceWith(a);
      a.append(mid);
      return a;
    }
    return null;
  }
  function wrapAlbum(sub, album) { if (sub && !sub.querySelector('.sl-a')) wrap(sub, album, 'sl-a', `Go to ${album}`); }
  // The artists in it: each one its own link (their page; by name when there's no link).
  function wrapArtists(sub, t) {
    if (!sub || sub.querySelector('.sl-r')) return;
    const links = (t.artistLinks || []).filter((a) => a && a.name);
    const list = links.length ? links : String(t.artist || '').split(/\s*(?:,|;|&| x | feat\.?| ft\.?)\s*/i).filter(Boolean).map((name) => ({ name }));
    for (const a of list.slice(0, 8)) wrap(sub, a.name, 'sl-r', `Open ${a.name}'s artist page`, { name: a.name, url: a.url || '' });
  }
  function openArtist(name, url) {
    if (!window.Sources) return;
    if (url) window.Sources.openArtist(url, { title: name });
    else window.Sources.openArtistNamed(name);
  }
  const TITLE = '.sl-title, .ap-t, .rl-st > b, .apn-st > b, .lp-un-tx > b';
  const SUB = '.sl-sub, .ap-s, .rl-st > i, .apn-st > i';
  /**
   * Registers node's song: its title (and album) as links. o.menu: right-click opens the song's menu
   * (rows that don't have one yet). o.title false: the title isn't a link (on its own album's page).
   */
  function bind(node, t, list = null, o = {}) {
    if (!node || !t) return;
    bound.set(node, { t, list });
    node.classList.add('sl-row');
    if (node.tagName !== 'BUTTON' && !(node.closest && node.closest('.sl-noalbum'))) {
      const tt = node.matches(TITLE) ? node : node.querySelector(TITLE);
      if (tt && o.title !== false) { tt.classList.add('sl-t'); if (!tt.title) tt.title = t.album ? `Go to ${t.album}` : 'Go to its album'; }
      const sub = node.querySelector(SUB);
      wrapArtists(sub, t); // first: they come first in the line (and a self-titled album is the second one)
      if (t.album) wrapAlbum(sub, t.album);
    }
    if (o.menu) node.addEventListener('contextmenu', (e) => { if (e.defaultPrevented) return; e.preventDefault(); e.stopPropagation(); const b = bound.get(node); menu(b.t, e.clientX, e.clientY, b.list); });
  }
  // A click on a title or album: there (and not whatever the row does on a click).
  const hit = (e) => {
    const a = e.target.closest && e.target.closest('.sl-t, .sl-a, .sl-r');
    if (!a) return null;
    for (let n = a; n; n = n.parentElement) { const b = bound.get(n); if (b) return { a, b }; }
    return null;
  };
  document.addEventListener('click', (e) => {
    if (e.button !== 0) return;
    const h = hit(e);
    if (!h) return;
    e.preventDefault();
    e.stopPropagation();
    if (h.a.classList.contains('sl-r')) openArtist(h.a.dataset.name, h.a.dataset.url);
    else goAlbum(h.b.t, h.a.classList.contains('sl-t'));
  }, true);
  // A double-click on one doesn't also play the row.
  document.addEventListener('dblclick', (e) => { if (hit(e)) { e.preventDefault(); e.stopPropagation(); } }, true);
  window.SongLinks = { bind, goAlbum, menu, wrapAlbum, wrapArtists, openArtist };
})();
