// Last.fm stats (Player → Last.fm stats): your whole scrobble history, fetched once (then only what's new)
// and kept on this PC, as numbers, charts, top lists, records and finds. Any public Last.fm profile can
// be looked at too. main.js fetches and works it out (lfs-*; lastfm-stats.js).
(() => {
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== '' && k !== false)); return n; };
  const errText = (e) => String((e && e.message) || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString();
  const api = window.api;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const longDate = (iso) => { try { return new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return iso; } };
  const monthName = (k) => { const [y, m] = k.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };
  let root = null, user = '', range = 'all', seq = 0;

  const openArtist = (name) => { if (window.Sources) window.Sources.openArtistNamed(name); };
  function card(title, ...kids) { return h('section', { className: 'hp-card' }, title ? h('h3', { className: 'ap-title' }, h('span', { textContent: title })) : null, ...kids); }
  function bars(values, labels, cls = '') {
    const max = Math.max(1, ...values), peak = values.indexOf(Math.max(...values));
    const every = Math.ceil(labels.length / 14);
    const box = h('div', { className: `hp-bars ${cls}` });
    values.forEach((v, i) => box.append(h('div', { className: `hp-bar${i === peak && v ? ' peak' : ''}`, title: `${labels[i]}: ${fmt(v)}` },
      h('span', { className: 'hp-bar-fill', style: `height:${Math.max(v ? 2 : 0, (v / max) * 100)}%` }), h('span', { className: 'hp-bar-l', textContent: i % every === 0 ? labels[i] : '' }))));
    return box;
  }
  function topList(items, kind) {
    const max = items.length ? items[0].plays : 1;
    const ol = h('ol', { className: 'hp-list' });
    items.forEach((x, i) => {
      const pic = h('span', { className: 'hp-pic' });
      if (x.image) { const img = h('img', { src: x.image, alt: '', loading: 'lazy' }); img.onerror = () => img.remove(); pic.append(img); }
      const li = h('li', { className: `hp-row${i >= 15 ? ' lf-more hidden' : ''}`, tabIndex: 0, title: kind === 'artist' ? `Open ${x.name}` : `${x.name} · ${x.artist}` },
        h('span', { className: 'hp-n', textContent: String(i + 1).padStart(2, '0') }), pic,
        h('span', { className: 'hp-rt' }, h('b', { textContent: x.name }), x.artist ? h('i', { textContent: x.artist }) : h('span', { className: 'hp-meter' }, h('span', { style: `width:${Math.max(3, (x.plays / max) * 100)}%` }))),
        h('span', { className: 'hp-rn', textContent: fmt(x.plays) }));
      li.onclick = () => openArtist(x.artist || x.name);
      ol.append(li);
    });
    const box = h('div', {}, ol);
    if (items.length > 15) { const b = h('button', { type: 'button', className: 'link-btn ap-more', textContent: `+ ${items.length - 15} more` }); b.onclick = () => { for (const r of ol.querySelectorAll('.lf-more')) r.classList.remove('hidden'); b.remove(); }; box.append(b); }
    return box;
  }
  function fact(big, small) { return h('div', { className: 'hp-fact' }, h('b', { textContent: big }), h('span', { textContent: small })); }

  async function show(box) {
    root = box;
    const my = ++seq;
    box.textContent = '';
    let info;
    try { info = await api.lfsInfo(user || null); } catch (e) { box.append(h('div', { className: 'hm-card' }, h('p', { textContent: errText(e) }))); return; }
    if (my !== seq) return;
    user = info.user || '';
    // ----- Who and syncing -----
    const who = h('input', { type: 'text', className: 'lf-user', value: user, placeholder: 'Last.fm user name', spellcheck: false });
    who.setAttribute('aria-label', 'Last.fm user name');
    const go = h('button', { type: 'button', className: 'primary small', textContent: info.scrobbles ? 'Sync' : 'Fetch my scrobbles' });
    const stop = h('button', { type: 'button', className: 'ghost small hidden', textContent: 'Stop' });
    const status = h('span', { className: 'hm-note small lf-status' });
    const bar = h('span', { className: 'lf-prog hidden' }, h('span', {}));
    const paintStatus = (i) => {
      const s = i.syncing;
      go.disabled = !!s; stop.classList.toggle('hidden', !s); bar.classList.toggle('hidden', !s);
      if (s) {
        const pct = s.total ? Math.min(100, (i.scrobbles / s.total) * 100) : 0;
        bar.firstChild.style.width = `${pct}%`;
        status.textContent = `Fetching ${s.phase === 'older' ? 'older ' : ''}scrobbles… ${fmt(i.scrobbles)}${s.total ? ` of ${fmt(s.total)}` : ''}`;
      } else status.textContent = i.scrobbles ? `${fmt(i.scrobbles)} scrobbles${i.oldest ? ` since ${new Date(i.oldest).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}` : ''}${i.complete ? '' : ' (not all fetched yet: Sync carries on)'}` : '';
    };
    paintStatus(info);
    const sync = async () => {
      const u = who.value.trim();
      if (u !== user) { user = u; range = 'all'; }
      go.disabled = true;
      try { await api.lfsSync(user); } catch (e) { status.textContent = errText(e); go.disabled = false; return; }
      if (root === box) show(box);
    };
    go.onclick = sync;
    who.onkeydown = (e) => { if (e.key === 'Enter') sync(); };
    stop.onclick = () => api.lfsCancel();
    const hop = h('button', { type: 'button', className: 'ghost small', textContent: 'Hopped from Last.fm', disabled: !info.scrobbles });
    hop.onclick = () => { if (window.Hopped) window.Hopped.show(box, null, 'lastfm'); };
    box.append(h('div', { className: 'lf-head' }, who, go, stop, bar, status, h('span', { className: 'lp-sp' }), hop));
    if (!info.hasKey) {
      box.append(h('div', { className: 'hm-card' }, h('div', { className: 'album-kind', textContent: 'Last.fm stats' }), h('h2', { className: 'ap-name', textContent: 'Add your Last.fm key' }),
        h('p', { textContent: 'Your whole listening history from Last.fm, worked out on this PC: top artists, albums and songs for any year, streaks, records, discoveries, when you listen, and a Hopped for every year. It needs your own free Last.fm API key: Settings → Last.fm.' })));
      return;
    }
    if (!info.scrobbles) {
      box.append(h('div', { className: 'hm-card' }, h('div', { className: 'album-kind', textContent: 'Last.fm stats' }), h('h2', { className: 'ap-name', textContent: user ? `${user}'s scrobbles` : 'Your scrobbles' }),
        h('p', { textContent: `${user ? '' : 'Type a Last.fm user name (yours, or any public profile), then '}Fetch: Nabbit reads the whole history once (about 200 scrobbles a request, so a big one takes a few minutes) and keeps it on this PC. After that, Sync only fetches what's new.` })));
      return;
    }
    // ----- Which time -----
    const years = [];
    for (let y = new Date(info.newest).getFullYear(); y >= new Date(info.oldest).getFullYear(); y--) years.push(y);
    const now = Date.now();
    const RANGES = [['all', 'All time', null, null], ['365', 'Last 12 months', now - 365 * 864e5, null], ['30', 'Last 30 days', now - 30 * 864e5, null], ...years.map((y) => [String(y), String(y), new Date(y, 0, 1).getTime(), new Date(y + 1, 0, 1).getTime()])];
    if (!RANGES.some((r) => r[0] === range)) range = 'all';
    const chips = h('div', { className: 'lf-ranges' });
    for (const [k, label] of RANGES) { const b = h('button', { type: 'button', className: `chip${k === range ? ' active' : ''}`, textContent: label }); b.onclick = () => { range = k; show(box); }; chips.append(b); }
    box.append(chips);
    const body = h('div', { className: 'hp lf' }, h('p', { className: 'hm-note', textContent: 'Working it out…' }));
    box.append(body);
    const r0 = RANGES.find((r) => r[0] === range);
    let s;
    try { s = await api.lfsStats(user, { from: r0[2], to: r0[3] }); } catch (e) { body.textContent = errText(e); return; }
    if (my !== seq) return;
    paint(body, s, r0[1]);
    if (api.onLfsProgress && !show.hooked) { show.hooked = true; api.onLfsProgress((i) => { if (root && root.isConnected && i.user === user) { const st = root.querySelector('.lf-status'); if (st) paintStatus(i); } }); }
  }

  function paint(body, s, label) {
    body.textContent = '';
    if (s.empty) { body.append(h('p', { className: 'hm-note', textContent: `No scrobbles in ${label === 'All time' ? 'your history' : label}.` })); return; }
    // ----- Numbers -----
    body.append(h('div', { className: 'lf-numbers' },
      fact(fmt(s.scrobbles), 'scrobbles'), fact(String(s.perDay), 'a day on average'), fact(fmt(s.artists), 'artists'), fact(fmt(s.albums), 'albums'), fact(fmt(s.tracks), 'songs'),
      fact(fmt(s.days), 'days with music'), fact(String(s.eddington), `Eddington number: ${s.eddington} days with ${s.eddington}+ scrobbles`), s.currentStreak ? fact(`${s.currentStreak} days`, 'your streak right now') : null));
    // ----- Top lists -----
    body.append(h('div', { className: 'lf-tops' }, card('Top artists', topList(s.topArtists, 'artist')), card('Top albums', topList(s.topAlbums, 'album')), card('Top songs', topList(s.topTracks, 'track'))));
    // ----- Charts -----
    const tl = s.timeline;
    body.append(card(`Scrobbles per ${tl.by}`, bars(tl.values, tl.labels.map((l) => (tl.by === 'month' ? monthName(l) : l)), 'lf-tl')));
    body.append(card(`New artists per ${tl.by}`, h('p', { className: 'hp-say small', textContent: 'Artists you scrobbled for the first time ever.' }), bars(s.discovery.values, s.discovery.labels.map((l) => (tl.by === 'month' ? monthName(l) : l)), 'lf-tl')));
    const max = Math.max(1, ...s.punchcard.flat());
    const grid = h('div', { className: 'lf-punch' }, h('span', {}), ...Array.from({ length: 24 }, (_, hr) => h('span', { className: 'lf-ph', textContent: hr % 3 === 0 ? String(hr) : '' })));
    s.punchcard.forEach((row, d) => { grid.append(h('span', { className: 'lf-pd', textContent: DAYS[d] })); row.forEach((v, hr) => grid.append(h('span', { className: 'lf-pc', title: `${DAYS[d]} ${hr}:00 · ${fmt(v)}`, style: `--v:${v / max}` }))); });
    body.append(card('When you listen', grid));
    // ----- Records -----
    body.append(card('Records', h('div', { className: 'hp-facts' },
      fact(`${fmt(s.bestDay.plays)} scrobbles`, `in one day: ${longDate(s.bestDay.date)}`),
      fact(`${fmt(s.bestWeek.plays)} scrobbles`, `in one week, from ${longDate(s.bestWeek.from)}`),
      fact(`${fmt(s.artistDay.plays)}× ${s.artistDay.name}`, `in one day: ${longDate(s.artistDay.date)}`),
      fact(`${fmt(s.dayStreak.days)} days`, `in a row with music, ${longDate(s.dayStreak.from)} to ${longDate(s.dayStreak.to)}`),
      fact(`${fmt(s.artistStreak.plays)} in a row`, `by ${s.artistStreak.name} (${longDate(s.artistStreak.date)})`),
      fact(`${fmt(s.trackStreak.plays)}× on repeat`, `${s.trackStreak.name} by ${s.trackStreak.artist} (${longDate(s.trackStreak.date)})`),
      fact(`${fmt(s.sessions.longest.plays)} songs`, `your longest session, ${s.sessions.longest.hours} hours on ${longDate(s.sessions.longest.date)} (${fmt(s.sessions.count)} sessions in all)`))));
    // ----- Finds -----
    const two = h('div', { className: 'hp-two' });
    const simple = (title, list, line, note) => { if (!list || !list.length) return; const ol = h('ol', { className: 'hp-list' }); list.forEach((x, i) => { const li = h('li', { className: 'hp-row hp-artist' }, h('span', { className: 'hp-n', textContent: String(i + 1).padStart(2, '0') }), h('span', { className: 'hp-rt' }, h('b', { textContent: x.name }), h('i', { textContent: line(x) }))); li.onclick = () => openArtist(x.name); ol.append(li); }); two.append(card(title, note ? h('p', { className: 'hp-say small', textContent: note }) : null, ol)); };
    simple('Latest discoveries', s.discoveries, (x) => `first heard ${longDate(x.first)} · ${fmt(x.plays)} plays`);
    simple('Golden oldies', s.goldenOldies, (x) => `known since ${x.since} · ${fmt(x.plays)} plays lately`, 'Artists you’ve known for three years or more, still playing in the last 90 days.');
    simple('Climbing', s.climbers, (x) => `#${x.before} → #${x.now}`, 'Compared with the same length of time before.');
    simple('Falling', s.fallers, (x) => `#${x.before} → #${x.now}`);
    simple('New in your top 50', s.newInTop, (x) => `#${x.now}`);
    simple('Artist of the month', (s.monthArtists || []).slice(0, 12), (x) => `${monthName(x.month)} · ${fmt(x.plays)} plays (${x.share}%)`);
    if (s.everyYear && s.everyYear.artists.length) simple(`Every year, ${s.everyYear.from}–${s.everyYear.to}`, s.everyYear.artists.map((n) => ({ name: n })), () => 'scrobbled every year', 'The artists who never left.');
    if (s.onThisDay && s.onThisDay.length) simple('On this day', s.onThisDay, (x) => `first heard today in ${x.year}`);
    body.append(two);
    body.append(h('p', { className: 'hm-note small hp-foot', textContent: `${s.user}'s scrobbles, kept on this PC${s.synced ? ` (up to ${new Date(s.synced).toLocaleString()})` : ''}. Worked out here; nothing is sent anywhere.` }));
  }
  window.LastfmStats = { show };
})();
