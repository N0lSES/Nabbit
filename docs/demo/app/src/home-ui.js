// Player mode's music sources: Nabbit Home (nabbit-home.js), Local Files (your library, as it was), YouTube Music and SoundCloud
// (your own home on each, once you sign in) and Discovery. The switcher sits in the list's header; the
// homes replace the list while they're showing. Songs play through the player as from the Music
// Downloader (window.Player.play); albums, playlists and mixes play as a queue.
(() => {
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  const clock = (s) => { s = Math.round(Number(s) || 0); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''; };
  // A long total: 2:39:20, not 159:20.
  const longClock = (s) => { s = Math.round(Number(s) || 0); if (s < 3600) return clock(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const api = window.api;
  const lp = $('lp'), home = $('lp-home');

  // ---------- The sources ----------
  const PROVIDERS = {
    youtube: {
      name: 'YouTube Music',
      key: 'youtube', account: () => api.ytmAccount(), signIn: (how) => api.ytmSignIn(how), signOut: () => api.ytmSignOut(), home: () => api.ytmHome(),
      tracks: (row) => api.ytmSetTracks(row.url),
      pitch: 'Your YouTube Music home: Quick picks, Listen again, your mixes, recently played, liked songs and your playlists.',
      how: "Sign in with your browser: YouTube Music opens there and the Nabbit browser extension hands your sign-in to Nabbit (only because you asked, and only to this PC). Nabbit only reads your own lists; songs play as they do from the Music Downloader.",
    },
    soundcloud: {
      name: 'SoundCloud',
      key: 'soundcloud', account: () => api.scAccount(), signIn: (how) => api.scSignIn(how), signOut: () => api.scSignOut(), home: () => api.scHome(),
      tracks: (row) => api.scSetTracks({ id: row.id || null, urn: row.urn || null, url: row.url || null }),
      pitch: "Your SoundCloud home: SoundCloud's picks for you (your mixes and stations), your feed, recently played, your likes and your playlists.",
      how: "Sign in with your browser: SoundCloud opens there and the Nabbit browser extension hands your sign-in to Nabbit (only because you asked, and only to this PC), where it's kept encrypted for your Windows account. Nabbit only reads your own lists; songs play as they do from the Music Downloader.",
    },
  };
  // Your own music server (Navidrome, Jellyfin, Gonic…: anything that speaks the Subsonic API), connected
  // with its address and your sign-in; its songs stream as they are (lossless stays lossless).
  PROVIDERS.server = {
    name: 'My server', connect: true,
    key: 'server', account: () => api.srvAccount(), signOut: () => api.srvDisconnect(), home: () => api.srvHome(),
    tracks: (row) => api.srvTracks(row.url), search: (q) => api.srvSearch(q),
    pitch: 'Stream your own music from your music server: Navidrome, Jellyfin or Emby (with the Subsonic plugin), Gonic, Airsonic, Ampache, LMS, or anything else that speaks the Subsonic API. FLAC and other lossless files play as they are.',
    how: "Your password is kept encrypted for your Windows account and never sent: Nabbit signs each request with a token made from it (servers that can't take tokens get it encoded). Nabbit only reads from your server; downloads save the original files.",
  };
  // Spotify: you sign in, Nabbit reads the Spotify web player in a hidden window and shows your home,
  // mixes, playlists, Liked Songs and saved albums here (optionally also Spotify's Web API).
  // Songs play from your own copy, else the same song from YouTube Music.
  PROVIDERS.spotify = {
    name: 'Spotify', connect: true, spotify: true,
    key: 'spotify', account: () => api.spotifyAccount(), signOut: () => api.spotifyDisconnect(), home: () => api.spotifyHome(),
    tracks: (row) => api.spotifyTracks(row.url),
    pitch: 'Your Spotify home, mixes, playlists, Liked Songs and saved albums, here. Songs play from your own copy when you have it, otherwise the same song from YouTube Music: Spotify’s own audio is DRM-protected, so Nabbit never plays or saves it.',
  };
  // Searching YouTube Music / SoundCloud right here (signed in or not): songs, artists, albums and
  // playlists as sections, shown in place of the home until the box is cleared.
  const webSearch = (where) => async (q) => {
    const kinds = [['songs', 'Songs'], ['artists', 'Artists'], ['albums', 'Albums'], ['playlists', 'Playlists']];
    const got = await Promise.allSettled(kinds.map(([type]) => api.musicSearch(q, type, where)));
    const sections = [];
    kinds.forEach(([type, title], i) => {
      const r = got[i];
      const items = r.status === 'fulfilled' && Array.isArray(r.value) ? r.value.filter((x) => x && x.url).map((x) => ({ ...x, type: x.type || type })) : [];
      if (items.length) sections.push({ title, kind: type === 'songs' ? 'songs' : 'tiles', items });
    });
    if (!sections.length && got.every((r) => r.status === 'rejected')) throw got[0].reason;
    return { sections };
  };
  PROVIDERS.youtube.search = webSearch('ytmusic');
  PROVIDERS.soundcloud.search = webSearch('soundcloud');
  // Spotify: songs, albums and playlists from its catalogue (its Web API; see main.js spotify-search).
  if (api.spotifySearch) PROVIDERS.spotify.search = (q) => api.spotifySearch(q);
  const TABS = [['home', 'Nabbit Home'], ['local', 'Local Files'], ['youtube', 'YouTube Music'], ['soundcloud', 'SoundCloud'], ['spotify', 'Spotify'], ['server', 'My server'], ['discover', 'Nabbit Holes']];
  // Each tab is a symbol; its name shows on hover (and is what screen readers say).
  const TAB_IMG = new Set(['youtube', 'soundcloud', 'spotify', 'discover']);
  const TAB_ICON = {
    home: '<path class="fill" d="M12 3.2 2.6 11.3h2.9V20.5h5v-5.2h3v5.2h5v-9.2h2.9z"/>',
    local: '<path class="fill" d="M2.5 5.5h6.8l2 2.5h10.2v11.5h-19z"/>',
    youtube: '<circle cx="12" cy="12" r="9"/><path class="fill" d="M10 8.5v7l6-3.5z"/>',
    soundcloud: '<path d="M7 18.5h10.5a3.8 3.8 0 0 0 .3-7.6A6 6 0 0 0 6.3 12 3.3 3.3 0 0 0 7 18.5z"/>',
    spotify: '<circle cx="12" cy="12" r="9"/><path d="M8 14.5v-3M11 16V8M14 15v-5M17 13.5v-2"/>',
    server: '<path class="fill" fill-rule="evenodd" d="M5.5 4h13A1.5 1.5 0 0 1 20 5.5v4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 9.5v-4A1.5 1.5 0 0 1 5.5 4zm1.6 2.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM5.5 13h13a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-4A1.5 1.5 0 0 1 5.5 13zm1.6 2.4a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z"/>',
    discover: '<ellipse cx="12" cy="14" rx="9" ry="4.5"/><ellipse cx="12" cy="14.6" rx="5.5" ry="2.5"/><ellipse class="fill" cx="12" cy="15" rx="2" ry=".9"/>',
  };
  const isSrv = (u) => String(u || '').startsWith('nabbit-server://');
  const whereOf = (v) => (v === 'server' ? 'your server' : v === 'soundcloud' ? 'SoundCloud' : v === 'spotify' ? 'Spotify' : 'YouTube Music');
  let source = 'home';
  try { const v = localStorage.getItem('nabbit.source'); if (TABS.some((t) => t[0] === v)) source = v; } catch { /* default */ }
  const cache = {}; // provider → { account, sections } (until refreshed)
  let nav = 0; // bumped when the tab or what it shows changes
  let pages = []; // the artist and album pages opened in this tab, in order (Back goes to the one before)

  const seg = $('lp-prov');
  for (const [v, label] of TABS) {
    const b = h('button', { type: 'button', className: 'chip lp-prov-i', title: label });
    b.setAttribute('aria-label', label);
    // (YouTube Music, SoundCloud, Spotify and Nabbit Holes use your pictures in src/img, tinted like the rest.)
    b.innerHTML = TAB_IMG.has(v) ? `<i class="lp-prov-m m-${v}" aria-hidden="true"></i>` : `<svg viewBox="0 0 24 24" aria-hidden="true">${TAB_ICON[v]}</svg>`;
    b.dataset.v = v;
    b.setAttribute('role', 'tab');
    b.onclick = () => setSource(v);
    seg.append(b);
  }
  // Choosing anything in the library's sidebar goes back to Local Files.
  for (const id of ['lib-views', 'lib-pls', 'lib-artists']) { const n = $(id); if (n) n.addEventListener('click', () => { if (source !== 'local') setSource('local'); }, true); }

  function selectTab(v) {
    source = v;
    nav++; // anything still loading for the tab shown before stays away
    try { localStorage.setItem('nabbit.source', v); } catch { /* not kept */ }
    for (const b of seg.children) { b.classList.toggle('active', b.dataset.v === v); b.setAttribute('aria-selected', String(b.dataset.v === v)); }
    lp.classList.toggle('prov', v !== 'local');
  }
  function setSource(v) {
    // Back / forward (nav-history.js): this tab of Player mode.
    if (window.Nav && document.body.classList.contains('mode-player')) window.Nav.record(`src:${v}`, () => { if (window.Player && window.Player.toPlayer) window.Player.toPlayer(); setSource(v); });
    selectTab(v);
    pages = [];
    if (v !== 'home' && window.NabbitHome) window.NabbitHome.stop();
    if (v === 'local') { home.textContent = ''; if (window.Discovery) window.Discovery.stop(); return; }
    $('lp-ptitle').textContent = v === 'home' ? 'Nabbit Home' : v === 'discover' ? 'Nabbit Holes' : PROVIDERS[v].name;
    $('lp-pstats').textContent = '';
    if (v === 'home') { if (window.Discovery) window.Discovery.stop(); if (window.NabbitHome) window.NabbitHome.show(home); else home.textContent = ''; return; }
    if (v === 'discover') { if (window.Discovery) window.Discovery.show(home); else home.textContent = ''; return; }
    if (window.Discovery) window.Discovery.stop();
    showProvider(v);
  }

  // ---------- A provider's home ----------
  async function showProvider(v, { refresh = false } = {}) {
    const P = PROVIDERS[v], my = nav;
    if (!refresh && cache[v]) { paintHome(v, cache[v]); return; }
    home.textContent = '';
    home.append(h('p', { className: 'hm-note', textContent: `Loading your ${P.name}…` }));
    let acc;
    try { acc = (await P.account()) || { signedIn: false }; } catch { acc = { signedIn: false }; }
    if (source !== v || my !== nav) return;
    if (!acc.signedIn) { paintSignIn(v, acc); return; }
    try {
      const data = await P.home();
      cache[v] = data;
      if (source === v && my === nav) paintHome(v, data);
    } catch (e) {
      if (source !== v || my !== nav) return;
      if (/signed-out/.test(errText(e))) { delete cache[v]; paintSignIn(v, { signedIn: false, expired: true }); return; }
      home.textContent = '';
      const again = h('button', { type: 'button', className: 'ghost', textContent: 'Try again' });
      again.onclick = () => showProvider(v, { refresh: true });
      home.append(h('div', { className: 'hm-card' }, h('p', { textContent: `Couldn't load your ${P.name}: ${errText(e)}` }), again));
    }
  }
  function paintSignIn(v, acc) {
    const P = PROVIDERS[v];
    if (P.spotify) { paintSpotify(v, acc); return; }
    if (P.connect) { paintConnect(v, acc); return; }
    home.textContent = '';
    $('lp-pstats').textContent = '';
    const go = h('button', { type: 'button', className: 'primary hm-go', textContent: 'Sign in with your browser' });
    const here = h('button', { type: 'button', className: 'link-btn hm-here', textContent: 'or sign in here, in a Nabbit window' });
    const cancel = h('button', { type: 'button', className: 'link-btn hidden', textContent: 'Cancel' });
    const note = h('p', { className: 'hm-note' });
    const run = async (how) => {
      go.disabled = here.disabled = true;
      cancel.classList.toggle('hidden', how !== 'browser');
      note.textContent = how === 'browser'
        ? `Asking your browser… If you're signed in to ${P.name} there, the Nabbit extension hands it over in a few seconds. If not, ${P.name} opens in your browser: sign in there and it's picked up. The first time only, the extension may ask you to allow it (Nabbit button in the toolbar → Sign Nabbit in).`
        : 'Finish signing in in the window that opened…';
      let r;
      try { r = await P.signIn(how); } catch (e) { r = null; note.textContent = errText(e); }
      go.disabled = here.disabled = false;
      cancel.classList.add('hidden');
      if (r && r.signedIn) { delete cache[v]; showProvider(v, { refresh: true }); return; }
      if (r && r.needExtension) note.textContent = 'Signing in with your browser needs the Nabbit browser extension, connected (Settings → Browser extension). Or sign in here, in a Nabbit window.';
      else if (r) note.textContent = how === 'browser' ? 'Not signed in (cancelled, or nothing came from your browser in 15 minutes).' : 'Not signed in (the window was closed before signing in finished).';
    };
    go.onclick = () => run('browser');
    here.onclick = () => run('window');
    cancel.onclick = () => { if (api.signinCancel) api.signinCancel(P.key); };
    const card = h('div', { className: 'hm-card' },
      h('div', { className: 'album-kind', textContent: v === 'youtube' ? 'YouTube Music' : 'SoundCloud' }),
      h('h2', { className: 'ap-name', textContent: acc.expired ? 'Sign in again' : 'Your home' }),
      h('p', { textContent: acc.expired ? `Your ${P.name} sign-in has run out.` : P.pitch }),
      h('div', { className: 'hm-acts' }, go, here, cancel), note,
      h('p', { className: 'hm-note small', textContent: P.how }));
    // Searching works without signing in (the results on a page of their own; Back returns here).
    if (P.search) home.append(searchBox(v));
    home.append(card);
  }
  // My server: its address and your sign-in (or an OpenSubsonic API key).
  function paintConnect(v, acc) {
    const P = PROVIDERS[v];
    home.textContent = '';
    const field = (label, props) => { const i = h('input', { spellcheck: false, ...props }); return [h('label', { className: 'hm-f' }, h('span', { textContent: label }), i), i]; };
    const [fb, base] = field('Server address', { type: 'text', placeholder: 'http://192.168.1.20:4533 or https://music.example.com', autocomplete: 'url' });
    const [fu, user] = field('User name', { type: 'text', autocomplete: 'username' });
    const [fp, pass] = field('Password', { type: 'password', autocomplete: 'current-password' });
    const [fk, key] = field('API key (instead of a password, if your server gives you one)', { type: 'password', autocomplete: 'off' });
    fk.classList.add('hidden');
    const keyLink = h('button', { type: 'button', className: 'link-btn', textContent: 'Use an API key instead' });
    keyLink.onclick = () => { const on = fk.classList.toggle('hidden'); fu.classList.toggle('hidden', !on); fp.classList.toggle('hidden', !on); keyLink.textContent = on ? 'Use an API key instead' : 'Use a user name and password'; };
    const go = h('button', { type: 'button', className: 'primary hm-go', textContent: 'Connect' });
    const note = h('p', { className: 'hm-note' });
    const run = async () => {
      go.disabled = true;
      note.textContent = 'Connecting…';
      try {
        const useKey = !fk.classList.contains('hidden');
        await api.srvConnect(useKey ? { base: base.value, apiKey: key.value } : { base: base.value, user: user.value, password: pass.value });
        delete cache[v];
        showProvider(v, { refresh: true });
      } catch (e) { note.textContent = errText(e); go.disabled = false; }
    };
    go.onclick = run;
    for (const i of [base, user, pass, key]) i.onkeydown = (e) => { if (e.key === 'Enter') run(); };
    home.append(h('div', { className: 'hm-card hm-connect' },
      h('div', { className: 'album-kind', textContent: 'Music server' }),
      h('h2', { className: 'ap-name', textContent: acc && acc.expired ? 'Connect again' : 'Your music server' }),
      h('p', { textContent: P.pitch }),
      h('div', { className: 'hm-fields' }, fb, fu, fp, fk),
      h('div', { className: 'hm-acts' }, go, keyLink), note,
      h('p', { className: 'hm-note small', textContent: P.how })));
    setTimeout(() => base.focus(), 0);
  }
  // Spotify's two ways in, either or both: a Client ID of your own (Spotify's Web API), and the web
  // player in your browser (the extension). Shown before either is set up, and from the tab's Settings.
  async function paintSpotify(v, acc, { back = false } = {}) {
    acc = acc || {};
    const web = acc.web || {};
    const my = nav;
    home.textContent = '';
    $('lp-pstats').textContent = '';
    const btn = (text, fn, cls = 'ghost') => { const b = h('button', { type: 'button', className: cls, textContent: text }); b.onclick = fn; return b; };
    const note = h('p', { className: 'hm-note' });
    const again = async () => { let a; try { a = await api.spotifyAccount(); } catch { a = acc; } if (my === nav) paintSpotify(v, a, { back }); };
    const open = () => { delete cache[v]; showProvider(v, { refresh: true }); };
    // 1. Signing Nabbit in: Nabbit then reads the Spotify web player in a hidden window of its own.
    const webBox = h('div', { className: 'sp-part' }, h('h3', { className: 'sp-h', textContent: 'Sign in' }));
    if (web.on) {
      webBox.append(h('p', { textContent: `Signed in${acc.name ? ` as ${acc.name}` : ''}.${web.libraryAt ? ` Last read ${new Date(web.libraryAt).toLocaleString()} (${web.lists} lists).` : ''}` }),
        h('div', { className: 'hm-acts' }, btn('Sign out', async () => { await api.spotifySignOut().catch(() => {}); delete cache[v]; again(); })));
    } else {
      const go = btn('Sign in with your browser', null, 'primary hm-go');
      const here = btn('or sign in here, in a Nabbit window', null, 'link-btn hm-here');
      const cancel = btn('Cancel', () => { if (api.signinCancel) api.signinCancel('spotify'); }, 'link-btn hidden');
      const run = async (how) => {
        go.disabled = here.disabled = true;
        cancel.classList.toggle('hidden', how !== 'browser');
        note.textContent = how === 'browser'
          ? 'Asking your browser… If you’re signed in to Spotify there, the Nabbit extension hands it over in a few seconds. If not, Spotify opens in your browser: sign in there and it’s picked up. The first time only, the extension may ask you to allow it (Nabbit button in the toolbar → Sign Nabbit in).'
          : 'Finish signing in in the window that opened…';
        // Nothing from the browser after a while: most likely the extension is older than 0.7.0 (the first
        // to hand over Spotify), or hasn't been allowed to yet.
        const hint = how === 'browser' ? setTimeout(() => { note.textContent = 'Nothing from your browser yet. Signing in to Spotify from there needs Nabbit extension 0.7.0 or newer: install the updated extension (dist\\nabbit-firefox.xpi), then click its toolbar button and choose “Sign Nabbit in to Spotify”. Or Cancel and sign in here, in a Nabbit window.'; }, 20000) : null;
        let r = null;
        try { r = await api.spotifySignIn(how); } catch (e) { note.textContent = errText(e); }
        clearTimeout(hint);
        go.disabled = here.disabled = false;
        cancel.classList.add('hidden');
        if (r && r.web && r.web.on) { note.textContent = 'Signed in. Reading your Spotify…'; open(); return; }
        if (r && r.needExtension) note.textContent = 'Signing in with your browser needs the Nabbit browser extension, connected (Settings → Browser extension). Or sign in here, in a Nabbit window.';
        else if (r) note.textContent = how === 'browser' ? 'Not signed in (cancelled, or nothing came from your browser in 15 minutes).' : 'Not signed in (the window was closed before signing in finished).';
      };
      go.onclick = () => run('browser');
      here.onclick = () => run('window');
      webBox.append(h('p', { textContent: acc.expired ? 'Your Spotify sign-in has run out: sign in again.' : 'Nabbit reads your Spotify home, mixes, playlists, Liked Songs and saved albums from the Spotify web player, in a hidden, muted window of its own, and shows them here.' }),
        h('div', { className: 'hm-acts' }, go, here, cancel));
    }
    webBox.append(h('p', { className: 'hm-note small', textContent: 'Only names and song lists are read. Your sign-in stays on this PC, kept by Nabbit like its other sign-ins. Spotify’s terms don’t allow reading its site automatically: Nabbit only reads your own lists, when you open them, but it’s your call.' }));
    // 2. Optional: Spotify's Web API, with a Client ID of your own.
    const apiBox = h('details', { className: 'sp-part sp-opt' }, h('summary', { className: 'sp-h', textContent: 'Optional: your own Client ID (Spotify’s Web API)' }));
    if (acc.api) apiBox.open = true;
    if (acc.api) {
      apiBox.append(h('p', { textContent: `Connected${acc.name ? ` as ${acc.name}` : ''}, with your Client ID.` }),
        h('div', { className: 'hm-acts' }, btn('Disconnect', async () => { await api.spotifyDisconnect().catch(() => {}); delete cache[v]; again(); })));
    } else {
      const uri = acc.redirect || 'http://127.0.0.1:47816/callback';
      const copy = btn('Copy', () => { navigator.clipboard.writeText(uri).catch(() => {}); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); }, 'ghost small');
      const id = h('input', { type: 'text', spellcheck: false, placeholder: '32 letters and numbers', autocomplete: 'off', value: acc.clientId || '' });
      const go = btn('Connect', null, 'primary hm-go');
      const cancel = btn('Cancel', () => api.spotifyCancel(), 'link-btn hidden');
      go.onclick = async () => {
        go.disabled = true; cancel.classList.remove('hidden');
        note.textContent = 'Spotify’s page opened in your browser: allow Nabbit there, then come back here…';
        try { await api.spotifyConnect(id.value); open(); return; } catch (e) { const m = errText(e); note.textContent = m === 'cancelled' ? '' : m; }
        go.disabled = false; cancel.classList.add('hidden');
      };
      id.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
      apiBox.append(
        h('p', { textContent: 'Not needed when you’re signed in above. It reads your own playlists and library through Spotify’s official API instead. Spotify only lets each developer app have a few users, so you make your own (free, a minute’s work); it needs Spotify Premium.' }),
        h('ol', { className: 'sp-steps' },
          h('li', {}, 'Open ', btn('developer.spotify.com/dashboard ↗', () => api.openExternal('https://developer.spotify.com/dashboard'), 'link-btn'), ', sign in and click Create app (any name and description).'),
          h('li', {}, 'As its Redirect URI add ', h('code', { textContent: uri }), ' ', copy, ' and tick Web API, then Save.'),
          h('li', {}, 'Copy the app’s Client ID into here and click Connect.')),
        h('div', { className: 'hm-fields' }, h('label', { className: 'hm-f' }, h('span', { textContent: 'Client ID' }), id)),
        h('div', { className: 'hm-acts' }, go, cancel));
    }
    const top = back ? h('div', { className: 'hm-top' }, btn(acc.api || web.on ? '← Your Spotify' : '← Back', open, 'lp-txt hm-back')) : null;
    home.append(...[top, h('div', { className: 'hm-card hm-connect sp-card' },
      h('div', { className: 'album-kind', textContent: 'Spotify' }),
      h('h2', { className: 'ap-name', textContent: acc.expired ? 'Connect again' : 'Your Spotify' }),
      h('p', { textContent: PROVIDERS[v].pitch }), webBox, note, apiBox)].filter(Boolean));
  }
  function paintHome(v, data) {
    const P = PROVIDERS[v];
    if (v === 'soundcloud' && data && data.tabs) { paintSoundCloud(v, data); return; }
    home.textContent = '';
    const acc = data.account || {};
    $('lp-pstats').textContent = acc.name ? `Signed in as ${acc.name}` : 'Signed in';
    const refresh = h('button', { type: 'button', className: 'lp-txt dim', textContent: 'Refresh' });
    refresh.onclick = () => showProvider(v, { refresh: true });
    const out = h('button', { type: 'button', className: 'lp-txt dim', textContent: P.spotify ? 'Settings' : P.connect ? 'Disconnect' : 'Sign out' });
    out.onclick = P.spotify ? () => paintSpotify(v, acc, { back: true }) : async () => { await P.signOut().catch(() => {}); delete cache[v]; showProvider(v, { refresh: true }); };
    // Spotify's web player: read again now (a background tab in your browser, for a few seconds).
    let sync = null;
    if (P.spotify && acc.web && acc.web.on) {
      sync = h('button', { type: 'button', className: 'lp-txt dim', textContent: 'Sync now' });
      sync.title = acc.web.libraryAt ? `Last read ${new Date(acc.web.libraryAt).toLocaleString()}` : 'Read your home, mixes and playlists again';
      sync.onclick = async () => {
        sync.disabled = true; sync.textContent = 'Syncing…';
        let r = null;
        try { r = await api.spotifySync(); } catch { r = null; }
        if (r && r.ok) { delete cache[v]; if (source === v) showProvider(v, { refresh: true }); return; }
        sync.disabled = false; sync.textContent = 'Sync now';
        if (window.Player && window.Player.toast) window.Player.toast(r && r.account && !r.account.web.on ? 'Your Spotify sign-in has run out: sign in again (Settings).' : 'Couldn’t read all of your Spotify just now. Try again in a minute.');
      };
    }
    home.append(h('div', { className: 'hm-top' },
      acc.avatar ? h('img', { className: 'hm-avatar', src: acc.avatar, alt: '' }) : null,
      h('span', { className: 'hm-who', textContent: acc.name || P.name }), h('span', { className: 'lp-sp' }), sync, refresh, out));
    const secs = data.sections || [];
    const body = h('div', { className: 'hm-body' });
    const fill = (list, empty) => { body.textContent = ''; if (!list.length) body.append(h('p', { className: 'hm-note', textContent: empty })); for (const sec of list) body.append(section(v, sec)); };
    // Search: its songs, albums and artists (and playlists), on a results page (Back returns here).
    if (P.search) home.append(searchBox(v));
    home.append(body);
    fill(secs, P.spotify ? 'Nothing read from your Spotify yet. Click Sync now.'
      : P.connect ? `Nothing on your server yet (or it's still scanning your music).` : `Nothing on your ${P.name} home yet: like some songs or follow some artists there.`);
    if (P.spotify) $('lp-pstats').textContent = acc.web && acc.web.libraryAt ? `Read ${new Date(acc.web.libraryAt).toLocaleString()}` : '';
    home.scrollTop = 0;
  }
  // ---------- The SoundCloud tab, laid out as on soundcloud.com ----------
  // Home, Feed and Library along the top, the search box, and your profile's menu (Likes, Playlists,
  // Refresh, Sign out). Everything is your account's own (main.js sc-home); songs play through Nabbit's
  // player. The page you were on (and Library's list) is kept.
  const scKeep = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } };
  const scRead = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
  const agoText = (when) => {
    const t = Date.parse(when || '');
    if (!Number.isFinite(t)) return '';
    const s = Math.max(0, (Date.now() - t) / 1000);
    const [n, u] = s < 3600 ? [Math.max(1, Math.round(s / 60)), 'minute'] : s < 86400 ? [Math.round(s / 3600), 'hour'] : s < 86400 * 30 ? [Math.round(s / 86400), 'day'] : s < 86400 * 365 ? [Math.round(s / 86400 / 30), 'month'] : [Math.round(s / 86400 / 365), 'year'];
    return `${n} ${u}${n === 1 ? '' : 's'} ago`;
  };
  const LIB = [['likes', 'Likes'], ['playlists', 'Playlists'], ['albums', 'Albums'], ['history', 'History'], ['following', 'Following']];
  // A song's waveform, like SoundCloud's: read when it scrolls into view; the part played in the accent
  // colour while it's the song playing; click it to play from there (or to move along it, playing).
  function scWave(t, start) {
    const box = h('div', { className: 'sc-wave', title: 'Click to play from here' });
    const cv = h('canvas', {});
    box.append(cv);
    let bars = null, hover = -1;
    const isMe = () => { const n = window.Player && window.Player.nowPlaying; return !!(n && n.url === t.url); };
    const frac = () => { if (!isMe()) return 0; const d = window.Player.duration || t.duration || 0; return d ? Math.min(1, window.Player.playTime / d) : 0; };
    function draw() {
      if (!bars || !box.isConnected) return;
      const w = box.clientWidth, H = box.clientHeight, dpr = window.devicePixelRatio || 1;
      if (!w || !H) return;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, H);
      const cs = getComputedStyle(box);
      const on = cs.getPropertyValue('--red').trim() || '#ff2a1f', off = cs.getPropertyValue('--muted').trim() || '#888', hi = cs.getPropertyValue('--text').trim() || '#eee';
      const step = 3, n = Math.max(1, Math.floor(w / step)), top = Math.round(H * 0.7), low = H - top - 1;
      const played = frac() * w;
      for (let i = 0; i < n; i++) {
        const v = bars[Math.min(bars.length - 1, Math.floor((i / n) * bars.length))] || 0;
        const x = i * step, a = Math.max(1, Math.round(v * top)), b = Math.max(1, Math.round(v * low));
        g.fillStyle = x < played ? on : hover >= 0 && x < hover ? hi : off;
        g.globalAlpha = x < played ? 1 : hover >= 0 && x < hover ? 0.75 : 0.55;
        g.fillRect(x, top - a, 2, a);
        g.globalAlpha *= 0.45;
        g.fillRect(x, top + 1, 2, b);
      }
      g.globalAlpha = 1;
    }
    box.addEventListener('mousemove', (e) => { hover = e.clientX - box.getBoundingClientRect().left; draw(); });
    box.addEventListener('mouseleave', () => { hover = -1; draw(); });
    box.addEventListener('dblclick', (e) => e.stopPropagation());
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      const f = Math.min(1, Math.max(0, (e.clientX - box.getBoundingClientRect().left) / (box.clientWidth || 1)));
      if (isMe()) { window.Player.seek(f * (window.Player.duration || t.duration || 0)); draw(); return; }
      start();
      // Once it's playing, to where you clicked.
      const t0 = Date.now();
      const go = () => {
        if (Date.now() - t0 > 15000) return;
        const d = window.Player.duration;
        if (isMe() && window.Player.isPlaying && d > 0) { if (f > 0.01) window.Player.seek(f * d); return; }
        setTimeout(go, 200);
      };
      setTimeout(go, 200);
    });
    waveIO.observe(box);
  waveRO.observe(box);
    // Its timed comments, like SoundCloud's: the commenters' pictures along the line at their moment;
    // point at one for what they said, and while it plays each shows as the song reaches it.
    const notes = h('div', { className: 'sc-wc' });
    const pop = h('div', { className: 'sc-wc-pop' });
    box.append(notes, pop);
    let list = [], shown = null, popHover = false;
    const showNote = (c, el) => {
      if (shown === c) return;
      shown = c;
      if (!c) { pop.classList.remove('on'); return; }
      pop.textContent = '';
      pop.append(h('b', { textContent: c.author || 'Someone' }), h('span', { className: 'sc-wc-at', textContent: ` at ${clock(c.at) || '0:00'}` }), h('span', { className: 'sc-wc-text', textContent: c.text }));
      const x = el ? el.offsetLeft : (c.at / (t.duration || 1)) * box.clientWidth;
      pop.style.left = `${Math.min(Math.max(0, x - 8), Math.max(0, box.clientWidth - 280))}px`;
      pop.classList.add('on');
    };
    const loadNotes = () => {
      if (!window.api.scWaveComments || !t.id || !(t.duration > 0)) return;
      window.api.scWaveComments(t.id).then((cs) => {
        if (!Array.isArray(cs) || !cs.length) return;
        list = cs.filter((c) => c.at <= t.duration).sort((a, b) => a.at - b.at);
        for (const c of list) {
          const av = c.avatar ? h('img', { className: 'sc-wc-av', src: c.avatar, alt: '', loading: 'lazy' }) : h('span', { className: 'sc-wc-av' });
          av.style.left = `${(c.at / t.duration) * 100}%`;
          av.addEventListener('mouseenter', () => { popHover = true; showNote(c, av); });
          av.addEventListener('mouseleave', () => { popHover = false; showNote(null); });
          notes.append(av);
        }
        box.classList.add('has-notes');
      }).catch(() => {});
    };
    // (While it plays: the latest comment from the last 3 seconds.)
    box._note = () => {
      if (popHover || !list.length) return;
      if (!isMe()) { if (shown) showNote(null); return; }
      const now = window.Player.playTime;
      let c = null;
      for (const x of list) { if (x.at > now) break; if (now - x.at <= 3) c = x; }
      showNote(c);
    };
    box._reloadNotes = () => { notes.textContent = ''; list = []; showNote(null); loadNotes(); };
    box._load = () => { loadNotes(); return window.api.scWave(t.wave, 200).then((b) => { if (Array.isArray(b) && b.length) { bars = b; box.classList.add('ready'); draw(); } }).catch(() => {}); };
    box._draw = draw;
    box._me = isMe;
    return box;
  }
  // (Drawn again when its width changes: the window resized, the side panels opened or closed.)
