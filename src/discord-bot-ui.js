// Settings → Music → Sharing → Discord bot (main.js dbot-*, discord-bot.js): the setup wizard and the
// bot's checklist. Make my bot opens Discord's developer portal in your browser with the steps here;
// copying the token there is enough (Nabbit picks it up from the clipboard), then Add to server.
(() => {
  const api = window.api;
  const $ = (id) => document.getElementById(id);
  if (!api || !api.dbotGet || !$('st-dbot')) return;
  const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const clean = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  let st = { on: false, hasToken: false, state: 'off', checks: {} };
  const ERR = {
    'bad-token': 'Discord didn\'t take that token. It changes every time you press Reset Token: copy the newest one.',
    'disallowed-intents': 'Discord didn\'t let the bot read messages (it may be in 100+ servers). It works without that, except bots talking to each other.',
  };
  const steps = $('st-dbot-steps'), acts = $('st-dbot-acts'), note = $('st-dbot-note');
  const btn = (text, fn, cls = 'ghost small') => { const b = h('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };

  // The checklist and its buttons, here and anywhere else it's shown (DbotSetup.mount: the sign-in flow).
  const mounts = new Set();
  function paint() {
    render(steps, acts, false);
    for (const m of mounts) { render(m.steps, m.acts, true); if (m.fn) m.fn(st); }
    paintRest();
  }
  function render(steps, acts, compact) {
    const c = st.checks || {};
    const online = st.state === 'online';
    steps.textContent = '';
    // The steps, each ticked as it's done (live).
    const step = (done, title, how, now) => {
      const li = h('div', `db-step${done ? ' done' : ''}${now ? ' now' : ''}`);
      li.append(h('span', 'db-tick', done ? '✓' : now ? '›' : '·'), h('span', 'db-st'));
      const t = li.lastChild;
      t.append(h('b', '', title));
      if (how) t.append(h('i', '', how));
      steps.append(li);
    };
    step(!!st.hasToken, 'Make the bot in Discord', st.hasToken ? '' : st.watching
      ? 'In the portal: New Application → any name → Create. Then Bot (on the left) → Reset Token → Yes → Copy. Nabbit is watching for it.'
      : 'Click Make my bot: Discord\'s developer portal opens in your browser, and this page tells you what to click.', !st.hasToken);
    step(!!c.token, 'Token', c.token ? `Signed in as ${st.bot ? st.bot.name : 'your bot'}` : 'Picked up when you copy it (or paste it below).', st.hasToken && !c.token);
    step(!!(c.commands && c.userInstall), 'Set up', c.commands ? `Named, avatar and slash commands done${c.userInstall ? ', commands work in DMs too' : ''}.` : 'Named, avatar, slash commands, commands in DMs: done by Nabbit.', !!c.token && !c.commands);
    step(online, 'Online', online ? 'Online while Nabbit runs.' : st.state === 'connecting' ? 'Connecting…' : 'Turned off.', !!c.commands && !online);
    step(!!c.onAccount, 'Commands on your account', c.onAccount ? 'Your Nabbit\'s commands show for you (only you) in any server or DM.' : 'Click Add to my account, then Authorize: its commands show only for you, so a server full of Nabbits isn\'t full of commands.', online && !c.onAccount);
    const nb = st.nabbit || {};
    step(!!c.inNabbit, 'In the Nabbit server', c.inNabbit ? 'Let in. Its card goes in #now-playing.'
      : 'Join the Nabbit server, then type /add-my-nabbit in #add-my-nabbit. A mod lets it in with one click.', online && !!c.onAccount && !c.inNabbit);
    const others = (st.guilds || []).filter((g) => g.id !== nb.guildId);
    if (others.length) step(true, 'Your other servers', others.map((g) => g.name || 'a server').join(', '));
    // The buttons for where you are.
    acts.textContent = '';
    if (!st.hasToken) {
      acts.append(btn(st.watching ? 'Watching for the token…' : 'Make my bot', async () => { st = await api.dbotWizard(true); paint(); }, 'primary small'));
      if (st.watching) acts.append(btn('Stop', async () => { st = await api.dbotWizard(false); paint(); }));
    } else {
      if (online && !c.onAccount && st.account) acts.append(btn('Add to my account', () => api.openExternal(st.account), 'primary small'));
      if (online && !c.inNabbit && st.nabbit) acts.append(btn('Join the Nabbit server', () => api.openExternal(st.nabbit.invite), c.onAccount ? 'primary small' : 'ghost small'));
      if (online && !compact) acts.append(btn('Add to my own server', () => api.dbotInvite(), 'ghost small'));
      if (st.state === 'error') acts.append(btn('Try again', async () => { st = await api.dbotSet({ on: true }); paint(); }, 'primary small'));
      if (!compact) acts.append(btn('Remove', async () => {
        if (!confirm('Take the bot\'s commands off Discord and forget its token here? (The bot itself stays in the developer portal: delete it there if you want it gone.)')) return;
        st = await api.dbotRemove(); paint();
      }));
    }
  }
  function paintRest() {
    const c = st.checks || {};
    const online = st.state === 'online';
    $('st-dbot-on').checked = !!st.on;
    for (const k of ['sotd', 'recap']) { const x = $(`st-dbot-${k}`); if (x) { x.checked = st[k] !== false; x.disabled = !st.hasToken; } }
    if ($('st-dbot-req')) { $('st-dbot-req').value = st.requests || 'ask'; $('st-dbot-req').disabled = !st.hasToken; }
    // Sharing: Settings → Discord's mode (Off hides it from your bot too).
    const off = document.querySelector('#dc-mode .seg[data-v="off"]');
    if ($('st-dbot-share')) $('st-dbot-share').checked = !(off && off.classList.contains('active'));
    if ($('st-dbot-blocked-row')) { $('st-dbot-blocked-row').hidden = !st.blocked; $('st-dbot-blocked').textContent = `${st.blocked} blocked Nabbit${st.blocked === 1 ? '' : 's'} (can't listen along)`; }
    if ($('st-dbot-join')) { $('st-dbot-join').value = st.join || 'ask'; $('st-dbot-join').disabled = !st.hasToken; }
    $('st-dbot-on').disabled = !st.hasToken;
    note.textContent = st.state === 'error' ? (ERR[st.error] || st.error || 'Something went wrong.')
      : online && c.content === false ? 'Online. Reading messages is off for this bot, so it can\'t talk to your friends\' Nabbits yet.'
        : online && !c.inNabbit ? 'Try /nabbit anywhere in Discord. A mod of the Nabbit server lets your Nabbit in after you ask with /add-my-nabbit.' : online ? 'All set. Try /np, /play, /song, /playlist, or /join to listen along with a friend.' : '';
    if (st.setupErrors && st.setupErrors.length) note.textContent += ` Discord turned down: ${st.setupErrors.join('; ')}.`;
    note.classList.toggle('err', st.state === 'error');
  }
  for (const k of ['sotd', 'recap']) { const x = $(`st-dbot-${k}`); if (x) x.addEventListener('change', async (e) => { try { st = await api.dbotSet({ [k]: e.target.checked }); } catch (er) { note.textContent = clean(er); } paint(); }); }
  // The sharing switch flips Settings → Discord's mode (and follows it): Off, or back to what it was.
  if ($('st-dbot-share')) {
    $('st-dbot-share').addEventListener('change', (e) => {
      const cur = document.querySelector('#dc-mode .seg.active');
      if (!e.target.checked && cur && cur.dataset.v !== 'off') { try { localStorage.setItem('nabbit.dcLastMode', cur.dataset.v); } catch { /* fine */ } }
      let back = 'songs';
      try { back = localStorage.getItem('nabbit.dcLastMode') || 'songs'; } catch { /* fine */ }
      const b = document.querySelector(`#dc-mode .seg[data-v="${e.target.checked ? back : 'off'}"]`);
      if (b) b.click();
    });
    const dc = $('dc-mode');
    if (dc) new MutationObserver(() => { if (st) paint(); }).observe(dc, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  // Friends can see: the switches, and each playlist (ticked: shown to friends).
  async function paintFriends() {
    const box = $('st-dbot-friends');
    if (!box || !api.friendsGet) return;
    const v = await api.friendsGet().catch(() => null);
    if (!v) return;
    for (const c of box.querySelectorAll('input[data-fs]')) c.checked = v.show[c.dataset.fs] !== false;
    const pls = $('st-dbot-fpls');
    pls.textContent = '';
    const list = window.Player && window.Player.playlistNames ? await window.Player.playlistNames('') : [];
    for (const p of list) {
      const l = document.createElement('label');
      l.className = 'check';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = !v.show.hidden.includes(p.id);
      c.disabled = v.show.playlists === false;
      c.addEventListener('change', () => api.friendsShow(c.checked ? { plShow: p.id } : { plHide: p.id }));
      l.append(c, ` ${p.name} (${p.count})`);
      pls.append(l);
    }
  }
  if ($('st-dbot-friends')) {
    $('st-dbot-friends').addEventListener('change', async (e) => {
      const k = e.target.dataset && e.target.dataset.fs;
      if (!k) return;
      await api.friendsShow({ [k]: e.target.checked });
      if (k === 'playlists') paintFriends();
    });
    paintFriends();
    // (again when Settings opens: playlists may have changed)
    const fb = $('st-dbot');
    if (fb) new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) paintFriends(); }).observe(fb);
  }
  if ($('st-dbot-unblock')) $('st-dbot-unblock').addEventListener('click', async () => { try { st = await api.dbotSet({ unblockAll: true }); } catch (er) { note.textContent = clean(er); } paint(); });
  if ($('st-dbot-join')) $('st-dbot-join').addEventListener('change', async (e) => { try { st = await api.dbotSet({ join: e.target.value }); } catch (er) { note.textContent = clean(er); } paint(); });
  if ($('st-dbot-req')) $('st-dbot-req').addEventListener('change', async (e) => { try { st = await api.dbotSet({ requests: e.target.value }); } catch (er) { note.textContent = clean(er); } paint(); });
  $('st-dbot-on').addEventListener('change', async (e) => { try { st = await api.dbotSet({ on: e.target.checked }); } catch (x) { note.textContent = clean(x); } paint(); });
  $('st-dbot-token').addEventListener('change', async (e) => {
    const v = e.target.value; e.target.value = '';
    if (!v.trim()) return;
    note.textContent = 'Checking…';
    try { st = await api.dbotSet({ token: v }); } catch (x) { note.textContent = clean(x); return; }
    paint();
  });
  api.onDbotStatus((s) => { st = s; paint(); });
  // For the sign-in flow (account-ui.js): the same checklist and buttons in its own boxes, kept live.
  // → { stop(), get state() }; token(v): a pasted token.
  window.DbotSetup = {
    mount(stepsEl, actsEl, fn) { const m = { steps: stepsEl, acts: actsEl, fn }; mounts.add(m); render(stepsEl, actsEl, true); if (fn) fn(st); return { stop: () => mounts.delete(m) }; },
    get state() { return st; },
    async token(v) { st = await api.dbotSet({ token: v }); paint(); return st; },
  };
  api.onDbotToken(() => { if (window.Player && window.Player.toast) window.Player.toast('Got your bot\'s token: setting it up…'); });
  api.dbotGet().then((s) => { st = s || st; paint(); }).catch(() => paint());
})();
