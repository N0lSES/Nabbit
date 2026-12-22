// Game playlists (Settings → Game playlists): a game of yours starts → its playlist plays; you quit →
// back to what you were playing (or pause, or keep going). main.js watches for the games (game-watch.js)
// and tells this window; the rules are kept in Nabbit's settings.
(() => {
  const $ = (id) => document.getElementById(id);
  const box = $('gm-list');
  if (!box) return;
  if (!window.api || !window.api.gamesGet) { $('st-games').classList.add('hidden'); return; }
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '')); return n; };
  let rules = [], nowId = null, lists = [];
  const toast = (t) => { if (window.Player && window.Player.toast) window.Player.toast(t); };

  async function refresh() {
    let r;
    try { r = await window.api.gamesGet(); } catch { return; }
    if (!r || !r.supported) { $('st-games').classList.add('hidden'); return; }
    rules = r.rules; nowId = r.now;
    try { lists = (await window.api.plGet()).map((p) => ({ id: p.id, name: p.name })); } catch { lists = []; }
    paint();
  }
  const save = async () => { rules = await window.api.gamesSet(rules); paint(); };

  function select(options, value, onChange, label) {
    const s = h('select', { title: label });
    s.setAttribute('aria-label', label);
    for (const [v, t] of options) s.append(h('option', { value: v, textContent: t, selected: v === value }));
    s.onchange = () => onChange(s.value);
    return s;
  }
  function paint() {
    box.textContent = '';
    if (!rules.length) { box.append(h('p', { className: 'hint small', textContent: 'No games yet. Start a game, then pick it below — or browse for its .exe.' })); return; }
    for (const r of rules) {
      const on = h('input', { type: 'checkbox', checked: r.on, title: 'On' });
      on.setAttribute('aria-label', `${r.name} on`);
      on.onchange = () => { r.on = on.checked; save(); };
      const pl = select([['', '— Pick a playlist —'], ...lists.map((p) => [p.id, p.name])], r.playlist, (v) => { r.playlist = v; save(); }, `Playlist for ${r.name}`);
      const mix = h('label', { className: 'check gm-mix', title: 'Shuffle the playlist' }, h('input', { type: 'checkbox', checked: r.shuffle, onchange: (e) => { r.shuffle = e.target.checked; save(); } }), 'Shuffle');
      const quit = select([['back', 'Quit: back to my music'], ['pause', 'Quit: pause'], ['keep', 'Quit: keep playing']], r.onQuit, (v) => { r.onQuit = v; save(); }, 'When you quit the game');
      const busy = select([['switch', 'Already playing: switch'], ['keep', 'Already playing: keep mine']], r.busy, (v) => { r.busy = v; save(); }, 'If music is already playing when the game starts');
      const del = h('button', { type: 'button', className: 'link-btn gm-del', textContent: '✕', title: `Remove ${r.name}` });
      del.onclick = () => { rules = rules.filter((x) => x !== r); save(); };
      const name = h('b', { className: 'gm-name', textContent: r.name, title: r.steam ? `Steam game ${r.steam}` : r.exe });
      const live = r.id === nowId ? h('span', { className: 'gm-live', textContent: '● Running' }) : null;
      box.append(h('div', { className: 'gm-row' + (r.on ? '' : ' off') }, on, name, live, pl, mix, quit, busy, del));
    }
  }
  function add(rule) {
    const dupe = rules.find((r) => (rule.steam && r.steam === rule.steam) || (rule.exe && r.exe === rule.exe));
    if (dupe) { toast(`${dupe.name} is already on the list`); return; }
    rules.push({ ...rule, playlist: '', shuffle: true, onQuit: 'back', busy: 'switch', on: true });
    save();
  }
  $('gm-browse').onclick = async () => {
    const f = await window.api.gamesBrowse();
    if (!f) return;
    const exe = f.replace(/^.*[\\/]/, '');
    add({ exe, name: exe.replace(/\.exe$/i, '') });
  };
  $('gm-pick').onclick = async () => {
    const pick = $('gm-picker');
    pick.classList.remove('hidden');
    pick.textContent = 'Looking at what’s running…';
    let r;
    try { r = await window.api.gamesRunning(); } catch { pick.textContent = 'Couldn’t list what’s running.'; return; }
    pick.textContent = '';
    const choose = (rule) => { pick.classList.add('hidden'); add(rule); };
    if (r.steam) pick.append(h('button', { type: 'button', className: 'gm-pickrow steam', textContent: `${r.steam.name || `Steam game ${r.steam.id}`} · Steam`, onclick: () => choose({ steam: r.steam.id, name: r.steam.name || `Steam game ${r.steam.id}` }) }));
    for (const p of r.procs) {
      const label = p.title ? `${p.title} · ${p.exe}` : p.exe;
      pick.append(h('button', { type: 'button', className: 'gm-pickrow', textContent: label, onclick: () => choose({ exe: p.exe, name: (p.title || p.exe.replace(/\.exe$/, '')).slice(0, 60) }) }));
    }
    if (!pick.childNodes.length) pick.append(h('p', { className: 'hint small', textContent: 'No games running. Start one, then try again.' }));
    pick.append(h('button', { type: 'button', className: 'link-btn', textContent: 'Close', onclick: () => pick.classList.add('hidden') }));
  };

  // ---------- A game starts / stops ----------
  let before = null, startedFor = null;
  window.api.onGameEvent(async (ev) => {
    const r = ev && ev.rule, P = window.Player;
    if (!r || !P) return;
    nowId = ev.type === 'start' ? r.id : null;
    if (!$('st-games').classList.contains('hidden')) paint();
    if (ev.type === 'start') {
      if (r.busy === 'keep' && P.isPlaying) { toast(`${r.name} started — kept your music playing`); startedFor = null; return; }
      before = P.snapshot();
      const ok = await P.playPlaylist(r.playlist, { shuffle: r.shuffle }).catch(() => false);
      const plName = (lists.find((p) => p.id === r.playlist) || {}).name || 'its playlist';
      if (!ok) { toast(`${r.name} started, but ${plName} has nothing to play`); startedFor = null; return; }
      startedFor = r.id;
      toast(`🎮 ${r.name}: playing ${plName}`);
      if (window.NabbitPet && window.NabbitPet.say) window.NabbitPet.say(`${r.name}? Let's go!`);
    } else if (ev.type === 'stop' && startedFor === r.id) {
      startedFor = null;
      if (r.onQuit === 'pause') P.pause();
      else if (r.onQuit === 'back') { if (before) P.restore(before); else P.pause(); }
      before = null;
    }
  });
  refresh();
  // Playlists made or renamed meanwhile show up when Settings is opened again.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.GamePlaylists = { refresh };
})();
