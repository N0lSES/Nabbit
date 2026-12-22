// Charts (Player → Nabbit Home → Charts): your top 25 songs, artists and albums for a month or a whole
// year, with how each moved since the period before (▲ up, ▼ down, NEW), from what you play in Nabbit or
// from your Last.fm scrobbles (charts.js, main.js 'hist-charts').
(() => {
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.flat().filter((k) => k != null && k !== '')); return n; };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const now = new Date();
  let state = { year: now.getFullYear(), month: now.getMonth(), source: 'nabbit' };
  let seq = 0;

  function open(o = {}) {
    state = { ...state, ...o };
    if (!window.Sources || !window.Sources.page) return;
    if (window.Player && window.Player.toPlayer) window.Player.toPlayer();
    const snap = { ...state }; // (Back comes here again as it was)
    window.Sources.page('Charts', (box) => { state = { ...snap }; fill(box); }, `charts:${state.source}:${state.year}:${state.month}`);
  }

  const chip = (label, on, fn) => { const b = h('button', { type: 'button', className: `chip${on ? ' active' : ''}`, textContent: label }); b.onclick = fn; return b; };
  const mv = (m) => (m === 'new' ? h('span', { className: 'ch-mv new', textContent: 'NEW' })
    : m > 0 ? h('span', { className: 'ch-mv up', textContent: `▲${m}` }) : m < 0 ? h('span', { className: 'ch-mv down', textContent: `▼${-m}` }) : h('span', { className: 'ch-mv', textContent: '–' }));

  async function fill(box) {
    const my = ++seq;
    box.append(h('p', { className: 'hm-note', textContent: 'Counting…' }));
    let years = [], lfHas = false, r = null;
    try { years = await window.api.histYears(state.source === 'lastfm' ? 'lastfm' : undefined); } catch { years = []; }
    try { lfHas = !!(window.api.lfsInfo && (await window.api.lfsInfo()).scrobbles); } catch { lfHas = false; }
    try { r = await window.api.histCharts(state.year, state.month, state.source); } catch { r = null; }
    if (my !== seq || !box.isConnected) return;
    box.textContent = '';
    // Where from, which year, which month (or all of it).
    const top = h('div', { className: 'ch-pick' });
    if (lfHas || state.source === 'lastfm') top.append(h('span', { className: 'hp-years' }, [['nabbit', 'Nabbit'], ['lastfm', 'Last.fm']].map(([k, l]) => chip(l, state.source === k, () => open({ source: k })))));
    const ys = [...new Set([...years, state.year, now.getFullYear()])].sort((a, b) => b - a);
    top.append(h('span', { className: 'hp-years' }, ys.map((y) => chip(String(y), y === state.year, () => open({ year: y, month: y === now.getFullYear() ? Math.min(state.month == null ? now.getMonth() : state.month, now.getMonth()) : state.month })))));
    const lastM = state.year === now.getFullYear() ? now.getMonth() : 11;
    top.append(h('span', { className: 'hp-years ch-months' }, chip('Whole year', state.month == null, () => open({ month: null })),
      MONTHS.slice(0, lastM + 1).map((m, i) => chip(m, state.month === i, () => open({ month: i })))));
    box.append(top);
    const when = state.month == null ? String(state.year) : `${LONG[state.month]} ${state.year}`;
    if (!r || !r.plays) {
      box.append(h('div', { className: 'hm-card' }, h('div', { className: 'album-kind', textContent: 'Charts' }), h('h2', { className: 'ap-name', textContent: when }),
        h('p', { textContent: state.source === 'lastfm' ? 'No scrobbles in your Last.fm history for this time (Player → Last.fm stats keeps it).' : 'Nothing played in Nabbit in this time yet: songs count once half of them has played.' })));
      return;
    }
    box.append(h('div', { className: 'ch-head' }, h('span', { className: 'ch-when', textContent: when }),
      h('span', { className: 'hm-note small', textContent: `${r.plays.toLocaleString()} plays · ${Math.round(r.minutes / 60).toLocaleString()} h${state.source === 'lastfm' ? ' (estimated)' : ''} · moves since ${state.month == null ? state.year - 1 : LONG[(state.month + 11) % 12]}` })));
    const col = (title, list, row) => h('section', { className: 'ch-col' }, h('h3', { className: 'ap-title' }, h('span', { textContent: title }), h('span', { className: 'ap-count', textContent: String(list.length).padStart(2, '0') })),
      h('ol', { className: 'ch-list' }, list.map((x) => h('li', { className: 'ch-row' }, h('span', { className: 'ch-n', textContent: String(x.rank).padStart(2, '0') }), mv(x.move), row(x)))));
    const who = (name) => { const b = h('button', { type: 'button', className: 'link-btn', textContent: name || 'Unknown artist' }); b.onclick = () => { if (window.SongLinks) window.SongLinks.openArtist(name); }; return b; };
    box.append(h('div', { className: 'ch-grid' },
      col('Top songs', r.songs, (s) => h('span', { className: 'ch-t' }, h('b', { textContent: s.title }), h('i', {}, who(s.artist), ` · ${s.plays} play${s.plays === 1 ? '' : 's'}`))),
      col('Top artists', r.artists, (a) => h('span', { className: 'ch-t' }, h('b', {}, who(a.name)), h('i', { textContent: `${a.plays} plays · ${a.minutes} min · ${a.songs} song${a.songs === 1 ? '' : 's'}` }))),
      col('Top albums', r.albums, (a) => h('span', { className: 'ch-t' }, h('b', { textContent: a.title }), h('i', {}, who(a.artist), ` · ${a.plays} plays`)))));
  }

  window.Charts = { open };
})();
