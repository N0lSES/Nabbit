// Player mode: a music player for your own files. The Toolbox / Player switch under the logo swaps
// the tools for the library: artists and folders in the sidebar, albums grouped with their artwork in
// the middle (double-click a song to play), now playing on the right (speed, cover, rating, format,
// lyrics from the file's tags, up next) and a play bar at the bottom. The same player plays songs from
// the Music Downloader (window.Player.play: streamed, or downloaded first), so its play bar also shows
// in the Toolbox while something is loaded.
(() => {
  const $ = (id) => document.getElementById(id);
  const Core = window.LibraryCore;
  if (!Core || !$('lp')) return;
  // (shared collators: localeCompare with options makes a new one each call, slow over thousands of songs)
  const BY_NAME = new Intl.Collator(undefined, { sensitivity: 'base' });
  const BY_TEXT = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

  // ---------- Toolbox / Player ----------
  let mode = 'toolbox';
  let vinylHold = false; // a hand on the vinyl (vinyl.js): the player's paused under it, but the music's still on
  try { const m = localStorage.getItem('nabbit.mode'); mode = m === 'player' || m === 'video' ? m : 'toolbox'; } catch { /* default */ }
  const brandSub = document.querySelector('.brand-sub');
  function setMode(m) {
    // Back / forward (nav-history.js): Player mode is a place; the Toolbox's places are its tools.
    if (window.Nav && m === 'player') { const src = window.Sources ? window.Sources.get() : 'local'; window.Nav.record(`src:${src}`, () => { setMode('player'); if (window.Sources) window.Sources.set(src); }); }
    else if (window.Nav && m === 'toolbox') { const t = document.querySelector('.tab.active'); if (t) window.Nav.record(`tool:${t.dataset.tool}:${t.dataset.mode || ''}`, () => { setMode('toolbox'); t.click(); }); }
    mode = m;
    document.body.classList.toggle('mode-player', m === 'player');
    document.body.classList.toggle('mode-video', m === 'video');
    document.dispatchEvent(new CustomEvent('nabbit-mode', { detail: m }));
    for (const b of document.querySelectorAll('[data-mode-sw]')) {
      const on = b.dataset.modeSw === m;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    }
    if (brandSub) brandSub.textContent = m === 'player' ? 'Media player' : m === 'video' ? 'Video player' : 'Media toolbox';
    try { localStorage.setItem('nabbit.mode', m); } catch { /* none */ }
    if (m === 'player' && !loaded) load();
    // The oscilloscope: in the sidebar under the Toolbox / Player switch in Player mode (in place of the
    // striped bar); hidden on the Toolbox's play bar (styles.css).
    const osc = $('lp-osc');
    if (osc) {
      if (m === 'player') { const bars = document.querySelector('.brand-bars'); if (bars && osc.previousElementSibling !== bars) bars.after(osc); osc.classList.add('side'); }
      else if (!osc.classList.contains('side') || osc.parentElement !== $('lp-bar')) { $('lp-bar').insertBefore(osc, document.querySelector('.lp-bar-mid')); osc.classList.remove('side'); }
    }
    showBar();
    if (typeof syncYt === 'function') { syncYt(true); if (m === 'player') requestAnimationFrame(() => { if ($('lp-now').classList.contains('looping')) fitLoop(); }); runLoop(); lyrAt = -1; syncLyrics(); }
  }
  for (const b of document.querySelectorAll('[data-mode-sw]')) b.addEventListener('click', () => setMode(b.dataset.modeSw));
  window.NabbitMode = { set: (m) => setMode(m), get: () => mode };

  // ---------- Library data ----------
  let foldersOff = [], folderCounts = null; // folders switched off (their songs hidden), songs per folder
  let loaded = false, tracks = [], folders = [], dlDir = '', view = { kind: 'all', artist: null };
  let sortBy = 'album';
  try { sortBy = localStorage.getItem('nabbit.lpSort') === 'folder' ? 'folder' : 'album'; } catch { /* default */ }
  let albums = [], shown = []; // albums in the current view; shown = their tracks, in order
  let playlists = []; // [{ id, name, items: [paths] }] (main.js keeps them; player-core.js edits them)
  // Listening along with a friend's Nabbit (the Discord bot's Together): the host decides what plays, so
  // play / pause, skipping, going back, jumping and starting or queueing songs are held (bot-crew.js
  // and bot-actions.js: the host's songs come in with alongBypass). '' = not listening along.
  let along = '', alongBypass = false, alongToastAt = 0;
  let alongQ = null, alongOwn = null; // (listening along: the host's queue to show; your own Speed / Stretch, put back after)
  let holdOn = false, holdTimer = 0; // (listening together, the host: waiting for its listeners at a new song's start)
  let nudgeTimer = 0, nudgeK = 0; // (listening along: a moment a little faster or slower: Player.nudge)
  function held(quiet = false) {
    if (!along || alongBypass) return false;
    if (!quiet && Date.now() - alongToastAt > 1500) { alongToastAt = Date.now(); toast(`🔒 Listening along with ${along}: right-click their Nabbit to leave`); }
    return true;
  }
  const asHost = (fn) => { alongBypass = true; try { return fn(); } finally { alongBypass = false; } };
  window.api.plGet().then((l) => { playlists = l || []; if (loaded) renderSide(); }).catch(() => {});
  async function savePlaylists(list) {
    playlists = list;
    renderSide();
    try { playlists = await window.api.plSet(list); } catch { /* kept in memory */ }
  }
  // The library without its Last.fm play counts: when only those changed (a song scrobbled), nothing's redrawn.
  let libSig = '';
  // Only what the lists show counts (not the play counts, nor what's kept about a song behind the scenes,
  // like its music video found when it played).
  const SHOWN = ['path', 'title', 'artist', 'albumArtist', 'album', 'track', 'disc', 'year', 'genre', 'duration', 'playable', 'loved', 'rating', 'hasCover', 'hasVideo', 'codec', 'rate', 'bits', 'kbps', 'channels', 'mtime', 'added'];
  const sigOf = (r) => JSON.stringify([r.folders, r.off, (r.tracks || []).map((t) => SHOWN.map((k) => t[k]))]);
  async function load() {
    const again = loaded;
    loaded = true;
    try {
      const r = await window.api.libGet();
      const sig = sigOf(r);
      // Only play counts changed: copied onto the songs already shown, quietly (the Most played view,
      // which is sorted by them, is redrawn in place).
      if (again && sig === libSig && tracks.length) {
        const byPath = new Map(tracks.map((t) => [t.path, t]));
        for (const t of r.tracks || []) {
          const o = byPath.get(t.path);
          if (!o) continue;
          if (t.lfPlays == null) delete o.lfPlays;
          if (t.lfLast == null) delete o.lfLast;
          Object.assign(o, t); // (the same song, its behind-the-scenes details brought up to date)
        }
        folderCounts = r.counts || folderCounts;
        if (view.kind === 'played' && mode === 'player' && (!window.Sources || window.Sources.get() === 'local')) { const list = $('lp-list'), top = list.scrollTop; renderList(); keepScroll(list, top); }
        return;
      }
      libSig = sig;
      // What changed (the status bar): files added or removed since last time.
      if (again && tracks.length) {
        const before = new Set(tracks.map((t) => t.path)), now = new Set((r.tracks || []).map((t) => t.path));
        let add = 0, gone = 0;
        for (const p2 of now) if (!before.has(p2)) add++;
        for (const p2 of before) if (!now.has(p2)) gone++;
        if (add || gone) statusL([add ? `${add.toLocaleString()} file${add === 1 ? '' : 's'} added` : '', gone ? `${gone.toLocaleString()} file${gone === 1 ? '' : 's'} removed` : ''].filter(Boolean).join(' · '), true);
      }
      tracks = r.tracks || []; folders = r.folders || []; foldersOff = r.off || []; folderCounts = r.counts || null; dlDir = r.dlDir || '';
    } catch { tracks = []; folders = []; libSig = ''; }
    // A queue from before (restored, or the library reloaded): the same songs, as the list's objects.
    const byPath = new Map(tracks.map((t) => [t.path, t]));
    const same = (x) => (x && !x.stream && byPath.get(x.path)) || x;
    const wasPl = plQueue && plQueue.base === base;
    queue = queue.map(same); base = base.map(same);
    if (wasPl) plQueue.base = base; // still that playlist's queue
    if (current) current = same(current);
    if (pre) pre.t = same(pre.t);
    if (typeof histSeed === 'function') setTimeout(histSeed, 3000);
    // Reloaded in the background (a scrobble's play count, a scan, a tag edit): the list redrawn where
    // you were, not back at the top.
    // Everything that scrolls in the library (the list, the sidebar) kept where it was.
    const keep = [...document.querySelectorAll('#lp-list, .lib-side, .lib-artists, #lib-pls')].filter((e) => e.scrollTop > 0).map((e) => [e, e.scrollTop]);
    render();
    for (const [e, top] of keep) if (e.isConnected) keepScroll(e, top);
  }
  // Back to top px once the list is tall enough again (it can fill in over a moment), unless you scroll first.
  function keepScroll(box, top) {
    let n = 0, mine = top;
    const go = () => {
      if (Math.abs(box.scrollTop - mine) > 3 && n > 0) return; // you scrolled
      if (box.scrollHeight - box.clientHeight >= top - 2) { box.scrollTop = top; return; }
      box.scrollTop = box.scrollHeight; mine = box.scrollTop;
      if (++n < 25) setTimeout(go, 80);
    };
    go();
  }
  let reloadTimer = 0;
  window.api.onLibChanged(() => { clearTimeout(reloadTimer); reloadTimer = setTimeout(() => { if (loaded) load(); }, 400); });
  window.api.onLibProgress(({ done, total }) => {
    const el = $('lp-scan');
    el.classList.toggle('hidden', !total || done >= total);
    el.textContent = `Reading tags · ${done} / ${total}`;
    statusL(total && done < total ? `Reading tags · ${done.toLocaleString()} / ${total.toLocaleString()}` : null);
  });

  const PC = window.PlayerCore;
  const fxDelay = () => (window.PlayerFx && window.PlayerFx.delay ? window.PlayerFx.delay() : 0);
  const fmtTime = PC.fmtTime, fmtLong = PC.fmtLong;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // ---------- The status bar (under the play bar) ----------
  // Right: what the view holds (albums, songs, size, length); on the other tabs, your whole library.
  // Left: what just changed in it (reading tags while it scans; files added or removed), kept until the next.
  const fmtSize = (b) => (b >= 1e12 ? `${(b / 1e12).toFixed(2)} TB` : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(b / 1e6))} MB`);
  let stLast = '', stLocal = '';
  function statusR(text) { stLocal = text || ''; const e = $('lp-st-r'); if (e && (!window.Sources || window.Sources.get() === 'local')) e.textContent = stLocal; }
  function statusL(text, keep = false) {
    const e = $('lp-st-l');
    if (!e) return;
    if (keep) stLast = text || '';
    e.textContent = text || stLast;
  }
  function libTotals() {
    const n = tracks.length;
    if (!n) return '';
    const albumsN = new Set(tracks.map((t) => `${t.album || ''}|${t.albumArtist || t.artist || ''}`)).size;
    return `Your files · ${albumsN.toLocaleString()} albums · ${n.toLocaleString()} songs · ${fmtSize(tracks.reduce((a, t) => a + (t.size || 0), 0))} · ${fmtLong(tracks.reduce((a, t) => a + (t.duration || 0), 0))}`;
  }
  // Back and forward at its ends; on the other tabs, the library's totals (looked at twice a second).
  if ($('lp-st-back')) {
    $('lp-st-back').addEventListener('click', () => { if (window.Nav) window.Nav.back(); });
    $('lp-st-fwd').addEventListener('click', () => { if (window.Nav) window.Nav.forward(); });
    let totalsFor = null, totalsText = '';
    setInterval(() => {
      if (mode !== 'player' || document.hidden) return;
      if (window.Nav) { $('lp-st-back').disabled = !window.Nav.canBack; $('lp-st-fwd').disabled = !window.Nav.canForward; }
      const local = !window.Sources || window.Sources.get() === 'local';
      if (!local && totalsFor !== tracks) { totalsFor = tracks; totalsText = libTotals(); }
      const want = local ? stLocal : totalsText;
      if ($('lp-st-r').textContent !== want) $('lp-st-r').textContent = want;
    }, 500);
  }
  const artistOf = (t) => t.albumArtist || t.artist || 'Unknown artist';
  // Everyone credited on a song (album artist and track artists, "A; B" split), for the Artists list.
  const artistsOf = (t) => { const s = Core.splitArtists(`${t.albumArtist || ''};${t.artist || ''}`); return s.length ? s : ['Unknown artist']; };
  // The sidebar's artists: each song's album artist from its tags (just the album artist: no featured
  // artists). Songs with no album artist go under their first artist, "feat." and the like left off.
  // Grouped without minding capitals; shown as most of the songs spell it.
  const FEAT = /\s*[([]?\s*\b(?:feat\.?|ft\.|featuring)\s.*$/i;
  const mainArtistCache = new WeakMap();
  function mainArtistOf(t) {
    if (mainArtistCache.has(t)) return mainArtistCache.get(t);
    const aa = String(t.albumArtist || '').trim();
    const name = (aa ? Core.splitArtists(aa)[0] || '' : Core.splitArtists(String(t.artist || '').replace(/\s*(\bfeat\.|\bft\.|\bfeaturing\b)\s*/gi, ';'))[0] || '').replace(FEAT, '').trim();
    mainArtistCache.set(t, name || null);
    return name || null;
  }
  const artistKey = (n) => String(n || '').toLowerCase();

  // Your songs' folder|name, so a music video beside its song (same name) is the song's Video, not a song
  // of its own. Made once per library load (was every redraw, over every song).
  let stemsFor = null, stemsSet = null;
  function audioStemsOf() {
    if (stemsFor !== tracks) { stemsSet = new Set(tracks.filter((t) => !t.hasVideo).map((t) => `${dirOf(t.path)}|${stem(t.path)}`)); stemsFor = tracks; }
    return stemsSet;
  }
  function filtered() {
    const q = $('lib-q').value.trim().toLowerCase();
    const DAY = 86400000;
    // A music video kept beside its song (same name) isn't listed twice: it's the song's Video.
    const audioStems = audioStemsOf();
    return tracks.filter((t) => {
      if (t.hasVideo && audioStems.has(`${dirOf(t.path)}|${stem(t.path)}`)) return false;
      if (view.kind === 'recent' && !(t.mtime > Date.now() - 30 * DAY)) return false;
      if (view.kind === 'loved' && !t.loved) return false;
      if (view.kind === 'rated' && !(t.rating >= 4)) return false;
      if (view.kind === 'played' && !(t.lfPlays > 0)) return false;
      if (view.kind === 'never' && lastOf(t)) return false;
      if (view.kind === 'stale' && !(lastOf(t) && lastOf(t) < Date.now() - 365 * DAY)) return false;
      if (view.artist && artistKey(mainArtistOf(t)) !== artistKey(view.artist)) return false;
      return !q || [t.title, t.artist, t.album, t.albumArtist, t.genre].some((x) => String(x || '').toLowerCase().includes(q));
    });
  }

  // ---------- Sidebar ----------
  // Back / forward: this view of Local Files.
  // Local Files and the library view it shows are one place, for where it was scrolled to.
  if (window.Nav && window.Nav.scrollAlias) window.Nav.scrollAlias((k) => (k === 'src:local' ? `view:${view.kind}:${view.id || ''}:${view.artist || ''}` : k));
  function navView() {
    const v = { ...view };
    if (window.Nav) window.Nav.record(`view:${v.kind}:${v.id || ''}:${v.artist || ''}`, () => { if (mode !== 'player') setMode('player'); view = { ...v }; if (window.Sources && window.Sources.get() !== 'local') window.Sources.set('local'); render(); });
  }
  // When each song was last played (main.js hist-last-played: Nabbit's history, Last.fm's), for Never
  // played and Not played in a year. Asked once; a song played since is noted here as it plays.
  let lastPlayed = null, lastAsked = false;
  const lastOf = (t) => { const p = plays[`p:${t.path}`]; return Math.max((lastPlayed && lastPlayed[t.path]) || 0, Number(t.lfLast) || 0, (p && p.last) || 0, t.lfPlays > 0 && !t.lfLast ? Date.now() : 0); }; // (plays on Last.fm with no date: not counted as old)
  function askLastPlayed() {
    if (lastAsked || !window.api.histLastPlayed || !tracks.length) return;
    lastAsked = true;
    window.api.histLastPlayed().then((m) => { lastPlayed = m || {}; renderSide(); if (view.kind === 'never' || view.kind === 'stale') renderList(); }).catch(() => { lastPlayed = {}; });
  }
  document.addEventListener('nabbit-played', () => { if (lastPlayed && current && !current.stream) lastPlayed[current.path] = Date.now(); });
  function renderSide() {
    const views = [['all', 'Local Files', tracks.length], ['recent', 'Recently added', tracks.filter((t) => t.mtime > Date.now() - 30 * 86400000).length],
      ['loved', 'Loved', lovedAll().length], ['rated', '4 stars and up', ratedAll().length]];
    // Most played: your plays from Last.fm (only once its history is kept: Player → Last.fm stats).
    const nPlayed = playedAll().length;
    if (nPlayed) views.push(['played', 'Most played', nPlayed]);
    // Never played, Not played in a year (once it's known when songs were played).
    askLastPlayed();
    if (lastPlayed) {
      const yearAgo = Date.now() - 365 * 86400000;
      let never = 0, stale = 0;
      for (const t of tracks) { if (t.hasVideo) continue; const l = lastOf(t); if (!l) never++; else if (l < yearAgo) stale++; }
      views.push(['never', 'Never played', never]);
      if (stale) views.push(['stale', 'Not played in a year', stale]);
    }
    const vb = $('lib-views');
    vb.textContent = '';
    for (const [k, label, n] of views) {
      const b = el('button', 'lib-item' + (view.kind === k && !view.artist ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.append(el('span', '', label), el('em', '', n.toLocaleString()));
      b.addEventListener('click', () => { view = { kind: k, artist: null }; render(); navView(); });
      vb.append(b);
    }
    // Clean up (cleanup-ui.js): copies of the same song, songs missing details, playlists to export.
    if (window.Cleanup && window.Sources && window.Sources.page) {
      const b = el('button', 'lib-item lib-clean');
      b.type = 'button';
      b.append(el('span', '', 'Clean up'), el('em', '', '›'));
      b.addEventListener('click', () => setTimeout(() => window.Sources.page('Clean up', (box) => window.Cleanup.show(box), 'cleanup'), 0));
      vb.append(b);
    }
    // Last.fm stats (lastfm-stats-ui.js): your scrobble history as charts, lists and records.
    if (window.LastfmStats && window.Sources && window.Sources.page) {
      const b = el('button', 'lib-item lib-clean');
      b.type = 'button';
      b.append(el('span', '', 'Last.fm stats'), el('em', '', '›'));
      b.addEventListener('click', () => setTimeout(() => window.Sources.page('Last.fm stats', (box) => window.LastfmStats.show(box), 'lastfm-stats'), 0));
      vb.append(b);
    }
    const pb = $('lib-pls');
    pb.textContent = '';
    for (const pl of playlists) {
      const b = el('button', 'lib-item' + (view.kind === 'playlist' && view.id === pl.id ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.title = pl.name;
      b.append(el('span', '', pl.name), el('em', '', pl.items.length.toLocaleString()));
      b.addEventListener('click', () => { view = { kind: 'playlist', id: pl.id, artist: null }; render(); $('lp-list').scrollTop = 0; navView(); });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); groupMenu(pl.name, window.Player.playlistTracks(pl.id), e.clientX, e.clientY); });
      // Songs dragged from the list onto a playlist are added to it.
      b.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-nabbit-paths')) { e.preventDefault(); b.classList.add('drop'); } });
      b.addEventListener('dragleave', () => b.classList.remove('drop'));
      b.addEventListener('drop', (e) => {
        b.classList.remove('drop');
        let paths = [];
        try { paths = JSON.parse(e.dataTransfer.getData('application/x-nabbit-paths')); } catch { return; }
        e.preventDefault();
        addToPlaylist(pl.id, paths);
      });
      pb.append(b);
    }
    if (!playlists.length) pb.append(el('div', 'lib-none', 'Right-click a song to add it to one.'));
    // key → { n, spell: Map(spelling → count) }
    const counts = new Map();
    const audioStems = audioStemsOf();
    for (const t of tracks) {
      if (t.hasVideo && audioStems.has(`${dirOf(t.path)}|${stem(t.path)}`)) continue; // (a song's video)
      const a = mainArtistOf(t);
      if (!a) continue;
      const k = artistKey(a);
      let c = counts.get(k);
      if (!c) counts.set(k, (c = { n: 0, spell: new Map() }));
      c.n++;
      c.spell.set(a, (c.spell.get(a) || 0) + 1);
    }
    const ab = $('lib-artists');
    ab.textContent = '';
    const arts = [...counts.values()].map((c) => [[...c.spell].sort((x, y) => y[1] - x[1])[0][0], c.n]).sort((a, b) => BY_NAME.compare(a[0], b[0]));
    // Thousands of artists: built as the sidebar scrolls.
    window.LazyList.fill(ab, arts.length, (k) => {
      const [name, n] = arts[k];
      const b = el('button', 'lib-item artist' + (artistKey(view.artist) === artistKey(name) && view.artist ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.title = name;
      b.append(el('span', '', name), el('em', '', String(n)));
      b.addEventListener('click', () => { view = view.artist && artistKey(view.artist) === artistKey(name) ? { kind: 'all', artist: null } : { kind: 'all', artist: name }; render(); $('lp-list').scrollTop = 0; navView(); });
      return b;
    }, { first: 120, step: 200 });
    const fb = $('lib-folders');
    fb.textContent = '';
    for (const d of folders) {
      const off = foldersOff.includes(d);
      const row = el('div', 'lib-folder' + (off ? ' off' : ''));
      row.title = off ? `${d}\nSwitched off: its songs are hidden from the library` : d;
      const n = folderCounts && d in folderCounts ? folderCounts[d] : tracks.filter((t) => t.path.startsWith(d)).length;
      // On / off: its songs shown in the library, or hidden (still scanned, still in your playlists).
      const sw = el('button', 'lib-on' + (off ? '' : ' on'));
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(!off));
      sw.setAttribute('aria-label', `Show songs from ${d}`);
      sw.title = off ? 'Show this folder\'s songs in the library' : 'Hide this folder\'s songs from the library';
      sw.addEventListener('click', async () => {
        sw.disabled = true;
        try {
          const r = await window.api.libFolderOn(d, off);
          tracks = r.tracks || tracks; folders = r.folders || folders; foldersOff = r.off || []; folderCounts = r.counts || folderCounts;
          render();
        } catch { sw.disabled = false; }
      });
      row.append(sw, el('span', '', d.split(/[\\/]/).filter(Boolean).pop() || d), el('em', '', n.toLocaleString()));
      const x = el('button', 'lib-x', '✕');
      x.type = 'button';
      x.title = 'Stop showing this folder (the files stay)';
      x.setAttribute('aria-label', `Remove ${d} from the library`);
      x.addEventListener('click', async () => { folders = await window.api.libRemoveFolder(d); });
      row.append(x);
      fb.append(row);
    }
  }
  // (a big library: drawn once typing pauses a moment, not on every letter)
  let qTimer = null;
  $('lib-q').addEventListener('input', () => { clearTimeout(qTimer); if (tracks.length > 2000) qTimer = setTimeout(renderList, 120); else renderList(); });
  // The sidebar's sections fold away from their heading (Library, Playlists, Artists, Folders), remembered.
  {
    let folded = [];
    try { folded = JSON.parse(localStorage.getItem('nabbit-lib-folded') || '[]'); } catch { folded = []; }
    const paint = (key) => {
      const off = folded.includes(key);
      for (const b of document.querySelectorAll(`.lib-fold[data-fold="${key}"]`)) { b.setAttribute('aria-expanded', String(!off)); b.title = off ? 'Show' : 'Hide'; }
      for (const x of document.querySelectorAll(`[data-fold-body="${key}"]`)) x.classList.toggle('folded', off);
    };
    for (const b of document.querySelectorAll('.lib-fold')) {
      paint(b.dataset.fold);
      b.addEventListener('click', () => {
        const k = b.dataset.fold;
        folded = folded.includes(k) ? folded.filter((x) => x !== k) : [...folded, k];
        try { localStorage.setItem('nabbit-lib-folded', JSON.stringify(folded)); } catch { /* not kept */ }
        paint(k);
      });
    }
  }
  // ---------- Playlists ----------
  const outside = new Map(), outsideAsked = new Set(); // path → track, for songs outside the library
  // Sync: a playlist made on YouTube Music or SoundCloud too (Convert to…) gets this playlist's changes
  // there: songs added here are found and added, songs taken off here are taken off (main.js: pl-sync).
  function plSyncBtn(pl, btn) {
    const NAMES = { ytmusic: 'YouTube Music', soundcloud: 'SoundCloud' };
    const b = btn('Sync', async () => {
      if (b.disabled) return;
      b.disabled = true;
      b.dataset.syncing = '1';
      const was = b.textContent;
      b.textContent = 'Syncing…';
      try {
        const r = await window.api.plSync(pl.id);
        const say = r.map((x) => x.error ? `${NAMES[x.target]}: ${x.error}` : `${NAMES[x.target]}: ${x.added || x.removed ? [x.added ? `${x.added} added` : '', x.removed ? `${x.removed} taken off` : ''].filter(Boolean).join(', ') : 'already up to date'}${x.missing ? ` (${x.missing} not found there)` : ''}`);
        toast(say.join(' · '));
      } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
      b.disabled = false;
      delete b.dataset.syncing;
      b.textContent = was;
    });
    b.classList.add('hidden');
    window.api.plSyncInfo && window.api.plSyncInfo(pl.id).then((list) => {
      if (!list || !list.length) return;
      b.classList.remove('hidden');
      b.textContent = `Sync to ${[...new Set(list.map((x) => NAMES[x.target] || x.target))].join(' & ')}`;
      b.title = list.map((x) => `${NAMES[x.target]}: “${x.name}”, last synced ${new Date(x.at).toLocaleString()}`).join('\n') + '\nAdds the songs you added here and takes off the ones you took off (songs added there yourself stay).';
    }).catch(() => {});
    return b;
  }
  if (window.api.onPlSyncProgress) window.api.onPlSyncProgress((d) => { const b = document.querySelector('.lp-pl-bar .lp-txt[data-syncing]'); if (b) b.textContent = d.text; });
  function newPlaylist(items = [], open = true) {
    const pl = PC.newPlaylist(`Playlist ${playlists.length + 1}`, items);
    savePlaylists([...playlists, pl]);
    if (window.api.xpNote) window.api.xpNote('playlist').catch(() => {});
    if (open) { view = { kind: 'playlist', id: pl.id, artist: null }; render(); requestAnimationFrame(() => renameUi(pl.id)); }
    return pl;
  }
  function addToPlaylist(id, paths) {
    const pl = playlists.find((p) => p.id === id);
    if (!pl) return;
    savePlaylists(playlists.map((p) => (p.id === id ? PC.addTo(p, paths) : p)));
    if (view.kind === 'playlist' && view.id === id) renderList();
    toast(`Added ${paths.length === 1 ? '1 song' : `${paths.length} songs`} to ${pl.name}`);
  }
  // A streamed song kept in a playlist (its address, its details beside it) as a song to show and play.
  const streamTrack = (pl, url) => ({ ...((pl.songs && pl.songs[url]) || {}), title: ((pl.songs && pl.songs[url]) || {}).title || url, url, path: url, stream: true, playable: true });
  // Streamed songs ({ url, title, artist, … }) into a playlist (id), or a new one (no id).
  function addSongsToPlaylist(id, songs) {
    songs = (songs || []).filter((t) => t && t.url && PC.isStreamItem(t.url));
    if (!songs.length) return;
    let pl = id ? playlists.find((p) => p.id === id) : null;
    if (!pl) { pl = PC.newPlaylist(`Playlist ${playlists.length + 1}`, []); playlists = [...playlists, pl]; }
    const next = PC.addSongs(pl, songs);
    savePlaylists(playlists.map((p) => (p.id === pl.id ? next : p)));
    if (view.kind === 'playlist' && view.id === pl.id) renderList();
    toast(`Added ${songs.length === 1 ? '1 song' : `${songs.length} songs`} to ${pl.name}`);
  }
  function editPlaylist(id, fn) {
    savePlaylists(playlists.map((p) => (p.id === id ? fn(p) : p)));
    if (view.kind === 'playlist' && view.id === id) renderList();
  }
  $('lib-newpl').addEventListener('click', () => newPlaylist());
  // Renaming: the title turns into a text box (Enter keeps it, Esc doesn't).
  function renameUi(id) {
    const pl = playlists.find((p) => p.id === id);
    const title = $('lp-title');
    if (!pl || !title) return;
    const box = el('input', 'lp-rename');
    box.type = 'text';
    box.value = pl.name;
    box.setAttribute('aria-label', 'Playlist name');
    title.textContent = '';
    title.append(box);
    box.focus();
    box.select();
    let done = false;
    const finish = (keep) => { if (done) return; done = true; if (keep && box.value.trim()) editPlaylist(id, (p) => PC.rename(p, box.value)); else renderList(); };
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); e.stopPropagation(); });
    box.addEventListener('blur', () => finish(true));
  }
  // ---------- Your plays (Last.fm) ----------
  // "12 plays · last 3 days ago": from your Last.fm history (main.js: lastfm-sync.js).
  function playsText(n, last) {
    if (!n) return '';
    const ago = (ms) => { const d = Math.floor((Date.now() - ms) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : d < 365 ? `${Math.round(d / 30)} month${Math.round(d / 30) === 1 ? '' : 's'} ago` : `${Math.round(d / 365)} year${Math.round(d / 365) === 1 ? '' : 's'} ago`; };
    return `${n.toLocaleString()} play${n === 1 ? '' : 's'} on Last.fm${last ? ` · last ${ago(last)}` : ''}`;
  }
  // Most played: your songs by how often you've played them, one list (the playlist layout).
  // ---------- Playlist covers ----------
  // Your own (main.js: userData\playlist-covers), else a 2 × 2 of the first four albums' covers (one
  // cover when there are fewer), else a tile with its name. Drop a picture on it to use that.
  const plCovers = new Map(); // id|stamp → data URL promise
  const plCoverUrl = (pl) => {
    const k = `${pl.id}|${pl.cover}`;
    if (!plCovers.has(k)) plCovers.set(k, window.api.plCoverGet(pl.id).catch(() => null));
    return plCovers.get(k);
  };
  async function pickPlCover(id, file) {
    const stamp = await (file ? window.api.plCoverFile(id, file) : window.api.plCoverPick(id)).catch(() => null);
    if (stamp) editPlaylist(id, (p) => PC.setCover(p, stamp));
    else if (file) toast("That picture couldn't be used.");
  }
  // A song's small cover: a streamed song's picture, or your file's (made when it comes into view).
  const songPic = (t) => (t.stream ? [t.thumbnail, t.art].find((u) => typeof u === 'string' && /^(https:|nbcover:|data:image\/)/.test(u)) || '' : null);
  const thumbs = new Map(); // path → data URL promise
  const thumbOf = (p) => { if (!thumbs.has(p)) thumbs.set(p, window.api.libCover(p, 96).catch(() => null)); return thumbs.get(p); };
  const thumbIO = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      thumbIO.unobserve(en.target);
      thumbOf(en.target.dataset.path).then((u) => { if (u) { en.target.style.backgroundImage = `url("${u}")`; en.target.classList.add('pic'); } });
    }
  }, { root: $('lp-list'), rootMargin: '300px' });
  function plCover(pl, songs) {
    const box = coverBox('lp-acover lp-pl-cover', pl.name, '');
    box.title = 'Double-click to play · drop a picture here to make it the cover';
    box.addEventListener('dblclick', () => { if (shown.length) playFrom(0); });
    box.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
    box.addEventListener('dragleave', () => box.classList.remove('drop'));
    box.addEventListener('drop', (e) => {
      box.classList.remove('drop');
      const f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      pickPlCover(pl.id, window.api.pathForFile(f));
    });
    const set = (u) => { box.style.backgroundImage = `url("${u}")`; box.classList.add('pic'); };
    if (pl.cover) { plCoverUrl(pl).then((u) => { if (u) set(u); else auto(); }); return box; }
    auto();
    return box;
    // The first four different albums (a streamed song's picture counts as its own).
    function auto() {
      const seen = new Set(), pick = [];
      for (const t of songs) {
        const k = t.stream ? songPic(t) : `${(t.albumArtist || t.artist || '').toLowerCase()}|${(t.album || t.path).toLowerCase()}`;
        if (!k || seen.has(k)) continue;
        seen.add(k);
        pick.push(t);
        if (pick.length === 4) break;
      }
      if (!pick.length) return;
      Promise.all(pick.map((t) => (t.stream ? Promise.resolve(songPic(t)) : coverOf(t.path)))).then((urls) => {
        urls = urls.filter(Boolean);
        if (!box.isConnected && !box.parentNode) return;
        if (urls.length >= 4) {
          const g = el('div', 'lp-pl-mosaic');
          for (const u of urls.slice(0, 4)) { const c = el('span', ''); c.style.backgroundImage = `url("${u}")`; g.append(c); }
          box.append(g);
          box.classList.add('pic');
        } else if (urls.length) set(urls[0]);
      });
    }
  }
  // A playlist row: number, the song's cover, its name over its artist and album, stars, length.
  function plRow(t, i) {
    const r = el('div', 'lp-tr' + (t.playable ? '' : ' off'));
    r.tabIndex = 0;
    r.dataset.path = t.path;
    r.title = t.stream ? `${t.title}${t.artist ? ` · ${t.artist}` : ''}` : t.playable ? t.path : `${t.path}\nThis format can't play here.`;
    owner.set(r, t);
    const art = el('span', 'art');
    const sp = songPic(t);
    if (sp) { art.style.backgroundImage = `url("${sp}")`; art.classList.add('pic'); } else if (!t.stream) { art.dataset.path = t.path; thumbIO.observe(art); }
    const st = el('span', 'st');
    const sub = el('span', t.stream ? 'a sl-sub' : 'a');
    if (t.artist) { if (t.stream) sub.append(t.artist); else sub.append(artistLinks(t.artist)); }
    if (t.album) sub.append(`${t.artist ? ' · ' : ''}${t.album}`);
    const tEl = el('span', 't sl-title', t.title);
    if (window.AiTags) window.AiTags.mark(tEl, t); // (on the AI list: ai-tags.js)
    { const mv = hasMv(t); if (mv) tEl.append(mvBadge(mv)); }
    st.append(tEl, sub);
    // The number, and a play button in its place on hover.
    const n = el('span', 'n');
    const play = el('button', 'lp-n-play');
    play.type = 'button';
    play.title = `Play ${t.title}`;
    play.setAttribute('aria-label', `Play ${t.title}`);
    play.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
    play.addEventListener('click', (e) => { e.stopPropagation(); const k = shown.indexOf(t); if (k >= 0) playFrom(k); });
    play.addEventListener('dblclick', (e) => e.stopPropagation());
    n.append(el('span', 'lp-n-num', String(i + 1)), play);
    r.append(n, art, st, stars(t), lengthCell(t));
    // Title → its album (the song picked out); artist → their page; album → the album.
    if (window.SongLinks) { window.SongLinks.bind(r, t, () => shown); if (!t.stream && t.album) window.SongLinks.wrapAlbum(sub, t.album); }
    return r;
  }
  // ---------- Loved: one list ----------
  // When each of your files was loved (the library keeps only whether it is): path → time.
  const LOVED_AT = 'nabbit.lovedAt';
  let lovedAt = {};
  try { lovedAt = JSON.parse(localStorage.getItem(LOVED_AT) || '{}') || {}; } catch { lovedAt = {}; }
  function lovedWhen(p, on) {
    if (on) lovedAt[p] = lovedAt[p] || Date.now(); else delete lovedAt[p];
    try { localStorage.setItem(LOVED_AT, JSON.stringify(lovedAt)); } catch { /* not kept */ }
  }
  // Every loved song: your files (♥ in the library) and streamed ones (loves.js), one entry per song
  // (a streamed love that's also one of your files shows as your file), each with when it was loved.
  function lovedAll() {
    const out = [];
    const mine = new Set();
    for (const t of tracks) {
      if (!t.loved) continue;
      out.push({ t, at: lovedAt[t.path] || t.added || t.mtime || 0 });
      if (window.Loves) mine.add(window.Loves.keyOf(t));
    }
    if (window.Loves) {
      for (const x of window.Loves.list()) {
        if (mine.has(window.Loves.keyOf(x))) continue;
        out.push({ t: findable(x, window.Loves.keyOf(x)), at: x.at || 0 });
      }
    }
    return out;
  }
  // A song known only by its name (a love or a play kept without a link): looked up when it plays.
  const findable = (x, key) => {
    const ok = PC.isStreamItem(x.url);
    return { ...x, url: ok ? x.url : '', path: ok ? x.url : `find:${key}`, stream: true, playable: true, ...(ok ? {} : { lookup: true }) };
  };
  // 4 stars and up: your files and streamed songs (StreamRatings) together.
  function ratedAll() {
    const out = [];
    const mine = new Set();
    for (const t of tracks) {
      if (!(t.rating >= 4)) continue;
      out.push({ t, at: t.mtime || 0 });
      if (window.Loves) mine.add(window.Loves.keyOf(t));
    }
    if (window.StreamRatings && window.Loves) {
      for (const x of window.StreamRatings.list()) {
        const k = window.Loves.keyOf(x);
        if (x.rating >= 4 && !mine.has(k)) out.push({ t: findable(x, k), at: x.at || 0 });
      }
    }
    return out;
  }
  // Most played: your files with plays on Last.fm, and the songs you play most that aren't among your
  // files (to stream), from the history Last.fm stats keeps. Fetched again at most once a minute.
  let lfTop = [], lfTopAt = 0, lfTopBusy = false;
  function lfTopGet() {
    if (!window.api.lastfmTopSongs || lfTopBusy || Date.now() - lfTopAt < 60000) return lfTop;
    lfTopBusy = true;
    window.api.lastfmTopSongs(2000).then((rows) => {
      lfTop = Array.isArray(rows) ? rows : [];
      lfTopAt = Date.now();
      renderSide();
      if (mode === 'player' && view.kind === 'played' && (!window.Sources || window.Sources.get() === 'local')) renderList();
    }).catch(() => { lfTopAt = Date.now(); }).finally(() => { lfTopBusy = false; });
    return lfTop;
  }
  function playedAll() {
    const out = tracks.filter((t) => t.lfPlays > 0).map((t) => ({ t, at: t.lfLast || 0 }));
    for (const x of lfTopGet()) {
      const k = window.Loves ? window.Loves.keyOf(x) : `${x.artist}|${x.title}`;
      out.push({ t: findable({ title: x.title, artist: x.artist, album: x.album, thumbnail: x.image, lfPlays: x.n, lfLast: x.last }, k), at: x.last || 0 });
    }
    return out;
  }
  const byText = (f) => (a, b) => BY_TEXT.compare(String(f(a.t) || ''), String(f(b.t) || ''));
  const ORDER_TEXT = [['title', 'Title', byText((t) => t.title)], ['artist', 'Artist', (a, b) => byText((t) => t.artist)(a, b) || byText((t) => t.title)(a, b)], ['album', 'Album', (a, b) => byText((t) => t.album)(a, b) || byText((t) => t.title)(a, b)]];
  const rateOf = (t) => (t.stream ? (window.StreamRatings ? window.StreamRatings.get(t) : 0) : t.rating || 0);
  const SONG_LISTS = {
    loved: {
      title: 'Loved', kind: 'Your loves', all: () => lovedAll(),
      icon: '<path d="M12 20.3 4.6 13a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9a4.6 4.6 0 0 1 6.5 6.5z"/>',
      orders: [['new', 'Recently loved', (a, b) => b.at - a.at], ['old', 'First loved', (a, b) => a.at - b.at], ...ORDER_TEXT],
      empty: 'Nothing loved yet. Press ♥ on any song (your files, YouTube Music, SoundCloud…) and it shows up here.',
    },
    rated: {
      title: '4 stars and up', kind: 'Your best rated', all: () => ratedAll(),
      icon: '<path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/>',
      orders: [['stars', 'Most stars', (a, b) => (rateOf(b.t) - rateOf(a.t)) || (b.at - a.at)], ['new', 'Recently rated', (a, b) => b.at - a.at], ...ORDER_TEXT],
      empty: 'No songs with 4 or 5 stars yet. Click the stars on any song (your files or streamed ones) to rate it.',
    },
    played: {
      title: 'Most played', kind: 'From your Last.fm history', all: () => playedAll(),
      icon: '<path d="M5 20V11M10 20V4M15 20v-7M20 20V8" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round"/>',
      orders: [['plays', 'Most plays', (a, b) => ((b.t.lfPlays || 0) - (a.t.lfPlays || 0)) || (b.at - a.at)], ['recent', 'Played lately', (a, b) => b.at - a.at], ...ORDER_TEXT],
      empty: 'No plays yet. Your plays come from Last.fm: Player → Last.fm stats fetches your history.',
      extra: (t) => (t.lfPlays ? ` · ${t.lfPlays.toLocaleString()} play${t.lfPlays === 1 ? '' : 's'}` : ''),
    },
  };
  const songOrder = (id, def) => { try { return localStorage.getItem(id === 'loved' ? 'nabbit.lovedSort' : `nabbit.order.${id}`) || def; } catch { return def; } };
  // Loved, 4 stars and up, Most played: one list each, your files and streamed songs together (laid out
  // like a playlist), whether or not you have music folders.
  function renderSongs(list, id) {
    const cfg = SONG_LISTS[id];
    const q = $('lib-q').value.trim().toLowerCase();
    const all = cfg.all();
    const sort = songOrder(id, cfg.orders[0][0]);
    const cur = cfg.orders.find(([v]) => v === sort) || cfg.orders[0];
    const rows = all.filter(({ t }) => !q || [t.title, t.artist, t.album, t.albumArtist].some((x) => String(x || '').toLowerCase().includes(q))).sort(cur[2]);
    albums = [];
    shown = rows.map((x) => x.t).filter((t) => t.playable);
    const total = all.reduce((s2, x) => s2 + (x.t.duration || 0), 0);
    const nFiles = all.filter((x) => !x.t.stream).length;
    const sub = `${all.length.toLocaleString()} song${all.length === 1 ? '' : 's'}${total ? ` · ${fmtLong(total)}` : ''}${all.length ? ` · ${nFiles.toLocaleString()} your file${nFiles === 1 ? '' : 's'}, ${(all.length - nFiles).toLocaleString()} streamed` : ''}`;
    $('lp-title').textContent = cfg.title;
    $('lp-stats').textContent = sub;
    statusR(sub);
    $('lp-sort').classList.add('hidden');
    const top = el('div', 'lp-pl-top');
    const cov = el('div', `lp-acover lp-pl-cover lp-loved-cover lp-list-${id}`);
    cov.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${cfg.icon}</svg>`;
    cov.title = 'Double-click to play';
    cov.addEventListener('dblclick', () => { if (shown.length) playFrom(0); });
    const meta = el('div', 'lp-pl-meta');
    meta.append(el('span', 'lp-pl-kind', cfg.kind), el('b', 'lp-pl-name', cfg.title), el('span', 'lp-pl-sub', sub));
    const bar = el('div', 'lp-pl-bar');
    const btn = (label, fn, cls = '') => { const b = el('button', `lp-txt ${cls}`, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
    bar.append(btn('Play', () => { if (shown.length) playFrom(0); }), btn('⤮ Shuffle', () => {
      if (!shown.length) return;
      const q2 = shown.slice();
      for (let k = q2.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [q2[k], q2[j]] = [q2[j], q2[k]]; }
      shown = q2;
      playFrom(0);
      renderList();
    }));
    // The order: one button that steps through them.
    const ord = btn(`Order: ${cur[1]}`, () => {
      const nx = cfg.orders[(cfg.orders.indexOf(cur) + 1) % cfg.orders.length];
      try { localStorage.setItem(id === 'loved' ? 'nabbit.lovedSort' : `nabbit.order.${id}`, nx[0]); } catch { /* not kept */ }
      renderList();
    });
    ord.title = 'Click for the next order';
    bar.append(ord);
    meta.append(bar);
    top.append(cov, meta);
    list.append(top);
    if (!all.length) { list.append(el('p', 'lp-empty', cfg.empty)); return; }
    if (!rows.length) { list.append(el('p', 'lp-empty', 'Nothing matches.')); return; }
    const box = el('div', `lp-tracks lp-pl lp-${id}`);
    list.append(box);
    window.LazyList.virtual(box, rows.length, (k) => {
      const t = rows[k].t;
      const r = plRow(t, k);
      r.classList.add('pl', 'loved');
      r.draggable = !t.lookup; // (onto a playlist in the sidebar)
      if (cfg.extra) { const s2 = r.querySelector('.st .a'); if (s2) s2.append(cfg.extra(t)); }
      if (t.lookup) r.title = `${t.title}${t.artist ? ` · ${t.artist}` : ''}\nFound on YouTube Music or SoundCloud when it plays.`;
      else if (id === 'played' && !t.stream) r.title = `${t.path}\n${playsText(t.lfPlays, t.lfLast)}`;
      if (current && current.path === t.path) r.classList.add('now');
      if (window.RowEdges) window.RowEdges.attach(r, {
        left: id === 'loved' ? { label: 'Unlove', title: 'Take it out of Loved', fn: () => { if (t.stream) { if (window.Loves) window.Loves.set(t, false); } else rate(t, { loved: false }).then(() => renderList()); } } : null,
        right: t.playable ? { label: 'Play next', title: 'Play it after this song', fn: () => queueSongs([t], true) } : null,
      });
      return r;
    }, { rowH: 50, onShow: () => markPlaying() });
    markPlaying();
  }
  // A playlist's songs, in its order, as one list: drag a row to move it, ✕ to take it out.
  let keepTop = 0, keepFor = null;
  function renderPlaylist(list) {
    const pl = playlists.find((p) => p.id === view.id);
    if (!pl) { view = { kind: 'all', artist: null }; renderList(); return; }
    const byPath = new Map(tracks.map((t) => [t.path, t]));
    for (const [p, t] of outside) if (!byPath.has(p)) byPath.set(p, t);
    // Streamed songs (YouTube Music, SoundCloud): from their details kept in the playlist.
    for (const p of pl.items) if (PC.isStreamItem(p)) byPath.set(p, streamTrack(pl, p));
    // Songs from outside your music folders (added from Explorer or Recent downloads): read once.
    const unknown = pl.items.filter((p) => !byPath.has(p) && !outsideAsked.has(p));
    if (unknown.length) {
      for (const p of unknown) outsideAsked.add(p);
      window.api.playFilesInfo(unknown).then((got) => { for (const t of got || []) outside.set(t.path, t); if ((got || []).length && view.kind === 'playlist') renderList(); }).catch(() => {});
    }
    const q = $('lib-q').value.trim().toLowerCase();
    const match = (t) => !q || [t.title, t.artist, t.album, t.albumArtist].some((x) => String(x || '').toLowerCase().includes(q));
    const rows = pl.items.map((p, i) => ({ p, i, t: byPath.get(p) })).filter((x) => !x.t || match(x.t));
    albums = [];
    shown = rows.filter((x) => x.t && x.t.playable).map((x) => x.t);
    $('lp-title').textContent = pl.name;
    $('lp-title').title = 'Double-click to rename';
    const total = shown.reduce((s, t) => s + (t.duration || 0), 0);
    $('lp-stats').textContent = `Playlist · ${pl.items.length.toLocaleString()} song${pl.items.length === 1 ? '' : 's'}${total ? ` · ${fmtLong(total)}` : ''}`;
    statusR($('lp-stats').textContent);
    $('lp-sort').classList.add('hidden');
    // Laid out like an album: the cover (yours, else the first four songs' covers), its name, then
    // the songs with their covers.
    const top = el('div', 'lp-pl-top');
    top.append(plCover(pl, rows.filter((x) => x.t).map((x) => x.t)));
    const meta = el('div', 'lp-pl-meta');
    meta.append(el('span', 'lp-pl-kind', 'Playlist'), el('b', 'lp-pl-name', pl.name),
      el('span', 'lp-pl-sub', `${pl.items.length.toLocaleString()} song${pl.items.length === 1 ? '' : 's'}${total ? ` · ${fmtLong(total)}` : ''}`));
    const bar = el('div', 'lp-pl-bar');
    const btn = (label, fn, cls = '') => { const b = el('button', `lp-txt ${cls}`, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
    bar.append(btn(pl.cover ? 'Change cover' : 'Add cover', () => pickPlCover(pl.id)));
    if (pl.cover) bar.append(btn('Remove cover', () => { window.api.plCoverClear(pl.id); editPlaylist(pl.id, (p) => PC.setCover(p, '')); }, 'dim'));
    // Its own effects: the player's Effects as they are now, on while its songs play.
    if (pl.fx) bar.append(btn('Update its effects', () => { editPlaylist(pl.id, (p) => PC.setFx(p, window.PlayerFx.snapshot())); toast('Saved the effects as they are now for this playlist'); plFx(); }, 'pl-fx-on'),
      btn('Remove its effects', () => { editPlaylist(pl.id, (p) => PC.setFx(p, null)); toast('This playlist plays with your usual effects again'); plFx(); }, 'dim'));
    else bar.append(btn('Save effects for it', () => { if (!window.PlayerFx) return; editPlaylist(pl.id, (p) => PC.setFx(p, window.PlayerFx.snapshot())); toast('This playlist now has its own effects (the ones on now): they switch on while its songs play'); plFx(); }));
    bar.lastChild.title = 'Effects (EQ, stereo, mastering, limiter) just for this playlist: on while its songs play, your usual ones after';
    bar.append(btn('Rename', () => renameUi(pl.id)), btn('Export M3U8…', async () => { try { const r = await window.api.plExportM3u(pl.id); if (r) toast(`Saved ${r.count} songs as an M3U8 playlist`); } catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); } }), btn('Convert to…', () => { if (window.PlaylistConverter) window.PlaylistConverter.open({ playlistId: pl.id }); }), plSyncBtn(pl, btn), btn('Delete playlist', () => {
      if (bar.dataset.sure !== '1') { bar.dataset.sure = '1'; bar.lastChild.textContent = 'Click again to delete'; setTimeout(() => { if (bar.isConnected) { bar.dataset.sure = ''; bar.lastChild.textContent = 'Delete playlist'; } }, 3000); return; }
      view = { kind: 'all', artist: null };
      if (pl.cover) window.api.plCoverClear(pl.id);
      savePlaylists(playlists.filter((p) => p.id !== pl.id));
      render();
    }, 'dim'));
    meta.append(bar);
    top.append(meta);
    list.append(top);
    if (!pl.items.length) { list.append(el('p', 'lp-empty', 'Empty. Right-click songs (or drag them onto the playlist in the sidebar) to add them.')); return; }
    const box = el('div', 'lp-tracks lp-pl');
    // Only the rows on screen are in the page (lazy-list.js): a playlist of thousands scrolls like one of ten.
    const makeRow = (k) => {
      const { p, i, t } = rows[k];
      let r;
      if (t) r = plRow(t, i);
      else {
        r = el('div', 'lp-tr off missing');
        r.title = `${p}\nNot in your library any more.`;
        const st = el('span', 'st');
        st.append(el('span', 't', p.split(/[\\/]/).pop()), el('span', 'a', 'Missing'));
        r.append(el('span', 'n', String(i + 1)), el('span', 'art'), st, el('span', ''), el('span', 'd', ''));
      }
      r.classList.add('pl');
      if (current && current.path === p) r.classList.add('now');
      r.dataset.idx = String(i);
      r.draggable = true;
      const x = el('button', 'lp-pl-x', '✕');
      x.type = 'button';
      x.title = 'Take it out of this playlist';
      x.addEventListener('click', (e) => { e.stopPropagation(); editPlaylist(pl.id, (pp) => PC.removeAt(pp, i)); });
      r.append(x);
      if (window.RowEdges) window.RowEdges.attach(r, {
        left: { label: 'Remove', title: 'Take it out of this playlist', fn: () => editPlaylist(pl.id, (pp) => PC.removeAt(pp, i)) },
        right: t && t.playable ? { label: 'Play next', title: 'Play it after this song', fn: () => queueSongs([t], true) } : null,
      });
      return r;
    };
    // Reordering by dragging rows.
    let from = -1;
    box.addEventListener('dragstart', (e) => {
      const r = e.target.closest('.lp-tr.pl');
      if (!r) return;
      from = Number(r.dataset.idx);
      e.dataTransfer.effectAllowed = 'move';
      const t = owner.get(r);
      if (t) e.dataTransfer.setData('application/x-nabbit-paths', JSON.stringify([t.path]));
      r.classList.add('dragging');
    });
    box.addEventListener('dragover', (e) => {
      if (from < 0) return;
      e.preventDefault();
      const r = e.target.closest('.lp-tr.pl');
      for (const x of box.querySelectorAll('.drop-before, .drop-after')) x.classList.remove('drop-before', 'drop-after');
      if (!r) return;
      const after = e.offsetY > r.clientHeight / 2;
      r.classList.add(after ? 'drop-after' : 'drop-before');
    });
    box.addEventListener('drop', (e) => {
      if (from < 0) return;
      e.preventDefault();
      const r = e.target.closest('.lp-tr.pl');
      const to = r ? Number(r.dataset.idx) + (r.classList.contains('drop-after') ? 1 : 0) : pl.items.length;
      const f = from;
      from = -1;
      if (to !== f && to !== f + 1) editPlaylist(pl.id, (pp) => PC.moveItem(pp, f, to));
      else renderList();
    });
    box.addEventListener('dragend', () => { from = -1; for (const x of box.querySelectorAll('.dragging, .drop-before, .drop-after')) x.classList.remove('dragging', 'drop-before', 'drop-after'); });
    list.append(box);
    window.LazyList.virtual(box, rows.length, makeRow, {
      rowH: 50,
      // A row kept from before: whether it's the one playing now.
      onShow: (idx) => { for (const k of idx) { const r = box.querySelector(`.lp-tr[data-idx="${rows[k].i}"]`); if (r) r.classList.toggle('now', !!current && current.path === rows[k].p); } },
    });
    // Redrawn after an edit (a song moved or taken out): back where you were.
    if (keepTop) list.scrollTop = keepTop;
    markPlaying();
  }
  $('lp-title').addEventListener('dblclick', () => { if (view.kind === 'playlist') renameUi(view.id); });

  // ---------- Right-click menu on songs ----------
  function songMenu(t, x, y) {
    closeMenu();
    const m = el('div', 'lp-ctx sm-ctx');
    m.setAttribute('role', 'menu');
    const item = (label, fn, cls = '') => { const b = el('button', `lp-ctx-i ${cls}`, label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.addEventListener('click', () => { closeMenu(); fn(); }); m.append(b); return b; };
    const sep = () => m.append(el('div', 'lp-ctx-sep'));
    item('Play', () => playFrom(shown.indexOf(t)));
    item('Play next', () => queueSongs([t], true));
    // A row with ▸ that opens a list beside the menu (on hover, a click or →); one open at a time.
    let fly = null, flyFrom = null;
    const shut = () => { if (fly) { fly.remove(); fly = null; } if (flyFrom) { flyFrom.classList.remove('open'); flyFrom = null; } };
    m.addEventListener('pointerover', (e) => { const x = e.target.closest('.lp-ctx-i'); if (x && x !== flyFrom && !x.classList.contains('sm-more')) shut(); });
    const flyRow = (label, build) => {
      const b = el('button', 'lp-ctx-i sm-more', label);
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.setAttribute('aria-haspopup', 'menu');
      const show = () => {
        if (flyFrom === b) return;
        shut();
        const f = el('div', 'lp-ctx sm-ctx sm-fly');
        f.setAttribute('role', 'menu');
        const fItem = (text, fn, host = f, cls = '') => { const x = el('button', `lp-ctx-i ${cls}`, text); x.type = 'button'; x.setAttribute('role', 'menuitem'); x.addEventListener('click', () => { closeMenu(); fn(); }); host.append(x); return x; };
        build(f, fItem);
        document.body.append(f);
        const r = b.getBoundingClientRect(), mr = m.getBoundingClientRect(), fr = f.getBoundingClientRect();
        const right = mr.right + fr.width + 6 < innerWidth;
        f.style.left = `${right ? mr.right - 2 : Math.max(4, mr.left - fr.width + 2)}px`;
        f.style.top = `${Math.max(4, Math.min(r.top - 5, innerHeight - fr.height - 8))}px`;
        fly = f; flyFrom = b;
        b.classList.add('open');
      };
      b.addEventListener('pointerenter', show);
      b.addEventListener('click', () => { show(); const first = fly && fly.querySelector('input, button'); if (first) first.focus(); });
      b.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { e.preventDefault(); b.click(); } });
      m.append(b);
      return b;
    };
    // Add to queue ▸ : the one playing, another of yours, or a new one.
    flyRow('Add to queue', (f, fItem) => queueChoices(f, fItem, [t]));
    // Add to playlist ▸ : find one, or make a new one (as on streamed songs).
    flyRow('Add to playlist', (f, fItem) => {
      const find = document.createElement('input');
      find.type = 'text'; find.className = 'sm-find'; find.placeholder = 'Find a playlist'; find.spellcheck = false;
      find.setAttribute('aria-label', 'Find a playlist');
      f.append(find);
      fItem('+ New playlist', () => newPlaylist([t.path], false), f, 'sm-new');
      f.append(el('div', 'lp-ctx-sep'));
      const box = el('div', 'sm-pls');
      f.append(box);
      const paint = () => {
        box.textContent = '';
        const q = find.value.trim().toLowerCase();
        const pls = playlists.filter((pl) => !q || String(pl.name).toLowerCase().includes(q));
        for (const pl of pls) fItem(pl.name, () => addToPlaylist(pl.id, [t.path]), box);
        if (!pls.length) box.append(el('div', 'sm-none', q ? 'No playlist by that name' : 'No playlists yet'));
      };
      find.addEventListener('input', paint);
      find.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { const x = box.querySelector('button'); if (x) x.click(); }
        if (e.key === 'ArrowDown') { e.preventDefault(); const x = f.querySelector('.sm-new, .sm-pls button'); if (x) x.focus(); }
        e.stopPropagation();
      });
      paint();
    });
    if (window.SongInfo) item('Song info', () => window.SongInfo.open(t));
    if (view.kind === 'playlist') {
      const idx = (playlists.find((p) => p.id === view.id) || { items: [] }).items.indexOf(t.path);
      if (idx >= 0) item('Take out of this playlist', () => editPlaylist(view.id, (p) => PC.removeAt(p, idx)));
    }
    // 👎 the song, or block its artist (blocks.js).
    if (window.Blocks) {
      sep();
      const dis = window.Blocks.disliked(t);
      item(dis ? 'Remove dislike' : 'Dislike', () => dislikeSong(t, !dis));
      // On the AI list (ai-tags.js): Not AI takes the tag off that artist.
      const ai = window.AiTags && window.AiTags.of(t);
      if (ai) item(`Not AI (take the tag off ${ai.name})`, () => { window.AiTags.notAi(ai.name, true); toast(`${ai.name}: no AI tag any more (Settings → AI music blocker to undo)`); });
      // Block artist ▸ : each artist on it (features too), blocked or unblocked one by one.
      const names = window.Blocks.menuNames(t);
      if (names.length) flyRow('Block artist', (f, fItem) => {
        for (const who of names) { const bl = window.Blocks.artistBlocked(who); fItem(bl ? `Unblock ${who}` : `Block ${who}`, () => blockArtist(who, !bl)); }
      });
    }
    // Your own files: split them, shrink them, or look for them on Soulseek (src/file-actions.js).
    if (!t.stream && t.path && window.FileActions) {
      sep();
      item('Separate stems', () => window.FileActions.stems([t.path]));
      item('Compress', () => window.FileActions.compress([t.path]));
      item('Search on Soulseek', () => window.FileActions.soulseek(t));
    }
    sep();
    if (!t.stream && t.path && window.TagEditor && tracks.some((x) => x.path === t.path)) item('Edit details…', () => window.TagEditor.open([t.path]));
    if (!t.stream && t.path && window.CoverFinder && tracks.some((x) => x.path === t.path)) item('Find a new cover…', () => window.CoverFinder.open(t));
    item('Show in folder', () => window.api.showItem(t.path));
    // Plug-ins' own items (src/plugin-host.js)
    if (window.PluginHost) window.PluginHost.songMenu(item, sep, t);
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
    m.style.top = `${Math.min(y, window.innerHeight - r.height - 8)}px`;
    m.querySelector('button').focus();
  }
  function closeMenu() { for (const m of document.querySelectorAll('.lp-ctx')) m.remove(); }
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('.lp-ctx')) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu);
  // An album's or playlist's right-click menu: all its songs at once (play, shuffle, play next, add to a queue).
  function groupMenu(title, songs, x, y) {
    closeMenu();
    songs = (songs || []).filter((t) => t && t.playable !== false);
    if (!songs.length) return;
    const m = el('div', 'lp-ctx sm-ctx');
    m.setAttribute('role', 'menu');
    const item = (label, fn, cls = '') => { const b = el('button', `lp-ctx-i ${cls}`, label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.addEventListener('click', () => { closeMenu(); fn(); }); m.append(b); return b; };
    m.append(el('div', 'lp-ctx-h', `${title} · ${songs.length} song${songs.length === 1 ? '' : 's'}`));
    item('Play', () => window.Player.playTracks(songs, 0));
    item('Shuffle', () => { const q = songs.slice(); for (let k = q.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [q[k], q[j]] = [q[j], q[k]]; } window.Player.playTracks(q, 0); });
    item('Play next', () => queueSongs(songs, true, title));
    m.append(el('div', 'lp-ctx-sep'));
    qs.list.forEach((q, k) => item(k === qs.active ? `Add to ${q.name} (playing)` : `Add to ${q.name}`, () => { if (k === qs.active) queueSongs(songs, false, title); else addToQueueAt(k, songs); }, k === qs.active ? 'sm-cur' : ''));
    if (qs.list.length < QMAX) item('Add to a new queue', () => addToQueueAt(-1, songs), 'sm-new');
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
    m.style.top = `${Math.min(y, window.innerHeight - r.height - 8)}px`;
    m.querySelector('button').focus();
  }
  // Play next / add to queue: after the playing song, or at the end; starts playing if nothing is.
  function queueSongs(list, next, label = '') {
    if (held()) return;
    list = list.filter((t) => t && t.playable);
    if (!list.length) return;
    if (!current) { base = list.slice(); queue = list.slice(); start(0); return; }
    rememberQueue(`adding ${label || (list.length > 1 ? `${list.length} songs` : list[0].title)}`);
    if (next) queue.splice(qi + 1, 0, ...list); else queue.push(...list);
    base.push(...list.filter((t) => !base.includes(t)));
    paintUpNext();
    const what = label ? `${label} (${list.length} song${list.length === 1 ? '' : 's'})` : list.length > 1 ? `${list[0].title} and ${list.length - 1} more` : list[0].title;
    toast(next ? `Playing next: ${what}` : `Added to the queue: ${what}`);
  }
  // A short note at the bottom of the window.
  let toastTimer = 0;
  function toast(text) {
    let t = document.querySelector('.lp-toast');
    if (!t) { t = el('div', 'lp-toast'); t.setAttribute('role', 'status'); document.body.append(t); }
    t.textContent = text;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
  }
  // Albums as a list (covers beside their songs) or a grid of covers (click one for its songs).
  let layout = 'list', openAlbum = null;
  try { if (localStorage.getItem('nabbit.lpLayout') === 'grid') layout = 'grid'; } catch { /* list */ }
  const paintLayout = () => {
    const b = $('lp-layout'), g = layout === 'grid';
    b.classList.toggle('grid', g);
    b.setAttribute('aria-pressed', String(g));
    b.setAttribute('aria-label', g ? 'Show as a list' : 'Show as a grid');
    b.title = g ? 'Show albums as a list with their songs' : 'Show albums as a grid of covers';
  };
  $('lp-layout').addEventListener('click', () => {
    layout = layout === 'grid' ? 'list' : 'grid';
    openAlbum = null;
    try { localStorage.setItem('nabbit.lpLayout', layout); } catch { /* none */ }
    paintLayout();
    renderList();
    $('lp-list').scrollTop = 0;
  });
  paintLayout();
  $('lp-sort').addEventListener('click', () => {
    sortBy = sortBy === 'album' ? 'folder' : 'album';
    try { localStorage.setItem('nabbit.lpSort', sortBy); } catch { /* none */ }
    renderList();
    $('lp-list').scrollTop = 0;
  });
  $('lib-add').addEventListener('click', async () => { const f = await window.api.libAddFolder(); if (f) { folders = f; renderSide(); } });
  $('lib-rescan').addEventListener('click', () => window.api.libScan());

  // ---------- Album list ----------
  const covers = new Map(); // path → data URL | null
  const coverIO = new IntersectionObserver((entries) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      coverIO.unobserve(en.target);
      paintCover(en.target, en.target.dataset.path);
    }
  }, { root: $('lp-list'), rootMargin: '400px' });
  // A song without a cover found is asked again after a minute (a picture added, or a hiccup making it),
  // not kept as none for the rest of the session.
  const coverMiss = new Map();
  async function coverOf(p) {
    if (typeof p !== 'string' || !p) return null;
    if (covers.has(p) && coverMiss.has(p) && Date.now() - coverMiss.get(p) > 60000) { covers.delete(p); coverMiss.delete(p); }
    if (!covers.has(p)) covers.set(p, window.api.libCover(p, 360).catch(() => null).then((u) => { if (!u) coverMiss.set(p, Date.now()); return u; }));
    return covers.get(p);
  }
  async function paintCover(box, p) {
    const url = await coverOf(p);
    if (url) { box.style.backgroundImage = `url("${url}")`; box.classList.add('pic'); }
  }
  // What stands in for a cover: a colour and one of the drawn ones (src/assets/covers), always the same for a name.
  function standIn(box, name) {
    const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    box.style.setProperty('--hue', String(h % 360));
    box.dataset.art = String(Math.floor(h / 360) % 10);
  }
  // A cover-less album gets a tile with its name.
  function coverBox(cls, album, path) {
    const b = el('div', cls);
    b.dataset.path = path;
    standIn(b, album);
    b.append(el('span', 'lp-cover-name', album));
    return b;
  }
  function render() {
    renderSide();
    renderList();
  }
  let shownKey = '';
  function renderList() {
    const list = $('lp-list');
    // Somewhere new (not the same list again): its content slides in.
    const vk = `${view.kind}:${view.id || view.artist || ''}`;
    if (vk !== shownKey) { shownKey = vk; openAlbum = null; if (window.NabbitMotion) window.NabbitMotion.enter(list); }
    $('lp-sort').classList.remove('hidden');
    $('lp-title').title = '';
    $('lp').classList.toggle('pl-view', view.kind === 'playlist' || (!!SONG_LISTS[view.kind] && !view.artist)); // no album columns over a playlist
    // Loved, 4 stars and up, Most played: one list each (your files and streamed songs together),
    // whether or not you have any music folders.
    if (SONG_LISTS[view.kind] && !view.artist) { keepFor = null; list.textContent = ''; for (const r of pendingRows.keys()) rowsIO.unobserve(r); pendingRows.clear(); renderSongs(list, view.kind); return; }
    if (view.kind === 'playlist') {
      keepTop = keepFor === view.id ? list.scrollTop : 0; // the same playlist again: stay put
      keepFor = view.id;
      list.textContent = '';
      for (const r of pendingRows.keys()) rowsIO.unobserve(r);
      pendingRows.clear();
      renderPlaylist(list);
      return;
    }
    keepFor = null;
    const tr = filtered();
    albums = sortBy === 'folder' ? Core.groupFolders(tr, folders) : Core.groupAlbums(tr, folders);
    // Grid: every album's cover; one opened: just its songs.
    const gridAll = layout === 'grid' && !openAlbum;
    if (layout === 'grid' && openAlbum) { const one = albums.filter((a) => a.key === openAlbum); if (one.length) albums = one; else openAlbum = null; }
    $('lp').classList.toggle('grid-view', layout === 'grid' && !openAlbum);
    // Sort: an album (a disc) or a folder, whichever it's sorted by.
    const sb = $('lp-sort'), byFolder = sortBy === 'folder';
    if (sb.dataset.by !== sortBy) {
      sb.dataset.by = sortBy;
      sb.innerHTML = byFolder
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 6.5a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/></svg>';
      sb.setAttribute('aria-label', `Sort: ${byFolder ? 'Folder' : 'Album'}`);
      sb.title = byFolder ? 'Following your folders: click to group by album' : 'Grouped by album: click to follow your folders';
    }
    shown = albums.flatMap((a) => a.tracks);
    // Loved: your streamed loves too (YouTube Music, SoundCloud, Spotify: loves.js), after your files.
    let lovedStreams = [];
    if (view.kind === 'loved' && !view.artist && window.Loves) {
      const q = $('lib-q').value.trim().toLowerCase();
      lovedStreams = window.Loves.list().filter((x) => x.url).map((x) => ({ ...x, path: x.url, stream: true, playable: true }))
        .filter((t) => !q || [t.title, t.artist, t.album].some((x) => String(x || '').toLowerCase().includes(q)));
    }
    $('lp-title').textContent = view.artist || { all: 'Local Files', recent: 'Recently added', loved: 'Loved', rated: '4 stars and up', played: 'Most played', never: 'Never played', stale: 'Not played in a year' }[view.kind];
    const total = shown.reduce((s, t) => s + (t.duration || 0), 0);
    $('lp-stats').textContent = shown.length ? `${albums.length} album${albums.length === 1 ? '' : 's'} · ${shown.length} songs · ${fmtLong(total)}` : '';
    statusR(shown.length ? `${albums.length.toLocaleString()} album${albums.length === 1 ? '' : 's'} · ${shown.length.toLocaleString()} song${shown.length === 1 ? '' : 's'} · ${fmtSize(shown.reduce((s2, t) => s2 + (t.size || 0), 0))} · ${fmtLong(total)}` : '');
    list.textContent = '';
    for (const r of pendingRows.keys()) rowsIO.unobserve(r);
    pendingRows.clear();
    if (!tracks.length) {
      list.append(el('p', 'lp-empty', foldersOff.length ? 'Your folders with songs are switched off: switch one on under Folders in the sidebar.' : folders.length ? 'No music found yet in your folders. Add a folder in the sidebar, or wait for the scan.' : 'Add a music folder in the sidebar to start.'));
      return;
    }
    if (!shown.length && !lovedStreams.length) { list.append(el('p', 'lp-empty', 'Nothing matches.')); return; }
    const frag = document.createDocumentFragment();
    if (gridAll && albums.length) {
      const grid = el('div', 'lp-grid');
      for (const a of albums) {
        const tile = el('div', 'lp-gtile');
        tile.tabIndex = 0;
        tile.setAttribute('role', 'button');
        tile.title = `${a.album}${a.artist ? ` · ${a.artist}` : ''}\nClick for its songs, double-click to play it`;
        const cov = coverBox('lp-gcover', a.album, a.tracks[0].path);
        coverIO.observe(cov);
        const play = el('button', 'lp-gplay');
        play.type = 'button';
        play.setAttribute('aria-label', `Play ${a.album}`);
        play.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
        play.addEventListener('click', (e) => { e.stopPropagation(); playFrom(shown.indexOf(a.tracks[0])); });
        cov.append(play);
        tile.append(cov, el('b', '', a.album), el('span', '', [a.artist, a.year || ''].filter(Boolean).join(' · ')));
        const openIt = () => { openAlbum = a.key; renderList(); $('lp-list').scrollTop = 0; };
        tile.addEventListener('click', openIt);
        tile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIt(); } });
        tile.addEventListener('dblclick', (e) => { e.preventDefault(); playFrom(shown.indexOf(a.tracks[0])); });
        grid.append(tile);
      }
      frag.append(grid);
    }
    if (layout === 'grid' && openAlbum) {
      const back = el('button', 'lp-gback', '← All albums');
      back.type = 'button';
      back.addEventListener('click', () => { openAlbum = null; renderList(); });
      frag.append(back);
    }
    for (const a of gridAll ? [] : albums) {
      const sec = el('section', 'lp-album');
      const head = el('div', 'lp-ahead');
      head.title = a.folderView ? a.path || a.folder : '';
      head.append(el('b', '', a.album), el('span', 'dim', a.year ? `(${a.year})` : ''), el('span', 'lp-sp'), el('span', 'lp-atime', fmtTime(a.duration)));
      const grid = el('div', 'lp-agrid');
      const cov = coverBox('lp-acover', a.album, a.tracks[0].path);
      cov.title = 'Double-click to play the album';
      cov.addEventListener('dblclick', () => playFrom(shown.indexOf(a.tracks[0])));
      coverIO.observe(cov);
      const info = el('div', 'lp-ainfo');
      const t0 = a.tracks[0];
      const aname = el('span', 'hi');
      if (a.artist && a.artist !== 'Various artists') aname.append(artistLinks(a.artist)); else aname.textContent = a.artist;
      info.append(aname, el('span', '', a.year ? String(a.year) : ''), el('span', '', a.codec),
        el('span', '', [t0.rate ? `${t0.rate / 1000} kHz` : '', t0.bits ? `${t0.bits}-bit` : ''].filter(Boolean).join(' · ')));
      const rows = el('div', 'lp-tracks');
      // The songs are added when the album comes near the screen (a big library would otherwise build
      // hundreds of thousands of elements up front); until then the album keeps its height.
      const discs = new Set(a.tracks.map((t) => t.disc || 1)).size;
      rows.style.minHeight = `${(a.tracks.length + Math.max(1, discs)) * 24}px`;
      pendingRows.set(rows, a.tracks);
      rowsIO.observe(rows);
      grid.append(cov, info, rows);
      sec.append(head, grid);
      // Right-click the album (its name, cover or details, not a song): the whole album.
      sec.addEventListener('contextmenu', (e) => { if (e.target.closest('.lp-tr')) return; e.preventDefault(); e.stopPropagation(); groupMenu(a.album || 'Album', a.tracks, e.clientX, e.clientY); });
      frag.append(sec);
    }
    if (lovedStreams.length) {
      const base0 = shown.length;
      shown = shown.concat(lovedStreams);
      const sec = el('section', 'lp-album lp-loved-streams');
      const head = el('div', 'lp-ahead');
      head.append(el('b', '', 'Loved while streaming'), el('span', 'dim', `(${lovedStreams.length})`), el('span', 'lp-sp'), el('span', 'lp-atime', 'YouTube Music · SoundCloud · Spotify'));
      const rows = el('div', 'lp-tracks lp-pl');
      lovedStreams.forEach((t, i) => rows.append(plRow(t, i)));
      sec.append(head, rows);
      frag.append(sec);
      void base0;
    }
    list.append(frag);
  }
  // A streamed song loved or not (anywhere): the Loved view and its count follow.
  if (window.Loves) window.Loves.on(() => { if (mode === 'player' && view.kind === 'loved' && (!window.Sources || window.Sources.get() === 'local')) renderList(); renderSide(); });
  if (window.StreamRatings) window.StreamRatings.on(() => { renderSide(); if (mode === 'player' && view.kind === 'rated' && (!window.Sources || window.Sources.get() === 'local')) setTimeout(renderList, 400); });
  const pendingRows = new Map(); // a song list not built yet → its songs
  const rowsIO = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) buildRows(en.target);
  }, { root: $('lp-list'), rootMargin: '1200px 0px' });
  function buildRows(rows) {
    const tr = pendingRows.get(rows);
    if (!tr) return;
    pendingRows.delete(rows);
    rowsIO.unobserve(rows);
    const f = document.createDocumentFragment();
    let disc = null;
    for (const t of tr) {
      if ((t.disc || 1) !== disc) { disc = t.disc || 1; f.append(el('div', 'lp-disc', `Disc ${disc}`)); }
      const r = trackRow(t);
      if (current && current.path === t.path) r.classList.add('now');
      f.append(r);
    }
    rows.append(f);
    rows.style.minHeight = '';
  }
  // Rows, stars and artist names carry no listeners of their own (a big library has tens of thousands
  // of them): a few listeners on the list and the page look up what was clicked.
  const owner = new WeakMap(); // a row or a set of stars → its song
  function stars(t, cls = 'lp-stars') {
    const s = el('span', cls);
    owner.set(s, t);
    const n = rateOf(t);
    for (let i = 1; i <= 5; i++) {
      const b = el('button', 'lp-star' + (n >= i ? ' on' : ''), n >= i ? '★' : '☆');
      b.type = 'button';
      b.dataset.n = String(i);
      b.setAttribute('aria-label', `${i} star${i > 1 ? 's' : ''}`);
      s.append(b);
    }
    return s;
  }
  document.addEventListener('click', (e) => {
    const star = e.target.closest('.lp-star[data-n]');
    if (star) {
      const t = owner.get(star.parentElement), i = Number(star.dataset.n);
      if (t && t.stream) {
        // A streamed song: its stars kept here (loves.js: StreamRatings).
        e.stopPropagation();
        if (!window.StreamRatings) return;
        const n = window.StreamRatings.set(t, window.StreamRatings.get(t) === i ? 0 : i);
        for (const b of star.parentElement.querySelectorAll('.lp-star')) { const on = n >= Number(b.dataset.n); b.classList.toggle('on', on); b.textContent = on ? '★' : '☆'; }
        return;
      }
      if (t) { e.stopPropagation(); rate(t, { rating: t.rating === i ? 0 : i }); }
      return;
    }
    const a = e.target.closest('.lp-artist-link[data-artist]');
    if (a) { e.stopPropagation(); openArtistPage(a.dataset.artist); }
  });
  // A row's own buttons, beside its length: ♥ (your files: their ♥ in the library; streamed songs: loves.js)
  // and ⋮ (the same menu as right-clicking it). Shown while the row's hovered, selected or focused; a
  // loved song's ♥ always.
  function rowActs(t) {
    const box = el('span', 'sm-acts');
    const love = el('button', 'sm-heart', '♥');
    love.type = 'button';
    const on = () => (t.stream ? !!(window.Loves && window.Loves.has(t)) : !!t.loved);
    const paint = () => { const v = on(); love.classList.toggle('on', v); love.setAttribute('aria-pressed', String(v)); love.title = v ? 'Loved (click to take it back)' : 'Love this song'; };
    paint();
    love.setAttribute('aria-label', 'Love this song');
    love._paint = paint;
    if (t.stream && window.Loves) love.dataset.love = window.Loves.keyOf(t); else love.dataset.lovePath = t.path;
    love.addEventListener('click', (e) => {
      e.stopPropagation();
      if (t.stream) { if (window.Loves) window.Loves.toggle(t); return; }
      rate(t, { loved: !t.loved }).then(paint);
    });
    const dots = el('button', 'sm-dots');
    dots.type = 'button'; dots.title = 'More…';
    dots.setAttribute('aria-label', 'More…'); dots.setAttribute('aria-haspopup', 'menu');
    dots.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="18.5" r="1.6"/></svg>';
    dots.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = dots.getBoundingClientRect();
      if (t.stream && window.StreamMenu) window.StreamMenu.open(t, b.left, b.bottom + 2, shown.filter((x) => x.stream));
      else songMenu(t, b.left, b.bottom + 2);
    });
    for (const b of [love, dots]) b.addEventListener('dblclick', (e) => e.stopPropagation());
    box.append(love, dots);
    return box;
  }
  const lengthCell = (t) => { const d = el('span', 'd sm-dcell'); d.append(rowActs(t), fmtTime(t.duration)); return d; };
  function trackRow(t) {
    const r = el('div', 'lp-tr' + (t.playable ? '' : ' off'));
    r.tabIndex = 0;
    r.draggable = true;
    r.dataset.path = t.path;
    r.title = (t.playable ? t.path : `${t.path}\nThis format can't play here.`) + (t.lfPlays ? `\n${playsText(t.lfPlays, t.lfLast)}` : '');
    owner.set(r, t);
    const an = el('span', 'a');
    if (t.artist) an.append(artistLinks(t.artist));
    // In a playlist (not grouped by album), the title takes you to the song in its album.
    const byAlbum = view.kind !== 'playlist' && view.kind !== 'played';
    const tt = el('span', byAlbum ? 't' : 't sl-t', t.title);
    if (window.AiTags) window.AiTags.mark(tt, t);
    { const mv = hasMv(t); if (mv) tt.append(mvBadge(mv)); }
    // The badge in front of the title (stream-badges.js): a streamed song's state; your own files are
    // marked only in lists that mix the two (playlists, Played).
    if (window.SongItems) window.SongItems.set(r, t);
    if (t.stream && t.url) r.dataset.playUrl = t.url; else if (!byAlbum) r.dataset.local = '1';
    else if (t.explicit && window.ExplicitMark) { const a = r.querySelector('.a'); if (a) window.ExplicitMark(a); }
    r.append(el('span', 'n', t.track ? String(t.track) : ''), tt, an, stars(t), lengthCell(t));
    if (!byAlbum && window.SongLinks) { window.SongLinks.bind(r, t, null); tt.title = t.album ? `Go to ${t.album}` : 'Go to its album'; }
    // Its right edge: play it next.
    if (t.playable && window.RowEdges) window.RowEdges.attach(r, { right: { label: 'Play next', title: 'Play it after this song', fn: () => queueSongs([t], true) } });
    return r;
  }
  {
    const list = $('lp-list');
    const rowOf = (e) => { const r = e.target.closest('.lp-tr'); return r && owner.get(r) ? r : null; };
    list.addEventListener('dblclick', (e) => { const r = rowOf(e); if (r && !e.target.closest('.lp-star, .lp-artist-link, .sm-acts')) playFrom(shown.indexOf(owner.get(r))); });
    list.addEventListener('keydown', (e) => { const r = rowOf(e); if (r && e.key === 'Enter' && e.target === r) playFrom(shown.indexOf(owner.get(r))); });
    list.addEventListener('click', (e) => {
      const r = rowOf(e);
      if (!r) return;
      const old = list.querySelector('.lp-tr.sel');
      if (old && old !== r) old.classList.remove('sel');
      r.classList.add('sel');
    });
    list.addEventListener('contextmenu', (e) => {
      const r = rowOf(e);
      if (!r) return;
      e.preventDefault();
      const t = owner.get(r);
      // A streamed song in a playlist: the streamed songs' menu.
      if (t.stream && window.StreamMenu) window.StreamMenu.open(t, e.clientX, e.clientY, shown.filter((x) => x.stream));
      else songMenu(t, e.clientX, e.clientY);
    });
    // Songs can be dragged onto a playlist in the sidebar.
    list.addEventListener('dragstart', (e) => {
      const r = rowOf(e);
      if (!r || (r.classList.contains('pl') && !r.classList.contains('loved'))) return;
      e.dataTransfer.setData('application/x-nabbit-paths', JSON.stringify([owner.get(r).path]));
      e.dataTransfer.effectAllowed = 'copy';
    });
  }
  async function rate(t, o) {
    const u = await window.api.libRate(t.path, o).catch(() => null);
    if (!u) return;
    if ('loved' in o) lovedWhen(t.path, !!u.loved);
    if ('loved' in o) setTimeout(() => { for (const b of document.querySelectorAll('.sm-heart[data-love-path]')) if (b.dataset.lovePath === t.path && b._paint) b._paint(); }, 0);
    if ('loved' in o && !!u.loved !== !!t.loved && window.api.lastfmLove) window.api.lastfmLove({ title: t.title, artist: t.artist, albumArtist: t.albumArtist, album: t.album }, !!u.loved).catch(() => {});
    Object.assign(t, u);
    const row = document.querySelector(`.lp-tr[data-path="${CSS.escape(t.path)}"] .lp-stars`);
    if (row) row.replaceWith(stars(t));
    if (current && current.path === t.path) paintNow();
    if (view.kind !== 'all') renderSide();
  }

  // ---------- Playback ----------
  // One <video> element plays everything (audio files too), so a music video can show in the cover box.
  // Two players take turns, so the next song can be loaded ahead and start right as this one ends
  // (gapless). `audio` is the one playing now; listeners added with onMedia run only for it.
  const mediaEls = [$('lp-video'), $('lp-video-b')];
  let audio = mediaEls[0];
  audio.classList.add('active');
  for (const m of mediaEls) m.preload = 'auto';
  // A spinner on the cover (and the play bar's picture) while a streamed song is on its way: looked up,
  // YouTube's wait, its beginning arriving, or held up mid-song waiting for more.
  function coverBusy(on, text) {
    for (const id of ['lp-cover', 'lp-bar-art']) { const el = $(id); if (el) el.classList.toggle('busy', !!on); }
    const c = $('lp-cover');
    if (c) { if (on && text) c.dataset.busy = text; else delete c.dataset.busy; }
  }
  // Held up mid-song (a seek, more of the song needed): only once it's lasted a moment, so a quick seek
  // doesn't flash it.
  let busyTimer = 0;
  for (const m of mediaEls) {
    m.addEventListener('playing', () => { if (m === audio) { clearTimeout(busyTimer); coverBusy(false); } });
    m.addEventListener('seeked', () => { if (m === audio) clearTimeout(busyTimer); });
    m.addEventListener('waiting', () => {
      if (m !== audio || !current || !current.stream || m.paused) return;
      clearTimeout(busyTimer);
      busyTimer = setTimeout(() => { if (m === audio && !m.paused && m.readyState < 3) coverBusy(true); }, 600);
    });
    m.addEventListener('pause', () => { if (m === audio && streamKind !== 'loading') coverBusy(false); });
    // Ready but not playing (it didn't start by itself): no "Starting…" over it.
    m.addEventListener('canplay', () => { if (m === audio && m.paused && streamKind !== 'loading') setTimeout(() => { if (m === audio && m.paused) coverBusy(false); }, 1500); });
  }
  const onMedia = (ev, fn) => { for (const m of mediaEls) m.addEventListener(ev, (e) => { if (e.currentTarget === audio) fn(e); }); };
  // ---------- Cover / Video ----------
  // A song with a video: the file itself, or a video beside it with the same name (or the same title
  // in the same folder). The toggle on the cover switches the picture, keeping the position.
  let videoOn = false, curSrc = '';
  try { videoOn = localStorage.getItem('nabbit.lpVideo') === '1'; } catch { /* default */ }
  const stem = (p) => String(p).split(/[\\/]/).pop().replace(/\.[^.]+$/, '').toLowerCase();
  const dirOf = (p) => String(p).replace(/[\\/][^\\/]*$/, '').toLowerCase();
  // Songs with a music video (the MV badge): your own video of it (as videoFor finds it, from an index
  // made once per library load), or YouTube's that Nabbit has found for it before (kept with the song).
  // Only one that really moves: a still picture with the song under it ("official audio", a lyric card that
  // never changes) isn't a music video. Your videos are checked in the background (main: mv-motion, kept);
  // YouTube's once it's downloaded, or from its cover loop (the canvas) when that's made first.
  let mvIdx = null, mvIdxFor = null;
  const ownMoving = new Map(); // video file → true | false (unknown: not in here)
  const mvAsk = new Set();
  let mvAskTimer = null;
  function mvOwnFile(t) {
    if (t.hasVideo) return t.path;
    if (mvIdxFor !== tracks || !mvIdx) {
      mvIdx = new Map();
      for (const x of tracks) if (x.hasVideo && x.playable) { mvIdx.set(`${dirOf(x.path)}|s|${stem(x.path)}`, x.path); if (x.title) mvIdx.set(`${dirOf(x.path)}|t|${String(x.title).toLowerCase()}`, x.path); }
      mvIdxFor = tracks;
    }
    const d = dirOf(t.path);
    return mvIdx.get(`${d}|s|${stem(t.path)}`) || (t.title && mvIdx.get(`${d}|t|${String(t.title).toLowerCase()}`)) || null;
  }
  function hasMv(t) {
    if (!t || t.stream) return null;
    const f = mvOwnFile(t);
    if (f) {
      const m = ownMoving.get(f);
      if (m === true) return 'own';
      if (m === undefined && window.api.mvMotion) { mvAsk.add(f); if (!mvAskTimer) mvAskTimer = setTimeout(mvAskNow, 400); }
    }
    return t.yt && t.yt.moving === true ? 'yt' : null;
  }
  async function mvAskNow() {
    mvAskTimer = null;
    const files = [...mvAsk];
    mvAsk.clear();
    for (const f of files) ownMoving.set(f, null); // (asked: the answer comes as an event if it isn't known yet)
    const known = await window.api.mvMotion(files).catch(() => ({}));
    for (const [f, m] of Object.entries(known || {})) ownMoving.set(f, m);
    if (Object.keys(known || {}).length) remarkMv();
  }
  if (window.api.onMvMotion) {
    window.api.onMvMotion((v) => {
      if (!v) return;
      if (v.file) ownMoving.set(v.file, !!v.moving);
      if (v.path) for (const x of tracks || []) if (x.path === v.path) x.yt = { ...(x.yt || {}), moving: !!v.moving };
      remarkMv();
    });
  }
  // The badges on the rows showing now, brought up to date (answers come in a few at a time).
  let remarkTimer = null;
  function remarkMv() {
    clearTimeout(remarkTimer);
    remarkTimer = setTimeout(() => {
      for (const r of document.querySelectorAll('.lp-tr')) {
        const t = owner.get(r);
        if (!t) continue;
        const k = hasMv(t), b = r.querySelector('.mvb');
        if (!k) { if (b) b.remove(); continue; }
        if (b) { b.title = mvBadge(k).title; continue; }
        const tt = r.querySelector('.t');
        if (tt) tt.append(mvBadge(k));
      }
    }, 150);
  }
  function mvBadge(kind) {
    const b = document.createElement('span');
    b.className = 'mvb';
    b.textContent = 'MV';
    b.title = kind === 'own' ? 'Music video: your own video file' : 'Music video: found on YouTube';
    b.setAttribute('aria-label', 'Has a music video');
    return b;
  }
  // (a music video just found: the song's row gets its badge once it's known to move)
  const markMv = () => remarkMv();
  function videoFor(t) {
    if (!t || t.stream) return null;
    if (t.hasVideo) return t;
    const d = dirOf(t.path), s = stem(t.path), title = String(t.title || '').toLowerCase();
    return tracks.find((x) => x !== t && x.hasVideo && x.playable && dirOf(x.path) === d && (stem(x.path) === s || (title && String(x.title || '').toLowerCase() === title))) || null;
  }
  // No local video: YouTube's music video (looked up when Video is on), played with its own audio.
  // Streamed songs (YouTube Music, SoundCloud) get one too, always muted and kept in step with the song.
  let yt = null; // { forPath, file, synced, title, channel } for the current song (forPath: vKey)
  const vKey = (t) => (t ? (t.stream ? `u:${t.url}` : t.path) : null);
  let ytAudio = 'youtube';
  try { ytAudio = localStorage.getItem('nabbit.lpYtAudio') === 'local' ? 'local' : 'youtube'; } catch { /* default */ }
  // Local / YouTube audio, switched live (same point in the song).
  function setYtAudio(mode) {
    ytAudio = mode;
    try { localStorage.setItem('nabbit.lpYtAudio', mode); } catch { /* none */ }
    if (!(yt && current && yt.forPath === vKey(current)) || current.stream) return;
    yt.synced = mode === 'local';
    if (yt.synced) {
      alignYt(current);
      swapSource(current.path);
      if (!ytv.getAttribute('src')) { ytv.src = fileUrl(yt.file); ytv.addEventListener('loadedmetadata', () => syncYt(true), { once: true }); }
      setTimeout(() => syncYt(true), 300);
    } else {
      ytv.pause();
      swapSource(yt.file);
    }
    paintVideo();
  }
  for (const b of document.querySelectorAll('[data-ytaud]')) b.addEventListener('click', () => setYtAudio(b.dataset.ytaud));
  let ytBusy = null;
  let ytMissing = null; // vKey of a song no music video was found for: Video then opens the picker
  const ytv = $('lp-ytv');
  ytv.muted = true;
  const sourceFor = (t) => (videoOn && videoFor(t) ? videoFor(t).path : videoOn && yt && yt.forPath === vKey(t) && !yt.synced ? yt.file : t.path);
  var mvToVideo = null; // (var: paintVideo can run before this line) the song whose music video goes to the Video section when it's ready (Video just turned on)
  function paintVideo() {
    if (mvToVideo && !ytBusy && current && mvToVideo === vKey(current) && window.VideoPlayer) {
      const l = window.Player && window.Player.musicVideoLink ? window.Player.musicVideoLink() : null;
      if (l) { mvToVideo = null; setTimeout(() => window.VideoPlayer.follow(l, {}), 0); }
    } else if (mvToVideo && current && mvToVideo !== vKey(current)) mvToVideo = null;
    // A music video showing (or ready) here: the Video section has it too, in the background, so it's
    // already playing when you go there (only one of the two plays at a time: each pauses when you're
    // not looking at it).
    if (videoOn && !ytBusy && current && !current.stream && window.VideoPlayer && window.VideoPlayer.adopt && window.Player && window.Player.musicVideoLink) {
      const l = window.Player.musicVideoLink();
      if (l) setTimeout(() => window.VideoPlayer.adopt(l), 0);
    }
    const local = videoFor(current);
    $('lp-vtoggle').classList.toggle('hidden', !current);
    const ytShow = !!(videoOn && !local && yt && current && yt.forPath === vKey(current));
    const show = !!(videoOn && (local || ytShow));
    $('lp-cover').classList.toggle('video', show && !(ytShow && yt.synced));
    $('lp-cover').classList.toggle('ytsync', show && ytShow && yt.synced);
    $('lp-vtoggle').textContent = ytBusy && videoOn ? ytBusy : show ? (loopOn && loop && loop.file && current && loop.forPath === loopKey(current) ? 'Switch to loop' : 'Switch to cover') : 'Switch to video';
    $('lp-vtoggle').setAttribute('aria-pressed', String(videoOn));
    $('lp-vtoggle').title = ytBusy && videoOn ? 'Click to stop and go back to the cover' : show ? 'Show the album cover' : local ? 'Show the music video instead of the cover' : 'Find the music video on YouTube';
    // None found for this song: Video becomes "Find video…", a YouTube search to pick it from.
    if (videoOn && !show && !ytBusy && current && ytMissing === vKey(current)) {
      $('lp-vtoggle').textContent = 'Find video…';
      $('lp-vtoggle').title = 'No music video was found: pick one from a YouTube search';
    }
    paintLoop();
    paintSyncTag(ytShow);
    const info = $('lp-ytinfo');
    info.classList.toggle('hidden', !ytShow);
    if (ytShow) {
      $('lp-yt-t').textContent = `YouTube · ${yt.title}`;
      $('lp-yt-t').title = `${yt.title}\n${yt.channel || ''}`;
      document.querySelector('.lp-yt-aud').classList.toggle('hidden', !!current.stream); // a streamed song's own sound always plays
      for (const b of document.querySelectorAll('[data-ytaud]')) { const on = (b.dataset.ytaud === 'local') === yt.synced; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
    }
  }
  // Lining the music video up with the song (alignYt): a tag on the video while it's worked out, then
  // "Synced" (or "Not lined up") for a moment.
  let syncTagTimer = 0;
  function paintSyncTag(ytShow) {
    let tag = $('lp-ysync');
    if (!tag) { tag = el('div', 'lp-ysync hidden'); tag.id = 'lp-ysync'; tag.setAttribute('role', 'status'); $('lp-cover').append(tag); }
    clearTimeout(syncTagTimer);
    const y = ytShow && yt && yt.synced ? yt : null;
    let state = '', text = '', rest = false;
    if (y && (y.map === undefined || y.map === null)) { state = 'busy'; text = current && current.stream && y.map === undefined ? 'Syncing video (waiting for the song)…' : 'Syncing video to the song…'; }
    else if (y && y.map) {
      if (!y.mapAt) y.mapAt = Date.now();
      const left = (y.map.ok ? 2500 : 4500) - (Date.now() - y.mapAt);
      state = y.map.ok ? 'ok' : 'off';
      text = y.map.ok ? `Synced to the song${y.map.segs && y.map.segs.length > 1 ? ` · ${y.map.segs.length} parts` : ''}` : 'Not lined up · plays time for time';
      // After a moment it rests: shown again while the pointer is on the video.
      if (left > 0) syncTagTimer = setTimeout(() => paintSyncTag(true), left + 20); else rest = true;
    }
    tag.className = `lp-ysync${state ? ` ${state}` : ' hidden'}${rest ? ' rest' : ''}`;
    tag.textContent = '';
    const line = el('span', 'lp-ysync-l', text);
    if (state === 'busy') line.prepend(el('i', 'lp-ysync-spin'));
    else if (state) line.prepend(el('i', 'lp-ysync-mark', state === 'ok' ? '✓' : '≠'));
    tag.append(line);
    // Hovered: how it was matched, and another video to try.
    if (y && y.map) {
      const m = y.map, segs = m.segs || [];
      const off = segs.length ? segs[0].v0 - segs[0].a0 : 0;
      const bits = [`${Math.round((Number(m.coverage) || 0) * 100)} % matched`];
      if (m.ok) {
        bits.push(segs.length > 1 ? `in ${segs.length} parts (the video has bits the song hasn't, or the other way round)` : 'in one piece');
        if (Math.abs(off) >= 0.05) bits.push(`the video runs ${Math.abs(off).toFixed(1)} s ${off > 0 ? 'ahead (an intro)' : 'behind'}`);
      } else bits.push('so it plays time for time (a live version, a remix, another edit?)');
      const more = el('span', 'lp-ysync-more');
      more.append(el('span', 'lp-ysync-d', bits.join(' · ')), el('span', 'lp-ysync-src', y.title ? `YouTube · ${y.title}` : ''));
      const again = el('button', 'lp-ysync-b', 'Try another video');
      again.type = 'button';
      again.onclick = (e) => { e.stopPropagation(); $('lp-yt-next').click(); };
      const pickB = el('button', 'lp-ysync-b', 'Pick…');
      pickB.type = 'button';
      pickB.onclick = (e) => { e.stopPropagation(); const p = $('lp-yt-pick'); if (p) p.click(); };
      const acts = el('span', 'lp-ysync-acts');
      acts.append(again, pickB);
      more.append(acts);
      tag.append(more);
      tag.classList.add('has-more');
    }
  }
  // ---------- Loop ----------
  // A few seconds of the song's music video, silent and looping on the cover (like a "canvas"): cut from
  // a video beside the song, else from YouTube's (just that part is fetched). Always on when there's a
  // music video (else the cover); the next song's loop is made while this one plays, so it's there
  // straight away.
  // Settings → Streaming → Cover loops: off, no loops are looked up or made (the cover shows; music
  // videos still work).
  let loopOn = true;
  try { loopOn = localStorage.getItem('nabbit.lpLoops') !== '0'; } catch { /* on */ }
  let loop = null; // { forPath, file | null } for the current song (forPath: loopKey)
  const loopKey = (t) => (t.stream ? `u:${t.url}` : t.path);
  // The artist to search by: a Music Downloader song's first credited artist.
  // find: only look the video up (remembered), so jumping to that song later needs just the clip.
  // saved: only one that's made already (else { later: true }).
  const loopAsk = (t, find = false, saved = false) => (t.stream
    ? window.api.streamLoop({ title: t.title, artist: (t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || t.artist || '', duration: t.duration, url: t.url, find, saved })
    : window.api.libYtLoop(t.path, { ...loopArgs(t), find, saved }));
  const loopV = $('lp-loop');
  loopV.muted = true;
  let loopBusy = false;
  const loopArgs = (t) => { const v = videoFor(t); return { local: v ? v.path : null }; };
  async function loadLoop(t) {
    if (!loopOn || !t || (loop && loop.forPath === loopKey(t))) return;
    if (t.stream && !t.detailsIn) return; // once it's downloaded (openStream)
    // Data saver: a loop only from a video beside your file (nothing fetched from YouTube).
    if ((window.NabbitLite && window.NabbitLite.dataSaver) && (t.stream || !videoFor(t))) { loop = { forPath: loopKey(t), file: null }; paintVideo(); return; }
    loopBusy = true;
    paintLoop();
    let r = cooling(t) ? await loopAsk(t, false, true).catch(() => null) : { later: true };
    if (current !== t) return;
    if (r && r.later) {
      if (cooling(t)) { loopBusy = false; paintLoop(); if (!(await settled(t))) return; if (loop && loop.forPath === loopKey(t)) return; loopBusy = true; paintLoop(); }
      r = await loopAsk(t).catch((e) => { console.error('Cover loop:', e && e.message); return null; });
    }
    if (current !== t) return;
    loopBusy = false;
    loop = { forPath: loopKey(t), file: r ? r.file : null, still: !!(r && r.still) };
    paintVideo();
    // The next song's loop is made now, so it's ready when it starts; the videos of the two after it are
    // looked up (a few KB), so jumping ahead needs only the clip. (Was the next two and ten more: a lot
    // of video for songs you may skip.)
    // Not straight away, and one at a time with a breather between: the song that just started (and
    // its own loop showing up) comes first, so the work ahead never makes it stutter.
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      await nap(6000);
      for (let k = 1; k <= 3; k++) {
        if (current !== t || !loopOn) return;
        const nx = queue[qi + k];
        // A streamed song waits for its details (its own artist), found when it's fetched ahead.
        if (nx && nx.playable && nx.title && (!nx.stream || nx.detailsIn)) { await loopAsk(nx, k > 1).catch(() => {}); await nap(k > 1 ? 1500 : 800); }
      }
    })();
  }
  function paintLoop() {
    const cov = $('lp-cover');
    const has = !!(loopOn && loop && current && loop.forPath === loopKey(current) && loop.file && !cov.classList.contains('video') && !cov.classList.contains('ytsync'));
    cov.classList.toggle('loop', has);
    cov.classList.toggle('loop-still', !!(has && loop.still)); // the loop is just a still (the cover): no small cover beside the title
    $('lp-now').classList.toggle('looping', has);
    if (has) fitLoop();
    if (has) {
      const u = fileUrl(loop.file);
      if (loopV.dataset.f !== u) {
        loopV.dataset.f = u;
        loopV.classList.remove('ready');
        loopV.src = u;
        loopV.addEventListener('canplay', () => loopV.classList.add('ready'), { once: true });
      }
    } else if (loopV.dataset.f) {
      loopV.pause();
      loopV.removeAttribute('src');
      loopV.load();
      delete loopV.dataset.f;
      loopV.classList.remove('ready');
    }
    runLoop();
  }
  // The loop fills the panel from its top down to the bottom of the cover's spot, zoomed to fit, so
  // nothing in the panel moves.
  // Measured as if the panel weren't scrolled (Lyrics and Related scroll it), and moved up with the cover
  // as it scrolls, so the loop stays behind the cover and never behind the song's details.
  function fitLoop() {
    const now = $('lp-now').getBoundingClientRect(), cov = $('lp-cover').getBoundingClientRect(), body = document.querySelector('.lp-now-body');
    if (now.height) $('lp-now').style.setProperty('--loop-h', `${Math.max(0, Math.round(cov.bottom - now.top + (body ? body.scrollTop : 0)))}px`);
    scrollLoop();
  }
  function scrollLoop() {
    const body = document.querySelector('.lp-now-body'), y = body ? body.scrollTop : 0;
    $('lp-now').style.setProperty('--loop-y', `${-y}px`);
    $('lp-now').classList.toggle('np-scrolled', y > 4);
  }
  { const body = document.querySelector('.lp-now-body'); if (body) { body.addEventListener('scroll', scrollLoop, { passive: true }); new ResizeObserver(() => { if ($('lp-now').classList.contains('looping')) fitLoop(); }).observe($('lp-cover')); } }
  new ResizeObserver(() => { if ($('lp-now').classList.contains('looping')) fitLoop(); }).observe($('lp-now'));
  {
    const box = $('st-loops');
    if (box) {
      box.checked = loopOn;
      box.addEventListener('change', () => {
        loopOn = box.checked;
        try { localStorage.setItem('nabbit.lpLoops', loopOn ? '1' : '0'); } catch { /* not kept */ }
        if (loopOn) { loop = null; if (current) loadLoop(current); } else paintLoop();
        paintVideo();
      });
    }
  }
  // It moves while the song plays and you can see it.
  function runLoop() {
    const go = mode === 'player' && !audio.paused && $('lp-cover').classList.contains('loop');
    if (go && loopV.paused) loopV.play().catch(() => {});
    else if (!go && !loopV.paused) loopV.pause();
  }
  onMedia('play', runLoop);
  onMedia('pause', runLoop);
  // A file on this PC into the player: file:// normally; while the effects are running, through the
  // local stream server (Web Audio gets only silence from file:// audio). True once it's set.
  async function setLocalSrc(p, seq = loadSeq) {
    if (window.PlayerFx && window.PlayerFx.routed()) {
      const url = await window.api.mediaUrl(p).catch(() => null);
      if (seq !== loadSeq) return false;
      if (url) { audio.crossOrigin = 'anonymous'; audio.src = url; return true; }
    }
    audio.removeAttribute('crossorigin');
    audio.src = fileUrl(p);
    return true;
  }
  // The effects just started: the song carries on from the same point, through the stream server.
  window.PlayerMedia = {
    async reroute() {
      if (!current || current.stream || !curSrc) return;
      const at = audio.currentTime, playing = !audio.paused;
      if (!(await setLocalSrc(curSrc))) return;
      applySpeed();
      audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = Math.min(at, (audio.duration || at) - 0.5); } catch { /* ignore */ } }, { once: true });
      if (playing) audio.play().catch(() => {});
    },
  };
  // Swap what the player plays (same song, other file), carrying on from the same point.
  async function swapSource(want) {
    if (!current || current.stream || !want || curSrc === want) return;
    const at = audio.currentTime, playing = !audio.paused;
    curSrc = want;
    if (!(await setLocalSrc(want))) return;
    applySpeed();
    audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = Math.min(at, (audio.duration || at) - 0.5); } catch { /* ignore */ } }, { once: true });
    if (playing) audio.play().catch(() => {});
  }
  function syncYt(force = false) {
    // The muted music video only runs while you can see it (not in the Toolbox).
    if (!(mode === 'player' && videoOn && yt && yt.synced && current && yt.forPath === vKey(current))) { if (!ytv.paused) ytv.pause(); return; }
    const heard = Math.max(0, audio.currentTime - fxDelay()); // in step with what's heard, not the player's clock
    // Lined up with your file (yt.map, av-align.js): the video's part for this moment of the song; a part
    // of the song the video hasn't, the video waits (still) where it was. Not lined up yet: time for time.
    const m = yt.map && yt.map.ok && window.AvAlign ? window.AvAlign.videoTime(yt.map, heard) : heard;
    const hold = typeof m === 'object';
    const want = Math.max(0, hold ? m.hold : m);
    if (force || Math.abs(ytv.currentTime - want) > (hold ? 0.5 : 0.12)) { try { ytv.currentTime = want; } catch { /* not ready */ } }
    ytv.playbackRate = audio.playbackRate;
    if ((audio.paused || hold) && !ytv.paused) ytv.pause();
    if (!audio.paused && !hold && ytv.paused) ytv.play().catch(() => {});
  }
  // Your file and the video compared (once a song, kept): then the video follows the song part by part.
  // A video that doesn't match (a live version, a remix, another song): said once, with Next video.
  function alignYt(t) {
    if (!yt || !yt.synced || yt.map !== undefined || !window.api.libYtAlign) return;
    // A streamed song: its file once it's downloaded (main.js waits for it).
    const key = t.stream ? stream && current === t && stream.key : null;
    if (t.stream && (!key || !window.api.streamYtAlign)) return; // (asked again when the song opens)
    const y = yt;
    y.map = null; // asked
    paintVideo();
    const mine = t.stream ? 'the song' : 'your file';
    (t.stream ? window.api.streamYtAlign(key, y.file) : window.api.libYtAlign(t.path, y.file)).then((map) => {
      if (yt !== y) return;
      y.map = map;
      drawWave(true);
      if (!map.ok) toast(`This music video doesn't line up with ${mine} (${Math.round(map.coverage * 100)} % matched): it plays time for time. Next video tries another.`);
      else if (map.segs.length > 1 || Math.abs(map.segs[0].v0 - map.segs[0].a0) > 0.15) toast(`Music video lined up with ${mine}${map.segs.length > 1 ? ` (${map.segs.length} parts)` : ''}`);
      syncYt(true);
      paintVideo();
    }, () => { if (yt === y) { y.map = { ok: false, segs: [], coverage: 0 }; paintVideo(); } });
  }
  // Every half second too (timeupdate comes about 4 a second): a jump between parts lands on time.
  setInterval(() => { if (yt && yt.map && yt.map.ok && !audio.paused) syncYt(false); }, 250);
  for (const ev of ['play', 'pause', 'seeked', 'ratechange']) onMedia(ev, () => syncYt(ev === 'seeked'));
  onMedia('timeupdate', () => syncYt(false));
  async function loadYt(t, next = false) {
    if (!t || videoFor(t)) return;
    ytBusy = 'Finding…';
    paintVideo();
    try {
      const r = t.stream
        ? await window.api.streamYtVideo({ key: vKey(t), title: t.title, artist: (t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || t.artist || '', duration: t.duration, url: t.url, next })
        : await window.api.libYtVideo(t.path, { next });
      if (current !== t || !videoOn) return; // (another song, or Video turned off while it came)
      // Audio: your file (the video muted and kept in step) or the video's own sound; your choice, remembered.
      // A streamed song: always its own sound, the video following it.
      yt = { forPath: vKey(t), file: r.file, synced: t.stream || ytAudio === 'local', title: r.title, channel: r.channel };
      ytMissing = null;
      ytBusy = null;
      if (yt.synced) {
        swapSource(t.path);
        ytv.src = fileUrl(r.file);
        ytv.addEventListener('loadedmetadata', () => syncYt(true), { once: true });
        alignYt(t);
      } else {
        ytv.removeAttribute('src'); ytv.load();
        if (videoOn) swapSource(r.file);
      }
    } catch (e) {
      if (current !== t) return;
      if (!videoOn) { paintVideo(); return; } // stopped: Video turned off
      ytBusy = null;
      yt = null;
      const why = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      $('lp-vtoggle').textContent = 'No video';
      $('lp-vtoggle').title = why;
      if (why !== 'Stopped') ytMissing = vKey(t);
      // The reason, where it can be read (the details are in video-log.txt: Ctrl+click the Video button).
      if (why !== 'Stopped') toast(`No music video: ${why.slice(0, 160)}`);
      setTimeout(() => { if (current === t) paintVideo(); }, 2500);
      return;
    }
    paintVideo();
  }
  window.api.onLibYtProgress(({ path, percent }) => {
    if (!current || vKey(current) !== path || !ytBusy) return;
    ytBusy = `Video ${Math.floor(percent)}%`;
    $('lp-vtoggle').textContent = ytBusy;
  });
  $('lp-yt-pick').addEventListener('click', () => { if (current) pickVideo(current); });
  // Pick the music video yourself: a YouTube search (the song's artist and title to start), its results
  // with picture, channel and length; the one you pick is kept for the song and plays.
  let pickBox = null;
  function pickVideo(t) {
    if (pickBox) pickBox.remove();
    const back = el('div', 'wn-back');
    const box = el('div', 'wn lp-vpick');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const close = () => { back.remove(); if (pickBox === back) pickBox = null; document.removeEventListener('keydown', esc, true); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener('keydown', esc, true);
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    const head = el('div', 'wn-head');
    const hd = el('div');
    hd.append(el('div', 'wn-kick', 'Music video'), el('h2', '', 'Pick the video'));
    const x = el('button', 'wn-x');
    x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.title = 'Close';
    x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    x.onclick = close;
    head.append(hd, x);
    const form = el('form', 'lp-vpick-q');
    const q = el('input');
    q.type = 'search'; q.setAttribute('aria-label', 'Search YouTube'); q.spellcheck = false;
    const artist = (t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || String(t.artist || '').split(/\s*(?:,|&| feat\.? | ft\.? )\s*/i)[0] || '';
    q.value = `${artist} ${t.title || ''} official video`.trim();
    const go = el('button', 'ghost', 'Search');
    go.type = 'submit';
    form.append(q, go);
    const note = el('p', 'lp-vpick-note', '');
    const list = el('ul', 'lp-vpick-list');
    const body = el('div', 'lp-vpick-body');
    body.append(form, note, list);
    box.append(head, body);
    back.append(box);
    document.body.append(back);
    pickBox = back;
    q.addEventListener('keydown', (e) => e.stopPropagation());
    const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
    let seq = 0;
    const search = async () => {
      const my = ++seq;
      note.textContent = 'Searching YouTube…';
      list.textContent = '';
      let rows = [];
      try { rows = await window.api.ytSearch(q.value, 20); } catch (e) { if (my === seq) note.textContent = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); return; }
      if (my !== seq || !back.isConnected) return;
      rows = (Array.isArray(rows) ? rows : []).filter((r) => r && r.id && !r.live && !r.short);
      note.textContent = rows.length ? `Pick the one to play with “${t.title}”${t.duration ? ` (the song is ${clock(t.duration)})` : ''}.` : 'Nothing found: try other words.';
      for (const r of rows) {
        const li = el('li');
        const b = el('button', 'lp-vpick-row');
        b.type = 'button';
        const img = el('img');
        img.src = r.thumbnail; img.alt = ''; img.loading = 'lazy';
        const pic = el('span', 'lp-vpick-pic');
        pic.append(img, el('em', '', clock(r.duration)));
        const txt = el('span', 'lp-vpick-txt');
        txt.append(el('b', '', r.title), el('i', '', r.channel));
        b.append(pic, txt);
        b.onclick = async () => {
          for (const y of list.querySelectorAll('button')) y.disabled = true;
          note.textContent = `Getting “${r.title}”…`;
          const key = vKey(t);
          ytBusy = 'Video…'; paintVideo();
          try {
            const got = await window.api.ytVideoPick(t.stream ? { meta: { key, title: t.title, artist } } : { path: t.path }, { id: r.id, title: r.title, channel: r.channel });
            close();
            if (current !== t) { ytBusy = null; return; }
            ytBusy = null; ytMissing = null;
            videoOn = true;
            try { localStorage.setItem('nabbit.lpVideo', '1'); } catch { /* none */ }
            yt = { forPath: key, file: got.file, synced: t.stream || ytAudio === 'local', title: got.title, channel: got.channel };
            if (yt.synced) {
              swapSource(t.path);
              ytv.src = fileUrl(got.file);
              ytv.addEventListener('loadedmetadata', () => syncYt(true), { once: true });
              alignYt(t);
            } else {
              ytv.removeAttribute('src'); ytv.load();
              swapSource(got.file);
            }
            paintVideo();
          } catch (e) {
            ytBusy = null; paintVideo();
            note.textContent = `Couldn't get that one: ${String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 160)}`;
            for (const y of list.querySelectorAll('button')) y.disabled = false;
          }
        };
        li.append(b);
        list.append(li);
      }
    };
    form.onsubmit = (e) => { e.preventDefault(); search(); };
    setTimeout(() => q.focus(), 30);
    search();
  }
  $('lp-yt-next').addEventListener('click', () => { if (current) { const t = current; yt = null; swapSource(t.path); ytv.removeAttribute('src'); ytv.load(); paintVideo(); loadYt(t, true); } });
  // Ctrl+click: why music videos haven't come (the log of failures).
  $('lp-vtoggle').addEventListener('click', (e) => { if (e.ctrlKey && window.api.videoLog) { e.stopImmediatePropagation(); window.api.videoLog(); } }, true);
  $('lp-vtoggle').addEventListener('click', async () => {
    // Clicked while the video is being found or fetched: stop, back to the cover (its loop).
    if (ytBusy) {
      videoOn = false;
      try { localStorage.setItem('nabbit.lpVideo', '0'); } catch { /* none */ }
      ytBusy = null;
      if (window.api.libYtStop) window.api.libYtStop().catch(() => {});
      if (current) swapSource(sourceFor(current));
      paintVideo();
      return;
    }
    if (videoOn && current && ytMissing === vKey(current) && !videoFor(current)) { pickVideo(current); return; }
    videoOn = !videoOn;
    try { localStorage.setItem('nabbit.lpVideo', videoOn ? '1' : '0'); } catch { /* none */ }
    // Turned on: the music video plays in the Video section (once it's here, if it has to be found).
    mvToVideo = videoOn && current ? vKey(current) : null;
    if (current) {
      if (videoOn && !videoFor(current) && !(yt && yt.forPath === vKey(current))) { paintVideo(); loadYt(current); return; }
      swapSource(sourceFor(current));
      syncYt(true);
    }
    paintVideo();
  });
  // Double-click the music video (or Watch in player): the Video section, full screen, its picture
  // following the song (the sound stays here): video-player.js. (Its own full screen had the browser's
  // controls.)
  const watchMv = (full) => { const l = window.Player && window.Player.musicVideoLink ? window.Player.musicVideoLink() : null; if (l && window.VideoPlayer) window.VideoPlayer.follow(l, { full }); };
  ytv.addEventListener('dblclick', () => watchMv(true));
  $('lp-yt-watch').addEventListener('click', (e) => { e.stopPropagation(); watchMv(false); });
  // Double-click the cover (or the small one beside the title): the picture at full size, over the
  // window (click or Esc closes it).
  $('lp-cover').addEventListener('dblclick', (e) => {
    if (e.target.closest('video, button, .lp-ytinfo, .lp-swapinfo, .lp-swaplist') || $('lp-cover').classList.contains('video') || $('lp-cover').classList.contains('ytsync')) return;
    showFullCover();
  });
  // One click on the cover: its other pictures' ◂ ▸ and label, when it has some (again: hidden).
  $('lp-cover').addEventListener('click', (e) => {
    const cov = $('lp-cover');
    if (!cov.querySelector('.lp-pics') || e.target.closest('video, button, .lp-ytinfo, .lp-swapinfo, .lp-swaplist')) return;
    cov.classList.toggle('pics-on');
  });
  $('lp-np-thumb').addEventListener('dblclick', () => showFullCover());
  $('lp-np-thumb').title = 'Double-click for the cover at full size';
  // Full size. With several pictures (see loadPics) it's a gallery: ◂ ▸ or the arrow keys, a strip of
  // them all below, and each one's type, description and size.
  async function showFullCover() {
    if (!current || document.querySelector('.lp-lightbox')) return;
    const t = current, list = !t.stream && pics.path === t.path && pics.list.length > 1 ? pics.list : null;
    const box = el('div', 'lp-lightbox');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', list ? 'The song\'s pictures' : 'Cover at full size');
    const img = el('img');
    img.alt = t.album || t.title;
    const cap = el('div', 'lp-lb-cap');
    const base = [t.album, t.albumArtist || t.artist].filter(Boolean).join(' · ');
    let at = list ? pics.i : 0, seq = 0;
    const strip = list ? el('div', 'lp-lb-strip') : null;
    async function show(i) {
      if (list) at = ((i % list.length) + list.length) % list.length;
      const my = ++seq, x = list ? list[at] : null;
      const url = x ? await picUrl(t.path, x.ref, 'full') : t.stream ? t.art || t.thumbnail : await window.api.libCover(t.path, 'full').catch(() => null);
      if (my !== seq) return;
      if (!url) { if (!list) close(); return; }
      img.src = url;
      cap.replaceChildren();
      if (x) {
        cap.append(el('b', 'lp-lb-type', `${at + 1} / ${list.length} · ${x.type}`));
        if (x.desc) cap.append(el('span', 'lp-lb-desc', x.desc));
      }
      const meta = el('span', '', base);
      cap.append(meta);
      img.onload = () => { if (my === seq) meta.textContent = [base, `${img.naturalWidth} × ${img.naturalHeight}`].filter(Boolean).join(' · '); };
      if (strip) for (const [k, b] of [...strip.children].entries()) { b.classList.toggle('on', k === at); if (k === at) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
    const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); };
    const onKey = (k) => {
      if (k.key === 'Escape') { k.stopPropagation(); close(); }
      else if (list && (k.key === 'ArrowLeft' || k.key === 'ArrowRight')) { k.preventDefault(); k.stopPropagation(); show(at + (k.key === 'ArrowLeft' ? -1 : 1)); }
    };
    box.addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);
    box.append(img, cap);
    if (list) {
      img.addEventListener('click', (e) => { e.stopPropagation(); show(at + 1); });
      img.style.cursor = 'pointer';
      const arrow = (cls, label, d, step) => {
        const x = el('button', `lp-lb-nav ${cls}`);
        x.type = 'button'; x.title = label; x.setAttribute('aria-label', label);
        x.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
        x.addEventListener('click', (e) => { e.stopPropagation(); show(at + step); });
        return x;
      };
      box.append(arrow('prev', 'Previous picture', 'M15 5l-7 7 7 7', -1), arrow('next', 'Next picture', 'M9 5l7 7-7 7', 1));
      for (const [k, x] of list.entries()) {
        const b = el('button', 'lp-lb-th');
        b.type = 'button';
        b.title = `${x.type}${x.desc ? ` · ${x.desc}` : ''}`;
        b.addEventListener('click', (e) => { e.stopPropagation(); show(k); });
        picUrl(t.path, x.ref, 120).then((u) => { if (u) b.style.backgroundImage = `url("${u}")`; });
        strip.append(b);
      }
      box.append(strip);
    }
    document.body.append(box);
    show(at);
  }
  // Double-click the video: full screen.
  for (const m of mediaEls) m.addEventListener('dblclick', () => watchMv(true));
  let queue = [], base = [], qi = -1, current = null, shuffle = false, lrc = null;
  let fromPl = null, plQueue = null; // { id, base }: the queue came from this playlist (its own effects: plFx)
  let guest = null, guestRaf = 0; // another tool playing through the play bar (see attachGuest)
  const fileUrl = (p) => 'file:///' + p.replace(/\\/g, '/').replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/').replace(/^([A-Za-z])%3A/, '$1:');
  // The queue: the list you played from (base), in order or shuffled with the chosen song first.
  function order(list, i) {
    if (!shuffle) return [list.slice(), i];
    const first = list[i];
    const rest = list.filter((_, k) => k !== i);
    for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; }
    return [[first, ...rest], 0];
  }
  function playFrom(i) {
    if (i < 0 || held()) return;
    base = shown.slice();
    // From a playlist: its own effects (if it has them) while its songs play.
    plQueue = view.kind === 'playlist' ? { id: view.id, base } : null;
    [queue, i] = order(base, i);
    start(i);
  }
  // ---------- The vinyl's album (vinyl.js) ----------
  // The album the playing song is on, in order: from the queue as it was started (an album's page, your
  // library by album), else (your files) the album from your library by disc and track number; else just
  // the song. Worked out again only when the song or the queue changes.
  const normA = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const albumKeyOf = (x) => {
    if (!x || !x.album) return '';
    if (x.stream) return x.albumUrl ? `u:${x.albumUrl}` : `s:${normA(x.album)}|${normA(String(x.artist || '').split(/\s*(?:,|&| x | feat\.?)\s*/i)[0])}`;
    return `l:${normA(x.album)}|${normA(x.albumArtist || x.artist)}`;
  };
  let vinylMemo = null;
  function vinylList() {
    if (vinylMemo && vinylMemo.cur === current && vinylMemo.base === base && vinylMemo.n === tracks.length) return vinylMemo.v;
    let v = { list: [current], i: 0, key: '' };
    const k = albumKeyOf(current);
    if (k) {
      const inQ = base.filter((x) => albumKeyOf(x) === k);
      if (inQ.length >= 2 && inQ.includes(current)) v = { list: inQ, i: inQ.indexOf(current), key: k };
      else if (!current.stream) {
        const al = tracks.filter((x) => x.playable && albumKeyOf(x) === k)
          .sort((a, b) => (a.disc || 1) - (b.disc || 1) || (a.track || 0) - (b.track || 0) || a.path.localeCompare(b.path));
        const at = al.findIndex((x) => x.path === current.path);
        if (al.length >= 2 && at >= 0) { al[at] = current; v = { list: al, i: at, key: k }; }
      }
    }
    vinylMemo = { cur: current, base, n: tracks.length, v };
    return v;
  }
  // ---------- A playlist's own effects ----------
  // While songs from a playlist that has them play (started from it: the queue is still its), its effects
  // are on; changes made meanwhile are saved to it; yours come back after (player-fx.js).
  function plFx() {
    if (!window.PlayerFx || !window.PlayerFx.usePreset) return;
    const pl = plQueue && plQueue.base === base ? playlists.find((p) => p.id === plQueue.id) : null;
    if (pl && pl.fx) {
      const id = pl.id;
      window.PlayerFx.usePreset(pl.fx, (snap) => { savePlaylists(playlists.map((p) => (p.id === id ? PC.setFx(p, snap) : p))); }, pl.name);
    } else if (window.PlayerFx.usingPreset) window.PlayerFx.usePreset(null);
  }
  let loadSeq = 0;
  // ---------- "Not this?" on the cover ----------
  // A song played as another copy (the same song from YouTube Music, a fan upload, the album version):
  // what it is, and a list of other copies to choose from. The one chosen plays at once, and from then on.
  const swapEl = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  function paintSwap() {
    const r = current && current.stream && stream && stream.replaced;
    $('lp-swapinfo').classList.toggle('hidden', !r);
    if (!r) { closeSwapList(); return; }
    $('lp-swap-t').textContent = r.fan ? `Fan upload${r.fan.from === 'SoundCloud' ? ' (SoundCloud)' : ''} · “${r.fan.title}”${r.fan.channel ? ` · ${r.fan.channel}` : ''}`
      : r.why === 'video' ? `Album version${r.title ? ` · ${r.title}` : ''}` : `Via YouTube Music${r.title ? ` · ${r.title}${r.artist ? ` · ${r.artist}` : ''}` : ''}`;
    $('lp-swap-t').title = $('lp-swap-t').textContent;
  }
  function closeSwapList() { const l = $('lp-swaplist'); l.classList.add('hidden'); l.textContent = ''; $('lp-cover').classList.remove('swapping'); }
  let swapSeq = 0;
  async function openSwapList() {
    const t = current;
    if (!t || !t.stream) return;
    const box = $('lp-swaplist'), my = ++swapSeq;
    box.textContent = '';
    const close = swapEl('button', 'lp-swap-x', '✕');
    close.type = 'button'; close.title = 'Close'; close.onclick = closeSwapList;
    const list = swapEl('ol', 'lp-swap-rows');
    box.append(swapEl('div', 'lp-swap-head', 'Pick the right one'), close, list);
    list.append(swapEl('li', 'lp-swap-note', 'Searching YouTube Music, YouTube and SoundCloud…'));
    box.classList.remove('hidden');
    $('lp-cover').classList.add('swapping');
    let rows = [];
    try { rows = await window.api.swapOptions({ url: t.url, title: t.title, artist: (t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || t.artist || '', duration: t.duration }); } catch { rows = []; }
    if (my !== swapSeq || current !== t) return;
    list.textContent = '';
    if (!rows.length) { list.append(swapEl('li', 'lp-swap-note', 'Nothing else found.')); return; }
    for (const r of rows) {
      const li = swapEl('li', 'lp-swap-row' + (r.current ? ' on' : ''));
      li.tabIndex = 0;
      const pic = swapEl('span', 'lp-swap-pic');
      if (r.thumbnail) { const img = document.createElement('img'); img.src = r.thumbnail; img.alt = ''; img.loading = 'lazy'; img.onerror = () => img.remove(); pic.append(img); }
      const txt = swapEl('span', 'lp-swap-txt');
      txt.append(swapEl('span', 'lp-swap-title', r.title || ''), swapEl('span', 'lp-swap-sub', [r.from, r.artist, r.duration ? fmtTime(r.duration) : ''].filter(Boolean).join(' · ')));
      li.append(pic, txt);
      if (r.current) li.append(swapEl('span', 'lp-swap-tag', 'Playing'));
      const pick = async () => {
        if (r.current) { closeSwapList(); return; }
        li.classList.add('busy');
        let ok = false;
        try { ok = await window.api.swapChoose({ url: t.url, title: t.title, artist: t.artist, row: r }); } catch { ok = false; }
        if (!ok || current !== t) return;
        closeSwapList();
        t.unplayable = null;
        toast(`Playing “${r.title}” for this song from now on`);
        start(qi);
      };
      li.onclick = pick;
      li.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); pick(); } };
      list.append(li);
    }
  }
  $('lp-swap-not').addEventListener('click', (e) => { e.stopPropagation(); if ($('lp-swaplist').classList.contains('hidden')) openSwapList(); else closeSwapList(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('lp-swaplist').classList.contains('hidden')) closeSwapList(); });

  async function start(i) {
    cancelMix();
    while (i < queue.length && !queue[i].playable) i++;
    if (i >= queue.length) { stop(); return; }
    // The next song already loaded on the other player: switch to it (quicker, and no gap).
    if (pre && pre.i === i && pre.t === queue[i]) { handover(); return; }
    dropPre();
    qi = i;
    current = queue[i];
    plFx();
    if (stream) stream.replaced = false;
    paintSwap();
    const t = current, seq = ++loadSeq;
    songStarted(t);
    coverBusy(!!t.stream);
    if (t.stream) {
      audio.pause();
      paintVideo();
      await openStream(t, seq); // the lyrics and the loop are looked up once it's here (openStream)
      return;
    }
    curSrc = sourceFor(t);
    if (window.PlayerFx && window.PlayerFx.level) { window.PlayerFx.level(audio, 1); window.PlayerFx.pitch(audio, null); }
    if (!(await setLocalSrc(curSrc, seq))) return;
    applySpeed();
    paintVideo();
    if (videoOn && !videoFor(t) && !yt && !(window.NabbitLite && window.NabbitLite.dataSaver)) settled(t).then((ok) => { if (ok && videoOn && !yt && !ytBusy) loadYt(t); }); // Data saver: the video waits for a click on Video
    loadLoop(t);
    try { await audio.play(); } catch { /* blocked or unplayable: the error handler skips */ }
    paintBar();
    preloadSoon();
  }
  // ---------- Skipping through songs ----------
  // Two skips in a row: from then on a song's lookups (lyrics, cover loop, music video, key and tempo,
  // waveform, Last.fm, the songs after it) wait until 3 seconds of it have played. What's on this PC
  // already still shows at once. (Paused or stuck before that: 10 seconds, so they never wait for good)
  const cooldown = PC.skipCooldown();
  let cool = null; // { t, p: a promise → whether the song's still on, end }
  const cooling = (t) => !!cool && cool.t === t;
  // → true once t's lookups may start; false when another song came first.
  const settled = (t) => (cooling(t) ? cool.p : Promise.resolve(current === t));
  function coolBegin(t) {
    if (cool) cool.end(false);
    if (!cooldown.begin()) return;
    let ok;
    const c = { t, p: new Promise((r) => { ok = r; }) };
    const timer = setTimeout(() => c.end(true), 10000);
    c.end = (v) => { clearTimeout(timer); if (cool === c) cool = null; ok(v && current === t); };
    cool = c;
    // (what's asked for by painting, rather than when the song starts)
    c.p.then((on) => { if (on) { djPaint(); paintPlays(t); if (lf.t === t && lf.started && !lf.told && window.api.lastfmNow) { lf.told = true; window.api.lastfmNow(lfInfo(t)).catch(() => {}); } } });
  }
  function coolHeard() { if (cooldown.heard(lf.played) && cool) cool.end(true); }
  // What every new song needs on screen (whichever way it started).
  function songStarted(t) {
    coolBegin(t);
    setTimeout(saveSession, 0);
    setTimeout(() => { dropHidden(); radioMaybe(); }, 0);
    if (!t.stream) setTimeout(() => { if (current === t) prefetchNext(); }, 0);
    lfStart(t);
    stream = null;
    if (!yt || yt.forPath !== vKey(t)) { yt = null; ytBusy = null; ytv.removeAttribute('src'); ytv.load(); }
    if (!loop || loop.forPath !== loopKey(t)) { loop = null; loopBusy = false; }
    wave = null;
    drawWave(true);
    if (!t.stream) loadWave(t);
    showBar();
    paintNow();
    // A song from the Music Downloader: looked up once it's downloaded (its own artist and details
    // then known), unless that's done already (fetched ahead).
    if (!t.stream || t.detailsIn) loadLyrics(t);
    else { const box = $('lp-lyrics'); box.textContent = ''; lrc = null; box.append(el('p', 'lp-nolyr', 'Lyrics once the song is here…')); }
    mediaMeta(t);
    dcPush();
    if (t.stream && videoOn && !(yt && yt.forPath === vKey(t)) && !(window.NabbitLite && window.NabbitLite.dataSaver)) settled(t).then((ok) => { if (ok && videoOn && !(yt && yt.forPath === vKey(t)) && !ytBusy) loadYt(t); }); // its music video, with Video on (not with Data saver)
  }

  // ---------- Discord (main.js shows it, if Settings → Discord is on) ----------
  // The song, where it is and whether it plays; sent when any of that changes (main.js works out the bar).
  let dcTimer = null;
  function dcPush() {
    clearTimeout(dcTimer);
    dcTimer = setTimeout(() => {
      if (!window.api.discordSong) return;
      const t = current;
      if (!t || guest) { window.api.discordSong(null); return; }
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number(t.duration) || 0;
      window.api.discordSong({ title: t.title || '', artist: t.artist || '', album: t.album || '', year: Number(t.year) || 0, duration: d, position: audio.currentTime || 0, playing: !audio.paused,
        rate: audio.playbackRate || 1, speed: (elRate.get(audio) || [1])[0] || 1, stream: !!t.stream, url: t.url || '', path: t.stream ? '' : t.path || '', art: [t.art, t.thumbnail].find((u) => /^https:/i.test(u || '')) || '' });
    }, 400);
  }
  for (const ev of ['playing', 'pause', 'seeked', 'ratechange', 'durationchange']) onMedia(ev, dcPush);

  // ---------- Last.fm ----------
  // "Now playing" when a song starts playing; a scrobble once you've heard half of it or 4 minutes
  // (counting only time actually played, not skipped over). main.js / lastfm.js do the sending.
  let lf = { t: null, started: 0, played: 0, last: null, done: false, told: false };
  const lfInfo = (t) => ({ title: t.title, artist: t.artist, albumArtist: t.albumArtist, album: t.album, duration: audio.duration || t.duration });
  // ---------- Your plays (for Nabbit Home) ----------
  // A song counts once it has played as long as a scrobble needs (half of it, or 4 minutes). Kept on this
  // PC: { key: { n, last, hits: [day…] (the last 60), item } }; key = p:<path> or u:<url>. item is what's
  // needed to play a streamed song again (your own files are looked up in the library).
  const PLAYS = 'nabbit.plays';
  let plays = {};
  try { plays = JSON.parse(localStorage.getItem(PLAYS) || '{}') || {}; } catch { plays = {}; }
  let playsTimer = null;
  function logPlay(t) {
    if (!t || (!t.path && !t.url)) return;
    const key = t.stream ? `u:${t.url}` : `p:${t.path}`;
    const o = plays[key] || { n: 0, hits: [] };
    const day = Math.floor(Date.now() / 86400000);
    o.n++; o.last = Date.now();
    o.hits = [...(o.hits || []), day].slice(-60);
    if (t.stream) o.item = { url: t.url, title: t.title, artist: t.artist || '', album: t.album || '', thumbnail: t.thumbnail || t.art || null, duration: t.duration || 0 };
    plays[key] = o;
    const keys = Object.keys(plays);
    if (keys.length > 800) keys.sort((x, y) => plays[x].last - plays[y].last).slice(0, keys.length - 800).forEach((k) => delete plays[k]);
    clearTimeout(playsTimer);
    playsTimer = setTimeout(() => { try { localStorage.setItem(PLAYS, JSON.stringify(plays)); } catch { /* not kept */ } }, 500);
    document.dispatchEvent(new CustomEvent('nabbit-played'));
  }
  // Songs moved (Settings → Downloads → Tidy up, or a download filed into Artist\\Album): their play counts follow.
  if (window.api.onPathsMoved) window.api.onPathsMoved((pairs) => {
    let n = 0;
    for (const [a, b] of pairs || []) { if (plays[`p:${a}`]) { plays[`p:${b}`] = plays[`p:${a}`]; delete plays[`p:${a}`]; n++; } }
    if (n) { try { localStorage.setItem(PLAYS, JSON.stringify(plays)); } catch { /* not kept */ } }
  });
  function lfStart(t) { histFlush(); lf = { t, started: 0, played: 0, last: null, done: false, told: false }; }
  // ---------- Your listening history (Hopped {year}, hopped.js) ----------
  // Each song you listened to for 30 seconds or more (how long you listened, not how long it is), kept
  // by main.js on this PC.
  const srcOf = (t) => (!t.stream ? 'local' : /^nabbit-server:/.test(t.url || '') ? 'server' : /soundcloud\.com/i.test(t.url || '') ? 'soundcloud' : 'youtube'); // Spotify songs play from YouTube Music
  function histFlush() {
    const x = lf;
    if (!x || !x.t || x.histed || !(x.played >= 30) || !window.api.histAdd) return;
    x.histed = true;
    const t = x.t;
    const thumb = [t.thumbnail, t.art].find((u) => typeof u === 'string' && /^(https:|nbcover:)/.test(u)) || '';
    window.api.histAdd([{ t: (x.started ? x.started * 1000 : Date.now() - x.played * 1000), s: Math.round(x.played), title: t.title || '', artist: t.artist || t.albumArtist || '',
      album: t.album || '', genre: t.genre || '', key: t.stream ? `u:${t.url}` : `p:${t.path}`, src: srcOf(t), thumb }]).catch(() => {});
  }
  addEventListener('beforeunload', histFlush);
  // Your plays from before the history was kept (Nabbit Home's counts): added once (the library loaded),
  // as best they can be.
  function histSeed() {
    try {
      if (localStorage.getItem('nabbit.histSeeded') || !window.api.histAdd) return;
      localStorage.setItem('nabbit.histSeeded', '1');
      const lib = new Map(tracks.map((x) => [x.path, x]));
      const out = [];
      for (const [k, o] of Object.entries(plays)) {
        const local = k.startsWith('p:') ? lib.get(k.slice(2)) : null;
        const it = local || o.item;
        if (!it) continue;
        const secs = Math.min(600, Number(it.duration) || 200);
        for (const d of o.hits || []) out.push({ t: d * 86400000 + 12 * 3600000, s: secs, title: it.title || '', artist: it.artist || '', album: it.album || '', genre: it.genre || '',
          key: k, src: local ? 'local' : /soundcloud\.com/i.test(it.url || '') ? 'soundcloud' : 'youtube', thumb: /^https:/.test(it.thumbnail || '') ? it.thumbnail : '', seeded: true });
      }
      if (out.length) window.api.histAdd(out).catch(() => {});
    } catch { /* next time */ }
  }
  onMedia('playing', () => {
    if (!current || lf.t !== current) return;
    if (!lf.started) lf.started = Math.floor(Date.now() / 1000);
    if (!lf.told && window.api.lastfmNow && !cooling(current)) { lf.told = true; window.api.lastfmNow(lfInfo(current)).catch(() => {}); }
  });
  onMedia('timeupdate', () => {
    if (!current || lf.t !== current) return;
    const now = audio.currentTime;
    if (lf.last != null && !audio.paused) { const d = now - lf.last; if (d > 0 && d < 2) lf.played += d; }
    lf.last = now;
    coolHeard();
    if (!lf.done && lf.started && PC.scrobbleDue(lf.played, audio.duration || current.duration)) {
      lf.done = true;
      logPlay(current);
      if (window.api.lastfmScrobble) window.api.lastfmScrobble(lfInfo(current), lf.started).catch(() => {});
    }
  });
  onMedia('seeked', () => { lf.last = audio.currentTime; });
  onMedia('playing', () => { if (holdOn) audio.pause(); }); // (held: see Player.hold)

  // ---------- DJ mode ----------
  // Songs blend into each other over a long crossfade, the beats held together, everything done with
  // Speed (a resample: tempo and pitch together, like a turntable), shown on the Speed slider:
  //   · Each song plays at a Speed of its own, a whole number of semitones (−7 … +5) from 100 %: a mix
  //     that wanders through pitches. Which: one whose key fits what's playing (with Match the key),
  //     smaller shifts more often, picked at random among the good ones (within 2.5 of the best).
  //   · Before the crossfade the playing song's Speed glides (its last 16 bars, 30 s at most, ±8 % at
  //     most) to where its beats meet the next song's at that song's Speed; the next one comes in on its
  //     beat, held there through the crossfade with tiny nudges.
  //   · Pressed Next (no time for the glide): the next one comes in at the playing song's tempo instead,
  //     then glides to its own Speed.
  // It can also skip long intros and outros, and when shuffling play next what goes best. Tempo, first
  // beat, key and where the sound starts and stops come from main.js (the Audio Tools' analyzer).
  // Speed stays yours to move too: the next mix starts from wherever it is. No pitch shifter, no
  // effects, Audio Tools' pitch and tempo left alone (a song with those isn't shifted).
  const DJ_KEY = 'nabbit.lpDj';
  const dj = { on: false, fade: 12, match: true, key: true, pick: true, cut: true };
  try {
    const was = JSON.parse(localStorage.getItem(DJ_KEY) || '{}');
    for (const k of Object.keys(dj)) if (was[k] !== undefined) dj[k] = k === 'fade' ? Math.max(2, Math.min(32, Number(was[k]) || 12)) : !!was[k];
  } catch { /* defaults */ }
  const djSave = () => { try { localStorage.setItem(DJ_KEY, JSON.stringify(dj)); } catch { /* none */ } };
  const semisOf = (f) => 12 * Math.log2(f);
  const SHIFTS = [-7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]; // semitones from the song's own pitch
  const GLIDE_MAX = 0.08; // how far the playing song's Speed glides to meet the next one's beats
  const pitchLag = (el) => (window.PlayerFx && window.PlayerFx.pitchLatency ? window.PlayerFx.pitchLatency(el) : 0);
  const djInfo = new Map(); // path → analysis, a Promise while it's worked out, or false
  const djNotReady = new Map(); // id → when a streamed song was last found still arriving
  // Songs from the Music Downloader are analysed once they're whole on this PC (downloaded first, or
  // cached), by their stream key: the playing one's, or the next one's from fetching it ahead.
  const streamKeys = new Map(); // url → { key, src } from fetching ahead
  const djId = (t) => (t.stream ? `s:${t.url}` : t.path);
  const streamKeyOf = (t) => (t === current && stream ? stream.key : (streamKeys.get(t.url) || {}).key);
  function djGet(t) {
    if (!t || (!t.stream && !t.path) || !window.api.djAnalyze) return null;
    const id = djId(t);
    const v = djInfo.get(id);
    if (v === undefined) {
      if (cool && t !== cool.t) return null; // (skipping through songs: asked again once one's settled on)
      const key = t.stream ? streamKeyOf(t) : null;
      if (t.stream && (!key || !window.api.djAnalyzeStream)) return null; // not fetched yet
      // Still arriving: asked again at most every 3 s (the waveform asks on every paint).
      if (t.stream && Date.now() - (djNotReady.get(id) || 0) < 3000) return null;
      const ask = (o) => (t.stream ? window.api.djAnalyzeStream(key, o) : window.api.djAnalyze(t.path, o));
      // The song playing goes first; skipped to, only what's been worked out before until it's settled on.
      djInfo.set(id, (cooling(t) ? ask({ saved: true }).then(async (r) => (!(r && r.later) ? r : (await settled(t)) ? ask({ first: true }) : { skipped: true })) : ask({ first: t === current }))
        .then((r) => {
          if (r && r.skipped) { djInfo.delete(id); return null; }
          if (r && r.notReady) { djInfo.delete(id); djNotReady.set(id, Date.now()); return null; }
          djNotReady.delete(id);
          djInfo.set(id, r || false); if (t === current && !mix && KEYED.includes(pitchEng)) applySpeed(); if (t === current || t === queue[qi + 1]) djPaint(); if (t === current) drawWave(true); return r; })
        // A streamed song still arriving: asked again once it's cached.
        .catch((e) => { if (t.stream && /not-ready/.test(String(e && e.message))) djInfo.delete(id); else djInfo.set(id, false); if (t === current) djPaint(); }));
      return null;
    }
    return v && !(v instanceof Promise) ? v : null;
  }
  // The analysis if it's done, without starting one.
  const djPending = (t) => !!(t && (djInfo.get(djId(t)) instanceof Promise || (t.stream && streamFetching.has(t.url))));
  // Fetching a streamed song ahead (the Music Downloader's cache / temporary folder): → { key, src } or null.
  const streamFetching = new Map();
  function streamAhead(t) {
    if (streamKeys.has(t.url)) return Promise.resolve(streamKeys.get(t.url));
    if (!streamFetching.has(t.url)) {
      streamFetching.set(t.url, window.api.streamPrefetch(t.url, null)
        .then((r) => { if (r && r.key) { streamKeys.set(t.url, r); if (streamDetails(t, r.meta, r.art) && t === current) paintNow(); if (r.meta) t.detailsIn = true; djPaint(); } return r && r.key ? r : null; })
        .catch(() => null).finally(() => streamFetching.delete(t.url)));
    }
    return streamFetching.get(t.url);
  }
  // How b follows a, at a's Speed now (aSpeed): { speed (b's Speed), k (b's semitones; null: it keeps
  // the Speed there is), glide (a's Speed by the crossfade, so the beats meet), matched, kd (Camelot steps
  // between the keys as heard then), rel (b's song time per a's), mult (b's beats halved / doubled) }.
  function fitAt(a, b, aSpeed, speed, k) {
    let tm = null;
    if (dj.match && a && b && a.bpm > 0 && b.bpm > 0) {
      for (const m of [0.5, 1, 2]) {
        const g = (b.bpm * m * speed) / a.bpm; // a's Speed with its beats on b's
        if (!tm || Math.abs(Math.log(g / aSpeed)) < Math.abs(Math.log(tm.glide / aSpeed))) tm = { glide: g, mult: m, rel: a.bpm / (b.bpm * m) };
      }
      if (Math.abs(tm.glide / aSpeed - 1) > GLIDE_MAX) tm = null;
    }
    const aHeard = tm ? tm.glide : aSpeed; // a's pitch as the two meet
    const stA = Math.round(semisOf(aHeard));
    const camA = a && a.camelot ? PC.shiftCamelot(a.camelot, stA) : null;
    const camB = b && b.camelot ? PC.shiftCamelot(b.camelot, k || 0) : null;
    return { speed, k, glide: tm ? tm.glide : aSpeed, matched: !!tm, kd: camA && camB ? PC.camelotDist(camA, camB) : null, rel: tm ? tm.rel : speed / aSpeed, mult: tm ? tm.mult : 1 };
  }
  // How good a fit is (lower is better): the beats held, a small glide (2 % ≈ 1), keys that fit, and a
  // small shift (±1–3 cost a little each; ±4 and more a lot more).
  function fitScore(f) {
    if (!f) return 999;
    const k = Math.abs(f.k || 0);
    return (f.matched ? Math.abs(Math.log(f.glide / speedRate())) * 50 : 30) + (!dj.key || f.kd == null ? 0 : f.kd === 0 ? 0 : f.kd === 1 ? 1.5 : 8) + (k <= 3 ? k * 0.6 : 4 + k * 1.5);
  }
  // The fit for b: every shift scored, then one of the good ones at random (within 2.5 of the best: the
  // mix explores), kept for that pair so it doesn't change its mind. With Audio Tools' pitch on b, or
  // no tempo / key to go by: b at its own Speed (100 %).
  const fitMemo = new Map(); // `${a id}>${b id}` → k
  function djFit(a, b, t) {
    const aSpeed = speedRate();
    if (!a || !b || !t || ptFor(t)) return fitAt(a, b, aSpeed, 1, 0);
    const opts = SHIFTS.map((k) => fitAt(a, b, aSpeed, 2 ** (k / 12), k)).filter((f) => !dj.key || f.kd == null || f.kd <= 1);
    if (!opts.length) return fitAt(a, b, aSpeed, 1, 0);
    const memoKey = `${djId(current)}>${djId(t)}`;
    const was = fitMemo.get(memoKey);
    const held = was != null && opts.find((f) => f.k === was);
    if (held) return held;
    opts.sort((x, y) => fitScore(x) - fitScore(y));
    const good = opts.filter((f) => fitScore(f) <= fitScore(opts[0]) + 2.5);
    const pick = good[Math.floor(Math.random() * good.length)];
    fitMemo.set(memoKey, pick.k);
    if (fitMemo.size > 200) fitMemo.delete(fitMemo.keys().next().value);
    return pick;
  }
  // When shuffling: move the best of the next few songs up to play next. 'wait' while they're still
  // being analysed (and there's time).
  const PICK_N = 20;
  function djPickNext() {
    if (!dj.pick || !shuffle || !current || qi + 2 >= queue.length) return null;
    const a = djGet(current);
    const act = a && dj.cut ? (a.action !== undefined ? a.action : (a.action = PC.actionSpan(a))) : null;
    const endAt = (act && act.end) || (a && a.end) || audio.duration || current.duration || 0;
    const time = endAt - audio.currentTime > dj.fade + 15;
    if (!a) return djPending(current) && time ? 'wait' : null;
    const cands = queue.slice(qi + 1, qi + 1 + PICK_N);
    const infos = cands.map((t) => djGet(t));
    if (time && infos.some((x, k) => !x && djPending(cands[k]))) return 'wait';
    // The best song (at its best shift): the lowest score of any of its shifts.
    let best = -1, bs = Infinity;
    infos.forEach((x, k) => {
      if (!x) return;
      const sc = Math.min(...SHIFTS.map((n) => fitAt(a, x, speedRate(), 2 ** (n / 12), n)).filter((f) => !dj.key || f.kd == null || f.kd <= 1).map(fitScore), 999);
      if (sc < bs - 1e-9) { bs = sc; best = k; }
    });
    if (best > 0) { const [t] = queue.splice(qi + 1 + best, 1); queue.splice(qi + 1, 0, t); paintUpNext(); }
    return null;
  }
  // The mix playing now: { old (the player fading out), el, a, b, plan, t0, hist, noSync, timer, rate (b's
  // rate through the mix), target (b's own Speed after) }.
  let mix = null, glide = 0;
  const planWith = (a, b, fit) => ({ ...PC.mixPlan(a, b, { fade: dj.fade, match: dj.match, cut: dj.cut, fit }), fit });
  const planFor = () => {
    const a = djGet(current) || { duration: audio.duration }, b = djGet(pre.t) || {};
    if (!a.duration) a.duration = audio.duration;
    return planWith(a, b, djFit(djGet(current), djGet(pre.t), pre.t));
  };
  // ---------- Crossfade (without DJ mode): Settings → Music → Playback ----------
  // Songs fade into each other over len seconds; songs of one album don't (they're gapless as they were
  // made), unless you say so. The next song can come in from its start, or so that the part where it
  // gets loud (its analysis) or its first sung line (its lyrics) arrives as the crossfade ends.
  const CF_KEY = 'nabbit.crossfade';
  const cf = { len: 0, entry: 'start', album: true };
  try { const x = JSON.parse(localStorage.getItem(CF_KEY) || '{}'); if ([0, 2, 3, 5, 8, 10, 12].includes(x.len)) cf.len = x.len; if (['start', 'loud', 'lyrics'].includes(x.entry)) cf.entry = x.entry; if (x.album === false) cf.album = false; } catch { /* off */ }
  const cfSave = () => { try { localStorage.setItem(CF_KEY, JSON.stringify(cf)); } catch { /* this time */ } };
  const cfOn = () => !dj.on && cf.len > 0;
  const sameAlbum = (a, b) => !!(a && b && a.album && b.album && String(a.album).toLowerCase() === String(b.album).toLowerCase() && String(a.albumArtist || a.artist || '').toLowerCase() === String(b.albumArtist || b.artist || '').toLowerCase());
  // The next song's first sung line (its synced lyrics), looked up while it's preloaded.
  const cfLyr = new Map(); // song id → seconds | null | Promise
  function cfFirstLine(t) {
    const id = djId(t);
    if (cfLyr.has(id)) { const v = cfLyr.get(id); return v instanceof Promise ? null : v; }
    const p = (t.stream ? window.api.streamLyrics({ title: t.title, artist: t.artist, album: t.album, duration: t.duration }) : window.api.libLyrics(t.path, { online: lyricsOnline() }))
      .then((r) => {
        const L = r && r.text ? (Core.parseLrc(r.text) || []) : [];
        const first = L.find((l) => l && Number.isFinite(l.t) && /[\p{L}\p{N}]/u.test(String(l.text || '')));
        cfLyr.set(id, first ? first.t : null);
      }).catch(() => cfLyr.set(id, null));
    cfLyr.set(id, p);
    if (cfLyr.size > 100) cfLyr.delete(cfLyr.keys().next().value);
    return null;
  }
  function cfPrepare(t) {
    if (!cfOn() || !t) return;
    if (cf.entry === 'loud') { djGet(current); djGet(t); }
    else if (cf.entry === 'lyrics') cfFirstLine(t);
  }
  function cfPlan() {
    const dur = audio.duration, t = pre.t;
    const a = cf.entry === 'loud' ? djGet(current) : null;
    const aEnd = a && a.end > 0 ? Math.min(dur, a.end) : dur;
    const len = Math.max(0, Math.min(cf.len, aEnd / 3, (Number(t.duration) || Infinity) / 3));
    let inAt = 0;
    const tDur = Number(t.duration) || 0;
    if (cf.entry === 'loud') {
      const b = djGet(t);
      const act = b ? (b.action !== undefined ? b.action : (b.action = PC.actionSpan(b))) : null;
      if (act && act.start != null) inAt = Math.max(b.start || 0, act.start - len);
      else if (b && b.start > 0) inAt = b.start;
    } else if (cf.entry === 'lyrics') {
      const f = cfFirstLine(t);
      if (f != null && (!tDur || f < tDur * 0.5)) inAt = Math.max(0, f - len);
    }
    return { outAt: Math.max(0, aEnd - len), inAt, len, rate: 1, mult: 1, matched: false, fit: null, shift: 0 };
  }
  // Called while a song plays with the next one loaded: true when the crossfade takes care of the change.
  function checkFade() {
    if (mix || repeat === 'one' || stopAfterHere() || !window.PlayerFx || !window.PlayerFx.fade || !window.PlayerFx.routed() || !Number.isFinite(audio.duration)) return false;
    if (cf.album && sameAlbum(current, pre.t)) return false; // an album plays on as made
    const plan = cfPlan();
    if (plan.len < 1) return false;
    if (pre.el.readyState >= 1 && pre.at !== plan.inAt) { pre.at = plan.inAt; try { pre.el.currentTime = plan.inAt; } catch { pre.at = null; } }
    if (audio.currentTime < plan.outAt) return true;
    if (pre.el.readyState < 3 || pre.at !== plan.inAt) return audio.duration - audio.currentTime > 0.2;
    startMix(plan);
    return true;
  }
  // Settings → Music → Playback → Crossfade.
  {
    const lenSel = $('st-cf-len'), entrySel = $('st-cf-entry'), albumBox = $('st-cf-album');
    const paintCf = () => {
      if (lenSel) lenSel.value = String(cf.len);
      if (entrySel) { entrySel.value = cf.entry; entrySel.disabled = !cf.len; }
      if (albumBox) { albumBox.checked = cf.album; albumBox.disabled = !cf.len; }
      const n = $('st-cf-note');
      if (n) n.textContent = dj.on ? 'DJ mode is on: it does its own crossfades (and this waits until it\'s off).' : '';
    };
    if (lenSel) lenSel.addEventListener('change', () => { cf.len = Number(lenSel.value) || 0; cfSave(); paintCf(); if (cfOn() && pre) cfPrepare(pre.t); else if (!cf.len) cancelMix(); });
    if (entrySel) entrySel.addEventListener('change', () => { cf.entry = entrySel.value; cfSave(); paintCf(); if (pre) cfPrepare(pre.t); });
    if (albumBox) albumBox.addEventListener('change', () => { cf.album = albumBox.checked; cfSave(); });
    const tab = document.querySelector('.tab[data-tool="settings"]');
    if (tab) tab.addEventListener('click', paintCf);
    paintCf();
  }
  // Called while a song plays with the next one loaded: true when DJ mode takes care of the change.
  function checkMix() {
    if (mix || repeat === 'one' || stopAfterHere() || !window.PlayerFx || !window.PlayerFx.fade || !window.PlayerFx.routed() || !Number.isFinite(audio.duration)) return false;
    const plan = planFor();
    if (plan.len < 1.5) return false; // too short to mix: the usual gapless change
    // Where the next song starts: set on its player ahead of time (so it's loaded from there).
    if (pre.el.readyState >= 1 && pre.at !== plan.inAt) { pre.at = plan.inAt; try { pre.el.currentTime = plan.inAt; } catch { pre.at = null; } }
    if (audio.currentTime < plan.outAt) { glideToNext(plan); return true; }
    if (pre.el.readyState < 3 || pre.at !== plan.inAt) return audio.duration - audio.currentTime > 0.2; // not ready yet; at the very end, just change
    startMix(plan);
    return true;
  }
  // ---------- Speed on the slider: set, and glided ----------
  // DJ mode moves the Speed slider itself (its value is what plays): set at once, or glided over secs.
  let speedGlide = 0;
  function showSpeed(rate) {
    const r = Math.max(0.5, Math.min(4, rate));
    $('lp-speed-on').checked = away(r) || $('lp-speed-on').checked;
    $('lp-speed').value = String(Math.round((r - 1) * 1000) / 10);
    paintSpeed();
  }
  function glideSpeedTo(rate, secs) {
    cancelAnimationFrame(speedGlide);
    const from = speedRate(), t0 = performance.now();
    const step = (now) => {
      const x = Math.min(1, (now - t0) / (secs * 1000)), e = x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
      showSpeed(from + (rate - from) * e);
      if (!mix) applySpeed();
      if (x < 1) speedGlide = requestAnimationFrame(step); else { speedGlide = 0; saveSpeed(); }
    };
    speedGlide = requestAnimationFrame(step);
  }
  // Before the crossfade: the playing song's Speed glides to where its beats meet the next song's
  // (fit.glide), along its last 16 bars (30 s at most), on the slider.
  function glideToNext(plan) {
    const f = plan.fit;
    if (!f || !plan.matched || audio.paused || ptFor(current)) return;
    const a = djGet(current);
    const len = a && a.bpm > 0 ? Math.min(30, (16 * 4 * 60) / a.bpm) : 20;
    const from = plan.outAt - len, t = audio.currentTime;
    if (t < from) { pre.glideFrom = null; return; }
    if (pre.glideFrom == null) { cancelAnimationFrame(speedGlide); pre.glideFrom = { s: speedRate(), t }; }
    const x = Math.min(1, (t - pre.glideFrom.t) / Math.max(0.5, plan.outAt - pre.glideFrom.t));
    const want = pre.glideFrom.s + (f.glide - pre.glideFrom.s) * x;
    if (Math.abs(want - speedRate()) > 0.0004) { showSpeed(want); applySpeed(); }
  }
  // A player's rate: Speed (a resample; nothing else). A pitch shifter left on (Audio Tools) goes.
  const away = (x) => Math.abs(x - 1) > 1e-4;
  const elRate = new Map(); // player → [speed, stretch] last set
  // Stretch (Shift + < / >): faster or slower with the pitch kept, on top of Speed (whose pitch it keeps:
  // the pitch shifter puts Speed's back when it's there; without it, Speed's own way wins).
  function setRate(el, speed) {
    const st = stretchRate();
    elRate.set(el, [speed, st]);
    const pitchOn = !!(window.PlayerFx && window.PlayerFx.pitchOn && window.PlayerFx.pitchOn(el)), can = shifterOK();
    // Pitch (the slider's third setting) is the shifter's alone: the rate isn't touched.
    let shift = can ? pitchK() : 1;
    if (!away(st)) { el.preservesPitch = false; el.playbackRate = speed; } else if (away(speed) && can) {
      // Both: the player keeps the pitch while it plays at speed × stretch, the shifter adds Speed's.
      el.preservesPitch = true;
      el.playbackRate = speed * st;
      shift *= speed;
    } else { el.preservesPitch = !away(speed); el.playbackRate = speed * st; }
    // (once on it stays on while the slider is Pitch, at 0 too: no switching as you drag across it)
    // Chord and Resynth sing the song's key: heard at 0 too, and moved by Speed and Pitch like the song.
    const fo = formantSet(), eng = pitchView || semisSet() || fo ? pitchEng : 'pv', keyed = can && KEYED.includes(eng) && $('lp-speed-on').checked ? songKey(current) : null;
    const want = away(shift) || !!keyed || !!(can && fo) || (pitchOn && pitchView && $('lp-speed-on').checked);
    if (want) {
      if (window.PlayerFx.useAlgo) window.PlayerFx.useAlgo(el, eng, {
        ...(fo ? { formantRatio: 2 ** (fo / 12) } : {}),
        ...(!keyed ? {} : eng === 'chord' ? { targets: keyed.notes.map((n) => hz(n) * speed * pitchK()) } : { robotHz: (hz(keyed.notes[0] - (keyed.notes[0] >= 60 ? 12 : 0)) * speed * pitchK()) / shift }),
      }); // (its own engine: not Audio Tools' settings)
      window.PlayerFx.pitch(el, shift, pitchOn ? {} : { dip: !el.paused && !mix });
    } else if (pitchOn) window.PlayerFx.pitch(el, null, { dip: !el.paused && !mix });
  }
  // Shift + > / <: the slider as Stretch, 5 % at a time.
  function setStretch(v) {
    cancelAnimationFrame(speedGlide);
    if (sliderMode !== 'stretch') sliderMode = 'stretch';
    pitchView = false;
    const x = Math.max(0.5, Math.min(4, Math.round(v * 100) / 100));
    $('lp-speed-on').checked = true;
    $('lp-speed').value = String(Math.round((x - 1) * 1000) / 10);
    applySpeed();
    saveSpeed();
    toast(Math.abs(x - 1) < 0.001 ? 'Stretch: 100 %' : `Stretch ${Math.round(x * 100)} %: ${x > 1 ? 'faster' : 'slower'}, same pitch`);
  }
  // The slider's three settings: a right-click goes round them. Speed and Stretch
  // are the same rate heard differently, kept where it is; Pitch is on its own, on top of either.
  const sliderAs = () => (pitchView ? 'pitch' : sliderMode);
  function switchSlider(to = { speed: 'stretch', stretch: 'pitch', pitch: 'speed' }[sliderAs()]) {
    cancelAnimationFrame(speedGlide);
    if (to === 'pitch' && !shifterOK()) { toast('The pitch can\'t be changed right now'); return; }
    pitchView = to === 'pitch';
    if (!pitchView) sliderMode = to;
    applySpeed();
    saveSpeed();
    toast({ speed: 'The slider is Speed: faster is higher, like a record (right-click for Stretch)', stretch: 'The slider is Stretch: faster or slower, same pitch (right-click for Pitch)', pitch: 'The slider is Pitch: higher or lower, same speed (right-click for Speed)' }[to]);
  }
  function setSemis(n) {
    $('lp-speed-on').checked = true;
    $('lp-pitch').value = String(Math.max(-12, Math.min(12, Math.round(n * 10) / 10)));
    applySpeed();
    saveSpeed();
  }
  function startMix(plan) {
    const old = audio, el = pre.el, a = dj.on ? djGet(current) : null, b = dj.on ? djGet(pre.t) : null; // (a plain crossfade needs no analysis)
    clearInterval(glide);
    cancelAnimationFrame(speedGlide);
    const aRate = old.playbackRate || speedRate(); // the outgoing song stays there
    window.PlayerFx.level(el, 0);
    const real = plan.len / aRate; // the plan is in the songs' own time
    window.PlayerFx.fade(el, 'in', real);
    window.PlayerFx.fade(old, 'out', real);
    const target = plan.fit ? plan.fit.speed : speedRate();
    // Held on the beat (at the outgoing song's tempo: its own Speed if the glide got there), or at its own Speed.
    const rate = plan.matched ? aRate * plan.rate : target;
    mix = { old, el, a, b, plan, t0: old.currentTime, hist: [], noSync: false, timer: 0, aRate, rate, target };
    handover(plan);
    mix.timer = setInterval(mixTick, 100);
    djPaint();
  }
  function mixTick() {
    if (!mix) return;
    const { old, el, plan, a, b } = mix;
    if (el !== audio) { cancelMix(); return; }
    if (old.ended || old.currentTime - mix.t0 >= plan.len - 0.05) { endMix(); return; }
    if (old.paused || el.paused || !plan.matched || !a || !b || mix.noSync) return;
    // Hold the beats together with small speed changes (from the last three readings): firm while the
    // new song is still quiet (it starts a little late), gentle after.
    const err = PC.beatPhaseError(a, old.currentTime - pitchLag(old) * old.playbackRate, b, el.currentTime - pitchLag(el) * el.playbackRate, plan.mult); // in beats; + = ahead
    const hist = mix.hist;
    hist.push(err);
    if (hist.length > 3) hist.shift();
    const e = hist.reduce((x, y) => x + y, 0) / hist.length;
    const beatB = 60 / (b.bpm * plan.mult);
    const early = old.currentTime - mix.t0 < 3, lim = early ? 0.08 : 0.02, gain = early ? 1.2 : 0.6;
    const adj = Math.abs(e) < 0.02 ? 0 : Math.max(-lim, Math.min(lim, -e * beatB * gain));
    const r = mix.rate * (1 + adj);
    if (Math.abs(el.playbackRate - r) > 0.0005) el.playbackRate = r;
  }
  const letGo = (m) => { if (m && m.heldKey && window.api.streamHold) window.api.streamHold(m.heldKey, false).catch(() => {}); };
  const stopOld = (old) => { old.pause(); old.removeAttribute('src'); old.load(); };
  function endMix() {
    if (!mix) return;
    const { old, el, rate, target } = mix;
    letGo(mix);
    clearInterval(mix.timer);
    mix = null;
    stopOld(old);
    window.PlayerFx.level(old, 1);
    if (el === audio) {
      window.PlayerFx.level(el, 1);
      // At the mix's tempo (the slider shows it): glides to its own Speed, else just the nudges go.
      if (Math.abs(rate - target) > 0.002) glideSpeedTo(target, 6); else applySpeed();
    }
    djPaint();
    preloadSoon();
  }
  // Stopped part-way (another song chosen, the player closed, DJ mode off): the old one stops now.
  function cancelMix() {
    clearInterval(glide);
    if (!mix) return;
    const { old, el } = mix;
    letGo(mix);
    clearInterval(mix.timer);
    mix = null;
    if (old !== audio) stopOld(old);
    if (window.PlayerFx && window.PlayerFx.level) { window.PlayerFx.level(old, 1); window.PlayerFx.level(el, 1); }
    if (el === audio) applySpeed();
  }
  // Next (button, Shift + →, media key) in DJ mode: the playing song jumps to where its crossfade
  // starts, so the mix plays out; pressed again during a mix, the mix finishes at once. Without the
  // next song ready to mix (streamed, too short, …) it's the usual change.
  let skipping = 0;
  function skipNext() {
    if (held()) return;
    if (!dj.on || !current || repeat === 'one' || !queue[qi + 1] || !window.PlayerFx || !window.PlayerFx.fade) { next(); return; }
    if (mix) { endMix(); return; }
    const seq = loadSeq;
    const go = () => {
      if (seq !== loadSeq || mix) return;
      if (!pre || pre.i !== qi + 1 || (!current.stream && !pre.t.stream && !PC.canGapless(current, pre.t, { videoShown: videoOn }))) { next(); return; }
      const plan = planFor();
      if (plan.len < 1.5) { next(); return; }
      if (audio.currentTime < plan.outAt - 0.05) seekTo(plan.outAt - 0.05);
      if (audio.paused) audio.play().catch(() => {});
      clearTimeout(skipping);
      skipping = setTimeout(() => { if (seq === loadSeq && !mix && current && audio.currentTime >= plan.outAt - 0.1) next(); }, 4000);
    };
    if (pre && pre.i === qi + 1) { go(); return; }
    clearTimeout(preTimer);
    Promise.resolve(preloadNext()).then(go, () => next());
  }
  // Pausing pauses both; seeking in the new song stops holding the beat.
  onMedia('pause', () => { if (mix && !mix.old.paused) mix.old.pause(); });
  onMedia('play', () => { if (mix && mix.old.paused) mix.old.play().catch(() => {}); });
  onMedia('seeking', () => { if (mix) mix.noSync = true; });
  function setDj(on) {
    dj.on = !!on;
    djSave();
    if (!dj.on) cancelMix();
    else if (current) { djGet(current); if (queue[qi + 1]) djGet(queue[qi + 1]); if (pre) { dropPre(); preloadSoon(); } }
    djPaint();
    toast(dj.on ? `DJ mode on · ${dj.fade} s crossfades (under construction)` : 'DJ mode off');
  }
  // "128 BPM · 8A · A minor", as heard at rate (tempo) and pitchRate (Speed: it moves the key, on whole semitones).
  const djTag = (x, rate, pitchRate) => {
    // (As heard: Speed and Stretch for the song playing; a rate given, that one for both.)
    if (rate == null) { rate = speedRate() * stretchRate(); pitchRate = speedRate() * pitchK(); } else if (pitchRate == null) pitchRate = rate;
    if (!x) return '';
    const bpm = x.bpm ? Math.round(x.bpm * rate * 10) / 10 : 0, sm = semisOf(pitchRate);
    const st = Math.abs(sm - Math.round(sm)) < 0.03 ? Math.round(sm) : 0;
    const cam = st ? PC.shiftCamelot(x.camelot, st) : x.camelot;
    const key = cam ? `${cam} · ${st ? PC.CAMELOT_KEYS[cam] || '' : x.key}` : '';
    return [bpm ? `${bpm} BPM${Math.abs(rate - 1) > 0.0005 ? ` (${Math.round(x.bpm * 10) / 10})` : ''}` : '', key, st ? `${st > 0 ? '+' : ''}${st} st` : ''].filter(Boolean).join(' · ');
  };
  function djPaint() {
    const b = $('lp-dj');
    b.classList.toggle('on', dj.on);
    b.setAttribute('aria-pressed', String(dj.on));
    // The playing song's tempo and key, DJ mode on or off (as it's heard).
    const line = $('lp-np-dj');
    if (current) {
      const a = djGet(current);
      line.textContent = mix ? `Mixing in${a ? ` · ${djTag(a, mix.rate)}` : ''}`
        : a ? djTag(a) : djPending(current) ? 'Finding the tempo and key…' : '';
      // DJ mode: the songs it may pick from are analysed ahead (main.js does one at a time).
      if (dj.on) for (const t of queue.slice(qi + 1, qi + 1 + (dj.pick && shuffle ? PICK_N : 1))) djGet(t);
    } else line.textContent = '';
    line.title = line.textContent;
    line.classList.toggle('hidden', !line.textContent);
    if (djPop) paintDjPop();
  }
  // The DJ button: a pop-up with on / off, the crossfade's length and three options. D toggles.
  let djPop = null;
  function paintDjPop() {
    const p = djPop;
    p.querySelector('.lp-dj-on').checked = dj.on;
    p.querySelector('.lp-dj-len').value = String(dj.fade);
    p.querySelector('.lp-dj-lenv').textContent = `${dj.fade} s`;
    p.querySelector('.lp-dj-match').checked = dj.match;
    p.querySelector('.lp-dj-key').checked = dj.key;
    p.querySelector('.lp-dj-cut').checked = dj.cut;
    p.querySelector('.lp-dj-pick').checked = dj.pick;
    const st = p.querySelector('.lp-dj-st');
    st.textContent = '';
    const row = (k, v, cls = '') => { st.append(el('span', 'k', k), el('span', `v${cls ? ` ${cls}` : ''}`, v)); };
    const heard = (t, x, rate, pitchRate) => (x ? djTag(x, rate, pitchRate) : djPending(t) ? (t.stream ? 'Fetching and analysing…' : 'Analysing…') : t.stream ? 'Analysed once fetched' : '—');
    if (!dj.on) { row('', 'Off: songs change without a gap.', 'dim'); return; }
    if (!current) { row('', 'Play something to start mixing.', 'dim'); return; }
    const a = djGet(current), nx = queue[qi + 1], b = nx ? djGet(nx) : null;
    row('Now', heard(current, a, speedRate() * stretchRate(), speedRate() * pitchK()));
    if (!nx) return;
    row('Next', heard(nx, b, 1, 1)); // as recorded
    if (!a || !b) return;
    const fit = djFit(a, b, nx), pl = planWith(a, b, fit);
    const sgn = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');
    const pct = (r) => `${Math.round(r * 1000) / 10} %`;
    row('', `→ plays at ${pct(fit.speed)} (${sgn(fit.k || 0)} st): ${djTag(b, fit.speed)}`, 'hi');
    const keyWord = fit.kd == null ? '' : fit.kd === 0 ? 'same key' : fit.kd === 1 ? 'keys fit' : 'keys clash';
    const tempo = !dj.match ? 'crossfade only' : pl.matched ? `beats held${Math.abs(fit.glide - speedRate()) > 0.0005 ? ` · this one glides to ${pct(fit.glide)} first` : ''}` : 'tempos too far apart to match';
    row('', [tempo, keyWord].filter(Boolean).join(' · '), 'dim');
    row('Mix', `at ${fmtTime(pl.outAt)}${pl.cutOut ? ` · skips ${fmtTime(pl.cutOut)} of outro` : ''}`);
    row('', `next from ${fmtTime(pl.inAt)}${pl.cutIn ? ' · past its intro' : ''}`, 'dim');
  }
  function toggleDjPop() {
    if (djPop) { closeDjPop(); return; }
    const p = el('div', 'lp-dj-pop');
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'DJ mode');
    p.innerHTML = `<label class="lp-dj-row head"><input type="checkbox" class="lp-dj-on"> <b>DJ mode</b><span class="lp-dj-wip" title="Still being built: it may change, or not always mix well yet">Under construction</span><span class="k">D</span></label>
      <label class="lp-dj-row col"><span>Crossfade <em class="lp-dj-lenv"></em></span><input type="range" class="lp-dj-len" min="2" max="32" step="1" aria-label="Crossfade length"></label>
      <label class="lp-dj-row"><input type="checkbox" class="lp-dj-match"> Match the beats (Speed glides before each mix)</label>
      <label class="lp-dj-row"><input type="checkbox" class="lp-dj-key"> Keep the keys fitting (each song's Speed: −7 to +5 semitones)</label>
      <label class="lp-dj-row"><input type="checkbox" class="lp-dj-cut"> Skip long intros and outros</label>
      <label class="lp-dj-row"><input type="checkbox" class="lp-dj-pick"> When shuffling, play next what goes best</label>
      <div class="lp-dj-st"></div>`;
    p.querySelector('.lp-dj-on').addEventListener('change', (e) => setDj(e.target.checked));
    p.querySelector('.lp-dj-len').addEventListener('input', (e) => { dj.fade = Number(e.target.value); djSave(); paintDjPop(); });
    for (const k of ['match', 'key', 'cut', 'pick']) p.querySelector(`.lp-dj-${k}`).addEventListener('change', (e) => { dj[k] = e.target.checked; djSave(); paintDjPop(); });
    document.body.append(p);
    djPop = p;
    paintDjPop();
    const r = $('lp-dj').getBoundingClientRect();
    p.style.left = `${Math.max(8, Math.min(window.innerWidth - p.offsetWidth - 8, r.left + r.width / 2 - p.offsetWidth / 2))}px`;
    p.style.bottom = `${window.innerHeight - r.top + 8}px`;
    $('lp-dj').setAttribute('aria-expanded', 'true');
    p.querySelector('.lp-dj-on').focus();
  }
  function closeDjPop() { if (!djPop) return; djPop.remove(); djPop = null; $('lp-dj').setAttribute('aria-expanded', 'false'); }
  $('lp-dj').addEventListener('click', toggleDjPop);
  document.addEventListener('mousedown', (e) => { if (djPop && !e.target.closest('.lp-dj-pop, #lp-dj')) closeDjPop(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && djPop) { e.stopPropagation(); closeDjPop(); $('lp-dj').focus(); } }, true);
  djPaint();

  // ---------- Gapless ----------
  // A few seconds into a song, the next one (your own file, no video showing) is loaded on the other
  // player; within a screen frame of the end it starts there and this one stops.
  let pre = null, preTimer = 0; // { el, t, i }
  const idleEl = () => mediaEls.find((m) => m !== audio);
  function dropPre() {
    clearTimeout(preTimer);
    if (!pre) return;
    const el = pre.el;
    pre = null;
    if (el !== audio) { el.removeAttribute('src'); el.load(); }
  }
  function preloadSoon() { clearTimeout(preTimer); preTimer = setTimeout(preloadNext, 3000); }
  async function preloadNext() {
    if (mix) { preloadSoon(); return; } // the other player is still fading out
    if (dj.on && djPickNext() === 'wait') { preloadSoon(); return; }
    dropHidden();
    const i = qi + 1, t = queue[i];
    if (pre && pre.i === i && pre.t === t) return;
    dropPre();
    if (repeat === 'one' || !t) return;
    // Songs from the Music Downloader (playing or next) are mixed in DJ mode, from their fetched copy.
    const streamy = !!(current && current.stream) || !!t.stream;
    if (streamy) { if (!(dj.on || cfOn()) || videoOn || t.playable === false || !window.PlayerFx || !window.PlayerFx.routed()) return; }
    else if (!PC.canGapless(current, t, { videoShown: videoOn }) || videoFor(t)) return;
    const el = idleEl(), seq = loadSeq;
    let url = null, skey = null;
    if (t.stream) {
      const r = await streamAhead(t);
      if (!r || !r.src) return;
      url = r.src;
      skey = r.key;
    } else if (window.PlayerFx && window.PlayerFx.routed()) url = await window.api.mediaUrl(t.path).catch(() => null);
    if (seq !== loadSeq || queue[i] !== t || mix) return;
    if (url) el.crossOrigin = 'anonymous'; else { el.removeAttribute('crossorigin'); url = fileUrl(t.path); }
    el.src = url;
    el.load();
    if (window.PlayerFx && window.PlayerFx.level) { window.PlayerFx.level(el, 1); window.PlayerFx.pitch(el, null); }
    pre = { el, t, i, skey };
    if (dj.on) djGet(t);
    cfPrepare(t);
  }
  // A preloaded song that won't play is forgotten (it'll load the usual way).
  for (const m of mediaEls) m.addEventListener('error', () => { if (pre && pre.el === m && m !== audio) dropPre(); });
  function checkHandover() {
    if (!pre || audio.paused || seeking || !current || (current.stream && !dj.on && !cfOn())) return;
    if (stopAfterHere()) return; // (it stops at the end instead)
    if (dj.on && checkMix()) return;
    if (cfOn() && checkFade()) return;
    if (pre.el.readyState < 3) return;
    if (PC.handoverDue(audio.currentTime, audio.duration, 0.035 * (audio.playbackRate || 1))) handover();
  }
  function handover(mixing = null) {
    const old = audio, { el, t, i, skey } = pre;
    if (mixing) cancelAnimationFrame(speedGlide);
    const oldKey = current && current.stream && stream ? stream.key : null;
    pre = null;
    clearTimeout(preTimer);
    loadSeq++;
    el.muted = old.muted;
    el.volume = old.volume;
    audio = el;
    old.classList.remove('active');
    el.classList.add('active');
    if (window.PlayerFx && window.PlayerFx.setActive) window.PlayerFx.setActive(el);
    // A plain change: at the Speed setting. In a DJ mix: Speed × its match to the outgoing tempo.
    if (!mixing || !mix) applySpeed();
    else {
      // Still silent: its rate (and the shifter, if it needs it) set; the sliders glide to show it.
      // Its rate through the mix, on the slider (its own Speed when the glide got there).
      showSpeed(mix.rate);
      saveSpeed();
      setRate(el, mix.rate);
    }
    el.play().catch(() => {});
    // The old one stops a moment later (its last few milliseconds overlap rather than leave a gap);
    // in a DJ mix it plays on, fading out.
    if (!mixing) setTimeout(() => { if (old !== audio) { old.pause(); old.removeAttribute('src'); old.load(); } }, 80);
    qi = i;
    current = t;
    curSrc = t.stream ? el.src : t.path;
    songStarted(t);
    // A song from the Music Downloader: playing from its fetched copy (whole on this PC). The one before
    // keeps its file while the mix still plays it.
    if (window.api.streamAdopt && (t.stream || oldKey)) {
      if (oldKey && mixing) { window.api.streamHold(oldKey, true).catch(() => {}); if (mix) mix.heldKey = oldKey; }
      window.api.streamAdopt(t.stream ? skey : null).catch(() => {});
    }
    if (t.stream) {
      stream = { key: skey, cachedNow: true, retried: false, replaced: false }; paintSwap();
      setStreamState('Cached', 'cached');
      loadWave(t);
      prefetchNext();
    }
    paintVideo();
    // A streamed song fetched ahead without its details: looked up with what it has.
    if (t.stream && !t.detailsIn) { t.detailsIn = true; loadLyrics(t); }
    loadLoop(t);
    paintBar();
    preloadSoon();
  }
  function mediaMeta(t) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title || '', artist: t.artist || '', album: t.album || '' });
    picOf(t).then((u) => { if (u && current === t && navigator.mediaSession.metadata && !/^blob:/.test(u)) navigator.mediaSession.metadata.artwork = [{ src: u, sizes: '512x512' }]; });
  }

  // ---------- Songs from the Music Downloader (streamed, or downloaded whole first) ----------
  let stream = null; // { key, cachedNow, retried } for the song playing
  let playDownload = true;
  // ---------- Your own copy first ----------
  // A streamed song (YouTube Music, SoundCloud, your server) that's in your library plays from your file:
  // the same title and artist, and about the same length when both are known. Settings → Streaming.
  let preferLocal = true;
  const normT = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*[([][^)\]]*(?:remaster(?:ed)?|explicit|clean|album version|single version|official (?:audio|video|music video)|lyrics?|audio|visuali[sz]er)[^)\]]*[)\]]/g, '')
    .replace(/\s+(?:feat\.?|ft\.?)\s.*$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const firstOf = (a) => normT(String(a || '').split(/\s*(?:,|;|&|\+| x | feat\.?| ft\.?)\s*/i)[0]);
  let ownIndex = null, ownFrom = null;
  function ownCopy(x) {
    if (!x || !x.title || !tracks.length) return null;
    if (ownFrom !== tracks) { ownFrom = tracks; ownIndex = new Map(); for (const t of tracks) { if (!t.playable || t.hasVideo) continue; for (const a of new Set([firstOf(t.artist), firstOf(t.albumArtist)])) { if (!a) continue; const k = `${a}|${normT(t.title)}`; if (!ownIndex.has(k)) ownIndex.set(k, []); ownIndex.get(k).push(t); } } }
    const names = (x.artistLinks && x.artistLinks.length ? x.artistLinks.map((l) => l.name) : [x.artist]).map(firstOf).filter(Boolean);
    for (const a of names) {
      const list = ownIndex.get(`${a}|${normT(x.title)}`);
      if (!list) continue;
      const d = Number(x.duration) || 0;
      const fit = list.filter((t) => !d || !t.duration || Math.abs(t.duration - d) <= 8).sort((p, q) => Math.abs((p.duration || d) - d) - Math.abs((q.duration || d) - d));
      if (fit.length) return fit[0];
    }
    return null;
  }
  window.api.settingsGet().then((st) => { playDownload = st.playDownload !== false; if (Number.isFinite(st.aheadSongs)) AHEAD = st.aheadSongs; }).catch(() => {});
  if (window.api.onSettings) window.api.onSettings((st) => { if ('playDownload' in st) playDownload = st.playDownload !== false; if (Number.isFinite(st.aheadSongs)) AHEAD = st.aheadSongs; if ('preferLocal' in st) preferLocal = st.preferLocal !== false; rgSettings(st); });
  // ---------- ReplayGain (Settings → Player: Even out loudness; off by default) ----------
  // Each song brought to the same loudness (its tags, else measured once by main.js), on the player that
  // plays it. Off: no change at all.
  let rgMode = 'off', rgSeen = '', rgFor = '', rgTry = null;
  function rgSettings(st) {
    if (!st || !('replayGain' in st)) return;
    const k = `${st.replayGain}|${st.rgPreamp}|${st.rgClip}`;
    if (k === rgSeen) return;
    rgSeen = k;
    rgMode = st.replayGain || 'off';
    rgFor = '';
    rgApply();
  }
  window.api.settingsGet().then((st) => { if (st && 'preferLocal' in st) preferLocal = st.preferLocal !== false; rgSettings(st); }).catch(() => {});
  const rgAlbum = (t) => {
    if (!t || t.stream || !t.album) return null;
    const by = (x) => String(x.albumArtist || x.artist || '').toLowerCase();
    return tracks.filter((x) => x.album === t.album && by(x) === by(t) && x.path).map((x) => x.path).slice(0, 40);
  };
  async function rgApply() {
    const Fx = window.PlayerFx;
    if (!Fx || !Fx.replayGain) return;
    const el = audio, t = current;
    if (rgMode === 'off' || !t) { if (rgFor) for (const m of mediaEls) Fx.replayGain(m, 0); rgFor = ''; return; }
    const key = t.stream ? (stream && stream.key) : t.path;
    const id = `${rgMode}|${key}|${mediaEls.indexOf(el)}`;
    if (!key || id === rgFor) return;
    rgFor = id;
    clearTimeout(rgTry);
    let r = null;
    try { r = await window.api.rgGain(t.stream ? { key } : { path: t.path, album: rgMode === 'album' ? rgAlbum(t) : null }, rgMode); } catch { r = null; }
    if (current !== t || audio !== el || rgFor !== id) return;
    // A streamed song not whole on this PC yet: asked again in a few seconds.
    if (r && r.gain == null && r.pending) { rgFor = ''; rgTry = setTimeout(rgApply, 4000); return; }
    Fx.replayGain(el, r && r.gain != null ? r.gain : 0);
  }
  onMedia('loadedmetadata', rgApply);
  onMedia('playing', rgApply);
  let failRun = 0; // songs in a row that couldn't play
  onMedia('playing', () => { failRun = 0; });
  // at: start from there; fresh: look the song up again (its address expired); play: start playing.
  async function openStream(t, seq, { at = 0, fresh = false, play = true, retry = 0 } = {}) {
    setStreamState('Starting…', 'loading');
    let s;
    try {
      // Known only by its name (a love or a play kept without a link): found on YouTube Music or
      // SoundCloud first.
      if (!t.url) {
        setStreamState('Finding it…', 'loading');
        const f = window.api.plcFind ? await window.api.plcFind('stream', { title: t.title, artist: t.artist, duration: t.duration || null }).catch(() => null) : null;
        if (seq !== loadSeq) return;
        if (!f || !f.row || !PC.isStreamItem(f.row.url)) throw new Error(`Couldn't find “${t.title}” on YouTube Music or SoundCloud.`);
        t.url = f.row.url;
        if (!t.duration && f.row.duration) t.duration = f.row.duration;
        if (!t.thumbnail && f.row.thumbnail) t.thumbnail = f.row.thumbnail;
        if (!t.album && f.row.album) t.album = f.row.album;
      }
      // Skipping through songs: one that isn't here yet is found once you stop on it for a moment.
      if (cooling(t) && !fresh && !retry) {
        const st = window.api.streamStatus ? await window.api.streamStatus([t.url]).catch(() => null) : null;
        if (!(st && st[t.url])) await new Promise((ok) => setTimeout(ok, 700));
        if (seq !== loadSeq) return;
      }
      s = await window.api.streamOpen(t.url, null, { fresh, meta: { title: t.title, artist: t.artist, duration: t.duration } });
    } catch (e) {
      if (seq !== loadSeq) return;
      const msg = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      // YouTube refusing the song's address now and then ("answered 403"): tried again before giving up.
      // First the same way again after a moment (as playing it again by hand does), then looked up anew.
      if (retry < 2 && /answered 40[13]/.test(msg)) { setTimeout(() => { if (seq === loadSeq) openStream(t, seq, { at, fresh: retry === 1, play, retry: retry + 1 }); }, retry ? 0 : 600); return; }
      // YouTube's bot check: it's the connection, not the song, so the next ones would fail the same way
      // (and each try makes it last longer). Stopped here, with what to do.
      if (/not a bot/i.test(msg)) {
        streamFail('YouTube wants to check this connection isn’t a bot, so it won’t play songs for now. Turn off a VPN or proxy if one is on, or try another network; otherwise it usually lifts by itself within a few hours. Or: sign in to YouTube Music and turn on Settings → Streaming → Use my YouTube sign-in when YouTube asks.');
        toast('YouTube is blocking this connection for now (its “not a bot” check): turn off a VPN, or try again later');
        return;
      }
      t.unplayable = msg;
      // Playing on: the next song in a few seconds (up to 5 in a row, so a dead queue doesn't spin).
      const more = play && (qi + 1 < queue.length || repeat === 'all') && failRun < 5;
      streamFail(more ? `${msg} Skipping…` : msg);
      if (more) { failRun++; setTimeout(() => { if (seq === loadSeq && current === t) next(); }, 2500); }
      return;
    }
    if (seq !== loadSeq) return;
    failRun = 0;
    // A music video swapped for the album's track: its name, album and picture.
    if (s.replaced && s.replaced.why === 'video') {
      const r = s.replaced;
      if (r.title) t.title = r.title;
      if (r.albumUrl) t.albumUrl = r.albumUrl;
      if (r.thumbnail) { t.thumbnail = r.thumbnail; t.art = null; }
      if (r.year && !t.year) t.year = r.year;
      paintNow(); mediaMeta(t);
    }
    // Fill gaps (a pasted link or an album track) with what the lookup found.
    if (s.meta || s.art) {
      let more = streamDetails(t, s.meta, s.art);
      if (more) { paintNow(); mediaMeta(t); }
    }
    // Now its artist and details are known: the lyrics and the loop (music video) are looked up.
    const fresh0 = !t.detailsIn;
    t.detailsIn = true;
    if (fresh0 || lyricsFor !== t) loadLyrics(t);
    loadLoop(t);
    stream = { key: s.key, cachedNow: !!(s.cached || s.local), retried: fresh, replaced: s.replaced || false, quality: streamQuality(s.meta) };
    paintSwap();
    if (yt && yt.forPath === vKey(t)) alignYt(t); // (its music video came first: lined up now)
    sbLoad(t, s.meta);
    // Played from someone's upload (not on YouTube Music): said once per song.
    if (s.replaced && s.replaced.fan && !t.fanTold) { t.fanTold = true; toast(`Not on YouTube Music: playing a fan upload from ${s.replaced.fan.from || 'YouTube'} (“${s.replaced.fan.title}”${s.replaced.fan.channel ? ` by ${s.replaced.fan.channel}` : ''})`); }
    if (dj.on) djGet(t);
    if (stream.cachedNow && !wave) loadWave(t);
    setStreamState(s.cached ? 'Cached' : 'Streaming', s.local ? 'local' : s.cached ? 'cached' : 'stream');
    curSrc = s.src;
    audio.crossOrigin = 'anonymous'; // the stream server allows it, so the effects can read it
    if (window.PlayerFx && window.PlayerFx.pitch) window.PlayerFx.pitch(audio, null);
    audio.src = s.src;
    applySpeed();
    if (at) audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = Math.min(at, (audio.duration || at) - 0.5); } catch { /* not ready */ } }, { once: true });
    if (play) {
      try { await audio.play(); } catch (e) {
        // Not started (held up, or the start got cut off) though the song's here: tried once more when
        // it can play; either way "Starting…" doesn't stay over a song that's ready (Play starts it).
        if (seq === loadSeq && audio.paused && (!e || e.name !== 'NotSupportedError')) {
          const t0 = Date.now();
          const again = () => { if (seq === loadSeq && audio.paused && Date.now() - t0 < 8000) audio.play().catch(() => { if (seq === loadSeq) coverBusy(false); }); };
          if (audio.readyState >= 3) again(); else audio.addEventListener('canplay', again, { once: true });
        }
      }
    } else coverBusy(false);
    paintBar();
    prefetchNext();
  }
  // Gaps in a streamed song's details filled from the lookup (or what was kept when it was cached), and
  // its picture as kept on this PC. → whether anything changed.
  function streamDetails(t, meta, art) {
    let more = false;
    if (meta) for (const k of ['title', 'artist', 'album', 'thumbnail', 'duration', 'year', 'genre']) if (!t[k] && meta[k]) { t[k] = meta[k]; more = true; }
    if (art && t.art !== art) { t.art = art; more = true; }
    if (more && t === current) dcPush(); // Discord: the year (and the rest) once known
    return more;
  }
  // Saved as it cached (main.js): the details and the picture, for the song playing or the next one.
  if (window.api.onStreamMeta) window.api.onStreamMeta(({ key, meta, art }) => {
    for (const t of [current, ...queue.slice(qi + 1, qi + 1 + AHEAD)]) {
      if (!t || !t.stream || streamKeyOf(t) !== key) continue;
      if (!streamDetails(t, meta, art)) continue;
      if (t === current) { paintNow(); mediaMeta(t); }
      if (!$('lp-un-pop').classList.contains('hidden')) paintQueue();
    }
  });
  let streamKind = '', stageTick = 0;
  // A streamed song's quality, as the site sends it: "Opus · 130 kbps · 48 kHz".
  function streamQuality(m) {
    if (!m) return '';
    const c = String(m.codec || '').toLowerCase();
    const codec = /^opus/.test(c) ? 'Opus' : /^mp4a|aac/.test(c) ? 'AAC' : /mp3/.test(c) ? 'MP3' : /vorbis/.test(c) ? 'Vorbis' : /flac/.test(c) ? 'FLAC' : '';
    const k = Number(m.abr) > 0 ? `${Math.round(m.abr)} kbps` : '';
    const hz = Number(m.asr) > 0 ? `${+(m.asr / 1000).toFixed(1)} kHz` : '';
    return [codec, k, hz].filter(Boolean).join(' · ');
  }
  function setStreamState(text, kind) {
    streamKind = kind;
    if (kind !== 'loading') clearInterval(stageTick);
    if (kind === 'loading') coverBusy(true, text); else if (kind === 'error') coverBusy(false);
    let label = text, tip = { stream: 'Playing from the site; saving to the cache as it plays', cached: 'Saved on this PC: plays offline',
      local: 'Streamed: downloaded to a temporary file as it plays, deleted when the song changes' }[kind] || '';
    const fan = stream && stream.replaced && stream.replaced.fan;
    if (fan && ['stream', 'cached', 'local'].includes(kind)) {
      label = 'Fan upload';
      tip = `Not on YouTube Music, so this plays someone's upload of it from ${fan.from || 'YouTube'}: “${fan.title}”${fan.channel ? ` by ${fan.channel}` : ''}. It may be a different version or quality.`;
    } else if (stream && stream.replaced && ['stream', 'cached', 'local'].includes(kind)) {
      label = stream.replaced.why === 'video' ? 'Album version' : 'Via YT Music';
      tip = stream.replaced.why === 'video' ? `This was a music video${stream.replaced.from ? ` ("${stream.replaced.from}")` : ''}, so the album's own track plays instead (Settings → Streaming).`
        : stream.replaced.why === 'spotify' ? "Spotify's audio is DRM-protected, so this plays the same song from YouTube Music. Songs you have as files play from your library instead (Settings → Streaming)."
        : stream.replaced.why === 'blocked' ? "SoundCloud won't play this track here (blocked in your country, private or removed), so this plays the same song from YouTube Music."
          : "SoundCloud's copy is DRM-protected, so this plays the same song from YouTube Music.";
    }
    // Playing: what quality it is ("Streaming · Opus · 130 kbps · 48 kHz").
    if (['stream', 'cached', 'local'].includes(kind) && stream && stream.quality) label = `${label} · ${stream.quality}`;
    $('lp-bar-state').textContent = label;
    $('lp-bar-state').title = tip;
    $('lp-bar-state').classList.toggle('err', kind === 'error');
    if (current && current.stream) $('lp-np-fmt').textContent = [label, current.duration ? fmtTime(current.duration) : ''].filter(Boolean).join(' · ');
  }
  function streamFail(msg) {
    setStreamState("Couldn't play", 'error');
    $('lp-bar-state').title = msg;
    $('lp-np-fmt').textContent = `✕ ${msg}`;
    paintBar();
  }
  let prefetchTimer = 0;
  // The next 10 songs from the Music Downloader are fetched ahead, one after another (downloaded whole,
  // or saved to the cache), each with its details and picture; the next one first. Songs that leave
  // those 10 (the queue changed) lose their temporary files.
  // (Settings → Streaming → Fetch ahead: 2 by default; each one is a whole song downloaded)
  let AHEAD = 2;
  let aheadGen = 0;
  function prefetchNext() {
    clearTimeout(prefetchTimer);
    const gen = ++aheadGen;
    // (Data saver: the next song only)
    const n = window.NabbitLite && window.NabbitLite.dataSaver ? Math.min(AHEAD, 1) : AHEAD;
    const list = queue.slice(qi + 1, qi + 1 + n).filter((t) => t && t.stream && t.url);
    if (window.api.streamKeepAhead) window.api.streamKeepAhead(list.map((t) => t.url)).catch(() => {});
    if (!list.length) return;
    prefetchTimer = setTimeout(async () => {
      if (cool && !(await settled(cool.t))) return;
      for (let i = 0; i < list.length; i++) {
        if (gen !== aheadGen) return;
        const t = list[i];
        // Already fetched this session: asked again (quick, no lookup) in case its file was dropped.
        const known = streamKeys.has(t.url);
        if (known) streamKeys.delete(t.url);
        const r = await streamAhead(t);
        if (gen !== aheadGen) return;
        if (i === 0 && r && dj.on) { djGet(t); if (!pre) preloadSoon(); }
        if (r && !$('lp-un-pop').classList.contains('hidden')) paintQueue();
        // A site refused (SoundCloud limits lookups in a row): the rest wait for the next song.
        if (!r) return;
        // New lookups spaced out (SoundCloud answers a burst of them with 403 for a while).
        if (!known && i + 1 < list.length) await new Promise((ok) => setTimeout(ok, 5000));
      }
    }, 1500);
  }
  // What a starting song is waiting on (main.js streamStage): finding it, looking it up, YouTube's wait
  // (counted down), then its beginning downloading (the progress below).
  if (window.api.onStreamStage) window.api.onStreamStage((d) => {
    if (!d || !current || !current.stream || current.url !== d.url || streamKind !== 'loading') return;
    clearInterval(stageTick);
    if (d.stage === 'match') setStreamState(`Finding it on YouTube Music…`, 'loading');
    else if (d.stage === 'lookup') setStreamState(d.site ? `Looking it up on ${d.site}…` : 'Looking it up…', 'loading');
    else if (d.stage === 'wait' && d.until) {
      const show = () => {
        const left = Math.ceil((d.until - Date.now()) / 1000);
        if (left <= 0) { clearInterval(stageTick); setStreamState('Downloading…', 'loading'); return; }
        setStreamState(`YouTube's wait: ${left} s`, 'loading');
      };
      show();
      stageTick = setInterval(() => { if (streamKind === 'loading' && current && current.url === d.url) show(); else clearInterval(stageTick); }, 250);
    }
  });
  window.api.onStreamProgress(({ url, percent }) => {
    if (!current || !current.stream || current.url !== url || streamKind !== 'loading') return;
    clearInterval(stageTick);
    setStreamState(percent == null ? 'Downloading' : `Downloading ${percent}%`, 'loading');
  });
  window.api.onStreamCached((key) => {
    if (dj.on) for (const t of [current, queue[qi + 1]]) if (t && t.stream && streamKeyOf(t) === key) djGet(t);
    if (!stream || key !== stream.key) return;
    stream.cachedNow = true;
    if (streamKind === 'stream') setStreamState(playDownload ? 'Streaming' : 'Cached', playDownload ? 'local' : 'cached'); // (downloaded as it played: whole now)
    if (!wave && current) loadWave(current);
  });
  onMedia('waiting', () => { if (current && current.stream && streamKind === 'stream') $('lp-bar-state').textContent = 'Buffering'; });
  onMedia('playing', () => { if (current && current.stream && streamKind === 'stream') $('lp-bar-state').textContent = 'Streaming'; });
  // Seeking: a song still arriving can't jump ahead yet; once it's cached, it reloads there.
  function seekTo(time) {
    if (held()) return;
    if (guest) { const d = guest.duration(); guest.seek(Math.max(0, d ? Math.min(d, time) : time)); paintTime(); return; }
    if (!current) return;
    const d = audio.duration || current.duration || 0;
    time = Math.max(0, d ? Math.min(d - 0.2, time) : time);
    if (current.stream) {
      const r = audio.seekable;
      if (!(r.length && time <= r.end(r.length - 1) + 0.25)) {
        if (stream && stream.cachedNow) { openStream(current, loadSeq, { at: time, play: !audio.paused }); return; }
        const st = $('lp-bar-state'), was = st.textContent;
        st.textContent = 'Seek once cached';
        setTimeout(() => { if (st.textContent === 'Seek once cached') st.textContent = was; }, 1800);
        paintTime();
        return;
      }
    }
    audio.currentTime = time;
    paintTime();
  }

  // ---------- Stop / next / repeat ----------
  function stop() { audio.pause(); try { audio.currentTime = 0; } catch { /* nothing loaded */ } paintBar(); }
  // Repeat: off → the whole list → this song.
  let repeat = 'off';
  try { const r = localStorage.getItem('nabbit.lpRepeat'); if (r === 'all' || r === 'one') repeat = r; } catch { /* default */ }
  function paintRepeat() {
    const b = $('lp-repeat');
    const label = { off: 'Repeat: off', all: 'Repeat: all', one: 'Repeat: this song' }[repeat];
    b.classList.toggle('on', repeat !== 'off');
    b.classList.toggle('one', repeat === 'one');
    b.setAttribute('aria-pressed', String(repeat !== 'off'));
    b.setAttribute('aria-label', label);
    b.title = label;
  }
  $('lp-repeat').addEventListener('click', () => {
    repeat = { off: 'all', all: 'one', one: 'off' }[repeat];
    try { localStorage.setItem('nabbit.lpRepeat', repeat); } catch { /* none */ }
    paintRepeat();
  });
  paintRepeat();
  // Disliked songs and blocked artists (blocks.js): taken out of what's still to come, so they're
  // skipped and nothing (gapless, the DJ's mix) starts loading them.
  const hidden = (t) => !!(t && ((window.Blocks && window.Blocks.hides(t)) || (window.AiTags && window.AiTags.skips(t))));
  function dropHidden() {
    let n = 0;
    for (let j = queue.length - 1; j > qi; j--) if (hidden(queue[j])) { queue.splice(j, 1); n++; }
    if (n) paintUpNext();
    return n;
  }
  const next = () => {
    if (held()) return;
    dropHidden();
    if (qi + 1 < queue.length) start(qi + 1);
    else if (repeat === 'all' && queue.length) { const j = queue.findIndex((t) => !hidden(t)); if (j >= 0) start(j); else stop(); }
    // At the end, with "Keep going": the song radio (topped up already, or now).
    else if (queueEnd === 'radio' && current) { const at = qi; radioTopUp().then((n) => { if (n && qi === at) start(qi + 1); else if (qi === at) stop(); }); }
    else stop();
  };

  // ---------- When the queue runs out, and stopping after this ----------
  // queueEnd: 'radio' (keep going, the default: YouTube Music's radio from the last song,
  // added a song ahead so the crossfade and preloading work as usual). stopAfter: null, 'song' or
  // 'album' (just for now: it switches itself off once it has stopped).
  // Keep going is the default (until you choose stop).
  var queueEnd = 'radio', stopAfter = null; // (var: the Up next line reads them from the start)
  try { if (localStorage.getItem('nabbit.queueEnd') === 'stop') queueEnd = 'stop'; } catch { /* default */ }
  const normAlbum = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  // Whether the song playing is the last one before stopping (Stop after this song / album).
  function stopAfterHere() {
    if (!stopAfter || !current) return false;
    if (stopAfter === 'song' || !current.album) return true;
    const nx = queue[qi + 1];
    return !nx || normAlbum(nx.album) !== normAlbum(current.album);
  }
  function paintQueueEnd() {
    const e = $('lp-un-end'), st = $('lp-un-stop');
    if (e) {
      e.textContent = queueEnd === 'radio' ? 'At the end: keep going' : 'At the end: stop';
      e.classList.toggle('on', queueEnd === 'radio');
      e.title = queueEnd === 'radio' ? 'When the queue runs out, music keeps going: songs like the last one (YouTube Music radio). Click to stop at the end instead.' : 'When the queue runs out, it stops. Click to keep going with songs like the last one (YouTube Music radio).';
    }
    if (st) {
      st.textContent = stopAfter === 'song' ? 'Stopping after this song' : stopAfter === 'album' ? 'Stopping after this album' : 'Stop after…';
      st.classList.toggle('on', !!stopAfter);
      st.title = stopAfter ? 'Click to change (this album / off)' : 'Stop after this song (click again: after this album)';
    }
  }
  function setStopAfter(v) { stopAfter = v; paintQueueEnd(); paintUpNext(); }
  let radioBusy = null;
  const radioSeen = new Set(); // songs the radio has already brought (not brought again)
  // Adds the radio's songs after the last one in the queue. → how many were added.
  function radioTopUp() {
    if (along) return Promise.resolve(0); // (listening along: the host picks what's next)
    if (radioBusy) return radioBusy;
    const seed = queue[queue.length - 1];
    if (!seed) return Promise.resolve(0);
    // (Nabbit updated without a restart: the radio's part in the main app isn't there yet.)
    if (!window.api.ytmRadio) { toast('Restart Nabbit to use “Keep going” (it was just updated)'); return Promise.resolve(0); }
    radioBusy = (async () => {
      let r = null;
      try { r = await window.api.ytmRadio({ url: seed.stream ? seed.url || '' : '', title: seed.title || '', artist: String(seed.artist || '').split(/\s*;\s*/)[0], duration: seed.duration || 0 }); } catch (e) {
        const msg = String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
        console.warn('Radio:', msg);
        toast(`Couldn't get songs to keep going: ${msg}`);
        return 0;
      }
      if (queue[queue.length - 1] !== seed) return 0;
      if (!r || !r.items || !r.items.length) { toast(`No radio on YouTube Music for “${seed.title || 'this song'}”: it stops at the end`); return 0; }
      const inQueue = new Set(queue.map((t) => t.url || t.path));
      const add = [];
      for (const x of r.items) {
        if (!x || !x.url || inQueue.has(x.url) || radioSeen.has(x.url) || hidden(x)) continue;
        radioSeen.add(x.url);
        add.push((preferLocal && ownCopy(x)) || { ...x, stream: true, playable: true, radio: true });
        if (add.length >= 25) break;
      }
      if (!add.length) { toast('The radio had nothing new to add: it stops at the end'); return 0; }
      queue.push(...add);
      base.push(...add);
      paintUpNext();
      preloadSoon();
      toast(`Keep going: added ${add.length} songs like “${seed.title || 'this one'}”`);
      return add.length;
    })().finally(() => { radioBusy = null; });
    return radioBusy;
  }
  // One song left (or none) with "Keep going" on: the radio's next songs added now, while this one plays.
  function radioMaybe() { if (queueEnd === 'radio' && repeat === 'off' && current && queue.length - qi - 1 <= 1) radioTopUp(); }
  {
    const e = $('lp-un-end'), st = $('lp-un-stop');
    if (e) e.addEventListener('click', (ev) => {
      ev.stopPropagation();
      queueEnd = queueEnd === 'radio' ? 'stop' : 'radio';
      try { localStorage.setItem('nabbit.queueEnd', queueEnd); } catch { /* not kept */ }
      paintQueueEnd(); paintUpNext();
      if (queueEnd === 'radio' && repeat !== 'off') toast('Repeat is on, so the queue starts over instead: turn Repeat off to keep going with new songs');
      radioMaybe();
    });
    if (st) st.addEventListener('click', (ev) => { ev.stopPropagation(); setStopAfter(stopAfter === null ? 'song' : stopAfter === 'song' ? 'album' : null); });
    paintQueueEnd();
  }
  const prev = () => { if (held()) return; if (audio.currentTime > 3 || qi <= 0) seekTo(0); else start(qi - 1); };
  onMedia('ended', () => {
    if (held(true)) return; // (listening along: the host's next song comes)
    if (repeat === 'one' && current) { lfStart(current); audio.currentTime = 0; audio.play().catch(() => {}); return; }
    // Stop after this song / album: stopped here, and it switches itself off.
    if (stopAfterHere()) { const was = stopAfter; stopAfter = null; paintQueueEnd(); paintUpNext(); stop(); toast(was === 'album' ? 'Stopped after the album' : 'Stopped after the song'); return; }
    next();
  });
  // A file that won't play is skipped; after 3 in a row, stop (rather than racing through the list).
  // A streamed song is looked up again once (its address may have expired).
  let fails = 0;
  onMedia('playing', () => { fails = 0; });
  onMedia('error', () => {
    if (!current || !audio.getAttribute('src')) return;
    if (current.stream) {
      if (stream && !stream.retried) { openStream(current, loadSeq, { at: audio.currentTime || 0, fresh: true }); return; }
      streamFail(audio.error && audio.error.message ? audio.error.message : "The player couldn't read this stream.");
      return;
    }
    if (restoredIdle) return; // the song brought back from last time didn't load: leave it, don't skip on
    if (++fails >= 3) { fails = 0; stop(); $('lp-np-artist').textContent = "Couldn't play these files."; return; }
    setTimeout(next, 300);
  });
  // Stop and close: the play bar goes (in the Toolbox) and any temporary song files are deleted.
  function closePlayer() {
    if (guest) { const g = guest; detachGuest(g); g.pause(); if (!current) return; }
    const hadStream = queue.some((x) => x.stream);
    cancelMix();
    dropPre();
    loadSeq++;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    yt = null; ytBusy = null; ytv.removeAttribute('src'); ytv.load();
    queue = []; base = []; qi = -1; current = null; stream = null; lrc = null; loop = null; loopBusy = false;
    saveSession();
    if (hadStream) window.api.streamRelease().catch(() => {});
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
    mediaSync();
    paintNow();
    paintVideo();
    showBar();
  }
  $('lp-close').addEventListener('click', () => {
    const snap = current && !guest ? window.Player.snapshot() : null;
    closePlayer();
    if (snap) { undoQ.push({ what: 'closing the player', snap }); toast('Player closed · Ctrl+Z to bring it back'); }
  });
  // ---------- Undo for the queue (Ctrl+Z in Player mode) ----------
  // Adding, removing, moving songs and closing the player can be taken back, the last 30 of them.
  const undoQ = [];
  function rememberQueue(what) {
    if (!current) return;
    undoQ.push({ what, queue: queue.slice(), base: base.slice(), qi, cur: current });
    if (undoQ.length > 30) undoQ.shift();
  }
  function undoQueue() {
    const u = undoQ.pop();
    if (!u) { toast('Nothing to undo in the queue'); return; }
    if (u.snap) { window.Player.restore(u.snap); toast(`Undone: ${u.what}`); return; }
    if (!current) { window.Player.restore({ queue: u.queue, base: u.base, qi: u.qi, shuffle, time: 0, playing: false }); toast(`Undone: ${u.what}`); return; }
    // Where the song playing now is in the queue as it was (songs may have played since).
    const j = u.queue.indexOf(current);
    if (j >= 0) { queue = u.queue; base = u.base; qi = j; }
    else { queue = queue.slice(0, qi + 1).concat(u.queue.slice(u.qi + 1)); base = u.base; }
    dropPre();
    paintUpNext();
    preloadSoon();
    toast(`Undone: ${u.what}`);
  }

  // The play bar: always in Player mode; in the Toolbox while something is loaded.
  function showBar() {
    const on = mode === 'player' || !!current || !!guest;
    $('lp-bar').classList.toggle('hidden', !on);
    document.body.classList.toggle('lp-on', on);
  }
  onMedia('play', () => { if (guest) { const g = guest; detachGuest(g); g.pause(); } paintBar(); });
  onMedia('pause', paintBar);
  onMedia('timeupdate', () => { paintTime(); syncLyrics(); checkHandover(); sbCheck(); });
  // ---------- SponsorBlock: a music video's non-music parts skipped ----------
  // A song playing from a YouTube video (not an album track): the parts the SponsorBlock community marked
  // as not music (an intro, a skit, an outro; main.js asks), each skipped once when it's reached (going
  // back into one by hand plays it). Settings → Streaming; not with Data saver.
  const sbOn = () => { try { return localStorage.getItem('nabbit.sponsor') !== '0'; } catch { return true; } };
  function sbLoad(t, meta) {
    if (!stream) return;
    stream.sb = null;
    const id = meta && meta.id && (!meta.provider || meta.provider === 'youtube') ? String(meta.id) : '';
    if (!id || !/^[\w-]{11}$/.test(id) || !sbOn() || !window.api.sponsorSegments || (window.NabbitLite && window.NabbitLite.dataSaver)) return;
    const mine = stream;
    settled(t).then((ok) => (ok && stream === mine ? window.api.sponsorSegments(id) : null)).then((segs) => {
      if (stream !== mine || current !== t || !Array.isArray(segs) || !segs.length) return;
      mine.sb = { segs, done: new Set() };
      sbCheck();
    }).catch(() => {});
  }
  function sbCheck() {
    const sb = stream && stream.sb;
    if (!sb || !current || !current.stream || audio.paused && audio.currentTime === 0) return;
    const at = audio.currentTime;
    sb.segs.forEach(([a, b], i) => {
      if (sb.done.has(i) || at < a || at >= b - 0.3) return;
      sb.done.add(i);
      const end = Number.isFinite(audio.duration) ? audio.duration : Infinity;
      try { audio.currentTime = Math.min(b, Math.max(0, end - 0.25)); } catch { return; }
      toast(`Skipped ${Math.round(b - a)} s that isn't music (${a < 1 ? 'an intro' : b >= end - 2 ? 'an outro' : 'a skit'}, marked on SponsorBlock)`);
    });
  }
  {
    const box = $('st-sponsor');
    if (box) {
      box.checked = sbOn();
      box.addEventListener('change', () => { try { localStorage.setItem('nabbit.sponsor', box.checked ? '1' : '0'); } catch { /* not kept */ } if (!box.checked && stream) stream.sb = null; });
    }
  }
  onMedia('loadedmetadata', paintTime);
  $('lp-play').addEventListener('click', toggle);
  function toggle() {
    if (held()) return;
    if (guest) { guest.toggle(); return; }
    if (!current) {
      // The last song is still being brought back (just started): play it once it's there, not a new queue.
      if (restoring) { wantPlay = true; toast('Picking up where you left off…'); return; }
      if (shown.length) playFrom(0);
      return;
    }
    if (audio.paused) audio.play().catch(() => {}); else audio.pause();
  }
  $('lp-next').addEventListener('click', () => { if (!guest) skipNext(); });
  $('lp-prev').addEventListener('click', () => { if (guest) seekTo(0); else prev(); });
  $('lp-playall').addEventListener('click', () => { shuffle = false; paintShuffle(); playFrom(0); });
  $('lp-shuffleall').addEventListener('click', () => { shuffle = true; paintShuffle(); playFrom(Math.floor(Math.random() * shown.length)); });
  $('lp-shuffle').addEventListener('click', () => {
    shuffle = !shuffle;
    paintShuffle();
    // Reshuffle what's left (or put it back in order).
    if (current) {
      const rest = base.filter((t) => t !== current);
      if (shuffle) for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; }
      queue = shuffle ? [current, ...rest] : base.slice();
      qi = queue.indexOf(current);
      paintUpNext();
    }
  });
  function paintShuffle() { $('lp-shuffle').classList.toggle('on', shuffle); $('lp-shuffle').setAttribute('aria-pressed', String(shuffle)); }
  // Windows' media controls: the keyboard's media keys (held by Nabbit while a song is loaded; main.js)
  // and the taskbar thumbnail's buttons come in here; the media overlay and headphone buttons through
  // the media session below. A key seen both ways counts once.
  let keyAt = 0, anyKeyAt = 0; // anyKeyAt: a media key or Windows' media controls (the song popup)
  // A media key comes twice: as Nabbit's global key (main.js) and through Windows' media controls (here).
  // Whichever comes first acts; the other copy, within half a second, is left (before, only the key
  // coming first was caught, so play / pause sometimes toggled twice and seemed to do nothing).
  const lastBy = { key: {}, win: {} };
  function firstCopy(kind, from) {
    const now = performance.now(), other = from === 'key' ? 'win' : 'key';
    lastBy[from][kind] = now;
    const dup = now - (lastBy[other][kind] || -1e9) < 500;
    return !dup;
  }
  const once = (fn, kind = 'playpause') => (...a) => { anyKeyAt = performance.now(); if (!firstCopy(kind, 'win') || toVideo(kind)) return; fn(...a); };
  // (a video of yours last played in the Video section: the keys are its, not the music's)
  const toVideo = (k, x) => !!(window.VideoPlayer && window.VideoPlayer.mediaKey && window.VideoPlayer.mediaKey(k, x));
  function mediaSync() { // (a function declaration, its state on itself: paintBar may run before this line)
    const has = !!current || !!guest, playing = guest ? guest.playing() : has && !audio.paused;
    if ('mediaSession' in navigator && !(window.VideoPlayer && window.VideoPlayer.hasKeys && !playing)) navigator.mediaSession.playbackState = !has ? 'none' : playing ? 'playing' : 'paused';
    const k = `${has}|${playing}`;
    if (k === mediaSync.sent || !window.api.mediaState) return;
    mediaSync.sent = k;
    if (playing && window.VideoPlayer && window.VideoPlayer.musicPlays && window.VideoPlayer.musicPlays() && current) mediaMeta(current);
    window.api.mediaState({ has, playing }).catch(() => {});
  }
  if (window.api.onMediaKey) {
    window.api.onMediaKey((k) => {
      keyAt = anyKeyAt = performance.now();
      // A double-press (show / hide Nabbit): the first press's play / pause put back, not a copy to drop.
      if (k === 'playpause-undo') { lastBy.key.playpause = performance.now(); if (!toVideo('playpause')) toggle(); return; }
      if (['playpause', 'next', 'prev'].includes(k) && !firstCopy(k, 'key')) return;
      if (['playpause', 'next', 'prev', 'stop'].includes(k) && toVideo(k)) return;
      if (k === 'playpause') toggle();
      else if (k === 'next') { if (current) skipNext(); }
      else if (k === 'prev') { if (current) prev(); }
      else if (k === 'stop') { if (current && !audio.paused) audio.pause(); }
      // Your own shortcuts (Settings → Keyboard shortcuts).
      else if (k === 'volup' || k === 'voldown') volBy(k === 'volup' ? 5 : -5);
      else if (k === 'mute') $('lp-mute').click();
      else if (k === 'like') { if (current && !current.stream) rate(current, { loved: !current.loved }); else if (current && window.Loves) window.Loves.toggle(current); }
    });
  }
  // The mini player's buttons (main.js: mini-cmd → remote-cmd).
  if (window.api.onRemoteCmd) {
    window.api.onRemoteCmd(({ cmd, arg } = {}) => {
      if (cmd === 'playpause') toggle();
      else if (cmd === 'next') { if (current) skipNext(); }
      else if (cmd === 'prev') { if (current) prev(); }
      else if (cmd === 'seek') { if (current && Number.isFinite(audio.duration)) seekTo(Math.max(0, Math.min(1, arg)) * audio.duration); }
      else if (cmd === 'volume') { $('lp-vol').value = String(Math.round(Math.max(0, Math.min(1, arg)) * 100)); $('lp-vol').dispatchEvent(new Event('input')); }
      else if (cmd === 'mute') $('lp-mute').click();
      else if (cmd === 'like') { if (current && !current.stream) rate(current, { loved: !current.loved }); else if (current && window.Loves) window.Loves.toggle(current); }
    });
  }
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', once(toggle));
    navigator.mediaSession.setActionHandler('pause', once(toggle));
    navigator.mediaSession.setActionHandler('nexttrack', once(skipNext, 'next'));
    navigator.mediaSession.setActionHandler('previoustrack', once(prev, 'prev'));
    try { navigator.mediaSession.setActionHandler('seekto', (d) => { if (!toVideo('seek', d.seekTime)) seekTo(d.seekTime); }); } catch { /* older */ }
  }
  // Settings live in the Toolbox: the gear switches to it first (then opens them as usual).
  // (Settings opens as a window over Player mode too: settings-nav.js)

  // ---------- Keyboard (Player mode; not while typing in a box) ----------
  const KEYS = [
    ['Space', 'Play / pause'], ['← →', '5 seconds back / on'], ['Shift + ← →', 'Previous / next song'], ['0 – 9', 'Jump to 0 % … 90 % of the song'], ['Shift + < >', 'Stretch: slower / faster, same pitch (right-click the speed slider: Speed ↔ Stretch)'],
    ['↑ ↓', 'Volume up / down'], ['M', 'Mute'], ['S', 'Shuffle'], ['R', 'Repeat: off, all, this song'], ['D', 'DJ mode'],
    ['Q', 'Up next (the queue)'], ['V', 'Video / loop on the cover'], ['Ctrl + F', 'Filter the library'], ['?', 'These keys'],
  ];
  function showKeys() {
    const old = document.querySelector('.lp-keys');
    if (old) { old.remove(); return; }
    const box = el('div', 'lp-keys');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Keyboard shortcuts');
    box.append(el('b', '', 'Keys'));
    const dl = el('dl');
    for (const [k, what] of KEYS) dl.append(el('dt', '', k), el('dd', '', what));
    box.append(dl, el('small', '', 'Esc or ? closes this'));
    box.addEventListener('click', () => box.remove());
    document.body.append(box);
  }
  // A clicked button would act on Space as the key comes up (after it played / paused): not that one.
  // (Decided as the key goes down: by the time it's up, the browser counts the button as keyboard-focused.)
  let spaceTaken = false;
  // How the focus got there: a click (pointer) or the keyboard (Tab, arrows).
  let byPointer = false;
  document.addEventListener('pointerdown', () => { byPointer = true; }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab' || e.key.startsWith('Arrow')) byPointer = false; }, true);
  document.addEventListener('keyup', (e) => { if (e.code === 'Space' && spaceTaken) { spaceTaken = false; e.preventDefault(); } }, true);
  const volBy = (d) => { const v = Math.max(0, Math.min(100, Number($('lp-vol').value) + d)); $('lp-vol').value = String(v); $('lp-vol').dispatchEvent(new Event('input')); };
  document.addEventListener('keydown', (e) => {
    if (mode !== 'player' || e.defaultPrevented) return;
    const a = document.activeElement;
    if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
    if (document.querySelector('.lp-lightbox, .lp-ctx')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && (k === 'f' || k === 'F')) { e.preventDefault(); $('lib-q').focus(); $('lib-q').select(); return; }
    if (ctrl && (k === 'z' || k === 'Z') && !e.shiftKey && !e.altKey) { e.preventDefault(); undoQueue(); return; }
    if (ctrl || e.altKey) return;
    if (k === 'Escape') { const kb = document.querySelector('.lp-keys'); if (kb) { kb.remove(); e.preventDefault(); } return; }
    let done = true;
    // Space plays / pauses, even after clicking a button (which keeps the focus); a button reached with
    // the keyboard (Tab) still takes it.
    if (e.code === 'Space') {
      if (a && a.tagName === 'BUTTON' && !byPointer) return; // reached with the keyboard: the button's
      e.preventDefault();
      spaceTaken = !!(a && a.tagName === 'BUTTON');
      if (!e.repeat) toggle();
    }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      if (!current) return;
      const fwd = k === 'ArrowRight';
      if (e.shiftKey) { if (fwd) skipNext(); else prev(); } else seekTo(audio.currentTime + (fwd ? 5 : -5));
    } else if (k === 'ArrowUp' || k === 'ArrowDown') volBy(k === 'ArrowUp' ? 5 : -5);
    else if (k === '>' || k === '<') { if (!current) return; setStretch((sliderMode === 'stretch' ? sliderRate() : 1) + (k === '>' ? 0.05 : -0.05)); }
    // 0–9 (the number row or the number pad): to 0 %, 10 % … 90 % of the song.
    else if (/^[0-9]$/.test(k) && !e.shiftKey) {
      if (!current) return;
      const d = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number(current.duration) || 0;
      if (!d) return;
      seekTo(d * (Number(k) / 10));
    }
    else if (k === 'm' || k === 'M') $('lp-mute').click();
    else if (k === 's' || k === 'S') $('lp-shuffle').click();
    else if (k === 'r' || k === 'R') $('lp-repeat').click();
    else if (k === 'd' || k === 'D') setDj(!dj.on);
    else if (k === 'q' || k === 'Q') toggleQueue();
    else if (k === 'v' || k === 'V') { if (!$('lp-vtoggle').classList.contains('hidden')) $('lp-vtoggle').click(); }
    else if (k === '?') showKeys();
    else done = false;
    if (done) e.preventDefault();
  });

  // Seek, volume, speed
  let seeking = false;
  // What the bar shows: the player's song, or a guest's (another tool playing through the bar).
  const barDur = () => (guest ? guest.duration() : audio.duration || (current && current.duration) || 0);
  const barTime = () => (guest ? guest.time() : audio.currentTime);
  $('lp-seek').addEventListener('input', () => { seeking = true; $('lp-t0').textContent = fmtTime((Number($('lp-seek').value) / 1000) * barDur()); drawWave(); });
  $('lp-seek').addEventListener('change', () => { const d = barDur(); seeking = false; if (d) seekTo((Number($('lp-seek').value) / 1000) * d); });
  function paintTime() {
    const d = barDur();
    if (!seeking) {
      $('lp-t0').textContent = fmtTime(barTime());
      $('lp-seek').value = String(d ? Math.round((barTime() / d) * 1000) : 0);
    }
    $('lp-t1').textContent = fmtTime(d);
    $('lp-t0').dataset.w = fmtTime(d).replace(/\d/g, '0'); // (as wide as it gets in this song: the pixel font's 1 is narrow, and the waveform moved with it)
    drawWave();
  }

  // ---------- The position bar as the song's waveform ----------
  // Peaks from main.js (ffmpeg, 1200 slices); the part already played in red. A streamed song gets its
  // waveform once it's whole (cached or downloaded first); until then, a flat line.
  let wave = null, waveKey = '';
  async function loadWave(t) {
    let peaks = null;
    if (t.stream) {
      if (!stream || !stream.key) return;
      peaks = await window.api.wavePeaksStream(stream.key).catch(() => null);
    } else if (t.path) {
      if (cooling(t)) { peaks = await window.api.wavePeaks(t.path, true).catch(() => null); if (!peaks && !(await settled(t))) return; }
      if (!peaks) peaks = await window.api.wavePeaks(t.path).catch(() => null);
    }
    if (current !== t || !Array.isArray(peaks) || !peaks.length) return;
    // Scaled to the song's own loudest part and curved, so loud and quiet passages differ clearly.
    wave = PC.waveShape(peaks);
    waveKey = '';
    drawWave(true);
  }
  // Beat grids set by hand (Audio Tools → Change pitch and tempo → Beat grid), by path, kept.
  let grids = null;
  function gridOf(p) {
    if (!grids) { try { grids = JSON.parse(localStorage.getItem('nabbit.grids') || '{}'); } catch { grids = {}; } }
    const g = grids[String(p).toLowerCase()];
    return g && g.bpm > 0 ? g : null;
  }
  function drawWave(force = false) {
    const c = $('lp-wave');
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const d = barDur();
    const frac = seeking ? Number($('lp-seek').value) / 1000 : d ? Math.min(1, barTime() / d) : 0;
    const dpr = window.devicePixelRatio || 1;
    const shape = guest ? guest.wave : wave;
    // The beat grid (4/4: a line every beat, stronger every bar), from the song's tempo and first beat.
    const own = !guest && current && !current.stream ? gridOf(current.path) : null;
    // The analysis (tempo, key) only runs in DJ mode, and its grid only shows then (outside DJ mode its
    // lines looked like stray bars added to the waveform).
    const an = !guest && current && !own && dj.on ? djGet(current) : null;
    const grid = own && d > 0 ? { bpm: own.bpm, first: own.offset } : an && an.bpm > 0 && d > 0 ? { bpm: Math.round(an.bpm), first: an.offset || 0 } : null;
    // The music video lined up with your file: the parts of the song it hasn't (the video waits there), marked.
    const vmap = !guest && current && videoOn && yt && yt.synced && yt.forPath === vKey(current) && yt.map && yt.map.ok ? yt.map : null;
    const key = `${w}|${h}|${dpr}|${Math.round(frac * w * dpr)}|${!!shape}|${!!guest}|${grid ? grid.bpm : 0}|${vmap ? vmap.segs.length : -1}|${document.documentElement.className}`;
    if (!force && key === waveKey) return;
    waveKey = key;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const cs = getComputedStyle(document.documentElement);
    const red = cs.getPropertyValue('--red').trim() || '#ff2a1f', muted = cs.getPropertyValue('--muted').trim() || '#888', text = cs.getPropertyValue('--text').trim() || '#eee';
    const BW = 2, GAP = 1, n = Math.max(1, Math.floor((w + GAP) / (BW + GAP)));
    const px = frac * w;
    const bars = PC.waveBars(shape, n);
    for (let i = 0; i < n; i++) {
      const v = bars[i];
      const bh = Math.max(2, Math.round(v * (h - 2)));
      const x = i * (BW + GAP);
      const played = x + BW <= px;
      g.fillStyle = played ? red : muted;
      g.globalAlpha = played ? 1 : 0.45;
      g.fillRect(x, Math.round((h - bh) / 2), BW, bh);
    }
    g.globalAlpha = 1;
    if (grid) {
      const beat = 60 / grid.bpm, pxBeat = (beat / d) * w;
      g.fillStyle = text;
      // Ticks along the bottom edge (a bar taller than a beat), clear of the waveform itself.
      const tick = Math.max(3, Math.round(h * 0.18));
      for (let k = Math.ceil(-grid.first / beat), t = grid.first + k * beat; t < d; k++, t += beat) {
        if (t < 0) continue;
        const bar = ((k % 4) + 4) % 4 === 0;
        if (!bar && pxBeat < 4) continue;
        if (bar && pxBeat * 4 < 3) continue;
        g.globalAlpha = bar ? 0.6 : 0.3;
        const th = bar ? tick : Math.max(2, Math.round(tick / 2));
        g.fillRect(Math.round((t / d) * w), h - th, 1, th);
      }
      g.globalAlpha = 1;
    }
    if (vmap && d > 0) {
      g.fillStyle = text;
      g.globalAlpha = 0.5;
      let at = 0;
      const gap = (a, b) => { if (b - a > 0.3) g.fillRect(Math.round((a / d) * w), 0, Math.max(1, Math.round(((b - a) / d) * w)), 2); };
      for (const s of vmap.segs) { gap(at, s.a0); at = Math.max(at, s.a1); }
      gap(at, d);
      g.globalAlpha = 1;
    }
    if (current || guest) { const tint = cs.getPropertyValue('--tint').trim(), wide = tint ? 2 : 1; g.fillStyle = tint || text; g.fillRect(Math.min(w - wide, Math.max(0, Math.round(px))), 0, wide, h); }
  }
  // Smooth while playing: redrawn when the playhead moves a pixel.
  let waveRaf = 0;
  const waveLoop = () => { waveRaf = 0; if (audio.paused) return; checkHandover(); if (!$('lp-bar').classList.contains('hidden')) drawWave(); waveRaf = requestAnimationFrame(waveLoop); };
  onMedia('play', () => { if (!waveRaf) waveRaf = requestAnimationFrame(waveLoop); });
  new ResizeObserver(() => drawWave(true)).observe($('lp-wave'));
  try { $('lp-vol').value = localStorage.getItem('nabbit.lpVol') || '80'; } catch { /* default */ }
  // The volume comes last: after the effects when they're running (player-fx.js), else on the player itself.
  const applyVol = () => { const v = Number($('lp-vol').value) / 100; if (window.PlayerFx && window.PlayerFx.output(v * v)) audio.volume = 1; else audio.volume = v * v; };
  applyVol();
  $('lp-vol').addEventListener('input', () => { applyVol(); audio.muted = false; paintMute(); guestVol(); try { localStorage.setItem('nabbit.lpVol', $('lp-vol').value); } catch { /* none */ } });
  $('lp-mute').addEventListener('click', () => { audio.muted = !audio.muted; paintMute(); guestVol(); });
  const guestVol = () => { if (guest && guest.volume) { const v = Number($('lp-vol').value) / 100; guest.volume(audio.muted ? 0 : v * v); } };
  // Scrolling on the play bar: volume (2 % a notch); on the position bar: 5 seconds back or forward.
  $('lp-bar').addEventListener('wheel', (e) => {
    // (The speed slider, when it's on the bar in full-screen lyrics or the visualizer, scrolls itself.)
    if (e.target.closest && e.target.closest('.lp-speed')) return;
    e.preventDefault();
    const up = e.deltaY < 0;
    if (e.target === $('lp-seek') || e.target.closest('.lp-time')) {
      if (!current && !guest) return;
      seekTo(barTime() + (up ? 5 : -5));
      return;
    }
    const v = Math.max(0, Math.min(100, Number($('lp-vol').value) + (up ? 2 : -2)));
    $('lp-vol').value = String(v);
    $('lp-vol').dispatchEvent(new Event('input'));
  }, { passive: false });
  // Effects: a placeholder for now.
  function paintMute() { $('lp-mute').classList.toggle('muted', audio.muted || Number($('lp-vol').value) === 0); }
  // Speed: like changing the sample rate (faster is higher). 1 when off.
  // The slider is Speed (like a record: faster is higher) or Stretch (faster or slower, the pitch kept);
  // right-click it to switch, keeping where it is. Each is 1 when off or when the slider is the other.
  // Or Pitch: higher or lower by semitones, the speed left as it is (a slider of its own, #lp-pitch,
  // shown in its place; it adds to Speed or Stretch).
  let sliderMode = 'speed', pitchView = false, formantShown = 0;
  // Pitch's engine, picked beside it (lib/audio's, as in Audio Tools; Chord sings the chord of the song's key). Kept for next time.
  // A song open in Audio Tools → Change pitch and tempo has the engine picked there, so for it this is the same one.
  const PITCH_ENGS = [
    ['pv', 'Phase vocoder', 'Smooth: best on full mixes and held notes'],
    ['wsola', 'WSOLA', 'Keeps drums punchy and voices natural; can double a little on dense mixes'],
    ['pro', 'Pro', 'A finer phase vocoder that keeps the formants, so voices don\'t go chipmunk'],
    ['mono', 'Mono', 'For one voice or instrument, formants kept. Not for full mixes'],
    ['resynth', 'Resynth', 'Robot: the sound sung on one steady note, the song\'s key note'],
    ['chord', 'Chord', 'The voice sung as the chord of the song\'s key. Best on a vocal or one instrument'],
  ];
  let pitchEng = 'pv';
  try { const v = localStorage.getItem('nabbit.sliderPitchEng'); if (PITCH_ENGS.some((x) => x[0] === v)) pitchEng = v; } catch { /* the usual one */ }
  // The engines that can move the formants (the voice's size) on their own: #lp-formant, beside the engine.
  const FORMANT = ['pro', 'mono', 'resynth', 'chord'];
  const formantSet = () => ($('lp-speed-on').checked && FORMANT.includes(pitchEng) ? Number($('lp-formant').value) || 0 : 0);
  const KEYED = ['resynth', 'chord'], hz = (n) => 440 * 2 ** ((n - 69) / 12);
  // The song's key, once it's found: { name, notes (its chord, MIDI, the key note from E3 to E♭4) }, or null.
  function songKey(t) {
    const x = djGet(t), name = (x && x.camelot && PC.CAMELOT_KEYS[x.camelot]) || '', m = /^([A-G])([♯♭]?) (major|minor)$/.exec(name);
    if (!m) return null;
    const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '♯' ? 1 : m[2] === '♭' ? -1 : 0), root = 52 + ((pc - 4 + 12) % 12);
    return { name, notes: [root, root + (m[3] === 'minor' ? 3 : 4), root + 7] };
  }
  const engSel = $('lp-pitch-eng');
  engSel.append(...PITCH_ENGS.map(([v, text, tip]) => { const o = new Option(text, v); o.title = tip; return o; }));
  engSel.addEventListener('change', () => {
    const v = engSel.value;
    if (ptFor(current)) window.PlayerFx.setPitchAlgo(v);
    else {
      pitchEng = v;
      try { localStorage.setItem('nabbit.sliderPitchEng', v); } catch { /* not kept */ }
      // (these are heard without moving the slider, so it's ticked, unless that would bring a speed with it)
      if (KEYED.includes(v) && !$('lp-speed-on').checked && !Number($('lp-speed').value) && !along) $('lp-speed-on').checked = true;
      if (KEYED.includes(v) && current && !songKey(current)) toast(djInfo.get(djId(current)) === false ? 'This song\'s key couldn\'t be found' : 'Finding the song\'s key…');
    }
    applySpeed();
  });
  function paintEng() {
    const v = ptFor(current) && window.PlayerFx ? window.PlayerFx.pitchAlgo : pitchEng, known = PITCH_ENGS.find((x) => x[0] === v);
    if (engSel.value !== v) engSel.value = v;
    // (a song open in Audio Tools has its Formant there)
    $('lp-formant').classList.toggle('hidden', !FORMANT.includes(pitchEng) || !!ptFor(current));
    $('lp-formant').disabled = !$('lp-speed-on').checked || !!along;
    engSel.title = `Pitch engine. ${known ? `${known[1]}: ${known[2]}` : ''}`;
  }
  const semisSet = () => ($('lp-speed-on').checked ? Math.max(-12, Math.min(12, Number($('lp-pitch').value) || 0)) : 0);
  const pitchK = () => 2 ** (semisSet() / 12);
  const sliderRate = () => ($('lp-speed-on').checked ? Math.max(0.5, Math.min(4, 1 + Number($('lp-speed').value) / 100)) : 1);
  function speedRate() { return sliderMode === 'speed' ? sliderRate() : 1; }
  function stretchRate() { return sliderMode === 'stretch' ? sliderRate() : 1; }
  // Audio Tools → Change pitch and tempo: its song plays at its own pitch (semitones) and tempo, each on
  // its own: the tempo by the player (pitch kept), the pitch by the pitch shifter (pitch.js). Without
  // the shifter, like a record (both together). Other songs play as usual.
  const shifterOK = () => !!(window.PlayerFx && window.PlayerFx.canPitch && window.PlayerFx.canPitch());
  let pt = null; // { path, semis, tempo, record }
  const ptFor = (t) => (pt && t && !t.stream && t.path && t.path.toLowerCase() === pt.path.toLowerCase() ? pt : null);
  function applyPt(el, p) {
    const r = 2 ** (p.semis / 12);
    if (window.PlayerFx && window.PlayerFx.useAlgo) window.PlayerFx.useAlgo(el, null); // Audio Tools' engine
    if (window.PlayerFx && window.PlayerFx.timeShape) window.PlayerFx.timeShape(el, p.rt || null);
    if (window.PlayerFx && window.PlayerFx.slices) window.PlayerFx.slices(el, p.sl || null);
    const on = !!(window.PlayerFx && window.PlayerFx.pitchOn && window.PlayerFx.pitchOn(el));
    // Once on, it stays on while you drag through 0 (at 1 it changes nothing): no switching back and forth.
    const full = (p.record ? 1 : r) * pitchK(); // (with the slider's Pitch)
    const shift = shifterOK() && (away(full) || (!p.record && (away(r) || on || !!p.force)));
    if (shift !== on && window.PlayerFx && window.PlayerFx.pitch) window.PlayerFx.pitch(el, shift ? full : null, { dip: !el.paused });
    else if (shift) window.PlayerFx.pitch(el, full);
    if (p.record || (away(r) && !shift)) { el.preservesPitch = false; el.playbackRate = r; return; }
    el.preservesPitch = true;
    el.playbackRate = p.tempo;
  }
  function applySpeed() {
    const p = ptFor(current);
    if (p && !mix) { applyPt(audio, p); paintSpeed(); return; }
    if (window.PlayerFx && window.PlayerFx.timeShape) window.PlayerFx.timeShape(audio, null);
    if (window.PlayerFx && window.PlayerFx.slices) window.PlayerFx.slices(audio, null);
    // During a DJ mix the new song follows Speed (× its match); the old one stays where it was.
    if (mix && mix.el === audio) { mix.rate = speedRate(); mix.target = speedRate(); setRate(audio, mix.rate); } else setRate(audio, speedRate());
    paintSpeed();
  }
  function paintSpeed() {
    const on = $('lp-speed-on').checked;
    const pct = Number($('lp-speed').value);
    const semis = on ? 12 * Math.log2(speedRate()) : 0;
    const st = Math.abs(semis - Math.round(semis)) < 0.02 && Math.round(semis) ? ` · ${semis > 0 ? '+' : ''}${Math.round(semis)} st` : '';
    const as = sliderAs(), isSt = sliderMode === 'stretch', n = semisSet();
    const semi = n ? `${n > 0 ? '+' : '−'}${Math.abs(n)}` : '';
    if (!$('lp-speed-v').querySelector('input')) $('lp-speed-v').textContent = pitchView ? `${semi ? `${semi} ${FORMANT.includes(pitchEng) && !ptFor(current) ? 'st' : `semitone${Math.abs(n) === 1 ? '' : 's'}`}` : on && KEYED.includes(pitchEng) && !ptFor(current) && songKey(current) ? songKey(current).name : 'as it is'}${on && pct ? ` · ${Math.round((100 + pct) * 10) / 10}%` : ''}`
      : `${on ? Math.round((100 + pct) * 10) / 10 : 100}%${isSt ? '' : st}${semi ? ` · pitch ${semi}` : ''}`; // (and the other one's, when it's doing something)
    if (formantShown && pitchView && !$('lp-speed-v').querySelector('input')) { const f = Number($('lp-formant').value); $('lp-speed-v').textContent = `${f > 0 ? '+' : f < 0 ? '−' : ''}${Math.abs(f)} st`; }
    $('lp-speed-v').title = pitchView ? 'Double-click to type it, in semitones' : 'Double-click to type the speed';
    // The label: what the slider sets.
    const lab = $('lp-speed-on').closest('label');
    const tn = lab && [...lab.childNodes].find((x) => x.nodeType === 3 && x.textContent.trim());
    if (tn) tn.textContent = ` ${{ speed: 'Speed', stretch: 'Stretch', pitch: 'Pitch' }[as]} `;
    if (lab) lab.classList.toggle('stretch', as === 'stretch');
    const box = $('lp-speed').parentElement;
    box.classList.toggle('as-pitch', pitchView);
    paintEng();
    $('lp-speed').title = isSt ? 'Stretch: faster or slower, the pitch kept. Scroll in semitone steps; right-click: Pitch · double-click: 100%' : 'Speed: like a record (faster is higher). Scroll for one semitone; right-click: Stretch · double-click: 100%';
    $('lp-speed').disabled = !on || !!along; // (listening along: the host's)
    $('lp-pitch').disabled = !on || !!along;
    // The song's tempo and key under the cover follow it, however Speed was set (slider, double-click,
    // typed, scrolled, a glide).
    try { djPaint(); } catch { /* not set up yet (at start) */ }
  }
  // Speed is kept between runs (on / off and the slider).
  const SPEED_KEY = 'nabbit.lpSpeed';
  // The play bar's right side is as wide as its buttons need: its width (--rw) keeps the song's name on
  // the left as wide, so the buttons in the middle stay centred. When the bar gets too narrow for all
  // right-side icons + a usable waveform bar, secondary icons collapse into the ⋯ overflow menu.
  {
    const bar = $('lp-bar'), right = bar && bar.querySelector('.lp-bar-right'), sec = $('lp-bar-sec'), moreBtn = $('lp-more');
    let fullRightW = 394;
    const closeMore = () => {
      if (!sec || !sec.classList.contains('open')) return;
      sec.classList.remove('open');
      sec.style.right = '';
      sec.style.bottom = '';
      if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
    };
    const fitBar = () => {
      if (!bar || !right) return;
      const w = Math.floor(bar.getBoundingClientRect().width);
      if (!w) return;
      const spEl = bar.querySelector('.lp-speed.in-bar');
      const speedW = spEl ? Math.ceil(spEl.getBoundingClientRect().width) : 0;
      const need = 540 + fullRightW + speedW;
      const isMore = bar.classList.contains('is-more') ? w < need + 16 : w < need;
      if (isMore !== bar.classList.contains('is-more')) {
        bar.classList.toggle('is-more', isMore);
        if (!isMore) closeMore();
      }
    };
    if (bar && right && window.ResizeObserver) {
      new ResizeObserver(() => {
        const rw = Math.ceil(right.getBoundingClientRect().width);
        if (rw > 0) {
          bar.style.setProperty('--rw', `${rw}px`);
          if (!bar.classList.contains('is-more')) fullRightW = rw;
        }
      }).observe(right);
      new ResizeObserver(fitBar).observe(bar);
    }
    if (moreBtn && sec) {
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (sec.classList.contains('open')) { closeMore(); return; }
        sec.classList.add('open');
        const r = moreBtn.getBoundingClientRect();
        sec.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
        sec.style.bottom = `${window.innerHeight - r.top + 8}px`;
        moreBtn.setAttribute('aria-expanded', 'true');
      });
      sec.addEventListener('click', (e) => {
        if (sec.classList.contains('open') && e.target.closest('button')) setTimeout(closeMore, 0);
      });
      document.addEventListener('mousedown', (e) => { if (sec.classList.contains('open') && !e.target.closest('#lp-bar-sec, #lp-more')) closeMore(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sec.classList.contains('open')) { e.stopPropagation(); closeMore(); moreBtn.focus(); } }, true);
    }
    // Full-screen lyrics and the visualizer (the play bar moved into them, .in-fsl): the speed slider goes
    // onto the play bar, before its buttons (the Now playing panel it lives in isn't shown there), and back.
    const sp = document.querySelector('#lp-now .lp-speed');
    if (bar && sp) {
      const home = { parent: sp.parentElement, next: sp.nextSibling };
      const place = () => {
        const inFs = bar.classList.contains('in-fsl');
        if (inFs && sp.parentElement !== bar) { bar.insertBefore(sp, bar.querySelector('.lp-bar-right')); sp.classList.add('in-bar'); fitBar(); }
        else if (!inFs && sp.parentElement === bar) { home.parent.insertBefore(sp, home.next); sp.classList.remove('in-bar'); fitBar(); }
      };
      new MutationObserver(place).observe(bar, { attributes: true, attributeFilter: ['class'] });
    }
  }
  const saveSpeed = () => { try { localStorage.setItem(SPEED_KEY, JSON.stringify({ on: $('lp-speed-on').checked, v: Number($('lp-speed').value), mode: sliderMode, semis: Number($('lp-pitch').value), pitch: pitchView, formant: Number($('lp-formant').value) })); } catch { /* none */ } };
  try {
    const sv = JSON.parse(localStorage.getItem(SPEED_KEY) || 'null');
    if (sv) { $('lp-speed-on').checked = !!sv.on; $('lp-speed').value = String(Number(sv.v) || 0); if (sv.mode === 'stretch') sliderMode = 'stretch'; $('lp-pitch').value = String(Number(sv.semis) || 0); $('lp-formant').value = String(Number(sv.formant) || 0); pitchView = !!sv.pitch; }
  } catch { /* defaults */ }
  $('lp-pitch').addEventListener('input', () => { applySpeed(); saveSpeed(); });
  $('lp-pitch').addEventListener('dblclick', () => { if (!held()) setSemis(0); });
  // Formant: its amount shows in the value's place while you move it.
  function setFormant(v) {
    $('lp-formant').value = String(v);
    clearTimeout(formantShown);
    formantShown = setTimeout(() => { formantShown = 0; paintSpeed(); }, 1200);
    applySpeed();
    saveSpeed();
  }
  $('lp-formant').addEventListener('input', () => setFormant($('lp-formant').value));
  $('lp-formant').addEventListener('dblclick', (e) => { e.stopPropagation(); if (!held()) setFormant(0); });
  $('lp-formant').addEventListener('click', (e) => e.stopPropagation());
  $('lp-formant').addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); if (!held() && !$('lp-formant').disabled) setFormant(Number($('lp-formant').value) + (e.deltaY < 0 ? 1 : -1)); }, { passive: false });
  // Right-click the slider (or the % above it): Speed → Stretch → Pitch.
  // (anywhere on it, off too)
  $('lp-speed').parentElement.addEventListener('contextmenu', (e) => { if (e.target.closest('.lp-speed-in')) return; e.preventDefault(); e.stopPropagation(); if (!held()) switchSlider(); });
  // Double-click the % to type it exactly (50–400 %; Enter sets it, Esc or clicking away leaves it).
  // (A click on the % doesn't switch Speed on and off: the double-click is for typing.)
  $('lp-speed-v').addEventListener('click', (e) => e.preventDefault());
  $('lp-speed-v').addEventListener('dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (held()) return;
    const v = $('lp-speed-v');
    if (v.querySelector('input')) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'lp-speed-in';
    inp.inputMode = 'decimal';
    inp.value = String(pitchView ? semisSet() : Math.round(sliderRate() * 1000) / 10);
    inp.setAttribute('aria-label', pitchView ? 'Pitch in semitones' : 'Speed in percent');
    v.textContent = '';
    v.append(inp, pitchView ? ' st' : '%');
    inp.focus();
    inp.select();
    let done = false;
    const finish = (set) => {
      if (done) return;
      done = true;
      const n = Number(String(inp.value).replace(',', '.').replace('−', '-').replace(/[^\d.-]/g, ''));
      inp.remove();
      if (set && pitchView) { if (Number.isFinite(n)) setSemis(n); } else if (set && n > 0) {
        cancelAnimationFrame(speedGlide);
        $('lp-speed-on').checked = true;
        $('lp-speed').value = String(Math.round((Math.max(50, Math.min(400, n)) - 100) * 10) / 10);
        applySpeed();
        saveSpeed();
      }
      paintSpeed();
    };
    inp.addEventListener('keydown', (k) => {
      k.stopPropagation();
      if (k.key === 'Enter') { k.preventDefault(); finish(true); } else if (k.key === 'Escape') { k.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(false));
    // (the label around it would toggle Speed on a click)
    inp.addEventListener('click', (c) => { c.preventDefault(); c.stopPropagation(); });
  });
  // Moving Speed yourself stops a glide (and the next mix starts from where you left it).
  for (const ev of ['change', 'input', 'dblclick']) for (const id of ['lp-speed-on', 'lp-speed']) $(id).addEventListener(ev, () => cancelAnimationFrame(speedGlide));
  $('lp-speed-on').addEventListener('change', () => applySpeed());
  for (const ev of ['change', 'input']) for (const id of ['lp-speed-on', 'lp-speed']) $(id).addEventListener(ev, () => djPaint());
  $('lp-speed').addEventListener('input', () => applySpeed());
  $('lp-speed').addEventListener('dblclick', () => { if (held()) return; $('lp-speed').value = '0'; applySpeed(); saveSpeed(); });
  for (const ev of ['change', 'input']) for (const id of ['lp-speed-on', 'lp-speed']) $(id).addEventListener(ev, saveSpeed);
  // Scroll on the speed slider: one semitone (100 cents) up or down; switches speed on.
  const SEMI = 2 ** (1 / 12);
  function onSpeedWheel(e) {
    e.preventDefault();
    if (held()) return;
    if (pitchView) { const now = semisSet(); cancelAnimationFrame(speedGlide); setSemis(e.deltaY < 0 ? Math.floor(now + 0.03) + 1 : Math.ceil(now - 0.03) - 1); return; }
    // From the speed you hear (100 % when Speed is off) to the next whole semitone up or down: from
    // 110 % (+1.65) that's +2 up or +1 down; from a whole semitone, one more or one less.
    // (Stretch: the same steps, the pitch kept)
    const now = 12 * Math.log2(sliderRate());
    const semis = e.deltaY < 0 ? Math.floor(now + 0.03) + 1 : Math.ceil(now - 0.03) - 1;
    const next = Math.max(0.5, Math.min(4, SEMI ** semis));
    $('lp-speed').value = String(Math.round((next - 1) * 1000) / 10);
    $('lp-speed-on').checked = true;
    cancelAnimationFrame(speedGlide);
    applySpeed();
    saveSpeed();
    djPaint();
  }
  $('lp-speed').addEventListener('wheel', onSpeedWheel, { passive: false });
  document.querySelector('.lp-speed').addEventListener('wheel', (e) => { if (e.target !== $('lp-speed')) onSpeedWheel(e); }, { passive: false });
  applySpeed();

  // ---------- Now playing ----------
  function markPlaying() {
    const list = $('lp-list');
    for (const r of list.querySelectorAll('.lp-tr.now')) r.classList.remove('now');
    if (current && current.path) { const r = list.querySelector(`.lp-tr[data-path="${CSS.escape(current.path)}"]`); if (r) r.classList.add('now'); }
  }
  function paintBar() {
    mediaSync();
    const on = guest ? guest.playing() : !audio.paused || vinylHold; // (a hand on the vinyl: still playing, as far as you're concerned)
    $('lp-bar').classList.toggle('playing', on);
    $('lp-bar').classList.toggle('guest', !!guest);
    // Something's playing: the bars on the Player switch move.
    document.body.classList.toggle('lp-playing', on && (!!current || !!guest));
    $('mode-eq').title = on ? `Playing: ${guest ? guest.title : current ? current.title : ''}` : '';
    $('lp-play').setAttribute('aria-label', on ? 'Pause' : 'Play');
    $('lp-play').title = on ? 'Pause (Space)' : 'Play (Space)';
    // Lists elsewhere mark the file that's playing (the Toolbox's ▶ buttons).
    const key = `${current && !current.stream ? current.path : ''}|${on && !guest}`;
    if (key !== paintBar.told) { paintBar.told = key; document.dispatchEvent(new CustomEvent('nabbit-now', { detail: { path: current && !current.stream ? current.path : null, playing: on && !guest } })); }
  }
  function heart(btn, t) {
    // A streamed song: loved in loves.js (by artist and title).
    if (t.stream) {
      const on = !!(window.Loves && window.Loves.has(t));
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.onclick = () => { if (window.Loves) window.Loves.toggle(t); };
      return;
    }
    btn.classList.toggle('on', !!t.loved);
    btn.setAttribute('aria-pressed', String(!!t.loved));
    btn.onclick = () => rate(t, { loved: !t.loved });
  }
  // 👎: disliked from now on (blocks.js): the song playing is skipped at once, with a note.
  function dislikeBtn(btn, t) {
    if (!btn) return;
    const on = !!(window.Blocks && window.Blocks.disliked(t));
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = on ? 'Disliked: click to undo' : 'Dislike: skipped from now on, and never picked for you';
    btn.onclick = () => dislikeSong(t, !on);
  }
  function dislikeSong(t, on) {
    if (!window.Blocks || !t) return;
    window.Blocks.dislike(t, on);
    if (on && window.Loves && window.Loves.has(t)) window.Loves.set(t, false);
    if (on && !t.stream && t.loved) rate(t, { loved: false });
    if (on) { toast(`Disliked “${t.title}”: it won't play again (Settings → Disliked & blocked to undo)`); if (t === current) next(); }
  }
  function blockArtist(name, on) {
    if (!window.Blocks || !name) return;
    window.Blocks.block(name, on);
    if (on) { toast(`Blocked ${name}: their songs are skipped and hidden (Settings → Disliked & blocked to undo)`); if (current && hidden(current)) next(); }
    else toast(`Unblocked ${name}`);
  }
  if (window.AiTags) window.AiTags.on(() => { dropHidden(); if (mode === 'player') renderList(); paintNow(); paintUpNext(); });
  if (window.Blocks) window.Blocks.on(() => { dropHidden(); if (current) for (const id of ['lp-np-dis', 'lp-bar-dis']) dislikeBtn($(id), current); });
  // A streamed song loved or not (anywhere): the playing song's ♥ follows.
  if (window.Loves) window.Loves.on(() => { if (current && current.stream) for (const id of ['lp-np-heart', 'lp-bar-heart']) heart($(id), current); });
  // An artist's name opens their YouTube Music page (in the Music Downloader).
  // Several artists ("A; B; C"): one link each.
  function artistLinks(names) {
    const f = document.createDocumentFragment();
    Core.splitArtists(names).forEach((n, i) => { if (i) f.append(document.createTextNode('; ')); f.append(artistLink(n)); });
    return f;
  }
  function artistLink(name) {
    const b = el('button', 'lp-artist-link', name);
    b.type = 'button';
    b.dataset.artist = name;
    b.title = `Open ${name} on YouTube Music`;
    return b;
  }
  // A song from the Music Downloader: its artists' own pages (else a search by name).
  function streamArtists(t) {
    const links = t.artistLinks && t.artistLinks.length ? t.artistLinks : null;
    if (!links) return artistLinks(t.artist || '');
    const f = document.createDocumentFragment();
    links.forEach((a, i) => {
      if (i) f.append(document.createTextNode(', '));
      const b = el('button', 'lp-artist-link', a.name);
      b.type = 'button';
      b.dataset.url = a.url || '';
      b.title = `Open ${a.name}'s artist page`;
      // Their page in the YouTube Music (or SoundCloud) tab.
      b.addEventListener('click', (e) => { e.stopPropagation(); if (a.url && window.Sources && window.Sources.openArtist) window.Sources.openArtist(a.url, { title: a.name }); else openArtistPage(a.name); });
      f.append(b);
    });
    return f;
  }
  function goMusic() {
    const tab = document.querySelector('.tab[data-mode="music"]');
    if (tab && !tab.classList.contains('active')) tab.click();
  }
  // By name: YouTube Music's best match, opened in the YouTube Music tab.
  function openArtistPage(name) {
    if (window.Sources && window.Sources.openArtistNamed) { window.Sources.openArtistNamed(String(name).trim()); return; }
    if (!window.nabbitOpenArtist) return;
    setMode('toolbox');
    window.nabbitOpenArtist(String(name).trim());
  }
  // ---------- A guest on the play bar (window.Player.attach) ----------
  function attachGuest(g) {
    if (guest && guest !== g) detachGuest(guest);
    guest = g;
    if (!audio.paused) audio.pause();
    for (const r of document.querySelectorAll('#lp-bar .lp-np-rate')) r.classList.add('hidden');
    $('lp-bar-title').textContent = g.title || 'Untitled';
    $('lp-bar-title').classList.remove('sl-t');
    $('lp-bar-title').title = g.reveal ? 'Show it' : '';
    $('lp-bar-artist').textContent = g.sub || '';
    $('lp-bar-state').classList.remove('hidden', 'err');
    $('lp-bar-state').textContent = g.label || '';
    $('lp-bar-art').style.backgroundImage = '';
    $('lp-bar-art').classList.remove('pic');
    guestVol();
    showBar();
    paintBar(); paintTime(); drawWave(true);
    cancelAnimationFrame(guestRaf);
    const loop = () => { if (guest !== g) return; if (g.playing()) { paintTime(); } guestRaf = requestAnimationFrame(loop); };
    guestRaf = requestAnimationFrame(loop);
  }
  function detachGuest(g) {
    if (!guest || (g && guest !== g)) return;
    const was = guest;
    guest = null;
    cancelAnimationFrame(guestRaf);
    if (was.onDetach) was.onDetach();
    $('lp-bar').classList.remove('guest');
    $('lp-bar-state').textContent = '';
    paintNow();
    showBar();
    drawWave(true);
  }
  // Under the song playing: your plays of it on Last.fm (a streamed one is looked up).
  let playsFor = null;
  function paintPlays(t) {
    const box = $('lp-np-plays');
    if (!box) return;
    playsFor = t;
    if (!t) { box.textContent = ''; return; }
    if (!t.stream) { box.textContent = playsText(t.lfPlays, t.lfLast); return; }
    box.textContent = '';
    if (window.api.lastfmPlaysOf && !cooling(t)) window.api.lastfmPlaysOf(t.artist || '', t.title || '').then((p) => { if (playsFor === t) box.textContent = p ? playsText(p.plays, p.last) : ''; }).catch(() => {});
  }
  function paintNow() {
    if (guest) { paintBar(); return; } // the guest has the bar
    const t = current;
    markPlaying();
    paintBar();
    if (typeof window.markPlaying === 'function') window.markPlaying(); // the ▶ rows in the Music Downloader
    // A streamed song: its ♥ (no stars: those are your files' ratings).
    for (const r of document.querySelectorAll('.lp-np-rate')) r.classList.toggle('hidden', !t);
    for (const id of ['lp-np-stars', 'lp-bar-stars']) { const e = $(id); if (e) e.classList.toggle('hidden', !!(t && t.stream)); }
    if (t && t.stream) for (const id of ['lp-np-heart', 'lp-bar-heart']) heart($(id), t);
    if (t) for (const id of ['lp-np-dis', 'lp-bar-dis']) dislikeBtn($(id), t);
    $('lp-bar-state').classList.toggle('hidden', !(t && t.stream));
    if (!t) {
      $('lp-np-title').textContent = 'Nothing playing';
      $('lp-np-title').classList.remove('sl-t'); $('lp-bar-title').classList.remove('sl-t'); $('lp-np-title').removeAttribute('title');
      $('lp-np-artist').textContent = 'Double-click a song to play it.';
      $('lp-bar-title').textContent = '—';
      $('lp-bar-artist').textContent = '';
      $('lp-np-fmt').textContent = '';
      $('lp-bar-state').textContent = '';
      $('lp-next-name').textContent = '';
      $('lp-lyrics').textContent = '';
      $('lp-lyr-src').textContent = '';
      $('lp-upnext').textContent = '';
      for (const id of ['lp-cover', 'lp-bar-art', 'lp-np-thumb']) { $(id).style.backgroundImage = ''; $(id).classList.remove('pic'); }
      $('lp-cover-t').textContent = '';
      loadPics(null);
      paintTime();
      return;
    }
    const who = () => (t.stream ? streamArtists(t) : artistLinks(t.artist));
    $('lp-np-title').textContent = t.title || 'Unknown title';
    if (window.SongLinks) { window.SongLinks.bind($('lp-np-title'), t, null); window.SongLinks.bind($('lp-bar-title'), t, null); }
    $('lp-np-title').title = t.album ? `Go to ${t.album}` : 'Go to its album';
    $('lp-np-title').classList.add('sl-t');
    $('lp-bar-title').classList.add('sl-t');
    $('lp-np-artist').textContent = '';
    if (t.artist || t.stream) $('lp-np-artist').append(who());
    $('lp-bar-title').textContent = t.title || 'Unknown title';
    $('lp-bar-title').title = t.album ? `Go to ${t.album}` : 'Go to its album';
    if (window.AiTags) { window.AiTags.mark($('lp-np-title'), t); window.AiTags.mark($('lp-bar-title'), t); }
    $('lp-bar-artist').textContent = '';
    if (t.artist || t.stream) $('lp-bar-artist').append(who());
    // An explicit song: "E" in front of its artist, here and above the cover.
    if (t.explicit && window.ExplicitMark) for (const id of ['lp-np-artist', 'lp-bar-artist']) window.ExplicitMark($(id));
    if (!t.stream) {
      for (const [h, s] of [['lp-np-heart', 'lp-np-stars'], ['lp-bar-heart', 'lp-bar-stars']]) { heart($(h), t); $(s).replaceWith(Object.assign(stars(t), { id: s })); }
      $('lp-np-fmt').textContent = [`${t.codec}${t.rate ? ` ${t.rate / 1000} kHz` : ''}`, t.bits ? `${t.bits}-bit` : '', t.kbps ? `${t.kbps.toLocaleString()}k` : '',
        t.channels === 1 ? 'Mono' : t.channels === 2 ? 'Stereo' : t.channels ? `${t.channels} ch` : '', fmtTime(t.duration)].filter(Boolean).join(', ');
    } else if (!$('lp-np-fmt').textContent) $('lp-np-fmt').textContent = fmtTime(t.duration);
    paintPlays(t);
    for (const [id, cls] of [['lp-cover', 'lp-cover'], ['lp-bar-art', 'lp-bar-art'], ['lp-np-thumb', 'lp-np-thumb']]) {
      const box = $(id);
      box.style.backgroundImage = '';
      box.classList.remove('pic');
      standIn(box, t.album || t.title || ' ');
      if (cls === 'lp-cover') $('lp-cover-t').textContent = t.album || t.title || '';
      // (a cover that arrives after the song changed again isn't put on the next one)
      picOf(t).then((url) => { if (url && current === t) { box.style.backgroundImage = `url("${url}")`; box.classList.add('pic'); } }).catch(() => {});
    }
    paintUpNext();
    loadPics(t);
    paintTime();
    try { djPaint(); } catch { /* DJ mode isn't set up yet */ }
  }
  // The album's name above the cover takes you to the album: yours in the library (scrolled to it,
  // showing all music if the current view hides it), a streamed one in the Music Downloader.
  // focus: the song picked out in it (its title was clicked). A streamed song's album opens in its tab
  // (song-links.js).
  function goToAlbum(t, focus = false) {
    if (!t) return;
    if (t.stream) { if (window.SongLinks) window.SongLinks.goAlbum(t, focus); return; }
    t = tracks.find((x) => x.path === t.path) || t;
    setMode('player');
    if (window.Sources && window.Sources.get() !== 'local') window.Sources.set('local');
    // Grouped by album (a playlist isn't): all your music, when the view hides it or isn't by album.
    if (!shown.includes(t) || view.kind === 'playlist' || view.kind === 'played') { $('lib-q').value = ''; view = { kind: 'all', artist: null }; render(); navView(); }
    const i = albums.findIndex((a) => a.tracks.includes(t));
    const sec = i >= 0 ? $('lp-list').querySelectorAll('section.lp-album')[i] : null;
    if (!sec) return;
    const row = focus ? sec.querySelector(`.lp-tr[data-path="${CSS.escape(t.path)}"]`) : null;
    const flash = row || sec;
    if (row) {
      for (const o of $('lp-list').querySelectorAll('.lp-tr.sel')) o.classList.remove('sel');
      row.classList.add('sel');
      sec.scrollIntoView({ block: 'start' });
      const r = row.getBoundingClientRect(), box = $('lp-list').getBoundingClientRect();
      if (r.bottom > box.bottom - 20) row.scrollIntoView({ block: 'center' });
      row.focus({ preventScroll: true });
    } else sec.scrollIntoView({ block: 'start' });
    flash.classList.remove('flash');
    void flash.offsetWidth;
    flash.classList.add('flash');
    if (window.Nav && window.Nav.cancelScroll) window.Nav.cancelScroll(); // here, not where the view was left
  }
  // The song playing: its title (to its album, picked out) and its menu (right-click) on the title,
  // the cover and the album's name, here and on the play bar.
  for (const id of ['lp-np-title', 'lp-bar-title']) $(id).classList.add('sl-t');
  for (const id of ['lp-np-title', 'lp-bar-title', 'lp-cover', 'lp-np-thumb', 'lp-next-name', 'lp-bar-art']) {
    $(id).addEventListener('contextmenu', (e) => {
      if (!current || guest || e.target.closest('.lp-swaplist, .lp-swapinfo, .lp-ytinfo, video.lp-ytv')) return;
      e.preventDefault();
      e.stopPropagation();
      if (window.SongLinks) window.SongLinks.menu(current, e.clientX, e.clientY, queue);
    });
  }
  // The canvas (the loop behind the top of the panel) lets clicks through: right-clicking on it (not on
  // a control above it) gives the same menu.
  $('lp-now').addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented || !current || guest || !$('lp-now').classList.contains('looping')) return;
    if (e.target.closest('button, input, select, textarea, a, label, .lp-ctx')) return;
    const r = document.querySelector('#lp-now .lp-loopbg').getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) return;
    e.preventDefault();
    if (window.SongLinks) window.SongLinks.menu(current, e.clientX, e.clientY, queue);
  });
  $('lp-next-name').setAttribute('role', 'link');
  $('lp-next-name').addEventListener('click', () => { if ($('lp-next-name').classList.contains('go')) goToAlbum(current); });
  $('lp-next-name').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && $('lp-next-name').classList.contains('go')) { e.preventDefault(); goToAlbum(current); } });
  // Clicking the play bar's song: a streamed one opens in the Music Downloader; yours, in the Player.
  $('lp-bar-title').addEventListener('click', () => {
    if (guest) { if (guest.reveal) guest.reveal(); return; }
    const t = current;
    if (!t) return;
    if (!t.stream) { setMode('player'); return; }
    setMode('toolbox');
    goMusic();
    if (typeof musicOpen === 'function') { try { muReturn = null; } catch { /* not there */ } musicOpen(t.url, t, false); }
  });
  $('lp-bar-art').addEventListener('click', () => { if (guest) { if (guest.reveal) guest.reveal(); } else if (current) setMode('player'); });
  // Drag the playing song (its cover or title) out of the play bar: the file, into a folder or another app.
  for (const id of ['lp-bar-art', 'lp-bar-title']) {
    const d = $(id);
    d.draggable = true;
    d.addEventListener('dragstart', async (e) => {
      e.preventDefault();
      if (!current || current.stream || !current.path) return;
      const t = current;
      const cover = await coverOf(t.path).catch(() => null);
      if (current === t) window.api.libDrag(t.path, cover);
    });
  }
  $('lp-bar-art').title = 'Show it in the Player (lyrics, up next)';
  // A song's picture: your file's cover, or the site's thumbnail.
  // A streamed song: its picture kept on this PC once it's whole (offline too), else the site's.
  const picOf = (t) => (t.stream ? Promise.resolve(t.art || t.thumbnail || null) : coverOf(t.path));
  // ---------- A song's other pictures ----------
  // Your files can hold several (front and back cover, booklet pages, the disc, the artist … each
  // with a type and maybe a description), and the album folder can have more images. With more than
  // one, the cover gets ◂ ▸ and a "2 / 4 · Back Cover" label; double-click opens them all, big.
  let pics = { path: null, list: [], i: 0 };
  const picUrls = new Map(); // path|ref|size → data URL (this session)
  // A new cover (src/cover-finder.js): every cached cover goes (a folder's cover.jpg changes the
  // album's other songs too), and what's showing is painted again.
  if (window.api.onCoverChanged) window.api.onCoverChanged(() => {
    covers.clear(); thumbs.clear(); picUrls.clear();
    pics = { path: null, list: [], i: 0 };
    for (const b of document.querySelectorAll('#lp-list [data-path]')) { b.style.backgroundImage = ''; b.classList.remove('pic'); paintCover(b, b.dataset.path); }
    if (current) paintNow();
  });
  async function picUrl(p, ref, size) {
    const k = `${p}|${ref}|${size}`;
    if (!picUrls.has(k)) { picUrls.set(k, window.api.libPicture(p, ref, size).catch(() => null)); if (picUrls.size > 200) picUrls.delete(picUrls.keys().next().value); }
    return picUrls.get(k);
  }
  async function loadPics(t) {
    if (!t || t.stream || !window.api.libPictures) { pics = { path: null, list: [], i: 0 }; paintPics(); return; }
    if (pics.path === t.path) { paintPics(); return; }
    pics = { path: t.path, list: [], i: 0 };
    $('lp-cover').classList.remove('alt-pic', 'pics-on');
    paintPics();
    const list = await window.api.libPictures(t.path).catch(() => []);
    if (!current || current.path !== t.path) return;
    pics = { path: t.path, list: Array.isArray(list) ? list : [], i: 0 };
    paintPics();
  }
  function picLabel(x, i, n) { return `${i + 1} / ${n} · ${x.type}`; }
  function paintPics() {
    const cov = $('lp-cover');
    let ui = cov.querySelector('.lp-pics');
    const n = pics.list.length;
    if (n < 2) { if (ui) ui.remove(); cov.classList.remove('alt-pic', 'pics-on'); return; }
    if (!ui) {
      ui = el('div', 'lp-pics');
      const b = (cls, label, d) => { const x = el('button', `lp-pics-b ${cls}`); x.type = 'button'; x.title = label; x.setAttribute('aria-label', label); x.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return x; };
      const prev = b('prev', 'Previous picture', 'M15 5l-7 7 7 7'), next = b('next', 'Next picture', 'M9 5l7 7-7 7');
      prev.addEventListener('click', (e) => { e.stopPropagation(); showPic(pics.i - 1); });
      next.addEventListener('click', (e) => { e.stopPropagation(); showPic(pics.i + 1); });
      for (const x of [prev, next]) x.addEventListener('dblclick', (e) => e.stopPropagation());
      const tag = el('button', 'lp-pics-tag');
      tag.type = 'button';
      tag.title = 'See them all, big';
      tag.addEventListener('click', (e) => { e.stopPropagation(); showFullCover(); });
      ui.append(prev, next, tag);
      cov.append(ui);
    }
    const x = pics.list[pics.i];
    const tag = ui.querySelector('.lp-pics-tag');
    tag.textContent = picLabel(x, pics.i, n);
    tag.title = `${x.desc ? `${x.desc}\n` : ''}See them all, big`;
  }
  async function showPic(i) {
    const n = pics.list.length;
    if (n < 2 || !current) return;
    pics.i = ((i % n) + n) % n;
    paintPics();
    const cov = $('lp-cover'), want = pics.i, p = pics.path;
    if (want === 0) { cov.classList.remove('alt-pic'); paintPic(cov, current); return; }
    const url = await picUrl(p, pics.list[want].ref, 600);
    if (pics.path !== p || pics.i !== want) return;
    if (url) { cov.style.backgroundImage = `url("${url}")`; cov.classList.add('pic', 'alt-pic'); }
  }

  async function paintPic(box, t) {
    const url = await picOf(t);
    if (url) { box.style.backgroundImage = `url("${url}")`; box.classList.add('pic'); }
  }
  // Up next: the bar shows the next song and how many are left; the pop-up lists the queue from the
  // playing song on (built only while it's open; covers load as rows scroll into view).
  const UN_MAX = 11; // the playing song and the next 10
  // Up next: drag a song to another place in the queue.
  {
    const ol = $('lp-upnext');
    let dragQ = -1;
    const clear = () => { for (const x of ol.querySelectorAll('.drop-before, .drop-after, .dragging')) x.classList.remove('drop-before', 'drop-after', 'dragging'); };
    ol.addEventListener('dragstart', (e) => {
      const li = e.target.closest && e.target.closest('li[data-qi]');
      if (!li) return;
      dragQ = Number(li.dataset.qi);
      e.dataTransfer.effectAllowed = 'move';
      const t = queue[dragQ];
      // (Also droppable on a playlist in the sidebar, as songs elsewhere are.)
      if (t && !t.stream && t.path) e.dataTransfer.setData('application/x-nabbit-paths', JSON.stringify([t.path]));
      e.dataTransfer.setData('text/plain', t ? t.title || '' : '');
      li.classList.add('dragging');
    });
    ol.addEventListener('dragover', (e) => {
      if (dragQ < 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clear();
      const li = e.target.closest && e.target.closest('li');
      if (!li) return;
      if (li.classList.contains('now')) { const nx = li.nextElementSibling; if (nx && nx.dataset.qi) nx.classList.add('drop-before'); return; }
      if (!li.dataset.qi) return;
      li.classList.add(e.offsetY > li.clientHeight / 2 ? 'drop-after' : 'drop-before');
    });
    ol.addEventListener('dragleave', (e) => { if (!ol.contains(e.relatedTarget)) clear(); });
    ol.addEventListener('drop', (e) => {
      if (dragQ < 0) return;
      e.preventDefault();
      const tgt = ol.querySelector('.drop-before, .drop-after');
      const from = dragQ;
      dragQ = -1;
      if (!tgt) { clear(); return; }
      let to = Number(tgt.dataset.qi) + (tgt.classList.contains('drop-after') ? 1 : 0);
      clear();
      if (!(from > qi) || !queue[from]) return;
      to = Math.max(qi + 1, Math.min(queue.length, to));
      if (to === from || to === from + 1) return;
      rememberQueue(`moving ${queue[from].title}`);
      const [t] = queue.splice(from, 1);
      queue.splice(to > from ? to - 1 : to, 0, t);
      dropPre();
      paintUpNext();
      preloadSoon();
    });
    ol.addEventListener('dragend', () => { dragQ = -1; clear(); });
  }
  const unIO = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { unIO.unobserve(en.target); const t = queue[Number(en.target.dataset.qi)]; if (t) paintPic(en.target, t); }
  }, { root: $('lp-upnext'), rootMargin: '200px' });
  function paintUpNext() {
    // The album, and its year when it's known (yours from its tags; a streamed one once it's looked up).
    const nn = $('lp-next-name');
    nn.textContent = current ? current.album || '' : '';
    const yr = current && current.album && Number(current.year) > 0 ? String(current.year) : '';
    if (yr) nn.append(el('span', 'lp-next-year', ` · ${yr}`));
    const canGo = !!(current && current.album); // a streamed one without a link: found by name (song-links.js)
    $('lp-next-name').classList.toggle('go', canGo);
    $('lp-next-name').tabIndex = canGo ? 0 : -1;
    $('lp-next-name').title = canGo ? `Go to the album "${current.album}"` : current && current.album ? current.album : '';
    const aq = along && alongQ; // (listening along: the host's queue)
    const nx = aq ? alongQ[0] : queue[qi + 1];
    const left = aq ? alongQ.length : current ? Math.max(0, queue.length - qi - 1) : 0;
    $('lp-un-next').textContent = current && stopAfterHere() ? (stopAfter === 'album' ? 'Stops after this album' : 'Stops after this song')
      : nx ? `${nx.title || 'Unknown title'}${nx.artist ? ` · ${nx.artist}` : ''}` : current ? (repeat === 'all' && queue.length ? 'Back to the start' : queueEnd === 'radio' ? 'Songs like this one (radio)' : 'Nothing after this') : '—';
    $('lp-un-n').textContent = left ? `${left.toLocaleString()} song${left === 1 ? '' : 's'}` : '';
    if (!aq && pre && (pre.i !== qi + 1 || pre.t !== queue[qi + 1])) { dropPre(); if (current && !audio.paused) preloadSoon(); }
    $('lp-un-count').textContent = left ? `${left.toLocaleString()} after this` : '';
    if (!$('lp-un-pop').classList.contains('hidden')) paintQueue();
    if (typeof paintQTabs === 'function') try { paintQTabs(); } catch { /* not set up yet */ }
  }
  // As the panel's Up next tab (now-tabs.js) it has room: 50 to start, then 100 more at a time.
  let unMore = 0;
  function paintQueue() {
    const ol = $('lp-upnext');
    const keep = ol.scrollTop;
    unIO.disconnect();
    ol.textContent = '';
    if (!current) { ol.append(el('li', 'lp-un-empty', 'Nothing playing.')); return; }
    // Listening along: the host's queue (to see; the host decides).
    if (along && alongQ) {
      [current, ...alongQ].slice(0, 201).forEach((t, k) => {
        const li = el('li', k === 0 ? 'now' : '');
        const tx = el('span', 'lp-un-tx');
        tx.append(el('b', '', t.title || 'Unknown title'), el('small', '', t.artist || ''));
        li.append(el('span', 'lp-un-i', k === 0 ? '▶' : String(k)), coverBox('lp-mini', t.album || t.title || ' ', k === 0 ? t.path || '' : ''), tx, el('span', 'd', t.duration ? fmtTime(t.duration) : ''));
        li.title = `${along}'s queue`;
        ol.append(li);
      });
      if (!alongQ.length) ol.append(el('li', 'lp-un-empty', `Nothing after this in ${along}'s queue.`));
      ol.scrollTop = keep;
      return;
    }
    const max = $('lp-now').classList.contains('np-tab-next') ? 51 + unMore : UN_MAX;
    const from = Math.max(0, qi), list = queue.slice(from, from + max);
    list.forEach((t, k) => {
      const li = el('li', k === 0 ? 'now' : '');
      const art = coverBox('lp-mini', t.album || t.title || ' ', t.path || '');
      art.dataset.qi = String(from + k);
      unIO.observe(art);
      const tx = el('span', 'lp-un-tx');
      const tb = el('b', '', t.title || 'Unknown title');
      if (window.AiTags) window.AiTags.mark(tb, t);
      tx.append(tb, el('small', '', t.artist || ''));
      li.append(el('span', 'lp-un-i', k === 0 ? '▶' : String(k)), art, tx, el('span', 'd', fmtTime(t.duration)));
      li.title = t.unplayable ? `Couldn't play: ${t.unplayable}` : 'Double-click to play';
      if (window.SongItems) window.SongItems.set(li, t);
      if (t.stream && t.url) li.dataset.playUrl = t.url; else if (t.path) li.dataset.local = '1';
      if (t.unplayable) li.classList.add('bad');
      li.addEventListener('dblclick', () => { if (!held()) start(from + k); });
      if (window.SongLinks) window.SongLinks.bind(li, t, () => queue.filter((x) => x.stream), { menu: true });
      // Dragged to another place in the queue (not above the song playing).
      if (k > 0) { li.draggable = true; li.dataset.qi = String(from + k); }
      // Its edges: out of the queue, or up to play next.
      if (k > 0 && window.RowEdges) window.RowEdges.attach(li, {
        left: { label: 'Remove', title: 'Take it out of the queue', fn: () => { const j = queue.indexOf(t, qi + 1); if (j > qi) { rememberQueue(`removing ${t.title}`); queue.splice(j, 1); if (pre && pre.i === j) dropPre(); paintUpNext(); toast(`Removed ${t.title} · Ctrl+Z to undo`); } } },
        right: k > 1 ? { label: 'Play next', title: 'Play it after this song', fn: () => { const j = queue.indexOf(t, qi + 1); if (j > qi + 1) { rememberQueue(`moving ${t.title}`); queue.splice(j, 1); queue.splice(qi + 1, 0, t); dropPre(); paintUpNext(); preloadSoon(); toast(`Playing next: ${t.title}`); } } } : null,
      });
      ol.append(li);
    });
    const rest = queue.length - from - max;
    if (rest > 0) {
      const li = el('li', 'lp-un-empty');
      if (max > UN_MAX) {
        const b = el('button', 'lp-un-more', `Show ${Math.min(100, rest).toLocaleString()} more (${rest.toLocaleString()} left)`);
        b.type = 'button';
        b.onclick = () => { unMore += 100; paintQueue(); };
        li.append(b);
      } else li.textContent = `… and ${rest.toLocaleString()} more`;
      ol.append(li);
    }
    ol.scrollTop = keep;
  }
  function toggleQueue(open = $('lp-un-pop').classList.contains('hidden')) {
    $('lp-un-pop').classList.toggle('hidden', !open);
    $('lp-un').classList.toggle('open', open);
    $('lp-un-btn').setAttribute('aria-expanded', String(open));
    if (open) { unMore = 0; paintQueue(); $('lp-upnext').scrollTop = 0; }
    else { unIO.disconnect(); $('lp-upnext').textContent = ''; }
  }
  $('lp-un-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleQueue(); });
  $('lp-un-save').addEventListener('click', () => {
    const paths = queue.filter((t) => !t.stream && t.path).map((t) => t.path);
    if (!paths.length) { toast('Only your own songs can go in a playlist.'); return; }
    toggleQueue(false);
    setMode('player');
    newPlaylist(paths);
  });
  // (As the panel's Up next tab, now-tabs.js, it stays: clicking elsewhere or Esc doesn't close it.)
  const queueTab = () => $('lp-now').classList.contains('np-tab-next');
  document.addEventListener('mousedown', (e) => { if (!queueTab() && !$('lp-un-pop').classList.contains('hidden') && !$('lp-un').contains(e.target)) toggleQueue(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !queueTab() && !$('lp-un-pop').classList.contains('hidden')) toggleQueue(false); });
  // Lyrics: the file's tags, else a .lrc beside it, else LRCLIB (online); synced ones follow the song.
  const lyricsOnline = () => { try { return localStorage.getItem('nabbit.lpLrclib') !== '0'; } catch { return true; } };
  let lyricsFor = null;
  async function loadLyrics(t, asked = false) {
    lyricsFor = t;
    const box = $('lp-lyrics');
    box.textContent = '';
    lrc = null;
    paintLyrOff();
    // Data saver: your file's own lyrics (tags, .lrc) as ever; LRCLIB only when you ask.
    const saver = !asked && (window.NabbitLite && window.NabbitLite.dataSaver);
    if (saver && t.stream) { $('lp-lyr-src').textContent = ''; window.NabbitLite.waitNote(box, 'lyrics', () => loadLyrics(t, true)); return; }
    box.append(el('p', 'lp-nolyr', 'Looking for lyrics…'));
    let r = null;
    if (!asked && cooling(t)) {
      if (!t.stream) r = await window.api.libLyrics(t.path, { online: lyricsOnline() && !saver, saved: true }).catch(() => null);
      if (t.stream || (r && r.later)) { r = null; if (!(await settled(t)) || lyricsFor !== t) return; } else if (!r) r = { text: '' };
    }
    if (r) { /* on this PC already */ } else if (t.stream) {
      const f = await window.api.streamLyrics({ title: t.title, artist: t.artist, album: t.album, duration: t.duration }).catch(() => null);
      r = f ? { text: f.synced || f.plain || '', source: 'lrclib', instrumental: !!f.instrumental } : null;
    } else r = await window.api.libLyrics(t.path, { online: lyricsOnline() && !saver }).catch(() => null);
    if (current !== t) return;
    if (saver && !(r && (r.text || r.instrumental)) && lyricsOnline()) { $('lp-lyr-src').textContent = ''; window.NabbitLite.waitNote(box, 'lyrics from LRCLIB', () => loadLyrics(t, true)); return; }
    box.textContent = '';
    $('lp-lyr-src').textContent = r ? { tags: 'from tags', lrc: 'from .lrc', lrclib: 'from LRCLIB' }[r.source] || '' : '';
    if (r && r.instrumental) { box.append(el('p', 'lp-nolyr', 'Instrumental')); return; }
    const text = r && r.text;
    if (!text) { box.append(el('p', 'lp-nolyr', t.stream ? 'No lyrics found on LRCLIB.' : lyricsOnline() ? 'No lyrics found (tags, .lrc file or LRCLIB).' : 'No lyrics in the file or a .lrc beside it.')); return; }
    const synced = Core.parseLrc(text);
    if (synced) {
      const K = window.LyricsKaraoke;
      lrc = synced.map((l) => {
        // The line's words (each its own span, for the karaoke fill), in .lp-ly-t: a translation or
        // romanization (lyrics-extra.js) goes beside it, in .lp-ly-x.
        const p = box.appendChild(el('p', 'lp-ly seek'));
        const tt = el('span', 'lp-ly-t');
        if (K && (l.text || (l.words && l.words.length))) tt.append(K.span(document, l)); else tt.textContent = l.text || '♪';
        p.append(tt);
        p._line = l;
        p.title = `Jump to ${fmtTime(l.t)}`;
        p.dataset.t = String(l.t); // (full-screen lyrics: the karaoke fill runs to the next line's time)
        p.addEventListener('click', () => { if (current === t) { seekTo(l.t + lyrOff()); if (audio.paused) audio.play().catch(() => {}); } });
        return { ...l, el: p };
      });
      lyrAt = -1;
      paintLyrOff();
    } else for (const line of text.split(/\r?\n/)) { const p = el('p', 'lp-ly plain'); p.append(el('span', 'lp-ly-t', line || ' ')); box.append(p); }
    document.dispatchEvent(new CustomEvent('nabbit-lyrics', { detail: { t } }));
  }
  let lyrAt = -1;
  // ---------- Lyrics timing, per song ----------
  // Lyrics that run early or late, nudged with − / + (0.1 s a click; hold for more) and kept for that song:
  // + shows each line later, − earlier. { key: seconds } in localStorage (the last 2,000 songs).
  const LYR_OFF = 'nabbit.lyricOffsets';
  let lyrOffs = {};
  try { lyrOffs = JSON.parse(localStorage.getItem(LYR_OFF) || '{}') || {}; } catch { lyrOffs = {}; }
  const lyrKey = (t) => (t ? (t.stream ? (window.Loves ? `s:${window.Loves.keyOf(t)}` : `u:${t.url}`) : `p:${String(t.path || '').toLowerCase()}`) : '');
  const lyrOff = () => (current && Number(lyrOffs[lyrKey(current)])) || 0;
  // The time the lyrics follow: what's heard (effects run a little behind the player's clock), moved
  // by the song's own offset.
  const lyrClock = () => audio.currentTime - fxDelay() + 0.15 - lyrOff();
  function setLyrOff(v) {
    const k = lyrKey(current);
    if (!k) return;
    v = Math.round(Math.max(-30, Math.min(30, v)) * 10) / 10;
    if (v) lyrOffs[k] = v; else delete lyrOffs[k];
    const keys = Object.keys(lyrOffs);
    if (keys.length > 2000) for (const x of keys.slice(0, keys.length - 2000)) delete lyrOffs[x];
    try { localStorage.setItem(LYR_OFF, JSON.stringify(lyrOffs)); } catch { /* not kept */ }
    lyrAt = -2; // (lit again at once)
    syncLyrics();
    paintLyrOff();
    document.dispatchEvent(new CustomEvent('nabbit-lyric-offset', { detail: { offset: v } }));
  }
  const offText = (v) => (v ? `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} s` : '0.0 s');
  function paintLyrOff() {
    const box = $('lp-lyr-off');
    if (!box) return;
    box.classList.toggle('hidden', !lrc);
    const v = lyrOff();
    box.querySelector('.lo-v').textContent = offText(v);
    box.classList.toggle('moved', !!v);
  }
  // A − / + pair (the panel's, and full-screen lyrics' through Player.lyricOffsetUi): a click is 0.1 s,
  // holding it keeps going; the value in the middle, clicked, goes back to 0.
  function offControl(doc = document) {
    const wrap = doc.createElement('span');
    wrap.className = 'lo';
    wrap.title = 'Lyrics early or late for this song? − shows them earlier, + later (kept for this song). Click the time for 0.';
    const mk = (txt, d) => {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'lo-b'; b.textContent = txt;
      b.setAttribute('aria-label', d > 0 ? 'Lyrics later' : 'Lyrics earlier');
      let hold = 0, rep = 0;
      const stop = () => { clearTimeout(hold); clearInterval(rep); };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); setLyrOff(lyrOff() + d); hold = setTimeout(() => { rep = setInterval(() => setLyrOff(lyrOff() + d), 90); }, 400); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });
      return b;
    };
    const v = doc.createElement('button');
    v.type = 'button'; v.className = 'lo-v'; v.textContent = offText(lyrOff());
    v.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setLyrOff(0); });
    wrap.append(mk('−', -0.1), v, mk('+', 0.1));
    // (Kept up to date wherever it's shown; gone once it's off the page.)
    const upd = () => { if (!wrap.isConnected && doc !== document) { document.removeEventListener('nabbit-lyric-offset', upd); return; } v.textContent = offText(lyrOff()); };
    document.addEventListener('nabbit-lyric-offset', upd);
    document.addEventListener('nabbit-lyrics', upd);
    return wrap;
  }
  {
    const sec = $('lp-sec-lyrics');
    if (sec) {
      const bar = el('div', 'lp-lyr-off hidden');
      bar.id = 'lp-lyr-off';
      bar.append(el('span', 'lo-l', 'Timing'), offControl());
      sec.insertBefore(bar, $('lp-lyrics'));
    }
  }
  // The line being sung fills word by word (lyrics-karaoke.js), a frame at a time while the song plays
  // and the lyrics show; with Reduce effects, the whole line lights at once.
  let kRaf = 0;
  function karaokeRun() {
    if (kRaf) return;
    const K = window.LyricsKaraoke;
    if (!K) return;
    const tick = () => {
      kRaf = 0;
      if (!lrc || lyrAt < 0 || !lrc[lyrAt] || mode !== 'player') return;
      const l = lrc[lyrAt], p = l.el;
      if (window.NabbitLite && window.NabbitLite.reduceFx) { K.fill(p, 1); return; }
      const next = lrc.slice(lyrAt + 1).find((x) => x.t > l.t);
      K.fill(p, K.progress(l, lyrClock(), next ? next.t : NaN));
      if (!audio.paused && !document.hidden) kRaf = requestAnimationFrame(tick);
    };
    kRaf = requestAnimationFrame(tick);
  }
  onMedia('playing', karaokeRun);
  onMedia('seeked', karaokeRun);
  function syncLyrics() {
    if (!lrc || mode !== 'player') return; // hidden in the Toolbox: catches up when you come back
    // What's heard (a little behind the player's clock while effects run: player-fx.js), and the song's offset.
    const t = lyrClock();
    let i = -1;
    for (let k = 0; k < lrc.length && lrc[k].t <= t; k++) i = k;
    if (i === lyrAt) return;
    if (lyrAt === -2) for (const l of lrc) if (l.el.classList.contains('on')) { l.el.classList.remove('on'); if (window.LyricsKaraoke) window.LyricsKaraoke.fill(l.el, -1); }
    if (lyrAt >= 0 && lrc[lyrAt]) { lrc[lyrAt].el.classList.remove('on'); if (window.LyricsKaraoke) window.LyricsKaraoke.fill(lrc[lyrAt].el, -1); }
    lyrAt = i;
    karaokeRun();
    if (i >= 0) {
      lrc[i].el.classList.add('on');
      const box = $('lp-lyrics');
      box.scrollTo({ top: lrc[i].el.offsetTop - box.offsetTop - box.clientHeight / 2 + 12, behavior: 'smooth' });
    }
  }

  // ---------- For the Music Downloader (renderer.js) and other tools ----------
  // items: { url, title, artist, artistLinks, album, albumUrl, thumbnail, duration }.
  window.Player = {
    /** Plays item, with list (the songs around it) as the queue. */
    async play(item, list = null, index = null) {
      if (held()) return;
      let items = (list && list.length ? list : [item]).filter((x) => x && x.url).map((x) => ({ ...x, stream: true, playable: true }));
      if (!items.length) return;
      let i = index != null ? index : Math.max(0, items.findIndex((x) => x.url === item.url));
      // Songs you have as files play from your library instead (Settings → Streaming).
      if (preferLocal) { if (!loaded) await load(); items = items.map((x) => ownCopy(x) || x); }
      base = items;
      [queue, i] = order(base, Math.min(i, items.length - 1));
      start(i);
    },
    /** To the Music Downloader (Toolbox), then fn (e.g. opening an artist's page there). */
    toMusic(fn) { setMode('toolbox'); if (typeof goMusic === 'function') goMusic(); if (fn) fn(); },
    /** To Player mode. */
    toPlayer() { if (mode !== 'player') setMode('player'); },
    /** To the Toolbox. */
    toToolbox() { if (mode !== 'toolbox') setMode('toolbox'); },
    /** The streamed song playing (null for your own files). */
    get nowPlaying() { return current && current.stream ? current : null; },
    /** The song playing (yours or streamed), or null; and its cover (a data: or https: URL, or null). */
    get current() { return current || null; },
    // A song's cover (a data: or https: URL, or null): t a song (yours or streamed), or a file's path.
    // (There were two of these, the second, for paths, quietly replacing this one: a song given to it
    // found nothing, so the visualizer's and the mini library's covers were missing.)
    cover: (t) => (!t ? Promise.resolve(null) : typeof t === 'string' ? coverOf(t) : picOf(t)),
    /** Pauses the music (another tool is about to play something). */
    pause() { if (!audio.paused) audio.pause(); },
    /** Another tool playing through the play bar (Mastering): g = { title, sub, wave (PC.waveShape),
     *  duration(), time(), playing(), toggle(), pause(), seek(sec), volume(gain), reveal() }. The music
     *  pauses; the bar's play, position, volume and title then work the guest, until the player plays
     *  a song again (or the bar's ✕). → update(), to call when the guest's state changes. */
    attach(g) { attachGuest(g); return () => { if (guest === g) { paintBar(); paintTime(); } }; },
    detach(g) { detachGuest(g); },
    /** The bar's volume (0..1, squared like the player's). */
    get volume() { const v = Number($('lp-vol').value) / 100; return audio.muted ? 0 : v * v; },
    get muted() { return !!audio.muted; },
    /** Where the song is as you hear it (seconds), as the lyrics follow it. */
    get lyricTime() { return lyrClock(); },
    /** The lyrics' − / + timing control, for full-screen lyrics (in its own document when popped out). */
    lyricOffsetUi(doc) { return offControl(doc); },
    /** The song's place and length (seconds), and moving it (full-screen lyrics' player). */
    get playTime() { return audio.currentTime || 0; },
    get duration() { return Number.isFinite(audio.duration) ? audio.duration : (current && current.duration) || 0; },
    /** Audio Tools' pitch and tempo for one file (null: none): { path, semis, tempo, record }. Applies at once if it's playing. */
    pitchTempo(p) {
      // force: the shifter on even at the same pitch (formants moved, a chord, the robot).
      // rt: the time shaper, live: { shape: { points, curves, cycle, steps }, bpm, offset }.
      // sl: slice stretch / slice map, live: { key, pcm, cuts, mode } (PlayerFx.slices).
      pt = p && p.path ? { path: p.path, semis: Number(p.semis) || 0, tempo: Math.max(0.25, Math.min(4, Number(p.tempo) || 1)), record: !!p.record, force: !!p.force, rt: p.rt || null, sl: p.sl && p.sl.pcm ? p.sl : null } : null;
      if (current && !current.stream) applySpeed();
    },
    /** Play next (next) or add to the queue: files from anywhere. → false if none can play. */
    async queueFiles(paths, next) {
      let list = [];
      try { list = (await window.api.playFilesInfo(paths)).filter((t) => t && t.playable); } catch { /* none */ }
      if (!list.length) return false;
      const lib = new Map(tracks.map((t) => [t.path, t]));
      list = list.map((t) => lib.get(t.path) || t);
      queueSongs(list, next);
      return true;
    },
    /** Streamed songs (like play()'s) after the current one (next) or at the end of the queue. */
    /** Your queues, for an Add to queue ▸ list: [{ name, playing }]. */
    get queueList() { return qs.list.map((q, k) => ({ name: q.name, playing: k === qs.active })); },
    get queueMax() { return QMAX; },
    /** Streamed songs into queue k (the one playing: at the end; -1: a new queue). */
    addItemsToQueue(k, items) { addToQueueAt(k, (items || []).filter((x) => x && x.url).map((x) => (preferLocal && ownCopy(x)) || ({ ...x, stream: true, playable: true }))); },
    /** 👎 a song (from any list), or block / unblock an artist: as the player's own menu does it. */
    dislikeSong(t, on) { dislikeSong(t, on); },
    blockArtist(name, on) { blockArtist(name, on); },
    // For the Discord bot (bot-actions.js): a song by what someone typed, your files first (every word in
    // its title, artist or album; the title counting most), else YouTube Music's first song. → the song
    // ({ ...track } or a stream item) or null.
    async findSong(q) {
      if (!loaded) await load();
      const norm = (x) => String(x || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const words = norm(q).split(' ').filter(Boolean);
      if (!words.length) return null;
      let best = null, bestScore = 0;
      for (const t of tracks) {
        if (!t.playable || t.hasVideo) continue;
        const ti = ` ${norm(t.title)} `, ar = ` ${norm(t.artist)} ${norm(t.albumArtist)} `, al = ` ${norm(t.album)} `;
        let sc = 0, all = true;
        for (const w of words) { const W = ` ${w} `; if (ti.includes(W)) sc += 3; else if (ar.includes(W)) sc += 2; else if (al.includes(W)) sc += 1; else { all = false; break; } }
        if (!all) continue;
        sc -= ti.length / 1000; // (the shorter title, between equals)
        if (sc > bestScore) { bestScore = sc; best = t; }
      }
      if (best) return best;
      try {
        const r = await window.api.musicSearch(String(q).slice(0, 200), 'songs', 'ytmusic');
        const it = (r || []).find((x) => x && x.url && !(window.Blocks && window.Blocks.hides({ ...x, type: 'songs' })));
        return it ? ((preferLocal && ownCopy(it)) || { ...it, stream: true, playable: true }) : null;
      } catch { return null; }
    },
    // Play it now, next, or at the end of the queue.
    playSong(t, how = 'play', host = false) {
      if (!t) return;
      if (along && !host) { held(); return; }
      asHost(() => {
        if (how === 'play') { if (t.path) window.Player.playTracks([t], 0); else window.Player.play(t); return; }
        queueSongs([t], how === 'next');
      });
    },
    // The song playing, in detail (no file path: it goes to Discord).
    songNow() {
      const t = current;
      if (!t) return null;
      const o = { title: t.title || (t.path ? t.path.split(/[\\/]/).pop() : 'Untitled'), artist: t.artist || '', album: t.album || '', year: t.year || 0, genre: t.genre || '',
        duration: Number.isFinite(audio.duration) ? audio.duration : t.duration || 0, local: !!t.path && !t.stream, url: t.url || '', loved: !!t.loved };
      if (t.path && !t.stream) Object.assign(o, { codec: t.codec || (t.ext || '').toUpperCase(), rate: t.rate || 0, bits: t.bits || 0, kbps: t.kbps || 0, channels: t.channels || 0, size: t.size || 0 });
      return o;
    },
    // Its lyrics as lines of text, and the line it's on (synced lyrics): { lines, at, source, instrumental } or null.
    async lyricsNow() {
      const t = current;
      if (!t) return null;
      const r = t.stream
        ? await window.api.streamLyrics({ title: t.title, artist: t.artist, album: t.album, duration: t.duration }).then((f) => (f ? { text: f.synced || f.plain || '', source: 'lrclib', instrumental: !!f.instrumental } : null)).catch(() => null)
        : await window.api.libLyrics(t.path, { online: lyricsOnline() }).catch(() => null);
      if (!r) return null;
      if (r.instrumental) return { lines: [], at: -1, source: r.source, instrumental: true };
      const synced = r.text ? Core.parseLrc(r.text) : null;
      const now = audio.currentTime || 0;
      if (synced) { let at = -1; synced.forEach((l, k) => { if (l.t <= now) at = k; }); return { lines: synced.map((l) => l.text || '♪'), at, source: r.source }; }
      return { lines: String(r.text || '').split(/\r?\n/), at: -1, source: r.source };
    },
    // Which of these songs you have as files: [true / false …].
    async haveSongs(list) { if (!loaded) await load(); return (list || []).map((x) => !!ownCopy(x)); },
    // Playlists for the bot: names to pick from (q: what's typed so far), one in short, playing one, and
    // a song added to one (a file by its path, a streamed song as itself).
    async playlistNames(q = '') { if (!loaded) await load(); const w = String(q).toLowerCase(); return playlists.filter((p) => !w || p.name.toLowerCase().includes(w)).slice(0, 25).map((p) => ({ id: p.id, name: p.name, count: p.items.length })); },
    async playlistInfo(idOrName, n = 25) {
      if (!loaded) await load();
      const pl = playlists.find((p) => p.id === idOrName) || playlists.find((p) => p.name.toLowerCase() === String(idOrName).toLowerCase());
      if (!pl) return null;
      const list = window.Player.playlistTracks(pl.id) || [];
      return { id: pl.id, name: pl.name, count: list.length, secs: list.reduce((a, t) => a + (t.duration || 0), 0), items: list.slice(0, n).map((t) => ({ title: t.title || 'Untitled', artist: t.artist || '' })) };
    },
    addSongTo(id, t) {
      if (!t || !playlists.some((p) => p.id === id)) return false;
      if (t.path && !t.stream) addToPlaylist(id, [t.path]); else addSongsToPlaylist(id, [t]);
      return true;
    },
    // The album of the song playing (your files): { album, artist, year, secs, tracks: [{ n, disc, title, duration, now }] }.
    async albumNow() {
      const t = current;
      if (!t || !t.album) return null;
      if (!loaded) await load();
      const aa = (x) => String(x.albumArtist || x.artist || '').toLowerCase();
      const list = t.stream ? [] : tracks.filter((x) => x.album === t.album && aa(x) === aa(t)).sort((a, b) => (a.disc || 1) - (b.disc || 1) || (a.track || 0) - (b.track || 0));
      return { album: t.album, artist: t.albumArtist || t.artist || '', year: t.year || 0, local: !t.stream, secs: list.reduce((a, x) => a + (x.duration || 0), 0),
        tracks: list.map((x) => ({ n: x.track || 0, disc: x.disc || 1, title: x.title || 'Untitled', artist: x.artist || '', duration: x.duration || 0, now: x.path === t.path })) };
    },
    // Listening along (the Discord bot's Together): jump to a time, play or pause, and what's on.
    seekSec(t) { asHost(() => seekTo(Number(t) || 0)); },
    // Exactly where it is (listening together: the host sends this): { t, playing, rate, d }.
    hostPos() { return { slider: { mode: sliderMode, on: $('lp-speed-on').checked, v: Number($('lp-speed').value), p: Number($('lp-pitch').value) }, t: audio.currentTime || 0, playing: !!current && !audio.paused, rate: audio.playbackRate || 1, d: Number.isFinite(audio.duration) ? audio.duration : 0, ready: audio.readyState >= 3 }; },
    // A little faster or slower for a moment (k: +0.04 = 4 % faster, ms long; the pitch kept), to catch up
    // or let the host catch up without a jump. Then back to your own speed.
    nudge(k, ms) {
      clearTimeout(nudgeTimer);
      const back = () => { const was = nudgeTimer || nudgeK; nudgeTimer = 0; nudgeK = 0; if (was) setRate(audio, (elRate.get(audio) || [speedRate()])[0]); };
      if (!k || !current || audio.paused) { back(); return; }
      nudgeK = k;
      const base = (elRate.get(audio) || [1])[0] * stretchRate();
      audio.preservesPitch = true;
      audio.playbackRate = base * (1 + Math.max(-0.08, Math.min(0.08, k)));
      nudgeTimer = setTimeout(back, Math.max(200, Math.min(10000, ms)));
    },
    get nudging() { return nudgeTimer ? nudgeK : 0; },
    // Listening together, as the host: held at the new song's start while the listeners load it (it
    // doesn't start, even once loaded), then on for everyone.
    hold(on, n = 0) {
      holdOn = !!on;
      clearInterval(holdTimer);
      // Every player element, not just the one playing now: a new song can start on the other one (the
      // next song loaded ahead), and the player may press play again itself once it's loaded.
      const still = () => { for (const m of mediaEls) if (!m.paused) m.pause(); };
      if (holdOn) {
        still();
        holdTimer = setInterval(still, 120);
        toast(`⏳ Waiting for ${n === 1 ? 'your listener' : `your ${n || ''} listeners`.replace('  ', ' ')} to load it…`);
      } else if (current && audio.paused) audio.play().catch(() => {});
    },
    // Jumps (yours, or any), to whoever wants to know (listening together: the host tells its listeners).
    onSeeked(fn) { onMedia('seeked', fn); },
    lockAlong(name) {
      const was = along;
      along = String(name || '');
      // Speed / Stretch is the host's while you listen along (held); yours comes back when you leave.
      const on = $('lp-speed-on'), sl = $('lp-speed');
      if (along && !was) { alongOwn = { on: on.checked, v: Number(sl.value), mode: sliderMode, p: $('lp-pitch').value }; on.disabled = true; }
      if (!along && was) {
        alongQ = null;
        on.disabled = false;
        if (alongOwn) { sliderMode = alongOwn.mode; on.checked = alongOwn.on; sl.value = String(alongOwn.v); $('lp-pitch').value = alongOwn.p; alongOwn = null; applySpeed(); }
        paintUpNext();
      }
    },
    // The host's Speed / Stretch slider: { mode: speed | stretch, on, v (−50 … 300: % from 100) }.
    get slider() { return { mode: sliderMode, on: $('lp-speed-on').checked, v: Number($('lp-speed').value), p: Number($('lp-pitch').value) }; },
    setSlider(o) {
      if (!along || !o) return;
      const mode = o.mode === 'stretch' ? 'stretch' : 'speed', on = !!o.on, v = Math.max(-50, Math.min(300, Number(o.v) || 0)), sm = Math.max(-12, Math.min(12, Number(o.p) || 0)); // (p: Pitch, semitones; none from an older Nabbit)
      if (sliderMode === mode && $('lp-speed-on').checked === on && Number($('lp-speed').value) === v && Number($('lp-pitch').value) === sm) return;
      sliderMode = mode; $('lp-speed-on').checked = on; $('lp-speed').value = String(v); $('lp-pitch').value = String(sm);
      clearTimeout(nudgeTimer); nudgeTimer = 0; nudgeK = 0;
      applySpeed();
      $('lp-speed').disabled = true;
    },
    // The host's queue, to show as yours while you listen along: [{ title, artist, album, duration }].
    setAlongQueue(list) { alongQ = along && Array.isArray(list) ? list.slice(0, 200) : null; paintUpNext(); },
    get alongWith() { return along; },
    setPlaying(on) { if (!current) return; if (on && audio.paused) audio.play().catch(() => {}); else if (!on && !audio.paused) audio.pause(); },
    /** The song's music video, for the Video section to show while the song plays here (video-player.js
     *  follows it): your own video of it, or YouTube's. null: none. The sound stays here; the picture
     *  follows the song (YouTube's lined up part by part with your file, as under the cover). */
    musicVideoLink() {
      if (!current || current.stream) return null;
      const own = videoFor(current), mine = !!(yt && yt.forPath === vKey(current) && yt.file);
      const file = own ? own.path : mine ? yt.file : null;
      if (!file) return null;
      const key = `${vKey(current)}|${file}`, t = current;
      const mapped = mine && file === yt.file && curSrc !== yt.file;
      return {
        key, file, url: fileUrl(file),
        title: [t.artist, t.title].filter(Boolean).join(' – ') || file.split(/[\\/]/).pop(),
        from: own ? 'Your video' : `YouTube${yt && yt.channel ? ` · ${yt.channel}` : ''}`,
        alive: () => current === t,
        get duration() { return audio.duration || t.duration || 0; },
        get paused() { return audio.paused; },
        get rate() { return audio.playbackRate || 1; },
        // where the song is (as heard), and the video's time for it ({ hold }: the video has no part for this)
        heard: () => Math.max(0, audio.currentTime - fxDelay()),
        videoTime: (h) => (mapped && yt && yt.map && yt.map.ok && window.AvAlign ? window.AvAlign.videoTime(yt.map, h) : h),
        toggle: () => { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); },
        seek: (x) => { try { audio.currentTime = Math.max(0, Math.min(x, (audio.duration || x) - 0.2)); } catch { /* not ready */ } },
        get volume() { return Number($('lp-vol').value) / 100; },
        set volume(v) { $('lp-vol').value = String(Math.round(Math.max(0, Math.min(1, v)) * 100)); $('lp-vol').dispatchEvent(new Event('input')); },
      };
    },
    get isPlaying() { return !!current && !audio.paused; },
    // What's up next (n songs): { title, artist, album }.
    upNext(n = 10) { return queue.slice(qi + 1, qi + 1 + n).map((t) => ({ title: t.title || (t.path && !t.stream ? t.path.split(/[\\/]/).pop() : 'Untitled'), artist: t.artist || '', album: t.album || '', duration: Math.round(t.duration || 0) })); },
    get upNextCount() { return Math.max(0, queue.length - qi - 1); },
    queueItems(items, next, label = '') { queueSongs((items || []).filter((x) => x && x.url).map((x) => (preferLocal && ownCopy(x)) || ({ ...x, stream: true, playable: true })), next, label); },
    /** Your playlists: [{ id, name }]. */
    get playlistList() { return playlists.map((p) => ({ id: p.id, name: p.name })); },
    /** Streamed songs ({ url, title, artist, … }) into a playlist (id), or a new one (no id). */
    addSongsToPlaylist(id, songs) { addSongsToPlaylist(id, songs); },
    /** A playlist's songs, your files and streamed ones, in its order (null if it's gone). */
    playlistTracks(id) {
      const pl = playlists.find((p) => p.id === id);
      if (!pl) return null;
      const byPath = new Map(tracks.map((t) => [t.path, t]));
      for (const [p, t] of outside) if (!byPath.has(p)) byPath.set(p, t);
      return pl.items.map((p) => (PC.isStreamItem(p) ? streamTrack(pl, p) : byPath.get(p))).filter(Boolean);
    },
    /** Files from anywhere into a playlist (id), or a new one (no id). */
    async addToPlaylist(id, paths) {
      paths = (paths || []).filter((p) => typeof p === 'string' && p);
      if (!paths.length) return;
      try { for (const t of await window.api.playFilesInfo(paths)) if (t && !tracks.some((x) => x.path === t.path)) outside.set(t.path, t); } catch { /* read when shown */ }
      if (id) addToPlaylist(id, paths);
      else { const pl = newPlaylist(paths, false); toast(`Added ${paths.length === 1 ? '1 song' : `${paths.length} songs`} to ${pl.name}`); }
    },
    toast: (text) => toast(text),
    /** An album's / playlist's menu (play, shuffle, play next, add to a queue) for streamed songs too. */
    groupMenu: (title, items, x, y) => groupMenu(title, (items || []).filter((x) => x && (x.path || x.url)).map((x) => (x.path ? x : (preferLocal && ownCopy(x)) || ({ ...x, stream: true, playable: true }))), x, y),
    /** Your file's right-click menu at x, y. */
    songMenu: (t, x, y) => songMenu(tracks.find((s) => s.path === t.path) || t, x, y),
    /** A song's album (your file's in the library; focus: the song picked out). */
    goToAlbum: (t, focus) => goToAlbum(t, focus),
    /** A new playlist of your own files, named. → { id, name } */
    /** Your playlist added from this album / playlist page (its link), or null. */
    playlistFrom(url) { const p = url ? playlists.find((x) => x.source === url) : null; return p ? { id: p.id, name: p.name, count: p.items.length, cover: !!p.cover, coverFrom: p.coverFrom || null } : null; },
    /** The playlist's cover from a picture's address (the album's / playlist's own). → true when set. */
    async setPlaylistCoverUrl(id, url) {
      if (!url || !window.api.plCoverUrl || !playlists.some((p) => p.id === id)) return false;
      const stamp = await window.api.plCoverUrl(id, url).catch(() => null);
      if (!stamp) return false;
      editPlaylist(id, (p) => PC.setCover(p, stamp, Date.now(), url));
      renderSide();
      return true;
    },
    /** A playlist's songs replaced by these streamed ones (its name, cover and the rest kept): an added
     *  playlist brought up to date with where it came from. → the new count */
    setStreamSongs(id, songs) {
      const list = (songs || []).filter((t) => t && t.url && PC.isStreamItem(t.url));
      let n = 0;
      editPlaylist(id, (p) => { const next = PC.addSongs({ ...p, items: [], songs: {} }, list); n = next.items.length; return next; });
      renderSide();
      return n;
    },
    /** A new playlist of streamed songs ({ url, title, artist, album, duration, thumbnail }), in order. → { id, name } */
    createStreamPlaylist(name, songs, { source = null } = {}) {
      const list = (songs || []).filter((t) => t && t.url && PC.isStreamItem(t.url));
      const pl = PC.addSongs(PC.newPlaylist(`Playlist ${playlists.length + 1}`, []), list);
      const named = { ...(name ? PC.rename(pl, name) : pl), ...(source ? { source } : {}) };
      savePlaylists([...playlists, named]);
      if (window.api.xpNote) window.api.xpNote('playlist').catch(() => {});
      renderSide();
      return { id: named.id, name: named.name, count: named.items.length };
    },
    async createPlaylist(name, paths) {
      paths = (paths || []).filter((p) => typeof p === 'string' && p);
      // Songs not in the library yet (just downloaded): read so the playlist shows them.
      const fresh = paths.filter((p) => !tracks.some((x) => x.path === p) && !outside.has(p));
      if (fresh.length) try { for (const t of await window.api.playFilesInfo(fresh)) if (t) outside.set(t.path, t); } catch { /* read when shown */ }
      const pl = newPlaylist(paths, false);
      if (name) savePlaylists(playlists.map((p) => (p.id === pl.id ? PC.rename(p, name) : p)));
      return { id: pl.id, name: name || pl.name };
    },
    /** Your playlists again (changed by main.js, e.g. after recycling copies). */
    async reloadPlaylists() { try { playlists = await window.api.plGet(); } catch { /* as they were */ } renderSide(); if (view.kind === 'playlist') render(); },
    /** Plays one of your playlists (id), shuffled or from the top. → false if it has nothing to play. */
    // (shuffled: { shuffle: true }, or just true: the Discord bot asks that way)
    async playPlaylist(id, o = {}) {
      const mix = o === true || !!(o && o.shuffle);
      if (!loaded) await load();
      const pl = playlists.find((p) => p.id === id);
      if (!pl || !pl.items.length) return false;
      const byPath = new Map(tracks.map((t) => [t.path, t]));
      for (const [p, t] of outside) if (!byPath.has(p)) byPath.set(p, t);
      for (const p of pl.items) if (PC.isStreamItem(p)) byPath.set(p, streamTrack(pl, p));
      const unknown = pl.items.filter((p) => !byPath.has(p));
      if (unknown.length) try { for (const t of await window.api.playFilesInfo(unknown)) if (t) { outside.set(t.path, t); byPath.set(t.path, t); } } catch { /* without them */ }
      const list = pl.items.map((p) => byPath.get(p)).filter((t) => t && t.playable);
      if (!list.length) return false;
      if (shuffle !== mix) { shuffle = mix; paintShuffle(); }
      fromPl = id; // its own effects, if it has them
      window.Player.playTracks(list, mix ? Math.floor(Math.random() * list.length) : 0);
      return true;
    },
    /** What's playing, to come back to later (game playlists): null when nothing is. */
    snapshot() {
      if (!current) return null;
      return { base: base.slice(), queue: queue.slice(), qi, shuffle, time: audio.currentTime || 0, playing: !audio.paused };
    },
    /** Back to a snapshot: the same queue and song, from where it was (paused if it was). */
    restore(snap) {
      if (!snap || !snap.queue || !snap.queue.length) return;
      base = snap.base; queue = snap.queue;
      if (shuffle !== snap.shuffle) { shuffle = snap.shuffle; paintShuffle(); }
      const at = snap.time, wasPlaying = snap.playing;
      const i = Math.min(snap.qi, queue.length - 1), want = queue[i];
      start(i);
      // Once that song has loaded (whichever player it's on): to where it was.
      const t0 = Date.now();
      const settle = () => {
        if (current !== want) return; // something else was played meanwhile
        if (!(audio.readyState >= 1 && Number.isFinite(audio.duration))) { if (Date.now() - t0 < 15000) setTimeout(settle, 150); return; }
        try { if (at > 1 && at < audio.duration - 2) audio.currentTime = at; } catch { /* from the start */ }
        if (!wasPlaying) audio.pause();
      };
      setTimeout(settle, 150);
    },
    /** Is something playing (not paused)? */
    /** Opens one of your playlists in Player mode. */
    async openPlaylist(id) { if (!loaded) await load(); if (mode !== 'player') setMode('player'); view = { kind: 'playlist', id, artist: null }; if (window.Sources && window.Sources.get() !== 'local') window.Sources.set('local'); render(); navView(); },
    /** Your library for Nabbit Home: { tracks, playlists } (loaded first if Player mode hasn't yet). */
    async library() { if (!loaded) await load(); return { tracks, playlists }; },
    /** Playlists from elsewhere (Google Takeout: src/takeout-ui.js): [{ name, items: [song] }] → how many made.
     *  A playlist of the same name made by an earlier import gets the new songs added instead. */
    importPlaylists(lists) {
      let next = playlists.slice(), made = 0;
      for (const l of Array.isArray(lists) ? lists : []) {
        const songs = (l.items || []).filter((t) => t && t.url);
        if (!songs.length) continue;
        const name = String(l.name || 'Playlist').slice(0, 120);
        const had = next.find((p) => p.name === name && p.imported);
        if (had) next = next.map((p) => (p === had ? { ...PC.addSongs(p, songs), imported: true } : p));
        else { next.push({ ...PC.addSongs(PC.newPlaylist(name, []), songs), imported: true }); made++; }
      }
      savePlaylists(next);
      return made;
    },
    /** Plays from elsewhere (Google Takeout's history): merged into yours (counts added, days joined). */
    importPlays(more) {
      for (const [k, v] of Object.entries(more || {})) {
        if (!/^u:https:\/\//.test(k) || !v) continue;
        const o = plays[k] || { n: 0, hits: [] };
        o.n = (o.n || 0) + (Number(v.n) || 0);
        o.last = Math.max(o.last || 0, Number(v.last) || 0);
        o.hits = [...new Set([...(o.hits || []), ...(v.hits || [])])].sort((a, b) => a - b).slice(-60);
        if (!o.item && v.item) o.item = v.item;
        plays[k] = o;
      }
      try { localStorage.setItem(PLAYS, JSON.stringify(plays)); } catch { /* not kept */ }
    },
    /** Your plays: { key: { n, last, hits, item } } (see logPlay). */
    get plays() { return plays; },
    /** The music video showing now (a <video> playing it: your own video file, or YouTube's kept in step
     *  with your file, or YouTube's playing with its own sound), or null. For drawing it (the visualizer). */
    musicVideo() {
      if (!current || !videoOn) return null;
      if (yt && yt.synced && yt.forPath === vKey(current) && ytv.readyState >= 2 && ytv.videoWidth > 0) return ytv;
      if (audio.videoWidth > 0 && audio.readyState >= 2) return audio;
      return null;
    },
    /** Your library's songs (Local Files), loaded first if they aren't yet. → array */
    async libraryTracks() { if (!loaded) await load(); return tracks; },
    /** Songs (library objects) after the current one (next) or at the end of the queue. */
    queueTracks(list, next) { queueSongs((list || []).filter((t) => t && t.playable), next); },
    /** Plays your own songs (library objects): list as the queue, from list[i]. */
    playTracks(list, i = 0) {
      if (held()) return;
      list = (list || []).filter((t) => t && t.playable).map((t) => (t.stream && preferLocal && ownCopy(t)) || t);
      if (!list.length) return;
      base = list.slice();
      plQueue = fromPl ? { id: fromPl, base } : null; fromPl = null;
      [queue, i] = order(base, Math.max(0, Math.min(i, list.length - 1)));
      start(i);
    },
    /** Opens a view of the library (Local Files): { kind: 'all'|'recent'|'loved'|'rated'|'playlist', id?, artist? }. */
    openView(v) { view = { kind: v.kind || 'all', id: v.id, artist: v.artist || null }; if (window.Sources) window.Sources.set('local'); render(); $('lp-list').scrollTop = 0; navView(); },
    /** Plays files from anywhere (the Toolbox's lists): paths in order, from paths[i]. → false if none can play. */
    async playFiles(paths, i = 0) {
      const want = paths[i];
      let list = [];
      try { list = (await window.api.playFilesInfo(paths)).filter((t) => t && t.playable); } catch { /* none */ }
      if (!list.length) return false;
      base = list;
      let k = Math.max(0, list.findIndex((t) => t.path.toLowerCase() === String(want).toLowerCase()));
      [queue, k] = order(base, k);
      start(k);
      return true;
    },
    /** Where the player is: { path, time (s), rate } (for Audio Tools' time shaper's playhead). */
    get position() { return current && !current.stream ? { path: current.path, time: audio.currentTime, rate: audio.playbackRate || 1, playing: !audio.paused } : null; },
    /** A song's beat grid, set by hand ({ bpm, offset } in s, or null to go back to the analysis). Kept. */
    setGrid(p, g) {
      gridOf(p);
      const k = String(p).toLowerCase();
      if (g && g.bpm > 0) grids[k] = { bpm: g.bpm, offset: g.offset || 0 }; else delete grids[k];
      try { localStorage.setItem('nabbit.grids', JSON.stringify(grids)); } catch { /* not kept */ }
      drawWave(true);
    },
    getGrid: (p) => gridOf(p),
    /** The beat of what's playing (Nabbit dances to it): your grid, else DJ mode's analysis, started
     *  for the playing song if it hasn't been, DJ mode on or off (the tempo and first beat; the key
     *  isn't shown unless DJ mode is on). { bpm, offset, time (s into the song, as heard), rate (the
     *  playing speed: Speed, a DJ mix's nudges, pitch and tempo), camelot (the key, once analysed), shift
     *  (semitones the pitch is moved by) }, or null until it's known. */
    get beat() {
      if (!current || audio.paused || guest) return null;
      const own = !current.stream ? gridOf(current.path) : null;
      const an = djGet(current); // the key too, with your own grid
      const g = own || (an && an.bpm > 0 ? an : null);
      if (!g) return null;
      const rate = audio.playbackRate || 1;
      // The key as heard (Nabbit sings in it): the analysis's, moved by a speed change that changes the
      // pitch, or by Audio Tools' pitch shift on this file.
      const shift = audio.preservesPitch === false ? semisOf(rate) : pt && current.path && pt.path === current.path ? pt.semis : 0;
      // drops: where the song's drops are, from its audio (the DJ analysis: drop-detect.js), s into it; null until analysed.
      return { bpm: g.bpm, offset: g.offset || 0, time: audio.currentTime - pitchLag(audio) * rate, rate, camelot: (an && an.camelot) || null, shift, drops: an && Array.isArray(an.drops) ? an.drops : null };
    },
    /** That file from time t: sought if it's the one playing, else played from there. */
    async seekFile(p, t) {
      if (current && !current.stream && current.path.toLowerCase() === String(p).toLowerCase()) { seekTo(t); if (audio.paused) audio.play().catch(() => {}); return; }
      if (await this.playFiles([p], 0)) { const go = () => { audio.removeEventListener('loadedmetadata', go); seekTo(t); }; if (audio.readyState >= 1) go(); else audio.addEventListener('loadedmetadata', go); }
    },
    /** The file playing (or paused) in the player, if it's one of yours. */
    get nowPath() { return current && !current.stream ? current.path : null; },
    /** The vinyl (vinyl.js): the album the playing song is on, as a record: { list: [{ title, artist,
     *  duration }], i (the playing one), time (s into it), playing, cover }; one song on its own when
     *  there's no album to go with it; null with nothing playing. */
    vinyl() {
      if (!current || guest) return null;
      const v = vinylList();
      const d = audio.duration && Number.isFinite(audio.duration) ? audio.duration : current.duration || 0;
      return { list: v.list.map((x) => ({ title: x.title || 'Untitled', artist: x.artist || '', duration: x === current ? d : x.duration || 0 })), i: v.i, time: audio.currentTime || 0, playing: !audio.paused, album: current.album || '', key: v.key };
    },
    /** A hand on the vinyl (on) or off: the play bar keeps showing it as playing meanwhile. */
    vinylHolding(on) { vinylHold = !!on; paintBar(); },
    /** The speed the song plays at now (Speed, a DJ mix's nudges: 1 = as recorded): the vinyl settles to it. */
    get playRate() { return current && audio.playbackRate > 0 ? audio.playbackRate : 1; },
    /** Picks the song up again at t, playing (the vinyl handing back to the player): resolves once it's
     *  actually playing (or after 2 s) with where it is. */
    vinylResume(t) {
      return new Promise((resolve) => {
        let done = false;
        const fin = () => { if (done) return; done = true; audio.removeEventListener('playing', fin); resolve(audio.currentTime || t); };
        audio.addEventListener('playing', fin);
        setTimeout(fin, 2000);
        seekTo(t);
        audio.play().catch(() => fin());
      });
    },
    /** Where the vinyl's scratch sound comes from: { path } (your file) or { key } (a streamed song, once cached). */
    vinylSource() { if (!current) return null; if (!current.stream) return { path: current.path }; const k = streamKeyOf(current); return k ? { key: k } : null; },
    /** Drops the needle on the record: song i of the vinyl's album, t seconds in; playing or paused as asked. */
    vinylGo(i, t, play = true) {
      const v = vinylList();
      const target = v.list[i];
      if (!target) return;
      const after = () => { if (play) { if (audio.paused) audio.play().catch(() => {}); } else if (!audio.paused) audio.pause(); };
      if (target === current) { seekTo(t); after(); return; }
      const q = queue.indexOf(target);
      if (q >= 0) start(q); else this.playTracks(v.list, i);
      // Once it's loaded: to the point on the record.
      let n = 0;
      const wait = setInterval(() => {
        if (current !== target || ++n > 150) { clearInterval(wait); return; }
        if (audio.readyState >= 1) { clearInterval(wait); if (t > 0.5) seekTo(t); after(); }
      }, 100);
    },
    /** The DJ analysis of a song (tempo, key, drops …) once it's done: a song of yours, or a streamed one
     *  once it's been fetched whole (null until then). Starts it if it hasn't been. */
    async analysisOf(t) {
      if (!t) return null;
      const x = t.stream || t.url ? { ...t, stream: true } : (tracks.find((y) => y.path === t.path) || t);
      const v = djGet(x);
      if (v) return v;
      const p = djInfo.get(djId(x));
      return p instanceof Promise ? p.then((r) => r || null).catch(() => null) : null;
    },
    /** A file of yours by its path (its library entry), or null. */
    trackOf(p) { return tracks.find((y) => y.path === p) || null; },
    /** Its cover (a song of yours): a picture address, or null. */
    coverOf: (p) => coverOf(p),
    /** Which song is loaded (a file's path or a stream's address), '' for none: to tell when it changes. */
    /** The playing song's genre (its tag: your files; '' when it hasn't one). */
    get genre() { return current && current.genre ? String(current.genre) : ''; },
    get songId() { return current ? String((current.stream ? current.url : current.path) || '') : ''; },
    /** What's playing, for plug-ins: { title, artist, album, duration, position, playing, source } or null. */
    get nowInfo() { return current ? { url: current.stream ? current.url || '' : '', title: current.title || '', artist: current.artist || '', album: current.album || '', duration: Number(audio.duration) || current.duration || 0, position: audio.currentTime || 0, playing: !audio.paused, source: !current.stream ? 'local' : /^nabbit-server:/.test(current.url || '') ? 'server' : /soundcloud\.com/i.test(current.url || '') ? 'soundcloud' : /open\.spotify\.com/i.test(current.url || '') ? 'spotify' : 'youtube' } : null; },
    /** When a media key (or Windows' media controls) was last used (performance.now()). */
    get keyAt() { return anyKeyAt; },
    /** Is the playing song one of your files you've loved? (null for streamed songs) */
    get loved() { return current ? (current.stream ? !!(window.Loves && window.Loves.has(current)) : !!current.loved) : null; },
    /** Jumps the playing song to sec (a SoundCloud comment's moment, say). */
    seek(sec) { if (current && Number.isFinite(Number(sec))) seekTo(Math.max(0, Number(sec))); },
    /** Looks a song up ahead of time (hovering its ▶), so it starts quicker. */
    // Looks a song up ahead (hovering it, the top search results): not one you have as a file, which
    // plays from your library instead (item: the song; else found from its row).
    warm(url, item = null) {
      if (typeof url !== 'string' || !/^https:\/\//.test(url)) return Promise.resolve(false);
      if (!item) { const row = document.querySelector(`[data-play-url="${CSS.escape(url)}"]`); item = row && window.SongItems ? window.SongItems.get(row) : null; }
      if (window.Player.ownCopyOf(item)) return Promise.resolve(false);
      return window.api.streamWarm(url, null).catch(() => false);
    },
    /** The file of yours a streamed song plays from (Settings → Streaming), else null. */
    ownCopyOf(item) {
      if (!preferLocal || !item || !item.title) return null;
      if (!loaded) { load().then(() => { if (window.StreamBadges) window.StreamBadges.refresh(); }).catch(() => {}); return null; }
      const own = ownCopy(item);
      return own ? own.path : null;
    },
  };

  // ---------- More than one queue (tabs in Up next) ----------
  // Each queue keeps its songs, its place and where it was in the song; the one you switch to carries on
  // (playing if music was playing). The one in use lives in the player (and its session, below); the
  // others are kept packed here, between runs too: { active, list: [{ id, name, saved }] }.
  const QUEUES = 'nabbit.queues', QMAX = 6;
  let qs = { active: 0, list: [{ id: 'q1', name: 'Queue 1', saved: null }] };
  try {
    const x = JSON.parse(localStorage.getItem(QUEUES) || 'null');
    if (x && Array.isArray(x.list) && x.list.length) qs = { active: Math.min(Math.max(0, x.active | 0), x.list.length - 1), list: x.list.slice(0, QMAX).map((q, k) => ({ id: String(q.id || `q${k + 1}`), name: String(q.name || `Queue ${k + 1}`).slice(0, 40), saved: q.saved || null })) };
  } catch { /* one queue */ }
  const saveQs = () => { try { localStorage.setItem(QUEUES, JSON.stringify(qs)); } catch { /* not kept */ } };
  // The queue in use, packed (as the session keeps it), up to 2,000 songs around where it is.
  function packNow() {
    if (!current || !queue.length) return null;
    const from = Math.max(0, qi - 500);
    return { q: queue.slice(from, from + 2000).map(pack), b: base.slice(0, 2000).map(pack), qi: qi - from, at: Math.round((audio.currentTime || 0) * 10) / 10, shuffle };
  }
  // A packed queue → songs again (your files from the library; ones no longer there are left out).
  async function unpack(s) {
    let byPath = new Map(tracks.map((t) => [t.path, t]));
    if (!byPath.size && [...(s.q || []), ...(s.b || [])].some((x) => x.p)) { try { const r = await window.api.libGet(); byPath = new Map((r.tracks || []).map((t) => [t.path, t])); } catch { /* library unavailable */ } }
    const one = (x) => (x.s ? notAlbum({ ...x, stream: true, playable: true }) : byPath.get(x.p) || null);
    const q = [];
    let at = -1;
    (s.q || []).forEach((x, k) => { const t = one(x); if (!t) return; if (k === s.qi) at = q.length; else if (at < 0 && k > s.qi) at = q.length; q.push(t); });
    const keyOf = (t) => t.path || t.url;
    const inQ = new Map(q.map((t) => [keyOf(t), t]));
    const b = (s.b || []).map((x) => inQ.get(x.p || x.url) || one(x)).filter(Boolean);
    return { queue: q, base: b.length ? b : q.slice(), qi: Math.max(0, at), shuffle: !!s.shuffle, time: Number(s.at) || 0 };
  }
  // Songs added to a queue that isn't playing (kept packed with it), or to a new one (not switched to).
  function addToQueueAt(k, list) {
    list = (list || []).filter((t) => t && t.playable !== false);
    if (!list.length) return;
    if (k === qs.active) { queueSongs(list, false); return; }
    const packed = list.map(pack);
    let q = qs.list[k];
    if (!q) {
      if (qs.list.length >= QMAX) { toast(`Up to ${QMAX} queues`); return; }
      let n = qs.list.length + 1;
      while (qs.list.some((x) => x.name === `Queue ${n}`)) n++;
      q = { id: `q${Date.now().toString(36)}`, name: `Queue ${n}`, saved: null };
      qs.list.push(q);
    }
    if (q.saved && Array.isArray(q.saved.q)) { q.saved.q.push(...packed); q.saved.b = [...(q.saved.b || []), ...packed]; }
    else q.saved = { q: packed, b: packed.slice(), qi: 0, at: 0, shuffle: false };
    saveQs();
    paintQTabs();
    toast(`Added to ${q.name}: ${list[0].title}${list.length > 1 ? ` and ${list.length - 1} more` : ''}`);
  }
  // The choices in an Add to queue ▸ list (the player's song menu, and streamed songs' via Player.queueChoices).
  function queueChoices(f, fItem, list) {
    qs.list.forEach((q, k) => fItem(k === qs.active ? `${q.name} (playing)` : q.name, () => addToQueueAt(k, list), f, k === qs.active ? 'sm-cur' : ''));
    if (qs.list.length < QMAX) { f.append(el('div', 'lp-ctx-sep')); fItem('+ New queue', () => addToQueueAt(-1, list), f, 'sm-new'); }
  }
  let qSwitching = false;
  async function switchQueue(k) {
    if (qSwitching || k === qs.active || !qs.list[k]) return;
    qSwitching = true;
    try {
      const playing = !!current && !audio.paused;
      qs.list[qs.active].saved = packNow();
      qs.active = k;
      const s = qs.list[k].saved;
      qs.list[k].saved = null;
      saveQs();
      paintQTabs();
      if (!s || !s.q || !s.q.length) { closePlayer(); paintUpNext(); toast(`${qs.list[k].name}: empty. Play something to fill it.`); return; }
      const snap = await unpack(s);
      if (!snap.queue.length) { closePlayer(); paintUpNext(); return; }
      window.Player.restore({ ...snap, playing });
      paintUpNext();
    } finally { qSwitching = false; }
  }
  function newQueue() {
    if (qs.list.length >= QMAX) { toast(`Up to ${QMAX} queues`); return; }
    let n = qs.list.length + 1;
    while (qs.list.some((q) => q.name === `Queue ${n}`)) n++;
    qs.list.push({ id: `q${Date.now().toString(36)}`, name: `Queue ${n}`, saved: null });
    saveQs();
    switchQueue(qs.list.length - 1);
  }
  function closeQueue(k) {
    if (qs.list.length < 2 || !qs.list[k]) return;
    const wasActive = k === qs.active;
    if (wasActive) {
      // To its neighbour first (that carries on), then this one goes.
      const to = k > 0 ? k - 1 : 1;
      const gone = qs.list[k].id;
      switchQueue(to).then(() => { const i = qs.list.findIndex((q) => q.id === gone); if (i >= 0) { qs.list.splice(i, 1); if (qs.active > i) qs.active--; saveQs(); paintQTabs(); } });
      return;
    }
    qs.list.splice(k, 1);
    if (qs.active > k) qs.active--;
    saveQs();
    paintQTabs();
  }
  function renameQueue(k, tab) {
    const q = qs.list[k];
    if (!q) return;
    const inp = document.createElement('input');
    inp.type = 'text'; inp.className = 'lp-qtab-in'; inp.value = q.name; inp.maxLength = 40;
    inp.setAttribute('aria-label', 'Queue name');
    tab.replaceWith(inp);
    inp.focus(); inp.select();
    let done = false;
    const end = (keep) => { if (done) return; done = true; const v = inp.value.trim(); if (keep && v) { q.name = v.slice(0, 40); saveQs(); } inp.remove(); paintQTabs(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); });
    inp.addEventListener('blur', () => end(true));
  }
  function paintQTabs() {
    const box = $('lp-qtabs');
    if (!box || box.querySelector('.lp-qtab-in')) return; // (being renamed)
    box.textContent = '';
    qs.list.forEach((q, k) => {
      const on = k === qs.active;
      const t = el('div', `lp-qtab${on ? ' on' : ''}`);
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = 0;
      const n = on ? (current ? Math.max(0, queue.length - qi) : 0) : (q.saved && q.saved.q ? q.saved.q.length - (q.saved.qi || 0) : 0);
      t.title = `${q.name}${n ? ` · ${n} song${n === 1 ? '' : 's'} to go` : ' · empty'}\nClick to switch · double-click to rename`;
      t.append(el('span', 'lp-qtab-n', q.name));
      if (n) t.append(el('span', 'lp-qtab-c', String(n)));
      if (qs.list.length > 1) {
        const x = el('button', 'lp-qtab-x', '×');
        x.type = 'button'; x.title = `Close ${q.name}`; x.setAttribute('aria-label', `Close ${q.name}`);
        x.addEventListener('click', (e) => { e.stopPropagation(); closeQueue(k); });
        t.append(x);
      }
      // A click switches a moment later, so a double-click (rename) doesn't switch first.
      let clickT = 0;
      t.addEventListener('click', () => { if (k === qs.active) return; clearTimeout(clickT); clickT = setTimeout(() => switchQueue(k), 230); });
      t.addEventListener('dblclick', (e) => { e.preventDefault(); clearTimeout(clickT); renameQueue(k, t); });
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter') switchQueue(k); else if (e.key === 'F2') renameQueue(k, t); });
      box.append(t);
    });
    if (qs.list.length < QMAX) {
      const add = el('button', 'lp-qtab-add', '+');
      add.type = 'button'; add.title = 'A new queue (the one playing is kept as it is)'; add.setAttribute('aria-label', 'New queue');
      add.addEventListener('click', newQueue);
      box.append(add);
    }
  }
  paintQTabs();

  // ---------- The last song and queue, kept between runs ----------
  // Saved when a song starts, every few seconds while playing, on pause and when Nabbit closes; on the
  // next start the song comes back paused at the same point, with its queue (up to 2,000 songs).
  const SESSION = 'nabbit.lpSession';
  let restoredIdle = false; // a song brought back paused, not played yet
  let restoring = false, wantPlay = false; // bringing it back (at start); play pressed meanwhile
  onMedia('play', () => { restoredIdle = false; });
  const pack = (t) => (t.stream
    ? { s: 1, url: t.url, title: t.title, artist: t.artist, artistLinks: t.artistLinks, album: t.album, albumUrl: t.albumUrl, thumbnail: t.thumbnail, duration: t.duration }
    : { p: t.path });
  function saveSession() {
    try {
      if (!current) { localStorage.removeItem(SESSION); return; }
      const from = Math.max(0, qi - 500), list = queue.slice(from, from + 2000);
      localStorage.setItem(SESSION, JSON.stringify({ q: list.map(pack), qi: qi - from, at: Math.round((audio.currentTime || 0) * 10) / 10, v: 1, now: { title: current.title || '', artist: current.artist || '' } }));
    } catch { /* not kept */ }
  }
  setInterval(() => { if (current && !audio.paused) saveSession(); }, 5000);
  onMedia('pause', saveSession);
  window.addEventListener('beforeunload', saveSession);
  // Saved before playlists stopped naming their songs' album: a likes / playlist / mix "album" goes.
  function notAlbum(t) {
    if (t.album && (/\(Likes\)$/i.test(t.album) || /soundcloud\.com\/[^/]+\/(likes|reposts)\b|[?&]list=(PL|RD|LM|LL|WL)/i.test(t.albumUrl || ''))) { t.album = null; t.albumUrl = null; }
    return t;
  }
  async function restoreSession() {
    let s;
    try { s = JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch { return; }
    if (!s || !Array.isArray(s.q) || !s.q.length || current) return;
    // At once: the bar shows the song (play waits for it, see toggle), while the rest loads.
    restoring = true;
    if (s.now && s.now.title) { $('lp-bar-title').textContent = s.now.title; $('lp-bar-artist').textContent = s.now.artist || ''; }
    try { await restoreSession1(s); } finally {
      restoring = false;
      if (wantPlay) { wantPlay = false; if (current && audio.paused) audio.play().catch(() => {}); }
    }
  }
  async function restoreSession1(s) {
    // After every script has run (the effects, player-fx.js, decide how your files are loaded).
    if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
    let byPath = new Map();
    // (the library and the effects at the same time: it's back sooner)
    const fx = window.PlayerFx && window.PlayerFx.ready ? window.PlayerFx.ready() : null;
    if (s.q.some((x) => x.p)) {
      try { const r = await window.api.libGet(); byPath = new Map((r.tracks || []).map((t) => [t.path, t])); } catch { /* library unavailable */ }
    }
    if (fx) await fx;
    if (current) return; // something started meanwhile
    const items = [];
    let at = -1;
    s.q.forEach((x, k) => {
      const t = x.s ? notAlbum({ ...x, stream: true, playable: true }) : byPath.get(x.p);
      if (!t) return; // gone from the library
      if (k === s.qi) at = items.length;
      items.push(t);
    });
    if (!items.length || at < 0) return;
    // The library list uses the same objects, so the playing row is marked once Player mode shows it.
    if (!loaded && byPath.size) { tracks = [...byPath.values()]; }
    queue = items; base = items.slice(); qi = at; current = items[at];
    restoredIdle = true;
    const t = current, seq = ++loadSeq, pos = Math.max(0, Number(s.at) || 0);
    songStarted(t);
    if (t.stream) { paintVideo(); await openStream(t, seq, { at: pos, play: wantPlay }); if (wantPlay) wantPlay = false; return; }
    curSrc = sourceFor(t);
    if (window.PlayerFx && window.PlayerFx.level) { window.PlayerFx.level(audio, 1); window.PlayerFx.pitch(audio, null); }
    if (!(await setLocalSrc(curSrc, seq))) return;
    applySpeed();
    const toPos = () => { try { audio.currentTime = Math.min(pos, (audio.duration || pos) - 0.5); } catch { /* not ready */ } paintTime(); };
    if (pos) { if (audio.readyState >= 1) toPos(); else audio.addEventListener('loadedmetadata', toPos, { once: true }); }
    paintVideo();
    loadLoop(t);
    paintBar();
  }

  setMode(mode);
  restoreSession();
})();
