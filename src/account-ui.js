// Your Nabbit account (main.js: account-*; account.js): made once, the first time Nabbit opens (or
// once after the update): a username and password, which are your Soulseek login too, then one click
// for each thing to connect (Remote access, YouTube Music, SoundCloud, Spotify). After that it never
// asks again. Settings → Account has the same list, a new password, and an optional lock (asks for
// the password when Nabbit starts). Settings → Remote access is Nabbit's own Tailscale (main.js: net-*).
(() => {
  const api = window.api;
  if (!api || !api.accountGet) return;
  const $ = (id) => document.getElementById(id);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const clean = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const X_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

  // ---------- A dialog (the same frame as the app's others) ----------
  let box = null;
  function dialog(kick, title, { closable = true } = {}) {
    close(true);
    box = h('div', { className: 'wn-back acct-back' });
    const x = h('button', { type: 'button', className: 'wn-x', title: 'Close' });
    x.innerHTML = X_SVG;
    x.setAttribute('aria-label', 'Close');
    x.onclick = () => close();
    x.hidden = !closable;
    const body = h('div', { className: 'acct-body' });
    const foot = h('div', { className: 'wn-foot acct-foot' });
    const w = h('div', { className: 'wn acct', role: 'dialog' },
      h('div', { className: 'wn-head' }, h('div', {}, h('div', { className: 'wn-kick', textContent: kick }), h('h2', { textContent: title })), x), body, foot);
    w.setAttribute('aria-modal', 'true');
    box.append(w);
    document.body.append(box);
    box._closable = closable;
    return { body, foot, x };
  }
  function close(force = false) {
    if (!box) return;
    if (!force && !box._closable) return;
    box.remove();
    box = null;
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box && box._closable) { e.stopPropagation(); close(); } }, true);
  const btn = (text, cls, fn) => { const b = h('button', { type: 'button', className: cls, textContent: text }); b.onclick = fn; return b; };
  function field(label, input) { return h('label', { className: 'acct-f' }, h('span', { className: 'acct-lab', textContent: label }), input); }
  function passBox(placeholder = '') {
    const i = h('input', { type: 'password', autocomplete: 'new-password', placeholder, spellcheck: false });
    const eye = h('button', { type: 'button', className: 'acct-eye', title: 'Show' });
    eye.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    eye.onclick = () => { i.type = i.type === 'password' ? 'text' : 'password'; eye.classList.toggle('on', i.type === 'text'); eye.title = i.type === 'password' ? 'Show' : 'Hide'; };
    const wrap = h('span', { className: 'acct-pass' }, i, eye);
    wrap.input = i;
    return wrap;
  }

  // ---------- 1. Your Nabbit account ----------
  async function showCreate({ fromSettings = false } = {}) {
    const st = await api.accountGet().catch(() => ({}));
    const { body, foot } = dialog('Welcome to Nabbit', 'Your Nabbit account');
    body.append(h('p', { className: 'acct-note', textContent: 'One username and password for Nabbit on this PC. It\'s your Soulseek login too: a new name becomes a Soulseek account the first time it signs in.' }));
    const user = h('input', { type: 'text', autocomplete: 'username', spellcheck: false, maxLength: 30, value: (st.slsk && st.slsk.user) || '' });
    const pass = passBox();
    const slskName = h('input', { type: 'text', spellcheck: false, maxLength: 30 });
    const slskRow = field('Soulseek name (just for Soulseek)', slskName);
    slskRow.hidden = true;
    const msg = h('p', { className: 'acct-msg', role: 'status' });
    const choices = h('div', { className: 'acct-choices' });
    body.append(field('Username', user), field('Password', pass), slskRow, msg, choices);
    if (st.slsk && st.slsk.user) body.append(h('p', { className: 'acct-hint', textContent: `Filled in with your Soulseek name (${st.slsk.user}): type its password to keep using that account.` }));
    const create = btn('Create', 'primary', go);
    const skip = btn(fromSettings ? 'Cancel' : 'Skip for now', 'ghost', async () => { if (!fromSettings) await api.accountSkip().catch(() => {}); close(true); });
    foot.append(skip, create);
    setTimeout(() => (user.value ? pass.input : user).focus(), 50);
    for (const i of [user, pass.input, slskName]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } e.stopPropagation(); });
    async function go() {
      msg.textContent = 'Signing in to Soulseek…';
      msg.className = 'acct-msg';
      choices.textContent = '';
      create.disabled = skip.disabled = true;
      let r;
      try { r = await api.accountCreate({ user: user.value, pass: pass.input.value, soulseekUser: slskRow.hidden ? '' : slskName.value }); } catch (e) { r = { error: clean(e) }; }
      create.disabled = skip.disabled = false;
      if (r.error) { msg.textContent = r.error; msg.className = 'acct-msg bad'; return; }
      if (r.soulseek && (r.soulseek.taken || r.soulseek.bad)) {
        msg.textContent = r.soulseek.taken ? `“${slskRow.hidden ? user.value : slskName.value}” is already taken on Soulseek (or it's yours with another password).` : r.soulseek.message;
        msg.className = 'acct-msg bad';
        choices.append(
          btn('Pick another name for everything', 'ghost small', () => { slskRow.hidden = true; slskName.value = ''; user.focus(); user.select(); choices.textContent = ''; msg.textContent = ''; }),
          btn('Keep it, pick a Soulseek name', 'ghost small', () => { slskRow.hidden = false; slskName.value = `${user.value.trim()}_nabbit`.slice(0, 30); slskName.focus(); slskName.select(); choices.textContent = ''; msg.textContent = ''; }));
        return;
      }
      const note = r.soulseek && r.soulseek.offline ? "Soulseek couldn't be reached just now: it signs in with your account as soon as it can." : '';
      // Next: your Nabbit in Discord (skipped when it's set up already), then the rest to connect.
      if (window.DbotSetup && !(window.DbotSetup.state && window.DbotSetup.state.hasToken)) showBot({ then: () => showConnect({ note }) });
      else showConnect({ note });
    }
  }

  // ---------- 2. Your Nabbit in Discord (discord-bot-ui.js: the same checklist as Settings) ----------
  function showBot({ then = null, back = null } = {}) {
    const { body, foot } = dialog('Your Nabbit account', 'Your Nabbit in Discord');
    body.append(h('p', { className: 'acct-note', textContent: 'Your Nabbit becomes a bot in Discord: what you play, friends listening along, song requests, and the Nabbit server. About a minute, and optional (Settings → Discord bot has it too).' }));
    const steps = h('div', { className: 'db-steps acct-db' });
    const acts = h('div', { className: 'row lf-acts' });
    const tok = h('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: 'Bot → Reset Token → Copy, then paste here' });
    const msg = h('p', { className: 'acct-msg', role: 'status' });
    tok.addEventListener('keydown', (e) => e.stopPropagation());
    tok.addEventListener('change', async () => {
      const v = tok.value; tok.value = '';
      if (!v.trim()) return;
      msg.textContent = 'Checking…'; msg.className = 'acct-msg';
      try { await window.DbotSetup.token(v); msg.textContent = ''; } catch (e) { msg.textContent = clean(e); msg.className = 'acct-msg bad'; }
    });
    body.append(acts, msg, steps, field('Or paste the token', tok)); // (the button first: no scrolling to find it)
    const nextB = btn(then ? 'Next' : 'Done', 'primary', () => { live.stop(); if (then) then(); else if (back) back(); else close(true); });
    const skipB = btn(back ? 'Back' : 'Skip for now', 'ghost', () => { live.stop(); if (back) back(); else if (then) then(); else close(true); });
    foot.append(skipB, nextB);
    // Kept live: ticks as each step is done (the token copied in the portal, online, …).
    const live = window.DbotSetup.mount(steps, acts, (st) => {
      if (!steps.isConnected) { live.stop(); return; }
      const online = st.state === 'online';
      nextB.textContent = online ? `${then ? 'Next' : 'Done'} ✓` : then ? 'Next' : 'Done';
      if (st.state === 'error') { msg.textContent = st.error === 'bad-token' ? 'Discord didn\'t take that token: copy the newest one (it changes on every Reset Token).' : String(st.error || 'Something went wrong.'); msg.className = 'acct-msg bad'; }
    });
  }

  // ---------- 3. Connect your stuff ----------
  async function showConnect({ note = '' } = {}) {
    const { body, foot } = dialog('Your Nabbit account', 'Connect your stuff');
    body.append(h('p', { className: 'acct-note', textContent: 'One click each, all optional: anything you skip can be connected later in Settings → Account.' }));
    if (note) body.append(h('p', { className: 'acct-hint', textContent: note }));
    const list = h('ul', { className: 'acct-list' });
    body.append(list);
    foot.append(btn('Done', 'primary', () => close(true)));
    const rows = connectRows();
    for (const r of rows) list.append(r.li);
    paintRows(rows);
    const off = onStatus(() => { if (!list.isConnected) { off(); return; } paintRows(rows); });
  }
  // The things to connect: each { li, paint() }.
  const STATUS_FNS = new Set();
  const onStatus = (fn) => { STATUS_FNS.add(fn); return () => STATUS_FNS.delete(fn); };
  const tellStatus = () => { for (const f of [...STATUS_FNS]) { try { f(); } catch { /* one */ } } };
  if (api.onNetStatus) api.onNetStatus(tellStatus);
  if (api.onSlskStatus) api.onSlskStatus(tellStatus);
  function connectRows() {
    const row = (name, sub, act) => {
      const state = h('span', { className: 'acct-state' });
      const b = act ? btn('Connect', 'ghost small', async () => { b.disabled = true; try { await act(); } catch { /* says so below */ } b.disabled = false; setTimeout(tellStatus, 400); }) : null;
      const li = h('li', { className: 'acct-row' }, h('span', { className: 'acct-name' }, h('b', { textContent: name }), h('i', { textContent: sub })), state, b);
      return { li, state, b };
    };
    const slskR = row('Soulseek', 'Your Nabbit login', null);
    const netR = row('Remote access', 'Nabbit\'s own Tailscale: share links without the app', () => api.netLogin());
    const ytR = row('YouTube Music', 'Your home, mixes and playlists', () => api.ytmSignIn());
    const scR = row('SoundCloud', 'Your feed, likes and playlists', () => api.scSignIn());
    const spR = row('Spotify', 'Your playlists and Liked Songs', async () => { close(true); if (window.Player && window.Player.toPlayer) window.Player.toPlayer(); if (window.Sources) window.Sources.set('spotify'); });
    // (discord-bot-ui.js loads after this file: looked for when clicked)
    const dbR = api.dbotGet ? row('Discord bot', 'Your Nabbit in Discord: friends, listening together', async () => { if (window.DbotSetup) showBot({ back: () => showConnect() }); }) : null;
    const all = [
      { r: slskR, get: async () => { const s = await api.accountGet(); return s.slsk && s.slsk.user ? (s.slsk.online ? `✓ ${s.slsk.user}` : `${s.slsk.user} · not online now`) : 'Not set'; }, done: (t) => t.startsWith('✓') },
      { r: netR, get: async () => { const n = api.netStatus ? await api.netStatus() : null; if (!n) return 'Not available'; if (!n.have) return 'Not built yet (see Settings → Remote access)'; if (n.state === 'Running') return `✓ ${n.dns || n.name}`; if (n.state === 'NeedsLogin') return 'Waiting for you to sign in (your browser)'; if (n.on && n.state !== 'off') return 'Connecting…'; return 'Not connected'; }, done: (t) => t.startsWith('✓'), noBtn: (t) => /Not built|Not available/.test(t) },
      { r: ytR, get: async () => { const a = await api.ytmAccount(); return a && a.signedIn ? `✓ ${a.name || 'Signed in'}` : 'Not signed in'; }, done: (t) => t.startsWith('✓') },
      { r: scR, get: async () => { const a = await api.scAccount(); return a && a.signedIn ? `✓ ${a.name || 'Signed in'}` : 'Not signed in'; }, done: (t) => t.startsWith('✓') },
      { r: spR, get: async () => { const a = api.spotifyAccount ? await api.spotifyAccount() : null; return a && a.signedIn ? `✓ ${a.name || 'Connected'}` : 'Not connected'; }, done: (t) => t.startsWith('✓') },
      ...(dbR ? [{ r: dbR, get: async () => { const s = await api.dbotGet(); if (!s || !s.hasToken) return 'Not set up'; if (s.state === 'online') return `✓ ${s.bot ? s.bot.name : 'Online'}`; return s.state === 'error' ? 'Needs a look' : 'Connecting…'; }, done: (t) => t.startsWith('✓') }] : []),
    ];
    return all.map((x) => ({ li: x.r.li, paint: async () => { let t = '…'; try { t = await x.get(); } catch { t = '—'; } x.r.state.textContent = t; x.r.li.classList.toggle('done', x.done(t)); if (x.r.b) x.r.b.hidden = x.done(t) || !!(x.noBtn && x.noBtn(t)); } }));
  }
  function paintRows(rows) { for (const r of rows) r.paint(); }

  // ---------- The lock (only when you turned it on) ----------
  async function showLock() {
    const { body, foot } = dialog('Nabbit is locked', 'Welcome back', { closable: false });
    box.classList.add('acct-locked');
    const st = await api.accountGet().catch(() => ({}));
    body.append(h('p', { className: 'acct-note', textContent: `Type the password for ${st.user || 'your account'} to open Nabbit.` }));
    const pass = passBox();
    const msg = h('p', { className: 'acct-msg', role: 'status' });
    body.append(field('Password', pass), msg);
    const go = btn('Unlock', 'primary', unlock);
    foot.append(go);
    pass.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); unlock(); } e.stopPropagation(); });
    setTimeout(() => pass.input.focus(), 50);
    async function unlock() {
      go.disabled = true;
      const r = await api.accountUnlock(pass.input.value).catch(() => ({ wrong: true }));
      go.disabled = false;
      if (r.ok) { close(true); paintSettings(); return; }
      pass.input.select();
      msg.className = 'acct-msg bad';
      msg.textContent = r.wait ? `${r.wrong ? 'Wrong password. ' : ''}Try again in ${r.wait} s.` : 'Wrong password.';
    }
  }

  // ---------- Settings → Account ----------
  const sec = $('st-account');
  async function paintSettings() {
    dispatchEvent(new Event('nabbit-account')); // (the name in the sidebar: me-chip.js)
    if (!sec) return;
    const st = await api.accountGet().catch(() => null);
    const out = sec.querySelector('.acct-set');
    if (!out || !st) return;
    out.textContent = '';
    if (!st.exists) {
      out.append(h('p', { className: 'hint small', textContent: 'One username and password for Nabbit on this PC, and your Soulseek login too. Then one click each for what to connect.' }),
        h('div', { className: 'row' }, btn('Make your Nabbit account…', 'ghost', () => showCreate({ fromSettings: true }))));
      return;
    }
    out.append(h('p', { className: 'acct-who' }, 'Signed in as ', h('b', { textContent: st.user }), st.slsk && st.slsk.user && !st.slsk.same ? ` · Soulseek: ${st.slsk.user}` : ''));
    out.append(h('div', { className: 'row' }, btn('Connections…', 'ghost', () => showConnect())));
    // A new password
    const pwBox = h('div', { className: 'acct-pw' });
    const old = passBox('Current password');
    const nu = passBox('New password');
    const pmsg = h('span', { className: 'hint small' });
    const save = btn('Change password', 'ghost small', async () => {
      save.disabled = true;
      const r = await api.accountPassword({ old: old.input.value, pass: nu.input.value }).catch((e) => ({ error: clean(e) }));
      save.disabled = false;
      if (r.error) { pmsg.textContent = r.error; return; }
      old.input.value = nu.input.value = '';
      pmsg.textContent = r.soulseek ? (r.soulseek.ok ? 'Changed, on Soulseek too.' : `Changed here; Soulseek: ${r.soulseek.error}`) : 'Changed.';
    });
    if (st.lock) pwBox.append(old);
    pwBox.append(nu, save, pmsg);
    out.append(h('h3', { className: 'acct-h', textContent: 'Password' }), pwBox);
    // The lock
    const lockIn = h('input', { type: 'checkbox', checked: !!st.lock });
    lockIn.onchange = async () => { await api.accountLock(lockIn.checked).catch(() => {}); paintSettings(); };
    out.append(h('label', { className: 'check' }, lockIn, ' Lock Nabbit: ask for the password when it starts'));
    // Start over
    const reset = btn('Start over…', 'linkish', async () => {
      if (!confirm('Remove your Nabbit account? Your sign-ins to Soulseek, YouTube Music, SoundCloud and the rest stay as they are.')) return;
      await api.accountReset().catch(() => {});
      paintSettings();
    });
    out.append(h('p', { className: 'hint small' }, 'Forgot your password? Set a new one above', st.lock ? ' (turn the lock off first, with the old one), or ' : ', or ', reset, '.'));
  }

  // ---------- Settings → Remote access ----------
  const net = $('st-net');
  async function paintNet(n) {
    if (!net || !api.netStatus) return;
    n = n || (await api.netStatus().catch(() => null));
    if (!n) return;
    const status = $('net-status'), onIn = $('net-on'), signIn = $('net-signin'), signOut = $('net-signout'), missing = $('net-missing'), ctl = $('net-control');
    missing.classList.toggle('hidden', !!n.have);
    onIn.checked = !!n.on;
    onIn.disabled = !n.have;
    if (document.activeElement !== ctl) ctl.value = n.control || '';
    const text = !n.have ? 'Not built yet' : !n.on ? 'Off' : n.state === 'Running' ? `Connected as ${n.dns || n.name}` : n.state === 'NeedsLogin' ? 'Sign in to Tailscale in your browser to finish' : n.state === 'error' || n.state === 'Error' ? `Stopped: ${n.error || 'unknown'}` : n.state === 'missing' ? 'Not built yet' : 'Connecting…';
    status.textContent = text;
    status.classList.toggle('ok', n.state === 'Running');
    signIn.classList.toggle('hidden', !(n.on && n.state === 'NeedsLogin'));
    signOut.classList.toggle('hidden', !(n.on && n.state === 'Running'));
  }
  if (net) {
    $('net-on').addEventListener('change', async (e) => paintNet(await api.netSet({ on: e.target.checked })));
    $('net-signin').addEventListener('click', async () => paintNet(await api.netLogin()));
    $('net-signout').addEventListener('click', async () => { if (confirm('Sign this Nabbit out of Tailscale? Share links stop until you sign in again.')) paintNet(await api.netLogout()); });
    $('net-control').addEventListener('change', async (e) => paintNet(await api.netSet({ control: e.target.value })));
    $('net-control').addEventListener('keydown', (e) => e.stopPropagation());
    if (api.onNetStatus) api.onNetStatus((n) => paintNet(n));
    paintNet();
  }

  // ---------- At start ----------
  (async () => {
    paintSettings();
    const st = await api.accountGet().catch(() => null);
    if (!st) return;
    if (st.locked) { showLock(); return; }
    // The first time (or once after the update): after Nabbit has settled.
    if (!st.exists && !st.skipped) setTimeout(() => { if (!box) showCreate(); }, 2500);
  })();
  window.NabbitAccount = { create: () => showCreate({ fromSettings: true }), connect: () => showConnect(), bot: () => showBot(), refresh: paintSettings };
})();