const waveRO = new ResizeObserver((ens) => { for (const en of ens) if (en.target._draw) en.target._draw(); });
const waveIO = new IntersectionObserver((ens) => { for (const en of ens) if (en.isIntersecting) { waveIO.unobserve(en.target); en.target._load(); } }, { rootMargin: '300px' });
  // The playing song's waveform keeps up with the song (a few times a second, only while one is shown).
  let waveTick = 0;
  const waveLoop = () => {
    const shown = [...document.querySelectorAll('.sc-wave.ready')];
    if (!shown.length) { waveTick = 0; return; }
    for (const b of shown) if (b._me() || b.classList.contains('was-me')) { b.classList.toggle('was-me', b._me()); b._draw(); if (b._note) b._note(); }
    waveTick = setTimeout(waveLoop, 250);
  };
  document.addEventListener('nabbit-now', () => { if (!waveTick) waveLoop(); });
  setInterval(() => { if (!waveTick && document.querySelector('.sc-wave.ready')) waveLoop(); }, 2000);

  function paintSoundCloud(v, data) {
    const P = PROVIDERS[v], T = data.tabs || {};
    const acc = data.account || {};
    home.textContent = '';
    $('lp-pstats').textContent = acc.name ? `Signed in as ${acc.name}` : 'Signed in';
    let tab = scRead('nabbit.scTab', 'home'), lib = scRead('nabbit.scLib', 'likes');
    let libQ = '', libSort = scRead('nabbit.scSort', 'new');
    let libShown = 400; // (long lists are drawn 400 rows at a time, more as you scroll)
    if (!['home', 'feed', 'library'].includes(tab)) tab = 'home';
    if (!LIB.some(([k]) => k === lib)) lib = 'likes';
    const bar = h('div', { className: 'sc-bar' });
    const tabs = h('div', { className: 'sc-tabs', role: 'tablist' });
    tabs.setAttribute('aria-label', 'SoundCloud');
    const tabBtns = [['home', 'Home'], ['feed', 'Feed'], ['library', 'Library']].map(([k, label]) => {
      const b = h('button', { type: 'button', className: 'sc-tab', textContent: label });
      b.setAttribute('role', 'tab');
      b.dataset.k = k;
      b.onclick = () => show(k);
      tabs.append(b);
      return b;
    });
    const search = searchBox(v);
    // Your profile: its menu.
    const me = h('button', { type: 'button', className: 'sc-me' },
      acc.avatar ? h('img', { src: acc.avatar, alt: '' }) : h('span', { className: 'sc-me-ph' }),
      h('span', { className: 'sc-me-n', textContent: acc.name || 'You' }));
    me.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
    me.setAttribute('aria-haspopup', 'menu');
    me.setAttribute('aria-expanded', 'false');
    let menu = null;
    const closeMenu = () => { if (menu) { menu.remove(); menu = null; me.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); } };
    const away = (e) => { if (menu && !menu.contains(e.target) && !me.contains(e.target)) closeMenu(); };
    me.onclick = () => {
      if (menu) { closeMenu(); return; }
      menu = h('div', { className: 'lp-ctx sc-menu', role: 'menu' });
      const item = (label, fn, cls = '') => { const b = h('button', { type: 'button', className: `lp-ctx-i ${cls}`, textContent: label }); b.setAttribute('role', 'menuitem'); b.onclick = () => { closeMenu(); fn(); }; menu.append(b); };
      item('Likes', () => { lib = 'likes'; show('library'); });
      item('Playlists', () => { lib = 'playlists'; show('library'); });
      if (acc.url) item('Your profile', () => openArtistHere(acc.url, { title: acc.name }));
      menu.append(h('div', { className: 'sc-menu-sep' }));
      item('Refresh', () => showProvider(v, { refresh: true }), 'dim');
      item('Sign out', async () => { await P.signOut().catch(() => {}); delete cache[v]; showProvider(v, { refresh: true }); }, 'dim');
      bar.append(menu);
      // Snug under the button: as wide as it, its edges in line, the borders meeting.
      const br = bar.getBoundingClientRect(), mr = me.getBoundingClientRect();
      menu.style.right = `${br.right - mr.right}px`;
      menu.style.top = `${mr.bottom - br.top - 1}px`;
      menu.style.minWidth = `${mr.width}px`;
      me.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', away, true);
    };
    bar.append(tabs, search, me);
    const body = h('div', { className: 'hm-body sc-body' });
    home.append(bar, body);
    const empty = (text) => body.append(h('p', { className: 'hm-note', textContent: text }));
    function show(k) {
      tab = k; scKeep('nabbit.scTab', k); scKeep('nabbit.scLib', lib);
      for (const b of tabBtns) { const on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
      body.textContent = '';
      if (k === 'home') {
        const secs = [...((T.home && T.home.picks) || [])];
        if (T.home && T.home.history && T.home.history.length) secs.unshift({ title: 'Recently played', kind: 'songs', items: T.home.history });
        if (!secs.length) empty('Nothing here yet: play, like and follow some things on SoundCloud.');
        for (const sec of secs) body.append(section(v, sec));
      } else if (k === 'feed') feed(T.feed || []);
      else library();
      home.scrollTop = 0;
    }
    // Feed: who posted or reposted what, newest first; a song plays with the feed's songs after it.
    function feed(posts) {
      if (!posts.length) { empty('Your feed is empty: follow some artists on SoundCloud.'); return; }
      const songs = posts.filter((p) => p.item.type === 'songs').map((p) => p.item);
      const list = h('div', { className: 'sc-feed' });
      for (const p of posts) {
        const t = p.item, song = t.type === 'songs';
        const who = p.by.url ? h('button', { type: 'button', className: 'link-btn sc-who', textContent: p.by.name }) : h('b', { textContent: p.by.name });
        if (p.by.url) who.onclick = () => openArtistHere(p.by.url, { title: p.by.name });
        const what = `${p.repost ? 'reposted' : 'posted'} ${song ? 'a track' : t.kind ? `a${/^[AEIOU]/.test(t.kind) ? 'n' : ''} ${t.kind.toLowerCase()}` : 'a playlist'}`;
        const head = h('div', { className: 'sc-post-h' },
          p.by.avatar ? h('img', { className: 'sc-av', src: p.by.avatar, alt: '', loading: 'lazy' }) : h('span', { className: 'sc-av' }),
          who, h('span', { className: 'sc-dim', textContent: what }), h('span', { className: 'sc-dim sc-ago', textContent: agoText(p.at) }));
        const art = h('span', { className: 'sc-art' }, pic(t));
        const play = h('button', { type: 'button', className: 'sc-play' });
        play.setAttribute('aria-label', `Play ${t.title}`);
        play.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
        play.onclick = (e) => { e.stopPropagation(); if (song) { const i = songs.indexOf(t); window.Player.play(asItem(t), songs.map(asItem), Math.max(0, i)); } else openTile(v, t); };
        const wave = song && t.wave && window.api.scWave ? scWave(t, () => play.click()) : null;
        // Like · Repost · Comment (src/sc-sync.js); a comment made while it plays is at that moment.
        const acts = song && window.ScSync ? window.ScSync.actions(t, {
          at: () => (window.Player && window.Player.nowPlaying && window.Player.nowPlaying.url === t.url ? window.Player.playTime : null),
          done: () => { if (wave && wave._reloadNotes) wave._reloadNotes(); },
        }) : null;
        const info = h('div', { className: 'sc-post-i' },
          h('div', { className: 'sc-post-t' }, play, h('div', { className: 'sc-post-n' },
            h('span', { className: 'sc-dim', textContent: t.artist || '' }),
            h('span', { className: 'sc-post-title', textContent: t.title }))),
          wave, acts,
          h('div', { className: 'sc-dim', textContent: song ? [clock(t.duration), t.album].filter(Boolean).join(' · ') : [t.tracks ? `${t.tracks} tracks` : null, t.year].filter(Boolean).join(' · ') }));
        const row = h('article', { className: 'sc-post' }, head, h('div', { className: 'sc-post-b' }, art, info));
        if (song) {
          const body2 = row.querySelector('.sc-post-b');
          body2.dataset.playUrl = t.url;
          if (window.StreamMenu) window.StreamMenu.attach(body2, t, songs);
          body2.ondblclick = () => play.click();
        } else row.querySelector('.sc-post-b').onclick = () => openTile(v, t);
        list.append(row);
      }
      body.append(list);
    }
    // Library: your likes, playlists, albums, what you played, who you follow.
    function library() {
      const L = T.library || {};
      const pills = h('div', { className: 'sc-pills', role: 'tablist' });
      for (const [k, label] of LIB) {
        const n = (L[k] || []).length;
        const b = h('button', { type: 'button', className: `chip sc-pill${k === lib ? ' on' : ''}`, textContent: n ? `${label} ${n}` : label });
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(k === lib));
        b.onclick = () => { lib = k; libShown = 400; show('library'); };
        pills.append(b);
      }
      body.append(pills);
      // The home brings the first page of each; the whole list is read the first time you open it.
      const whole = (T.libraryAll = T.libraryAll || {});
      if (!whole[lib] && api.scLibraryAll) {
        const k = lib;
        whole[k] = 'loading';
        api.scLibraryAll(k).then((rows) => {
          if (Array.isArray(rows) && rows.length >= (L[k] || []).length) { L[k] = rows; whole[k] = true; } else whole[k] = 'failed';
          // (Shown again where you were: the list grew below you, the pills' counts too.)
          if (tab === 'library' && body.isConnected) { const keep = home.scrollTop; show('library'); home.scrollTop = keep; }
        }).catch(() => { whole[k] = 'failed'; });
      }
      const items = L[lib] || [];
      if (!items.length) { empty({ likes: 'No liked tracks yet.', playlists: 'No playlists yet.', albums: 'No albums saved yet.', history: 'Nothing played yet.', following: "You don't follow anyone yet." }[lib]); return; }
      const kind = lib === 'likes' || lib === 'history' ? 'songs' : 'tiles';
      const holder = h('div', {});
      const paintList = () => {
        let list = items;
        // Songs: filtered and sorted as the bar above says.
        if (kind === 'songs') {
          const q = libQ.trim().toLowerCase();
          if (q) list = list.filter((t) => [t.title, t.artist, t.album].some((x) => String(x || '').toLowerCase().includes(q)));
          const by = (f) => (a, b) => String(f(a) || '').localeCompare(String(f(b) || ''), undefined, { sensitivity: 'base', numeric: true });
          if (libSort === 'old') list = list.slice().reverse();
          else if (libSort === 'title') list = list.slice().sort(by((t) => t.title));
          else if (libSort === 'artist') list = list.slice().sort((a, b) => by((t) => t.artist)(a, b) || by((t) => t.title)(a, b));
          else if (libSort === 'long') list = list.slice().sort((a, b) => (b.duration || 0) - (a.duration || 0));
          else if (libSort === 'short') list = list.slice().sort((a, b) => (a.duration || 0) - (b.duration || 0));
        }
        holder.textContent = '';
        if (!list.length) { holder.append(h('p', { className: 'hm-note', textContent: `Nothing matches “${libQ.trim()}”.` })); return list; }
        const total = list.length;
        const sec = section(v, { title: LIB.find(([k]) => k === lib)[1], kind, items: list.length > libShown ? list.slice(0, libShown) : list });
        // (Library shows the whole list, not the first few)
        for (const x of sec.querySelectorAll('.extra')) x.classList.remove('extra');
        const m = sec.querySelector('.ap-more'); if (m) m.remove();
        if (whole[lib] === 'loading') sec.querySelector('.ap-title').append(h('span', { className: 'sc-loading', textContent: 'Loading the rest…' }));
        holder.append(sec);
        if (total > libShown) {
          const more = h('button', { type: 'button', className: 'ghost sc-more', textContent: `Show more (${(total - libShown).toLocaleString()} left)` });
          const grow = () => { if (!more.isConnected) return; const keep = home.scrollTop; libShown += 400; paintList(); home.scrollTop = keep; };
          more.onclick = grow;
          holder.append(more);
          try { const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); grow(); } }, { root: home, rootMargin: '600px' }); io.observe(more); } catch { /* the button still works */ }
        }
        return list;
      };
      const repaint = () => paintList();
      if (kind === 'songs') body.append(songBar(repaint));
      body.append(holder);
      repaint.last = paintList();
    }
    // Likes / History: Play, Shuffle, Add to Nabbit (kept up to date when it's in), a filter and the order.
    function songBar(repaint) {
      const all = () => (T.library[lib] || []);
      const btn = (text, fn, cls = 'ghost') => { const b = h('button', { type: 'button', className: cls, textContent: text }); b.onclick = fn; return b; };
      const playAll = (mix) => {
        const q = (repaint.last || all()).map(asItem);
        if (mix) for (let k = q.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [q[k], q[j]] = [q[j], q[k]]; }
        if (q.length) window.Player.play(q[0], q, 0);
      };
      const bar = h('div', { className: 'sc-songbar' });
      bar.append(btn('Play', () => playAll(false), 'primary'), btn('⤮ Shuffle', () => playAll(true)));
      // Add to Nabbit: your likes (or history) as a Nabbit playlist that streams them, newest first.
      const src = acc.url ? `${String(acc.url).replace(/\/$/, '')}/${lib === 'likes' ? 'likes' : 'history'}` : `https://soundcloud.com/you/${lib}`;
      const name = lib === 'likes' ? 'SoundCloud Likes' : 'SoundCloud History';
      const add = h('button', { type: 'button', className: 'ghost hm-add-nb' });
      const paintAdd = () => {
        const had = window.Player && window.Player.playlistFrom ? window.Player.playlistFrom(src) : null;
        add.textContent = had ? 'Update in Nabbit' : '+ Add to Nabbit';
        add.classList.toggle('on', !!had);
        add.title = had ? `“${had.name}” is in your playlists: bring it up to date with your ${lib} here` : `Keep your ${lib} as a Nabbit playlist (the songs stream from SoundCloud)`;
      };
      add.onclick = () => {
        if (!window.Player || !window.Player.createStreamPlaylist) return;
        const items = all().map(asItem);
        const had = window.Player.playlistFrom(src);
        if (had) { const n = window.Player.setStreamSongs(had.id, items); if (window.Player.toast) window.Player.toast(`“${had.name}” is up to date (${n} songs)`); }
        else { const pl = window.Player.createStreamPlaylist(name, items, { source: src }); if (pl && window.Player.toast) window.Player.toast(`Added “${pl.name}” to Nabbit (${pl.count} songs)`); }
        paintAdd();
      };
      paintAdd();
      bar.append(add);
      const find = h('input', { type: 'search', className: 'sc-find', placeholder: `Filter ${lib}…`, value: libQ });
      find.setAttribute('aria-label', `Filter your ${lib}`);
      let t = 0;
      find.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { libQ = find.value; repaint.last = repaint(); }, 120); });
      find.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' && find.value) { find.value = ''; libQ = ''; repaint.last = repaint(); } });
      const sort = h('select', { className: 'sc-sort' });
      sort.setAttribute('aria-label', 'Order');
      for (const [k, label] of [['new', lib === 'likes' ? 'Recently liked' : 'Recently played'], ['old', 'Oldest first'], ['title', 'Title A–Z'], ['artist', 'Artist A–Z'], ['long', 'Longest'], ['short', 'Shortest']]) sort.append(new Option(label, k));
      sort.value = libSort;
      sort.onchange = () => { libSort = sort.value; scKeep('nabbit.scSort', libSort); repaint.last = repaint(); };
      // (Two rows: what to do with them, then which and in what order.)
      return h('div', { className: 'sc-songbars' }, bar, h('div', { className: 'sc-songbar sc-songbar-find' }, find, sort));
    }
    show(tab);
  }
  // The search box for a tab: Enter (or a pause in typing) opens the results as a page of their own,
  // so Back (the ← button, the mouse's back button, Alt+←) returns to where you were. Typing more on the
  // results page changes that page rather than piling up new ones.
  function searchBox(v, value = '', onPage = false) {
    // (Searching is the bar at the top of the window now: global-search.js searches this tab when it's open.)
    if (!window.__tabSearchBoxes) return h('span', { className: 'hm-search-gone' });
    const P = PROVIDERS[v];
    const q = h('input', { type: 'search', className: 'hm-search', placeholder: v === 'server' ? 'Search your server…' : `Search ${P.name}…`, spellcheck: false, value });
    q.setAttribute('aria-label', `Search ${P.name}`);
    let t = null;
    const go = () => { const text = q.value.trim(); if (text && text !== value) openSearchHere(v, text, { replace: onPage }); };
    q.oninput = () => { clearTimeout(t); t = setTimeout(go, 700); };
    q.onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(t); go(); } };
    return q;
  }
  // The results page: songs, artists, albums and playlists for q on this tab.
  let searchKey = null;
  async function openSearchHere(v, q, { push = true, replace = false } = {}) {
    const P = PROVIDERS[v];
    if (!P || !P.search) return;
    const onSearch = pages.length && pages[pages.length - 1].type === 'search';
    replace = replace && onSearch;
    searchKey = replace && searchKey ? searchKey : `search:${v}:${Date.now()}`;
    if (window.Nav) { const key = searchKey; window.Nav.record(key, () => { searchKey = key; openSearchHere(v, q, { push: true }); }); }
    if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
    if (source !== v || !lp.classList.contains('prov')) selectTab(v); else nav++;
    if (window.Discovery) window.Discovery.stop();
    if (window.NabbitHome) window.NabbitHome.stop();
    const my = nav;
    if (push) { if (replace) pages[pages.length - 1] = { type: 'search', v, q }; else pages.push({ type: 'search', v, q }); }
    $('lp-ptitle').textContent = P.name;
    $('lp-pstats').textContent = `Search: ${q}`;
    const box = h('p', { className: 'hm-search-for' }, 'Results for ', h('b', { textContent: `“${q}”` }), ` on ${P.name}`), body = h('div', { className: 'hm-body' }, h('p', { className: 'hm-note', textContent: 'Searching…' }));
    const typing = document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('hm-search');
    home.textContent = '';
    home.append(backBar(v), box, body);
    home.scrollTop = 0;
    if (typing) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } // keep typing
    let r;
    try { r = await P.search(q); } catch (e) { if (my === nav) { body.textContent = ''; body.append(h('p', { className: 'hm-note', textContent: errText(e) })); } return; }
    if (my !== nav) return;
    body.textContent = '';
    const secs = (r && r.sections) || [];
    if (!secs.length) body.append(h('p', { className: 'hm-note', textContent: `Nothing on ${whereOf(v)} matches “${q}”.` }));
    for (const sec of secs) body.append(section(v, sec));
  }
  // A picture that tries the next one it has when one won't load, and goes (leaving the plain tile)
  // when none will.
  function pic(t) {
    const tries = [...new Set([t.thumbnail, ...(t.arts || [])].filter(Boolean))];
    if (!tries.length) return null;
    const img = h('img', { alt: '', loading: 'lazy' });
    let i = 0;
    img.onerror = () => { i++; if (i < tries.length) img.src = tries[i]; else img.remove(); };
    img.src = tries[0];
    return img;
  }
  // Liked Songs has no picture of its own: a pixel heart in the accent colour.
  const LIKED_SVG = `<svg viewBox="-0.5 -0.5 10 9" shape-rendering="crispEdges" aria-hidden="true"><rect x='1' y='0' width='1' height='1'/><rect x='2' y='0' width='1' height='1'/><rect x='6' y='0' width='1' height='1'/><rect x='7' y='0' width='1' height='1'/><rect x='0' y='1' width='1' height='1'/><rect x='1' y='1' width='1' height='1'/><rect x='2' y='1' width='1' height='1'/><rect x='3' y='1' width='1' height='1'/><rect x='5' y='1' width='1' height='1'/><rect x='6' y='1' width='1' height='1'/><rect x='7' y='1' width='1' height='1'/><rect x='8' y='1' width='1' height='1'/><rect x='0' y='2' width='1' height='1'/><rect x='1' y='2' width='1' height='1'/><rect x='2' y='2' width='1' height='1'/><rect x='3' y='2' width='1' height='1'/><rect x='4' y='2' width='1' height='1'/><rect x='5' y='2' width='1' height='1'/><rect x='6' y='2' width='1' height='1'/><rect x='7' y='2' width='1' height='1'/><rect x='8' y='2' width='1' height='1'/><rect x='0' y='3' width='1' height='1'/><rect x='1' y='3' width='1' height='1'/><rect x='2' y='3' width='1' height='1'/><rect x='3' y='3' width='1' height='1'/><rect x='4' y='3' width='1' height='1'/><rect x='5' y='3' width='1' height='1'/><rect x='6' y='3' width='1' height='1'/><rect x='7' y='3' width='1' height='1'/><rect x='8' y='3' width='1' height='1'/><rect x='1' y='4' width='1' height='1'/><rect x='2' y='4' width='1' height='1'/><rect x='3' y='4' width='1' height='1'/><rect x='4' y='4' width='1' height='1'/><rect x='5' y='4' width='1' height='1'/><rect x='6' y='4' width='1' height='1'/><rect x='7' y='4' width='1' height='1'/><rect x='2' y='5' width='1' height='1'/><rect x='3' y='5' width='1' height='1'/><rect x='4' y='5' width='1' height='1'/><rect x='5' y='5' width='1' height='1'/><rect x='6' y='5' width='1' height='1'/><rect x='3' y='6' width='1' height='1'/><rect x='4' y='6' width='1' height='1'/><rect x='5' y='6' width='1' height='1'/><rect x='4' y='7' width='1' height='1'/><rect class='sh' x='1' y='1' width='1' height='1'/><rect class='sh' x='2' y='1' width='1' height='1'/><rect class='sh' x='1' y='2' width='1' height='1'/></svg>`;
  function likedArt() {
    const n = h('span', { className: 'sp-liked' }, h('span', { className: 'sp-liked-tag', textContent: '♥ Liked' }));
    n.insertAdjacentHTML('afterbegin', LIKED_SVG);
    return n;
  }
  const asItem = (t) => (typeof playItem === 'function' ? playItem(t) : t);
  const normT = (x) => String(x || '').toLowerCase().replace(/\s*[([].*$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  // The AI tag (ai-tags.js) on a title: el back.
  const aiMark = (el, t) => { if (window.AiTags) window.AiTags.mark(el, t); return el; };
  function section(v, sec) {
    // Disliked songs and blocked artists (blocks.js) left out.
    if (window.Blocks && Array.isArray(sec.items)) sec = { ...sec, items: sec.items.filter((t) => !window.Blocks.hides(t)) };
    const box = h('section', { className: 'ap-sec hm-sec' });
    box.append(h('h3', { className: 'ap-title' }, h('span', { textContent: sec.title }), h('span', { className: 'ap-count', textContent: String(sec.items.length).padStart(2, '0') })));
    if (sec.sub) box.append(h('p', { className: 'hm-note small', textContent: sec.sub }));
    const MAX = sec.kind === 'songs' ? 8 : 12;
    if (sec.kind === 'songs') {
      const list = h('ol', { className: 'ap-songs' });
      const queue = () => sec.items.map(asItem);
      sec.items.forEach((t, i) => {
        const play = () => window.Player.play(asItem(t), queue(), i);
        const row = h('li', { className: 'ap-song' + (i >= MAX ? ' extra' : ''), tabIndex: 0, title: `Play ${t.title}` },
          typeof playButton === 'function' ? playButton(play, `Play ${t.title}`, i + 1, t.url) : h('span', { className: 'n', textContent: String(i + 1) }),
          pic(t) || h('span', { className: 'ph' }),
          h('span', { className: 'ap-st' }, aiMark(h('span', { className: 'ap-t', textContent: t.title }), t),
            h('span', { className: 'ap-s', textContent: [t.artist, t.album].filter(Boolean).join(' · ') })),
          h('span', { className: 'd', textContent: clock(t.duration) }));
        row.dataset.playUrl = t.url;
        if (window.StreamMenu) window.StreamMenu.attach(row, t, sec.items);
        row.ondblclick = play;
        row.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); play(); } };
        list.append(row);
      });
      box.append(list);
      more(box, list, sec.items.length, MAX);
      return box;
    }
    const grid = h('div', { className: 'ap-grid' });
    sec.items.forEach((t, i) => {
      const sub = t.type === 'artists' ? (t.subs || 'Artist') : [t.kind, t.artist || t.note, t.tracks ? `${t.tracks} songs` : null].filter(Boolean).join(' · ');
      const tile = h('button', { type: 'button', className: 'ap-tile' + (t.type === 'artists' ? ' is-artist' : '') + (i >= MAX ? ' extra' : '') },
        h('span', { className: 'ap-art' }, t.liked ? likedArt() : pic(t)),
        aiMark(h('span', { className: 'ap-t', textContent: t.title }), t),
        h('span', { className: 'ap-s', textContent: sub }));
      tile.title = t.type === 'artists' ? `Open ${t.title}'s artist page` : `Play ${t.title}`;
      tile.onclick = () => openTile(v, t);
      if (t.type === 'songs' && window.StreamMenu) window.StreamMenu.attach(tile, t, sec.items.filter((x) => x.type === 'songs'));
      else if (t.type !== 'artists' && t.url) tile.addEventListener('contextmenu', (e) => { e.preventDefault(); tileMenu(v, t, e.clientX, e.clientY); });
      grid.append(tile);
    });
    box.append(grid);
    more(box, grid, sec.items.length, MAX);
    return box;
  }
  function more(box, list, n, max) {
    if (n <= max) return;
    const b = h('button', { type: 'button', className: 'link-btn ap-more', textContent: `+ ${n - max} more` });
    b.onclick = () => { list.classList.add('all'); b.remove(); };
    box.append(b);
  }
  // A tile: an artist opens their page in the Music Downloader; a song plays; an album, playlist or mix
  // plays from its first song (its songs as the queue).
  // A tile: an artist opens their page, a song plays, an album / playlist / mix opens its page (all in this tab).
  function openTile(v, t) {
    if (t.type === 'artists') { openArtistHere(t.url, t); return; }
    if (t.type === 'songs') { window.Player.play(asItem(t), [asItem(t)]); return; }
    openAlbumHere(v, t);
  }
  // An album's (playlist's, mix's) songs and details: from the service's own list, else as the Music
  // Downloader reads it (a radio mix, a set that moved). → { list, meta }
  async function albumTracks(v, t) {
    let list = [], meta = {}, why = '';
    try { list = await PROVIDERS[v].tracks(t); } catch (e) { list = []; why = String((e && e.message) || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
    // (Not for Spotify: its links are read only as names, and each song would be looked up.)
    if ((!list || !list.length || !t.thumbnail || !t.artist) && t.url && !PROVIDERS[v].spotify) {
      try {
        const r = await api.musicInfo(t.url);
        if (r && r.kind === 'album') {
          const al = r.album.isAlbum !== false;
          meta = { title: r.album.title, artist: al ? r.album.artist : (r.album.uploader || null), artistLinks: r.album.artistLinks || [], thumbnail: r.album.thumbnail, year: r.album.year, kind: r.album.kind, url: r.album.webpageUrl || t.url, isAlbum: al };
          if (!list || !list.length) {
            list = r.album.entries.filter((e) => e.url).map((e) => ({ url: e.url, title: e.title, artist: e.artist || (al ? r.album.artist : null), album: al ? r.album.title : null,
              thumbnail: (al ? r.album.thumbnail : null) || e.thumbnail || null, duration: e.duration }));
          }
        } else if (r && r.kind === 'track' && (!list || !list.length)) list = [{ url: t.url, title: r.info.title, artist: r.info.artist || r.info.uploader, thumbnail: r.info.thumbnail, duration: r.info.duration }];
      } catch { /* what we have */ }
    }
    return { list: list || [], meta, why };
  }

  // A Spotify list read again in the background (main.js shows what it read before first): its page,
  // if it's the one open, shows the new songs.
  if (api.onSpotifyTracksUpdated) api.onSpotifyTracksUpdated((d) => {
    const top = pages[pages.length - 1];
    if (top && top.type === 'album' && top.v === 'spotify' && top.t && top.t.url === d.url && source === 'spotify') openAlbumHere('spotify', top.t, { push: false });
  });
  // ---------- Add to Nabbit ----------
  // An album or playlist from any source, kept as one of your Nabbit playlists that streams its songs
  // (in order, its name and where it came from kept). Once in, the page says so and opens it.
  function addToNabbit(a, items) {
    if (!window.Player || !window.Player.createStreamPlaylist) return null;
    const had = window.Player.playlistFrom && window.Player.playlistFrom(a.url);
    if (had) return had;
    const pl = window.Player.createStreamPlaylist(a.title || 'Playlist', items, { source: a.url });
    // Its cover: the album's / playlist's own picture.
    if (pl) coverFor(pl.id, a.thumbnail || (items[0] && items[0].thumbnail));
    if (pl && window.Player.toast) window.Player.toast(`Added “${pl.name}” to Nabbit (${pl.count} song${pl.count === 1 ? '' : 's'})`);
    return pl;
  }
  const coverFor = (id, pic) => { if (id && pic && window.Player.setPlaylistCoverUrl) window.Player.setPlaylistCoverUrl(id, String(pic)).catch(() => {}); };
  function addButton(a, items) {
    if (!items.length || !window.Player || !window.Player.createStreamPlaylist) return null;
    const b = h('button', { type: 'button', className: 'ghost hm-add-nb' });
    // Kept in step: added without a cover, or the page's picture changed since (a cover you chose
    // yourself stays).
    const was = window.Player.playlistFrom && window.Player.playlistFrom(a.url);
    const pic = a.thumbnail || (items[0] && items[0].thumbnail);
    if (was && pic && (!was.cover || (was.coverFrom && was.coverFrom !== pic))) coverFor(was.id, pic);
    const paint = () => {
      const had = window.Player.playlistFrom && window.Player.playlistFrom(a.url);
      b.textContent = had ? 'In Nabbit ✓' : '+ Add to Nabbit';
      b.classList.toggle('on', !!had);
      b.title = had ? `Open “${had.name}” in your playlists` : 'Keep it as one of your Nabbit playlists (its songs stream from here)';
    };
    paint();
    b.onclick = () => {
      const had = window.Player.playlistFrom && window.Player.playlistFrom(a.url);
      if (had) { window.Player.openPlaylist(had.id); return; }
      addToNabbit(a, items);
      paint();
    };
    return b;
  }
  // Right-click an album / playlist tile: open it, add it to Nabbit (or open yours), or on its site.
  let tmenu = null;
  const tmenuClose = () => { if (tmenu) { tmenu.remove(); tmenu = null; document.removeEventListener('pointerdown', tmenuAway, true); } };
  const tmenuAway = (e) => { if (tmenu && !tmenu.contains(e.target)) tmenuClose(); };
  function tileMenu(v, t, x, y) {
    tmenuClose();
    tmenu = h('div', { className: 'lp-ctx', role: 'menu' });
    const item = (label, fn) => { const b = h('button', { type: 'button', className: 'lp-ctx-i', textContent: label }); b.setAttribute('role', 'menuitem'); b.onclick = () => { tmenuClose(); fn(); }; tmenu.append(b); };
    item('Open', () => openTile(v, t));
    // Its songs, all at once (fetched first).
    const songs = async () => {
      if (window.Player && window.Player.toast) window.Player.toast(`Getting the songs of “${t.title}”…`);
      const r = await albumTracks(v, t);
      return (r.list || []).filter((x) => x && x.url && !(window.Blocks && window.Blocks.hides({ ...x, type: 'songs' }))).map(asItem);
    };
    item('Play', async () => { const q = await songs(); if (q.length) window.Player.play(q[0], q, 0); });
    item('Shuffle', async () => { const q = await songs(); for (let k = q.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [q[k], q[j]] = [q[j], q[k]]; } if (q.length) window.Player.play(q[0], q, 0); });
    item('Play next', async () => { const q = await songs(); if (q.length) window.Player.queueItems(q, true, t.title); });
    item('Add to queue', async () => { const q = await songs(); if (q.length) window.Player.queueItems(q, false, t.title); });
    const had = window.Player && window.Player.playlistFrom && window.Player.playlistFrom(t.url);
    if (had) item(`Open “${had.name}” in Nabbit`, () => window.Player.openPlaylist(had.id));
    else if (window.Player && window.Player.createStreamPlaylist) item('Add to Nabbit', () => addAlbumToNabbit(v, t));
    if (v !== 'server') item(`Open on ${PROVIDERS[v] ? PROVIDERS[v].name : 'its site'} ↗`, () => api.openExternal(t.url));
    document.body.append(tmenu);
    const r = tmenu.getBoundingClientRect();
    tmenu.style.left = `${Math.min(x, innerWidth - r.width - 6)}px`;
    tmenu.style.top = `${Math.min(y, innerHeight - r.height - 6)}px`;
    document.addEventListener('pointerdown', tmenuAway, true);
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') tmenuClose(); });
  // ---------- Playlist manager ----------
  // Every playlist of yours on the services you're signed in to (YouTube Music, SoundCloud, Spotify,
  // your server), to pick which go into Nabbit (as playlists that stream their songs, covers kept).
  // Ones already in can be brought up to date with where they came from.
  const pmMine = (v, acc, t) => {
    const owner = String(t.artist || t.note || '').trim().toLowerCase();
    const me = String((acc && acc.name) || '').trim().toLowerCase();
    if (v === 'server') return true;
    if (t.liked) return true;
    return !owner || !me || owner === me;
  };
  async function pmGather(onSource) {
    const out = [];
    await Promise.all(['youtube', 'soundcloud', 'spotify', 'server'].map(async (v) => {
      const P = PROVIDERS[v];
      if (!P) return;
      let acc = null;
      try { acc = await P.account(); } catch { acc = null; }
      if (!acc || !acc.signedIn) { onSource(v, 'signed-out'); return; }
      let data = cache[v];
      if (!data) { try { data = await P.home(); cache[v] = data; } catch { onSource(v, 'failed'); return; } }
      let items = [];
      if (data && data.tabs && data.tabs.library) items = [...(data.tabs.library.playlists || []), ...(data.tabs.library.albums || []).filter((t) => pmMine(v, acc, t))];
      else for (const sec of (data && data.sections) || []) if (sec.kind === 'tiles' && /^your playlists|playlists and albums/i.test(sec.title || '')) items.push(...sec.items);
      const seen = new Set();
      items = items.filter((t) => t && t.url && t.type !== 'artists' && t.type !== 'songs' && !seen.has(t.url) && seen.add(t.url));
      for (const t of items) out.push({ v, t, mine: pmMine(v, acc, t) });
      onSource(v, items.length);
    }));
    return out;
  }
  let pmBox = null;
  function playlistManager() {
    if (pmBox) return;
    const order = { youtube: 0, soundcloud: 1, spotify: 2, server: 3 };
    let rows = [], onlyMine = true, busy = false;
    const pick = new Set();
    pmBox = h('div', { className: 'wn-back' });
    const close = () => { if (busy || !pmBox) return; pmBox.remove(); pmBox = null; document.removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener('keydown', key, true);
    pmBox.addEventListener('pointerdown', (e) => { if (e.target === pmBox) close(); });
    const x = h('button', { type: 'button', className: 'wn-x', title: 'Close' });
    x.setAttribute('aria-label', 'Close');
    x.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    x.onclick = close;
    const note = h('p', { className: 'pm-note', textContent: 'Looking for your playlists…' });
    const mineBox = h('input', { type: 'checkbox', checked: true });
    const tools = h('div', { className: 'pm-tools' },
      h('label', { className: 'check pm-mine' }, mineBox, h('span', { textContent: 'Only ones I made' })));
    const allBtn = h('button', { type: 'button', className: 'link-btn', textContent: 'Select all new' });
    const noneBtn = h('button', { type: 'button', className: 'link-btn', textContent: 'None' });
    tools.append(allBtn, noneBtn);
    const list = h('ul', { className: 'pm-list' });
    const status = h('span', { className: 'pm-status' });
    const go = h('button', { type: 'button', className: 'primary', textContent: 'Add to Nabbit', disabled: true });
    const foot = h('div', { className: 'wn-foot pm-foot' }, status, go);
    const box = h('div', { className: 'wn pm', role: 'dialog' },
      h('div', { className: 'wn-head' }, h('div', {}, h('div', { className: 'wn-kick', textContent: 'All your platforms' }), h('h2', { textContent: 'Playlist manager' })), x),
      h('div', { className: 'pm-body' }, note, tools, list), foot);
    box.setAttribute('aria-modal', 'true');
    pmBox.append(box);
    document.body.append(pmBox);
    const had = (t) => (window.Player.playlistFrom ? window.Player.playlistFrom(t.url) : null);
    const keyOf = (r) => `${r.v}|${r.t.url}`;
    const paintFoot = () => {
      const n = [...pick].length;
      const upd = rows.filter((r) => pick.has(keyOf(r)) && had(r.t)).length;
      go.disabled = busy || !n;
      go.textContent = !n ? 'Add to Nabbit' : upd === n ? `Update ${n} in Nabbit` : upd ? `Add ${n - upd} · update ${upd}` : `Add ${n} to Nabbit`;
    };
    const rowState = new Map(); // key → the row's state line
    function paint() {
      list.textContent = '';
      rowState.clear();
      const shown = rows.filter((r) => !onlyMine || r.mine).sort((a, b) => order[a.v] - order[b.v]);
      let lastV = null;
      for (const r of shown) {
        if (r.v !== lastV) { lastV = r.v; list.append(h('li', { className: 'pm-src', textContent: PROVIDERS[r.v].name })); }
        const k = keyOf(r), in_ = had(r.t);
        const cb = h('input', { type: 'checkbox', checked: pick.has(k) });
        cb.dataset.k = k;
        cb.onchange = () => { if (cb.checked) pick.add(k); else pick.delete(k); paintFoot(); };
        const state = h('span', { className: `pm-state${in_ ? ' in' : ''}`, textContent: in_ ? 'In Nabbit ✓' : '' });
        rowState.set(k, state);
        const sub = [r.t.kind || 'Playlist', r.mine ? null : r.t.artist || r.t.note, r.t.tracks ? `${r.t.tracks} songs` : null].filter(Boolean).join(' · ');
        list.append(h('li', { className: 'pm-row' }, h('label', { className: 'pm-lab' }, cb,
          h('span', { className: 'pm-pic' }, r.t.liked ? likedArt() : pic(r.t)),
          h('span', { className: 'pm-txt' }, h('b', { textContent: r.t.title }), h('i', { textContent: sub }))), state));
      }
      if (!shown.length && rows.length) list.append(h('li', { className: 'pm-none', textContent: 'None made by you here: untick “Only ones I made” to see the ones you saved.' }));
      paintFoot();
    }
    mineBox.onchange = () => { onlyMine = mineBox.checked; paint(); };
    allBtn.onclick = () => { for (const r of rows) if ((!onlyMine || r.mine) && !had(r.t)) pick.add(keyOf(r)); paint(); };
    noneBtn.onclick = () => { pick.clear(); paint(); };
    const where = {};
    pmGather((v, n) => { where[v] = n; }).then((got) => {
      if (!pmBox) return;
      rows = got;
      const names = Object.entries(where);
      const out = names.filter(([, n]) => n === 'signed-out').map(([v]) => PROVIDERS[v].name);
      const bad = names.filter(([, n]) => n === 'failed').map(([v]) => PROVIDERS[v].name);
      note.textContent = !rows.length && out.length === names.length ? 'Sign in to YouTube Music, SoundCloud or Spotify (or connect your server) in the Player to see your playlists here.'
        : [`${rows.length} playlist${rows.length === 1 ? '' : 's'} found.`, out.length ? `Not signed in: ${out.join(', ')}.` : '', bad.length ? `Couldn't read: ${bad.join(', ')}.` : ''].filter(Boolean).join(' ');
      paint();
    });
    go.onclick = async () => {
      const todo = rows.filter((r) => pick.has(keyOf(r)));
      if (!todo.length || busy) return;
      busy = true; paintFoot(); x.disabled = true;
      let added = 0, updated = 0, failed = 0;
      for (const r of todo) {
        const k = keyOf(r), state = rowState.get(k);
        if (state) { state.className = 'pm-state busy'; state.textContent = 'Reading…'; }
        status.textContent = `${added + updated + failed + 1} of ${todo.length}`;
        try {
          const { list: songs, meta } = await albumTracks(r.v, r.t);
          const al = meta.isAlbum !== false && /album|ep|single/i.test(r.t.kind || '');
          const items = (songs || []).map((y) => asItem({ ...y, album: y.album || (al ? r.t.title : null), thumbnail: y.thumbnail || (al ? r.t.thumbnail : null) }));
          if (!items.length) throw new Error('no songs');
          const was = had(r.t);
          const picUrl = r.t.thumbnail || meta.thumbnail || (items[0] && items[0].thumbnail);
          if (was) { window.Player.setStreamSongs(was.id, items); if (picUrl && (!was.cover || (was.coverFrom && was.coverFrom !== picUrl))) coverFor(was.id, picUrl); updated++; }
          else { const pl = window.Player.createStreamPlaylist(r.t.title || 'Playlist', items, { source: r.t.url }); if (pl) coverFor(pl.id, picUrl); added++; }
          if (state) { state.className = 'pm-state in'; state.textContent = `${was ? 'Updated' : 'Added'} · ${items.length} song${items.length === 1 ? '' : 's'}`; }
          pick.delete(k);
        } catch {
          failed++;
          if (state) { state.className = 'pm-state bad'; state.textContent = "Couldn't read its songs"; }
        }
      }
      busy = false; x.disabled = false;
      for (const cb of list.querySelectorAll('.pm-row input[type=checkbox]')) cb.checked = pick.has(cb.dataset.k); // (the ones that failed stay picked)
      status.textContent = [added ? `${added} added` : '', updated ? `${updated} updated` : '', failed ? `${failed} couldn't be read` : ''].filter(Boolean).join(' · ');
      paintFoot();
    };
  }
  window.PlaylistManager = { open: playlistManager };
  if ($('lib-pm')) $('lib-pm').addEventListener('click', (e) => { e.stopPropagation(); playlistManager(); });
  // From a song's menu (stream-menu.js): its album added, read first.
  async function addAlbumToNabbit(v, t) {
    const had = window.Player && window.Player.playlistFrom && window.Player.playlistFrom(t.url);
    if (had) { if (window.Player.toast) window.Player.toast(`“${had.name}” is already in Nabbit`); return had; }
    const { list, meta } = await albumTracks(v, t);
    const a = { title: t.title || meta.title || 'Album', url: t.url, thumbnail: t.thumbnail || meta.thumbnail || null };
    const al = meta.isAlbum !== false && !/playlist|mix|station/i.test(t.kind || meta.kind || '');
    const items = (list || []).map((x) => asItem({ ...x, album: x.album || (al ? a.title : null), thumbnail: x.thumbnail || (al ? t.thumbnail || meta.thumbnail : null) }));
    if (!items.length) { if (window.Player && window.Player.toast) window.Player.toast(`Couldn't read ${a.title}'s songs.`); return null; }
    return addToNabbit(a, items);
  }
  // ---------- An album's page, in this tab ----------
  // Cover, title, artist (opens their page here), songs, length and year; Play / Shuffle, a song plays
  // from there on; Download… opens it in the Music Downloader.
  async function openAlbumHere(v, t, { push = true } = {}) {
    if (!t || !t.url) return;
    if (window.Nav) window.Nav.record(`album:${t.url}`, () => openAlbumHere(v, t));
    if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
    if (source !== v || !lp.classList.contains('prov')) selectTab(v); else nav++;
    if (window.Discovery) window.Discovery.stop();
    if (window.NabbitHome) window.NabbitHome.stop();
    const my = nav;
    if (push) pages.push({ type: 'album', v, t });
    $('lp-ptitle').textContent = PROVIDERS[v].name;
    $('lp-pstats').textContent = '';
    home.textContent = '';
    home.append(backBar(v), h('p', { className: 'hm-note', textContent: `Opening ${t.title || 'the album'}…` }));
    const { list, meta, why } = await albumTracks(v, t);
    if (my !== nav) return;
    const a = { ...meta, ...Object.fromEntries(Object.entries({ title: t.title, artist: t.artist || t.note, thumbnail: t.thumbnail, year: t.year, kind: t.kind }).filter(([, x]) => x)) };
    a.title = a.title || meta.title || 'Album';
    a.url = t.url;
    const al = meta.isAlbum !== false && !/playlist|mix|station/i.test(a.kind || '');
    const items = list.map((x) => asItem({ ...x, album: x.album || (al ? a.title : null), thumbnail: x.thumbnail || (al ? a.thumbnail : null) }));
    const total = list.reduce((n, x) => n + (Number(x.duration) || 0), 0);
    const where = v === 'server' ? 'My server' : v === 'soundcloud' ? 'SoundCloud' : v === 'spotify' ? 'Spotify' : 'YouTube Music';
    const play = (i = 0) => { if (items.length) window.Player.play(items[i], items, i); };
    const btn = (text, fn, cls = 'ghost') => { const b = h('button', { type: 'button', className: cls, textContent: text }); b.onclick = fn; return b; };
    const shuffle = () => { const q = items.slice(); for (let k = q.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [q[k], q[j]] = [q[j], q[k]]; } if (q.length) window.Player.play(q[0], q, 0); };
    // Your server: each song's original file downloaded (one job each); else the Music Downloader.
    const dl = v === 'server'
      ? btn('Download', () => { for (const x of items) if (window.quickDownloadSong) window.quickDownloadSong(x); })
      : btn('Download…', () => window.Player.toMusic(() => { if (typeof musicOpen === 'function') musicOpen(a.url, { ...t, title: a.title }, false); }));
    dl.title = v === 'server' ? 'Save the songs’ original files to your Music folder' : 'Open it in the Music Downloader, to download its songs';
    const out = v === 'server' ? null : btn(`Open on ${where} ↗`, () => api.openExternal(a.url));
    const add = addButton(a, items);
    // The artist: their page here (their link, else a search by name).
    const links = (meta.artistLinks && meta.artistLinks.length ? meta.artistLinks : t.artistLinks) || [];
    const who = h('div', { className: 'meta-line hm-al-artist' });
    if (links.length) links.forEach((x, i) => { if (i) who.append(', '); const b = h('button', { type: 'button', className: 'link-btn artist-link', textContent: x.name }); b.onclick = () => (x.url ? openArtistHere(x.url, { title: x.name }) : openArtistNamed(x.name)); who.append(b); });
    else if (a.artist) { const b = h('button', { type: 'button', className: 'link-btn artist-link', textContent: a.artist }); b.onclick = () => openArtistNamed(String(a.artist).split(/\s*(?:,|&| x | feat\.?)\s*/i)[0]); who.append(b); }
    const stats = [list.length ? `${list.length} ${list.length === 1 ? 'song' : 'songs'}` : null, total ? longClock(total) : null, a.year].filter(Boolean).join(' · ');
    const box = h('div', { className: 'hm-album artist-page' });
    box.append(backBar(v), h('header', { className: 'ap-head' },
      albumPic(a, t, list),
      h('div', { className: 'ap-meta' },
        h('div', { className: 'album-kind', textContent: `${a.kind || (al ? 'Album' : 'Playlist')} · ${where}` }),
        h('h2', { className: 'ap-name', textContent: a.title }),
        who.childNodes.length ? who : null,
        stats ? h('div', { className: 'meta-line dim', textContent: stats }) : null,
        h('div', { className: 'ap-btns' }, btn('Play', () => play(0), 'primary hm-al-play'), btn('⤮ Shuffle', shuffle), dl, out, add))));
    let showRows = null;
    // The song whose title was clicked: picked out, and scrolled to.
    const f = t.focus;
    const focusAt = f ? list.findIndex((x) => (f.url && x.url === f.url)) : -1;
    const focusIdx = focusAt >= 0 || !f ? focusAt : list.findIndex((x) => normT(x.title) === normT(f.title));
    if (!list.length) box.append(h('div', { className: 'hm-card' }, h('p', { textContent: why || `Couldn't read ${a.title}'s songs.` })));
    else {
      const ol = h('ol', { className: 'ap-songs hm-al-songs' });
      // A long playlist (thousands of songs): only the rows on screen are in the page (lazy-list.js).
      showRows = () => window.LazyList.virtual(ol, list.length, (i) => {
        const x = list[i];
        const row = h('li', { className: 'ap-song', tabIndex: 0, title: `Play ${x.title}` },
          typeof playButton === 'function' ? playButton(() => play(i), `Play ${x.title}`, i + 1, x.url) : h('span', { className: 'n', textContent: String(i + 1) }),
          al ? null : (x.thumbnail ? h('img', { src: x.thumbnail, alt: '', loading: 'lazy' }) : h('span', { className: 'ph' })),
          h('span', { className: 'ap-st' }, h('span', { className: 'ap-t', textContent: x.title }),
            h('span', { className: 'ap-s', textContent: al && x.artist === a.artist ? '' : (x.artist || '') })),
          h('span', { className: 'd', textContent: clock(x.duration) }));
        if (al) row.classList.add('no-pic');
        row.dataset.playUrl = x.url;
        if (window.StreamMenu) window.StreamMenu.attach(row, { ...x, album: x.album || (al ? a.title : null), albumUrl: x.albumUrl || (al ? a.url : null), artistLinks: x.artistLinks && x.artistLinks.length ? x.artistLinks : (al ? links : []), thumbnail: x.thumbnail || (al ? a.thumbnail : null) }, list);
        // On its own album's page the title isn't a link (it's there already).
        if (al) { const tt = row.querySelector('.sl-t'); if (tt) { tt.classList.remove('sl-t'); tt.removeAttribute('title'); } }
        if (i === focusIdx) row.classList.add('sl-focus');
        row.onclick = (e) => { if (!e.target.closest('button')) play(i); };
        row.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); play(i); } };
        return row;
      }, { onShow: () => { if (typeof markPlaying === 'function') markPlaying(); } });
      box.append(ol);
    }
    home.textContent = '';
    home.append(box);
    home.scrollTop = 0;
    const rowsV = showRows ? showRows() : null;
    if (rowsV && focusIdx >= 0) { if (window.Nav && window.Nav.cancelScroll) window.Nav.cancelScroll(); requestAnimationFrame(() => { if (my === nav) rowsV.scrollTo(focusIdx); }); }
    if (typeof markPlaying === 'function') markPlaying();
    moreAlbums(v, box, a, links, my);
  }
  // The cover: the album's own picture (or the tile's others), else, for a mix or playlist without one
  // (or one that won't load), its first four songs' covers as a square of four; else the first song's.
  function albumPic(a, t, list) {
    const box = h('div', { className: 'ap-pic hm-al-pic' });
    if (t.liked) { box.append(likedArt()); return box; }
    const own = [...new Set([a.thumbnail, ...(t.arts || [])].filter(Boolean))];
    const songs = [...new Set(list.map((x) => x.thumbnail).filter(Boolean))];
    const mosaic = () => {
      box.textContent = '';
      if (songs.length >= 4) box.append(h('span', { className: 'hm-al-mos' }, ...songs.slice(0, 4).map((u) => h('img', { src: u, alt: '', onerror() { this.style.visibility = 'hidden'; } }))));
      else if (songs.length) box.append(h('img', { src: songs[0], alt: '', onerror() { this.remove(); } }));
      else box.classList.add('empty');
    };
    if (!own.length) { mosaic(); return box; }
    const img = h('img', { alt: '' });
    let i = 0;
    img.onerror = () => { i++; if (i < own.length) img.src = own[i]; else mosaic(); };
    img.src = own[0];
    box.append(img);
    return box;
  }
  // At the bottom of an album's page: the artist's other albums, singles and EPs (from their page).
  async function moreAlbums(v, box, a, links, my) {
    let url = (links.find((x) => x.url) || {}).url || null;
    const name = (links[0] && links[0].name) || String(a.artist || '').split(/\s*(?:,|&| x | feat\.?)\s*/i)[0];
    if (!url && name && v === 'youtube') {
      try { const r = await api.musicSearch(name, 'artists', 'ytmusic'); const hit = (r || []).find((x) => x.type === 'artists' && x.url); url = hit ? hit.url : null; } catch { url = null; }
    }
    if (!url || my !== nav) return;
    let page = null;
    try { page = await api.musicArtist(url); } catch { page = null; }
    if (!page || my !== nav) return;
    const seen = new Set([a.url]);
    const items = [];
    for (const sec of page.sections || []) {
      if (sec.kind === 'songs') continue;
      for (const t of sec.items || []) {
        if (!t || !t.url || t.type === 'artists' || t.type === 'songs' || seen.has(t.url) || (t.title && t.title === a.title)) continue;
        seen.add(t.url);
        items.push({ ...t, artist: t.artist || page.name, artistLinks: t.artistLinks && t.artistLinks.length ? t.artistLinks : [{ name: page.name, url }] });
      }
    }
    if (!items.length) return;
    const sec = section(v, { title: `More albums from ${page.name || name}`, kind: 'tiles', items });
    sec.classList.add('hm-more');
    box.append(sec);
  }

  // ---------- An artist's page, in the YouTube Music (or SoundCloud) tab ----------
  // Songs play (the section as the queue), albums / playlists open their page, related
  // artists open here too; Back goes to the artist before, then to your home. "Download…" opens the
  // same page in the Music Downloader.
  const tabFor = (url) => (isSrv(url) ? 'server' : /soundcloud\.com/i.test(String(url || '')) ? 'soundcloud' : 'youtube');
  async function openArtistHere(url, hint = {}, { push = true } = {}) {
    if (!url) return;
    if (window.Nav) window.Nav.record(`artist:${url}`, () => openArtistHere(url, hint));
    const v = tabFor(url);
    if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
    if (source !== v || !lp.classList.contains('prov')) selectTab(v); else nav++;
    if (window.Discovery) window.Discovery.stop();
    if (window.NabbitHome) window.NabbitHome.stop();
    const my = nav;
    if (push) pages.push({ type: 'artist', url, hint });
    $('lp-ptitle').textContent = PROVIDERS[v].name;
    $('lp-pstats').textContent = '';
    home.textContent = '';
    home.append(backBar(v), h('p', { className: 'hm-note', textContent: `Opening ${hint.title || hint.name || 'the artist'}…` }));
    let page;
    try { page = await api.musicArtist(url); } catch (e) {
      if (my !== nav) return;
      home.textContent = '';
      home.append(backBar(v), h('div', { className: 'hm-card' }, h('p', { textContent: `Couldn't open the artist page: ${errText(e)}` })));
      return;
    }
    if (my !== nav) return;
    if (!page.thumbnail && hint.thumbnail) page.thumbnail = hint.thumbnail;
    if (!page.url) page.url = url;
    const box = h('div', { className: 'hm-artist artist-page' });
    const dl = v === 'server' ? null : h('button', { type: 'button', className: 'ghost ap-out', textContent: 'Download…', title: 'Open this page in the Music Downloader, to download songs and albums' });
    if (dl) dl.onclick = () => window.Player.toMusic(() => { if (typeof openArtist === 'function') openArtist(page.url, { title: page.name, thumbnail: page.thumbnail }); });
    const withArtist = (x) => ({ ...x, artist: x.artist || page.name, artistLinks: x.artistLinks && x.artistLinks.length ? x.artistLinks : [{ name: page.name, url: page.url }] });
    window.nabbitArtistPage(page, box, {
      top: backBar(v),
      extra: dl ? [dl] : [],
      openArtist: (u, t) => openArtistHere(u, t),
      itemTitle: (t) => (t.type === 'songs' || !t.type ? `Play ${t.title}` : `Open ${t.title}`),
      openItem: (t, list, node) => {
        if (t.type === 'songs' || !t.type || (t.duration && !t.tracks)) {
          const songs = list.filter((x) => x.type === 'songs' || !x.type).map((x) => asItem(withArtist(x)));
          const i = Math.max(0, songs.findIndex((x) => x.url === t.url));
          window.Player.play(songs[i] || asItem(withArtist(t)), songs.length ? songs : [asItem(withArtist(t))], i);
        } else openAlbumHere(v, t);
      },
    });
    home.textContent = '';
    home.append(box);
    home.scrollTop = 0;
  }
  function backBar(v) {
    const back = h('button', { type: 'button', className: 'lp-txt hm-back' });
    const prev = pages.length > 1 ? pages[pages.length - 2] : null;
    const name = (p) => (p.type === 'search' ? `“${p.q}”` : (p.type === 'album' ? p.t.title : p.hint.title || p.hint.name) || (p.type === 'album' ? 'the album' : 'the artist'));
    back.textContent = prev ? `← Back to ${name(prev)}` : PROVIDERS[v].connect && !PROVIDERS[v].spotify ? `← ${PROVIDERS[v].name}` : `← Your ${PROVIDERS[v].name} home`;
    back.onclick = () => {
      pages.pop();
      const last = pages[pages.length - 1];
      if (last && last.type === 'album') openAlbumHere(last.v, last.t, { push: false });
      else if (last && last.type === 'search') openSearchHere(last.v, last.q, { push: false });
      else if (last) openArtistHere(last.url, last.hint, { push: false });
      else {
        // Back on the tab's home: noted, so the mouse's back / forward buttons agree with this one.
        if (window.Nav) window.Nav.record(`src:${v}`, () => { if (window.Player && window.Player.toPlayer) window.Player.toPlayer(); setSource(v); });
        selectTab(v); showProvider(v);
      }
    };
    return h('div', { className: 'hm-top' }, back);
  }
  // By name (a song's artist with no link): YouTube Music's best match.
  async function openArtistNamed(name) {
    name = String(name || '').trim();
    if (!name) return;
    let list = [];
    try { list = await api.musicSearch(name, 'artists', 'ytmusic'); } catch { list = []; }
    const a = (list || []).find((x) => x.type === 'artists' && x.url);
    if (a) openArtistHere(a.url, a);
    else if (window.Player && window.Player.toast) window.Player.toast(`${name} wasn't found on YouTube Music.`);
  }

  // The artists you like on each signed-in service (from its home: likes, recently played, feed), for
  // Discovery: { name, weight, from }. The homes are loaded for it when they aren't yet.
  async function likedArtists() {
    const out = [];
    for (const v of Object.keys(PROVIDERS)) {
      if (!cache[v]) { try { const a = await PROVIDERS[v].account(); if (a.signedIn) cache[v] = await PROVIDERS[v].home(); } catch { /* not signed in */ } }
      for (const sec of (cache[v] && cache[v].sections) || []) {
        if (sec.kind !== 'songs') continue;
        const w = /like/i.test(sec.title) ? 3 : /played/i.test(sec.title) ? 2 : 1;
        for (const t of sec.items) {
          const name = String((t.artistLinks && t.artistLinks[0] && t.artistLinks[0].name) || t.artist || '').split(/\s*(?:,|&|\+| x | feat\.?| ft\.?)\s*/i)[0].trim();
          if (name) out.push({ name, weight: w, from: PROVIDERS[v].name, url: v === 'youtube' && t.artistLinks && t.artistLinks[0] ? t.artistLinks[0].url : null });
        }
      }
    }
    return out;
  }
  // A page of its own in this pane (Clean up): no tab lit; a tab or the sidebar goes back.
  function showPage(title, fill, key = title) {
    if (window.Nav) window.Nav.record(`page:${key}`, () => showPage(title, fill, key));
    if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
    if (window.NabbitHome) window.NabbitHome.stop();
    if (window.Discovery) window.Discovery.stop();
    source = 'page';
    nav++;
    pages = [];
    for (const b of seg.children) { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); }
    lp.classList.add('prov');
    $('lp-ptitle').textContent = title;
    $('lp-pstats').textContent = '';
    home.textContent = '';
    home.scrollTop = 0;
    fill(home);
  }
  // New lists from the Spotify web player: the tab's home shows them (when it's what's showing).
  if (api.onSpotifyChanged) {
    let t = null;
    // Quietly: read first, then redrawn where you were (it used to blank the page and jump to the top
    // each time the hidden web player finished a read).
    const here = () => source === 'spotify' && !pages.length && lp.classList.contains('prov') && !home.querySelector('.sp-card, .hm-note');
    api.onSpotifyChanged(() => {
      delete cache.spotify; clearTimeout(t);
      t = setTimeout(async () => {
        if (!here()) return;
        const my = nav;
        let data;
        try { data = await PROVIDERS.spotify.home(); } catch { return; }
        if (!here() || my !== nav) return;
        cache.spotify = data;
        const top = home.scrollTop, q = home.querySelector('input');
        const typing = q && document.activeElement === q ? q.value : null;
        if (typing != null) return; // not while you're typing a search
        paintHome('spotify', data);
        home.scrollTop = top;
      }, 1200);
    });
  }
  window.Sources = { search: (v, q) => openSearchHere(v, q), canSearch: (v) => !!(PROVIDERS[v] && PROVIDERS[v].search), nameOf: (v) => (PROVIDERS[v] ? PROVIDERS[v].name : ''), set: setSource, get: () => source, page: showPage, likedArtists, peek: (v) => cache[v] || null, openArtist: (url, hint) => openArtistHere(url, hint || {}), openArtistNamed, openAlbum: (v, t) => openAlbumHere(v, t), addAlbumToNabbit, refresh: () => { if (PROVIDERS[source]) showProvider(source, { refresh: true }); } };
  setSource(source);
})();
